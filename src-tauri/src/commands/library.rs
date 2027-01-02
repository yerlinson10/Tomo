use crate::android_content;
use crate::AppState;
use std::io::Read;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_fs::FsExt;
use tomo_core::db::books::{
    delete_book as db_delete_book, get_book, list_books as db_list_books,
    set_book_cover_path, set_book_read as db_set_book_read, toggle_favorite as db_toggle_favorite,
    update_book_metadata as db_update_book_metadata,
};
use tomo_core::db::chapters::get_toc;
use tomo_core::db::collections as db_col;
use tomo_core::error::{AppError, AppResult};
use tomo_core::format_detect::detect_book_format;
use tomo_core::importer::{commit_parsed_book, parse_staged_file};
use tomo_core::models::{
    AppPaths, BookDetail, BookFormat, BookMetadataPatch, BookSummary, Collection,
    DownloadProgressEvent,
};
use uuid::Uuid;

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = &input[i + 1..i + 3];
            if let Ok(value) = u8::from_str_radix(hex, 16) {
                out.push(value);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn last_uri_segment(uri: &str) -> Option<String> {
    let clean = uri.split('?').next().unwrap_or(uri);
    let clean = clean.split('#').next().unwrap_or(clean);
    if let Ok(url) = clean.parse::<tauri::Url>() {
        if let Some(segment) = url.path_segments().and_then(|mut s| s.next_back()) {
            let decoded = percent_decode(segment);
            if !decoded.is_empty() {
                return Some(decoded);
            }
        }
    }
    Path::new(clean)
        .file_name()
        .and_then(|n| n.to_str())
        .map(percent_decode)
}

fn is_opaque_android_name(name: &str) -> bool {
    let decoded = percent_decode(name);
    let lower = decoded.to_ascii_lowercase();
    lower == "document"
        || lower.starts_with("document:")
        || lower.starts_with("raw:")
        || lower.starts_with("msf:")
        || lower.starts_with("image:")
        || lower.starts_with("video:")
        || lower.starts_with("audio:")
}

fn useful_file_name(name: Option<&str>) -> Option<String> {
    let raw = name?.trim();
    if raw.is_empty() || raw.contains("://") {
        return None;
    }
    let decoded = percent_decode(raw);
    let candidate = decoded
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(decoded.as_str())
        .trim();
    if candidate.is_empty() || is_opaque_android_name(candidate) {
        return None;
    }
    Some(candidate.to_string())
}

fn resolve_import_name(uri: &str, file_name: Option<&str>) -> Option<String> {
    if let Some(name) = useful_file_name(file_name) {
        return Some(name);
    }
    if uri.starts_with("content://") {
        if let Some(name) = useful_file_name(android_content::display_name(uri).as_deref()) {
            return Some(name);
        }
    }
    useful_file_name(last_uri_segment(uri).as_deref())
}

fn resolve_import_mime(uri: &str) -> Option<String> {
    if uri.starts_with("content://") {
        android_content::mime_type(uri)
    } else {
        None
    }
}

fn infer_format_hint(uri: &str, file_name: Option<&str>, mime: Option<&str>) -> Option<BookFormat> {
    if let Some(name) = file_name {
        if let Ok(fmt) = BookFormat::from_path(Path::new(name)) {
            return Some(fmt);
        }
    }
    if let Some(segment) = last_uri_segment(uri) {
        if let Ok(fmt) = BookFormat::from_path(Path::new(&segment)) {
            return Some(fmt);
        }
        let lower = segment.to_ascii_lowercase();
        for ext in ["epub", "pdf", "docx", "md", "markdown", "txt"] {
            if lower.ends_with(&format!(".{ext}")) {
                return BookFormat::from_str_loose(ext).ok();
            }
        }
    }
    // text/plain is too generic: a nameless PDF/EPUB can be reported that way.
    mime.and_then(BookFormat::from_mime)
        .filter(|fmt| *fmt != BookFormat::Txt)
}

fn fallback_display_title(uri: &str, file_name: Option<&str>) -> String {
    file_name
        .or_else(|| Path::new(uri).file_name().and_then(|n| n.to_str()))
        .map(|s| {
            Path::new(s)
                .file_stem()
                .and_then(|st| st.to_str())
                .unwrap_or(s)
                .replace(['_', '-'], " ")
                .trim()
                .to_string()
        })
        .filter(|s| !s.is_empty() && !is_opaque_android_name(s))
        .unwrap_or_else(|| "Documento".to_string())
}

fn stage_imported_file(
    app: &AppHandle,
    paths: &AppPaths,
    book_id: &str,
    uri: &str,
    file_name: Option<&str>,
) -> AppResult<(PathBuf, BookFormat, String)> {
    let resolved_name = resolve_import_name(uri, file_name);
    let mime = resolve_import_mime(uri);
    let title = fallback_display_title(uri, resolved_name.as_deref());
    let hint = infer_format_hint(uri, resolved_name.as_deref(), mime.as_deref());

    let staging_path = paths.books_dir.join(format!("{book_id}.import"));
    if let Err(err) = copy_uri_to_local(app, uri, &staging_path) {
        let _ = std::fs::remove_file(&staging_path);
        return Err(err);
    }

    let format = match hint {
        Some(fmt) => fmt,
        None => match detect_book_format(
            &staging_path,
            resolved_name.as_deref(),
            mime.as_deref(),
        ) {
            Ok(fmt) => fmt,
            Err(err) => {
                let _ = std::fs::remove_file(&staging_path);
                return Err(err);
            }
        },
    };

    let dest_path = paths
        .books_dir
        .join(format!("{book_id}.{}", format.as_str()));
    if staging_path != dest_path {
        if let Err(err) = std::fs::rename(&staging_path, &dest_path) {
            let copy_result = std::fs::copy(&staging_path, &dest_path);
            let _ = std::fs::remove_file(&staging_path);
            copy_result.map_err(|_| AppError::Io(err))?;
        }
    }
    Ok((dest_path, format, title))
}

fn copy_uri_to_local(app: &AppHandle, uri: &str, dest_path: &Path) -> AppResult<()> {
    if uri.starts_with("content://") {
        let parsed_url: tauri::Url = uri
            .parse()
            .map_err(|e| AppError::InvalidInput(format!("Invalid content URI: {e}")))?;
        let file_path = tauri_plugin_fs::FilePath::Url(parsed_url);
        let mut open_opts = tauri_plugin_fs::OpenOptions::new();
        open_opts.read(true);
        let mut reader = app
            .fs()
            .open(file_path, open_opts)
            .map_err(|e| AppError::Io(std::io::Error::new(std::io::ErrorKind::Other, e.to_string())))?;
        let mut out = std::fs::File::create(dest_path)?;
        let mut buf = [0u8; 64 * 1024];
        loop {
            let n = reader.read(&mut buf)?;
            if n == 0 {
                break;
            }
            use std::io::Write;
            out.write_all(&buf[..n])?;
        }
    } else {
        let local = uri.strip_prefix("file://").unwrap_or(uri);
        std::fs::copy(Path::new(local), dest_path)?;
    }
    Ok(())
}

#[tauri::command]
pub fn list_books(
    state: State<'_, AppState>,
    only_favorites: Option<bool>,
) -> AppResult<Vec<BookSummary>> {
    let db = state
        .db
        .lock()
        .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_list_books(&db, only_favorites.unwrap_or(false))
}

#[tauri::command]
pub fn get_book_detail(state: State<'_, AppState>, book_id: String) -> AppResult<BookDetail> {
    let db = state
        .db
        .lock()
        .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    let book = get_book(&db, &book_id)?;
    let toc = get_toc(&db, &book_id)?;
    Ok(BookDetail { book, toc })
}

#[tauri::command]
pub fn toggle_favorite(state: State<'_, AppState>, book_id: String) -> AppResult<bool> {
    let db = state
        .db
        .lock()
        .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_toggle_favorite(&db, &book_id)
}

#[tauri::command]
pub fn delete_book(state: State<'_, AppState>, book_id: String) -> AppResult<()> {
    delete_book_files(&state, &book_id)
}

fn delete_book_files(state: &AppState, book_id: &str) -> AppResult<()> {
    let removed = {
        let mut db = state
            .db
            .lock()
            .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
        db_delete_book(&mut db, book_id)?
    };
    let _ = std::fs::remove_file(&removed.file_path);
    let _ = std::fs::remove_dir_all(state.paths.book_assets_dir(book_id));
    let _ = std::fs::remove_dir_all(state.paths.book_pdf_cache_dir(book_id));
    Ok(())
}

#[tauri::command]
pub fn delete_books(state: State<'_, AppState>, book_ids: Vec<String>) -> AppResult<()> {
    for book_id in book_ids {
        delete_book_files(&state, &book_id)?;
    }
    Ok(())
}

#[tauri::command]
pub fn update_book_metadata(
    state: State<'_, AppState>,
    book_id: String,
    patch: BookMetadataPatch,
) -> AppResult<BookSummary> {
    let db = state
        .db
        .lock()
        .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_update_book_metadata(&db, &book_id, &patch)
}

#[tauri::command]
pub fn set_book_read(
    state: State<'_, AppState>,
    book_id: String,
    is_read: bool,
) -> AppResult<BookSummary> {
    let db = state
        .db
        .lock()
        .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_set_book_read(&db, &book_id, is_read)
}

#[tauri::command]
pub fn set_books_read(
    state: State<'_, AppState>,
    book_ids: Vec<String>,
    is_read: bool,
) -> AppResult<()> {
    let db = state
        .db
        .lock()
        .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    for book_id in book_ids {
        db_set_book_read(&db, &book_id, is_read)?;
    }
    Ok(())
}

#[tauri::command]
pub async fn update_book_cover(
    app: AppHandle,
    state: State<'_, AppState>,
    book_id: String,
    uri: String,
) -> AppResult<BookSummary> {
    let assets = state.paths.book_assets_dir(&book_id);
    std::fs::create_dir_all(&assets)?;
    let ext = Path::new(uri.split('?').next().unwrap_or(&uri))
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("jpg")
        .to_ascii_lowercase();
    let safe_ext = match ext.as_str() {
        "png" | "jpg" | "jpeg" | "webp" | "gif" => ext,
        _ => "jpg".to_string(),
    };
    let dest = assets.join(format!("custom-cover.{safe_ext}"));
    copy_uri_to_local(&app, &uri, &dest)?;
    let dest_str = dest.to_string_lossy().to_string();
    let db = state
        .db
        .lock()
        .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    set_book_cover_path(&db, &book_id, Some(&dest_str))
}

#[tauri::command]
pub fn list_collections(state: State<'_, AppState>) -> AppResult<Vec<Collection>> {
    let db = state
        .db
        .lock()
        .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_col::list_collections(&db)
}

#[tauri::command]
pub fn create_collection(state: State<'_, AppState>, name: String) -> AppResult<Collection> {
    let db = state
        .db
        .lock()
        .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_col::create_collection(&db, &name)
}

#[tauri::command]
pub fn rename_collection(
    state: State<'_, AppState>,
    collection_id: String,
    name: String,
) -> AppResult<Collection> {
    let db = state
        .db
        .lock()
        .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_col::rename_collection(&db, &collection_id, &name)
}

#[tauri::command]
pub fn delete_collection(state: State<'_, AppState>, collection_id: String) -> AppResult<()> {
    let db = state
        .db
        .lock()
        .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_col::delete_collection(&db, &collection_id)
}

#[tauri::command]
pub fn list_collection_books(
    state: State<'_, AppState>,
    collection_id: String,
) -> AppResult<Vec<BookSummary>> {
    let db = state
        .db
        .lock()
        .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_col::list_collection_books(&db, &collection_id)
}

#[tauri::command]
pub fn add_books_to_collection(
    state: State<'_, AppState>,
    collection_id: String,
    book_ids: Vec<String>,
) -> AppResult<()> {
    let db = state
        .db
        .lock()
        .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_col::add_books_to_collection(&db, &collection_id, &book_ids)
}

#[tauri::command]
pub fn remove_books_from_collection(
    state: State<'_, AppState>,
    collection_id: String,
    book_ids: Vec<String>,
) -> AppResult<()> {
    let db = state
        .db
        .lock()
        .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_col::remove_books_from_collection(&db, &collection_id, &book_ids)
}

#[tauri::command]
pub fn list_book_collection_ids(
    state: State<'_, AppState>,
    book_id: String,
) -> AppResult<Vec<String>> {
    let db = state
        .db
        .lock()
        .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_col::list_book_collection_ids(&db, &book_id)
}

/// Async non-blocking import (awaits completion on a worker thread without
/// freezing the UI; used by Android "Abrir con Tomo" intents).
#[tauri::command]
pub async fn import_book_from_uri(
    app: AppHandle,
    state: State<'_, AppState>,
    uri: String,
    file_name: Option<String>,
) -> AppResult<BookSummary> {
    state.paths.ensure_dirs()?;
    let book_id = Uuid::new_v4().to_string();
    let paths = state.paths.clone();

    tauri::async_runtime::spawn_blocking(move || {
        let (dest_path, format, fallback_title) =
            stage_imported_file(&app, &paths, &book_id, &uri, file_name.as_deref())?;
        // Parse completely outside the SQLite lock so other reads/UI stay responsive
        let parsed = parse_staged_file(&paths, &book_id, &dest_path, format, Some(&fallback_title))?;
        let st = app.state::<AppState>();
        let mut db = st
            .db
            .lock()
            .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
        commit_parsed_book(&mut db, &book_id, &dest_path, format, &parsed)
    })
    .await
    .map_err(|e| AppError::Parse(format!("Import worker panicked: {e}")))?
}

/// Starts importing a local/content:// file in the background and returns immediately.
/// Progress and completion are streamed via `download-progress` events (`processing` -> `ready` | `error`)
/// so the user can keep reading or browsing while large PDFs/EPUBs are parsed and indexed.
#[tauri::command]
pub async fn start_import_book(
    app: AppHandle,
    state: State<'_, AppState>,
    uri: String,
    file_name: Option<String>,
) -> AppResult<String> {
    state.paths.ensure_dirs()?;
    let book_id = Uuid::new_v4().to_string();
    let job_id = format!("import-{book_id}");
    let title = fallback_display_title(
        &uri,
        resolve_import_name(&uri, file_name.as_deref()).as_deref(),
    );
    let paths = state.paths.clone();

    let _ = app.emit(
        "download-progress",
        DownloadProgressEvent {
            download_id: job_id.clone(),
            title: title.clone(),
            stage: "processing".to_string(),
            bytes_downloaded: 0,
            total_bytes: None,
            book_id: Some(book_id.clone()),
            error: None,
        },
    );

    let job_id_ret = job_id.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut staged_paths: Vec<PathBuf> = Vec::new();
        let res = (|| -> AppResult<BookSummary> {
            let (dest_path, format, parsed_title) =
                stage_imported_file(&app, &paths, &book_id, &uri, file_name.as_deref())?;
            staged_paths.push(dest_path.clone());
            staged_paths.push(paths.books_dir.join(format!("{book_id}.import")));
            // Heavy parsing runs lock-free so reading/searching never freezes
            let parsed =
                parse_staged_file(&paths, &book_id, &dest_path, format, Some(&parsed_title))?;
            let st = app.state::<AppState>();
            let mut db = st
                .db
                .lock()
                .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
            commit_parsed_book(&mut db, &book_id, &dest_path, format, &parsed)
        })();

        match res {
            Ok(book) => {
                let _ = app.emit(
                    "download-progress",
                    DownloadProgressEvent {
                        download_id: job_id,
                        title: book.title,
                        stage: "ready".to_string(),
                        bytes_downloaded: 0,
                        total_bytes: None,
                        book_id: Some(book.id),
                        error: None,
                    },
                );
            }
            Err(e) => {
                for path in staged_paths {
                    let _ = std::fs::remove_file(path);
                }
                let _ = std::fs::remove_file(paths.books_dir.join(format!("{book_id}.import")));
                let _ = app.emit(
                    "download-progress",
                    DownloadProgressEvent {
                        download_id: job_id,
                        title,
                        stage: "error".to_string(),
                        bytes_downloaded: 0,
                        total_bytes: None,
                        book_id: None,
                        error: Some(e.to_string()),
                    },
                );
            }
        }
    });

    Ok(job_id_ret)
}
