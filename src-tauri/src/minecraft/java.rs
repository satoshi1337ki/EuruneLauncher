use std::path::{Path, PathBuf};

use anyhow::{bail, Context, Result};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use super::download::{self, DownloadTask};
use super::paths;

const RUNTIME_INDEX_URL: &str = "https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json";

const KNOWN_COMPONENTS: [&str; 5] = [
    "jre-legacy",
    "java-runtime-alpha",
    "java-runtime-beta",
    "java-runtime-gamma",
    "java-runtime-delta",
];

#[derive(Debug, Clone, Serialize)]
pub struct JavaInfo {
    pub path: String,
    pub major: u32,
    pub source: &'static str,
}

#[derive(Debug, Deserialize)]
struct ComponentManifest {
    files: std::collections::HashMap<String, ComponentFile>,
}

#[derive(Debug, Deserialize)]
struct ComponentFile {
    #[serde(rename = "type")]
    kind: String,
    downloads: Option<ComponentDownloads>,
}

#[derive(Debug, Deserialize)]
struct ComponentDownloads {
    raw: Option<RawFile>,
}

#[derive(Debug, Deserialize)]
struct RawFile {
    url: String,
    sha1: Option<String>,
}

fn emit(app: &AppHandle, phase: &str, done: u32, total: u32, message: impl Into<String>) {
    let _ = app.emit(
        "launch-progress",
        crate::minecraft::launch::Progress {
            phase: phase.to_string(),
            done,
            total,
            message: message.into(),
        },
    );
}

fn platform_key() -> &'static str {
    if cfg!(target_os = "windows") {
        if cfg!(target_pointer_width = "64") {
            "windows-x64"
        } else {
            "windows-x86"
        }
    } else if cfg!(target_os = "macos") {
        if cfg!(target_arch = "aarch64") {
            "mac-os-arm64"
        } else {
            "mac-os"
        }
    } else if cfg!(target_pointer_width = "64") {
        "linux"
    } else {
        "linux-i386"
    }
}

fn java_exe() -> &'static str {
    if cfg!(windows) {
        "java.exe"
    } else {
        "java"
    }
}

fn java_binary(root: &Path) -> PathBuf {
    root.join("bin").join(java_exe())
}

/// Старшая версия JVM из вывода `java -version`.
pub fn probe_major(java: &str) -> Option<u32> {
    let mut command = std::process::Command::new(java);
    command
        .arg("-version")
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }

    let output = command.output().ok()?;
    let text = format!(
        "{}{}",
        String::from_utf8_lossy(&output.stderr),
        String::from_utf8_lossy(&output.stdout)
    );
    let quoted = text.split('"').nth(1)?;
    let mut parts = quoted.split('.');
    let first: u32 = parts.next()?.parse().ok()?;
    if first == 1 {
        parts.next()?.parse().ok()
    } else {
        Some(first)
    }
}

#[cfg(windows)]
fn windows_candidates() -> Vec<PathBuf> {
    const ROOTS: [&str; 6] = [
        r"C:\Program Files\Java",
        r"C:\Program Files\Eclipse Adoptium",
        r"C:\Program Files\Microsoft",
        r"C:\Program Files\Zulu",
        r"C:\Program Files\Amazon Corretto",
        r"C:\Program Files\BellSoft",
    ];

    let mut found = Vec::new();
    for root in ROOTS {
        let Ok(entries) = std::fs::read_dir(root) else {
            continue;
        };
        for entry in entries.flatten() {
            let candidate = entry.path().join("bin").join("java.exe");
            if candidate.is_file() {
                found.push(candidate);
            }
        }
    }
    found
}

#[cfg(not(windows))]
fn windows_candidates() -> Vec<PathBuf> {
    Vec::new()
}

/// Установленная в системе Java: JAVA_HOME, PATH, стандартные каталоги.
pub fn system_java() -> Option<JavaInfo> {
    let mut candidates: Vec<PathBuf> = Vec::new();

    if let Ok(home) = std::env::var("JAVA_HOME") {
        candidates.push(Path::new(&home).join("bin").join(java_exe()));
    }
    if let Some(path) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path) {
            candidates.push(dir.join(java_exe()));
        }
    }
    candidates.extend(windows_candidates());

    for candidate in candidates {
        if !candidate.is_file() {
            continue;
        }
        let path = candidate.to_string_lossy().to_string();
        if let Some(major) = probe_major(&path) {
            return Some(JavaInfo {
                path,
                major,
                source: "system",
            });
        }
    }
    None
}

