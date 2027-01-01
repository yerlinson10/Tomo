use crate::error::{AppError, AppResult};
use crate::models::{AppPaths, TtsVoiceDownloadEvent, TtsVoiceStatus};
use crate::remote::shared_download_client;
use bzip2_rs::DecoderReader;
use futures_util::StreamExt;
use std::fs::File;
use std::io::{self, BufReader};
use std::path::{Component, Path, PathBuf};
use tar::Archive;
use tokio::io::AsyncWriteExt;

struct VoiceCatalogEntry {
    id: &'static str,
    label: &'static str,
    language: &'static str,
    quality: &'static str,
    size_mb: u32,
    url: &'static str,
}

const VOICE_CATALOG: &[VoiceCatalogEntry] = &[
    VoiceCatalogEntry {
        id: "es_ES-davefx-medium",
        label: "Español (España) · DaveFX",
        language: "es-ES",
        quality: "Media",
        size_mb: 64,
        url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-es_ES-davefx-medium.tar.bz2",
    },
    VoiceCatalogEntry {
        id: "es_MX-claude-high",
        label: "Español (México) · Claude",
        language: "es-MX",
        quality: "Alta",
        size_mb: 64,
        url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-es_MX-claude-high.tar.bz2",
    },
    VoiceCatalogEntry {
        id: "es_ES-carlfm-x_low",
        label: "Español (España) · CarlFM",
        language: "es-ES",
        quality: "Ligera",
        size_mb: 25,
        url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-es_ES-carlfm-x_low.tar.bz2",
    },
    VoiceCatalogEntry {
        id: "es_ES-sharvard-medium",
        label: "Español (España) · Sharvard",
        language: "es-ES",
        quality: "Media",
        size_mb: 77,
        url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-es_ES-sharvard-medium.tar.bz2",
    },
    VoiceCatalogEntry {
        id: "en_US-lessac-medium",
        label: "Inglés (EE. UU.) · Lessac",
        language: "en-US",
        quality: "Media",
        size_mb: 64,
        url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-en_US-lessac-medium.tar.bz2",
    },
];

fn find_catalog_entry(voice_id: &str) -> AppResult<&'static VoiceCatalogEntry> {
    VOICE_CATALOG
        .iter()
        .find(|v| v.id == voice_id)
        .ok_or_else(|| AppError::NotFound(format!("TTS voice not found: {voice_id}")))
}

fn inspect_voice_dir(dir: &Path) -> Option<(String, String, String)> {
    if !dir.is_dir() {
        return None;
    }
    let tokens = dir.join("tokens.txt");
    let data_dir = dir.join("espeak-ng-data");
    if !tokens.is_file() || !data_dir.is_dir() {
        return None;
    }
    let entries = std::fs::read_dir(dir).ok()?;
    let mut model_path: Option<PathBuf> = None;
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_file() && p.extension().and_then(|e| e.to_str()) == Some("onnx") {
            model_path = Some(p);
            break;
        }
    }
    let model = model_path?;
    Some((
        model.to_string_lossy().into_owned(),
        tokens.to_string_lossy().into_owned(),
        data_dir.to_string_lossy().into_owned(),
    ))
}

pub fn list_voices(paths: &AppPaths) -> Vec<TtsVoiceStatus> {
    VOICE_CATALOG
        .iter()
        .map(|entry| {
            let files = inspect_voice_dir(&paths.voice_dir(entry.id));
            let (installed, model_path, tokens_path, data_dir) = match files {
                Some((m, t, d)) => (true, Some(m), Some(t), Some(d)),
                None => (false, None, None, None),
            };
            TtsVoiceStatus {
                id: entry.id.to_string(),
                label: entry.label.to_string(),
                language: entry.language.to_string(),
                quality: entry.quality.to_string(),
                size_mb: entry.size_mb,
                installed,
                model_path,
                tokens_path,
                data_dir,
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

    let part_path = paths.voices_dir.join(format!("{}.tar.bz2.part", entry.id));
    let staging_dir = paths.voices_dir.join(format!("{}.staging", entry.id));
    let final_dir = paths.voice_dir(entry.id);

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

    if inspect_voice_dir(&staging_dir).is_none() {
        cleanup(&part_path, &staging_dir);
        let err = AppError::Parse(format!(
            "Downloaded voice archive {} is missing .onnx, tokens.txt, or espeak-ng-data",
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

    on_progress(TtsVoiceDownloadEvent {
        voice_id: entry.id.to_string(),
        stage: "ready".to_string(),
        bytes_downloaded: downloaded,
        total_bytes,
        error: None,
    });

    Ok(status)
}

pub fn delete_voice(paths: &AppPaths, voice_id: &str) -> AppResult<()> {
    let entry = find_catalog_entry(voice_id)?;
    let dir = paths.voice_dir(entry.id);
    if dir.exists() {
        std::fs::remove_dir_all(&dir)?;
    }
    let part = paths.voices_dir.join(format!("{}.tar.bz2.part", entry.id));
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
