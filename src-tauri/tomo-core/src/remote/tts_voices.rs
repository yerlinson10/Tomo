use crate::error::{AppError, AppResult};
use crate::models::{AppPaths, TtsVoiceDownloadEvent, TtsVoiceStatus};
use crate::remote::shared_download_client;
use bzip2_rs::DecoderReader;
use futures_util::StreamExt;
use std::fs::File;
use std::io::{self, BufReader};
use std::path::{Component, Path, PathBuf};
use std::sync::OnceLock;
use tar::Archive;
use tokio::io::AsyncWriteExt;
use tokio::sync::Mutex;

#[derive(Clone, Copy, PartialEq, Eq)]
enum VoiceEngine {
    Kokoro,
    Piper,
}

impl VoiceEngine {
    fn as_str(self) -> &'static str {
        match self {
            VoiceEngine::Kokoro => "kokoro",
            VoiceEngine::Piper => "piper",
        }
    }
}

struct VoiceCatalogEntry {
    id: &'static str,
    storage_dir: &'static str,
    engine: VoiceEngine,
    label: &'static str,
    language: &'static str,
    quality: &'static str,
    size_mb: u32,
    url: &'static str,
    speaker_id: Option<i32>,
    kokoro_lang: Option<&'static str>,
}

const KOKORO_INT8_URL: &str = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-int8-multi-lang-v1_0.tar.bz2";
const KOKORO_STORAGE_DIR: &str = "kokoro-int8-multi-lang-v1_0";

const VOICE_CATALOG: &[VoiceCatalogEntry] = &[
    VoiceCatalogEntry {
        id: "kokoro-es-dora",
        storage_dir: KOKORO_STORAGE_DIR,
        engine: VoiceEngine::Kokoro,
        label: "Kokoro-82M · Dora (Español)",
        language: "es-ES",
        quality: "Kokoro INT8",
        size_mb: 126,
        url: KOKORO_INT8_URL,
        speaker_id: Some(28),
        kokoro_lang: Some("es"),
    },
    VoiceCatalogEntry {
        id: "kokoro-es-alex",
        storage_dir: KOKORO_STORAGE_DIR,
        engine: VoiceEngine::Kokoro,
        label: "Kokoro-82M · Alex (Español)",
        language: "es-ES",
        quality: "Kokoro INT8",
        size_mb: 126,
        url: KOKORO_INT8_URL,
        speaker_id: Some(29),
        kokoro_lang: Some("es"),
    },
    VoiceCatalogEntry {
        id: "kokoro-en-heart",
        storage_dir: KOKORO_STORAGE_DIR,
        engine: VoiceEngine::Kokoro,
        label: "Kokoro-82M · Heart (Inglés)",
        language: "en-US",
        quality: "Kokoro INT8",
        size_mb: 126,
        url: KOKORO_INT8_URL,
        speaker_id: Some(3),
        kokoro_lang: Some("en"),
    },
    VoiceCatalogEntry {
        id: "es_MX-claude-high",
        storage_dir: "es_MX-claude-high",
        engine: VoiceEngine::Piper,
        label: "Español (México) · Claude",
        language: "es-MX",
        quality: "Alta",
        size_mb: 64,
        url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-es_MX-claude-high.tar.bz2",
        speaker_id: None,
        kokoro_lang: None,
    },
    VoiceCatalogEntry {
        id: "es_ES-davefx-medium",
        storage_dir: "es_ES-davefx-medium",
        engine: VoiceEngine::Piper,
        label: "Español (España) · DaveFX",
        language: "es-ES",
        quality: "Media",
        size_mb: 64,
        url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-es_ES-davefx-medium.tar.bz2",
        speaker_id: None,
        kokoro_lang: None,
    },
    VoiceCatalogEntry {
        id: "es_ES-sharvard-medium",
        storage_dir: "es_ES-sharvard-medium",
        engine: VoiceEngine::Piper,
        label: "Español (España) · Sharvard",
        language: "es-ES",
        quality: "Media",
        size_mb: 77,
        url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-es_ES-sharvard-medium.tar.bz2",
        speaker_id: None,
        kokoro_lang: None,
    },
    VoiceCatalogEntry {
        id: "es_ES-carlfm-x_low",
        storage_dir: "es_ES-carlfm-x_low",
        engine: VoiceEngine::Piper,
        label: "Español (España) · CarlFM",
        language: "es-ES",
        quality: "Ligera",
        size_mb: 25,
        url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-es_ES-carlfm-x_low.tar.bz2",
        speaker_id: None,
        kokoro_lang: None,
    },
    VoiceCatalogEntry {
        id: "en_US-lessac-medium",
        storage_dir: "en_US-lessac-medium",
        engine: VoiceEngine::Piper,
        label: "Inglés (EE. UU.) · Lessac",
        language: "en-US",
        quality: "Media",
        size_mb: 64,
        url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-en_US-lessac-medium.tar.bz2",
        speaker_id: None,
        kokoro_lang: None,
    },
];

