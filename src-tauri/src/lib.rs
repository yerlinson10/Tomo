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
        ])
        .run(tauri::generate_context!())
        .expect("error while running Tomo application");
}
