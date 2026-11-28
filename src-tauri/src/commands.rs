use std::sync::Arc;

use serde::Serialize;
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use crate::auth::Account;
use crate::minecraft::{java, launch, loaders, manifest, modrinth, mods, paths};
use crate::settings as app_settings;
use crate::settings::Settings;
use crate::AppState;

#[tauri::command]
pub async fn fetch_versions(
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<manifest::VersionSummary>, String> {
    manifest::fetch_versions(&state.client)
        .await
        .map_err(|error| format!("{error:#}"))
}

#[tauri::command]
pub async fn launch_game(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    version_id: String,
    max_memory_mb: u32,
    java_path: Option<String>,
    loader: Option<String>,
    mc_version: Option<String>,
) -> Result<(), String> {
    let account = {
        let guard = state.account.lock().await;
        guard.clone()
    }
    .unwrap_or_else(|| Account::offline("Player"));

    let stored = app_settings::load();
    let memory = if max_memory_mb == 0 {
        stored.memory_mb
    } else {
        max_memory_mb
    };
    let extra_jvm_args = stored
        .jvm_args
        .split_whitespace()
        .map(str::to_string)
        .collect();
    let java_path = java_path.or_else(|| {
        let custom = stored.java_path.trim();
        if custom.is_empty() {
            None
        } else {
            Some(custom.to_string())
        }
    });

    if let (Some(loader), Some(mc)) = (loader.as_deref(), mc_version.as_deref()) {
        match tokio::time::timeout(
            std::time::Duration::from_secs(6),
            mods::ensure_badge_mod(&app, &state.client, &version_id, mc, loader),
        )
        .await
        {
            Ok(Ok(_)) => {}
            Ok(Err(error)) => eprintln!("мод не установлен: {error:#}"),
            Err(_) => eprintln!("мод: таймаут, запускаю без него"),
        }
    }

    {
        let api_url = if stored.api_url.trim().is_empty() {
            app_settings::DEFAULT_API_URL.to_string()
        } else {
            stored.api_url.trim().to_string()
        };
        let client = state.client.clone();
        let endpoint = format!("{}/register", api_url.trim_end_matches('/'));
        let payload = serde_json::json!({
            "uuid": account.uuid(),
            "name": account.name()
        });
        tokio::spawn(async move {
            let _ = client
                .post(endpoint)
                .json(&payload)
                .timeout(std::time::Duration::from_secs(5))
                .send()
                .await;
        });
    }

    let result = launch::prepare_and_launch(
        &app,
        &state.client,
        launch::LaunchOptions {
            version_id,
            account,
            max_memory_mb: memory.clamp(512, 32768),
            java_path,
            extra_jvm_args,
        },
    )
    .await;

    if let Err(error) = &result {
        let message = format!("{error:#}");
        let _ = tokio::fs::create_dir_all(paths::root()).await;
        let _ = tokio::fs::write(paths::root().join("launcher.log"), &message).await;
        return Err(message);
    }

    Ok(())
}

#[tauri::command]
pub async fn get_account(state: State<'_, Arc<AppState>>) -> Result<Option<Account>, String> {
    Ok(state.account.lock().await.clone())
}

#[tauri::command]
pub async fn set_offline_account(
    state: State<'_, Arc<AppState>>,
    name: String,
) -> Result<Account, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Введите ник".to_string());
    }
    if trimmed.chars().count() > 16 {
        return Err("Ник длиннее 16 символов".to_string());
    }
    let account = Account::offline(trimmed);
    *state.account.lock().await = Some(account.clone());

    let mut stored = app_settings::load();
    stored.account_name = account.name().to_string();
    let _ = app_settings::save(&stored);

    Ok(account)
}

#[tauri::command]
pub async fn logout(state: State<'_, Arc<AppState>>) -> Result<(), String> {
    *state.account.lock().await = None;

    let mut stored = app_settings::load();
    if !stored.account_name.is_empty() {
        stored.account_name.clear();
        let _ = app_settings::save(&stored);
    }

    Ok(())
}