fn find_catalog_entry(voice_id: &str) -> AppResult<&'static VoiceCatalogEntry> {
    VOICE_CATALOG
        .iter()
        .find(|v| v.id == voice_id)
        .ok_or_else(|| AppError::NotFound(format!("TTS voice not found: {voice_id}")))
}

struct InspectedVoiceFiles {
    model_path: String,
    tokens_path: String,
    data_dir: String,
    voices_path: Option<String>,
}

fn inspect_voice_dir(dir: &Path, engine: VoiceEngine) -> Option<InspectedVoiceFiles> {
    if !dir.is_dir() {
        return None;
    }
    let tokens = dir.join("tokens.txt");
    let data_dir = dir.join("espeak-ng-data");
    if !tokens.is_file() || !data_dir.is_dir() {
        return None;
    }
    let voices_path = match engine {
        VoiceEngine::Kokoro => {
            let vp = dir.join("voices.bin");
            if !vp.is_file() {
                return None;
            }
            Some(vp.to_string_lossy().into_owned())
        }
        VoiceEngine::Piper => None,
    };
    let entries = std::fs::read_dir(dir).ok()?;
    let mut model_path: Option<PathBuf> = None;
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_file() && p.extension().and_then(|e| e.to_str()) == Some("onnx") {
            // Prefer int8 quantized model when multiple .onnx files exist.
            let is_int8 = p
                .file_name()
                .and_then(|n| n.to_str())
                .map(|n| n.contains("int8"))
                .unwrap_or(false);
            if model_path.is_none() || is_int8 {
                model_path = Some(p);
                if is_int8 {
                    break;
                }
            }
        }
    }
    let model = model_path?;
    Some(InspectedVoiceFiles {
        model_path: model.to_string_lossy().into_owned(),
        tokens_path: tokens.to_string_lossy().into_owned(),
        data_dir: data_dir.to_string_lossy().into_owned(),
        voices_path,
    })
}

pub fn list_voices(paths: &AppPaths) -> Vec<TtsVoiceStatus> {
    VOICE_CATALOG
        .iter()
        .map(|entry| {
            let files = inspect_voice_dir(&paths.voice_dir(entry.storage_dir), entry.engine);
            let (installed, model_path, tokens_path, data_dir, voices_path) = match files {
                Some(f) => (
                    true,
                    Some(f.model_path),
                    Some(f.tokens_path),
                    Some(f.data_dir),
                    f.voices_path,
                ),
                None => (false, None, None, None, None),
            };
            TtsVoiceStatus {
                id: entry.id.to_string(),
                label: entry.label.to_string(),
                language: entry.language.to_string(),
                quality: entry.quality.to_string(),
                size_mb: entry.size_mb,
                installed,
                engine: entry.engine.as_str().to_string(),
                model_path,
                tokens_path,
                data_dir,
                voices_path,
                speaker_id: entry.speaker_id,
                kokoro_lang: entry.kokoro_lang.map(str::to_string),
            }
        })
        .collect()
}

