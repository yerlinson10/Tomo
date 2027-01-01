use crate::error::{AppError, AppResult};
use crate::parsers::local_path_to_file_url;
use crate::parsers::pdf::{ExtractedImage, ExtractedPage, PdfExtractor, TextSpan};
use crate::parsers::sanitize::escape_html;
use lopdf::content::Content;
use lopdf::{Document, Object};
use std::collections::HashMap;
use std::path::Path;

pub struct LopdfExtractor;

fn get_page_box(doc: &Document, page_id: lopdf::ObjectId) -> (f32, f32) {
    let mut current = Some(page_id);
    while let Some(oid) = current {
        if let Ok(dict) = doc.get_dictionary(oid) {
            if let Ok(obj) = dict.get(b"MediaBox") {
                if let Ok(arr) = doc.dereference(obj).and_then(|(_, o)| o.as_array()) {
                    if arr.len() >= 4 {
                        let x0 = num_val(&arr[0]).unwrap_or(0.0);
                        let y0 = num_val(&arr[1]).unwrap_or(0.0);
                        let x1 = num_val(&arr[2]).unwrap_or(612.0);
                        let y1 = num_val(&arr[3]).unwrap_or(792.0);
                        return ((x1 - x0).abs().max(1.0), (y1 - y0).abs().max(1.0));
                    }
                }
            }
            current = dict.get(b"Parent").ok().and_then(|p| p.as_reference().ok());
        } else {
            break;
        }
    }
    (612.0, 792.0)
}

fn num_val(obj: &Object) -> Option<f32> {
    match obj {
        Object::Integer(i) => Some(*i as f32),
        Object::Real(f) => Some(*f),
        _ => None,
    }
}

fn decode_pdf_string(bytes: &[u8]) -> String {
    if bytes.starts_with(&[0xFE, 0xFF]) {
        let u16s: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|c| u16::from_be_bytes([c[0], c[1]]))
            .collect();
        return String::from_utf16_lossy(&u16s);
    }
    // PDFDocEncoding / WinAnsi fallback (Latin-1 maps 1:1 for common Spanish chars)
    bytes.iter().map(|&b| b as char).collect()
}

fn font_bold_map(doc: &Document, page_id: lopdf::ObjectId) -> HashMap<Vec<u8>, bool> {
    let mut map = HashMap::new();
    let Ok((res_opt, _)) = doc.get_page_resources(page_id) else {
        return map;
    };
    let Some(res) = res_opt else {
        return map;
    };
    let Ok(fonts_obj) = res.get(b"Font") else {
        return map;
    };
    let Ok((_, fonts_deref)) = doc.dereference(fonts_obj) else {
        return map;
    };
    let Ok(fonts_dict) = fonts_deref.as_dict() else {
        return map;
    };
    for (name, val) in fonts_dict.iter() {
        let is_bold = if let Ok((_, f_obj)) = doc.dereference(val) {
            if let Ok(fd) = f_obj.as_dict() {
                fd.get(b"BaseFont")
                    .ok()
                    .and_then(|bf| bf.as_name().ok())
                    .map(|n| {
                        let s = String::from_utf8_lossy(n).to_ascii_lowercase();
                        s.contains("bold") || s.contains("black") || s.contains("heavy")
                    })
                    .unwrap_or(false)
            } else {
                false
            }
        } else {
            false
        };
        map.insert(name.clone(), is_bold);
    }
    map
}

fn extract_page_images(
    doc: &Document,
    page_id: lopdf::ObjectId,
    page_number: u32,
    assets_dir: &Path,
) -> Vec<ExtractedImage> {
    let mut images = Vec::new();
    let Ok((Some(res), _)) = doc.get_page_resources(page_id) else {
        return images;
    };
    let Ok(xobj_entry) = res.get(b"XObject") else {
        return images;
    };
    let Ok((_, xobj_deref)) = doc.dereference(xobj_entry) else {
        return images;
    };
    let Ok(xobj_dict) = xobj_deref.as_dict() else {
        return images;
    };

    for (name, obj) in xobj_dict.iter() {
        let Ok((_, deref)) = doc.dereference(obj) else {
            continue;
        };
        let Ok(stream) = deref.as_stream() else {
            continue;
        };
        let is_image = stream
            .dict
            .get(b"Subtype")
            .ok()
            .and_then(|s| s.as_name().ok())
            .is_some_and(|n| n == b"Image");
        if !is_image {
            continue;
        }
        let filter = stream
            .dict
            .get(b"Filter")
            .ok()
            .and_then(|f| f.as_name().ok());
        // Save JPEG (DCTDecode) streams directly to assets_dir
        if filter == Some(b"DCTDecode") {
            let safe = String::from_utf8_lossy(name).replace(|c: char| !c.is_alphanumeric(), "_");
            let path = assets_dir.join(format!("pdf_p{page_number}_{safe}.jpg"));
            if std::fs::write(&path, &stream.content).is_ok() {
                images.push(ExtractedImage {
                    file_path: local_path_to_file_url(&path),
                    y: 0.0,
                    alt: format!("Imagen página {page_number}"),
                });
            }
        }
    }
    images
}

