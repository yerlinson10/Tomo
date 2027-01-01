use crate::error::{AppError, AppResult};
use crate::parsers::sanitize::build_chapter_html_and_text;
use crate::parsers::{local_path_to_file_url, ParsedBook, ParsedChapter};
use quick_xml::events::Event;
use quick_xml::Reader;
use std::collections::HashMap;
use std::fs::File;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use zip::ZipArchive;

#[derive(Default)]
struct OpfData {
    title: Option<String>,
    author: Option<String>,
    cover_id: Option<String>,
    manifest: HashMap<String, ManifestItem>,
    spine: Vec<String>,
    ncx_id: Option<String>,
    nav_href: Option<String>,
}

struct ManifestItem {
    href: String,
    media_type: String,
    properties: String,
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex_str) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(val) = u8::from_str_radix(hex_str, 16) {
                    out.push(val);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn normalize_zip_path(base_dir: &str, relative_href: &str) -> String {
    let stripped = relative_href.split('#').next().unwrap_or(relative_href);
    let stripped = stripped.split('?').next().unwrap_or(stripped);
    let decoded = percent_decode(stripped).replace('\\', "/");
    let joined = if base_dir.is_empty() || decoded.starts_with('/') {
        decoded.trim_start_matches('/').to_string()
    } else {
        format!("{base_dir}/{decoded}")
    };

    let mut parts: Vec<String> = Vec::new();
    for comp in Path::new(&joined).components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                parts.pop();
            }
            Component::Normal(seg) => parts.push(seg.to_string_lossy().into_owned()),
            _ => {}
        }
    }
    parts.join("/")
}

fn parent_zip_dir(path: &str) -> String {
    match path.rsplit_once('/') {
        Some((dir, _)) => dir.to_string(),
        None => String::new(),
    }
}

fn local_name<'a>(name: &'a [u8]) -> &'a [u8] {
    match name.iter().rposition(|&b| b == b':') {
        Some(pos) => &name[pos + 1..],
        None => name,
    }
}

fn read_zip_string(archive: &mut ZipArchive<File>, entry_path: &str) -> AppResult<String> {
    let mut entry = archive
        .by_name(entry_path)
        .map_err(|_| AppError::NotFound(format!("EPUB entry {entry_path}")))?;
    let mut s = String::new();
    entry.read_to_string(&mut s)?;
    Ok(s)
}

fn read_zip_bytes(archive: &mut ZipArchive<File>, entry_path: &str) -> AppResult<Vec<u8>> {
    let mut entry = archive
        .by_name(entry_path)
        .map_err(|_| AppError::NotFound(format!("EPUB entry {entry_path}")))?;
    let mut buf = Vec::new();
    entry.read_to_end(&mut buf)?;
    Ok(buf)
}

fn parse_container_xml(xml: &str) -> AppResult<String> {
    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(true);
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(ref e)) | Ok(Event::Empty(ref e))
                if local_name(e.name().as_ref()) == b"rootfile" =>
            {
                for attr in e.attributes().flatten() {
                    if attr.key.as_ref() == b"full-path" {
                        return Ok(attr.unescape_value().map_err(|e| AppError::Xml(e.to_string()))?.into_owned());
                    }
                }
            }
            Ok(Event::Eof) => break,
            Err(e) => return Err(AppError::Xml(e.to_string())),
            _ => {}
        }
        buf.clear();
    }
    Err(AppError::Parse("container.xml missing rootfile".to_string()))
}

