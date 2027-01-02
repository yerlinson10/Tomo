use crate::error::{AppError, AppResult};
use crate::models::{BookFormat, OpdsFeedResult, OpdsNavLink, RemoteBook};
use crate::remote::shared_http_client;
use quick_xml::events::Event;
use quick_xml::Reader;
use serde_json::Value;
use url::Url;

fn resolve_url(base_url: &str, href: &str) -> String {
    if let Ok(base) = Url::parse(base_url) {
        if let Ok(joined) = base.join(href) {
            return joined.into();
        }
    }
    href.to_string()
}

fn format_from_mime(mime: &str, href: &str) -> Option<BookFormat> {
    let m = mime.to_ascii_lowercase();
    if m.contains("application/epub+zip") {
        Some(BookFormat::Epub)
    } else if m.contains("application/pdf") {
        Some(BookFormat::Pdf)
    } else if m.contains("wordprocessingml.document") {
        Some(BookFormat::Docx)
    } else if m.contains("text/plain") {
        Some(BookFormat::Txt)
    } else if m.contains("text/markdown") {
        Some(BookFormat::Md)
    } else {
        let lower = href.to_ascii_lowercase();
        if lower.ends_with(".epub") {
            Some(BookFormat::Epub)
        } else if lower.ends_with(".pdf") {
            Some(BookFormat::Pdf)
        } else if lower.ends_with(".docx") {
            Some(BookFormat::Docx)
        } else {
            None
        }
    }
}

fn local_name<'a>(name: &'a [u8]) -> &'a [u8] {
    match name.iter().rposition(|&b| b == b':') {
        Some(pos) => &name[pos + 1..],
        None => name,
    }
}

