use crate::error::AppResult;
use crate::models::{BookFormat, GutendexSearchResult, RemoteBook};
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
}

/// Parses Open Library `/search.json` response, keeping only public-domain /
/// openly downloadable Internet Archive editions (`ebook_access == "public"`).
pub fn parse_openlibrary_response(json_str: &str, page: u32, limit: u32) -> AppResult<GutendexSearchResult> {
    let resp: OpenLibraryResponse = serde_json::from_str(json_str)?;
    let mut results = Vec::new();

    for doc in resp.docs {
        let is_public = doc.ebook_access.as_deref() == Some("public")
            || doc.public_scan_b.unwrap_or(false);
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
        let language = doc.language.and_then(|mut langs| langs.drain(..).next());
        let download_url = format!("https://archive.org/download/{ia_id}/{ia_id}.epub");

        results.push(RemoteBook {
            source_id: format!("openlibrary:{}", doc.key),
            title: doc.title,
            author,
            cover_url,
            download_url,
            format: BookFormat::Epub,
            language,
        });
    }

    let total = resp.num_found.unwrap_or(0);
    let has_next = (page as u64 * limit as u64) < total && !results.is_empty();

    Ok(GutendexSearchResult { results, has_next })
}

pub async fn search_openlibrary(query: &str, page: u32) -> AppResult<GutendexSearchResult> {
    let limit = 20u32;
    let mut url = url::Url::parse("https://openlibrary.org/search.json")?;
    {
        let mut pairs = url.query_pairs_mut();
        let q = if query.trim().is_empty() {
            "subject:classics"
        } else {
            query.trim()
        };
        pairs.append_pair("q", q);
        pairs.append_pair("has_fulltext", "true");
        pairs.append_pair("ebook_access", "public");
        pairs.append_pair("page", &page.max(1).to_string());
        pairs.append_pair("limit", &limit.to_string());
        pairs.append_pair(
            "fields",
            "key,title,author_name,cover_i,language,ia,ebook_access,public_scan_b",
        );
    }

    let client = reqwest::Client::builder()
        .user_agent("TomoReader/0.1 (https://openlibrary.org)")
        .redirect(reqwest::redirect::Policy::limited(5))
        .build()?;
    let body = client.get(url).send().await?.error_for_status()?.text().await?;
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
              "public_scan_b": true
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
        assert_eq!(res.results[0].source_id, "openlibrary:/works/OL1W");
        assert_eq!(
            res.results[0].download_url,
            "https://archive.org/download/frankenstein00shel/frankenstein00shel.epub"
        );
        assert_eq!(
            res.results[0].cover_url.as_deref(),
            Some("https://covers.openlibrary.org/b/id/12345-M.jpg")
        );
    }
}
