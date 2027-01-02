use crate::AppState;
use tauri::{AppHandle, Emitter, State};
use tomo_core::db::chapters::get_chapter_content;
use tomo_core::error::{AppError, AppResult};
use tomo_core::models::{ChapterAudioInfo, OnlineTtsVoice, TtsVoiceStatus};
use tomo_core::remote::{online_tts, tts_voices};

#[tauri::command]
pub fn list_tts_voices(state: State<'_, AppState>) -> AppResult<Vec<TtsVoiceStatus>> {
    Ok(tts_voices::list_voices(&state.paths))
}

#[tauri::command]
pub fn list_online_tts_voices() -> AppResult<Vec<OnlineTtsVoice>> {
    Ok(online_tts::list_online_voices())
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

#[tauri::command]
pub async fn synthesize_tts_audio(
    state: State<'_, AppState>,
    voice_id: String,
    text: String,
    speed: f32,
) -> AppResult<tauri::ipc::Response> {
    let wav = tts_voices::synthesize_offline_tts(&state.paths, &voice_id, &text, speed).await?;
    Ok(tauri::ipc::Response::new(wav))
}

#[tauri::command]
pub async fn synthesize_online_tts_audio(
    voice_id: String,
    text: String,
    speed: f32,
) -> AppResult<tauri::ipc::Response> {
    let mp3 = online_tts::synthesize_online_tts(&voice_id, &text, speed).await?;
    Ok(tauri::ipc::Response::new(mp3))
}

#[tauri::command]
pub fn get_chapter_audio_status(
    state: State<'_, AppState>,
    book_id: String,
    chapter_index: i64,
) -> AppResult<Option<ChapterAudioInfo>> {
    Ok(online_tts::get_chapter_audio_info(
        &state.paths,
        &book_id,
        chapter_index,
    ))
}

#[tauri::command]
pub fn list_book_audio_chapters(
    state: State<'_, AppState>,
    book_id: String,
) -> AppResult<Vec<i64>> {
    Ok(online_tts::list_book_audio_chapters(&state.paths, &book_id))
}

#[tauri::command]
pub fn delete_chapter_audio(
    state: State<'_, AppState>,
    book_id: String,
    chapter_index: i64,
) -> AppResult<()> {
    online_tts::delete_chapter_audio(&state.paths, &book_id, chapter_index)
}

#[tauri::command]
pub async fn generate_chapter_audio(
    app: AppHandle,
    state: State<'_, AppState>,
    book_id: String,
    chapter_index: i64,
    voice_id: String,
    speed: f32,
) -> AppResult<ChapterAudioInfo> {
    let plain_text = {
        let db = state
            .db
            .lock()
            .map_err(|_| AppError::Parse("DB lock poisoned".into()))?;
        get_chapter_content(&db, &book_id, chapter_index)?.plain_text
    };
    let paths = state.paths.clone();
    let app_clone = app.clone();
    online_tts::generate_chapter_audio(
        &paths,
        &book_id,
        chapter_index,
        &plain_text,
        &voice_id,
        speed,
        move |ev| {
            let _ = app_clone.emit("chapter-audio-progress", ev);
        },
    )
    .await
}
