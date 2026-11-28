use std::path::PathBuf;

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};

use crate::minecraft::paths;

/// Адрес нашего API. Меняется только сборкой, в интерфейсе не редактируется.
pub const DEFAULT_API_URL: &str = "https://mc-launcher-api.solarclient-ru.workers.dev";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Settings {
    #[serde(default = "default_memory")]
    pub memory_mb: u32,
    #[serde(default)]
    pub java_path: String,
    #[serde(default)]
    pub jvm_args: String,
    #[serde(default)]
    pub keep_open: bool,
    #[serde(default)]
    pub discord_confirmed: bool,
    #[serde(default)]
    pub discord_url: String,
    #[serde(default)]
    pub api_url: String,
    #[serde(default)]
    pub player_secret: String,
    #[serde(default)]
    pub account_name: String,
}

fn default_memory() -> u32 {
    4096
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            memory_mb: default_memory(),
            java_path: String::new(),
            jvm_args: String::new(),
            keep_open: true,
            discord_confirmed: false,
            discord_url: String::new(),
            api_url: String::new(),
            player_secret: String::new(),
            account_name: String::new(),
        }
    }
}

fn file() -> PathBuf {
    paths::root().join("settings.json")
}

pub fn load() -> Settings {
    std::fs::read(file())
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

pub fn save(settings: &Settings) -> Result<()> {
    std::fs::create_dir_all(paths::root())?;
    std::fs::write(file(), serde_json::to_vec_pretty(settings)?)
        .context("не удалось сохранить настройки")
}