fn strip_first_safe(path: &Path) -> AppResult<Option<PathBuf>> {
    let mut components = path.components();
    // Skip top-level archive folder (e.g. `vits-piper-es_ES-davefx-medium/`)
    if components.next().is_none() {
        return Ok(None);
    }
    let mut rel = PathBuf::new();
    for comp in components {
        match comp {
            Component::Normal(part) => rel.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(AppError::InvalidInput(format!(
                    "Unsafe path inside voice archive: {}",
                    path.display()
                )));
            }
        }
    }
    if rel.as_os_str().is_empty() {
        Ok(None)
    } else {
        Ok(Some(rel))
    }
}

fn extract_tar_bz2(archive_path: &Path, dest_dir: &Path) -> AppResult<()> {
    if dest_dir.exists() {
        let _ = std::fs::remove_dir_all(dest_dir);
    }
    std::fs::create_dir_all(dest_dir)?;

    let file = File::open(archive_path)?;
    let decoder = DecoderReader::new(BufReader::with_capacity(64 * 1024, file));
    let mut archive = Archive::new(decoder);

    for entry_res in archive
        .entries()
        .map_err(|e| AppError::Parse(format!("Invalid tar archive: {e}")))?
    {
        let mut entry = entry_res
            .map_err(|e| AppError::Parse(format!("Failed reading tar entry: {e}")))?;
        let raw_path = entry
            .path()
            .map_err(|e| AppError::Parse(format!("Invalid tar entry path: {e}")))?
            .into_owned();
        let Some(rel_path) = strip_first_safe(&raw_path)? else {
            continue;
        };
        let target = dest_dir.join(&rel_path);
        let entry_type = entry.header().entry_type();
        if entry_type.is_dir() {
            std::fs::create_dir_all(&target)?;
        } else if entry_type.is_file() {
            if let Some(parent) = target.parent() {
                std::fs::create_dir_all(parent)?;
            }
            let mut out = File::create(&target)?;
            io::copy(&mut entry, &mut out)?;
        }
    }

    Ok(())
}

