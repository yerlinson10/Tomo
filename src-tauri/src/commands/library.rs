use crate::AppState;
use std::io::Read;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_fs::FsExt;
use tomo_core::db::books::{
    delete_book as db_delete_book, get_book, list_books as db_list_books,
    toggle_favorite as db_toggle_favorite,
};
use tomo_core::db::chapters::get_toc;
use tomo_core::error::{AppError, AppResult};
use tomo_core::importer::{commit_parsed_book, parse_staged_file};
use tomo_core::models::{BookDetail, BookFormat, BookSummary, DownloadProgressEvent};
use uuid::Uuid;

fn infer_format(uri: &str, file_name: Option<&str>) -> AppResult<BookFormat> {
    if let Some(name) = file_name {
        if let Ok(fmt) = BookFormat::from_path(Path::new(name)) {
            return Ok(fmt);
        }
    }
    let clean = uri.split('?').next().unwrap_or(uri);
    let clean = clean.split('#').next().unwrap_or(clean);
    if let Ok(fmt) = BookFormat::from_path(Path::new(clean)) {
        return Ok(fmt);
    }
    let lower = clean.to_ascii_lowercase();
    for ext in ["epub", "pdf", "docx", "md", "markdown", "txt"] {
        if lower.ends_with(ext) {
            return BookFormat::from_str_loose(ext);
        }
    }
    Err(AppError::UnsupportedFormat(format!(
        "Cannot determine book format from URI: {uri}"
    )))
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
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Documento".to_string())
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
    let removed = {
        let mut db = state
            .db
            .lock()
            .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
        db_delete_book(&mut db, &book_id)?
    };
    let _ = std::fs::remove_file(&removed.file_path);
    let _ = std::fs::remove_dir_all(state.paths.book_assets_dir(&book_id));
    let _ = std::fs::remove_dir_all(state.paths.book_pdf_cache_dir(&book_id));
    Ok(())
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
    let format = infer_format(&uri, file_name.as_deref())?;
    let book_id = Uuid::new_v4().to_string();
    let dest_path: PathBuf = state
        .paths
        .books_dir
        .join(format!("{book_id}.{}", format.as_str()));
    let fallback_title = fallback_display_title(&uri, file_name.as_deref());
    let paths = state.paths.clone();

    tauri::async_runtime::spawn_blocking(move || {
        copy_uri_to_local(&app, &uri, &dest_path)?;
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
    let format = infer_format(&uri, file_name.as_deref())?;
    let book_id = Uuid::new_v4().to_string();
    let job_id = format!("import-{book_id}");
    let dest_path = state
        .paths
        .books_dir
        .join(format!("{book_id}.{}", format.as_str()));
    let title = fallback_display_title(&uri, file_name.as_deref());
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
        let res = (|| -> AppResult<BookSummary> {
            copy_uri_to_local(&app, &uri, &dest_path)?;
            // Heavy parsing runs lock-free so reading/searching never freezes
            let parsed = parse_staged_file(&paths, &book_id, &dest_path, format, Some(&title))?;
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
                let _ = std::fs::remove_file(&dest_path);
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
