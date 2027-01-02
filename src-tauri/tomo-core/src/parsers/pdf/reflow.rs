use crate::parsers::pdf::{ExtractedPage, TextSpan};
use crate::parsers::sanitize::{build_chapter_html_and_text, escape_html};
use crate::parsers::{ParsedBook, ParsedChapter};
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone)]
struct TextLine {
    page_number: u32,
    x: f32,
    y: f32,
    font_size: f32,
    is_bold: bool,
    text: String,
}

#[derive(Debug, Clone)]
enum BlockKind {
    Heading(u8),
    Paragraph,
    Image { src: String, alt: String },
}

#[derive(Debug, Clone)]
struct ReflowBlock {
    page_number: u32,
    kind: BlockKind,
    text: String,
}

fn normalize_margin_signature(text: &str) -> String {
    text.trim()
        .chars()
        .map(|c| if c.is_ascii_digit() { '#' } else { c })
        .collect::<String>()
        .to_lowercase()
}

fn is_standalone_page_number(text: &str) -> bool {
    let t = text.trim();
    if t.is_empty() || t.len() > 24 {
        return false;
    }
    if t.chars().all(|c| c.is_ascii_digit() || c == '-' || c == '—' || c == ' ' || c == '/') {
        return t.chars().any(|c| c.is_ascii_digit());
    }
    let lower = t.to_lowercase();
    if (lower.starts_with("página ") || lower.starts_with("pagina ") || lower.starts_with("page "))
        && lower.chars().any(|c| c.is_ascii_digit())
    {
        return true;
    }
    false
}

/// Groups spans belonging to the same visual row into ordered lines.
fn group_spans_into_lines(page_number: u32, spans: &[TextSpan]) -> Vec<TextLine> {
    if spans.is_empty() {
        return Vec::new();
    }
    let mut sorted: Vec<&TextSpan> = spans.iter().filter(|s| !s.text.trim().is_empty()).collect();
    // Sort top-to-bottom (higher y first in PDF coordinates), then left-to-right
    sorted.sort_by(|a, b| {
        b.y.partial_cmp(&a.y)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.x.partial_cmp(&b.x).unwrap_or(std::cmp::Ordering::Equal))
    });

    let mut rows: Vec<Vec<&TextSpan>> = Vec::new();
    for sp in sorted {
        if let Some(last_row) = rows.last_mut() {
            let ref_y = last_row[0].y;
            let tol = (last_row[0].font_size * 0.45).max(3.0);
            if (sp.y - ref_y).abs() <= tol {
                last_row.push(sp);
                continue;
            }
        }
        rows.push(vec![sp]);
    }

    let mut lines = Vec::new();
    for mut row in rows {
        row.sort_by(|a, b| a.x.partial_cmp(&b.x).unwrap_or(std::cmp::Ordering::Equal));
        let mut combined = String::new();
        let mut prev_end: Option<f32> = None;
        let mut line_start_x = row[0].x;
        let mut line_y = row[0].y;
        let mut weighted_size = 0.0f32;
        let mut total_chars = 0usize;
        let mut bold_chars = 0usize;

        let flush_line = |lines: &mut Vec<TextLine>,
                          combined: &mut String,
                          lx: f32,
                          ly: f32,
                          ws: &mut f32,
                          tc: &mut usize,
                          bc: &mut usize,
                          fallback_fs: f32| {
            if combined.is_empty() {
                return;
            }
            let avg_size = if *tc > 0 {
                *ws / *tc as f32
            } else {
                fallback_fs
            };
            lines.push(TextLine {
                page_number,
                x: lx,
                y: ly,
                font_size: avg_size,
                is_bold: *tc > 0 && *bc * 2 >= *tc,
                text: std::mem::take(combined),
            });
            *ws = 0.0;
            *tc = 0;
            *bc = 0;
        };

        for sp in &row {
            let trimmed = sp.text.trim();
            if trimmed.is_empty() {
                continue;
            }
            if let Some(pe) = prev_end {
                let gap = sp.x - pe;
                // Wide horizontal gutter splits multi-column cells on the same Y row
                if gap > (sp.font_size * 3.0).max(28.0) {
                    flush_line(
                        &mut lines,
                        &mut combined,
                        line_start_x,
                        line_y,
                        &mut weighted_size,
                        &mut total_chars,
                        &mut bold_chars,
                        sp.font_size,
                    );
                    line_start_x = sp.x;
                    line_y = sp.y;
                } else if gap > sp.font_size * 0.18 && !combined.ends_with(' ') {
                    combined.push(' ');
                }
            } else {
                line_start_x = sp.x;
                line_y = sp.y;
            }
            combined.push_str(trimmed);
            let est_w = if sp.width > 0.0 {
                sp.width
            } else {
                trimmed.chars().count() as f32 * sp.font_size * 0.48
            };
            prev_end = Some(sp.x + est_w);
            let len = trimmed.chars().count();
            weighted_size += sp.font_size * len as f32;
            total_chars += len;
            if sp.is_bold {
                bold_chars += len;
            }
        }

        flush_line(
            &mut lines,
            &mut combined,
            line_start_x,
            line_y,
            &mut weighted_size,
            &mut total_chars,
            &mut bold_chars,
            row[0].font_size,
        );
    }
    lines
}