pub async fn download_and_extract_voice<F>(
    paths: &AppPaths,
    voice_id: &str,
    on_progress: F,
) -> AppResult<TtsVoiceStatus>
where
    F: Fn(TtsVoiceDownloadEvent) + Send + Sync + 'static,
{
    let entry = find_catalog_entry(voice_id)?;
    paths.ensure_dirs()?;

    let part_path = paths
        .voices_dir
        .join(format!("{}.tar.bz2.part", entry.storage_dir));
    let staging_dir = paths.voices_dir.join(format!("{}.staging", entry.storage_dir));
    let final_dir = paths.voice_dir(entry.storage_dir);

    let cleanup = |part: &Path, staging: &Path| {
        let _ = std::fs::remove_file(part);
        let _ = std::fs::remove_dir_all(staging);
    };

    on_progress(TtsVoiceDownloadEvent {
        voice_id: entry.id.to_string(),
        stage: "downloading".to_string(),
        bytes_downloaded: 0,
        total_bytes: None,
        error: None,
    });

    let response = match shared_download_client().get(entry.url).send().await {
        Ok(resp) => match resp.error_for_status() {
            Ok(ok) => ok,
            Err(e) => {
                let err = AppError::from(e);
                on_progress(TtsVoiceDownloadEvent {
                    voice_id: entry.id.to_string(),
                    stage: "error".to_string(),
                    bytes_downloaded: 0,
                    total_bytes: None,
                    error: Some(err.to_string()),
                });
                return Err(err);
            }
        },
        Err(e) => {
            let err = AppError::from(e);
            on_progress(TtsVoiceDownloadEvent {
                voice_id: entry.id.to_string(),
                stage: "error".to_string(),
                bytes_downloaded: 0,
                total_bytes: None,
                error: Some(err.to_string()),
            });
            return Err(err);
        }
    };

    let total_bytes = response.content_length();
    let mut file = match tokio::fs::File::create(&part_path).await {
        Ok(f) => f,
        Err(e) => {
            let err = AppError::from(e);
            on_progress(TtsVoiceDownloadEvent {
                voice_id: entry.id.to_string(),
                stage: "error".to_string(),
                bytes_downloaded: 0,
                total_bytes,
                error: Some(err.to_string()),
            });
            return Err(err);
        }
    };

    let mut stream = response.bytes_stream();
    let mut downloaded: u64 = 0;
    let mut last_emitted: u64 = 0;
    const EMIT_STEP: u64 = 128 * 1024;

    while let Some(chunk_res) = stream.next().await {
        let chunk = match chunk_res {
            Ok(c) => c,
            Err(e) => {
                drop(file);
                cleanup(&part_path, &staging_dir);
                let err = AppError::from(e);
                on_progress(TtsVoiceDownloadEvent {
                    voice_id: entry.id.to_string(),
                    stage: "error".to_string(),
                    bytes_downloaded: downloaded,
                    total_bytes,
                    error: Some(err.to_string()),
                });
                return Err(err);
            }
        };
        if let Err(e) = file.write_all(&chunk).await {
            drop(file);
            cleanup(&part_path, &staging_dir);
            let err = AppError::from(e);
            on_progress(TtsVoiceDownloadEvent {
                voice_id: entry.id.to_string(),
                stage: "error".to_string(),
                bytes_downloaded: downloaded,
                total_bytes,
                error: Some(err.to_string()),
            });
            return Err(err);
        }
        downloaded += chunk.len() as u64;
        if downloaded - last_emitted >= EMIT_STEP || total_bytes == Some(downloaded) {
            last_emitted = downloaded;
            on_progress(TtsVoiceDownloadEvent {
                voice_id: entry.id.to_string(),
                stage: "downloading".to_string(),
                bytes_downloaded: downloaded,
                total_bytes,
                error: None,
            });
        }
    }

    if let Err(e) = file.flush().await {
        drop(file);
        cleanup(&part_path, &staging_dir);
        let err = AppError::from(e);
        on_progress(TtsVoiceDownloadEvent {
            voice_id: entry.id.to_string(),
            stage: "error".to_string(),
            bytes_downloaded: downloaded,
            total_bytes,
            error: Some(err.to_string()),
        });
        return Err(err);
    }
    drop(file);

    on_progress(TtsVoiceDownloadEvent {
        voice_id: entry.id.to_string(),
        stage: "extracting".to_string(),
        bytes_downloaded: downloaded,
        total_bytes,
        error: None,
    });

    let part_clone = part_path.clone();
    let staging_clone = staging_dir.clone();
    let extract_res = tokio::task::spawn_blocking(move || extract_tar_bz2(&part_clone, &staging_clone))
        .await
        .map_err(|e| AppError::Parse(format!("Voice extraction task panicked: {e}")))
        .and_then(|r| r);

    if let Err(err) = extract_res {
        cleanup(&part_path, &staging_dir);
        on_progress(TtsVoiceDownloadEvent {
            voice_id: entry.id.to_string(),
            stage: "error".to_string(),
            bytes_downloaded: downloaded,
            total_bytes,
            error: Some(err.to_string()),
        });
        return Err(err);
    }

    let _ = std::fs::remove_file(&part_path);

    if inspect_voice_dir(&staging_dir, entry.engine).is_none() {
        cleanup(&part_path, &staging_dir);
        let err = AppError::Parse(format!(
            "Downloaded voice archive {} is missing required model files",
            entry.id
        ));
        on_progress(TtsVoiceDownloadEvent {
            voice_id: entry.id.to_string(),
            stage: "error".to_string(),
            bytes_downloaded: downloaded,
            total_bytes,
            error: Some(err.to_string()),
        });
        return Err(err);
    }

    if final_dir.exists() {
        let _ = std::fs::remove_dir_all(&final_dir);
    }
    if let Err(e) = std::fs::rename(&staging_dir, &final_dir) {
        cleanup(&part_path, &staging_dir);
        let err = AppError::from(e);
        on_progress(TtsVoiceDownloadEvent {
            voice_id: entry.id.to_string(),
            stage: "error".to_string(),
            bytes_downloaded: downloaded,
            total_bytes,
            error: Some(err.to_string()),
        });
        return Err(err);
    }

    let status = list_voices(paths)
        .into_iter()
        .find(|v| v.id == entry.id)
        .ok_or_else(|| AppError::NotFound(format!("TTS voice {}", entry.id)))?;

    // On desktop, pre-install the local sherpa-onnx TTS runtime while online so
    // the downloaded voice works completely offline right away.
    #[cfg(not(target_os = "android"))]
    {
        if let Err(err) = ensure_desktop_runtime(paths).await {
            on_progress(TtsVoiceDownloadEvent {
                voice_id: entry.id.to_string(),
                stage: "error".to_string(),
                bytes_downloaded: downloaded,
                total_bytes,
                error: Some(format!("Voz instalada, pero falló el motor offline: {err}")),
            });
            return Err(err);
        }
    }

    on_progress(TtsVoiceDownloadEvent {
        voice_id: entry.id.to_string(),
        stage: "ready".to_string(),
        bytes_downloaded: downloaded,
        total_bytes,
        error: None,
    });

    Ok(status)
}

