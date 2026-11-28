mod auth;
mod commands;
mod minecraft;
mod settings;

use std::sync::Arc;
use tauri::Manager;
use tokio::sync::Mutex;

pub struct AppState {
    pub account: Mutex<Option<auth::Account>>,
    pub client: reqwest::Client,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let client = reqwest::Client::builder()
                .user_agent("McLauncher/0.1 (+tauri)")
                .build()
                .expect("не удалось создать HTTP-клиент");

            let stored = settings::load();
            let saved_name = stored.account_name.trim().to_string();
            let account = if saved_name.is_empty() {
                None
            } else {
                Some(auth::Account::offline(&saved_name))
            };

            app.manage(Arc::new(AppState {
                account: Mutex::new(account),
                client,
            }));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::fetch_versions,
            commands::bootstrap_report,
            commands::launch_game,
            commands::get_account,
            commands::set_offline_account,
            commands::detect_java,
            commands::install_loader,
            commands::catalog_search,
            commands::catalog_install,
            commands::get_settings,
            commands::save_settings,
            commands::logout,
            commands::open_url,
            commands::open_instance_dir,
            commands::local_versions,
        ])
        .run(tauri::generate_context!())
        .expect("ошибка запуска приложения");
}
