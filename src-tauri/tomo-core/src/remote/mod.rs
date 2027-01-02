pub mod dictionary;
pub mod downloader;
pub mod gutendex;
pub mod online_tts;
pub mod opds;
pub mod openlibrary;
pub mod tts_voices;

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
            .connect_timeout(Duration::from_secs(4))
            .timeout(Duration::from_secs(8))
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

fn interleave_results(
    g_res: Option<AppResult<GutendexSearchResult>>,
    ol_res: Option<AppResult<GutendexSearchResult>>,
) -> GutendexSearchResult {
    let mut combined: Vec<RemoteBook> = Vec::new();
    let mut has_next = false;

    let g_books = match g_res {
        Some(Ok(r)) => {
            has_next |= r.has_next;
            r.results
        }
        _ => Vec::new(),
    };
    let ol_books = match ol_res {
        Some(Ok(r)) => {
            has_next |= r.has_next;
            r.results
        }
        _ => Vec::new(),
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

    GutendexSearchResult {
        results: combined,
        has_next,
    }
}

/// Searches Project Gutenberg (Gutendex) and Open Library in parallel with optional
/// ISO-639-1 language filter (`"es"`, `"en"`, `"fr"`, `"pt"`, etc.) and interleaves results.
///
/// Uses a bounded grace window (1.5s) once the faster provider returns non-empty results
/// so a stalled/uncached upstream (commonly Gutendex page 2+) never blocks the UI for 8-12s.
pub async fn search_unified(
    query: &str,
    page: u32,
    language: Option<&str>,
) -> AppResult<GutendexSearchResult> {
    const GRACE_WINDOW: Duration = Duration::from_millis(1500);

    let g_fut = gutendex::search_gutendex(query, page, language);
    let ol_fut = openlibrary::search_openlibrary(query, page, language);
    tokio::pin!(g_fut);
    tokio::pin!(ol_fut);

    tokio::select! {
        g_res = &mut g_fut => {
            let g_has_books = g_res.as_ref().is_ok_and(|r| !r.results.is_empty());
            let ol_res = if g_has_books {
                tokio::time::timeout(GRACE_WINDOW, &mut ol_fut).await.ok()
            } else {
                Some((&mut ol_fut).await)
            };
            Ok(interleave_results(Some(g_res), ol_res))
        }
        ol_res = &mut ol_fut => {
            let ol_has_books = ol_res.as_ref().is_ok_and(|r| !r.results.is_empty());
            let g_res = if ol_has_books {
                tokio::time::timeout(GRACE_WINDOW, &mut g_fut).await.ok()
            } else {
                Some((&mut g_fut).await)
            };
            Ok(interleave_results(g_res, Some(ol_res)))
        }
    }
}
