use crate::error::AppResult;
use crate::models::{BookFormat, GutendexSearchResult, RemoteBook};
use crate::remote::shared_http_client;
use serde::Deserialize;

#[derive(Deserialize)]
struct OpenLibraryResponse {
    num_found: Option<u64>,
    docs: Vec<OpenLibraryDoc>,
}

#[derive(Deserialize)]
struct OpenLibraryEditions {
    #[serde(default)]
    docs: Vec<OpenLibraryEdition>,
}

#[derive(Deserialize)]
struct OpenLibraryEdition {
    title: Option<String>,
    cover_i: Option<u64>,
    language: Option<Vec<String>>,
    ia: Option<Vec<String>>,
    ebook_access: Option<String>,
    public_scan_b: Option<bool>,
}

#[derive(Deserialize)]
struct OpenLibraryDoc {
    key: String,
    title: String,
    author_name: Option<Vec<String>>,
    cover_i: Option<u64>,
    language: Option<Vec<String>>,
    ia: Option<Vec<String>>,
    ebook_access: Option<String>,
    public_scan_b: Option<bool>,
    first_publish_year: Option<i32>,
    subject: Option<Vec<String>>,
    first_sentence: Option<Vec<String>>,
    editions: Option<OpenLibraryEditions>,
}

fn iso1_to_iso2_ol(lang: &str) -> Option<&'static str> {
    match lang.to_ascii_lowercase().as_str() {
        "es" => Some("spa"),
        "en" => Some("eng"),
        "fr" => Some("fre"),
        "pt" => Some("por"),
        "de" => Some("ger"),
        "it" => Some("ita"),
        _ => None,
    }
}

fn normalize_ol_lang(code: &str) -> String {
    match code.to_ascii_lowercase().as_str() {
        "spa" => "es".to_string(),
        "eng" => "en".to_string(),
        "fre" | "fra" => "fr".to_string(),
        "por" => "pt".to_string(),
        "ger" | "deu" => "de".to_string(),
        "ita" => "it".to_string(),
        other => other.to_string(),
    }
}

fn lang_matches_iso2(code: &str, want_iso2: &str) -> bool {
    if code.eq_ignore_ascii_case(want_iso2) {
        return true;
    }
    match want_iso2 {
        "fre" => code.eq_ignore_ascii_case("fra"),
        "ger" => code.eq_ignore_ascii_case("deu"),
        _ => false,
    }
}

/// Picks the first non-audiobook Internet Archive identifier so we don't try to
/// download `.epub` from LibriVox audio-only uploads.
fn pick_text_ia_id(ia_list: Option<&Vec<String>>) -> Option<String> {
    ia_list?
        .iter()
        .map(|s| s.trim())
        .find(|s| !s.is_empty() && !s.to_ascii_lowercase().contains("librivox"))
        .map(str::to_string)
}

