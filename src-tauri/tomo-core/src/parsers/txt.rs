use crate::error::AppResult;
use crate::parsers::sanitize::{build_chapter_html_and_text, escape_html};
use crate::parsers::{ParsedBook, ParsedChapter};
use std::path::Path;

const MAX_MONOLITHIC_CHARS: usize = 25_000;

fn is_chapter_heading(line: &str) -> bool {
    let t = line.trim();
    if t.is_empty() || t.len() > 80 {
        return false;
    }
    let lower = t.to_lowercase();
    if lower.starts_with("capítulo ")
        || lower.starts_with("capitulo ")
        || lower.starts_with("chapter ")
        || lower.starts_with("parte ")
        || lower.starts_with("part ")
        || lower.starts_with("prólogo")
        || lower.starts_with("prologo")
        || lower.starts_with("epílogo")
        || lower.starts_with("epilogo")
    {
        return true;
    }
    // Standalone Roman numerals (I, II, III, IV, ... )
    if t.len() <= 8
        && t.chars()
            .all(|c| matches!(c, 'I' | 'V' | 'X' | 'L' | 'C' | 'D' | 'M' | '.'))
        && t.chars().any(|c| matches!(c, 'I' | 'V' | 'X' | 'L' | 'C' | 'D' | 'M'))
    {
        return true;
    }
    false
}

fn paragraphs_to_html(title: &str, paragraphs: &[String]) -> String {
    let mut html = String::new();
    if !title.is_empty() {
        html.push_str("<h2>");
        html.push_str(&escape_html(title));
        html.push_str("</h2>");
    }
    for p in paragraphs {
        let trimmed = p.trim();
        if trimmed.is_empty() {
            continue;
        }
        html.push_str("<p>");
        html.push_str(&escape_html(trimmed));
        html.push_str("</p>");
    }
    html
}

pub fn parse_txt_str(content: &str, fallback_title: &str) -> ParsedBook {
    let normalized = content.replace("\r\n", "\n").replace('\r', "\n");
    let mut sections: Vec<(String, Vec<String>)> = Vec::new();
    let mut current_title = String::new();
    let mut current_paras: Vec<String> = Vec::new();
    let mut para_buf: Vec<&str> = Vec::new();

    let flush_para = |buf: &mut Vec<&str>, paras: &mut Vec<String>| {
        if !buf.is_empty() {
            paras.push(buf.join(" "));
            buf.clear();
        }
    };

    for raw_line in normalized.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            flush_para(&mut para_buf, &mut current_paras);
            continue;
        }
        if is_chapter_heading(line) && (!current_paras.is_empty() || !para_buf.is_empty()) {
            flush_para(&mut para_buf, &mut current_paras);
            let title = if current_title.is_empty() {
                "Inicio".to_string()
            } else {
                current_title.clone()
            };
            sections.push((title, std::mem::take(&mut current_paras)));
            current_title = line.to_string();
            continue;
        }
        if is_chapter_heading(line) && current_title.is_empty() && current_paras.is_empty() {
            current_title = line.to_string();
            continue;
        }
        para_buf.push(line);
    }
    flush_para(&mut para_buf, &mut current_paras);
    if !current_paras.is_empty() || !current_title.is_empty() {
        let title = if current_title.is_empty() {
            fallback_title.to_string()
        } else {
            current_title
        };
        sections.push((title, current_paras));
    }

    // If single huge section, split cleanly into chunks by paragraph boundary
    let mut final_sections: Vec<(String, Vec<String>)> = Vec::new();
    for (title, paras) in sections {
        let total_len: usize = paras.iter().map(|p| p.len()).sum();
        if total_len <= MAX_MONOLITHIC_CHARS {
            final_sections.push((title, paras));
        } else {
            let mut chunk: Vec<String> = Vec::new();
            let mut chunk_len = 0usize;
            let mut part = 1usize;
            for p in paras {
                if !chunk.is_empty() && chunk_len + p.len() > MAX_MONOLITHIC_CHARS {
                    final_sections.push((format!("{title} ({part})"), std::mem::take(&mut chunk)));
                    chunk_len = 0;
                    part += 1;
                }
                chunk_len += p.len();
                chunk.push(p);
            }
            if !chunk.is_empty() {
                final_sections.push((format!("{title} ({part})"), chunk));
            }
        }
    }

    let mut chapters: Vec<ParsedChapter> = final_sections
        .into_iter()
        .map(|(title, paras)| {
            let raw_html = paragraphs_to_html(&title, &paras);
            let (content_html, plain_text) = build_chapter_html_and_text(&raw_html);
            ParsedChapter {
                title,
                content_html,
                plain_text,
            }
        })
        .collect();

    if chapters.is_empty() {
        let (content_html, plain_text) = build_chapter_html_and_text("<p></p>");
        chapters.push(ParsedChapter {
            title: fallback_title.to_string(),
            content_html,
            plain_text,
        });
    }

    ParsedBook {
        title: fallback_title.to_string(),
        author: String::new(),
        cover_path: None,
        chapters,
    }
}

pub fn parse_txt_file(file_path: &Path, fallback_title: &str) -> AppResult<ParsedBook> {
    let bytes = std::fs::read(file_path)?;
    let text = String::from_utf8_lossy(&bytes);
    Ok(parse_txt_str(&text, fallback_title))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_txt_by_chapter_headings() {
        let sample = "Capítulo 1\nPrimera línea del relato.\n\nSegunda línea.\n\nCapítulo 2\nOtro capítulo aquí.";
        let book = parse_txt_str(sample, "Mi Texto");
        assert_eq!(book.chapters.len(), 2);
        assert_eq!(book.chapters[0].title, "Capítulo 1");
        assert!(book.chapters[0].plain_text.contains("Primera línea del relato."));
        assert_eq!(book.chapters[1].title, "Capítulo 2");
        assert!(book.chapters[1].plain_text.contains("Otro capítulo aquí."));
    }

    #[test]
    fn chunks_monolithic_txt() {
        let para = "a".repeat(6000);
        let sample = (0..6).map(|_| para.as_str()).collect::<Vec<_>>().join("\n\n");
        let book = parse_txt_str(&sample, "Largo");
        assert!(book.chapters.len() >= 2);
    }
}
