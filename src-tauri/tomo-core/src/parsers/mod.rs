pub mod docx;
pub mod epub;
pub mod markdown;
pub mod pdf;
pub mod sanitize;
pub mod txt;

use crate::error::AppResult;
use crate::models::BookFormat;
use std::path::Path;

#[derive(Debug, Clone)]
pub struct ParsedChapter {
    pub title: String,
    pub content_html: String,
    pub plain_text: String,
}

#[derive(Debug, Clone)]
pub struct ParsedBook {
    pub title: String,
    pub author: String,
    pub cover_path: Option<String>,
    pub chapters: Vec<ParsedChapter>,
}

pub fn parse_book(
    file_path: &Path,
    format: BookFormat,
    assets_dir: &Path,
    fallback_title: &str,
) -> AppResult<ParsedBook> {
    std::fs::create_dir_all(assets_dir)?;
    match format {
        BookFormat::Txt => txt::parse_txt_file(file_path, fallback_title),
        BookFormat::Md => markdown::parse_markdown_file(file_path, fallback_title),
        BookFormat::Epub => epub::parse_epub_file(file_path, assets_dir, fallback_title),
        BookFormat::Docx => docx::parse_docx_file(file_path, assets_dir, fallback_title),
        BookFormat::Pdf => pdf::parse_pdf_file(file_path, assets_dir, fallback_title),
    }
}

pub(crate) fn fallback_title_from_filename(name: &str) -> String {
    let trimmed = Path::new(name)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(name)
        .replace(['_', '-'], " ")
        .trim()
        .to_string();
    if trimmed.is_empty() {
        "Sin título".to_string()
    } else {
        trimmed
    }
}

/// Converts a local filesystem path into a `file://` URL with forward slashes
/// so HTML sanitizers (`ammonia`) do not treat Windows drive letters (`C:\`)
/// as disallowed URL schemes.
pub(crate) fn local_path_to_file_url(path: &Path) -> String {
    let normalized = path.to_string_lossy().replace('\\', "/");
    if normalized.starts_with('/') {
        format!("file://{normalized}")
    } else {
        format!("file:///{normalized}")
    }
}
