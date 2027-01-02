use crate::android_update;
use std::path::PathBuf;
use tauri::{AppHandle, Emitter, Manager};
use tomo_core::error::{AppError, AppResult};
use tomo_core::update::{
    self, DownloadedUpdate, UpdateCheckResult, UpdateManifest, UpdateProgressEvent,
};

fn updates_dir(app: &AppHandle) -> AppResult<PathBuf> {
    let cache = app
        .path()
        .app_cache_dir()
        .map_err(|e| AppError::Parse(format!("No se pudo resolver la caché de la app: {e}")))?;
    Ok(cache.join("updates"))
}

fn current_version(app: &AppHandle) -> String {
    app.package_info().version.to_string()
}

#[tauri::command]
pub fn get_app_version(app: AppHandle) -> AppResult<String> {
    Ok(current_version(&app))
}

#[tauri::command]
pub async fn check_for_update(app: AppHandle) -> AppResult<UpdateCheckResult> {
    update::check_for_update(&current_version(&app)).await
}

#[tauri::command]
pub async fn download_update(
    app: AppHandle,
    manifest: UpdateManifest,
) -> AppResult<DownloadedUpdate> {
    update::validate_manifest(&manifest, false)?;
    if !update::is_newer_version(&current_version(&app), &manifest.version)? {
        return Err(AppError::InvalidInput(
            "La versión publicada no es más reciente que la instalada".into(),
        ));
    }

    let dir = updates_dir(&app)?;
    update::cleanup_stale_updates(&dir, Some(&manifest.version))?;
    let emitter = app.clone();
    let version = manifest.version.clone();
    let result = update::download_update_apk(&dir, &manifest, false, move |ev| {
        let _ = emitter.emit("update-progress", ev);
    })
    .await;

    match result {
        Ok(downloaded) => {
            android_update::verify_apk(&downloaded.apk_path).or_else(|err| {
                // Desktop builds cannot inspect APK signatures; keep the verified file.
                if cfg!(target_os = "android") {
                    let _ = std::fs::remove_file(&downloaded.apk_path);
                    Err(err)
                } else {
                    Ok(())
                }
            })?;
            Ok(downloaded)
        }
        Err(err) => {
            let _ = app.emit(
                "update-progress",
                UpdateProgressEvent {
                    stage: "error".into(),
                    bytes_downloaded: 0,
                    total_bytes: None,
                    version: Some(version),
                    error: Some(err.to_string()),
                },
            );
            Err(err)
        }
    }
}

#[tauri::command]
pub fn can_install_packages() -> AppResult<bool> {
    android_update::can_install()
}

#[tauri::command]
pub fn request_install_permission() -> AppResult<()> {
    android_update::request_install_permission()
}

#[tauri::command]
pub fn install_update(app: AppHandle, apk_path: String) -> AppResult<()> {
    let dir = updates_dir(&app)?;
    let path = PathBuf::from(&apk_path);
    let dir_canon = dir.canonicalize().unwrap_or(dir.clone());
    let path_canon = path.canonicalize().unwrap_or(path.clone());
    if !path_canon.starts_with(&dir_canon) {
        return Err(AppError::InvalidInput(
            "La ruta del APK de actualización no es válida".into(),
        ));
    }
    if !path.is_file() {
        return Err(AppError::NotFound(
            "No se encontró el APK descargado".into(),
        ));
    }
    android_update::install_apk(&apk_path)
}

#[tauri::command]
pub fn get_cached_update(app: AppHandle) -> AppResult<Option<DownloadedUpdate>> {
    let dir = updates_dir(&app)?;
    if !dir.exists() {
        return Ok(None);
    }
    let current = current_version(&app);
    let mut newest: Option<DownloadedUpdate> = None;
    for entry in std::fs::read_dir(&dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("apk") {
            continue;
        }
        let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
        let version = name
            .strip_prefix("Tomo-v")
            .and_then(|rest| rest.strip_suffix("-android-arm64.apk"));
        let Some(version) = version else { continue };
        if !update::is_newer_version(&current, version).unwrap_or(false) {
            continue;
        }
        newest = Some(DownloadedUpdate {
            version: version.to_string(),
            apk_path: path.to_string_lossy().into_owned(),
            sha256: update::sha256_file(&path).unwrap_or_default(),
        });
    }
    Ok(newest)
}
