use lopdf::content::{Content, Operation};
use lopdf::{dictionary, Document, Object, Stream};
use std::fs::File;
use std::io::Write;
use std::path::Path;
use tomo_core::db::annotations::{
    add_bookmark, add_highlight, delete_bookmark, delete_highlight, list_book_annotations,
    update_highlight,
};
use tomo_core::db::books::{
    delete_book, get_book, list_books, toggle_favorite, update_reading_progress,
};
use tomo_core::db::catalogs::{add_catalog, delete_catalog, list_catalogs};
use tomo_core::db::chapters::{get_chapter_content, get_toc};
use tomo_core::db::search::{search_in_book, search_library};
use tomo_core::db::Database;
use tomo_core::importer::{commit_parsed_book, parse_staged_file};
use tomo_core::models::{AppPaths, BookFormat};
use tomo_core::parsers::pdf::extractor::render_pdf_page_cached;
use tomo_core::remote::opds::parse_opds_1_atom;
use zip::write::SimpleFileOptions;
use zip::ZipWriter;

fn write_test_epub(path: &Path) {
    let file = File::create(path).unwrap();
    let mut z = ZipWriter::new(file);
    let opts = SimpleFileOptions::default();

    z.start_file("META-INF/container.xml", opts).unwrap();
    z.write_all(
        br#"<?xml version="1.0"?>
        <container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
          <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
        </container>"#,
    )
    .unwrap();
    z.start_file("OEBPS/content.opf", opts).unwrap();
    z.write_all(
        br#"<?xml version="1.0"?>
        <package xmlns="http://www.idpf.org/2007/opf" version="2.0">
          <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
            <dc:title>Novela E2E</dc:title>
            <dc:creator>Autora Test</dc:creator>
            <meta name="cover" content="cov"/>
          </metadata>
          <manifest>
            <item id="cov" href="img/cover.png" media-type="image/png"/>
            <item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/>
            <item id="c2" href="c2.xhtml" media-type="application/xhtml+xml"/>
          </manifest>
          <spine><itemref idref="c1"/><itemref idref="c2"/></spine>
        </package>"#,
    )
    .unwrap();
    z.start_file("OEBPS/img/cover.png", opts).unwrap();
    z.write_all(&[137, 80, 78, 71, 13, 10, 26, 10]).unwrap();
    z.start_file("OEBPS/c1.xhtml", opts).unwrap();
    z.write_all(
        r#"<html><body><h1>Prólogo</h1><p>Una canción sobre <em>estrellas</em> y código &lt;script&gt;.</p><img src="img/cover.png" alt="cover"/></body></html>"#.as_bytes(),
    )
    .unwrap();
    z.start_file("OEBPS/c2.xhtml", opts).unwrap();
    z.write_all(r#"<html><body><h1>Desenlace</h1><p>El regreso al puerto.</p></body></html>"#.as_bytes())
        .unwrap();
    z.finish().unwrap();
}

fn write_test_docx(path: &Path) {
    let file = File::create(path).unwrap();
    let mut z = ZipWriter::new(file);
    let opts = SimpleFileOptions::default();
    z.start_file("word/document.xml", opts).unwrap();
    z.write_all(
        r#"<?xml version="1.0" encoding="UTF-8"?>
        <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
          <w:body>
            <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Ensayo DOCX</w:t></w:r></w:p>
            <w:p><w:r><w:t>Contenido verificado en documento Word.</w:t></w:r></w:p>
          </w:body>
        </w:document>"#
            .as_bytes(),
    )
    .unwrap();
    z.finish().unwrap();
}

fn write_test_pdf(path: &Path) {
    let mut doc = Document::with_version("1.5");
    let pages_id = doc.new_object_id();
    let font_id = doc.add_object(dictionary! {
        "Type" => "Font",
        "Subtype" => "Type1",
        "BaseFont" => "Helvetica",
    });
    let img_id = doc.add_object(Stream::new(
        dictionary! {
            "Type" => "XObject",
            "Subtype" => "Image",
            "Filter" => "DCTDecode",
            "Width" => 120,
            "Height" => 90,
        },
        vec![0xFF, 0xD8, 0xFF, 0xD9],
    ));
    let shared_res = doc.add_object(dictionary! {
        "Font" => dictionary! { "F1" => font_id },
        "XObject" => dictionary! { "Im1" => img_id },
    });

    let p1 = Content {
        operations: vec![
            Operation::new("BT", vec![]),
            Operation::new("Tf", vec!["F1".into(), 18.into()]),
            Operation::new("Td", vec![60.into(), 720.into()]),
            Operation::new("Tj", vec![Object::string_literal("Guia PDF")]),
            Operation::new("Tf", vec!["F1".into(), 11.into()]),
            Operation::new("Td", vec![0.into(), (-40).into()]),
            Operation::new("Tj", vec![Object::string_literal("Primera hoja sin imagen con texto real.")]),
            Operation::new("ET", vec![]),
        ],
    };
    let p2 = Content {
        operations: vec![
            Operation::new("BT", vec![]),
            Operation::new("Tf", vec!["F1".into(), 11.into()]),
            Operation::new("Td", vec![60.into(), 700.into()]),
            Operation::new("Tj", vec![Object::string_literal("Antes de la grafica.")]),
            Operation::new("ET", vec![]),
            Operation::new("q", vec![]),
            Operation::new("cm", vec![220.into(), 0.into(), 0.into(), 160.into(), 60.into(), 420.into()]),
            Operation::new("Do", vec!["Im1".into()]),
            Operation::new("Q", vec![]),
            Operation::new("BT", vec![]),
            Operation::new("Tf", vec!["F1".into(), 11.into()]),
            Operation::new("Td", vec![60.into(), 220.into()]),
            Operation::new("Tj", vec![Object::string_literal("Despues de la grafica.")]),
            Operation::new("ET", vec![]),
        ],
    };
    let c1 = doc.add_object(Stream::new(dictionary! {}, p1.encode().unwrap()));
    let c2 = doc.add_object(Stream::new(dictionary! {}, p2.encode().unwrap()));
    let pid1 = doc.add_object(dictionary! {
        "Type" => "Page", "Parent" => pages_id, "Contents" => c1,
        "Resources" => shared_res, "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
    });
    let pid2 = doc.add_object(dictionary! {
        "Type" => "Page", "Parent" => pages_id, "Contents" => c2,
        "Resources" => shared_res, "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
    });
    doc.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Kids" => vec![pid1.into(), pid2.into()],
            "Count" => 2,
        }),
    );
    let catalog_id = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages_id });
    doc.trailer.set("Root", catalog_id);
    doc.save(path).unwrap();
}

