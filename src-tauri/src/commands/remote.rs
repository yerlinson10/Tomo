use crate::AppState;
use tauri::{AppHandle, Emitter, Manager, State};
use tomo_core::db::catalogs as db_cat;
use tomo_core::error::{AppError, AppResult};
use tomo_core::importer::{commit_parsed_book, parse_staged_file};
use tomo_core::models::{
    BookFormat, DownloadProgressEvent, GutendexSearchResult, OpdsCatalog, OpdsFeedResult,
};
use tomo_core::remote::{downloader, gutendex, opds, openlibrary, search_unified as core_search_unified};

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ExternalFilePayload {
    pub uri: String,
    pub file_name: Option<String>,
}

#[tauri::command]
pub async fn search_gutendex(
    query: String,
    page: Option<u32>,
    language: Option<String>,
) -> AppResult<GutendexSearchResult> {
    gutendex::search_gutendex(&query, page.unwrap_or(1), language.as_deref()).await
}

#[tauri::command]
pub async fn search_openlibrary(
    query: String,
    page: Option<u32>,
    language: Option<String>,
) -> AppResult<GutendexSearchResult> {
    openlibrary::search_openlibrary(&query, page.unwrap_or(1), language.as_deref()).await
}

#[tauri::command]
pub async fn search_remote_books(
    query: String,
    page: Option<u32>,
    language: Option<String>,
) -> AppResult<GutendexSearchResult> {
    core_search_unified(&query, page.unwrap_or(1), language.as_deref()).await
}

#[tauri::command]
pub fn list_opds_catalogs(state: State<'_, AppState>) -> AppResult<Vec<OpdsCatalog>> {
    let db = state.db.lock().map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_cat::list_catalogs(&db)
}

#[tauri::command]
pub fn add_opds_catalog(
    state: State<'_, AppState>,
    name: String,
    url: String,
) -> AppResult<OpdsCatalog> {
    let db = state.db.lock().map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_cat::add_catalog(&db, &name, &url)
}

#[tauri::command]
pub fn delete_opds_catalog(state: State<'_, AppState>, catalog_id: String) -> AppResult<()> {
    let db = state.db.lock().map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_cat::delete_catalog(&db, &catalog_id)
}

#[tauri::command]
pub async fn fetch_opds_feed(feed_url: String) -> AppResult<OpdsFeedResult> {
    opds::fetch_opds_feed(&feed_url).await
}

#[tauri::command]
pub async fn download_remote_book(
    app: AppHandle,
    state: State<'_, AppState>,
    download_id: String,
    title: String,
    url: String,
    format: BookFormat,
) -> AppResult<()> {
    let paths = state.paths.clone();
    let app_clone = app.clone();

    tauri::async_runtime::spawn(async move {
        let emitter_app = app_clone.clone();
        let dl_result = downloader::download_to_staging(
            &paths,
            &download_id,
            &title,
            &url,
            format,
            move |ev| {
                let _ = emitter_app.emit("download-progress", ev);
            },
        )
        .await;

        let (book_id, staged_path) = match dl_result {
            Ok(pair) => pair,
            Err(e) => {
                let _ = app_clone.emit(
                    "download-progress",
                    DownloadProgressEvent {
                        download_id,
                        title,
                        stage: "error".to_string(),
                        bytes_downloaded: 0,
                        total_bytes: None,
                        book_id: None,
                        error: Some(e.to_string()),
                    },
                );
                return;
            }
        };

        let import_app = app_clone.clone();
        let title_clone = title.clone();
        let paths_clone = paths.clone();
        let import_res = tauri::async_runtime::spawn_blocking(move || {
            // Parse completely outside the SQLite lock so UI/reader never stalls
            let parsed = parse_staged_file(
                &paths_clone,
                &book_id,
                &staged_path,
                format,
                Some(&title_clone),
            )?;
            let st = import_app.state::<AppState>();
            let mut db = st.db.lock().map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
            commit_parsed_book(&mut db, &book_id, &staged_path, format, &parsed)
        })
        .await;

        match import_res {
            Ok(Ok(book)) => {
                let _ = app_clone.emit(
                    "download-progress",
                    DownloadProgressEvent {
                        download_id,
                        title: book.title,
                        stage: "ready".to_string(),
                        bytes_downloaded: 0,
                        total_bytes: None,
                        book_id: Some(book.id),
                        error: None,
                    },
                );
            }
            Ok(Err(e)) => {
                let _ = app_clone.emit(
                    "download-progress",
                    DownloadProgressEvent {
                        download_id,
                        title,
                        stage: "error".to_string(),
                        bytes_downloaded: 0,
                        total_bytes: None,
                        book_id: None,
                        error: Some(e.to_string()),
                    },
                );
            }
            Err(e) => {
                let _ = app_clone.emit(
                    "download-progress",
                    DownloadProgressEvent {
                        download_id,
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

    Ok(())
}

#[tauri::command]
pub fn consume_pending_external_file(
    state: State<'_, AppState>,
) -> AppResult<Option<ExternalFilePayload>> {
    let mut guard = state
        .pending_external_uri
        .lock()
        .map_err(|_| AppError::Parse("lock poisoned".into()))?;
    Ok(guard.take().map(|uri| ExternalFilePayload {
        uri,
        file_name: None,
    }))
}