/// Parses Open Library `/search.json` response, keeping only public-domain /
/// openly downloadable Internet Archive text editions (`ebook_access == "public"`).
/// When `requested_language` is set (e.g. `Some("es")`), prefers edition-level
/// matches in that language so titles, covers, and EPUB downloads strictly honor
/// the active language filter.
pub fn parse_openlibrary_response(
    json_str: &str,
    page: u32,
    limit: u32,
    requested_language: Option<&str>,
) -> AppResult<GutendexSearchResult> {
    let req_iso1 = requested_language
        .map(str::trim)
        .filter(|l| !l.is_empty() && *l != "all")
        .map(str::to_ascii_lowercase);
    let req_iso2 = req_iso1.as_deref().and_then(iso1_to_iso2_ol);

    let resp: OpenLibraryResponse = serde_json::from_str(json_str)?;
    let doc_count = resp.docs.len();
    let mut results = Vec::new();

    for doc in resp.docs {
        let mut chosen_title = doc.title;
        let mut chosen_cover = doc.cover_i;
        let chosen_ia: Option<String>;
        let chosen_lang: Option<String>;

        if let Some(want_iso2) = req_iso2 {
            // Prefer matching public text edition in the requested language
            if let Some(editions) = doc.editions {
                let mut best: Option<(u8, OpenLibraryEdition, String)> = None;
                for ed in editions.docs {
                    let is_public = ed.ebook_access.as_deref() == Some("public")
                        || ed.public_scan_b.unwrap_or(false);
                    if !is_public {
                        continue;
                    }
                    let Some(ia_id) = pick_text_ia_id(ed.ia.as_ref()) else {
                        continue;
                    };
                    let langs = ed.language.as_deref().unwrap_or(&[]);
                    let has_lang = langs.iter().any(|l| lang_matches_iso2(l, want_iso2));
                    if !has_lang {
                        continue;
                    }
                    // Score 2 if the requested language is the primary (first) language,
                    // score 1 if it's a secondary language on a bilingual edition.
                    let score = if langs
                        .first()
                        .is_some_and(|l| lang_matches_iso2(l, want_iso2))
                    {
                        2
                    } else {
                        1
                    };
                    if best.as_ref().is_none_or(|(s, _, _)| score > *s) {
                        best = Some((score, ed, ia_id));
                        if score == 2 {
                            break;
                        }
                    }
                }
                if let Some((_, ed, ia_id)) = best {
                    if let Some(t) = ed.title.filter(|s| !s.trim().is_empty()) {
                        chosen_title = t;
                    }
                    if ed.cover_i.is_some() {
                        chosen_cover = ed.cover_i;
                    }
                    chosen_ia = Some(ia_id);
                    chosen_lang = req_iso1.clone();
                } else {
                    continue;
                }
            } else {
                // Fallback when editions were not embedded (e.g. unit tests or older payloads)
                let is_public = doc.ebook_access.as_deref() == Some("public")
                    || doc.public_scan_b.unwrap_or(false);
                let has_lang = doc
                    .language
                    .as_deref()
                    .unwrap_or(&[])
                    .iter()
                    .any(|l| lang_matches_iso2(l, want_iso2));
                if !is_public || !has_lang {
                    continue;
                }
                chosen_ia = pick_text_ia_id(doc.ia.as_ref());
                chosen_lang = req_iso1.clone();
            }
        } else {
            let is_public = doc.ebook_access.as_deref() == Some("public")
                || doc.public_scan_b.unwrap_or(false);
            if !is_public {
                continue;
            }
            chosen_ia = pick_text_ia_id(doc.ia.as_ref());
            chosen_lang = doc
                .language
                .and_then(|mut langs| langs.drain(..).next())
                .map(|l| normalize_ol_lang(&l));
        }

        let Some(ia_id) = chosen_ia else {
            continue;
        };

        let author = doc
            .author_name
            .unwrap_or_default()
            .into_iter()
            .take(2)
            .collect::<Vec<_>>()
            .join(", ");
        let cover_url =
            chosen_cover.map(|id| format!("https://covers.openlibrary.org/b/id/{id}-M.jpg"));
        let download_url = format!("https://archive.org/download/{ia_id}/{ia_id}.epub");
        let description = doc
            .first_sentence
            .and_then(|mut s| s.drain(..).next())
            .filter(|s| !s.trim().is_empty());
        let subjects = doc.subject.unwrap_or_default().into_iter().take(5).collect();

        results.push(RemoteBook {
            source_id: format!("openlibrary:{}", doc.key),
            title: chosen_title,
            author,
            cover_url,
            download_url,
            format: BookFormat::Epub,
            language: chosen_lang,
            description,
            subjects,
            download_count: None,
            publish_year: doc.first_publish_year,
        });
    }

    let total = resp.num_found.unwrap_or(0);
    let has_next = (page as u64 * limit as u64) < total && doc_count > 0;

    Ok(GutendexSearchResult { results, has_next })
}