fn parse_opf(xml: &str) -> AppResult<OpfData> {
    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(true);
    let mut buf = Vec::new();
    let mut opf = OpfData::default();
    let mut current_meta_tag: Option<&'static str> = None;

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(ref e)) => {
                let qname = e.name();
                let name = local_name(qname.as_ref());
                match name {
                    b"title" => current_meta_tag = Some("title"),
                    b"creator" => current_meta_tag = Some("author"),
                    b"spine" => {
                        for attr in e.attributes().flatten() {
                            if attr.key.as_ref() == b"toc" {
                                opf.ncx_id = attr.unescape_value().ok().map(|v| v.into_owned());
                            }
                        }
                    }
                    b"item" => {
                        if let Some((id, item)) = parse_manifest_item(e) {
                            if item.properties.split_whitespace().any(|p| p == "nav") {
                                opf.nav_href = Some(item.href.clone());
                            }
                            if item.properties.split_whitespace().any(|p| p == "cover-image") {
                                opf.cover_id = Some(id.clone());
                            }
                            opf.manifest.insert(id, item);
                        }
                    }
                    b"itemref" => {
                        for attr in e.attributes().flatten() {
                            if attr.key.as_ref() == b"idref" {
                                if let Ok(v) = attr.unescape_value() {
                                    opf.spine.push(v.into_owned());
                                }
                            }
                        }
                    }
                    _ => {}
                }
            }
            Ok(Event::Empty(ref e)) => {
                let qname = e.name();
                let name = local_name(qname.as_ref());
                match name {
                    b"meta" => {
                        let mut m_name = None;
                        let mut m_content = None;
                        for attr in e.attributes().flatten() {
                            match attr.key.as_ref() {
                                b"name" => m_name = attr.unescape_value().ok().map(|v| v.into_owned()),
                                b"content" => m_content = attr.unescape_value().ok().map(|v| v.into_owned()),
                                _ => {}
                            }
                        }
                        if m_name.as_deref() == Some("cover") {
                            if let Some(cid) = m_content {
                                if opf.cover_id.is_none() {
                                    opf.cover_id = Some(cid);
                                }
                            }
                        }
                    }
                    b"item" => {
                        if let Some((id, item)) = parse_manifest_item(e) {
                            if item.properties.split_whitespace().any(|p| p == "nav") {
                                opf.nav_href = Some(item.href.clone());
                            }
                            if item.properties.split_whitespace().any(|p| p == "cover-image") {
                                opf.cover_id = Some(id.clone());
                            }
                            opf.manifest.insert(id, item);
                        }
                    }
                    b"itemref" => {
                        for attr in e.attributes().flatten() {
                            if attr.key.as_ref() == b"idref" {
                                if let Ok(v) = attr.unescape_value() {
                                    opf.spine.push(v.into_owned());
                                }
                            }
                        }
                    }
                    _ => {}
                }
            }
            Ok(Event::Text(ref t)) => {
                if let Some(tag) = current_meta_tag {
                    let val = t.unescape().unwrap_or_default().trim().to_string();
                    if !val.is_empty() {
                        match tag {
                            "title" if opf.title.is_none() => opf.title = Some(val),
                            "author" if opf.author.is_none() => opf.author = Some(val),
                            _ => {}
                        }
                    }
                }
            }
            Ok(Event::End(ref e)) => {
                let qname = e.name();
                let name = local_name(qname.as_ref());
                if name == b"title" || name == b"creator" {
                    current_meta_tag = None;
                }
            }
            Ok(Event::Eof) => break,
            Err(e) => return Err(AppError::Xml(e.to_string())),
            _ => {}
        }
        buf.clear();
    }

    Ok(opf)
}

fn parse_manifest_item(e: &quick_xml::events::BytesStart<'_>) -> Option<(String, ManifestItem)> {
    let mut id = None;
    let mut href = None;
    let mut media_type = String::new();
    let mut properties = String::new();
    for attr in e.attributes().flatten() {
        let val = attr.unescape_value().ok()?.into_owned();
        match attr.key.as_ref() {
            b"id" => id = Some(val),
            b"href" => href = Some(val),
            b"media-type" => media_type = val,
            b"properties" => properties = val,
            _ => {}
        }
    }
    Some((
        id?,
        ManifestItem {
            href: href?,
            media_type,
            properties,
        },
    ))
}