#[cfg(not(target_os = "android"))]
const SHERPA_RUNTIME_DIR_NAME: &str = "runtime-v1.13.8";

#[cfg(not(target_os = "android"))]
fn desktop_runtime_archive_url() -> AppResult<&'static str> {
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    {
        Ok("https://github.com/k2-fsa/sherpa-onnx/releases/download/v1.13.8/sherpa-onnx-v1.13.8-win-x64-shared-MT-MinSizeRel.tar.bz2")
    }
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    {
        Ok("https://github.com/k2-fsa/sherpa-onnx/releases/download/v1.13.8/sherpa-onnx-v1.13.8-linux-x64-shared.tar.bz2")
    }
    #[cfg(target_os = "macos")]
    {
        Ok("https://github.com/k2-fsa/sherpa-onnx/releases/download/v1.13.8/sherpa-onnx-v1.13.8-osx-universal2-shared.tar.bz2")
    }
    #[cfg(not(any(
        all(target_os = "windows", target_arch = "x86_64"),
        all(target_os = "linux", target_arch = "x86_64"),
        target_os = "macos"
    )))]
    {
        Err(AppError::UnsupportedFormat(
            "Motor de voz offline no soportado en esta arquitectura".to_string(),
        ))
    }
}

#[cfg(not(target_os = "android"))]
fn desktop_runtime_bin_path(runtime_dir: &Path) -> PathBuf {
    #[cfg(target_os = "windows")]
    let bin_name = "sherpa-onnx-offline-tts.exe";
    #[cfg(not(target_os = "windows"))]
    let bin_name = "sherpa-onnx-offline-tts";
    runtime_dir.join("bin").join(bin_name)
}

