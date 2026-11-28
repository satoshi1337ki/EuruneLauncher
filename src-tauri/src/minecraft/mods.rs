use std::path::PathBuf;

use anyhow::{Context, Result};
use reqwest::Client;
use serde::Deserialize;
use tauri::{AppHandle, Emitter};

use super::download::{self, DownloadTask};
use super::launch::Progress;
use super::paths;
use crate::settings::DEFAULT_API_URL;

#[derive(Debug, Deserialize)]
struct ModManifest {
    version: String,
    url: String,
    sha1: Option<String>,
}

fn emit(app: &AppHandle, message: impl Into<String>) {
    let _ = app.emit(
        "launch-progress",
        Progress {
            phase: "mods".into(),
            done: 0,
            total: 0,
            message: message.into(),
        },
    );
}

/// Скачивает сборку мода под версию игры и загрузчик.
/// Если для версии сборки нет — возвращает None и игра запускается без мода.
pub async fn ensure_badge_mod(
    app: &AppHandle,
    client: &Client,
    version_id: &str,
    mc_version: &str,
    loader: &str,
) -> Result<Option<PathBuf>> {
    if loader != "fabric" && loader != "forge" {
        return Ok(None);
    }

    let endpoint = format!("{DEFAULT_API_URL}/mods?mc={mc_version}&loader={loader}");
    let response = client
        .get(&endpoint)
        .timeout(std::time::Duration::from_secs(4))
        .send()
        .await?;

    if response.status() == reqwest::StatusCode::NOT_FOUND || !response.status().is_success() {
        return Ok(None);
    }

    let manifest: ModManifest = response
        .json()
        .await
        .context("некорректный манифест мода")?;

    let filename = manifest
        .url
        .rsplit('/')
        .next()
        .filter(|name| !name.is_empty())
        .unwrap_or("solar-badge.jar")
        .to_string();

    let dir = paths::instance_dir(version_id).join("mods");
    tokio::fs::create_dir_all(&dir).await?;
    let dest = dir.join(&filename);

    emit(
        app,
        format!("Ставлю мод {} для {mc_version}", manifest.version),
    );

    download::run(
        client,
        vec![DownloadTask {
            url: manifest.url,
            dest: dest.clone(),
            sha1: manifest.sha1,
        }],
        1,
        |_, _| {},
    )
    .await?;

    Ok(Some(dest))
}