/// Parses an OPDS 1.2 Atom XML feed with relative URL resolution.
pub fn parse_opds_1_atom(xml: &str, base_url: &str) -> AppResult<OpdsFeedResult> {
    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(true);
    let mut buf = Vec::new();

    let mut feed_title = String::new();
    let mut books = Vec::new();
    let mut nav_links = Vec::new();
    let mut search_url: Option<String> = None;

    let mut in_entry = false;
    let mut in_author = false;
    let mut text_target: Option<&'static str> = None;

    let mut e_id = String::new();
    let mut e_title = String::new();
    let mut e_author = String::new();
    let mut e_summary = String::new();
    let mut e_cover: Option<String> = None;
    let mut e_acq: Option<(BookFormat, String)> = None;
    let mut e_nav: Option<String> = None;

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(ref e)) => {
                let q = e.name();
                match local_name(q.as_ref()) {
                    b"entry" => {
                        in_entry = true;
                        e_id.clear();
                        e_title.clear();
                        e_author.clear();
                        e_summary.clear();
                        e_cover = None;
                        e_acq = None;
                        e_nav = None;
                    }
                    b"author" if in_entry => in_author = true,
                    b"title" => text_target = Some(if in_entry { "e_title" } else { "f_title" }),
                    b"id" if in_entry => text_target = Some("e_id"),
                    b"summary" | b"content" if in_entry && e_summary.is_empty() => {
                        text_target = Some("e_summary")
                    }
                    b"name" if in_author => text_target = Some("e_author"),
                    b"link" => {
                        let mut rel = String::new();
                        let mut href = String::new();
                        let mut mime = String::new();
                        let mut l_title = String::new();
                        for attr in e.attributes().flatten() {
                            let val = attr.unescape_value().unwrap_or_default().into_owned();
                            match attr.key.as_ref() {
                                b"rel" => rel = val,
                                b"href" => href = val,
                                b"type" => mime = val,
                                b"title" => l_title = val,
                                _ => {}
                            }
                        }
                        if !href.is_empty() {
                            let abs = resolve_url(base_url, &href);
                            if in_entry {
                                if rel.contains("opds-spec.org/acquisition") {
                                    if let Some(fmt) = format_from_mime(&mime, &abs) {
                                        if e_acq.is_none() || fmt == BookFormat::Epub {
                                            e_acq = Some((fmt, abs));
                                        }
                                    }
                                } else if rel.contains("opds-spec.org/image")
                                    || mime.starts_with("image/")
                                {
                                    if e_cover.is_none() {
                                        e_cover = Some(abs);
                                    }
                                } else if mime.contains("application/atom+xml")
                                    || rel.contains("subsection")
                                {
                                    e_nav = Some(abs);
                                }
                            } else if rel == "search" {
                                if href.contains("{searchTerms}")
                                    || (search_url.is_none()
                                        && (mime.contains("atom+xml") || mime.is_empty()))
                                {
                                    search_url = Some(abs);
                                }
                            } else if rel == "next" || rel == "subsection" {
                                nav_links.push(OpdsNavLink {
                                    title: if l_title.is_empty() {
                                        if rel == "next" {
                                            "Siguiente página".to_string()
                                        } else {
                                            "Sección".to_string()
                                        }
                                    } else {
                                        l_title
                                    },
                                    url: abs,
                                });
                            }
                        }
                    }
                    _ => {}
                }
            }
            Ok(Event::Empty(ref e)) => {
                let q = e.name();
                if local_name(q.as_ref()) == b"link" {
                    let mut rel = String::new();
                    let mut href = String::new();
                    let mut mime = String::new();
                    let mut l_title = String::new();
                    for attr in e.attributes().flatten() {
                        let val = attr.unescape_value().unwrap_or_default().into_owned();
                        match attr.key.as_ref() {
                            b"rel" => rel = val,
                            b"href" => href = val,
                            b"type" => mime = val,
                            b"title" => l_title = val,
                            _ => {}
                        }
                    }
                    if !href.is_empty() {
                        let abs = resolve_url(base_url, &href);
                        if in_entry {
                            if rel.contains("opds-spec.org/acquisition") {
                                if let Some(fmt) = format_from_mime(&mime, &abs) {
                                    if e_acq.is_none() || fmt == BookFormat::Epub {
                                        e_acq = Some((fmt, abs));
                                    }
                                }
                            } else if rel.contains("opds-spec.org/image")
                                || mime.starts_with("image/")
                            {
                                if e_cover.is_none() {
                                    e_cover = Some(abs);
                                }
                            } else if mime.contains("application/atom+xml")
                                || rel.contains("subsection")
                            {
                                e_nav = Some(abs);
                            }
                        } else if rel == "search" {
                            if href.contains("{searchTerms}")
                                || (search_url.is_none()
                                    && (mime.contains("atom+xml") || mime.is_empty()))
                            {
                                search_url = Some(abs);
                            }
                        } else if rel == "next" || rel == "subsection" {
                            nav_links.push(OpdsNavLink {
                                title: if l_title.is_empty() {
                                    if rel == "next" {
                                        "Siguiente página".to_string()
                                    } else {
                                        "Sección".to_string()
                                    }
                                } else {
                                    l_title
                                },
                                url: abs,
                            });
                        }
                    }
                }
            }
            Ok(Event::Text(ref t)) => {
                if let Some(target) = text_target {
                    let txt = t.unescape().unwrap_or_default();
                    match target {
                        "f_title" => feed_title.push_str(&txt),
                        "e_title" => e_title.push_str(&txt),
                        "e_id" => e_id.push_str(&txt),
                        "e_summary" => e_summary.push_str(&txt),
                        "e_author" => {
                            if !e_author.is_empty() {
                                e_author.push_str(", ");
                            }
                            e_author.push_str(txt.trim());
                        }
                        _ => {}
                    }
                }
            }
            Ok(Event::End(ref e)) => {
                let q = e.name();
                match local_name(q.as_ref()) {
                    b"title" | b"id" | b"name" | b"summary" | b"content" => text_target = None,
                    b"author" => in_author = false,
                    b"entry" => {
                        in_entry = false;
                        if let Some((fmt, dl)) = e_acq.take() {
                            let desc = e_summary.trim();
                            books.push(RemoteBook {
                                source_id: if e_id.is_empty() { dl.clone() } else { e_id.clone() },
                                title: e_title.trim().to_string(),
                                author: e_author.trim().to_string(),
                                cover_url: e_cover.take(),
                                download_url: dl,
                                format: fmt,
                                language: None,
                                description: if desc.is_empty() { None } else { Some(desc.to_string()) },
                                subjects: Vec::new(),
                                download_count: None,
                                publish_year: None,
                            });
                        } else if let Some(nav_url) = e_nav.take() {
                            nav_links.push(OpdsNavLink {
                                title: e_title.trim().to_string(),
                                url: nav_url,
                            });
                        }
                    }
                    _ => {}
                }
            }
            Ok(Event::Eof) => break,
            Err(e) => return Err(AppError::Xml(e.to_string())),
            _ => {}
        }
        buf.clear();
    }

    Ok(OpdsFeedResult {
        title: feed_title.trim().to_string(),
        books,
        nav_links,
        search_url,
    })
}

