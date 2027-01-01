pub mod downloader;
pub mod gutendex;
pub mod opds;
pub mod openlibrary;

use crate::error::AppResult;
use crate::models::{GutendexSearchResult, RemoteBook};

/// Searches Project Gutenberg (Gutendex) and Open Library in parallel and
/// interleaves results so the user gets instant multi-source discovery with zero setup.
pub async fn search_unified(query: &str, page: u32) -> AppResult<GutendexSearchResult> {
    let (g_res, ol_res) = tokio::join!(
        gutendex::search_gutendex(query, page),
        openlibrary::search_openlibrary(query, page)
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
