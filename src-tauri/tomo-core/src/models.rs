use crate::error::{AppError, AppResult};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum BookFormat {
    Epub,
    Txt,
    Md,
    Docx,
    Pdf,
}

impl BookFormat {
    pub fn as_str(&self) -> &'static str {
        match self {
            BookFormat::Epub => "epub",
            BookFormat::Txt => "txt",
            BookFormat::Md => "md",
            BookFormat::Docx => "docx",
            BookFormat::Pdf => "pdf",
        }
    }

    pub fn from_str_loose(s: &str) -> AppResult<Self> {
        match s.trim().trim_start_matches('.').to_ascii_lowercase().as_str() {
            "epub" => Ok(BookFormat::Epub),
            "txt" | "text" => Ok(BookFormat::Txt),
            "md" | "markdown" => Ok(BookFormat::Md),
            "docx" => Ok(BookFormat::Docx),
            "pdf" => Ok(BookFormat::Pdf),
            other => Err(AppError::UnsupportedFormat(other.to_string())),
        }
    }

    pub fn from_path(path: &Path) -> AppResult<Self> {
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .ok_or_else(|| AppError::UnsupportedFormat("missing extension".to_string()))?;
        Self::from_str_loose(ext)
    }

    /// Maps a MIME type to a book format. Generic types such as
    /// `application/octet-stream` or `application/zip` return `None` so the
    /// caller can inspect the file contents instead.
    pub fn from_mime(mime: &str) -> Option<Self> {
        let m = mime
            .split(';')
            .next()
            .unwrap_or(mime)
            .trim()
            .to_ascii_lowercase();
        match m.as_str() {
            "application/epub+zip" | "application/epub" => Some(Self::Epub),
            "application/pdf" | "application/x-pdf" => Some(Self::Pdf),
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document" => {
                Some(Self::Docx)
            }
            "text/markdown" | "text/x-markdown" => Some(Self::Md),
            "text/plain" => Some(Self::Txt),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookSummary {
    pub id: String,
    pub title: String,
    pub author: String,
    pub format: BookFormat,
    pub cover_path: Option<String>,
    pub file_path: String,
    pub total_chapters: i64,
    pub current_chapter: i64,
    pub current_offset: i64,
    pub progress: f64,
    pub is_favorite: bool,
    pub added_at: i64,
    pub last_read_at: Option<i64>,
    pub series: String,
    pub language: String,
    pub book_note: String,
    pub is_read: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookMetadataPatch {
    pub title: String,
    pub author: String,
    pub series: String,
    pub language: String,
    pub book_note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Collection {
    pub id: String,
    pub name: String,
    pub book_count: i64,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DictionarySense {
    pub pos: String,
    pub definition: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DictionaryEntry {
    pub word: String,
    pub language: String,
    pub source: String,
    pub senses: Vec<DictionarySense>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DictionaryPackStatus {
    pub id: String,
    pub label: String,
    pub installed: bool,
    pub entry_count: i64,
    pub downloaded_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChapterMeta {
    pub chapter_index: i64,
    pub title: String,
    pub char_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookDetail {
    pub book: BookSummary,
    pub toc: Vec<ChapterMeta>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChapterContent {
    pub book_id: String,
    pub chapter_index: i64,
    pub title: String,
    pub content_html: String,
    pub plain_text: String,
    pub bookmarks: Vec<Bookmark>,
    pub highlights: Vec<Highlight>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bookmark {
    pub id: String,
    pub book_id: String,
    pub chapter_index: i64,
    pub char_offset: i64,
    pub label: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Highlight {
    pub id: String,
    pub book_id: String,
    pub chapter_index: i64,
    pub start_offset: i64,
    pub end_offset: i64,
    pub selected_text: String,
    pub color: String,
    pub note: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookAnnotations {
    pub bookmarks: Vec<Bookmark>,
    pub highlights: Vec<Highlight>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub book_id: String,
    pub book_title: String,
    pub chapter_index: i64,
    pub chapter_title: String,
    pub snippet: String,
    pub match_offset: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteBook {
    pub source_id: String,
    pub title: String,
    pub author: String,
    pub cover_url: Option<String>,
    pub download_url: String,
    pub format: BookFormat,
    pub language: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub subjects: Vec<String>,
    #[serde(default)]
    pub download_count: Option<u64>,
    #[serde(default)]
    pub publish_year: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpdsCatalog {
    pub id: String,
    pub name: String,
    pub url: String,
    pub added_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpdsNavLink {
    pub title: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpdsFeedResult {
    pub title: String,
    pub books: Vec<RemoteBook>,
    pub nav_links: Vec<OpdsNavLink>,
    #[serde(default)]
    pub search_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GutendexSearchResult {
    pub results: Vec<RemoteBook>,
    pub has_next: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgressEvent {
    pub download_id: String,
    pub title: String,
    pub stage: String, // "downloading" | "processing" | "ready" | "error"
    pub bytes_downloaded: u64,
    pub total_bytes: Option<u64>,
    pub book_id: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsVoiceStatus {
    pub id: String,
    pub label: String,
    pub language: String,
    pub quality: String,
    pub size_mb: u32,
    pub installed: bool,
    #[serde(default)]
    pub engine: String,
    pub model_path: Option<String>,
    pub tokens_path: Option<String>,
    pub data_dir: Option<String>,
    #[serde(default)]
    pub voices_path: Option<String>,
    #[serde(default)]
    pub speaker_id: Option<i32>,
    #[serde(default)]
    pub kokoro_lang: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OnlineTtsVoice {
    pub id: String,
    pub label: String,
    pub language: String,
    pub gender: String,
    pub region: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChapterAudioInfo {
    pub book_id: String,
    pub chapter_index: i64,
    pub file_path: String,
    pub voice_id: String,
    pub voice_label: String,
    pub rate: f32,
    pub size_bytes: u64,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChapterAudioProgressEvent {
    pub book_id: String,
    pub chapter_index: i64,
    pub current_chunk: usize,
    pub total_chunks: usize,
    pub stage: String, // "generating" | "ready" | "error"
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsVoiceDownloadEvent {
    pub voice_id: String,
    pub stage: String, // "downloading" | "extracting" | "ready" | "error"
    pub bytes_downloaded: u64,
    pub total_bytes: Option<u64>,
    pub error: Option<String>,
}

#[derive(Debug, Clone)]
pub struct AppPaths {
    pub root: PathBuf,
    pub db_path: PathBuf,
    pub books_dir: PathBuf,
    pub assets_dir: PathBuf,
    pub pdf_cache_dir: PathBuf,
    pub dictionaries_dir: PathBuf,
    pub voices_dir: PathBuf,
}

impl AppPaths {
    pub fn from_root(root: PathBuf) -> Self {
        let db_path = root.join("tomo.db");
        let books_dir = root.join("books");
        let assets_dir = root.join("assets");
        let pdf_cache_dir = root.join("cache").join("pdf_pages");
        let dictionaries_dir = root.join("dictionaries");
        let voices_dir = root.join("voices");
        Self {
            root,
            db_path,
            books_dir,
            assets_dir,
            pdf_cache_dir,
            dictionaries_dir,
            voices_dir,
        }
    }

    pub fn ensure_dirs(&self) -> AppResult<()> {
        std::fs::create_dir_all(&self.root)?;
        std::fs::create_dir_all(&self.books_dir)?;
        std::fs::create_dir_all(&self.assets_dir)?;
        std::fs::create_dir_all(&self.pdf_cache_dir)?;
        std::fs::create_dir_all(&self.dictionaries_dir)?;
        std::fs::create_dir_all(&self.voices_dir)?;
        Ok(())
    }

    pub fn book_assets_dir(&self, book_id: &str) -> PathBuf {
        self.assets_dir.join(book_id)
    }

    pub fn book_pdf_cache_dir(&self, book_id: &str) -> PathBuf {
        self.pdf_cache_dir.join(book_id)
    }

    pub fn voice_dir(&self, voice_id: &str) -> PathBuf {
        self.voices_dir.join(voice_id)
    }
}

pub fn now_unix_ms() -> i64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}