/// Parses an OPDS 2.0 JSON feed with relative URL resolution.
pub fn parse_opds_2_json(json_str: &str, base_url: &str) -> AppResult<OpdsFeedResult> {
    let val: Value = serde_json::from_str(json_str)?;
    let title = val
        .get("metadata")
        .and_then(|m| m.get("title"))
        .and_then(|t| t.as_str())
        .unwrap_or("Catálogo OPDS")
        .to_string();

    let mut nav_links = Vec::new();
    if let Some(navs) = val.get("navigation").and_then(|n| n.as_array()) {
        for item in navs {
            if let Some(href) = item.get("href").and_then(|h| h.as_str()) {
                let l_title = item
                    .get("title")
                    .and_then(|t| t.as_str())
                    .unwrap_or("Sección")
                    .to_string();
                nav_links.push(OpdsNavLink {
                    title: l_title,
                    url: resolve_url(base_url, href),
                });
            }
        }
    }

    let mut books = Vec::new();
    if let Some(pubs) = val.get("publications").and_then(|p| p.as_array()) {
        for p in pubs {
            let meta = p.get("metadata");
            let p_title = meta
                .and_then(|m| m.get("title"))
                .and_then(|t| t.as_str())
                .unwrap_or("Sin título")
                .to_string();
            let p_id = meta
                .and_then(|m| m.get("identifier"))
                .and_then(|i| i.as_str())
                .unwrap_or(&p_title)
                .to_string();
            let author = meta
                .and_then(|m| m.get("author"))
                .and_then(|a| {
                    if let Some(arr) = a.as_array() {
                        Some(
                            arr.iter()
                                .filter_map(|x| x.get("name").and_then(|n| n.as_str()).or_else(|| x.as_str()))
                                .collect::<Vec<_>>()
                                .join(", "),
                        )
                    } else {
                        a.get("name").and_then(|n| n.as_str()).map(str::to_string)
                    }
                })
                .unwrap_or_default();
            let cover_url = p
                .get("images")
                .and_then(|imgs| imgs.as_array())
                .and_then(|arr| arr.first())
                .and_then(|i| i.get("href").and_then(|h| h.as_str()))
                .map(|h| resolve_url(base_url, h));

            let acq = p
                .get("links")
                .and_then(|l| l.as_array())
                .and_then(|arr| {
                    arr.iter().find_map(|link| {
                        let href = link.get("href").and_then(|h| h.as_str())?;
                        let mime = link.get("type").and_then(|t| t.as_str()).unwrap_or("");
                        let fmt = format_from_mime(mime, href)?;
                        Some((fmt, resolve_url(base_url, href)))
                    })
                });
            let description = meta
                .and_then(|m| m.get("description"))
                .and_then(|d| d.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            if let Some((format, download_url)) = acq {
                books.push(RemoteBook {
                    source_id: p_id,
                    title: p_title,
                    author,
                    cover_url,
                    download_url,
                    format,
                    language: None,
                    description,
                    subjects: Vec::new(),
                    download_count: None,
                    publish_year: None,
                });
            }
        }
    }

    let mut search_url: Option<String> = None;
    if let Some(links) = val.get("links").and_then(|l| l.as_array()) {
        for link in links {
            let rel_is_search = link
                .get("rel")
                .map(|r| {
                    r.as_str() == Some("search")
                        || r.as_array()
                            .map(|a| a.iter().any(|x| x.as_str() == Some("search")))
                            .unwrap_or(false)
                })
                .unwrap_or(false);
            if rel_is_search {
                if let Some(href) = link.get("href").and_then(|h| h.as_str()) {
                    search_url = Some(resolve_url(base_url, href));
                    break;
                }
            }
        }
    }

    Ok(OpdsFeedResult {
        title,
        books,
        nav_links,
        search_url,
    })
}

pub fn parse_opds_auto(body: &str, content_type: &str, base_url: &str) -> AppResult<OpdsFeedResult> {
    let trimmed = body.trim_start();
    if content_type.contains("json") || trimmed.starts_with('{') {
        parse_opds_2_json(body, base_url)
    } else {
        parse_opds_1_atom(body, base_url)
    }
}

pub async fn fetch_opds_feed(feed_url: &str) -> AppResult<OpdsFeedResult> {
    let resp = shared_http_client()
        .get(feed_url)
        .send()
        .await?
        .error_for_status()?;
    let final_url = resp.url().to_string();
    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    let body = resp.text().await?;
    parse_opds_auto(&body, &content_type, &final_url)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_opds_1_2_atom_with_relative_urls() {
        let xml = r#"<?xml version="1.0" encoding="utf-8"?>
        <feed xmlns="http://www.w3.org/2005/Atom">
          <title>Catálogo Demo</title>
          <entry>
            <id>urn:book:1</id>
            <title>Novela Corta</title>
            <author><name>Luis Vega</name></author>
            <link rel="http://opds-spec.org/acquisition" type="application/epub+zip" href="/books/1.epub"/>
            <link rel="http://opds-spec.org/image" type="image/jpeg" href="/covers/1.jpg"/>
          </entry>
          <entry>
            <id>urn:nav:sci</id>
            <title>Ciencia Ficción</title>
            <link rel="subsection" type="application/atom+xml" href="feeds/scifi.xml"/>
          </entry>
        </feed>"#;
        let feed = parse_opds_1_atom(xml, "https://example.org/opds/root.xml").unwrap();
        assert_eq!(feed.title, "Catálogo Demo");
        assert_eq!(feed.books.len(), 1);
        assert_eq!(feed.books[0].download_url, "https://example.org/books/1.epub");
        assert_eq!(feed.books[0].cover_url.as_deref(), Some("https://example.org/covers/1.jpg"));
        assert_eq!(feed.nav_links.len(), 1);
        assert_eq!(feed.nav_links[0].url, "https://example.org/opds/feeds/scifi.xml");
    }

    #[test]
    fn parses_opds_2_json() {
        let json = r#"{
          "metadata": { "title": "OPDS 2 Demo" },
          "navigation": [{ "title": "Recientes", "href": "/new.json" }],
          "publications": [
            {
              "metadata": { "identifier": "id-1", "title": "Libro Dos", "author": [{ "name": "Eva" }] },
              "images": [{ "href": "/img/2.jpg" }],
              "links": [{ "href": "/dl/2.epub", "type": "application/epub+zip" }]
            }
          ]
        }"#;
        let feed = parse_opds_2_json(json, "https://demo.org/catalog.json").unwrap();
        assert_eq!(feed.title, "OPDS 2 Demo");
        assert_eq!(feed.nav_links[0].url, "https://demo.org/new.json");
        assert_eq!(feed.books[0].download_url, "https://demo.org/dl/2.epub");
        assert_eq!(feed.books[0].author, "Eva");
    }
}
