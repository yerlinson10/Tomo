use crate::AppState;
use std::path::PathBuf;
use tauri::State;
use tomo_core::db::books::{get_book, update_reading_progress as db_update_progress};
use tomo_core::db::chapters::get_chapter_content;
use tomo_core::error::{AppError, AppResult};
use tomo_core::models::ChapterContent;
use tomo_core::parsers::pdf::extractor::render_pdf_page_cached;

#[tauri::command]
pub fn get_chapter(
    state: State<'_, AppState>,
    book_id: String,
    chapter_index: i64,
) -> AppResult<ChapterContent> {
    let db = state
        .db
        .lock()
        .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    get_chapter_content(&db, &book_id, chapter_index)
}

#[tauri::command]
pub fn update_reading_progress(
    state: State<'_, AppState>,
    book_id: String,
    chapter_index: i64,
    char_offset: i64,
    progress: f64,
) -> AppResult<()> {
    let db = state
        .db
        .lock()
        .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_update_progress(&db, &book_id, chapter_index, char_offset, progress)
}

/// Async off-thread PDF page snapshot rendering so opening "Original" or
/// stepping through original pages never stalls the UI thread.
#[tauri::command]
pub async fn render_pdf_page(
    state: State<'_, AppState>,
    book_id: String,
    page_number: u32,
    width_px: u32,
) -> AppResult<String> {
    let pdf_path = {
        let db = state
            .db
            .lock()
            .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
        PathBuf::from(get_book(&db, &book_id)?.file_path)
    };
    let cache_dir = state.paths.book_pdf_cache_dir(&book_id);
    let page_num = page_number.max(1);

    tauri::async_runtime::spawn_blocking(move || {
        render_pdf_page_cached(&pdf_path, &cache_dir, page_num, width_px)
    })
    .await
    .map_err(|e| AppError::Parse(format!("PDF render task failed: {e}")))?
}
