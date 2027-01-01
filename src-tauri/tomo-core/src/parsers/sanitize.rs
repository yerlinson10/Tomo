use ammonia::Builder;
use std::collections::{HashMap, HashSet};

/// Sanitizes reading HTML to a strict whitelist while preserving safe layout
/// tags, images (local/asset URLs), and `data-pdf-page` attributes for PDF reflow.
pub fn sanitize_html(raw: &str) -> String {
    let tags: HashSet<&'static str> = [
        "p", "h1", "h2", "h3", "h4", "h5", "h6", "em", "i", "strong", "b", "u", "s", "blockquote",
        "ul", "ol", "li", "img", "br", "hr", "pre", "code", "sup", "sub", "span", "div", "figure",
        "figcaption", "table", "thead", "tbody", "tr", "th", "td",
    ]
    .into_iter()
    .collect();

    let mut tag_attributes: HashMap<&'static str, HashSet<&'static str>> = HashMap::new();
    tag_attributes.insert("img", ["src", "alt", "title"].into_iter().collect());
    for tag in ["p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "div", "figure", "img"] {
        tag_attributes
            .entry(tag)
            .or_default()
            .insert("data-pdf-page");
    }

    let url_schemes: HashSet<&'static str> = ["http", "https", "data", "asset", "file"]
        .into_iter()
        .collect();

    Builder::new()
        .tags(tags)
        .tag_attributes(tag_attributes)
        .url_schemes(url_schemes)
        .url_relative(ammonia::UrlRelative::PassThrough)
        .strip_comments(true)
        .clean(raw)
        .to_string()
}

/// Decodes the basic HTML entities emitted by ammonia/HTML parsers.
fn decode_html_entities(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();
    while let Some(c) = chars.next() {
        if c != '&' {
            out.push(c);
            continue;
        }
        let mut entity = String::new();
        let mut closed = false;
        while let Some(&nc) = chars.peek() {
            if nc == ';' {
                chars.next();
                closed = true;
                break;
            }
            if nc.is_whitespace() || entity.len() > 12 {
                break;
            }
            entity.push(nc);
            chars.next();
        }
        if !closed {
            out.push('&');
            out.push_str(&entity);
            continue;
        }
        match entity.as_str() {
            "amp" => out.push('&'),
            "lt" => out.push('<'),
            "gt" => out.push('>'),
            "quot" => out.push('"'),
            "apos" | "#39" => out.push('\''),
            "nbsp" => out.push('\u{00A0}'),
            s if s.starts_with("#x") || s.starts_with("#X") => {
                if let Ok(code) = u32::from_str_radix(&s[2..], 16) {
                    if let Some(ch) = char::from_u32(code) {
                        out.push(ch);
                        continue;
                    }
                }
                out.push('&');
                out.push_str(s);
                out.push(';');
            }
            s if s.starts_with('#') => {
                if let Ok(code) = s[1..].parse::<u32>() {
                    if let Some(ch) = char::from_u32(code) {
                        out.push(ch);
                        continue;
                    }
                }
                out.push('&');
                out.push_str(s);
                out.push(';');
            }
            other => {
                out.push('&');
                out.push_str(other);
                out.push(';');
            }
        }
    }
    out
}

/// Extracts plain text matching the exact concatenation of DOM Text nodes inside
/// sanitized `content_html`. Keeping this 1:1 with the DOM TreeWalker ensures
/// UTF-16 highlight and bookmark offsets never drift across font changes.
pub fn html_to_plain_text(sanitized_html: &str) -> String {
    let mut out = String::with_capacity(sanitized_html.len());
    let mut in_tag = false;
    let mut text_buf = String::new();

    for ch in sanitized_html.chars() {
        match ch {
            '<' => {
                if !text_buf.is_empty() {
                    out.push_str(&decode_html_entities(&text_buf));
                    text_buf.clear();
                }
                in_tag = true;
            }
            '>' if in_tag => {
                in_tag = false;
            }
            _ if in_tag => {}
            _ => text_buf.push(ch),
        }
    }
    if !text_buf.is_empty() {
        out.push_str(&decode_html_entities(&text_buf));
    }
    out
}

pub fn escape_html(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(c),
        }
    }
    out
}

pub fn build_chapter_html_and_text(raw_html: &str) -> (String, String) {
    let clean = sanitize_html(raw_html);
    let plain = html_to_plain_text(&clean);
    (clean, plain)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_strips_scripts_and_keeps_data_pdf_page() {
        let dirty = r#"<p data-pdf-page="3" onclick="alert(1)">Hola <em>mundo</em></p><script>evil()</script><img src="a.png" onerror="x()" alt="fig">"#;
        let (clean, plain) = build_chapter_html_and_text(dirty);
        assert!(!clean.contains("script"));
        assert!(!clean.contains("onclick"));
        assert!(!clean.contains("onerror"));
        assert!(clean.contains(r#"data-pdf-page="3""#));
        assert!(clean.contains(r#"src="a.png""#));
        assert_eq!(plain, "Hola mundo");
    }

    #[test]
    fn entities_decoded_for_plain_text() {
        let (clean, plain) = build_chapter_html_and_text("<p>Tom &amp; Jerry &mdash; 1 &lt; 2</p>");
        assert!(clean.contains("Tom &amp; Jerry"));
        assert!(plain.contains("Tom & Jerry"));
        assert!(plain.contains("1 < 2"));
    }

    #[test]
    fn preserves_file_url_for_windows_paths() {
        let html = r#"<img src="file:///C:/Users/demo/assets/img_0.png" alt="ok">"#;
        let (clean, _) = build_chapter_html_and_text(html);
        assert!(clean.contains("img_0.png"));
        assert!(clean.contains("file:///C:/Users/demo/assets/img_0.png"));
    }
}
