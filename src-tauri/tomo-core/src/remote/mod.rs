pub mod downloader;
pub mod gutendex;
pub mod opds;
pub mod openlibrary;

use crate::error::AppResult;
use crate::models::{GutendexSearchResult, RemoteBook};
use std::sync::OnceLock;
use std::time::Duration;

/// Shared HTTP client with connection pooling / TLS session reuse so searches
/// avoid paying a fresh TLS handshake on every query.
pub fn shared_http_client() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .user_agent("TomoReader/0.2")
            .connect_timeout(Duration::from_secs(5))
            .timeout(Duration::from_secs(12))
            .pool_idle_timeout(Duration::from_secs(60))
            .redirect(reqwest::redirect::Policy::limited(6))
            .build()
            .expect("failed to build shared HTTP client")
    })
}

/// Shared HTTP client tuned for streaming file downloads (longer read timeout,
/// no total request timeout so large PDFs/EPUBs on slow mobile networks complete).
pub fn shared_download_client() -> &'static reqwest::Client {
    static DL_CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    DL_CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .user_agent("TomoReader/0.2")
            .connect_timeout(Duration::from_secs(10))
            .read_timeout(Duration::from_secs(30))
            .pool_idle_timeout(Duration::from_secs(60))
            .redirect(reqwest::redirect::Policy::limited(8))
            .build()
            .expect("failed to build shared download client")
    })
}

/// Searches Project Gutenberg (Gutendex) and Open Library in parallel with optional
/// ISO-639-1 language filter (`"es"`, `"en"`, `"fr"`, `"pt"`, etc.) and interleaves results.
pub async fn search_unified(
    query: &str,
    page: u32,
    language: Option<&str>,
) -> AppResult<GutendexSearchResult> {
    let (g_res, ol_res) = tokio::join!(
        gutendex::search_gutendex(query, page, language),
        openlibrary::search_openlibrary(query, page, language)
    );

    let mut combined: Vec<RemoteBook> = Vec::new();
    let mut has_next = false;

    let g_books = match g_res {
        Ok(r) => {
            has_next |= r.has_next;
            r.results
        }
        Err(_) => Vec::new(),
    };
    let ol_books = match ol_res {
        Ok(r) => {
            has_next |= r.has_next;
            r.results
        }
        Err(_) => Vec::new(),
    };

    let max_len = g_books.len().max(ol_books.len());
    let mut g_iter = g_books.into_iter();
    let mut ol_iter = ol_books.into_iter();
    for _ in 0..max_len {
        if let Some(b) = g_iter.next() {
            combined.push(b);
        }
        if let Some(b) = ol_iter.next() {
            combined.push(b);
        }
    }

    Ok(GutendexSearchResult {
        results: combined,
        has_next,
    })
}
