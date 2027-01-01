use crate::db::books::{insert_book, NewBook};
use crate::db::chapters::{insert_chapters_batch, NewChapter};
use crate::db::Database;
use crate::error::AppResult;
use crate::models::{AppPaths, BookFormat, BookSummary};
use crate::parsers::{fallback_title_from_filename, parse_book, ParsedBook};
use std::path::Path;
use uuid::Uuid;

/// Parses a staged local book file into unified HTML + plain_text chapters and
/// extracts its assets WITHOUT holding any SQLite lock.
pub fn parse_staged_file(
    paths: &AppPaths,
    book_id: &str,
    staged_path: &Path,
    format: BookFormat,
    title_override: Option<&str>,
) -> AppResult<ParsedBook> {
    paths.ensure_dirs()?;
    let fallback_name = title_override
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
        .unwrap_or_else(|| "Sin título".to_string());

    let assets_dir = paths.book_assets_dir(book_id);
    match parse_book(staged_path, format, &assets_dir, &fallback_name) {
        Ok(mut parsed) => {
            if parsed.title.trim().is_empty() {
                parsed.title = fallback_name;
            }
            Ok(parsed)
        }
        Err(e) => {
            let _ = std::fs::remove_file(staged_path);
            let _ = std::fs::remove_dir_all(&assets_dir);
            Err(e)
        }
    }
}

/// Commits an already-parsed book into SQLite (`books`, `chapters`, `chapters_fts`)
/// in a single fast transaction so DB lock contention stays minimal (~ms).
pub fn commit_parsed_book(
    db: &mut Database,
    book_id: &str,
    staged_path: &Path,
    format: BookFormat,
    parsed: &ParsedBook,
) -> AppResult<BookSummary> {
    let stored_str = staged_path.to_string_lossy().into_owned();
    let total_chapters = parsed.chapters.len() as i64;
    let new_chapters: Vec<NewChapter<'_>> = parsed
        .chapters
        .iter()
        .enumerate()
        .map(|(idx, ch)| NewChapter {
            chapter_index: idx as i64,
            title: &ch.title,
            content_html: &ch.content_html,
            plain_text: &ch.plain_text,
        })
        .collect();

    let tx = db.conn_mut().transaction()?;
    let summary = insert_book(
        &tx,
        &NewBook {
            id: book_id,
            title: &parsed.title,
            author: &parsed.author,
            format,
            cover_path: parsed.cover_path.as_deref(),
            file_path: &stored_str,
            total_chapters,
        },
    )?;
    insert_chapters_batch(&tx, book_id, &new_chapters)?;
    tx.commit()?;
    Ok(summary)
}

/// Convenience helper for tests/CLI: copies a local file into `books_dir`,
/// parses it, and commits it into SQLite.
pub fn import_local_file(
    db: &mut Database,
    paths: &AppPaths,
    source_path: &Path,
    format: BookFormat,
    original_filename: Option<&str>,
) -> AppResult<BookSummary> {
    paths.ensure_dirs()?;
    let book_id = Uuid::new_v4().to_string();
    let stored_path = paths.books_dir.join(format!("{book_id}.{}", format.as_str()));

    if source_path != stored_path {
        std::fs::copy(source_path, &stored_path)?;
    }

    let fallback_name = original_filename
        .map(fallback_title_from_filename)
        .unwrap_or_else(|| {
            source_path
                .file_name()
                .and_then(|n| n.to_str())
                .map(fallback_title_from_filename)
                .unwrap_or_else(|| "Sin título".to_string())
        });

    let parsed = parse_staged_file(paths, &book_id, &stored_path, format, Some(&fallback_name))?;
    commit_parsed_book(db, &book_id, &stored_path, format, &parsed)
}

/// Convenience helper combining `parse_staged_file` + `commit_parsed_book`.
pub fn import_staged_file(
    db: &mut Database,
    paths: &AppPaths,
    book_id: &str,
    staged_path: &Path,
    format: BookFormat,
    title_override: Option<&str>,
) -> AppResult<BookSummary> {
    let parsed = parse_staged_file(paths, book_id, staged_path, format, title_override)?;
    commit_parsed_book(db, book_id, staged_path, format, &parsed)
}
