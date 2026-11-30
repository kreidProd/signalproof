#![deny(clippy::cognitive_complexity)]

pub mod db;
pub mod models;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _database = db::AppDatabase::open_from_env().expect("failed to initialize SQLite WAL db");
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