fn parse_ncx_titles(xml: &str, ncx_dir: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(true);
    let mut buf = Vec::new();
    let mut in_nav_label = false;
    let mut in_text = false;
    let mut current_label = String::new();

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(ref e)) => match local_name(e.name().as_ref()) {
                b"navLabel" => {
                    in_nav_label = true;
                    current_label.clear();
                }
                b"text" if in_nav_label => in_text = true,
                b"content" => {
                    for attr in e.attributes().flatten() {
                        if attr.key.as_ref() == b"src" {
                            if let Ok(src) = attr.unescape_value() {
                                let norm = normalize_zip_path(ncx_dir, &src);
                                if !current_label.is_empty() {
                                    map.entry(norm).or_insert_with(|| current_label.clone());
                                }
                            }
                        }
                    }
                }
                _ => {}
            },
            Ok(Event::Empty(ref e)) if local_name(e.name().as_ref()) == b"content" => {
                for attr in e.attributes().flatten() {
                    if attr.key.as_ref() == b"src" {
                        if let Ok(src) = attr.unescape_value() {
                            let norm = normalize_zip_path(ncx_dir, &src);
                            if !current_label.is_empty() {
                                map.entry(norm).or_insert_with(|| current_label.clone());
                            }
                        }
                    }
                }
            }
            Ok(Event::Text(ref t)) if in_text => {
                if let Ok(v) = t.unescape() {
                    current_label.push_str(v.trim());
                }
            }
            Ok(Event::End(ref e)) => match local_name(e.name().as_ref()) {
                b"text" => in_text = false,
                b"navLabel" => in_nav_label = false,
                _ => {}
            },
            Ok(Event::Eof) => break,
            Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    map
}