#[tauri::command]
pub async fn detect_java() -> Result<Option<java::JavaInfo>, String> {
    Ok(java::describe())
}

#[derive(Debug, Serialize)]
pub struct BootstrapReport {
    pub java: Option<java::JavaInfo>,
    pub network: bool,
    pub data_dir: bool,
}

#[tauri::command]
pub async fn bootstrap_report(
    state: State<'_, Arc<AppState>>,
) -> Result<BootstrapReport, String> {
    let network = state
        .client
        .get(manifest::VERSION_MANIFEST_URL)
        .timeout(std::time::Duration::from_secs(6))
        .send()
        .await
        .map(|response| response.status().is_success())
        .unwrap_or(false);

    let data_dir = std::fs::create_dir_all(paths::root()).is_ok();

    Ok(BootstrapReport {
        java: java::describe(),
        network,
        data_dir,
    })
}

#[tauri::command]
pub async fn install_loader(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    loader: String,
    mc_version: String,
) -> Result<String, String> {
    let stored = app_settings::load();
    let java_bin = if !stored.java_path.trim().is_empty() {
        stored.java_path.trim().to_string()
    } else if let Some(found) = java::system_java() {
        found.path
    } else {
        java::ensure_java(&app, &state.client, Some(17), None)
            .await
            .map_err(|error| format!("{error:#}"))?
    };

    loaders::install(&app, &state.client, &loader, &mc_version, &java_bin)
        .await
        .map_err(|error| format!("{error:#}"))
}

#[tauri::command]
pub async fn catalog_search(
    state: State<'_, Arc<AppState>>,
    query: String,
    kind: String,
    game_version: String,
    loader: Option<String>,
    offset: Option<u32>,
) -> Result<Vec<modrinth::CatalogHit>, String> {
    modrinth::search(
        &state.client,
        &query,
        &kind,
        &game_version,
        loader.as_deref(),
        offset.unwrap_or(0),
    )
    .await
    .map_err(|error| format!("{error:#}"))
}

#[tauri::command]
pub async fn catalog_install(
    state: State<'_, Arc<AppState>>,
    project_id: String,
    kind: String,
    game_version: String,
    loader: Option<String>,
    instance_id: String,
) -> Result<String, String> {
    modrinth::install(
        &state.client,
        &project_id,
        &kind,
        &game_version,
        loader.as_deref(),
        &instance_id,
    )
    .await
    .map_err(|error| format!("{error:#}"))
}

#[tauri::command]
pub async fn get_settings() -> Result<Settings, String> {
    Ok(app_settings::load())
}

#[tauri::command]
pub async fn save_settings(settings: Settings) -> Result<Settings, String> {
    app_settings::save(&settings).map_err(|error| format!("{error:#}"))?;
    Ok(settings)
}

#[tauri::command]
pub async fn open_url(app: AppHandle, url: String) -> Result<(), String> {
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn open_instance_dir(
    app: AppHandle,
    version_id: Option<String>,
) -> Result<(), String> {
    let dir = match version_id {
        Some(id) if !id.trim().is_empty() => {
            let path = paths::instance_dir(&id);
            tokio::fs::create_dir_all(&path).await.map_err(|e| e.to_string())?;
            path
        }
        _ => {
            let path = paths::root();
            tokio::fs::create_dir_all(&path).await.map_err(|e| e.to_string())?;
            path
        }
    };

    app.opener()
        .open_path(dir.to_string_lossy().to_string(), None::<&str>)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn local_versions() -> Result<Vec<String>, String> {
    let dir = paths::versions_dir();
    let mut found: Vec<String> = Vec::new();

    let entries = match std::fs::read_dir(&dir) {
        Ok(entries) => entries,
        Err(_) => return Ok(found),
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if path.join(format!("{name}.json")).is_file() {
            found.push(name);
        }
    }

    found.sort();
    Ok(found)
}