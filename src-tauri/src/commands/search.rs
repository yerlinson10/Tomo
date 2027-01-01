use crate::AppState;
use tauri::State;
use tomo_core::db::search as db_search;
use tomo_core::error::{AppError, AppResult};
use tomo_core::models::SearchHit;

#[tauri::command]
pub fn search_in_book(
    state: State<'_, AppState>,
    book_id: String,
    query: String,
    limit: Option<u32>,
) -> AppResult<Vec<SearchHit>> {
    let db = state.db.lock().map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_search::search_in_book(&db, &book_id, &query, limit.unwrap_or(50))
}

#[tauri::command]
pub fn search_library(
    state: State<'_, AppState>,
    query: String,
    limit: Option<u32>,
) -> AppResult<Vec<SearchHit>> {
    let db = state.db.lock().map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_search::search_library(&db, &query, limit.unwrap_or(50))
}
