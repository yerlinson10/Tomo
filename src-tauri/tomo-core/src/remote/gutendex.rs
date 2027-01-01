use crate::error::AppResult;
use crate::models::{BookFormat, GutendexSearchResult, RemoteBook};
use crate::remote::shared_http_client;
use serde::Deserialize;
use std::collections::HashMap;

#[derive(Deserialize)]
struct GutendexPage {
    next: Option<String>,
    results: Vec<GutendexItem>,
}

#[derive(Deserialize)]
struct GutendexItem {
    id: u64,
    title: String,
    authors: Vec<GutendexAuthor>,
    languages: Vec<String>,
    #[serde(default)]
    subjects: Vec<String>,
    #[serde(default)]
    summaries: Vec<String>,
    #[serde(default)]
    download_count: Option<u64>,
    formats: HashMap<String, String>,
}

#[derive(Deserialize)]
struct GutendexAuthor {
    name: String,
}

fn pick_download_format(formats: &HashMap<String, String>) -> Option<(BookFormat, String)> {
    for key in [
        "application/epub+zip",
        "text/plain; charset=utf-8",
        "text/plain; charset=us-ascii",
        "text/plain",
    ] {
        if let Some(url) = formats.get(key) {
            if url.starts_with("http://") || url.starts_with("https://") {
                let fmt = if key.contains("epub") {
                    BookFormat::Epub
                } else {
                    BookFormat::Txt
                };
                return Some((fmt, url.clone()));
            }
        }
    }
    None
}

pub fn parse_gutendex_response(
    json_str: &str,
    requested_language: Option<&str>,
) -> AppResult<GutendexSearchResult> {
    let req_lang = requested_language
        .map(str::trim)
        .filter(|l| !l.is_empty() && *l != "all")
        .map(str::to_ascii_lowercase);
    let page: GutendexPage = serde_json::from_str(json_str)?;
    let mut results = Vec::new();
    for item in page.results {
        let Some((format, download_url)) = pick_download_format(&item.formats) else {
            continue;
        };
        if let Some(ref want) = req_lang {
            if !item
                .languages
                .iter()
                .any(|l| l.eq_ignore_ascii_case(want))
            {
                continue;
            }
        }
        let author = item
            .authors
            .into_iter()
            .map(|a| a.name)
            .collect::<Vec<_>>()
            .join(", ");
        let cover_url = item.formats.get("image/jpeg").cloned();
        let language = if let Some(ref want) = req_lang {
            Some(want.clone())
        } else {
            item.languages.into_iter().next()
        };
        let description = item
            .summaries
            .into_iter()
            .find(|s| !s.trim().is_empty());
        let subjects = item
            .subjects
            .into_iter()
            .take(5)
            .collect();
        results.push(RemoteBook {
            source_id: format!("gutendex:{}", item.id),
            title: item.title,
            author,
            cover_url,
            download_url,
            format,
            language,
            description,
            subjects,
            download_count: item.download_count,
            publish_year: None,
        });
    }
    Ok(GutendexSearchResult {
        results,
        has_next: page.next.is_some(),
    })
}

pub async fn search_gutendex(
    query: &str,
    page: u32,
    language: Option<&str>,
) -> AppResult<GutendexSearchResult> {
    let mut url = url::Url::parse("https://gutendex.com/books/")?;
    {
        let mut pairs = url.query_pairs_mut();
        if !query.trim().is_empty() {
            pairs.append_pair("search", query.trim());
        }
        if let Some(lang) = language.map(str::trim).filter(|l| !l.is_empty() && *l != "all") {
            pairs.append_pair("languages", lang);
        }
        if page > 1 {
            pairs.append_pair("page", &page.to_string());
        }
    }
    let body = shared_http_client()
        .get(url)
        .send()
        .await?
        .error_for_status()?
        .text()
        .await?;
    parse_gutendex_response(&body, language)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_gutendex_json_and_prefers_epub() {
        let mock = r#"{
          "next": "https://gutendex.com/books/?page=2",
          "results": [
            {
              "id": 2000,
              "title": "Don Quijote",
              "authors": [{ "name": "Miguel de Cervantes" }],
              "languages": ["es"],
              "subjects": ["Novela de caballerías", "España"],
              "summaries": ["Clásico de la literatura universal."],
              "download_count": 42000,
              "formats": {
                "application/epub+zip": "https://www.gutenberg.org/ebooks/2000.epub.images",
                "text/plain; charset=utf-8": "https://www.gutenberg.org/ebooks/2000.txt.utf-8",
                "image/jpeg": "https://www.gutenberg.org/cache/epub/2000/pg2000.cover.medium.jpg"
              }
            }
          ]
        }"#;
        let res = parse_gutendex_response(mock, Some("es")).unwrap();
        assert!(res.has_next);
        assert_eq!(res.results.len(), 1);
        assert_eq!(res.results[0].title, "Don Quijote");
        assert_eq!(res.results[0].format, BookFormat::Epub);
        assert_eq!(res.results[0].language.as_deref(), Some("es"));
        assert_eq!(
            res.results[0].description.as_deref(),
            Some("Clásico de la literatura universal.")
        );
        assert_eq!(res.results[0].download_count, Some(42000));
        assert!(res.results[0].cover_url.is_some());
    }
}
