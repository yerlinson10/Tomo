pub mod annotations;
pub mod books;
pub mod catalogs;
pub mod chapters;
pub mod collections;
pub mod dictionary;
pub mod search;

use crate::error::{AppError, AppResult};
use rusqlite::Connection;
use std::path::{Path, PathBuf};

pub const SCHEMA_SQL: &str = include_str!("schema.sql");
pub const SCHEMA_USER_VERSION: i32 = 1;

pub struct Database {
    conn: Connection,
}

impl Database {
    pub fn open(path: &Path) -> AppResult<Self> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let existed = path.exists();
        let conn = Connection::open(path)?;
        let db = Self { conn };
        db.configure(true)?;
        if existed {
            db.checkpoint_wal()?;
            backup_database_files(path)?;
        }
        db.migrate()?;
        Ok(db)
    }

    pub fn open_in_memory() -> AppResult<Self> {
        let conn = Connection::open_in_memory()?;
        let db = Self { conn };
        db.configure(false)?;
        db.migrate()?;
        Ok(db)
    }

    fn configure(&self, enable_wal: bool) -> AppResult<()> {
        self.conn.execute_batch(
            "PRAGMA foreign_keys = ON;
             PRAGMA busy_timeout = 5000;
             PRAGMA temp_store = MEMORY;
             PRAGMA cache_size = -16000;",
        )?;
        if enable_wal {
            self.conn
                .execute_batch("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;")?;
        }
        Ok(())
    }

    fn checkpoint_wal(&self) -> AppResult<()> {
        self.conn
            .execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")?;
        Ok(())
    }

    fn migrate(&self) -> AppResult<()> {
        let current = user_version(&self.conn)?;
        if current > SCHEMA_USER_VERSION {
            return Err(AppError::Parse(format!(
                "La base de datos es más nueva que esta versión de Tomo (schema {current} > {SCHEMA_USER_VERSION})"
            )));
        }

        self.conn.execute_batch("BEGIN IMMEDIATE;")?;
        let result = (|| -> AppResult<()> {
            if current < 1 {
                apply_baseline_schema(&self.conn)?;
                set_user_version(&self.conn, 1)?;
            }
            Ok(())
        })();

        match result {
            Ok(()) => {
                self.conn.execute_batch("COMMIT;")?;
                Ok(())
            }
            Err(err) => {
                let _ = self.conn.execute_batch("ROLLBACK;");
                Err(err)
            }
        }
    }

    pub fn conn(&self) -> &Connection {
        &self.conn
    }

    pub fn conn_mut(&mut self) -> &mut Connection {
        &mut self.conn
    }
}

fn apply_baseline_schema(conn: &Connection) -> AppResult<()> {
    conn.execute_batch(SCHEMA_SQL)?;
    ensure_column(conn, "books", "series", "TEXT NOT NULL DEFAULT ''")?;
    ensure_column(conn, "books", "language", "TEXT NOT NULL DEFAULT ''")?;
    ensure_column(conn, "books", "book_note", "TEXT NOT NULL DEFAULT ''")?;
    ensure_column(conn, "books", "is_read", "INTEGER NOT NULL DEFAULT 0")?;
    ensure_column(conn, "books", "progress_before_read", "REAL")?;
    ensure_column(conn, "books", "chapter_before_read", "INTEGER")?;
    ensure_column(conn, "books", "offset_before_read", "INTEGER")?;
    Ok(())
}

fn user_version(conn: &Connection) -> AppResult<i32> {
    let version: i32 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    Ok(version)
}

fn set_user_version(conn: &Connection, version: i32) -> AppResult<()> {
    conn.execute_batch(&format!("PRAGMA user_version = {version};"))?;
    Ok(())
}

pub fn backup_database_files(db_path: &Path) -> AppResult<PathBuf> {
    let backup_path = backup_path_for(db_path);
    std::fs::copy(db_path, &backup_path)?;
    copy_sidecar(db_path, &backup_path, "-wal")?;
    copy_sidecar(db_path, &backup_path, "-shm")?;
    Ok(backup_path)
}

pub fn backup_path_for(db_path: &Path) -> PathBuf {
    let mut backup = db_path.as_os_str().to_os_string();
    backup.push(".bak");
    PathBuf::from(backup)
}

fn copy_sidecar(db_path: &Path, backup_path: &Path, suffix: &str) -> AppResult<()> {
    let source = sidecar_path(db_path, suffix);
    let dest = sidecar_path(backup_path, suffix);
    if source.exists() {
        std::fs::copy(&source, &dest)?;
    } else if dest.exists() {
        std::fs::remove_file(dest)?;
    }
    Ok(())
}