pub async fn search_openlibrary(
    query: &str,
    page: u32,
    language: Option<&str>,
) -> AppResult<GutendexSearchResult> {
    let limit = 16u32;
    let iso2 = language
        .map(str::trim)
        .filter(|l| !l.is_empty() && *l != "all")
        .and_then(iso1_to_iso2_ol);

    let mut url = url::Url::parse("https://openlibrary.org/search.json")?;
    {
        let mut pairs = url.query_pairs_mut();
        let base_q = if query.trim().is_empty() {
            "subject:classics".to_string()
        } else if query.trim().contains(char::is_whitespace) {
            format!("({})", query.trim())
        } else {
            query.trim().to_string()
        };
        let final_q = format!("{base_q} ebook_access:public");
        pairs.append_pair("q", &final_q);
        if let Some(code) = iso2 {
            pairs.append_pair("language", code);
        }
        pairs.append_pair("has_fulltext", "true");
        pairs.append_pair("page", &page.max(1).to_string());
        pairs.append_pair("limit", &limit.to_string());
        if iso2.is_some() {
            // Request edition-level fields so we get the actual localized edition
            // (title, cover, and public IA text ID) instead of a random English/foreign scan.
            pairs.append_pair(
                "fields",
                "key,title,author_name,cover_i,language,first_publish_year,editions,editions.title,editions.language,editions.ia,editions.ebook_access,editions.public_scan_b,editions.cover_i",
            );
        } else {
            pairs.append_pair(
                "fields",
                "key,title,author_name,cover_i,language,ia,ebook_access,public_scan_b,first_publish_year",
            );
        }
    }

    let body = shared_http_client()
        .get(url)
        .send()
        .await?
        .error_for_status()?
        .text()
        .await?;
    parse_openlibrary_response(&body, page.max(1), limit, language)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_openlibrary_public_domain_books_only() {
        let mock = r#"{
          "num_found": 50,
          "docs": [
            {
              "key": "/works/OL1W",
              "title": "Frankenstein",
              "author_name": ["Mary Shelley"],
              "cover_i": 12345,
              "language": ["eng"],
              "ia": ["frankenstein00shel"],
              "ebook_access": "public",
              "public_scan_b": true,
              "first_publish_year": 1818,
              "subject": ["Gothic fiction", "Science fiction"],
              "first_sentence": ["You will rejoice to hear that no disaster has accompanied the commencement of an enterprise."]
            },
            {
              "key": "/works/OL2W",
              "title": "Borrowable Only Book",
              "author_name": ["Someone"],
              "ia": ["borrowonly"],
              "ebook_access": "borrowable",
              "public_scan_b": false
            }
          ]
        }"#;
        let res = parse_openlibrary_response(mock, 1, 20, None).unwrap();
        assert!(res.has_next);
        assert_eq!(res.results.len(), 1);
        assert_eq!(res.results[0].title, "Frankenstein");
        assert_eq!(res.results[0].language.as_deref(), Some("en"));
        assert_eq!(res.results[0].publish_year, Some(1818));
        assert_eq!(res.results[0].subjects.len(), 2);
        assert!(res.results[0].description.is_some());
    }

    #[test]
    fn picks_matching_spanish_text_edition_and_skips_librivox() {
        let mock = r#"{
          "num_found": 40,
          "docs": [
            {
              "key": "/works/OL10W",
              "title": "Odyssey",
              "author_name": ["Homer"],
              "cover_i": 100,
              "language": ["dut", "eng", "spa"],
              "first_publish_year": -800,
              "editions": {
                "docs": [
                  {
                    "title": "La Odisea (Audiobook)",
                    "language": ["spa"],
                    "ia": ["odisea_1701_librivox"],
                    "ebook_access": "public"
                  },
                  {
                    "title": "La Odisea",
                    "cover_i": 200,
                    "language": ["spa", "grc"],
                    "ia": ["laodisea00homeuoft"],
                    "ebook_access": "public"
                  }
                ]
              }
            },
            {
              "key": "/works/OL11W",
              "title": "Borrowable Spanish Only",
              "author_name": ["Author"],
              "language": ["eng", "spa"],
              "editions": {
                "docs": [
                  {
                    "title": "Edición prestable",
                    "language": ["spa"],
                    "ia": ["prestable00auth"],
                    "ebook_access": "borrowable"
                  }
                ]
              }
            }
          ]
        }"#;
        let res = parse_openlibrary_response(mock, 2, 16, Some("es")).unwrap();
        assert!(res.has_next);
        assert_eq!(res.results.len(), 1);
        assert_eq!(res.results[0].title, "La Odisea");
        assert_eq!(res.results[0].language.as_deref(), Some("es"));
        assert_eq!(
            res.results[0].download_url,
            "https://archive.org/download/laodisea00homeuoft/laodisea00homeuoft.epub"
        );
        assert_eq!(
            res.results[0].cover_url.as_deref(),
            Some("https://covers.openlibrary.org/b/id/200-M.jpg")
        );
    }
}