#[test]
fn full_end_to_end_pipeline_all_formats_persistence_fts_annotations_and_cleanup() {
    let dir = tempfile::tempdir().unwrap();
    let paths = AppPaths::from_root(dir.path().join("tomo_data"));
    paths.ensure_dirs().unwrap();

    // Open real on-disk WAL SQLite database
    let mut db = Database::open(&paths.db_path).unwrap();

    // Stage all 5 supported formats
    let epub_path = paths.books_dir.join("b_epub.epub");
    let docx_path = paths.books_dir.join("b_docx.docx");
    let pdf_path = paths.books_dir.join("b_pdf.pdf");
    let txt_path = paths.books_dir.join("b_txt.txt");
    let md_path = paths.books_dir.join("b_md.md");

    write_test_epub(&epub_path);
    write_test_docx(&docx_path);
    write_test_pdf(&pdf_path);
    std::fs::write(&txt_path, "Capítulo 1\nTexto plano en archivo TXT.").unwrap();
    std::fs::write(&md_path, "# Libro MD\n\nPárrafo con **énfasis**.").unwrap();

    let cases = [
        ("b_epub", epub_path.as_path(), BookFormat::Epub, "EPUB"),
        ("b_docx", docx_path.as_path(), BookFormat::Docx, "DOCX"),
        ("b_pdf", pdf_path.as_path(), BookFormat::Pdf, "PDF"),
        ("b_txt", txt_path.as_path(), BookFormat::Txt, "TXT"),
        ("b_md", md_path.as_path(), BookFormat::Md, "MD"),
    ];

    for (id, path, fmt, title) in cases {
        // Two-phase lock-free import: parse first, commit second
        let parsed = parse_staged_file(&paths, id, path, fmt, Some(title)).unwrap();
        let summary = commit_parsed_book(&mut db, id, path, fmt, &parsed).unwrap();
        assert!(summary.total_chapters >= 1, "format {:?} had 0 chapters", fmt);
    }

    assert_eq!(list_books(&db, false).unwrap().len(), 5);

    // Verify EPUB chapters, image URL (file://), and sanitized HTML
    let epub_toc = get_toc(&db, "b_epub").unwrap();
    assert_eq!(epub_toc.len(), 2);
    let epub_ch0 = get_chapter_content(&db, "b_epub", 0).unwrap();
    assert!(epub_ch0.content_html.contains("file://"));
    assert!(epub_ch0.plain_text.contains("estrellas"));

    // Verify PDF image appears once in exact Y order + original page SVG render works
    let pdf_ch0 = get_chapter_content(&db, "b_pdf", 0).unwrap();
    assert_eq!(pdf_ch0.content_html.matches("<img").count(), 1);
    let p_before = pdf_ch0.content_html.find("Antes de la grafica").unwrap();
    let p_img = pdf_ch0.content_html.find("<img").unwrap();
    let p_after = pdf_ch0.content_html.find("Despues de la grafica").unwrap();
    assert!(p_before < p_img && p_img < p_after);

    let svg_path = render_pdf_page_cached(&pdf_path, &paths.book_pdf_cache_dir("b_pdf"), 1, 900).unwrap();
    assert!(std::fs::read_to_string(&svg_path).unwrap().contains("Guia PDF"));

    // Verify FTS5 accent-insensitive search & safe non-HTML snippet delimiters
    let hits = search_in_book(&db, "b_epub", "cancion", 10).unwrap();
    assert_eq!(hits.len(), 1);
    assert!(hits[0].snippet.contains('\u{0001}'));
    assert!(!hits[0].snippet.contains("<mark>"));

    let global_hits = search_library(&db, "Word", 10).unwrap();
    assert_eq!(global_hits.len(), 1);
    assert_eq!(global_hits[0].book_id, "b_docx");

    // Verify bookmarks, highlights, favorite, and progress persistence across DB reopen
    let bm = add_bookmark(&db, "b_epub", 1, 5, "Puerto").unwrap();
    let hl = add_highlight(&db, "b_epub", 0, 4, 11, "canción", "yellow", "buena frase").unwrap();
    let hl2 = update_highlight(&db, &hl.id, "blue", "nota editada").unwrap();
    assert_eq!(hl2.color, "blue");
    assert!(toggle_favorite(&db, "b_epub").unwrap());
    update_reading_progress(&db, "b_epub", 1, 10, 0.82).unwrap();

    // Reopen DB from disk to verify real WAL persistence
    drop(db);
    let mut db = Database::open(&paths.db_path).unwrap();
    let persisted = get_book(&db, "b_epub").unwrap();
    assert!(persisted.is_favorite);
    assert_eq!(persisted.current_chapter, 1);
    assert_eq!(persisted.current_offset, 10);
    let anns = list_book_annotations(&db, "b_epub").unwrap();
    assert_eq!(anns.bookmarks.len(), 1);
    assert_eq!(anns.highlights.len(), 1);

    // Cleanup annotations & book deletion cascades cleanly
    delete_bookmark(&db, &bm.id).unwrap();
    delete_highlight(&db, &hl.id).unwrap();
    delete_book(&mut db, "b_epub").unwrap();
    assert_eq!(list_books(&db, false).unwrap().len(), 4);
    assert!(search_in_book(&db, "b_epub", "cancion", 10).unwrap().is_empty());

    // OPDS catalog CRUD + OPDS 1.2 summary extraction
    let cat = add_catalog(&db, "Demo", "https://example.org/opds").unwrap();
    assert_eq!(list_catalogs(&db).unwrap().len(), 1);
    delete_catalog(&db, &cat.id).unwrap();
    let feed = parse_opds_1_atom(
        r#"<feed xmlns="http://www.w3.org/2005/Atom">
          <title>Feed</title>
          <entry>
            <id>1</id><title>Libro</title><author><name>A</name></author>
            <summary>Sinopsis de prueba</summary>
            <link rel="http://opds-spec.org/acquisition" type="application/epub+zip" href="/a.epub"/>
          </entry>
        </feed>"#,
        "https://example.org/feed.xml",
    )
    .unwrap();
    assert_eq!(feed.books[0].description.as_deref(), Some("Sinopsis de prueba"));
}
