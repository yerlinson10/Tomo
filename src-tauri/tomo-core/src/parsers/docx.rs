use crate::error::{AppError, AppResult};
use crate::parsers::sanitize::{build_chapter_html_and_text, escape_html};
use crate::parsers::{local_path_to_file_url, ParsedBook, ParsedChapter};
use quick_xml::events::Event;
use quick_xml::Reader;
use std::collections::HashMap;
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use zip::ZipArchive;

fn local_name<'a>(name: &'a [u8]) -> &'a [u8] {
    match name.iter().rposition(|&b| b == b':') {
        Some(pos) => &name[pos + 1..],
        None => name,
    }
}

fn read_zip_string(archive: &mut ZipArchive<File>, entry_path: &str) -> AppResult<String> {
    let mut entry = archive
        .by_name(entry_path)
        .map_err(|_| AppError::NotFound(format!("DOCX entry {entry_path}")))?;
    let mut s = String::new();
    entry.read_to_string(&mut s)?;
    Ok(s)
}

fn parse_rels(xml: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let mut reader = Reader::from_str(xml);
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(ref e)) | Ok(Event::Empty(ref e)) => {
                let q = e.name();
                if local_name(q.as_ref()) == b"Relationship" {
                    let mut id = None;
                    let mut target = None;
                    for attr in e.attributes().flatten() {
                        match attr.key.as_ref() {
                            b"Id" => id = attr.unescape_value().ok().map(|v| v.into_owned()),
                            b"Target" => {
                                target = attr.unescape_value().ok().map(|v| v.into_owned())
                            }
                            _ => {}
                        }
                    }
                    if let (Some(id), Some(target)) = (id, target) {
                        map.insert(id, target);
                    }
                }
            }
            Ok(Event::Eof) => break,
            Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    map
}

fn heading_level_from_style(style_val: &str) -> Option<u8> {
    let lower = style_val.to_ascii_lowercase();
    if lower == "heading1" || lower == "title" || lower == "ttulo1" || lower == "titulo1" || lower == "encabezado1" {
        Some(1)
    } else if lower == "heading2" || lower == "subtitle" || lower == "titulo2" || lower == "encabezado2" {
        Some(2)
    } else if lower == "heading3" || lower == "titulo3" || lower == "encabezado3" {
        Some(3)
    } else {
        None
    }
}

