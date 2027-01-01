use crate::error::AppResult;
use crate::parsers::sanitize::build_chapter_html_and_text;
use crate::parsers::{ParsedBook, ParsedChapter};
use pulldown_cmark::{html, Event, HeadingLevel, Options, Parser, Tag, TagEnd};
use std::path::Path;

pub fn parse_markdown_str(content: &str, fallback_title: &str) -> ParsedBook {
    let mut opts = Options::empty();
    opts.insert(Options::ENABLE_TABLES);
    opts.insert(Options::ENABLE_STRIKETHROUGH);

    let events: Vec<Event<'_>> = Parser::new_ext(content, opts).collect();
    let mut sections: Vec<(String, Vec<Event<'_>>)> = Vec::new();
    let mut current_title = String::new();
    let mut current_events: Vec<Event<'_>> = Vec::new();
    let mut in_heading = false;
    let mut heading_text = String::new();

    for ev in events {
        match &ev {
            Event::Start(Tag::Heading { level, .. })
                if matches!(level, HeadingLevel::H1 | HeadingLevel::H2) =>
            {
                if !current_events.is_empty() {
                    let title = if current_title.is_empty() {
                        fallback_title.to_string()
                    } else {
                        current_title.clone()
                    };
                    sections.push((title, std::mem::take(&mut current_events)));
                }
                in_heading = true;
                heading_text.clear();
            }
            Event::End(TagEnd::Heading(level))
                if matches!(level, HeadingLevel::H1 | HeadingLevel::H2) && in_heading =>
            {
                in_heading = false;
                current_title = heading_text.trim().to_string();
            }
            Event::Text(t) | Event::Code(t) if in_heading => {
                heading_text.push_str(t);
            }
            _ => {}
        }
        current_events.push(ev);
    }

    if !current_events.is_empty() {
        let title = if current_title.is_empty() {
            fallback_title.to_string()
        } else {
            current_title
        };
        sections.push((title, current_events));
    }

    let mut book_title = fallback_title.to_string();
    let mut chapters = Vec::new();
    for (idx, (title, evs)) in sections.into_iter().enumerate() {
        if idx == 0 && !title.is_empty() {
            book_title = title.clone();
        }
        let mut raw_html = String::new();
        html::push_html(&mut raw_html, evs.into_iter());
        let (content_html, plain_text) = build_chapter_html_and_text(&raw_html);
        if !plain_text.trim().is_empty() || chapters.is_empty() {
            chapters.push(ParsedChapter {
                title: if title.is_empty() {
                    format!("Sección {}", idx + 1)
                } else {
                    title
                },
                content_html,
                plain_text,
            });
        }
    }

    if chapters.is_empty() {
        let (content_html, plain_text) = build_chapter_html_and_text("<p></p>");
        chapters.push(ParsedChapter {
            title: book_title.clone(),
            content_html,
            plain_text,
        });
    }

    ParsedBook {
        title: book_title,
        author: String::new(),
        cover_path: None,
        chapters,
    }
}

pub fn parse_markdown_file(file_path: &Path, fallback_title: &str) -> AppResult<ParsedBook> {
    let bytes = std::fs::read(file_path)?;
    let text = String::from_utf8_lossy(&bytes);
    Ok(parse_markdown_str(&text, fallback_title))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_markdown_by_h1_and_h2() {
        let md = "# Título del Libro\n\nIntroducción breve.\n\n## Capítulo Uno\n\nTexto con **negrita** y *cursiva*.\n\n## Capítulo Dos\n\nFinal.";
        let book = parse_markdown_str(md, "Fallback");
        assert_eq!(book.title, "Título del Libro");
        assert_eq!(book.chapters.len(), 3);
        assert_eq!(book.chapters[1].title, "Capítulo Uno");
        assert!(book.chapters[1].content_html.contains("<strong>negrita</strong>"));
        assert!(book.chapters[1].plain_text.contains("Texto con negrita y cursiva."));
    }
}