fn sidecar_path(path: &Path, suffix: &str) -> PathBuf {
    let mut value = path.as_os_str().to_os_string();
    value.push(suffix);
    PathBuf::from(value)
}

fn ensure_column(
    conn: &Connection,
    table: &str,
    column: &str,
    decl: &str,
) -> AppResult<()> {
    let mut stmt = conn.prepare(&format!("PRAGMA table_info({table})"))?;
    let exists = stmt
        .query_map([], |row| row.get::<_, String>(1))?
        .filter_map(|r| r.ok())
        .any(|name| name == column);
    if !exists {
        conn.execute(
            &format!("ALTER TABLE {table} ADD COLUMN {column} {decl}"),
            [],
        )?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::annotations::{add_bookmark, add_highlight, list_book_annotations};
    use crate::db::books::{get_book, insert_book, update_reading_progress, NewBook};
    use crate::db::chapters::{insert_chapters_batch, NewChapter};
    use crate::models::BookFormat;

    fn seed_legacy_040(path: &Path) {
        let conn = Connection::open(path).unwrap();
        conn.execute_batch(SCHEMA_SQL).unwrap();
        conn.execute(
            "INSERT INTO books (id, title, author, format, cover_path, file_path, total_chapters, added_at, series, language, book_note, is_read)
             VALUES ('legacy-1', 'Libro legado', 'Autora', 'txt', NULL, '/books/legacy-1.txt', 1, 1, '', '', '', 0)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO chapters (book_id, chapter_index, title, content_html, plain_text)
             VALUES ('legacy-1', 0, 'Capítulo 1', '<p>Hola</p>', 'Hola')",
            [],
        )
        .unwrap();
        conn.execute(
            "UPDATE books SET current_chapter = 0, current_offset = 4, progress = 0.4 WHERE id = 'legacy-1'",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO bookmarks (id, book_id, chapter_index, char_offset, label, created_at)
             VALUES ('bm-1', 'legacy-1', 0, 4, 'Marca', 1)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO highlights (id, book_id, chapter_index, start_offset, end_offset, selected_text, color, note, created_at)
             VALUES ('hl-1', 'legacy-1', 0, 0, 4, 'Hola', 'yellow', '', 1)",
            [],
        )
        .unwrap();
        conn.execute_batch("PRAGMA user_version = 0;").unwrap();
    }

    #[test]
    fn migrates_legacy_db_and_keeps_user_data() {
        let dir = tempfile::tempdir().unwrap();
        let db_path = dir.path().join("tomo.db");
        seed_legacy_040(&db_path);

        let db = Database::open(&db_path).unwrap();
        let book = get_book(&db, "legacy-1").unwrap();
        assert_eq!(book.title, "Libro legado");
        assert_eq!(book.current_offset, 4);
        assert!((book.progress - 0.4).abs() < 1e-6);

        let annotations = list_book_annotations(&db, "legacy-1").unwrap();
        assert_eq!(annotations.bookmarks.len(), 1);
        assert_eq!(annotations.highlights.len(), 1);
        assert_eq!(user_version(db.conn()).unwrap(), SCHEMA_USER_VERSION);

        let backup = backup_path_for(&db_path);
        assert!(backup.exists(), "expected backup at {}", backup.display());
    }

    #[test]
    fn backup_is_created_before_reopening_existing_db() {
        let dir = tempfile::tempdir().unwrap();
        let db_path = dir.path().join("tomo.db");
        {
            let mut db = Database::open(&db_path).unwrap();
            let tx = db.conn_mut().transaction().unwrap();
            insert_book(
                &tx,
                &NewBook {
                    id: "b1",
                    title: "Vivo",
                    author: "A",
                    format: BookFormat::Txt,
                    cover_path: None,
                    file_path: "/books/b1.txt",
                    total_chapters: 1,
                },
            )
            .unwrap();
            insert_chapters_batch(
                &tx,
                "b1",
                &[NewChapter {
                    chapter_index: 0,
                    title: "Uno",
                    content_html: "<p>Uno</p>",
                    plain_text: "Uno",
                }],
            )
            .unwrap();
            tx.commit().unwrap();
            update_reading_progress(&db, "b1", 0, 2, 0.5).unwrap();
            add_bookmark(&db, "b1", 0, 2, "aquí").unwrap();
            add_highlight(&db, "b1", 0, 0, 3, "Uno", "yellow", "").unwrap();
        }

        let db = Database::open(&db_path).unwrap();
        assert!(backup_path_for(&db_path).exists());
        assert_eq!(get_book(&db, "b1").unwrap().current_offset, 2);
        assert_eq!(list_book_annotations(&db, "b1").unwrap().bookmarks.len(), 1);
    }
}
