use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;
use tomo_core::error::{AppError, AppResult};

#[tauri::command]
pub fn open_external_url(app: AppHandle, url: String) -> AppResult<()> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return Err(AppError::InvalidInput("Solo se pueden abrir enlaces http(s)".into()));
    }
    app.opener()
        .open_url(trimmed, None::<&str>)
        .map_err(|e| AppError::Parse(e.to_string()))
}
