use crate::error::{AppError, AppResult};
use crate::remote::shared_download_client;
use futures_util::StreamExt;
use semver::Version;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::Path;
use std::time::{Duration, Instant};
use tokio::io::AsyncWriteExt;
use url::Url;

pub const LATEST_MANIFEST_URL: &str =
    "https://github.com/yerlinson10/Tomo/releases/latest/download/latest.json";
pub const APP_PACKAGE_ID: &str = "com.tomo.reader";
pub const UPDATE_MIN_SDK: u32 = 24;

const ALLOWED_HOSTS: &[&str] = &[
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
    "github-releases.githubusercontent.com",
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateManifest {
    pub version: String,
    pub version_code: i64,
    pub notes: String,
    pub apk_url: String,
    pub sha256: String,
    pub min_sdk: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub update_available: bool,
    pub manifest: Option<UpdateManifest>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgressEvent {
    pub stage: String,
    pub bytes_downloaded: u64,
    pub total_bytes: Option<u64>,
    pub version: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadedUpdate {
    pub version: String,
    pub apk_path: String,
    pub sha256: String,
}

pub fn parse_manifest(raw: &str) -> AppResult<UpdateManifest> {
    let manifest: UpdateManifest = serde_json::from_str(raw)?;
    validate_manifest(&manifest, false)?;
    Ok(manifest)
}

pub fn validate_manifest(manifest: &UpdateManifest, allow_test_http: bool) -> AppResult<()> {
    parse_version(&manifest.version)?;
    if manifest.version_code <= 1 {
        return Err(AppError::InvalidInput(
            "El manifiesto de actualización tiene un versionCode inválido".into(),
        ));
    }
    if manifest.sha256.len() != 64 || !manifest.sha256.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err(AppError::InvalidInput(
            "El manifiesto de actualización no incluye un SHA-256 válido".into(),
        ));
    }
    if manifest.min_sdk == 0 {
        return Err(AppError::InvalidInput("minSdk inválido".into()));
    }
    validate_download_url(&manifest.apk_url, allow_test_http)?;
    Ok(())
}

pub fn parse_version(raw: &str) -> AppResult<Version> {
    let trimmed = raw.trim().trim_start_matches('v');
    Version::parse(trimmed).map_err(|e| AppError::Parse(format!("Versión inválida ({raw}): {e}")))
}

pub fn is_newer_version(current: &str, candidate: &str) -> AppResult<bool> {
    Ok(parse_version(candidate)? > parse_version(current)?)
}

pub fn version_code_for(version: &str) -> AppResult<i64> {
    let parsed = parse_version(version)?;
    Ok((parsed.major as i64) * 1_000_000 + (parsed.minor as i64) * 1_000 + parsed.patch as i64)
}

pub fn validate_download_url(raw: &str, allow_test_http: bool) -> AppResult<Url> {
    let url = Url::parse(raw)?;
    if allow_test_http && url.scheme() == "http" {
        let host = url.host_str().unwrap_or("");
        if host == "127.0.0.1" || host == "localhost" {
            return Ok(url);
        }
    }
    if url.scheme() != "https" {
        return Err(AppError::InvalidInput(
            "Las actualizaciones solo pueden descargarse por HTTPS".into(),
        ));
    }
    let host = url.host_str().unwrap_or("");
    let allowed = ALLOWED_HOSTS.iter().any(|allowed| host == *allowed)
        || host.ends_with(".githubusercontent.com");
    if !allowed {
        return Err(AppError::InvalidInput(format!(
            "Host de actualización no permitido: {host}"
        )));
    }
    Ok(url)
}

pub fn sha256_file(path: &Path) -> AppResult<String> {
    let bytes = std::fs::read(path)?;
    Ok(sha256_bytes(&bytes))
}

pub fn sha256_bytes(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hex::encode(hasher.finalize())
}

pub fn verify_sha256(path: &Path, expected: &str) -> AppResult<()> {
    let actual = sha256_file(path)?;
    if !actual.eq_ignore_ascii_case(expected.trim()) {
        return Err(AppError::InvalidInput(
            "El APK descargado no coincide con la huella publicada".into(),
        ));
    }
    Ok(())
}

pub async fn fetch_latest_manifest(allow_test_http: bool) -> AppResult<UpdateManifest> {
    fetch_manifest_from(LATEST_MANIFEST_URL, allow_test_http).await
}

pub async fn fetch_manifest_from(url: &str, allow_test_http: bool) -> AppResult<UpdateManifest> {
    validate_download_url(url, allow_test_http)?;
    let response = shared_download_client()
        .get(url)
        .send()
        .await?
        .error_for_status()?;
    let raw = response.text().await?;
    let manifest: UpdateManifest = serde_json::from_str(&raw)?;
    validate_manifest(&manifest, allow_test_http)?;
    Ok(manifest)
}

pub async fn check_for_update(current_version: &str) -> AppResult<UpdateCheckResult> {
    check_for_update_from(current_version, LATEST_MANIFEST_URL, false).await
}

pub async fn check_for_update_from(
    current_version: &str,
    manifest_url: &str,
    allow_test_http: bool,
) -> AppResult<UpdateCheckResult> {
    let manifest = fetch_manifest_from(manifest_url, allow_test_http).await?;
    let update_available = is_newer_version(current_version, &manifest.version)?;
    Ok(UpdateCheckResult {
        current_version: current_version.trim().trim_start_matches('v').to_string(),
        update_available,
        manifest: if update_available { Some(manifest) } else { None },
    })
}

pub fn apk_filename(version: &str) -> AppResult<String> {
    let parsed = parse_version(version)?;
    Ok(format!("Tomo-v{parsed}-android-arm64.apk"))
}

pub async fn download_update_apk<F>(
    updates_dir: &Path,
    manifest: &UpdateManifest,
    allow_test_http: bool,
    mut on_progress: F,
) -> AppResult<DownloadedUpdate>
where
    F: FnMut(UpdateProgressEvent) + Send,
{
    validate_manifest(manifest, allow_test_http)?;
    std::fs::create_dir_all(updates_dir)?;

    let file_name = apk_filename(&manifest.version)?;
    let final_path = updates_dir.join(&file_name);
    let part_path = updates_dir.join(format!("{file_name}.part"));

    if final_path.exists() && verify_sha256(&final_path, &manifest.sha256).is_ok() {
        on_progress(UpdateProgressEvent {
            stage: "ready".into(),
            bytes_downloaded: std::fs::metadata(&final_path)?.len(),
            total_bytes: Some(std::fs::metadata(&final_path)?.len()),
            version: Some(manifest.version.clone()),
            error: None,
        });
        return Ok(DownloadedUpdate {
            version: manifest.version.clone(),
            apk_path: final_path.to_string_lossy().into_owned(),
            sha256: manifest.sha256.clone(),
        });
    }

    let resp = shared_download_client()
        .get(&manifest.apk_url)
        .send()
        .await?
        .error_for_status()?;
    let total_bytes = resp.content_length();
    let mut file = tokio::fs::File::create(&part_path).await?;
    let mut stream = resp.bytes_stream();
    let mut downloaded: u64 = 0;
    let mut last_emit = Instant::now() - Duration::from_secs(1);

    let result: AppResult<()> = async {
        while let Some(chunk) = stream.next().await {
            let bytes = chunk?;
            file.write_all(&bytes).await?;
            downloaded += bytes.len() as u64;
            if last_emit.elapsed() >= Duration::from_millis(150) {
                on_progress(UpdateProgressEvent {
                    stage: "downloading".into(),
                    bytes_downloaded: downloaded,
                    total_bytes,
                    version: Some(manifest.version.clone()),
                    error: None,
                });
                last_emit = Instant::now();
            }
        }
        file.flush().await?;
        drop(file);
        Ok(())
    }
    .await;

    if let Err(err) = result {
        let _ = tokio::fs::remove_file(&part_path).await;
        return Err(err);
    }

    if let Err(err) = verify_sha256(&part_path, &manifest.sha256) {
        let _ = tokio::fs::remove_file(&part_path).await;
        let _ = tokio::fs::remove_file(&final_path).await;
        return Err(err);
    }

    if final_path.exists() {
        tokio::fs::remove_file(&final_path).await?;
    }
    tokio::fs::rename(&part_path, &final_path).await?;

    on_progress(UpdateProgressEvent {
        stage: "ready".into(),
        bytes_downloaded: downloaded,
        total_bytes: total_bytes.or(Some(downloaded)),
        version: Some(manifest.version.clone()),
        error: None,
    });

    Ok(DownloadedUpdate {
        version: manifest.version.clone(),
        apk_path: path_to_string(&final_path),
        sha256: manifest.sha256.to_ascii_lowercase(),
    })
}

fn path_to_string(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

pub fn cleanup_stale_updates(updates_dir: &Path, keep_version: Option<&str>) -> AppResult<()> {
    if !updates_dir.exists() {
        return Ok(());
    }
    let keep_name = keep_version.map(apk_filename).transpose()?;
    for entry in std::fs::read_dir(updates_dir)? {
        let entry = entry?;
        let name = entry.file_name();
        let name = name.to_string_lossy();
        let keep = keep_name.as_deref() == Some(name.as_ref());
        if !keep {
            let path = entry.path();
            if path.is_file() {
                let _ = std::fs::remove_file(path);
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::AsyncWriteExt;
    use tokio::net::TcpListener;

    fn sample_manifest(apk_url: &str, sha256: &str) -> UpdateManifest {
        UpdateManifest {
            version: "0.6.0".into(),
            version_code: 6000,
            notes: "Notas".into(),
            apk_url: apk_url.into(),
            sha256: sha256.into(),
            min_sdk: 24,
        }
    }

    #[test]
    fn parses_valid_manifest() {
        let raw = r#"{
            "version": "0.6.0",
            "versionCode": 6000,
            "notes": "Mejoras",
            "apkUrl": "https://github.com/yerlinson10/Tomo/releases/download/v0.6.0/Tomo-v0.6.0-android-arm64.apk",
            "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "minSdk": 24
        }"#;
        let manifest = parse_manifest(raw).unwrap();
        assert_eq!(manifest.version, "0.6.0");
        assert_eq!(manifest.version_code, 6000);
    }

    #[test]
    fn rejects_http_and_foreign_hosts() {
        assert!(validate_download_url("http://github.com/yerlinson10/Tomo/x.apk", false).is_err());
        assert!(validate_download_url("https://evil.example/tomo.apk", false).is_err());
        assert!(validate_download_url(
            "https://github.com/yerlinson10/Tomo/releases/download/v0.6.0/Tomo-v0.6.0-android-arm64.apk",
            false
        )
        .is_ok());
    }

    #[test]
    fn compares_semver() {
        assert!(is_newer_version("0.5.0", "0.6.0").unwrap());
        assert!(!is_newer_version("0.6.0", "0.6.0").unwrap());
        assert!(!is_newer_version("0.6.1", "0.6.0").unwrap());
        assert_eq!(version_code_for("0.6.0").unwrap(), 6000);
        assert_eq!(version_code_for("v0.5.0").unwrap(), 5000);
    }

    #[test]
    fn rejects_hash_mismatch() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("update.apk");
        std::fs::write(&path, b"tomo-apk").unwrap();
        let err = verify_sha256(&path, "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")
            .unwrap_err();
        assert!(err.to_string().contains("huella"));
        let good = sha256_file(&path).unwrap();
        verify_sha256(&path, &good).unwrap();
    }

    async fn serve_bytes(body: &'static [u8]) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut req_buf = [0u8; 1024];
            let _ = tokio::io::AsyncReadExt::read(&mut socket, &mut req_buf).await;
            let header = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nContent-Type: application/octet-stream\r\nConnection: close\r\n\r\n",
                body.len()
            );
            socket.write_all(header.as_bytes()).await.unwrap();
            socket.write_all(body).await.unwrap();
        });
        format!("http://{addr}/update.apk")
    }

    #[tokio::test]
    async fn downloads_verifies_and_renames_apk() {
        let payload = b"fake-apk-bytes";
        let url = serve_bytes(payload).await;
        let dir = tempfile::tempdir().unwrap();
        let manifest = sample_manifest(&url, &sha256_bytes(payload));
        let mut stages = Vec::new();
        let downloaded = download_update_apk(dir.path(), &manifest, true, |ev| stages.push(ev.stage))
            .await
            .unwrap();
        assert!(Path::new(&downloaded.apk_path).exists());
        assert!(!dir.path().join("Tomo-v0.6.0-android-arm64.apk.part").exists());
        assert_eq!(stages.last().map(String::as_str), Some("ready"));
        verify_sha256(Path::new(&downloaded.apk_path), &manifest.sha256).unwrap();
    }

    #[tokio::test]
    async fn deletes_apk_when_hash_does_not_match() {
        let payload = b"tampered-apk";
        let url = serve_bytes(payload).await;
        let dir = tempfile::tempdir().unwrap();
        let manifest = sample_manifest(
            &url,
            "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
        );
        let err = download_update_apk(dir.path(), &manifest, true, |_| {})
            .await
            .unwrap_err();
        assert!(err.to_string().contains("huella"));
        let leftover: Vec<_> = std::fs::read_dir(dir.path()).unwrap().collect();
        assert!(leftover.is_empty());
    }
}
