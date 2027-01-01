use crate::AppState;
use tauri::State;
use tomo_core::db::books::update_reading_progress as db_update_progress;
use tomo_core::db::chapters::get_chapter_content;
use tomo_core::error::{AppError, AppResult};
use tomo_core::models::ChapterContent;

#[tauri::command]
pub fn get_chapter(
    state: State<'_, AppState>,
    book_id: String,
    chapter_index: i64,
) -> AppResult<ChapterContent> {
    let db = state.db.lock().map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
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
    let db = state.db.lock().map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_update_progress(&db, &book_id, chapter_index, char_offset, progress)
}