/// Detects two-column pages by checking whether lines cluster cleanly on left
/// and right halves of the page width with a vertical gutter in the center.
fn reorder_two_columns(page_width: f32, lines: Vec<TextLine>) -> Vec<TextLine> {
    if page_width <= 0.0 || lines.len() < 8 {
        return lines;
    }
    let mid = page_width * 0.5;
    let mut left: Vec<TextLine> = Vec::new();
    let mut right: Vec<TextLine> = Vec::new();
    let mut spanning: Vec<TextLine> = Vec::new();

    for line in lines {
        let est_end = line.x + line.text.chars().count() as f32 * line.font_size * 0.45;
        if est_end < mid + page_width * 0.03 {
            left.push(line);
        } else if line.x >= mid - page_width * 0.03 {
            right.push(line);
        } else {
            spanning.push(line);
        }
    }

    let min_col = 3usize;
    if left.len() >= min_col && right.len() >= min_col && spanning.len() <= (left.len() + right.len()) / 3 {
        // Keep spanning titles at the top, then left column top-to-bottom, then right column
        spanning.sort_by(|a, b| b.y.partial_cmp(&a.y).unwrap_or(std::cmp::Ordering::Equal));
        left.sort_by(|a, b| b.y.partial_cmp(&a.y).unwrap_or(std::cmp::Ordering::Equal));
        right.sort_by(|a, b| b.y.partial_cmp(&a.y).unwrap_or(std::cmp::Ordering::Equal));
        let mut out = Vec::with_capacity(spanning.len() + left.len() + right.len());
        out.extend(spanning);
        out.extend(left);
        out.extend(right);
        out
    } else {
        let mut all = Vec::with_capacity(spanning.len() + left.len() + right.len());
        all.extend(spanning);
        all.extend(left);
        all.extend(right);
        all.sort_by(|a, b| {
            b.y.partial_cmp(&a.y)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| a.x.partial_cmp(&b.x).unwrap_or(std::cmp::Ordering::Equal))
        });
        all
    }
}

/// Joins broken lines and merges hyphenated line breaks (`palab-` + `ra` -> `palabra`).
fn append_line_with_dehyphenation(target: &mut String, next_line: &str) {
    let next = next_line.trim();
    if next.is_empty() {
        return;
    }
    if target.is_empty() {
        target.push_str(next);
        return;
    }
    let ends_with_hyphen = target.ends_with('-') || target.ends_with('\u{00AD}');
    let first_next_char = next.chars().next();
    if ends_with_hyphen
        && matches!(first_next_char, Some(c) if c.is_lowercase())
        && target.chars().nth_back(1).is_some_and(|c| c.is_alphabetic())
    {
        target.pop();
        target.push_str(next);
    } else {
        target.push(' ');
        target.push_str(next);
    }
}

fn ends_sentence(text: &str) -> bool {
    let trimmed = text.trim_end();
    matches!(
        trimmed.chars().last(),
        Some('.' | '!' | '?' | '…' | ':' | '"' | '»' | ')')
    )
}

fn compute_modal_font_size(pages_lines: &[Vec<TextLine>]) -> f32 {
    let mut hist: HashMap<i32, usize> = HashMap::new();
    for lines in pages_lines {
        for line in lines {
            if line.font_size <= 0.5 {
                continue;
            }
            let bucket = (line.font_size * 2.0).round() as i32; // 0.5pt resolution
            *hist.entry(bucket).or_insert(0) += line.text.chars().count();
        }
    }
    hist.into_iter()
        .max_by_key(|&(_, weight)| weight)
        .map(|(bucket, _)| bucket as f32 / 2.0)
        .unwrap_or(11.0)
}

