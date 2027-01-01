use crate::error::AppResult;
use crate::models::{AppPaths, BookFormat, DownloadProgressEvent};
use futures_util::StreamExt;
use std::path::PathBuf;
use std::time::{Duration, Instant};
use tokio::io::AsyncWriteExt;
use uuid::Uuid;

/// Downloads a remote book into `books/{book_id}.{ext}.part` using streaming I/O,
/// emits throttled `downloading` progress callbacks (~150ms), atomically renames
/// to the final path, and returns `(book_id, final_path)`. Cleans up `.part` on error.
pub async fn download_to_staging<F>(
    paths: &AppPaths,
    download_id: &str,
    title: &str,
    url: &str,
    format: BookFormat,
    mut on_progress: F,
) -> AppResult<(String, PathBuf)>
where
    F: FnMut(DownloadProgressEvent) + Send,
{
    paths.ensure_dirs()?;
    let book_id = Uuid::new_v4().to_string();
    let final_path = paths.books_dir.join(format!("{book_id}.{}", format.as_str()));
    let part_path = paths.books_dir.join(format!("{book_id}.{}.part", format.as_str()));

    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::limited(8))
        .build()?;

    let resp = client.get(url).send().await?.error_for_status()?;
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
                on_progress(DownloadProgressEvent {
                    download_id: download_id.to_string(),
                    title: title.to_string(),
                    stage: "downloading".to_string(),
                    bytes_downloaded: downloaded,
                    total_bytes,
                    book_id: None,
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

    if let Err(e) = result {
        let _ = tokio::fs::remove_file(&part_path).await;
        return Err(e);
    }

    on_progress(DownloadProgressEvent {
        download_id: download_id.to_string(),
        title: title.to_string(),
        stage: "downloading".to_string(),
        bytes_downloaded: downloaded,
        total_bytes: total_bytes.or(Some(downloaded)),
        book_id: None,
        error: None,
    });

    tokio::fs::rename(&part_path, &final_path).await?;

    on_progress(DownloadProgressEvent {
        download_id: download_id.to_string(),
        title: title.to_string(),
        stage: "processing".to_string(),
        bytes_downloaded: downloaded,
        total_bytes: total_bytes.or(Some(downloaded)),
        book_id: Some(book_id.clone()),
        error: None,
    });

    Ok((book_id, final_path))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Database;
    use crate::importer::import_staged_file;
    use tokio::io::AsyncWriteExt;
    use tokio::net::TcpListener;

    #[tokio::test]
    async fn streams_download_and_emits_stages() {
        let payload = "Capítulo 1\nLibro descargado por streaming.";
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut req_buf = [0u8; 1024];
            let _ = tokio::io::AsyncReadExt::read(&mut socket, &mut req_buf).await;
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\n{payload}",
                payload.len()
            );
            socket.write_all(resp.as_bytes()).await.unwrap();
        });

        let dir = tempfile::tempdir().unwrap();
        let paths = AppPaths::from_root(dir.path().to_path_buf());
        let mut stages = Vec::new();
        let url = format!("http://{addr}/book.txt");

        let (book_id, final_path) = download_to_staging(
            &paths,
            "dl-1",
            "Streaming Test",
            &url,
            BookFormat::Txt,
            |ev| stages.push(ev.stage),
        )
        .await
        .unwrap();

        assert!(stages.contains(&"downloading".to_string()));
        assert_eq!(stages.last().map(String::as_str), Some("processing"));
        assert!(final_path.exists());

        let mut db = Database::open_in_memory().unwrap();
        let book = import_staged_file(&mut db, &paths, &book_id, &final_path, BookFormat::Txt, Some("Streaming Test")).unwrap();
        assert_eq!(book.total_chapters, 1);
    }

    #[tokio::test]
    async fn cleans_part_file_on_http_error() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut req_buf = [0u8; 1024];
            let _ = tokio::io::AsyncReadExt::read(&mut socket, &mut req_buf).await;
            socket
                .write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                .await
                .unwrap();
        });

        let dir = tempfile::tempdir().unwrap();
        let paths = AppPaths::from_root(dir.path().to_path_buf());
        let url = format!("http://{addr}/missing.txt");
        let res = download_to_staging(&paths, "dl-2", "Missing", &url, BookFormat::Txt, |_| {}).await;
        assert!(res.is_err());
        let leftover: Vec<_> = std::fs::read_dir(&paths.books_dir).unwrap().collect();
        assert!(leftover.is_empty());
    }
}