pub fn runtime_java(component: &str) -> Option<JavaInfo> {
    let root = paths::root().join("runtime").join(component);
    let binary = java_binary(&root);
    if !binary.is_file() {
        return None;
    }
    let path = binary.to_string_lossy().to_string();
    let major = probe_major(&path)?;
    Some(JavaInfo {
        path,
        major,
        source: "runtime",
    })
}

pub fn any_runtime() -> Option<JavaInfo> {
    KNOWN_COMPONENTS.iter().find_map(|component| runtime_java(component))
}

pub fn describe() -> Option<JavaInfo> {
    any_runtime().or_else(system_java)
}

fn component_for(major: u32) -> &'static str {
    match major {
        0..=8 => "jre-legacy",
        9..=16 => "java-runtime-beta",
        17..=20 => "java-runtime-gamma",
        _ => "java-runtime-delta",
    }
}

fn compatible(major: u32, required: u32) -> bool {
    if major == required {
        return true;
    }
    required >= 17 && major > required
}

async fn download_runtime(
    app: &AppHandle,
    client: &Client,
    component: &str,
) -> Result<PathBuf> {
    emit(app, "java", 0, 0, "Запрашиваю сборку Java у Mojang");

    let index: serde_json::Value = client
        .get(RUNTIME_INDEX_URL)
        .send()
        .await
        .context("не удалось получить каталог Java-рантаймов")?
        .error_for_status()?
        .json()
        .await
        .context("некорректный каталог Java-рантаймов")?;

    let manifest_url = index
        .get(platform_key())
        .and_then(|platform| platform.get(component))
        .and_then(|entries| entries.get(0))
        .and_then(|entry| entry.get("manifest"))
        .and_then(|manifest| manifest.get("url"))
        .and_then(|url| url.as_str())
        .with_context(|| {
            format!(
                "Mojang не публикует {component} для платформы {}",
                platform_key()
            )
        })?;

    let manifest: ComponentManifest = client
        .get(manifest_url)
        .send()
        .await
        .context("не удалось скачать манифест Java")?
        .error_for_status()?
        .json()
        .await
        .context("некорректный манифест Java")?;

    let root = paths::root().join("runtime").join(component);
    let mut tasks = Vec::new();

    for (relative, file) in &manifest.files {
        if file.kind != "file" {
            continue;
        }
        if relative.contains("..") || Path::new(relative).is_absolute() {
            continue;
        }
        let Some(raw) = file.downloads.as_ref().and_then(|item| item.raw.as_ref()) else {
            continue;
        };
        tasks.push(DownloadTask {
            url: raw.url.clone(),
            dest: root.join(relative),
            sha1: raw.sha1.clone(),
        });
    }

    if tasks.is_empty() {
        bail!("манифест Java не содержит файлов");
    }

    let total = tasks.len() as u32;
    emit(app, "java", 0, total, format!("Скачиваю Java ({total} файлов)"));

    let progress_app = app.clone();
    download::run(client, tasks, 16, move |done, total| {
        emit(
            &progress_app,
            "java",
            done,
            total,
            format!("Java: {done} из {total}"),
        );
    })
    .await?;

    let binary = java_binary(&root);
    if !binary.is_file() {
        bail!("Java скачана неполно: нет {}", binary.display());
    }

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&binary, std::fs::Permissions::from_mode(0o755));
    }

    emit(app, "java", 0, 0, "Java готова");
    Ok(binary)
}

/// Возвращает путь к Java нужной мажорной версии:
/// явный путь → уже скачанный рантайм → подходящая системная → скачивание.
pub async fn ensure_java(
    app: &AppHandle,
    client: &Client,
    required_major: Option<u32>,
    component: Option<&str>,
) -> Result<String> {
    let required = required_major.unwrap_or(17);
    let component = component
        .map(str::to_string)
        .unwrap_or_else(|| component_for(required).to_string());

    if let Some(found) = runtime_java(&component) {
        return Ok(found.path);
    }

    if let Some(found) = system_java() {
        if compatible(found.major, required) {
            emit(
                app,
                "java",
                0,
                0,
                format!("Использую системную Java {}", found.major),
            );
            return Ok(found.path);
        }
    }

    emit(
        app,
        "java",
        0,
        0,
        format!("Java {required} не найдена — скачиваю"),
    );
    let binary = download_runtime(app, client, &component).await?;
    Ok(binary.to_string_lossy().to_string())
}
