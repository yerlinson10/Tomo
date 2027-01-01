use crate::db::Database;
use crate::error::{AppError, AppResult};
use crate::models::{now_unix_ms, BookFormat, BookSummary};
use rusqlite::{params, OptionalExtension, Row};

pub struct NewBook<'a> {
    pub id: &'a str,
    pub title: &'a str,
    pub author: &'a str,
    pub format: BookFormat,
    pub cover_path: Option<&'a str>,
    pub file_path: &'a str,
    pub total_chapters: i64,
}

pub(crate) fn map_book_row(row: &Row<'_>) -> rusqlite::Result<BookSummary> {
    let format_str: String = row.get(3)?;
    let format = BookFormat::from_str_loose(&format_str).unwrap_or(BookFormat::Txt);
    let fav_int: i64 = row.get(10)?;
    Ok(BookSummary {
        id: row.get(0)?,
        title: row.get(1)?,
        author: row.get(2)?,
        format,
        cover_path: row.get(4)?,
        file_path: row.get(5)?,
        total_chapters: row.get(6)?,
        current_chapter: row.get(7)?,
        current_offset: row.get(8)?,
        progress: row.get(9)?,
        is_favorite: fav_int != 0,
        added_at: row.get(11)?,
        last_read_at: row.get(12)?,
    })
}

const BOOK_COLS: &str = "id, title, author, format, cover_path, file_path, total_chapters, \
                         current_chapter, current_offset, progress, is_favorite, added_at, last_read_at";

pub fn insert_book(conn: &rusqlite::Connection, new_book: &NewBook<'_>) -> AppResult<BookSummary> {
    let now = now_unix_ms();
    conn.execute(
        "INSERT INTO books (id, title, author, format, cover_path, file_path, total_chapters, added_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            new_book.id,
            new_book.title,
            new_book.author,
            new_book.format.as_str(),
            new_book.cover_path,
            new_book.file_path,
            new_book.total_chapters,
            now,
        ],
    )?;

    Ok(BookSummary {
        id: new_book.id.to_string(),
        title: new_book.title.to_string(),
        author: new_book.author.to_string(),
        format: new_book.format,
        cover_path: new_book.cover_path.map(str::to_string),
        file_path: new_book.file_path.to_string(),
        total_chapters: new_book.total_chapters,
        current_chapter: 0,
        current_offset: 0,
        progress: 0.0,
        is_favorite: false,
        added_at: now,
        last_read_at: None,
    })
}

pub fn list_books(db: &Database, only_favorites: bool) -> AppResult<Vec<BookSummary>> {
    let sql = if only_favorites {
        format!(
            "SELECT {BOOK_COLS} FROM books WHERE is_favorite = 1
             ORDER BY COALESCE(last_read_at, added_at) DESC"
        )
    } else {
        format!(
            "SELECT {BOOK_COLS} FROM books
             ORDER BY COALESCE(last_read_at, added_at) DESC"
        )
    };
    let mut stmt = db.conn().prepare(&sql)?;
    let rows = stmt.query_map([], map_book_row)?;
    let mut books = Vec::new();
    for r in rows {
        books.push(r?);
    }
    Ok(books)
}

pub fn get_book(db: &Database, book_id: &str) -> AppResult<BookSummary> {
    let sql = format!("SELECT {BOOK_COLS} FROM books WHERE id = ?1");
    let book = db
        .conn()
        .query_row(&sql, params![book_id], map_book_row)
        .optional()?;
    book.ok_or_else(|| AppError::NotFound(format!("book {book_id}")))
}

pub fn update_reading_progress(
    db: &Database,
    book_id: &str,
    chapter_index: i64,
    char_offset: i64,
    progress: f64,
) -> AppResult<()> {
    let clamped = progress.clamp(0.0, 1.0);
    let now = now_unix_ms();
    let changed = db.conn().execute(
        "UPDATE books
         SET current_chapter = ?1,
             current_offset = ?2,
             progress = ?3,
             last_read_at = ?4
         WHERE id = ?5",
        params![chapter_index.max(0), char_offset.max(0), clamped, now, book_id],
    )?;
    if changed == 0 {
        return Err(AppError::NotFound(format!("book {book_id}")));
    }
    Ok(())
}

pub fn toggle_favorite(db: &Database, book_id: &str) -> AppResult<bool> {
    let changed = db.conn().execute(
        "UPDATE books SET is_favorite = CASE WHEN is_favorite = 1 THEN 0 ELSE 1 END WHERE id = ?1",
        params![book_id],
    )?;
    if changed == 0 {
        return Err(AppError::NotFound(format!("book {book_id}")));
    }
    let fav: i64 = db.conn().query_row(
        "SELECT is_favorite FROM books WHERE id = ?1",
        params![book_id],
        |row| row.get(0),
    )?;
    Ok(fav != 0)
}

pub fn delete_book(db: &mut Database, book_id: &str) -> AppResult<BookSummary> {
    let book = get_book(db, book_id)?;
    let tx = db.conn_mut().transaction()?;
    tx.execute("DELETE FROM chapters_fts WHERE book_id = ?1", params![book_id])?;
    tx.execute("DELETE FROM books WHERE id = ?1", params![book_id])?;
    tx.commit()?;
    Ok(book)
}
