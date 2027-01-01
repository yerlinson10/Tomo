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

/// Parses Open Library `/search.json` response, keeping only public-domain /
/// openly downloadable Internet Archive editions (`ebook_access == "public"`).
pub fn parse_openlibrary_response(
    json_str: &str,
    page: u32,
    limit: u32,
) -> AppResult<GutendexSearchResult> {
    let resp: OpenLibraryResponse = serde_json::from_str(json_str)?;
    let mut results = Vec::new();

    for doc in resp.docs {
        let is_public =
            doc.ebook_access.as_deref() == Some("public") || doc.public_scan_b.unwrap_or(false);
        if !is_public {
            continue;
        }
        let Some(ia_id) = doc
            .ia
            .as_ref()
            .and_then(|list| list.first())
            .filter(|s| !s.trim().is_empty())
        else {
            continue;
        };

        let author = doc
            .author_name
            .unwrap_or_default()
            .into_iter()
            .take(2)
            .collect::<Vec<_>>()
            .join(", ");
        let cover_url = doc
            .cover_i
            .map(|id| format!("https://covers.openlibrary.org/b/id/{id}-M.jpg"));
        let language = doc
            .language
            .and_then(|mut langs| langs.drain(..).next())
            .map(|l| normalize_ol_lang(&l));
        let download_url = format!("https://archive.org/download/{ia_id}/{ia_id}.epub");
        let description = doc
            .first_sentence
            .and_then(|mut s| s.drain(..).next())
            .filter(|s| !s.trim().is_empty());
        let subjects = doc
            .subject
            .unwrap_or_default()
            .into_iter()
            .take(5)
            .collect();

        results.push(RemoteBook {
            source_id: format!("openlibrary:{}", doc.key),
            title: doc.title,
            author,
            cover_url,
            download_url,
            format: BookFormat::Epub,
            language,
            description,
            subjects,
            download_count: None,
            publish_year: doc.first_publish_year,
        });
    }

    let total = resp.num_found.unwrap_or(0);
    let has_next = (page as u64 * limit as u64) < total && !results.is_empty();

    Ok(GutendexSearchResult { results, has_next })
}

pub async fn search_openlibrary(
    query: &str,
    page: u32,
    language: Option<&str>,
) -> AppResult<GutendexSearchResult> {
    let limit = 18u32;
    let mut url = url::Url::parse("https://openlibrary.org/search.json")?;
    {
        let mut pairs = url.query_pairs_mut();
        let base_q = if query.trim().is_empty() {
            "subject:classics".to_string()
        } else {
            query.trim().to_string()
        };
        let final_q = match language.and_then(iso1_to_iso2_ol) {
            Some(iso2) => format!("{base_q} language:{iso2}"),
            None => base_q,
        };
        pairs.append_pair("q", &final_q);
        pairs.append_pair("has_fulltext", "true");
        pairs.append_pair("ebook_access", "public");
        pairs.append_pair("page", &page.max(1).to_string());
        pairs.append_pair("limit", &limit.to_string());
        pairs.append_pair(
            "fields",
            "key,title,author_name,cover_i,language,ia,ebook_access,public_scan_b,first_publish_year,subject,first_sentence",
        );
    }

    let body = shared_http_client()
        .get(url)
        .send()
        .await?
        .error_for_status()?
        .text()
        .await?;
    parse_openlibrary_response(&body, page.max(1), limit)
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
        let res = parse_openlibrary_response(mock, 1, 20).unwrap();
        assert!(res.has_next);
        assert_eq!(res.results.len(), 1);
        assert_eq!(res.results[0].title, "Frankenstein");
        assert_eq!(res.results[0].language.as_deref(), Some("en"));
        assert_eq!(res.results[0].publish_year, Some(1818));
        assert_eq!(res.results[0].subjects.len(), 2);
        assert!(res.results[0].description.is_some());
    }
}