#[cfg(not(target_os = "android"))]
fn should_extract_runtime_rel_path(rel: &Path) -> bool {
    let mut comps = rel.components();
    let Some(Component::Normal(first)) = comps.next() else {
        return false;
    };
    let first = first.to_string_lossy();
    let file_name = rel
        .file_name()
        .map(|n| n.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();

    if first == "bin" {
        return file_name == "sherpa-onnx-offline-tts"
            || file_name == "sherpa-onnx-offline-tts.exe"
            || file_name.ends_with(".dll");
    }
    if first == "lib" {
        if file_name.ends_with(".a") || file_name.ends_with(".lib") {
            return false;
        }
        return file_name.contains(".so")
            || file_name.ends_with(".dylib")
            || file_name.ends_with(".dll");
    }
    false
}

#[cfg(not(target_os = "android"))]
fn extract_runtime_tar_bz2(archive_path: &Path, dest_dir: &Path) -> AppResult<()> {
    if dest_dir.exists() {
        let _ = std::fs::remove_dir_all(dest_dir);
    }
    std::fs::create_dir_all(dest_dir)?;

    let file = File::open(archive_path)?;
    let decoder = DecoderReader::new(BufReader::with_capacity(64 * 1024, file));
    let mut archive = Archive::new(decoder);

    for entry_res in archive
        .entries()
        .map_err(|e| AppError::Parse(format!("Invalid runtime tar archive: {e}")))?
    {
        let mut entry = entry_res
            .map_err(|e| AppError::Parse(format!("Failed reading runtime tar entry: {e}")))?;
        let raw_path = entry
            .path()
            .map_err(|e| AppError::Parse(format!("Invalid runtime tar path: {e}")))?
            .into_owned();
        let Some(rel_path) = strip_first_safe(&raw_path)? else {
            continue;
        };
        if !should_extract_runtime_rel_path(&rel_path) {
            continue;
        }
        let target = dest_dir.join(&rel_path);
        let entry_type = entry.header().entry_type();
        if entry_type.is_file() {
            if let Some(parent) = target.parent() {
                std::fs::create_dir_all(parent)?;
            }
            let mut out = File::create(&target)?;
            io::copy(&mut entry, &mut out)?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                if rel_path.starts_with("bin") {
                    let _ = std::fs::set_permissions(&target, std::fs::Permissions::from_mode(0o755));
                }
            }
        } else if entry_type.is_symlink() {
            #[cfg(unix)]
            {
                if let Ok(Some(link_target)) = entry.link_name() {
                    if let Some(parent) = target.parent() {
                        std::fs::create_dir_all(parent)?;
                    }
                    let _ = std::fs::remove_file(&target);
                    let _ = std::os::unix::fs::symlink(link_target.as_ref(), &target);
                }
            }
        }
    }

    Ok(())
}

#[cfg(not(target_os = "android"))]
fn runtime_lock() -> &'static Mutex<()> {
    static LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| Mutex::new(()))
}

#[cfg(not(target_os = "android"))]
pub async fn ensure_desktop_runtime(paths: &AppPaths) -> AppResult<PathBuf> {
    let runtime_dir = paths.voices_dir.join(SHERPA_RUNTIME_DIR_NAME);
    let bin_path = desktop_runtime_bin_path(&runtime_dir);
    if bin_path.is_file() {
        return Ok(bin_path);
    }

    let _guard = runtime_lock().lock().await;
    if bin_path.is_file() {
        return Ok(bin_path);
    }

    paths.ensure_dirs()?;
    let url = desktop_runtime_archive_url()?;
    let part_path = paths.voices_dir.join("sherpa-runtime.tar.bz2.part");
    let staging_dir = paths.voices_dir.join("sherpa-runtime.staging");

    let cleanup = |part: &Path, staging: &Path| {
        let _ = std::fs::remove_file(part);
        let _ = std::fs::remove_dir_all(staging);
    };

    let response = shared_download_client()
        .get(url)
        .send()
        .await?
        .error_for_status()?;

    let mut file = tokio::fs::File::create(&part_path).await?;
    let mut stream = response.bytes_stream();
    while let Some(chunk_res) = stream.next().await {
        let chunk = match chunk_res {
            Ok(c) => c,
            Err(e) => {
                drop(file);
                cleanup(&part_path, &staging_dir);
                return Err(AppError::from(e));
            }
        };
        if let Err(e) = file.write_all(&chunk).await {
            drop(file);
            cleanup(&part_path, &staging_dir);
            return Err(AppError::from(e));
        }
    }
    file.flush().await?;
    drop(file);

    let part_clone = part_path.clone();
    let staging_clone = staging_dir.clone();
    let extract_res = tokio::task::spawn_blocking(move || {
        extract_runtime_tar_bz2(&part_clone, &staging_clone)
    })
    .await
    .map_err(|e| AppError::Parse(format!("Runtime extraction task panicked: {e}")))
    .and_then(|r| r);

    let _ = std::fs::remove_file(&part_path);
    if let Err(err) = extract_res {
        cleanup(&part_path, &staging_dir);
        return Err(err);
    }

    let staged_bin = desktop_runtime_bin_path(&staging_dir);
    if !staged_bin.is_file() {
        cleanup(&part_path, &staging_dir);
        return Err(AppError::Parse(
            "El paquete de sherpa-onnx no contiene sherpa-onnx-offline-tts".to_string(),
        ));
    }

    if runtime_dir.exists() {
        let _ = std::fs::remove_dir_all(&runtime_dir);
    }
    std::fs::rename(&staging_dir, &runtime_dir)?;

    Ok(bin_path)
}

