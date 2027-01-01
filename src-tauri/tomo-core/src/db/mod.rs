pub mod annotations;
pub mod books;
pub mod catalogs;
pub mod chapters;
pub mod collections;
pub mod dictionary;
pub mod search;

use crate::error::AppResult;
use rusqlite::Connection;
use std::path::Path;

pub const SCHEMA_SQL: &str = include_str!("schema.sql");

pub struct Database {
    conn: Connection,
}

impl Database {
    pub fn open(path: &Path) -> AppResult<Self> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let conn = Connection::open(path)?;
        let db = Self { conn };
        db.configure(true)?;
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

    fn migrate(&self) -> AppResult<()> {
        self.conn.execute_batch(SCHEMA_SQL)?;
        ensure_column(&self.conn, "books", "series", "TEXT NOT NULL DEFAULT ''")?;
        ensure_column(&self.conn, "books", "language", "TEXT NOT NULL DEFAULT ''")?;
        ensure_column(&self.conn, "books", "book_note", "TEXT NOT NULL DEFAULT ''")?;
        ensure_column(&self.conn, "books", "is_read", "INTEGER NOT NULL DEFAULT 0")?;
        ensure_column(&self.conn, "books", "progress_before_read", "REAL")?;
        ensure_column(&self.conn, "books", "chapter_before_read", "INTEGER")?;
        ensure_column(&self.conn, "books", "offset_before_read", "INTEGER")?;
        Ok(())
    }

    pub fn conn(&self) -> &Connection {
        &self.conn
    }

    pub fn conn_mut(&mut self) -> &mut Connection {
        &mut self.conn
    }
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