fn parse_nav_titles(xml: &str, nav_dir: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(true);
    let mut buf = Vec::new();
    let mut current_href: Option<String> = None;
    let mut current_text = String::new();

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(ref e)) if local_name(e.name().as_ref()) == b"a" => {
                current_text.clear();
                current_href = e
                    .attributes()
                    .flatten()
                    .find(|a| a.key.as_ref() == b"href")
                    .and_then(|a| a.unescape_value().ok())
                    .map(|v| normalize_zip_path(nav_dir, &v));
            }
            Ok(Event::Text(ref t)) if current_href.is_some() => {
                if let Ok(v) = t.unescape() {
                    if !current_text.is_empty() {
                        current_text.push(' ');
                    }
                    current_text.push_str(v.trim());
                }
            }
            Ok(Event::End(ref e)) if local_name(e.name().as_ref()) == b"a" => {
                if let Some(href) = current_href.take() {
                    let label = current_text.trim().to_string();
                    if !label.is_empty() {
                        map.entry(href).or_insert(label);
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

fn extract_body_html(xhtml: &str) -> String {
    let lower = xhtml.to_ascii_lowercase();
    if let Some(body_start) = lower.find("<body") {
        if let Some(gt_rel) = lower[body_start..].find('>') {
            let inner_start = body_start + gt_rel + 1;
            if let Some(body_end_rel) = lower[inner_start..].rfind("</body>") {
                return xhtml[inner_start..inner_start + body_end_rel].to_string();
            }
            return xhtml[inner_start..].to_string();
        }
    }
    xhtml.to_string()
}

fn rewrite_img_sources(
    html: &str,
    chapter_dir: &str,
    extracted_images: &HashMap<String, PathBuf>,
) -> String {
    let mut out = String::with_capacity(html.len());
    let mut rest = html;
    while let Some(pos) = rest.find("<img") {
        out.push_str(&rest[..pos]);
        let after = &rest[pos..];
        let Some(tag_end) = after.find('>') else {
            out.push_str(after);
            return out;
        };
        let tag = &after[..=tag_end];
        let rewritten = rewrite_single_img_tag(tag, chapter_dir, extracted_images);
        out.push_str(&rewritten);
        rest = &after[tag_end + 1..];
    }
    out.push_str(rest);
    out
}

fn rewrite_single_img_tag(
    tag: &str,
    chapter_dir: &str,
    extracted_images: &HashMap<String, PathBuf>,
) -> String {
    let lower = tag.to_ascii_lowercase();
    let Some(src_pos) = lower.find("src=") else {
        return tag.to_string();
    };
    let val_start = src_pos + 4;
    let bytes = tag.as_bytes();
    if val_start >= bytes.len() {
        return tag.to_string();
    }
    let quote = bytes[val_start];
    if quote != b'"' && quote != b'\'' {
        return tag.to_string();
    }
    let Some(val_end_rel) = tag[val_start + 1..].find(quote as char) else {
        return tag.to_string();
    };
    let raw_src = &tag[val_start + 1..val_start + 1 + val_end_rel];
    if raw_src.starts_with("http://") || raw_src.starts_with("https://") || raw_src.starts_with("data:") {
        return tag.to_string();
    }
    let zip_path = normalize_zip_path(chapter_dir, raw_src);
    if let Some(local_path) = extracted_images.get(&zip_path) {
        let mut rebuilt = String::with_capacity(tag.len() + 64);
        rebuilt.push_str(&tag[..val_start + 1]);
        rebuilt.push_str(&local_path_to_file_url(local_path));
        rebuilt.push_str(&tag[val_start + 1 + val_end_rel..]);
        rebuilt
    } else {
        tag.to_string()
    }
}

fn extract_heading_fallback(plain: &str, default_title: String) -> String {
    let first_line = plain
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .unwrap_or("");
    if !first_line.is_empty() && first_line.len() <= 70 {
        first_line.to_string()
    } else {
        default_title
    }
}

pub fn parse_epub_file(
    file_path: &Path,
    assets_dir: &Path,
    fallback_title: &str,
) -> AppResult<ParsedBook> {
    let file = File::open(file_path)?;
    let mut archive = ZipArchive::new(file)?;

    let container_xml = read_zip_string(&mut archive, "META-INF/container.xml")?;
    let opf_path = parse_container_xml(&container_xml)?;
    let opf_dir = parent_zip_dir(&opf_path);
    let opf_xml = read_zip_string(&mut archive, &opf_path)?;
    let opf = parse_opf(&opf_xml)?;

    // Extract images and cover into assets_dir
    let mut extracted_images: HashMap<String, PathBuf> = HashMap::new();
    let mut cover_path: Option<String> = None;

    for (id, item) in &opf.manifest {
        let is_img = item.media_type.starts_with("image/");
        if !is_img {
            continue;
        }
        let zip_entry_path = normalize_zip_path(&opf_dir, &item.href);
        if let Ok(bytes) = read_zip_bytes(&mut archive, &zip_entry_path) {
            let ext = Path::new(&zip_entry_path)
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("bin");
            let safe_name = format!("img_{}.{}", extracted_images.len(), ext);
            let target = assets_dir.join(&safe_name);
            if std::fs::write(&target, bytes).is_ok() {
                if opf.cover_id.as_deref() == Some(id.as_str()) {
                    cover_path = Some(target.to_string_lossy().into_owned());
                }
                extracted_images.insert(zip_entry_path, target);
            }
        }
    }

    // Parse TOC titles (prefer EPUB3 NAV, fallback to EPUB2 NCX)
    let mut toc_titles: HashMap<String, String> = HashMap::new();
    if let Some(ref nav_href) = opf.nav_href {
        let nav_path = normalize_zip_path(&opf_dir, nav_href);
        if let Ok(nav_xml) = read_zip_string(&mut archive, &nav_path) {
            toc_titles = parse_nav_titles(&nav_xml, &parent_zip_dir(&nav_path));
        }
    }
    if toc_titles.is_empty() {
        let ncx_href = opf
            .ncx_id
            .as_deref()
            .and_then(|id| opf.manifest.get(id))
            .map(|i| i.href.clone())
            .or_else(|| {
                opf.manifest
                    .values()
                    .find(|i| i.media_type == "application/x-dtbncx+xml")
                    .map(|i| i.href.clone())
            });
        if let Some(href) = ncx_href {
            let ncx_path = normalize_zip_path(&opf_dir, &href);
            if let Ok(ncx_xml) = read_zip_string(&mut archive, &ncx_path) {
                toc_titles = parse_ncx_titles(&ncx_xml, &parent_zip_dir(&ncx_path));
            }
        }
    }

    let mut chapters = Vec::new();
    for idref in &opf.spine {
        let Some(item) = opf.manifest.get(idref) else {
            continue;
        };
        let entry_path = normalize_zip_path(&opf_dir, &item.href);
        let Ok(xhtml) = read_zip_string(&mut archive, &entry_path) else {
            continue;
        };
        let body = extract_body_html(&xhtml);
        let rewritten = rewrite_img_sources(&body, &parent_zip_dir(&entry_path), &extracted_images);
        let (content_html, plain_text) = build_chapter_html_and_text(&rewritten);
        if plain_text.trim().is_empty() && !content_html.contains("<img") {
            continue;
        }
        let default_title = format!("Capítulo {}", chapters.len() + 1);
        let title = toc_titles
            .get(&entry_path)
            .cloned()
            .unwrap_or_else(|| extract_heading_fallback(&plain_text, default_title));
        chapters.push(ParsedChapter {
            title,
            content_html,
            plain_text,
        });
    }

    if chapters.is_empty() {
        return Err(AppError::Parse("EPUB contains no readable chapters".to_string()));
    }

    Ok(ParsedBook {
        title: opf.title.unwrap_or_else(|| fallback_title.to_string()),
        author: opf.author.unwrap_or_default(),
        cover_path,
        chapters,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    fn build_sample_epub(path: &Path) {
        let file = File::create(path).unwrap();
        let mut z = ZipWriter::new(file);
        let opts = SimpleFileOptions::default();

        z.start_file("META-INF/container.xml", opts).unwrap();
        z.write_all(
            br#"<?xml version="1.0"?>
            <container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
              <rootfiles>
                <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
              </rootfiles>
            </container>"#,
        )
        .unwrap();

        z.start_file("OEBPS/content.opf", opts).unwrap();
        z.write_all(
            br#"<?xml version="1.0"?>
            <package xmlns="http://www.idpf.org/2007/opf" version="2.0">
              <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                <dc:title>El Faro</dc:title>
                <dc:creator>Ana Mar</dc:creator>
                <meta name="cover" content="cover-img"/>
              </metadata>
              <manifest>
                <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
                <item id="cover-img" href="images/cover.png" media-type="image/png"/>
                <item id="ch1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/>
                <item id="ch2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/>
              </manifest>
              <spine toc="ncx">
                <itemref idref="ch1"/>
                <itemref idref="ch2"/>
              </spine>
            </package>"#,
        )
        .unwrap();

        z.start_file("OEBPS/toc.ncx", opts).unwrap();
        z.write_all(
            br#"<?xml version="1.0"?>
            <ncx xmlns="http://www.daisy.org/z3986/2005/ncx/">
              <navMap>
                <navPoint id="p1" playOrder="1">
                  <navLabel><text>Inicio del Viaje</text></navLabel>
                  <content src="text/ch1.xhtml"/>
                </navPoint>
                <navPoint id="p2" playOrder="2">
                  <navLabel><text>La Tormenta</text></navLabel>
                  <content src="text/ch2.xhtml"/>
                </navPoint>
              </navMap>
            </ncx>"#,
        )
        .unwrap();

        z.start_file("OEBPS/images/cover.png", opts).unwrap();
        z.write_all(&[137, 80, 78, 71, 13, 10, 26, 10]).unwrap();

        z.start_file("OEBPS/text/ch1.xhtml", opts).unwrap();
        z.write_all(
            r#"<html><body><h1>Inicio</h1><p>En la costa había un faro.</p><script>bad()</script><img src="../images/cover.png" alt="portada"/></body></html>"#.as_bytes(),
        )
        .unwrap();

        z.start_file("OEBPS/text/ch2.xhtml", opts).unwrap();
        z.write_all(br#"<html><body><p>Las olas golpeaban las rocas.</p></body></html>"#)
            .unwrap();

        z.finish().unwrap();
    }

    #[test]
    fn parses_epub2_metadata_toc_images_and_sanitizes() {
        let dir = tempfile::tempdir().unwrap();
        let epub_path = dir.path().join("sample.epub");
        let assets_dir = dir.path().join("assets");
        std::fs::create_dir_all(&assets_dir).unwrap();
        build_sample_epub(&epub_path);

        let book = parse_epub_file(&epub_path, &assets_dir, "Fallback").unwrap();
        assert_eq!(book.title, "El Faro");
        assert_eq!(book.author, "Ana Mar");
        assert!(book.cover_path.is_some());
        assert_eq!(book.chapters.len(), 2);
        assert_eq!(book.chapters[0].title, "Inicio del Viaje");
        assert_eq!(book.chapters[1].title, "La Tormenta");
        assert!(!book.chapters[0].content_html.contains("<script"));
        assert!(book.chapters[0].content_html.contains("img_0.png"));
        assert!(book.chapters[0].plain_text.contains("En la costa había un faro."));
    }
}