/// Pure heuristic PDF reflow pipeline:
/// 1. Group positioned spans into lines & detect two-column reading order.
/// 2. Remove repeated headers/footers and standalone page numbers in top/bottom 8%.
/// 3. Compute modal body font size weighted by character count.
/// 4. Classify headings (`>= 1.25x` modal font size or isolated bold short lines).
/// 5. Merge broken lines and de-hyphenate `palab-` + `ra`.
/// Picks the best candidate cover image from page 1 of a PDF (skipping repeated
/// small headers/logos and tiny decorative icons).
fn pick_pdf_cover_image(pages: &[ExtractedPage]) -> Option<String> {
    let first_page = pages.first()?;
    if first_page.images.is_empty() {
        return None;
    }

    let mut key_pages: HashMap<&str, HashSet<u32>> = HashMap::new();
    for page in pages {
        for img in &page.images {
            key_pages
                .entry(img.dedup_key.as_str())
                .or_default()
                .insert(page.page_number);
        }
    }

    let mut best: Option<(u64, String)> = None;
    for img in &first_page.images {
        let appears_many = key_pages
            .get(img.dedup_key.as_str())
            .is_some_and(|set| set.len() >= 2 && pages.len() >= 3);
        if appears_many {
            continue;
        }
        let size = std::fs::metadata(&img.file_path)
            .map(|m| m.len())
            .unwrap_or(0);
        if size > 0 && size < 3_072 {
            continue;
        }
        if best.as_ref().is_none_or(|(best_sz, _)| size >= *best_sz) {
            best = Some((size, img.file_path.clone()));
        }
    }
    best.map(|(_, path)| path)
}