fn extract_single_page(
    doc: &Document,
    page_number: u32,
    page_id: lopdf::ObjectId,
    assets_dir: Option<&Path>,
) -> ExtractedPage {
    let (width, height) = get_page_box(doc, page_id);
    let bold_fonts = font_bold_map(doc, page_id);
    let mut spans = Vec::new();

    if let Ok(content_bytes) = doc.get_page_content(page_id) {
        if let Ok(content) = Content::decode(&content_bytes) {
            let mut cur_x = 0.0f32;
            let mut cur_y = 0.0f32;
            let mut line_x = 0.0f32;
            let mut line_y = 0.0f32;
            let mut font_size = 11.0f32;
            let mut is_bold = false;
            let mut leading = 14.0f32;

            for op in &content.operations {
                match op.operator.as_str() {
                    "BT" => {
                        cur_x = 0.0;
                        cur_y = 0.0;
                        line_x = 0.0;
                        line_y = 0.0;
                    }
                    "Tf" if op.operands.len() >= 2 => {
                        if let Ok(fname) = op.operands[0].as_name() {
                            is_bold = *bold_fonts.get(fname).unwrap_or(&false);
                        }
                        if let Some(sz) = num_val(&op.operands[1]) {
                            font_size = sz.abs().max(1.0);
                        }
                    }
                    "TL" if !op.operands.is_empty() => {
                        if let Some(l) = num_val(&op.operands[0]) {
                            leading = l;
                        }
                    }
                    "Tm" if op.operands.len() >= 6 => {
                        let a = num_val(&op.operands[0]).unwrap_or(1.0);
                        let d = num_val(&op.operands[3]).unwrap_or(1.0);
                        let e = num_val(&op.operands[4]).unwrap_or(0.0);
                        let f = num_val(&op.operands[5]).unwrap_or(0.0);
                        cur_x = e;
                        cur_y = f;
                        line_x = e;
                        line_y = f;
                        let scale = d.abs().max(a.abs());
                        if scale > 1.5 && font_size <= 2.0 {
                            font_size = scale;
                        }
                    }
                    "Td" if op.operands.len() >= 2 => {
                        let tx = num_val(&op.operands[0]).unwrap_or(0.0);
                        let ty = num_val(&op.operands[1]).unwrap_or(0.0);
                        line_x += tx;
                        line_y += ty;
                        cur_x = line_x;
                        cur_y = line_y;
                    }
                    "TD" if op.operands.len() >= 2 => {
                        let tx = num_val(&op.operands[0]).unwrap_or(0.0);
                        let ty = num_val(&op.operands[1]).unwrap_or(0.0);
                        leading = -ty;
                        line_x += tx;
                        line_y += ty;
                        cur_x = line_x;
                        cur_y = line_y;
                    }
                    "T*" => {
                        line_y -= leading;
                        cur_x = line_x;
                        cur_y = line_y;
                    }
                    "Tj" if !op.operands.is_empty() => {
                        if let Ok(bytes) = op.operands[0].as_str() {
                            let text = decode_pdf_string(bytes);
                            if !text.trim().is_empty() {
                                let est_w = text.chars().count() as f32 * font_size * 0.48;
                                spans.push(TextSpan {
                                    text,
                                    x: cur_x,
                                    y: cur_y,
                                    width: est_w,
                                    height: font_size,
                                    font_size,
                                    is_bold,
                                });
                                cur_x += est_w;
                            }
                        }
                    }
                    "TJ" if !op.operands.is_empty() => {
                        if let Ok(arr) = op.operands[0].as_array() {
                            let mut combined = String::new();
                            for item in arr {
                                match item {
                                    Object::String(bytes, _) => {
                                        combined.push_str(&decode_pdf_string(bytes));
                                    }
                                    Object::Integer(n) if *n < -120 => combined.push(' '),
                                    Object::Real(r) if *r < -120.0 => combined.push(' '),
                                    _ => {}
                                }
                            }
                            if !combined.trim().is_empty() {
                                let est_w = combined.chars().count() as f32 * font_size * 0.48;
                                spans.push(TextSpan {
                                    text: combined,
                                    x: cur_x,
                                    y: cur_y,
                                    width: est_w,
                                    height: font_size,
                                    font_size,
                                    is_bold,
                                });
                                cur_x += est_w;
                            }
                        }
                    }
                    _ => {}
                }
            }
        }
    }

    let images = assets_dir
        .map(|dir| extract_page_images(doc, page_id, page_number, dir))
        .unwrap_or_default();

    ExtractedPage {
        page_number,
        width,
        height,
        spans,
        images,
    }
}

impl PdfExtractor for LopdfExtractor {
    fn extract_pages(&self, file_path: &Path, assets_dir: &Path) -> AppResult<Vec<ExtractedPage>> {
        let doc = Document::load(file_path)
            .map_err(|e| AppError::Parse(format!("Failed to load PDF: {e}")))?;
        let mut pages = Vec::new();
        for (page_num, page_id) in doc.get_pages() {
            pages.push(extract_single_page(&doc, page_num, page_id, Some(assets_dir)));
        }
        if pages.is_empty() {
            return Err(AppError::Parse("PDF contains no pages".to_string()));
        }
        Ok(pages)
    }
}

