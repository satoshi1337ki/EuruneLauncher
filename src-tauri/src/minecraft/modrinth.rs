use std::path::PathBuf;

use anyhow::{Context, Result};
use reqwest::Client;
use serde::{Deserialize, Serialize};

use super::download::{self, DownloadTask};
use super::paths;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CatalogHit {
    pub project_id: String,
    pub slug: String,
    pub title: String,
    pub description: String,
    pub icon_url: Option<String>,
    pub downloads: u64,
    pub project_type: String,
    #[serde(default)]
    pub categories: Vec<String>,
}

#[derive(Deserialize)]
struct SearchResponse {
    hits: Vec<CatalogHit>,
}

#[derive(Deserialize)]
struct ProjectVersion {
    files: Vec<VersionFile>,
}

#[derive(Deserialize)]
struct VersionFile {
    url: String,
    filename: String,
    #[serde(default)]
    primary: bool,
}

fn folder(kind: &str) -> &'static str {
    match kind {
        "resourcepack" => "resourcepacks",
        "shader" => "shaderpacks",
        "modpack" => "modpacks",
        _ => "mods",
    }
}

pub async fn search(
    client: &Client,
    query: &str,
    kind: &str,
    game_version: &str,
    loader: Option<&str>,
    offset: u32,
) -> Result<Vec<CatalogHit>> {
    let mut facets = vec![format!("[\"project_type:{kind}\"]")];
    if !game_version.is_empty() {
        facets.push(format!("[\"versions:{game_version}\"]"));
    }
    if let Some(loader) = loader {
        if !loader.is_empty() {
            facets.push(format!("[\"categories:{loader}\"]"));
        }
    }
    let facets = format!("[{}]", facets.join(","));

    let offset_value = offset.to_string();

    let response: SearchResponse = client
        .get("https://api.modrinth.com/v2/search")
        .query(&[
            ("query", query),
            ("limit", "24"),
            ("offset", offset_value.as_str()),
            ("index", "relevance"),
            ("facets", facets.as_str()),
        ])
        .send()
        .await
        .context("Modrinth недоступен")?
        .error_for_status()
        .context("Modrinth отклонил запрос")?
        .json()
        .await
        .context("некорректный ответ Modrinth")?;

    Ok(response
        .hits
        .into_iter()
        .map(|mut hit| {
            hit.project_type = kind.to_string();
            hit
        })
        .collect())
}

pub async fn install(
    client: &Client,
    project_id: &str,
    kind: &str,
    game_version: &str,
    loader: Option<&str>,
    instance_id: &str,
) -> Result<String> {
    let mut query: Vec<(&str, String)> = Vec::new();
    if !game_version.is_empty() {
        query.push(("game_versions", format!("[\"{game_version}\"]")));
    }
    if let Some(loader) = loader {
        if !loader.is_empty() {
            query.push(("loaders", format!("[\"{loader}\"]")));
        }
    }

    let url = format!("https://api.modrinth.com/v2/project/{project_id}/version");
    let versions: Vec<ProjectVersion> = client
        .get(url)
        .query(&query)
        .send()
        .await
        .context("Modrinth недоступен")?
        .error_for_status()?
        .json()
        .await
        .context("некорректный ответ Modrinth")?;

    let version = versions
        .into_iter()
        .next()
        .context("нет файла под эту версию игры")?;
    let file = version
        .files
        .iter()
        .find(|f| f.primary)
        .or_else(|| version.files.first())
        .context("у версии нет файлов")?;

    let dir: PathBuf = paths::instance_dir(instance_id).join(folder(kind));
    tokio::fs::create_dir_all(&dir).await?;
    let dest = dir.join(&file.filename);

    download::run(
        client,
        vec![DownloadTask {
            url: file.url.clone(),
            dest,
            sha1: None,
        }],
        1,
        |_, _| {},
    )
    .await?;

    Ok(file.filename.clone())
}