pub async fn synthesize_offline_tts(
    paths: &AppPaths,
    voice_id: &str,
    text: &str,
    speed: f32,
) -> AppResult<Vec<u8>> {
    #[cfg(target_os = "android")]
    {
        let _ = (paths, voice_id, text, speed);
        Err(AppError::UnsupportedFormat(
            "En Android la voz offline se reproduce mediante el puente nativo".to_string(),
        ))
    }

    #[cfg(not(target_os = "android"))]
    {
        let entry = find_catalog_entry(voice_id)?;
        let Some(files) = inspect_voice_dir(&paths.voice_dir(entry.storage_dir), entry.engine)
        else {
            return Err(AppError::NotFound(format!(
                "La voz offline '{voice_id}' no está instalada"
            )));
        };

        let cleaned: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
        if cleaned.is_empty() {
            return Err(AppError::InvalidInput("Texto vacío para sintetizar".to_string()));
        }
        // Prevent sherpa-onnx CLI flag parser from treating leading '-' as an option.
        let safe_text = if cleaned.starts_with('-') {
            format!(" {cleaned}")
        } else {
            cleaned
        };

        let bin_path = ensure_desktop_runtime(paths).await?;
        let runtime_dir = paths.voices_dir.join(SHERPA_RUNTIME_DIR_NAME);
        let safe_speed = speed.clamp(0.5, 2.0);
        let length_scale = format!("{:.3}", 1.0 / safe_speed);
        let wav_path = std::env::temp_dir().join(format!("tomo-tts-{}.wav", uuid::Uuid::new_v4()));

        let engine = entry.engine;
        let speaker_id = entry.speaker_id;
        let kokoro_lang = entry.kokoro_lang;
        let wav_path_clone = wav_path.clone();
        let output = tokio::task::spawn_blocking(move || -> AppResult<Vec<u8>> {
            let mut cmd = std::process::Command::new(&bin_path);
            match engine {
                VoiceEngine::Kokoro => {
                    let voices_path = files.voices_path.ok_or_else(|| {
                        AppError::NotFound("voices.bin no encontrado para Kokoro-82M".to_string())
                    })?;
                    cmd.arg(format!("--kokoro-model={}", files.model_path))
                        .arg(format!("--kokoro-voices={voices_path}"))
                        .arg(format!("--kokoro-tokens={}", files.tokens_path))
                        .arg(format!("--kokoro-data-dir={}", files.data_dir))
                        .arg(format!("--kokoro-length-scale={length_scale}"));
                    if let Some(lang) = kokoro_lang {
                        cmd.arg(format!("--kokoro-lang={lang}"));
                    }
                    if let Some(sid) = speaker_id {
                        cmd.arg(format!("--sid={sid}"));
                    }
                }
                VoiceEngine::Piper => {
                    cmd.arg(format!("--vits-model={}", files.model_path))
                        .arg(format!("--vits-tokens={}", files.tokens_path))
                        .arg(format!("--vits-data-dir={}", files.data_dir))
                        .arg(format!("--vits-length-scale={length_scale}"));
                }
            }
            cmd.arg("--num-threads=2")
                .arg(format!("--output-filename={}", wav_path_clone.display()))
                .arg(&safe_text);

            #[cfg(target_os = "windows")]
            {
                use std::os::windows::process::CommandExt;
                const CREATE_NO_WINDOW: u32 = 0x0800_0000;
                cmd.creation_flags(CREATE_NO_WINDOW);
            }

            #[cfg(target_os = "linux")]
            {
                let lib_dir = runtime_dir.join("lib");
                let existing = std::env::var("LD_LIBRARY_PATH").unwrap_or_default();
                let new_val = if existing.is_empty() {
                    lib_dir.to_string_lossy().into_owned()
                } else {
                    format!("{}:{existing}", lib_dir.display())
                };
                cmd.env("LD_LIBRARY_PATH", new_val);
            }

            #[cfg(target_os = "macos")]
            {
                let lib_dir = runtime_dir.join("lib");
                let existing = std::env::var("DYLD_LIBRARY_PATH").unwrap_or_default();
                let new_val = if existing.is_empty() {
                    lib_dir.to_string_lossy().into_owned()
                } else {
                    format!("{}:{existing}", lib_dir.display())
                };
                cmd.env("DYLD_LIBRARY_PATH", new_val);
            }

            let out = cmd.output().map_err(|e| {
                AppError::Parse(format!("No se pudo ejecutar sherpa-onnx-offline-tts: {e}"))
            })?;

            if !out.status.success() {
                let _ = std::fs::remove_file(&wav_path_clone);
                let stderr = String::from_utf8_lossy(&out.stderr);
                let stdout = String::from_utf8_lossy(&out.stdout);
                let detail = if !stderr.trim().is_empty() {
                    stderr.trim()
                } else {
                    stdout.trim()
                };
                return Err(AppError::Parse(format!(
                    "Error al sintetizar voz offline: {detail}"
                )));
            }

            let bytes = std::fs::read(&wav_path_clone)?;
            let _ = std::fs::remove_file(&wav_path_clone);
            Ok(bytes)
        })
        .await
        .map_err(|e| AppError::Parse(format!("TTS synthesis task panicked: {e}")))??;

        Ok(output)
    }
}

