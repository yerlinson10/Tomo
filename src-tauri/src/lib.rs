mod android_content;
mod android_update;
mod commands;

use std::sync::Mutex;
use tauri::Manager;
use tomo_core::db::Database;
use tomo_core::models::AppPaths;

pub struct AppState {
    pub db: Mutex<Database>,
    pub paths: AppPaths,
    pub pending_external_uri: Mutex<Option<String>>,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("Failed to resolve app_data_dir: {e}"))?;
            let paths = AppPaths::from_root(app_data_dir);
            paths
                .ensure_dirs()
                .map_err(|e| format!("Failed to initialize app dirs: {e}"))?;
            let db = Database::open(&paths.db_path)
                .map_err(|e| format!("Failed to open SQLite database: {e}"))?;

            app.manage(AppState {
                db: Mutex::new(db),
                paths,
                pending_external_uri: Mutex::new(None),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::library::list_books,
            commands::library::get_book_detail,
            commands::library::import_book_from_uri,
            commands::library::start_import_book,
            commands::library::toggle_favorite,
            commands::library::delete_book,
            commands::library::delete_books,
            commands::library::update_book_metadata,
            commands::library::set_book_read,
            commands::library::set_books_read,
            commands::library::update_book_cover,
            commands::library::list_collections,
            commands::library::create_collection,
            commands::library::rename_collection,
            commands::library::delete_collection,
            commands::library::list_collection_books,
            commands::library::add_books_to_collection,
            commands::library::remove_books_from_collection,
            commands::library::list_book_collection_ids,
            commands::dictionary::list_dictionary_packs,
            commands::dictionary::lookup_dictionary,
            commands::dictionary::download_dictionary_pack,
            commands::dictionary::delete_dictionary_pack,
            commands::system::open_external_url,
            commands::reader::get_chapter,
            commands::reader::update_reading_progress,
            commands::reader::render_pdf_page,
            commands::annotations::list_book_annotations,
            commands::annotations::add_bookmark,
            commands::annotations::delete_bookmark,
            commands::annotations::add_highlight,
            commands::annotations::update_highlight,
            commands::annotations::delete_highlight,
            commands::search::search_in_book,
            commands::search::search_library,
            commands::remote::search_gutendex,
            commands::remote::search_openlibrary,
            commands::remote::search_remote_books,
            commands::remote::list_opds_catalogs,
            commands::remote::add_opds_catalog,
            commands::remote::delete_opds_catalog,
            commands::remote::fetch_opds_feed,
            commands::remote::download_remote_book,
            commands::remote::consume_pending_external_file,
            commands::tts::list_tts_voices,
            commands::tts::list_online_tts_voices,
            commands::tts::download_tts_voice,
            commands::tts::delete_tts_voice,
            commands::tts::synthesize_tts_audio,
            commands::tts::synthesize_online_tts_audio,
            commands::tts::get_chapter_audio_status,
            commands::tts::list_book_audio_chapters,
            commands::tts::delete_chapter_audio,
            commands::tts::generate_chapter_audio,
            commands::update::get_app_version,
            commands::update::check_for_update,
            commands::update::download_update,
            commands::update::can_install_packages,
            commands::update::request_install_permission,
            commands::update::install_update,
            commands::update::get_cached_update,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Tomo application");
}
