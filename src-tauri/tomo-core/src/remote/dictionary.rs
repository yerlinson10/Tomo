use crate::db::dictionary::{normalize_word, senses_from_langle, PACK_EN_ES, PACK_ES_EN};
use crate::error::{AppError, AppResult};
use crate::models::{DictionaryEntry, DictionarySense};
use crate::remote::{shared_download_client, shared_http_client};
use serde::Deserialize;
use serde_json::Value;
use std::collections::HashMap;

#[derive(Debug, Deserialize)]
struct WikiQuery {
    query: Option<WikiQueryInner>,
}

#[derive(Debug, Deserialize)]
struct WikiQueryInner {
    pages: HashMap<String, WikiPage>,
}

#[derive(Debug, Deserialize)]
struct WikiPage {
    extract: Option<String>,
    missing: Option<String>,
}

#[derive(Debug, Deserialize)]
struct PackIndex {
    shards: Vec<PackShard>,
}

#[derive(Debug, Deserialize)]
struct PackShard {
    file: String,
}

pub fn pack_base_url(pack_id: &str) -> AppResult<&'static str> {
    match pack_id {
        PACK_ES_EN => Ok("https://cdn.jsdelivr.net/npm/@langle/es-en"),
        PACK_EN_ES => Ok("https://cdn.jsdelivr.net/npm/@langle/en-es"),
        _ => Err(AppError::InvalidInput(format!(
            "Diccionario desconocido: {pack_id}"
        ))),
    }
}

pub fn pack_label(pack_id: &str) -> String {
    match pack_id {
        PACK_ES_EN => "Español → Inglés".to_string(),
        PACK_EN_ES => "Inglés → Español".to_string(),
        _ => pack_id.to_string(),
    }
}

pub async fn lookup_online(word: &str, language: &str) -> AppResult<Option<DictionaryEntry>> {
    let key = normalize_word(word);
    if key.is_empty() {
        return Ok(None);
    }
    let lang = if language.trim().is_empty() {
        "es"
    } else {
        language.trim()
    };
    if let Some(entry) = lookup_wiktionary(&key, lang).await? {
        return Ok(Some(entry));
    }
    if lang != "en" {
        if let Some(entry) = lookup_wiktionary(&key, "en").await? {
            return Ok(Some(entry));
        }
    }
    if lang != "es" {
        if let Some(entry) = lookup_wiktionary(&key, "es").await? {
            return Ok(Some(entry));
        }
    }
    Ok(None)
}

async fn lookup_wiktionary(word: &str, lang: &str) -> AppResult<Option<DictionaryEntry>> {
    let host = if lang == "en" {
        "en.wiktionary.org"
    } else {
        "es.wiktionary.org"
    };
    let url = format!(
        "https://{host}/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&format=json&titles={}",
        urlencoding_lite(word)
    );
    let resp = shared_http_client().get(&url).send().await?;
    if !resp.status().is_success() {
        return Ok(None);
    }
    let parsed: WikiQuery = resp.json().await?;
    let Some(query) = parsed.query else {
        return Ok(None);
    };
    for page in query.pages.values() {
        if page.missing.is_some() {
            continue;
        }
        if let Some(extract) = page.extract.as_deref() {
            let senses = senses_from_extract(extract, lang);
            if !senses.is_empty() {
                return Ok(Some(DictionaryEntry {
                    word: word.to_string(),
                    language: lang.to_string(),
                    source: format!("wiktionary-{lang}"),
                    senses,
                }));
            }
        }
    }
    Ok(None)
}

fn senses_from_extract(extract: &str, lang: &str) -> Vec<DictionarySense> {
    let section_header = if lang == "en" {
        "== English =="
    } else {
        "== Español =="
    };
    let mut in_lang = false;
    let mut senses = Vec::new();
    let mut current_pos = String::new();
    let mut pending_number = false;

    for raw in extract.lines() {
        let line = raw.trim();
        if line.starts_with("== ") && line.ends_with(" ==") && !line.starts_with("=== ") {
            in_lang = line.eq_ignore_ascii_case(section_header);
            pending_number = false;
            continue;
        }
        if !in_lang {
            continue;
        }
        if line.starts_with("===") {
            current_pos = line.trim_matches('=').trim().to_string();
            pending_number = false;
            continue;
        }
        if pending_number && !line.is_empty() && numbered_definition(line).is_none() {
            senses.push(DictionarySense {
                pos: current_pos.clone(),
                definition: line.to_string(),
            });
            pending_number = false;
            if senses.len() >= 8 {
                break;
            }
            continue;
        }
        if let Some(def) = numbered_definition(line) {
            senses.push(DictionarySense {
                pos: current_pos.clone(),
                definition: def,
            });
            pending_number = false;
            if senses.len() >= 8 {
                break;
            }
        } else if is_bare_sense_number(line) {
            pending_number = true;
        }
    }

    if senses.is_empty() {
        // Fallback: take the first useful lines if language headers were missing.
        for raw in extract.lines() {
            if let Some(def) = numbered_definition(raw.trim()) {
                senses.push(DictionarySense {
                    pos: String::new(),
                    definition: def,
                });
                if senses.len() >= 6 {
                    break;
                }
            }
        }
    }
    senses
}

fn is_bare_sense_number(line: &str) -> bool {
    let trimmed = line.trim();
    !trimmed.is_empty() && trimmed.chars().all(|c| c.is_ascii_digit())
}

fn numbered_definition(line: &str) -> Option<String> {
    let trimmed = line.trim();
    let mut chars = trimmed.chars();
    let first = chars.next()?;
    if !first.is_ascii_digit() {
        return None;
    }
    let rest = trimmed.trim_start_matches(|c: char| c.is_ascii_digit() || c == '.' || c == ')');
    let def = rest.trim();
    if def.len() < 3 {
        None
    } else {
        Some(def.to_string())
    }
}

fn urlencoding_lite(input: &str) -> String {
    let mut out = String::new();
    for b in input.as_bytes() {
        match *b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(*b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

pub async fn download_pack_entries(pack_id: &str) -> AppResult<Vec<(String, DictionaryEntry)>> {
    let base = pack_base_url(pack_id)?;
    let index_url = format!("{base}/index.json");
    let index: PackIndex = shared_download_client()
        .get(&index_url)
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;

    let language = if pack_id == PACK_EN_ES { "en" } else { "es" };
    let mut entries = Vec::new();
    for shard in index.shards {
        let url = format!("{base}/{}", shard.file);
        let value: Value = shared_download_client()
            .get(&url)
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        let Some(map) = value.as_object() else {
            continue;
        };
        for (word, senses_val) in map {
            let senses = senses_from_langle(senses_val);
            if senses.is_empty() {
                continue;
            }
            let key = normalize_word(word);
            if key.is_empty() {
                continue;
            }
            entries.push((
                key.clone(),
                DictionaryEntry {
                    word: key,
                    language: language.to_string(),
                    source: format!("pack-{pack_id}"),
                    senses,
                },
            ));
        }
    }
    if entries.is_empty() {
        return Err(AppError::Parse(
            "El diccionario descargado no contenía entradas".into(),
        ));
    }
    Ok(entries)
}
