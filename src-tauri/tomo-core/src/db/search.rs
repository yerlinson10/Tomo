use crate::db::Database;
use crate::error::AppResult;
use crate::models::SearchHit;
use rusqlite::params;

/// Sanitizes arbitrary user input into a safe FTS5 MATCH expression by splitting
/// into alphanumeric tokens and wrapping each token in double quotes with prefix matching.
pub fn build_fts_query(raw: &str) -> Option<String> {
    let mut terms = Vec::new();
    let mut current = String::new();
    for ch in raw.chars() {
        if ch.is_alphanumeric() {
            current.push(ch);
        } else if !current.is_empty() {
            terms.push(std::mem::take(&mut current));
        }
    }
    if !current.is_empty() {
        terms.push(current);
    }
    if terms.is_empty() {
        return None;
    }
    Some(
        terms
            .into_iter()
            .map(|t| format!("\"{}\"*", t.replace('"', "\"\"")))
            .collect::<Vec<_>>()
            .join(" "),
    )
}

fn fold_diacritics_char(c: char) -> char {
    match c.to_ascii_lowercase() {
        'á' | 'à' | 'ä' | 'â' | 'ã' => 'a',
        'é' | 'è' | 'ë' | 'ê' => 'e',
        'í' | 'ì' | 'ï' | 'î' => 'i',
        'ó' | 'ò' | 'ö' | 'ô' | 'õ' => 'o',
        'ú' | 'ù' | 'ü' | 'û' => 'u',
        'ñ' => 'n',
        'ç' => 'c',
        other => other,
    }
}

/// Computes the UTF-16 code unit offset of the first query term match inside `plain_text`
/// (case- and diacritic-insensitive) so the reader jumps directly to the matching page.
pub fn find_utf16_match_offset(plain_text: &str, raw_query: &str) -> i64 {
    let first_term: String = raw_query
        .chars()
        .skip_while(|c| !c.is_alphanumeric())
        .take_while(|c| c.is_alphanumeric())
        .map(fold_diacritics_char)
        .collect();
    if first_term.is_empty() {
        return 0;
    }

    let folded_chars: Vec<(usize, char)> = {
        let mut utf16_pos = 0usize;
        let mut out = Vec::new();
        for ch in plain_text.chars() {
            for lc in ch.to_lowercase() {
                out.push((utf16_pos, fold_diacritics_char(lc)));
            }
            utf16_pos += ch.len_utf16();
        }
        out
    };
    let needle: Vec<char> = first_term.chars().collect();
    if needle.len() > folded_chars.len() {
        return 0;
    }
    for i in 0..=folded_chars.len() - needle.len() {
        let matched = needle
            .iter()
            .enumerate()
            .all(|(j, nc)| folded_chars[i + j].1 == *nc);
        if matched {
            return folded_chars[i].0 as i64;
        }
    }
    0
}

pub fn search_in_book(
    db: &Database,
    book_id: &str,
    raw_query: &str,
    limit: u32,
) -> AppResult<Vec<SearchHit>> {
    let Some(fts_query) = build_fts_query(raw_query) else {
        return Ok(Vec::new());
    };
    let lim = limit.clamp(1, 200) as i64;
    let mut stmt = db.conn().prepare(
        "SELECT f.book_id,
                b.title,
                f.chapter_index,
                f.title,
                snippet(chapters_fts, 3, char(1), char(2), '…', 18),
                c.plain_text
         FROM chapters_fts f
         JOIN books b ON b.id = f.book_id
         JOIN chapters c ON c.book_id = f.book_id AND c.chapter_index = f.chapter_index
         WHERE chapters_fts MATCH ?1 AND f.book_id = ?2
         ORDER BY bm25(chapters_fts)
         LIMIT ?3",
    )?;
    let rows = stmt.query_map(params![fts_query, book_id, lim], |r| {
        let plain_text: String = r.get(5)?;
        Ok(SearchHit {
            book_id: r.get(0)?,
            book_title: r.get(1)?,
            chapter_index: r.get(2)?,
            chapter_title: r.get(3)?,
            snippet: r.get(4)?,
            match_offset: find_utf16_match_offset(&plain_text, raw_query),
        })
    })?;
    let mut hits = Vec::new();
    for row in rows {
        hits.push(row?);
    }
    Ok(hits)
}

pub fn search_library(db: &Database, raw_query: &str, limit: u32) -> AppResult<Vec<SearchHit>> {
    let Some(fts_query) = build_fts_query(raw_query) else {
        return Ok(Vec::new());
    };
    let lim = limit.clamp(1, 200) as i64;
    let mut stmt = db.conn().prepare(
        "SELECT f.book_id,
                b.title,
                f.chapter_index,
                f.title,
                snippet(chapters_fts, 3, char(1), char(2), '…', 18),
                c.plain_text
         FROM chapters_fts f
         JOIN books b ON b.id = f.book_id
         JOIN chapters c ON c.book_id = f.book_id AND c.chapter_index = f.chapter_index
         WHERE chapters_fts MATCH ?1
         ORDER BY bm25(chapters_fts)
         LIMIT ?2",
    )?;
    let rows = stmt.query_map(params![fts_query, lim], |r| {
        let plain_text: String = r.get(5)?;
        Ok(SearchHit {
            book_id: r.get(0)?,
            book_title: r.get(1)?,
            chapter_index: r.get(2)?,
            chapter_title: r.get(3)?,
            snippet: r.get(4)?,
            match_offset: find_utf16_match_offset(&plain_text, raw_query),
        })
    })?;
    let mut hits = Vec::new();
    for row in rows {
        hits.push(row?);
    }
    Ok(hits)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::books::{insert_book, NewBook};
    use crate::db::chapters::{insert_chapters_batch, NewChapter};
    use crate::models::BookFormat;

    #[test]
    fn fts5_matches_accents_and_handles_special_chars() {
        let mut db = Database::open_in_memory().unwrap();
        let tx = db.conn_mut().transaction().unwrap();
        insert_book(
            &tx,
            &NewBook {
                id: "b1",
                title: "Poemas",
                author: "A",
                format: BookFormat::Txt,
                cover_path: None,
                file_path: "/tmp/p.txt",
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
                content_html: "<p>Escuchaba una canción de C++ y foo-bar.</p>",
                plain_text: "Escuchaba una canción de C++ y foo-bar.",
            }],
        )
        .unwrap();
        tx.commit().unwrap();

        let hits = search_in_book(&db, "b1", "cancion", 10).unwrap();
        assert_eq!(hits.len(), 1);
        assert!(hits[0].snippet.contains('\u{0001}'));
        assert!(hits[0].snippet.contains('\u{0002}'));
        assert_eq!(hits[0].match_offset, 14);

        // Special characters must never trigger FTS5 syntax errors
        let _ = search_library(&db, "C++", 10).unwrap();
        let _ = search_library(&db, "foo-bar", 10).unwrap();
        let _ = search_library(&db, "\"comillas\" * :", 10).unwrap();
        assert!(search_library(&db, "   ---   ", 10).unwrap().is_empty());
    }
}
