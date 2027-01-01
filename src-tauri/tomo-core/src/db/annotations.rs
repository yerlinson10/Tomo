use crate::db::Database;
use crate::error::{AppError, AppResult};
use crate::models::{now_unix_ms, BookAnnotations, Bookmark, Highlight};
use rusqlite::{params, OptionalExtension};
use uuid::Uuid;

pub fn list_book_annotations(db: &Database, book_id: &str) -> AppResult<BookAnnotations> {
    let mut bm_stmt = db.conn().prepare(
        "SELECT id, book_id, chapter_index, char_offset, label, created_at
         FROM bookmarks
         WHERE book_id = ?1
         ORDER BY chapter_index ASC, char_offset ASC",
    )?;
    let bookmarks = bm_stmt
        .query_map(params![book_id], |r| {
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
         WHERE book_id = ?1
         ORDER BY chapter_index ASC, start_offset ASC",
    )?;
    let highlights = hl_stmt
        .query_map(params![book_id], |r| {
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

    Ok(BookAnnotations {
        bookmarks,
        highlights,
    })
}

pub fn add_bookmark(
    db: &Database,
    book_id: &str,
    chapter_index: i64,
    char_offset: i64,
    label: &str,
) -> AppResult<Bookmark> {
    let id = Uuid::new_v4().to_string();
    let created_at = now_unix_ms();
    db.conn().execute(
        "INSERT INTO bookmarks (id, book_id, chapter_index, char_offset, label, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![id, book_id, chapter_index.max(0), char_offset.max(0), label, created_at],
    )?;
    Ok(Bookmark {
        id,
        book_id: book_id.to_string(),
        chapter_index: chapter_index.max(0),
        char_offset: char_offset.max(0),
        label: label.to_string(),
        created_at,
    })
}

pub fn delete_bookmark(db: &Database, bookmark_id: &str) -> AppResult<()> {
    let changed = db
        .conn()
        .execute("DELETE FROM bookmarks WHERE id = ?1", params![bookmark_id])?;
    if changed == 0 {
        return Err(AppError::NotFound(format!("bookmark {bookmark_id}")));
    }
    Ok(())
}

pub fn add_highlight(
    db: &Database,
    book_id: &str,
    chapter_index: i64,
    start_offset: i64,
    end_offset: i64,
    selected_text: &str,
    color: &str,
    note: &str,
) -> AppResult<Highlight> {
    if end_offset <= start_offset {
        return Err(AppError::InvalidInput(
            "Highlight end_offset must be greater than start_offset".into(),
        ));
    }
    let id = Uuid::new_v4().to_string();
    let created_at = now_unix_ms();
    db.conn().execute(
        "INSERT INTO highlights
         (id, book_id, chapter_index, start_offset, end_offset, selected_text, color, note, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            id,
            book_id,
            chapter_index.max(0),
            start_offset.max(0),
            end_offset,
            selected_text,
            color,
            note,
            created_at
        ],
    )?;
    Ok(Highlight {
        id,
        book_id: book_id.to_string(),
        chapter_index: chapter_index.max(0),
        start_offset: start_offset.max(0),
        end_offset,
        selected_text: selected_text.to_string(),
        color: color.to_string(),
        note: note.to_string(),
        created_at,
    })
}

pub fn update_highlight(
    db: &Database,
    highlight_id: &str,
    color: &str,
    note: &str,
) -> AppResult<Highlight> {
    let changed = db.conn().execute(
        "UPDATE highlights SET color = ?1, note = ?2 WHERE id = ?3",
        params![color, note, highlight_id],
    )?;
    if changed == 0 {
        return Err(AppError::NotFound(format!("highlight {highlight_id}")));
    }
    let hl = db
        .conn()
        .query_row(
            "SELECT id, book_id, chapter_index, start_offset, end_offset, selected_text, color, note, created_at
             FROM highlights WHERE id = ?1",
            params![highlight_id],
            |r| {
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
            },
        )
        .optional()?
        .ok_or_else(|| AppError::NotFound(format!("highlight {highlight_id}")))?;
    Ok(hl)
}

pub fn delete_highlight(db: &Database, highlight_id: &str) -> AppResult<()> {
    let changed = db
        .conn()
        .execute("DELETE FROM highlights WHERE id = ?1", params![highlight_id])?;
    if changed == 0 {
        return Err(AppError::NotFound(format!("highlight {highlight_id}")));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::books::{insert_book, NewBook};
    use crate::models::BookFormat;

    #[test]
    fn bookmarks_and_highlights_crud() {
        let db = Database::open_in_memory().unwrap();
        insert_book(
            db.conn(),
            &NewBook {
                id: "b1",
                title: "Notas",
                author: "A",
                format: BookFormat::Txt,
                cover_path: None,
                file_path: "/tmp/a.txt",
                total_chapters: 1,
            },
        )
        .unwrap();

        let bm = add_bookmark(&db, "b1", 0, 42, "Página clave").unwrap();
        let hl = add_highlight(&db, "b1", 0, 5, 20, "texto subrayado", "yellow", "nota 1").unwrap();
        assert!(add_highlight(&db, "b1", 0, 10, 10, "", "yellow", "").is_err());

        let updated = update_highlight(&db, &hl.id, "blue", "nota editada").unwrap();
        assert_eq!(updated.color, "blue");
        assert_eq!(updated.note, "nota editada");

        let list = list_book_annotations(&db, "b1").unwrap();
        assert_eq!(list.bookmarks.len(), 1);
        assert_eq!(list.highlights.len(), 1);

        delete_bookmark(&db, &bm.id).unwrap();
        delete_highlight(&db, &hl.id).unwrap();
        let empty = list_book_annotations(&db, "b1").unwrap();
        assert!(empty.bookmarks.is_empty());
        assert!(empty.highlights.is_empty());
    }
}
