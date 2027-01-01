use crate::db::Database;
use crate::error::AppResult;
use crate::models::{now_unix_ms, DictionaryEntry, DictionaryPackStatus, DictionarySense};
use rusqlite::{params, OptionalExtension};

pub const PACK_ES_EN: &str = "es-en";
pub const PACK_EN_ES: &str = "en-es";
pub const PACK_CACHE: &str = "cache";

pub fn normalize_word(word: &str) -> String {
    word.trim()
        .trim_matches(|c: char| !c.is_alphanumeric() && c != '-' && c != '\'')
        .to_lowercase()
}

pub fn list_packs(db: &Database) -> AppResult<Vec<DictionaryPackStatus>> {
    let specs = [
        (PACK_ES_EN, "Español → Inglés"),
        (PACK_EN_ES, "Inglés → Español"),
    ];
    let mut out = Vec::new();
    for (id, label) in specs {
        let row: Option<(i64, i64)> = db
            .conn()
            .query_row(
                "SELECT entry_count, downloaded_at FROM dictionary_packs WHERE id = ?1",
                params![id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        out.push(DictionaryPackStatus {
            id: id.to_string(),
            label: label.to_string(),
            installed: row.is_some(),
            entry_count: row.map(|r| r.0).unwrap_or(0),
            downloaded_at: row.map(|r| r.1),
        });
    }
    Ok(out)
}

pub fn lookup_cached(db: &Database, word: &str) -> AppResult<Option<DictionaryEntry>> {
    lookup_in_packs(db, word, &[PACK_CACHE])
}

pub fn lookup_local(db: &Database, word: &str) -> AppResult<Option<DictionaryEntry>> {
    lookup_in_packs(db, word, &[PACK_CACHE, PACK_ES_EN, PACK_EN_ES])
}

fn lookup_in_packs(
    db: &Database,
    word: &str,
    packs: &[&str],
) -> AppResult<Option<DictionaryEntry>> {
    let key = normalize_word(word);
    if key.is_empty() {
        return Ok(None);
    }
    for pack in packs {
        let payload: Option<String> = db
            .conn()
            .query_row(
                "SELECT payload FROM dictionary_entries WHERE pack_id = ?1 AND word = ?2",
                params![pack, key],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(payload) = payload {
            let entry: DictionaryEntry = serde_json::from_str(&payload)?;
            return Ok(Some(entry));
        }
    }
    Ok(None)
}

pub fn cache_entry(db: &Database, entry: &DictionaryEntry) -> AppResult<()> {
    let key = normalize_word(&entry.word);
    if key.is_empty() {
        return Ok(());
    }
    let payload = serde_json::to_string(entry)?;
    db.conn().execute(
        "INSERT OR REPLACE INTO dictionary_entries (pack_id, word, payload) VALUES (?1, ?2, ?3)",
        params![PACK_CACHE, key, payload],
    )?;
    Ok(())
}

pub fn replace_pack_entries(
    db: &mut Database,
    pack_id: &str,
    label: &str,
    entries: &[(String, DictionaryEntry)],
) -> AppResult<i64> {
    let tx = db.conn_mut().transaction()?;
    tx.execute(
        "DELETE FROM dictionary_entries WHERE pack_id = ?1",
        params![pack_id],
    )?;
    {
        let mut stmt = tx.prepare(
            "INSERT OR REPLACE INTO dictionary_entries (pack_id, word, payload) VALUES (?1, ?2, ?3)",
        )?;
        for (word, entry) in entries {
            let payload = serde_json::to_string(entry)?;
            stmt.execute(params![pack_id, word, payload])?;
        }
    }
    let count = entries.len() as i64;
    tx.execute(
        "INSERT OR REPLACE INTO dictionary_packs (id, label, entry_count, downloaded_at)
         VALUES (?1, ?2, ?3, ?4)",
        params![pack_id, label, count, now_unix_ms()],
    )?;
    tx.commit()?;
    Ok(count)
}

pub fn delete_pack(db: &mut Database, pack_id: &str) -> AppResult<()> {
    let tx = db.conn_mut().transaction()?;
    tx.execute(
        "DELETE FROM dictionary_entries WHERE pack_id = ?1",
        params![pack_id],
    )?;
    tx.execute("DELETE FROM dictionary_packs WHERE id = ?1", params![pack_id])?;
    tx.commit()?;
    Ok(())
}

pub fn senses_from_langle(value: &serde_json::Value) -> Vec<DictionarySense> {
    let mut senses = Vec::new();
    if let Some(arr) = value.as_array() {
        for item in arr {
            if let Some(pair) = item.as_array() {
                let pos = pair
                    .first()
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let definition = pair
                    .get(1)
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                if !definition.is_empty() {
                    senses.push(DictionarySense { pos, definition });
                }
            }
        }
    }
    senses
}
