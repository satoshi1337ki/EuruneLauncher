use anyhow::{Context, Result};
use reqwest::Client;
use serde::{Deserialize, Serialize};

pub const VERSION_MANIFEST_URL: &str =
    "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VersionSummary {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub url: String,
    #[serde(rename = "releaseTime")]
    pub release_time: String,
}

#[derive(Debug, Deserialize)]
struct VersionManifest {
    versions: Vec<VersionSummary>,
}

pub async fn fetch_versions(client: &Client) -> Result<Vec<VersionSummary>> {
    let manifest: VersionManifest = client
        .get(VERSION_MANIFEST_URL)
        .send()
        .await
        .context("не удалось получить список версий")?
        .error_for_status()?
        .json()
        .await
        .context("некорректный ответ манифеста версий")?;
    Ok(manifest.versions)
}

pub async fn fetch_version_json(client: &Client, url: &str) -> Result<serde_json::Value> {
    let value: serde_json::Value = client
        .get(url)
        .send()
        .await
        .with_context(|| format!("не удалось скачать описание версии: {url}"))?
        .error_for_status()?
        .json()
        .await
        .context("некорректный JSON описания версии")?;
    Ok(value)
}
