use crate::AppState;
use tauri::State;
use tomo_core::db::annotations as db_ann;
use tomo_core::error::{AppError, AppResult};
use tomo_core::models::{BookAnnotations, Bookmark, Highlight};

#[tauri::command]
pub fn list_book_annotations(
    state: State<'_, AppState>,
    book_id: String,
) -> AppResult<BookAnnotations> {
    let db = state.db.lock().map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_ann::list_book_annotations(&db, &book_id)
}

#[tauri::command]
pub fn add_bookmark(
    state: State<'_, AppState>,
    book_id: String,
    chapter_index: i64,
    char_offset: i64,
    label: String,
) -> AppResult<Bookmark> {
    let db = state.db.lock().map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_ann::add_bookmark(&db, &book_id, chapter_index, char_offset, &label)
}

#[tauri::command]
pub fn delete_bookmark(state: State<'_, AppState>, bookmark_id: String) -> AppResult<()> {
    let db = state.db.lock().map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_ann::delete_bookmark(&db, &bookmark_id)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn add_highlight(
    state: State<'_, AppState>,
    book_id: String,
    chapter_index: i64,
    start_offset: i64,
    end_offset: i64,
    selected_text: String,
    color: String,
    note: String,
) -> AppResult<Highlight> {
    let db = state.db.lock().map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_ann::add_highlight(
        &db,
        &book_id,
        chapter_index,
        start_offset,
        end_offset,
        &selected_text,
        &color,
        &note,
    )
}

#[tauri::command]
pub fn update_highlight(
    state: State<'_, AppState>,
    highlight_id: String,
    color: String,
    note: String,
) -> AppResult<Highlight> {
    let db = state.db.lock().map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_ann::update_highlight(&db, &highlight_id, &color, &note)
}

#[tauri::command]
pub fn delete_highlight(state: State<'_, AppState>, highlight_id: String) -> AppResult<()> {
    let db = state.db.lock().map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_ann::delete_highlight(&db, &highlight_id)
}
