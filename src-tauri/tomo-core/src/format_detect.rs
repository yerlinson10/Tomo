use crate::error::{AppError, AppResult};
use crate::models::BookFormat;
use std::fs::File;
use std::io::Read;
use std::path::Path;
use zip::ZipArchive;

/// Resolves a book format from optional filename/MIME hints and, if needed,
/// from the staged file contents.
pub fn detect_book_format(
    path: &Path,
    file_name: Option<&str>,
    mime: Option<&str>,
) -> AppResult<BookFormat> {
    if let Some(name) = file_name {
        if let Ok(fmt) = BookFormat::from_path(Path::new(name)) {
            return Ok(fmt);
        }
    }
    if let Some(fmt) = mime.and_then(BookFormat::from_mime) {
        // text/plain is ambiguous for Markdown; prefer content/name when possible.
        if fmt != BookFormat::Txt {
            return Ok(fmt);
        }
        if let Some(name) = file_name {
            if let Ok(named) = BookFormat::from_path(Path::new(name)) {
                return Ok(named);
            }
        }
    }
    detect_book_format_from_file(path)
}

pub fn detect_book_format_from_file(path: &Path) -> AppResult<BookFormat> {
    let mut file = File::open(path)?;
    let mut header = [0u8; 1024];
    let n = file.read(&mut header)?;
    let header = &header[..n];

    if looks_like_pdf(header) {
        return Ok(BookFormat::Pdf);
    }
    if header.starts_with(b"PK") {
        if let Some(fmt) = detect_zip_book_format(path)? {
            return Ok(fmt);
        }
        return Err(AppError::UnsupportedFormat(
            "El archivo ZIP no es un EPUB ni un DOCX".into(),
        ));
    }
    if looks_like_text(header) {
        return Ok(BookFormat::Txt);
    }
    Err(AppError::UnsupportedFormat(
        "No se pudo determinar el formato del archivo. Usa EPUB, PDF, DOCX, TXT o MD.".into(),
    ))
}

fn looks_like_pdf(bytes: &[u8]) -> bool {
    bytes.windows(4).any(|w| w == b"%PDF")
}

fn looks_like_text(bytes: &[u8]) -> bool {
    if bytes.is_empty() {
        return true;
    }
    if bytes.contains(&0) {
        return false;
    }
    std::str::from_utf8(bytes).is_ok()
        || bytes
            .iter()
            .filter(|b| **b < 0x09 || (**b > 0x0d && **b < 0x20))
            .count()
            * 10
            < bytes.len()
}

fn detect_zip_book_format(path: &Path) -> AppResult<Option<BookFormat>> {
    let file = File::open(path)?;
    let mut archive = ZipArchive::new(file)?;
    let mut has_epub_container = false;
    let mut has_docx_document = false;
    let mut has_epub_mimetype = false;

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i)?;
        let name = entry.name().replace('\\', "/").to_ascii_lowercase();
        if name == "meta-inf/container.xml" {
            has_epub_container = true;
        }
        if name == "word/document.xml" {
            has_docx_document = true;
        }
        if name == "mimetype" {
            let mut mime = String::new();
            let _ = entry.read_to_string(&mut mime);
            if mime.to_ascii_lowercase().contains("epub") {
                has_epub_mimetype = true;
            }
        }
    }

    if has_epub_container || has_epub_mimetype {
        Ok(Some(BookFormat::Epub))
    } else if has_docx_document {
        Ok(Some(BookFormat::Docx))
    } else {
        Ok(None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    fn write_bytes(path: &Path, bytes: &[u8]) {
        std::fs::write(path, bytes).unwrap();
    }

    fn write_zip(path: &Path, files: &[(&str, &[u8])]) {
        let file = File::create(path).unwrap();
        let mut zip = ZipWriter::new(file);
        let opts = SimpleFileOptions::default();
        for (name, contents) in files {
            zip.start_file(*name, opts).unwrap();
            zip.write_all(contents).unwrap();
        }
        zip.finish().unwrap();
    }

    #[test]
    fn detects_pdf_epub_docx_and_txt_from_contents() {
        let dir = tempfile::tempdir().unwrap();

        let pdf = dir.path().join("book.bin");
        write_bytes(&pdf, b"%PDF-1.4\n%...");
        assert_eq!(detect_book_format_from_file(&pdf).unwrap(), BookFormat::Pdf);

        let epub = dir.path().join("book.bin");
        write_zip(
            &epub,
            &[
                ("mimetype", b"application/epub+zip"),
                ("META-INF/container.xml", b"<container/>"),
            ],
        );
        assert_eq!(detect_book_format_from_file(&epub).unwrap(), BookFormat::Epub);

        let docx = dir.path().join("doc.bin");
        write_zip(&docx, &[("word/document.xml", b"<w:document/>")]);
        assert_eq!(detect_book_format_from_file(&docx).unwrap(), BookFormat::Docx);

        let txt = dir.path().join("notes.bin");
        write_bytes(&txt, "Hola mundo".as_bytes());
        assert_eq!(detect_book_format_from_file(&txt).unwrap(), BookFormat::Txt);
    }

    #[test]
    fn prefers_filename_and_mime_hints() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("mystery");
        write_bytes(&path, b"contenido");

        assert_eq!(
            detect_book_format(&path, Some("capitulo.md"), None).unwrap(),
            BookFormat::Md
        );
        assert_eq!(
            detect_book_format(&path, None, Some("application/pdf")).unwrap(),
            BookFormat::Pdf
        );
        assert_eq!(
            detect_book_format(&path, None, Some("text/plain")).unwrap(),
            BookFormat::Txt
        );
    }

    #[test]
    fn rejects_unknown_binary() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("blob.bin");
        write_bytes(&path, &[0, 1, 2, 3, 4, 0, 9]);
        assert!(detect_book_format_from_file(&path).is_err());
    }
}
