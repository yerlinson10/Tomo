pub mod extractor;
pub mod reflow;

use crate::error::AppResult;
use crate::parsers::ParsedBook;
use std::path::Path;

#[derive(Debug, Clone)]
pub struct TextSpan {
    pub text: String,
    pub x: f32,
    pub y: f32, // PDF coordinates: typically 0 at bottom, increases upward
    pub width: f32,
    pub height: f32,
    pub font_size: f32,
    pub is_bold: bool,
}

#[derive(Debug, Clone)]
pub struct ExtractedImage {
    pub file_path: String,
    pub y: f32,
    pub alt: String,
    pub dedup_key: String,
}

#[derive(Debug, Clone)]
pub struct ExtractedPage {
    pub page_number: u32, // 1-indexed
    pub width: f32,
    pub height: f32,
    pub spans: Vec<TextSpan>,
    pub images: Vec<ExtractedImage>,
}

pub trait PdfExtractor {
    fn extract_pages(&self, file_path: &Path, assets_dir: &Path) -> AppResult<Vec<ExtractedPage>>;
}

pub fn parse_pdf_with_extractor<E: PdfExtractor>(
    extractor: &E,
    file_path: &Path,
    assets_dir: &Path,
    fallback_title: &str,
) -> AppResult<ParsedBook> {
    let pages = extractor.extract_pages(file_path, assets_dir)?;
    Ok(reflow::reflow_pages(&pages, fallback_title))
}

pub fn parse_pdf_file(
    file_path: &Path,
    assets_dir: &Path,
    fallback_title: &str,
) -> AppResult<ParsedBook> {
    let extractor = extractor::LopdfExtractor;
    parse_pdf_with_extractor(&extractor, file_path, assets_dir, fallback_title)
}