pub fn parse_docx_file(
    file_path: &Path,
    assets_dir: &Path,
    fallback_title: &str,
) -> AppResult<ParsedBook> {
    let file = File::open(file_path)?;
    let mut archive = ZipArchive::new(file)?;

    // Map relationships to extracted media files under assets_dir
    let rels = read_zip_string(&mut archive, "word/_rels/document.xml.rels")
        .map(|xml| parse_rels(&xml))
        .unwrap_or_default();

    let mut media_paths: HashMap<String, PathBuf> = HashMap::new();
    let media_names: Vec<String> = (0..archive.len())
        .filter_map(|i| {
            let entry = archive.by_index(i).ok()?;
            let name = entry.name().to_string();
            if name.starts_with("word/media/") && !entry.is_dir() {
                Some(name)
            } else {
                None
            }
        })
        .collect();

    for (idx, entry_name) in media_names.into_iter().enumerate() {
        if let Ok(mut entry) = archive.by_name(&entry_name) {
            let mut bytes = Vec::new();
            if entry.read_to_end(&mut bytes).is_ok() {
                let ext = Path::new(&entry_name)
                    .extension()
                    .and_then(|e| e.to_str())
                    .unwrap_or("bin");
                let out_path = assets_dir.join(format!("docx_img_{idx}.{ext}"));
                if std::fs::write(&out_path, bytes).is_ok() {
                    let rel_key = entry_name
                        .strip_prefix("word/")
                        .unwrap_or(&entry_name)
                        .to_string();
                    media_paths.insert(rel_key, out_path);
                }
            }
        }
    }

    let document_xml = read_zip_string(&mut archive, "word/document.xml")?;
    let mut reader = Reader::from_str(&document_xml);
    let mut buf = Vec::new();

    let mut sections: Vec<(String, String)> = Vec::new();
    let mut current_title = String::new();
    let mut current_html = String::new();

    let mut in_p = false;
    let mut in_r = false;
    let mut in_t = false;
    let mut in_num_pr = false;
    let mut p_heading: Option<u8> = None;
    let mut p_is_list = false;
    let mut p_html = String::new();
    let mut p_plain = String::new();
    let mut r_bold = false;
    let mut r_italic = false;
    let mut r_text = String::new();
    let mut open_list = false;

    let flush_run = |r_bold: bool, r_italic: bool, r_text: &mut String, p_html: &mut String, p_plain: &mut String| {
        if r_text.is_empty() {
            return;
        }
        let escaped = escape_html(r_text);
        if r_bold && r_italic {
            p_html.push_str(&format!("<strong><em>{escaped}</em></strong>"));
        } else if r_bold {
            p_html.push_str(&format!("<strong>{escaped}</strong>"));
        } else if r_italic {
            p_html.push_str(&format!("<em>{escaped}</em>"));
        } else {
            p_html.push_str(&escaped);
        }
        p_plain.push_str(r_text);
        r_text.clear();
    };

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(ref e)) => {
                let q = e.name();
                match local_name(q.as_ref()) {
                    b"p" => {
                        in_p = true;
                        p_heading = None;
                        p_is_list = false;
                        p_html.clear();
                        p_plain.clear();
                    }
                    b"numPr" if in_p => in_num_pr = true,
                    b"pStyle" if in_p => {
                        for attr in e.attributes().flatten() {
                            if local_name(attr.key.as_ref()) == b"val" {
                                if let Ok(v) = attr.unescape_value() {
                                    p_heading = heading_level_from_style(&v);
                                }
                            }
                        }
                    }
                    b"r" if in_p => {
                        in_r = true;
                        r_bold = false;
                        r_italic = false;
                        r_text.clear();
                    }
                    b"b" if in_r => r_bold = true,
                    b"i" if in_r => r_italic = true,
                    b"t" if in_r => in_t = true,
                    b"blip" if in_p => {
                        for attr in e.attributes().flatten() {
                            if local_name(attr.key.as_ref()) == b"embed" {
                                if let Ok(rid) = attr.unescape_value() {
                                    if let Some(target) = rels.get(rid.as_ref()) {
                                        let norm = target.trim_start_matches('/').to_string();
                                        if let Some(local) = media_paths.get(&norm) {
                                            p_html.push_str(&format!(
                                                r#"<img src="{}" alt="Imagen"/>"#,
                                                escape_html(&local_path_to_file_url(local))
                                            ));
                                        }
                                    }
                                }
                            }
                        }
                    }
                    _ => {}
                }
            }
            Ok(Event::Empty(ref e)) => {
                let q = e.name();
                match local_name(q.as_ref()) {
                    b"pStyle" if in_p => {
                        for attr in e.attributes().flatten() {
                            if local_name(attr.key.as_ref()) == b"val" {
                                if let Ok(v) = attr.unescape_value() {
                                    p_heading = heading_level_from_style(&v);
                                }
                            }
                        }
                    }
                    b"ilvl" | b"numId" if in_num_pr => p_is_list = true,
                    b"b" if in_r => r_bold = true,
                    b"i" if in_r => r_italic = true,
                    b"br" if in_r => {
                        flush_run(r_bold, r_italic, &mut r_text, &mut p_html, &mut p_plain);
                        p_html.push_str("<br/>");
                        p_plain.push(' ');
                    }
                    b"blip" if in_p => {
                        for attr in e.attributes().flatten() {
                            if local_name(attr.key.as_ref()) == b"embed" {
                                if let Ok(rid) = attr.unescape_value() {
                                    if let Some(target) = rels.get(rid.as_ref()) {
                                        let norm = target.trim_start_matches('/').to_string();
                                        if let Some(local) = media_paths.get(&norm) {
                                            p_html.push_str(&format!(
                                                r#"<img src="{}" alt="Imagen"/>"#,
                                                escape_html(&local_path_to_file_url(local))
                                            ));
                                        }
                                    }
                                }
                            }
                        }
                    }
                    _ => {}
                }
            }
            Ok(Event::Text(ref t)) if in_t => {
                if let Ok(v) = t.unescape() {
                    r_text.push_str(&v);
                }
            }
            Ok(Event::End(ref e)) => {
                let q = e.name();
                match local_name(q.as_ref()) {
                    b"t" => in_t = false,
                    b"numPr" => in_num_pr = false,
                    b"r" if in_r => {
                        flush_run(r_bold, r_italic, &mut r_text, &mut p_html, &mut p_plain);
                        in_r = false;
                    }
                    b"p" if in_p => {
                        in_p = false;
                        let plain_trimmed = p_plain.trim();
                        let has_img = p_html.contains("<img");
                        if plain_trimmed.is_empty() && !has_img {
                            continue;
                        }
                        if let Some(level) = p_heading {
                            if open_list {
                                current_html.push_str("</ul>");
                                open_list = false;
                            }
                            if level <= 2 && !current_html.is_empty() {
                                let title = if current_title.is_empty() {
                                    fallback_title.to_string()
                                } else {
                                    current_title.clone()
                                };
                                sections.push((title, std::mem::take(&mut current_html)));
                            }
                            if level <= 2 && !plain_trimmed.is_empty() {
                                current_title = plain_trimmed.to_string();
                            }
                            current_html.push_str(&format!("<h{level}>{p_html}</h{level}>"));
                        } else if p_is_list {
                            if !open_list {
                                current_html.push_str("<ul>");
                                open_list = true;
                            }
                            current_html.push_str(&format!("<li>{p_html}</li>"));
                        } else {
                            if open_list {
                                current_html.push_str("</ul>");
                                open_list = false;
                            }
                            current_html.push_str(&format!("<p>{p_html}</p>"));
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

    if open_list {
        current_html.push_str("</ul>");
    }
    if !current_html.is_empty() {
        let title = if current_title.is_empty() {
            fallback_title.to_string()
        } else {
            current_title
        };
        sections.push((title, current_html));
    }

    let mut book_title = fallback_title.to_string();
    let mut chapters = Vec::new();
    for (idx, (title, raw_html)) in sections.into_iter().enumerate() {
        if idx == 0 && !title.is_empty() {
            book_title = title.clone();
        }
        let (content_html, plain_text) = build_chapter_html_and_text(&raw_html);
        if !plain_text.trim().is_empty() || content_html.contains("<img") {
            chapters.push(ParsedChapter {
                title,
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

    Ok(ParsedBook {
        title: book_title,
        author: String::new(),
        cover_path: None,
        chapters,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    fn build_sample_docx(path: &Path) {
        let file = File::create(path).unwrap();
        let mut z = ZipWriter::new(file);
        let opts = SimpleFileOptions::default();

        z.start_file("word/_rels/document.xml.rels", opts).unwrap();
        z.write_all(
            br#"<?xml version="1.0" encoding="UTF-8"?>
            <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
              <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/>
            </Relationships>"#,
        )
        .unwrap();

        z.start_file("word/media/image1.png", opts).unwrap();
        z.write_all(&[137, 80, 78, 71, 13, 10, 26, 10]).unwrap();

        z.start_file("word/document.xml", opts).unwrap();
        z.write_all(
            r#"<?xml version="1.0" encoding="UTF-8"?>
            <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
                        xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
                        xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
              <w:body>
                <w:p>
                  <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
                  <w:r><w:t>Capítulo Inicial</w:t></w:r>
                </w:p>
                <w:p>
                  <w:r><w:t>Hola </w:t></w:r>
                  <w:r><w:rPr><w:b/></w:rPr><w:t>mundo</w:t></w:r>
                  <w:r><w:t> y </w:t></w:r>
                  <w:r><w:rPr><w:i/></w:rPr><w:t>lectura</w:t></w:r>
                </w:p>
                <w:p>
                  <w:r><w:drawing><a:blip r:embed="rId1"/></w:drawing></w:r>
                </w:p>
                <w:p>
                  <w:pPr><w:pStyle w:val="Heading2"/></w:pPr>
                  <w:r><w:t>Segunda Parte</w:t></w:r>
                </w:p>
                <w:p>
                  <w:r><w:t>Contenido final.</w:t></w:r>
                </w:p>
              </w:body>
            </w:document>"#.as_bytes(),
        )
        .unwrap();

        z.finish().unwrap();
    }

    #[test]
    fn parses_docx_headings_styles_and_images() {
        let dir = tempfile::tempdir().unwrap();
        let docx_path = dir.path().join("sample.docx");
        let assets_dir = dir.path().join("assets");
        std::fs::create_dir_all(&assets_dir).unwrap();
        build_sample_docx(&docx_path);

        let book = parse_docx_file(&docx_path, &assets_dir, "Fallback").unwrap();
        assert_eq!(book.title, "Capítulo Inicial");
        assert_eq!(book.chapters.len(), 2);
        assert!(book.chapters[0].content_html.contains("<strong>mundo</strong>"));
        assert!(book.chapters[0].content_html.contains("<em>lectura</em>"));
        assert!(book.chapters[0].content_html.contains("docx_img_0.png"));
        assert_eq!(book.chapters[1].title, "Segunda Parte");
        assert!(book.chapters[1].plain_text.contains("Contenido final."));
    }
}