/// 6. Tag every HTML block with `data-pdf-page="N"` for the "Original page" fallback.
pub fn reflow_pages(pages: &[ExtractedPage], fallback_title: &str) -> ParsedBook {
    let pdf_cover = pick_pdf_cover_image(pages);
    let total_pages = pages.len();
    let raw_page_lines: Vec<Vec<TextLine>> = pages
        .iter()
        .map(|p| {
            let lines = group_spans_into_lines(p.page_number, &p.spans);
            reorder_two_columns(p.width, lines)
        })
        .collect();

    // Detect repeated margin signatures (top 8% or bottom 8% of page height)
    let mut sig_pages: HashMap<String, HashSet<u32>> = HashMap::new();
    if total_pages >= 3 {
        for (page, lines) in pages.iter().zip(raw_page_lines.iter()) {
            let h = page.height.max(1.0);
            let top_cutoff = h * 0.92;
            let bottom_cutoff = h * 0.08;
            for line in lines {
                if line.y >= top_cutoff || line.y <= bottom_cutoff {
                    let sig = normalize_margin_signature(&line.text);
                    if !sig.is_empty() {
                        sig_pages.entry(sig).or_default().insert(page.page_number);
                    }
                }
            }
        }
    }
    let repeat_threshold = ((total_pages as f32) * 0.4).ceil() as usize;

    let cleaned_pages_lines: Vec<Vec<TextLine>> = pages
        .iter()
        .zip(raw_page_lines.into_iter())
        .map(|(page, lines)| {
            let h = page.height.max(1.0);
            let top_cutoff = h * 0.92;
            let bottom_cutoff = h * 0.08;
            lines
                .into_iter()
                .filter(|line| {
                    let in_margin = line.y >= top_cutoff || line.y <= bottom_cutoff;
                    if !in_margin {
                        return true;
                    }
                    if is_standalone_page_number(&line.text) {
                        return false;
                    }
                    if total_pages >= 3 {
                        let sig = normalize_margin_signature(&line.text);
                        if sig_pages
                            .get(&sig)
                            .is_some_and(|set| set.len() >= repeat_threshold.max(2))
                        {
                            return false;
                        }
                    }
                    true
                })
                .collect()
        })
        .collect();

    let total_chars: usize = cleaned_pages_lines
        .iter()
        .flat_map(|ls| ls.iter())
        .map(|l| l.text.chars().count())
        .sum();

    // Detect genuinely scanned / image-only PDFs (< 12 chars per page average)
    if total_pages > 0 && (total_chars / total_pages) < 12 && pages.iter().any(|p| !p.images.is_empty()) {
        let mut chapters = Vec::new();
        for page in pages {
            let mut raw = format!(
                r#"<p data-pdf-page="{}">Esta página parece ser una imagen escaneada sin capa de texto. Usa el botón “Original” para verla.</p>"#,
                page.page_number
            );
            for img in &page.images {
                raw.push_str(&format!(
                    r#"<img data-pdf-page="{}" src="{}" alt="{}"/>"#,
                    page.page_number,
                    escape_html(&img.file_path),
                    escape_html(&img.alt)
                ));
            }
            let (content_html, plain_text) = build_chapter_html_and_text(&raw);
            chapters.push(ParsedChapter {
                title: format!("Página {}", page.page_number),
                content_html,
                plain_text,
            });
        }
        return ParsedBook {
            title: fallback_title.to_string(),
            author: String::new(),
            cover_path: pdf_cover,
            chapters,
        };
    }

    let modal_size = compute_modal_font_size(&cleaned_pages_lines);
    let h1_threshold = modal_size * 1.45;
    let h2_threshold = modal_size * 1.25;

    // Detect repeated logo/header/watermark images appearing across >= 40% of pages
    let mut img_pages: HashMap<String, HashSet<u32>> = HashMap::new();
    if total_pages >= 3 {
        for page in pages {
            for img in &page.images {
                if !img.dedup_key.is_empty() {
                    img_pages
                        .entry(img.dedup_key.clone())
                        .or_default()
                        .insert(page.page_number);
                }
            }
        }
    }
    let img_repeat_threshold = ((total_pages as f32) * 0.4).ceil().max(3.0) as usize;

    let mut blocks: Vec<ReflowBlock> = Vec::new();
    for (page, lines) in pages.iter().zip(cleaned_pages_lines.iter()) {
        // Keep non-repeated images sorted top-to-bottom (higher Y first in PDF coordinates)
        let mut page_imgs: Vec<&_> = page
            .images
            .iter()
            .filter(|img| {
                if total_pages < 3 || img.dedup_key.is_empty() {
                    return true;
                }
                !img_pages
                    .get(&img.dedup_key)
                    .is_some_and(|set| set.len() >= img_repeat_threshold)
            })
            .collect();
        page_imgs.sort_by(|a, b| b.y.partial_cmp(&a.y).unwrap_or(std::cmp::Ordering::Equal));
        let mut img_cursor = 0usize;

        let mut current_para = String::new();
        let mut current_para_page = page.page_number;
        let mut prev_y: Option<f32> = None;

        let flush_para = |buf: &mut String, pg: u32, blocks: &mut Vec<ReflowBlock>| {
            if !buf.trim().is_empty() {
                blocks.push(ReflowBlock {
                    page_number: pg,
                    kind: BlockKind::Paragraph,
                    text: std::mem::take(buf),
                });
            }
        };

        for line in lines {
            // Emit any images positioned above this text line before the line itself
            while img_cursor < page_imgs.len() && page_imgs[img_cursor].y > line.y {
                flush_para(&mut current_para, current_para_page, &mut blocks);
                let img = page_imgs[img_cursor];
                blocks.push(ReflowBlock {
                    page_number: page.page_number,
                    kind: BlockKind::Image {
                        src: img.file_path.clone(),
                        alt: img.alt.clone(),
                    },
                    text: String::new(),
                });
                img_cursor += 1;
            }

            let trimmed = line.text.trim();
            if trimmed.is_empty() {
                continue;
            }
            let is_h1 = line.font_size >= h1_threshold && trimmed.len() <= 120;
            let is_h2 = !is_h1 && line.font_size >= h2_threshold && trimmed.len() <= 120;
            let is_bold_heading = !is_h1
                && !is_h2
                && line.is_bold
                && trimmed.len() <= 80
                && !ends_sentence(trimmed);

            if is_h1 || is_h2 || is_bold_heading {
                flush_para(&mut current_para, current_para_page, &mut blocks);
                let lvl = if is_h1 {
                    1
                } else if is_h2 {
                    2
                } else {
                    3
                };
                blocks.push(ReflowBlock {
                    page_number: line.page_number,
                    kind: BlockKind::Heading(lvl),
                    text: trimmed.to_string(),
                });
                prev_y = Some(line.y);
                continue;
            }

            let large_gap = prev_y
                .map(|py| (py - line.y).abs() > modal_size * 1.9)
                .unwrap_or(false);
            if large_gap && ends_sentence(&current_para) {
                flush_para(&mut current_para, current_para_page, &mut blocks);
            }
            if current_para.is_empty() {
                current_para_page = line.page_number;
            }
            append_line_with_dehyphenation(&mut current_para, trimmed);
            prev_y = Some(line.y);
        }
        flush_para(&mut current_para, current_para_page, &mut blocks);

        // Emit any images positioned below the last line of the page
        while img_cursor < page_imgs.len() {
            let img = page_imgs[img_cursor];
            blocks.push(ReflowBlock {
                page_number: page.page_number,
                kind: BlockKind::Image {
                    src: img.file_path.clone(),
                    alt: img.alt.clone(),
                },
                text: String::new(),
            });
            img_cursor += 1;
        }
    }

    // Split into chapters on H1/H2 (or fallback to ~15 pages / single chapter)
    let mut sections: Vec<(String, String)> = Vec::new();
    let mut cur_title = String::new();
    let mut cur_html = String::new();

    for block in blocks {
        match block.kind {
            BlockKind::Heading(level) => {
                if level <= 2 && !cur_html.is_empty() {
                    let t = if cur_title.is_empty() {
                        fallback_title.to_string()
                    } else {
                        cur_title.clone()
                    };
                    sections.push((t, std::mem::take(&mut cur_html)));
                }
                if level <= 2 {
                    cur_title = block.text.clone();
                }
                cur_html.push_str(&format!(
                    r#"<h{level} data-pdf-page="{}">{}</h{level}>"#,
                    block.page_number,
                    escape_html(&block.text)
                ));
            }
            BlockKind::Paragraph => {
                cur_html.push_str(&format!(
                    r#"<p data-pdf-page="{}">{}</p>"#,
                    block.page_number,
                    escape_html(&block.text)
                ));
            }
            BlockKind::Image { src, alt } => {
                cur_html.push_str(&format!(
                    r#"<img data-pdf-page="{}" src="{}" alt="{}"/>"#,
                    block.page_number,
                    escape_html(&src),
                    escape_html(&alt)
                ));
            }
        }
    }
    if !cur_html.is_empty() {
        let t = if cur_title.is_empty() {
            fallback_title.to_string()
        } else {
            cur_title
        };
        sections.push((t, cur_html));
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
        let (content_html, plain_text) = build_chapter_html_and_text(
            r#"<p data-pdf-page="1">No se pudo extraer texto de este PDF. Usa el botón “Original” para inspeccionar las páginas.</p>"#,
        );
        chapters.push(ParsedChapter {
            title: book_title.clone(),
            content_html,
            plain_text,
        });
    }

    ParsedBook {
        title: book_title,
        author: String::new(),
        cover_path: pdf_cover,
        chapters,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn span(text: &str, x: f32, y: f32, font_size: f32, is_bold: bool) -> TextSpan {
        TextSpan {
            text: text.to_string(),
            x,
            y,
            width: 0.0,
            height: font_size,
            font_size,
            is_bold,
        }
    }

    #[test]
    fn removes_repeated_headers_footers_and_page_numbers() {
        let mut pages = Vec::new();
        for p in 1..=4 {
            pages.push(ExtractedPage {
                page_number: p,
                width: 600.0,
                height: 800.0,
                spans: vec![
                    span("Mi Libro - Edición", 60.0, 770.0, 9.0, false),
                    span("Esta es una línea normal del cuerpo del libro.", 60.0, 500.0, 11.0, false),
                    span(&format!("{p}"), 290.0, 25.0, 9.0, false),
                ],
                images: vec![],
            });
        }

        let book = reflow_pages(&pages, "Test");
        let combined: String = book.chapters.iter().map(|c| c.plain_text.as_str()).collect();
        assert!(!combined.contains("Mi Libro - Edición"));
        assert!(combined.contains("línea normal del cuerpo"));
        assert!(!combined.ends_with('4'));
    }

    #[test]
    fn merges_hyphenated_words_and_detects_chapters_by_modal_font() {
        let pages = vec![ExtractedPage {
            page_number: 1,
            width: 600.0,
            height: 800.0,
            spans: vec![
                span("Capítulo Uno", 60.0, 700.0, 20.0, true),
                span("Una palab-", 60.0, 650.0, 11.0, false),
                span("ra dividida correctamente.", 60.0, 635.0, 11.0, false),
                span("Texto suficiente para que el tamaño modal sea once puntos.", 60.0, 610.0, 11.0, false),
                span("Capítulo Dos", 60.0, 500.0, 20.0, true),
                span("Segundo capítulo con más texto normal.", 60.0, 460.0, 11.0, false),
            ],
            images: vec![],
        }];

        let book = reflow_pages(&pages, "Fallback");
        assert_eq!(book.chapters.len(), 2);
        assert_eq!(book.chapters[0].title, "Capítulo Uno");
        assert!(book.chapters[0].plain_text.contains("Una palabra dividida correctamente."));
        assert!(book.chapters[0].content_html.contains(r#"data-pdf-page="1""#));
        assert_eq!(book.chapters[1].title, "Capítulo Dos");
    }

    #[test]
    fn reorders_two_column_academic_page() {
        let pages = vec![ExtractedPage {
            page_number: 1,
            width: 600.0,
            height: 800.0,
            spans: vec![
                span("Izq uno", 40.0, 600.0, 11.0, false),
                span("Der uno", 340.0, 600.0, 11.0, false),
                span("Izq dos", 40.0, 580.0, 11.0, false),
                span("Der dos", 340.0, 580.0, 11.0, false),
                span("Izq tres", 40.0, 560.0, 11.0, false),
                span("Der tres", 340.0, 560.0, 11.0, false),
                span("Izq cuatro", 40.0, 540.0, 11.0, false),
                span("Der cuatro", 340.0, 540.0, 11.0, false),
            ],
            images: vec![],
        }];

        let book = reflow_pages(&pages, "Paper");
        let text = &book.chapters[0].plain_text;
        let izq4 = text.find("Izq cuatro").unwrap();
        let der1 = text.find("Der uno").unwrap();
        assert!(izq4 < der1, "Left column must precede right column: {text}");
    }

    #[test]
    fn filters_repeated_logo_images_and_interleaves_by_y() {
        use crate::parsers::pdf::ExtractedImage;
        let logo = ExtractedImage {
            file_path: "file:///logo.jpg".into(),
            y: 760.0,
            alt: "Logo".into(),
            dedup_key: "oid:10_0".into(),
        };
        let fig = ExtractedImage {
            file_path: "file:///fig2.jpg".into(),
            y: 450.0,
            alt: "Figura 2".into(),
            dedup_key: "oid:99_0".into(),
        };
        let pages = vec![
            ExtractedPage {
                page_number: 1,
                width: 600.0,
                height: 800.0,
                spans: vec![span("Texto pagina uno suficientemente largo.", 60.0, 500.0, 11.0, false)],
                images: vec![logo.clone()],
            },
            ExtractedPage {
                page_number: 2,
                width: 600.0,
                height: 800.0,
                spans: vec![
                    span("Parrafo superior antes de la figura.", 60.0, 600.0, 11.0, false),
                    span("Parrafo inferior despues de la figura.", 60.0, 300.0, 11.0, false),
                ],
                images: vec![logo.clone(), fig],
            },
            ExtractedPage {
                page_number: 3,
                width: 600.0,
                height: 800.0,
                spans: vec![span("Texto pagina tres suficientemente largo.", 60.0, 500.0, 11.0, false)],
                images: vec![logo.clone()],
            },
            ExtractedPage {
                page_number: 4,
                width: 600.0,
                height: 800.0,
                spans: vec![span("Texto pagina cuatro suficientemente largo.", 60.0, 500.0, 11.0, false)],
                images: vec![logo],
            },
        ];

        let book = reflow_pages(&pages, "Libro");
        let html = &book.chapters[0].content_html;
        // Repeated logo must be stripped
        assert!(!html.contains("logo.jpg"), "Repeated logo should be filtered: {html}");
        // Figure must appear exactly once, strictly between upper and lower paragraph
        assert_eq!(html.matches("fig2.jpg").count(), 1);
        let pos_upper = html.find("Parrafo superior").unwrap();
        let pos_fig = html.find("fig2.jpg").unwrap();
        let pos_lower = html.find("Parrafo inferior").unwrap();
        assert!(pos_upper < pos_fig && pos_fig < pos_lower, "Image out of order: {html}");
    }
}
