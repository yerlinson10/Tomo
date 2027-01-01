use crate::db::Database;
use crate::error::{AppError, AppResult};
use crate::models::{Bookmark, ChapterContent, ChapterMeta, Highlight};
use rusqlite::{params, OptionalExtension};

pub struct NewChapter<'a> {
    pub chapter_index: i64,
    pub title: &'a str,
    pub content_html: &'a str,
    pub plain_text: &'a str,
}

pub fn insert_chapters_batch(
    conn: &rusqlite::Connection,
    book_id: &str,
    chapters: &[NewChapter<'_>],
) -> AppResult<()> {
    let mut stmt_chap = conn.prepare(
        "INSERT INTO chapters (book_id, chapter_index, title, content_html, plain_text)
         VALUES (?1, ?2, ?3, ?4, ?5)",
    )?;
    let mut stmt_fts = conn.prepare(
        "INSERT INTO chapters_fts (book_id, chapter_index, title, plain_text)
         VALUES (?1, ?2, ?3, ?4)",
    )?;

    for ch in chapters {
        stmt_chap.execute(params![
            book_id,
            ch.chapter_index,
            ch.title,
            ch.content_html,
            ch.plain_text,
        ])?;
        stmt_fts.execute(params![
            book_id,
            ch.chapter_index,
            ch.title,
            ch.plain_text,
        ])?;
    }
    Ok(())
}

pub fn get_toc(db: &Database, book_id: &str) -> AppResult<Vec<ChapterMeta>> {
    let mut stmt = db.conn().prepare(
        "SELECT chapter_index, title, LENGTH(plain_text)
         FROM chapters
         WHERE book_id = ?1
         ORDER BY chapter_index ASC",
    )?;
    let rows = stmt.query_map(params![book_id], |row| {
        Ok(ChapterMeta {
            chapter_index: row.get(0)?,
            title: row.get(1)?,
            char_count: row.get(2)?,
        })
    })?;
    let mut toc = Vec::new();
    for r in rows {
        toc.push(r?);
    }
    Ok(toc)
}

pub fn get_chapter_content(
    db: &Database,
    book_id: &str,
    chapter_index: i64,
) -> AppResult<ChapterContent> {
    let row = db
        .conn()
        .query_row(
            "SELECT title, content_html, plain_text
             FROM chapters
             WHERE book_id = ?1 AND chapter_index = ?2",
            params![book_id, chapter_index],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?)),
        )
        .optional()?
        .ok_or_else(|| AppError::NotFound(format!("chapter {book_id}#{chapter_index}")))?;

    let mut bm_stmt = db.conn().prepare(
        "SELECT id, book_id, chapter_index, char_offset, label, created_at
         FROM bookmarks
         WHERE book_id = ?1 AND chapter_index = ?2
         ORDER BY char_offset ASC",
    )?;
    let bookmarks: Vec<Bookmark> = bm_stmt
        .query_map(params![book_id, chapter_index], |r| {
            Ok(Bookmark {
                id: r.get(0)?,
                book_id: r.get(1)?,
                chapter_index: r.get(2)?,
                char_offset: r.get(3)?,
                label: r.get(4)?,
                created_at: r.get(5)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut hl_stmt = db.conn().prepare(
        "SELECT id, book_id, chapter_index, start_offset, end_offset, selected_text, color, note, created_at
         FROM highlights
         WHERE book_id = ?1 AND chapter_index = ?2
         ORDER BY start_offset ASC",
    )?;
    let highlights: Vec<Highlight> = hl_stmt
        .query_map(params![book_id, chapter_index], |r| {
            Ok(Highlight {
                id: r.get(0)?,
                book_id: r.get(1)?,
                chapter_index: r.get(2)?,
                start_offset: r.get(3)?,
                end_offset: r.get(4)?,
                selected_text: r.get(5)?,
                color: r.get(6)?,
                note: r.get(7)?,
                created_at: r.get(8)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(ChapterContent {
        book_id: book_id.to_string(),
        chapter_index,
        title: row.0,
        content_html: row.1,
        plain_text: row.2,
        bookmarks,
        highlights,
    })
}