pub fn delete_voice(paths: &AppPaths, voice_id: &str) -> AppResult<()> {
    let entry = find_catalog_entry(voice_id)?;
    let dir = paths.voice_dir(entry.storage_dir);
    if dir.exists() {
        std::fs::remove_dir_all(&dir)?;
    }
    let part = paths
        .voices_dir
        .join(format!("{}.tar.bz2.part", entry.storage_dir));
    if part.exists() {
        let _ = std::fs::remove_file(part);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn list_voices_detects_uninstalled_and_installed_voices() {
        let tmp = tempdir().unwrap();
        let paths = AppPaths::from_root(tmp.path().to_path_buf());
        paths.ensure_dirs().unwrap();

        let initial = list_voices(&paths);
        assert_eq!(initial.len(), VOICE_CATALOG.len());
        assert!(initial.iter().all(|v| !v.installed));

        let vdir = paths.voice_dir("es_ES-davefx-medium");
        std::fs::create_dir_all(vdir.join("espeak-ng-data")).unwrap();
        std::fs::write(vdir.join("es_ES-davefx-medium.onnx"), b"fake").unwrap();
        std::fs::write(vdir.join("tokens.txt"), b"a 1\n").unwrap();

        let updated = list_voices(&paths);
        let dave = updated
            .iter()
            .find(|v| v.id == "es_ES-davefx-medium")
            .unwrap();
        assert!(dave.installed);
        assert!(dave
            .model_path
            .as_deref()
            .unwrap()
            .ends_with("es_ES-davefx-medium.onnx"));
        assert!(dave.tokens_path.as_deref().unwrap().ends_with("tokens.txt"));
        assert!(dave
            .data_dir
            .as_deref()
            .unwrap()
            .ends_with("espeak-ng-data"));

        delete_voice(&paths, "es_ES-davefx-medium").unwrap();
        let after_delete = list_voices(&paths);
        assert!(after_delete.iter().all(|v| !v.installed));
    }

    #[test]
    fn strip_first_safe_rejects_path_traversal() {
        assert!(strip_first_safe(Path::new("top/../escape")).is_err());
        assert_eq!(
            strip_first_safe(Path::new("top/espeak-ng-data/es_dict")).unwrap(),
            Some(PathBuf::from("espeak-ng-data/es_dict"))
        );
        assert_eq!(strip_first_safe(Path::new("top")).unwrap(), None);
    }
}
