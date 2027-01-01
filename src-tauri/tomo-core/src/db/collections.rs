use crate::db::books::map_book_row;
use crate::db::Database;
use crate::error::{AppError, AppResult};
use crate::models::{now_unix_ms, BookSummary, Collection};
use rusqlite::{params, OptionalExtension};
use uuid::Uuid;

pub fn list_collections(db: &Database) -> AppResult<Vec<Collection>> {
    let mut stmt = db.conn().prepare(
        "SELECT c.id, c.name, COUNT(cb.book_id), c.created_at
         FROM collections c
         LEFT JOIN collection_books cb ON cb.collection_id = c.id
         GROUP BY c.id
         ORDER BY c.created_at DESC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(Collection {
            id: r.get(0)?,
            name: r.get(1)?,
            book_count: r.get(2)?,
            created_at: r.get(3)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

pub fn create_collection(db: &Database, name: &str) -> AppResult<Collection> {
    let name = name.trim();
    if name.is_empty() {
        return Err(AppError::InvalidInput("El nombre de la colección es obligatorio".into()));
    }
    let id = Uuid::new_v4().to_string();
    let created_at = now_unix_ms();
    db.conn().execute(
        "INSERT INTO collections (id, name, created_at) VALUES (?1, ?2, ?3)",
        params![id, name, created_at],
    )?;
    Ok(Collection {
        id,
        name: name.to_string(),
        book_count: 0,
        created_at,
    })
}

pub fn rename_collection(db: &Database, collection_id: &str, name: &str) -> AppResult<Collection> {
    let name = name.trim();
    if name.is_empty() {
        return Err(AppError::InvalidInput("El nombre de la colección es obligatorio".into()));
    }
    let changed = db.conn().execute(
        "UPDATE collections SET name = ?1 WHERE id = ?2",
        params![name, collection_id],
    )?;
    if changed == 0 {
        return Err(AppError::NotFound(format!("collection {collection_id}")));
    }
    list_collections(db)?
        .into_iter()
        .find(|c| c.id == collection_id)
        .ok_or_else(|| AppError::NotFound(format!("collection {collection_id}")))
}

pub fn delete_collection(db: &Database, collection_id: &str) -> AppResult<()> {
    let changed = db
        .conn()
        .execute("DELETE FROM collections WHERE id = ?1", params![collection_id])?;
    if changed == 0 {
        return Err(AppError::NotFound(format!("collection {collection_id}")));
    }
    Ok(())
}

pub fn list_collection_books(db: &Database, collection_id: &str) -> AppResult<Vec<BookSummary>> {
    let exists: Option<String> = db
        .conn()
        .query_row(
            "SELECT id FROM collections WHERE id = ?1",
            params![collection_id],
            |r| r.get(0),
        )
        .optional()?;
    if exists.is_none() {
        return Err(AppError::NotFound(format!("collection {collection_id}")));
    }
    let sql = "SELECT b.id, b.title, b.author, b.format, b.cover_path, b.file_path, b.total_chapters,
                      b.current_chapter, b.current_offset, b.progress, b.is_favorite, b.added_at, b.last_read_at,
                      b.series, b.language, b.book_note, b.is_read
               FROM books b
               INNER JOIN collection_books cb ON cb.book_id = b.id
               WHERE cb.collection_id = ?1
               ORDER BY cb.added_at DESC";
    let mut stmt = db.conn().prepare(sql)?;
    let rows = stmt.query_map(params![collection_id], map_book_row)?;
    let mut books = Vec::new();
    for r in rows {
        books.push(r?);
    }
    Ok(books)
}

pub fn add_books_to_collection(
    db: &Database,
    collection_id: &str,
    book_ids: &[String],
) -> AppResult<()> {
    let exists: Option<String> = db
        .conn()
        .query_row(
            "SELECT id FROM collections WHERE id = ?1",
            params![collection_id],
            |r| r.get(0),
        )
        .optional()?;
    if exists.is_none() {
        return Err(AppError::NotFound(format!("collection {collection_id}")));
    }
    let now = now_unix_ms();
    for book_id in book_ids {
        db.conn().execute(
            "INSERT OR IGNORE INTO collection_books (collection_id, book_id, added_at)
             VALUES (?1, ?2, ?3)",
            params![collection_id, book_id, now],
        )?;
    }
    Ok(())
}

pub fn remove_books_from_collection(
    db: &Database,
    collection_id: &str,
    book_ids: &[String],
) -> AppResult<()> {
    for book_id in book_ids {
        db.conn().execute(
            "DELETE FROM collection_books WHERE collection_id = ?1 AND book_id = ?2",
            params![collection_id, book_id],
        )?;
    }
    Ok(())
}

pub fn list_book_collection_ids(db: &Database, book_id: &str) -> AppResult<Vec<String>> {
    let mut stmt = db.conn().prepare(
        "SELECT collection_id FROM collection_books WHERE book_id = ?1",
    )?;
    let rows = stmt.query_map(params![book_id], |r| r.get(0))?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}
