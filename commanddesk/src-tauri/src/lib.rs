#![deny(clippy::cognitive_complexity)]

pub mod api;
pub mod commands;
pub mod db;
pub mod import;
pub mod mcp;
pub mod models;
pub mod monte_carlo;
pub mod passkey_auth;
pub mod reboot_audit;
pub mod reboot_intel;
pub mod reboot_ml;
pub mod reboot_ops;
pub mod reboot_profile;
pub mod reboot_sop;
pub mod reboot_vps;
pub mod webhooks;
pub mod repo;
pub mod telemetry;
pub mod triage;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let database = db::AppDatabase::open_from_env().expect("failed to initialize SQLite WAL db");
    let api_db = database.clone();
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .manage(database)
        .setup(move |_app| {
            let port = api::resolve_port();
            tauri::async_runtime::spawn(async move {
                let _ = api::serve(api_db, port).await;
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_bootstrap,
            commands::list_projects,
            commands::save_project,
            commands::list_milestones,
            commands::save_milestone,
            commands::list_labels,
            commands::list_issues,
            commands::get_issue,
            commands::save_issue,
            commands::add_comment,
            commands::auto_triage_user_input,
            commands::list_agent_runs,
            commands::log_agent_run,
            commands::get_telemetry,
            commands::update_killswitches,
            commands::import_linear_bundle,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
