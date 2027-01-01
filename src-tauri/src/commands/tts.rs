use crate::AppState;
use tauri::{AppHandle, Emitter, State};
use tomo_core::error::AppResult;
use tomo_core::models::TtsVoiceStatus;
use tomo_core::remote::tts_voices;

#[tauri::command]
pub fn list_tts_voices(state: State<'_, AppState>) -> AppResult<Vec<TtsVoiceStatus>> {
    Ok(tts_voices::list_voices(&state.paths))
}

#[tauri::command]
pub async fn download_tts_voice(
    app: AppHandle,
    state: State<'_, AppState>,
    voice_id: String,
) -> AppResult<TtsVoiceStatus> {
    let paths = state.paths.clone();
    let app_clone = app.clone();
    tts_voices::download_and_extract_voice(&paths, &voice_id, move |ev| {
        let _ = app_clone.emit("tts-voice-download", ev);
    })
    .await
}

#[tauri::command]
pub fn delete_tts_voice(state: State<'_, AppState>, voice_id: String) -> AppResult<()> {
    tts_voices::delete_voice(&state.paths, &voice_id)
}
