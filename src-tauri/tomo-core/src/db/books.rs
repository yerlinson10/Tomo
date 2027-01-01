use crate::db::Database;
use crate::error::{AppError, AppResult};
use crate::models::{now_unix_ms, BookFormat, BookMetadataPatch, BookSummary};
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
    let read_int: i64 = row.get(16)?;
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
        series: row.get(13)?,
        language: row.get(14)?,
        book_note: row.get(15)?,
        is_read: read_int != 0,
    })
}

const BOOK_COLS: &str = "id, title, author, format, cover_path, file_path, total_chapters, \
                         current_chapter, current_offset, progress, is_favorite, added_at, last_read_at, \
                         series, language, book_note, is_read";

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
        series: String::new(),
        language: String::new(),
        book_note: String::new(),
        is_read: false,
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
    let book = get_book(db, book_id)?;
    if clamped >= 0.98 && !book.is_read {
        db.conn().execute(
            "UPDATE books
             SET progress_before_read = ?1,
                 chapter_before_read = ?2,
                 offset_before_read = ?3
             WHERE id = ?4 AND progress_before_read IS NULL",
            params![book.progress, book.current_chapter, book.current_offset, book_id],
        )?;
    }
    let mark_read = if clamped >= 0.98 { 1 } else { 0 };
    let changed = db.conn().execute(
        "UPDATE books
         SET current_chapter = ?1,
             current_offset = ?2,
             progress = ?3,
             last_read_at = ?4,
             is_read = CASE WHEN ?5 = 1 THEN 1 ELSE is_read END
         WHERE id = ?6",
        params![
            chapter_index.max(0),
            char_offset.max(0),
            clamped,
            now,
            mark_read,
            book_id
        ],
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

pub fn set_book_read(db: &Database, book_id: &str, is_read: bool) -> AppResult<BookSummary> {
    let book = get_book(db, book_id)?;
    if is_read {
        if !book.is_read {
            db.conn().execute(
                "UPDATE books
                 SET progress_before_read = ?1,
                     chapter_before_read = ?2,
                     offset_before_read = ?3,
                     is_read = 1,
                     progress = 1.0
                 WHERE id = ?4",
                params![book.progress, book.current_chapter, book.current_offset, book_id],
            )?;
        } else {
            db.conn().execute(
                "UPDATE books SET is_read = 1, progress = 1.0 WHERE id = ?1",
                params![book_id],
            )?;
        }
    } else {
        let snapshot: (Option<f64>, Option<i64>, Option<i64>) = db.conn().query_row(
            "SELECT progress_before_read, chapter_before_read, offset_before_read FROM books WHERE id = ?1",
            params![book_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )?;
        let progress = snapshot.0.unwrap_or_else(|| {
            if book.total_chapters > 0 {
                (book.current_chapter as f64 / book.total_chapters as f64).clamp(0.0, 0.97)
            } else {
                0.0
            }
        });
        let chapter = snapshot.1.unwrap_or(book.current_chapter);
        let offset = snapshot.2.unwrap_or(book.current_offset);
        db.conn().execute(
            "UPDATE books
             SET is_read = 0,
                 progress = ?1,
                 current_chapter = ?2,
                 current_offset = ?3,
                 progress_before_read = NULL,
                 chapter_before_read = NULL,
                 offset_before_read = NULL
             WHERE id = ?4",
            params![progress.clamp(0.0, 1.0), chapter.max(0), offset.max(0), book_id],
        )?;
    }
    get_book(db, book_id)
}

pub fn update_book_metadata(
    db: &Database,
    book_id: &str,
    patch: &BookMetadataPatch,
) -> AppResult<BookSummary> {
    let title = patch.title.trim();
    if title.is_empty() {
        return Err(AppError::InvalidInput("El título no puede estar vacío".into()));
    }
    let changed = db.conn().execute(
        "UPDATE books
         SET title = ?1, author = ?2, series = ?3, language = ?4, book_note = ?5
         WHERE id = ?6",
        params![
            title,
            patch.author.trim(),
            patch.series.trim(),
            patch.language.trim(),
            patch.book_note.trim(),
            book_id
        ],
    )?;
    if changed == 0 {
        return Err(AppError::NotFound(format!("book {book_id}")));
    }
    get_book(db, book_id)
}

pub fn set_book_cover_path(
    db: &Database,
    book_id: &str,
    cover_path: Option<&str>,
) -> AppResult<BookSummary> {
    let changed = db.conn().execute(
        "UPDATE books SET cover_path = ?1 WHERE id = ?2",
        params![cover_path, book_id],
    )?;
    if changed == 0 {
        return Err(AppError::NotFound(format!("book {book_id}")));
    }
    get_book(db, book_id)
}

pub fn delete_book(db: &mut Database, book_id: &str) -> AppResult<BookSummary> {
    let book = get_book(db, book_id)?;
    let tx = db.conn_mut().transaction()?;
    tx.execute("DELETE FROM chapters_fts WHERE book_id = ?1", params![book_id])?;
    tx.execute("DELETE FROM books WHERE id = ?1", params![book_id])?;
    tx.commit()?;
    Ok(book)
}