/// Generates and caches a crisp offline SVG snapshot of the requested original
/// PDF page using the exact `(x, y)` coordinates and font sizes of its text
/// spans, guaranteeing "Ver página original" always works without requiring
/// `libpdfium.so` to be bundled on the device.
pub fn render_pdf_page_cached(
    pdf_path: &Path,
    cache_dir: &Path,
    page_number: u32,
    width_px: u32,
) -> AppResult<String> {
    std::fs::create_dir_all(cache_dir)?;
    let target = cache_dir.join(format!("p{page_number}.svg"));
    if target.exists() {
        return Ok(target.to_string_lossy().into_owned());
    }

    let doc = Document::load(pdf_path)
        .map_err(|e| AppError::Parse(format!("Failed to load PDF: {e}")))?;
    let pages = doc.get_pages();
    let page_id = pages
        .get(&page_number)
        .copied()
        .ok_or_else(|| AppError::NotFound(format!("PDF page {page_number}")))?;

    let page = extract_single_page(&doc, page_number, page_id, None);
    let view_w = page.width.max(1.0);
    let view_h = page.height.max(1.0);
    let target_w = width_px.clamp(320, 2400);
    let target_h = ((target_w as f32) * (view_h / view_w)).round() as u32;

    let mut svg = format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {view_w:.1} {view_h:.1}" width="{target_w}" height="{target_h}"><rect width="100%" height="100%" fill="#ffffff"/>"##
    );
    for sp in &page.spans {
        let svg_y = view_h - sp.y;
        let weight = if sp.is_bold { "700" } else { "400" };
        svg.push_str(&format!(
            r##"<text x="{:.1}" y="{svg_y:.1}" font-size="{:.1}" font-weight="{weight}" fill="#181816" font-family="serif">{}</text>"##,
            sp.x,
            sp.font_size.max(6.0),
            escape_html(&sp.text)
        ));
    }
    svg.push_str("</svg>");
    std::fs::write(&target, svg)?;
    Ok(target.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use lopdf::content::Operation;
    use lopdf::{dictionary, Stream};

    fn create_minimal_pdf(path: &Path) {
        let mut doc = Document::with_version("1.5");
        let pages_id = doc.new_object_id();
        let font_id = doc.add_object(dictionary! {
            "Type" => "Font",
            "Subtype" => "Type1",
            "BaseFont" => "Helvetica",
        });
        let resources_id = doc.add_object(dictionary! {
            "Font" => dictionary! { "F1" => font_id },
        });
        let content = Content {
            operations: vec![
                Operation::new("BT", vec![]),
                Operation::new("Tf", vec!["F1".into(), 18.into()]),
                Operation::new("Td", vec![72.into(), 700.into()]),
                Operation::new("Tj", vec![Object::string_literal("Titulo PDF")]),
                Operation::new("Tf", vec!["F1".into(), 11.into()]),
                Operation::new("Td", vec![0.into(), (-30).into()]),
                Operation::new("Tj", vec![Object::string_literal("Primer parrafo de prueba.")]),
                Operation::new("ET", vec![]),
            ],
        };
        let content_id = doc.add_object(Stream::new(dictionary! {}, content.encode().unwrap()));
        let page_id = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "Contents" => content_id,
            "Resources" => resources_id,
            "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
        });
        let pages = dictionary! {
            "Type" => "Pages",
            "Kids" => vec![page_id.into()],
            "Count" => 1,
        };
        doc.objects.insert(pages_id, Object::Dictionary(pages));
        let catalog_id = doc.add_object(dictionary! {
            "Type" => "Catalog",
            "Pages" => pages_id,
        });
        doc.trailer.set("Root", catalog_id);
        doc.save(path).unwrap();
    }

    #[test]
    fn extracts_and_renders_minimal_pdf() {
        let dir = tempfile::tempdir().unwrap();
        let pdf_path = dir.path().join("mini.pdf");
        let assets_dir = dir.path().join("assets");
        let cache_dir = dir.path().join("cache");
        std::fs::create_dir_all(&assets_dir).unwrap();
        create_minimal_pdf(&pdf_path);

        let book = crate::parsers::pdf::parse_pdf_file(&pdf_path, &assets_dir, "Mini").unwrap();
        assert!(!book.chapters.is_empty());
        assert!(book.chapters[0].plain_text.contains("Primer parrafo de prueba."));
        assert!(book.chapters[0].content_html.contains(r#"data-pdf-page="1""#));

        let svg_path = render_pdf_page_cached(&pdf_path, &cache_dir, 1, 800).unwrap();
        let svg = std::fs::read_to_string(&svg_path).unwrap();
        assert!(svg.contains("<svg"));
        assert!(svg.contains("Titulo PDF"));
    }
}
