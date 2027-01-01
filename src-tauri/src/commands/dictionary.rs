use crate::AppState;
use tauri::State;
use tomo_core::db::dictionary as db_dict;
use tomo_core::error::{AppError, AppResult};
use tomo_core::models::{DictionaryEntry, DictionaryPackStatus};
use tomo_core::remote::dictionary as remote_dict;

#[tauri::command]
pub fn list_dictionary_packs(state: State<'_, AppState>) -> AppResult<Vec<DictionaryPackStatus>> {
    let db = state
        .db
        .lock()
        .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_dict::list_packs(&db)
}

#[tauri::command]
pub async fn lookup_dictionary(
    state: State<'_, AppState>,
    word: String,
    language: Option<String>,
) -> AppResult<Option<DictionaryEntry>> {
    {
        let db = state
            .db
            .lock()
            .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
        if let Some(entry) = db_dict::lookup_cached(&db, &word)? {
            return Ok(Some(entry));
        }
    }

    let lang = language.unwrap_or_else(|| "es".to_string());
    match remote_dict::lookup_online(&word, &lang).await {
        Ok(Some(entry)) => {
            let db = state
                .db
                .lock()
                .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
            db_dict::cache_entry(&db, &entry)?;
            Ok(Some(entry))
        }
        Ok(None) | Err(_) => {
            let db = state
                .db
                .lock()
                .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
            db_dict::lookup_local(&db, &word)
        }
    }
}

#[tauri::command]
pub async fn download_dictionary_pack(
    state: State<'_, AppState>,
    pack_id: String,
) -> AppResult<DictionaryPackStatus> {
    let entries = remote_dict::download_pack_entries(&pack_id).await?;
    let label = remote_dict::pack_label(&pack_id);
    {
        let mut db = state
            .db
            .lock()
            .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
        db_dict::replace_pack_entries(&mut db, &pack_id, &label, &entries)?;
    }
    let db = state
        .db
        .lock()
        .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_dict::list_packs(&db)?
        .into_iter()
        .find(|p| p.id == pack_id)
        .ok_or_else(|| AppError::NotFound(format!("pack {pack_id}")))
}

#[tauri::command]
pub fn delete_dictionary_pack(state: State<'_, AppState>, pack_id: String) -> AppResult<()> {
    let mut db = state
        .db
        .lock()
        .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
    db_dict::delete_pack(&mut db, &pack_id)
}
