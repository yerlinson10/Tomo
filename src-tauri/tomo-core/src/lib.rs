pub mod db;
pub mod error;
pub mod format_detect;
pub mod importer;
pub mod models;
pub mod parsers;
pub mod remote;
pub mod update;

pub use error::{AppError, AppResult};
pub use models::*;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::books::{
        delete_book, get_book, insert_book, list_books, set_book_read, toggle_favorite,
        update_reading_progress, NewBook,
    };
    use crate::db::chapters::{get_chapter_content, get_toc, insert_chapters_batch, NewChapter};
    use crate::db::Database;

    fn seed_book(db: &mut Database, id: &str, title: &str) {
        let tx = db.conn_mut().transaction().unwrap();
        insert_book(
            &tx,
            &NewBook {
                id,
                title,
                author: "Autor Prueba",
                format: BookFormat::Epub,
                cover_path: None,
                file_path: "/books/test.epub",
                total_chapters: 2,
            },
        )
        .unwrap();
        insert_chapters_batch(
            &tx,
            id,
            &[
                NewChapter {
                    chapter_index: 0,
                    title: "Capítulo 1",
                    content_html: "<p>La canción del viento.</p>",
                    plain_text: "La canción del viento.",
                },
                NewChapter {
                    chapter_index: 1,
                    title: "Capítulo 2",
                    content_html: "<p>Bajo la noche clara.</p>",
                    plain_text: "Bajo la noche clara.",
                },
            ],
        )
        .unwrap();
        tx.commit().unwrap();
    }

    #[test]
    fn db_schema_crud_and_cascade_cleanup() {
        let mut db = Database::open_in_memory().unwrap();
        seed_book(&mut db, "b1", "Libro Uno");
        seed_book(&mut db, "b2", "Libro Dos");

        let books = list_books(&db, false).unwrap();
        assert_eq!(books.len(), 2);

        let fav = toggle_favorite(&db, "b1").unwrap();
        assert!(fav);
        let fav_books = list_books(&db, true).unwrap();
        assert_eq!(fav_books.len(), 1);
        assert_eq!(fav_books[0].id, "b1");

        update_reading_progress(&db, "b1", 1, 12, 0.75).unwrap();
        let b1 = get_book(&db, "b1").unwrap();
        assert_eq!(b1.current_chapter, 1);
        assert_eq!(b1.current_offset, 12);
        assert!((b1.progress - 0.75).abs() < 1e-6);

        let toc = get_toc(&db, "b1").unwrap();
        assert_eq!(toc.len(), 2);
        assert_eq!(toc[0].title, "Capítulo 1");
        assert!(toc[0].char_count > 0);

        let ch0 = get_chapter_content(&db, "b1", 0).unwrap();
        assert_eq!(ch0.plain_text, "La canción del viento.");

        // FTS5 contains b1 before delete
        let fts_before: i64 = db
            .conn()
            .query_row(
                "SELECT COUNT(*) FROM chapters_fts WHERE book_id = 'b1'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(fts_before, 2);

        // Delete removes books, chapters (FK cascade), and chapters_fts
        delete_book(&mut db, "b1").unwrap();
        let fts_after: i64 = db
            .conn()
            .query_row(
                "SELECT COUNT(*) FROM chapters_fts WHERE book_id = 'b1'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        let ch_after: i64 = db
            .conn()
            .query_row("SELECT COUNT(*) FROM chapters WHERE book_id = 'b1'", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(fts_after, 0);
        assert_eq!(ch_after, 0);
        assert_eq!(list_books(&db, false).unwrap().len(), 1);
    }

    #[test]
    fn unique_chapter_index_enforced() {
        let mut db = Database::open_in_memory().unwrap();
        seed_book(&mut db, "b1", "Libro Uno");
        let err = insert_chapters_batch(
            db.conn(),
            "b1",
            &[NewChapter {
                chapter_index: 0,
                title: "Dup",
                content_html: "<p>Dup</p>",
                plain_text: "Dup",
            }],
        );
        assert!(err.is_err());
    }

    #[test]
    fn unread_restores_progress_saved_before_marking_read() {
        let mut db = Database::open_in_memory().unwrap();
        seed_book(&mut db, "b1", "Libro Uno");
        update_reading_progress(&db, "b1", 1, 12, 0.42).unwrap();

        let marked = set_book_read(&db, "b1", true).unwrap();
        assert!(marked.is_read);
        assert!((marked.progress - 1.0).abs() < 1e-6);

        let restored = set_book_read(&db, "b1", false).unwrap();
        assert!(!restored.is_read);
        assert_eq!(restored.current_chapter, 1);
        assert_eq!(restored.current_offset, 12);
        assert!((restored.progress - 0.42).abs() < 1e-6);
    }

    #[test]
    fn importer_ingests_txt_into_sqlite_and_fts() {
        let dir = tempfile::tempdir().unwrap();
        let paths = AppPaths::from_root(dir.path().join("app_data"));
        let source = dir.path().join("cuento.txt");
        std::fs::write(&source, "Capítulo 1\nHabía una vez un gato lector.").unwrap();

        let mut db = Database::open_in_memory().unwrap();
        let book = importer::import_local_file(
            &mut db,
            &paths,
            &source,
            BookFormat::Txt,
            Some("mi_cuento.txt"),
        )
        .unwrap();

        assert_eq!(book.total_chapters, 1);
        assert!(std::path::Path::new(&book.file_path).exists());
        let ch = get_chapter_content(&db, &book.id, 0).unwrap();
        assert!(ch.plain_text.contains("gato lector"));
    }
}
