use std::collections::HashMap;

use anyhow::{bail, Context, Result};
use reqwest::Client;
use serde::Deserialize;
use tauri::{AppHandle, Emitter};

use super::download::{self, DownloadTask};
use super::{launch::Progress, paths};

fn emit(app: &AppHandle, phase: &str, done: u32, total: u32, message: impl Into<String>) {
    let _ = app.emit(
        "launch-progress",
        Progress {
            phase: phase.to_string(),
            done,
            total,
            message: message.into(),
        },
    );
}

#[derive(Deserialize)]
struct FabricEntry {
    loader: FabricLoader,
}

#[derive(Deserialize)]
struct FabricLoader {
    version: String,
}

pub async fn install_fabric(client: &Client, mc_version: &str) -> Result<String> {
    let list: Vec<FabricEntry> = client
        .get(format!(
            "https://meta.fabricmc.net/v2/versions/loader/{mc_version}"
        ))
        .send()
        .await
        .context("не удалось получить список Fabric")?
        .error_for_status()
        .context("Fabric не знает такую версию игры")?
        .json()
        .await
        .context("некорректный ответ Fabric")?;

    let loader = list
        .into_iter()
        .next()
        .map(|entry| entry.loader.version)
        .context("для этой версии игры нет сборки Fabric")?;

    let profile: serde_json::Value = client
        .get(format!(
            "https://meta.fabricmc.net/v2/versions/loader/{mc_version}/{loader}/profile/json"
        ))
        .send()
        .await
        .context("не удалось скачать профиль Fabric")?
        .error_for_status()?
        .json()
        .await
        .context("некорректный профиль Fabric")?;

    let id = profile
        .get("id")
        .and_then(|value| value.as_str())
        .context("Fabric вернул профиль без id")?
        .to_string();

    let dir = paths::versions_dir().join(&id);
    tokio::fs::create_dir_all(&dir).await?;
    tokio::fs::write(
        dir.join(format!("{id}.json")),
        serde_json::to_vec_pretty(&profile)?,
    )
    .await?;

    Ok(id)
}

fn find_installed_forge(mc_version: &str) -> Option<String> {
    let entries = std::fs::read_dir(paths::versions_dir()).ok()?;
    let mut found: Vec<String> = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let lower = name.to_lowercase();
        if lower.contains("forge") && name.contains(mc_version) {
            if entry.path().join(format!("{name}.json")).is_file() {
                found.push(name);
            }
        }
    }
    found.sort();
    found.pop()
}

fn tail(text: &str, limit: usize) -> String {
    let chars: Vec<char> = text.chars().collect();
    if chars.len() <= limit {
        text.to_string()
    } else {
        chars[chars.len() - limit..].iter().collect()
    }
}

pub async fn install_forge(
    app: &AppHandle,
    client: &Client,
    mc_version: &str,
    java_bin: &str,
) -> Result<String> {
    if let Some(existing) = find_installed_forge(mc_version) {
        return Ok(existing);
    }

    emit(app, "forge", 0, 0, "Ищу сборку Forge");
    let metadata: HashMap<String, Vec<String>> = client
        .get("https://files.minecraftforge.net/net/minecraftforge/forge/maven-metadata.json")
        .send()
        .await
        .context("не удалось получить каталог Forge")?
        .error_for_status()?
        .json()
        .await
        .context("некорректный каталог Forge")?;

    let versions = metadata
        .get(mc_version)
        .context("Forge не собирается для этой версии игры")?;
    let full = versions
        .last()
        .cloned()
        .context("пустой список сборок Forge")?;

    let installer_url = format!(
        "https://maven.minecraftforge.net/net/minecraftforge/forge/{full}/forge-{full}-installer.jar"
    );
    let installer = paths::root()
        .join("tmp")
        .join(format!("forge-{full}-installer.jar"));

    emit(app, "forge", 0, 0, "Скачиваю установщик Forge");
    download::run(
        client,
        vec![DownloadTask {
            url: installer_url,
            dest: installer.clone(),
            sha1: None,
        }],
        1,
        |_, _| {},
    )
    .await?;

    let profiles_path = paths::root().join("launcher_profiles.json");
    if !profiles_path.is_file() {
        tokio::fs::write(&profiles_path, br#"{"profiles":{},"settings":{},"version":3}"#).await?;
    }

    emit(app, "forge", 0, 0, "Ставлю Forge, это может занять минуту");
    let root = paths::root();
    let java = java_bin.to_string();
    let output = tokio::task::spawn_blocking(move || {
        let mut command = std::process::Command::new(&java);
        command
            .arg("-jar")
            .arg(&installer)
            .arg("--installClient")
            .current_dir(&root);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000);
        }
        command.output()
    })
    .await
    .map_err(|error| anyhow::anyhow!("установщик Forge упал: {error}"))?
    .context("не удалось запустить установщик Forge")?;

    match find_installed_forge(mc_version) {
        Some(id) => Ok(id),
        None => {
            let log = format!(
                "{}{}",
                String::from_utf8_lossy(&output.stdout),
                String::from_utf8_lossy(&output.stderr)
            );
            bail!(
                "Forge не установился. Вывод установщика:\n{}",
                tail(&log, 1200)
            );
        }
    }
}

pub async fn install(
    app: &AppHandle,
    client: &Client,
    loader: &str,
    mc_version: &str,
    java_bin: &str,
) -> Result<String> {
    match loader {
        "fabric" => install_fabric(client, mc_version).await,
        "forge" => install_forge(app, client, mc_version, java_bin).await,
        other => bail!("неизвестный загрузчик: {other}"),
    }
}
