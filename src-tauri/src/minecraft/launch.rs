use std::collections::HashMap;
use std::path::{Path, PathBuf};

use anyhow::{bail, Context, Result};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use crate::auth::Account;

use super::download::{self, DownloadTask};
use super::{java, manifest, paths};

#[derive(Clone, Serialize)]
pub struct Progress {
    pub phase: String,
    pub done: u32,
    pub total: u32,
    pub message: String,
}

pub struct LaunchOptions {
    pub version_id: String,
    pub account: Account,
    pub max_memory_mb: u32,
    pub java_path: Option<String>,
    pub extra_jvm_args: Vec<String>,
}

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

// ---------- модель описания версии ----------

#[derive(Debug, Deserialize)]
pub struct VersionJson {
    pub id: String,
    #[serde(rename = "mainClass")]
    pub main_class: String,
    #[serde(rename = "inheritsFrom")]
    pub inherits_from: Option<String>,
    #[serde(rename = "minecraftArguments")]
    pub minecraft_arguments: Option<String>,
    #[serde(default)]
    pub arguments: Option<Arguments>,
    #[serde(rename = "assetIndex")]
    pub asset_index: Option<AssetIndex>,
    pub assets: Option<String>,
    pub downloads: Option<VersionDownloads>,
    #[serde(default)]
    pub libraries: Vec<Library>,
    #[serde(rename = "javaVersion")]
    pub java_version: Option<JavaVersion>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct JavaVersion {
    #[serde(rename = "majorVersion")]
    pub major_version: u32,
    pub component: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
pub struct Arguments {
    #[serde(default)]
    pub game: Vec<Argument>,
    #[serde(default)]
    pub jvm: Vec<Argument>,
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
pub enum Argument {
    Plain(String),
    Conditional { rules: Vec<Rule>, value: ArgumentValue },
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
pub enum ArgumentValue {
    One(String),
    Many(Vec<String>),
}

#[derive(Debug, Clone, Deserialize)]
pub struct Rule {
    pub action: String,
    #[serde(default)]
    pub os: Option<OsRule>,
    #[serde(default)]
    pub features: Option<HashMap<String, bool>>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct OsRule {
    pub name: Option<String>,
    pub arch: Option<String>,
    pub version: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AssetIndex {
    pub id: String,
    pub sha1: Option<String>,
    pub url: String,
}

#[derive(Debug, Deserialize)]
pub struct VersionDownloads {
    pub client: Option<Artifact>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Artifact {
    pub path: Option<String>,
    pub sha1: Option<String>,
    pub url: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct Library {
    pub name: String,
    #[serde(default)]
    pub rules: Vec<Rule>,
    pub downloads: Option<LibraryDownloads>,
    #[serde(default)]
    pub natives: Option<HashMap<String, String>>,
    #[serde(default)]
    pub extract: Option<Extract>,
}

#[derive(Debug, Deserialize)]
pub struct LibraryDownloads {
    pub artifact: Option<Artifact>,
    #[serde(default)]
    pub classifiers: Option<HashMap<String, Artifact>>,
}

#[derive(Debug, Default, Deserialize)]
pub struct Extract {
    #[serde(default)]
    pub exclude: Vec<String>,
}

// ---------- цепочка наследования ----------

struct LaunchProfile {
    id: String,
    main_class: String,
    minecraft_arguments: Option<String>,
    jvm: Vec<Argument>,
    game: Vec<Argument>,
    asset_index: Option<AssetIndex>,
    assets: Option<String>,
    client: Option<(String, Artifact)>,
    libraries: Vec<Library>,
    java_version: Option<JavaVersion>,
}

async fn read_version_json(
    client: &Client,
    version_id: &str,
) -> Result<VersionJson> {
    let path = paths::versions_dir()
        .join(version_id)
        .join(format!("{version_id}.json"));

    let value = if path.is_file() {
        serde_json::from_slice(&tokio::fs::read(&path).await?)
            .with_context(|| format!("повреждён {}", path.display()))?
    } else {
        let versions = manifest::fetch_versions(client).await?;
        let summary = versions
            .into_iter()
            .find(|version| version.id == version_id)
            .with_context(|| format!("версия {version_id} не найдена"))?;
        let value = manifest::fetch_version_json(client, &summary.url).await?;
        if let Some(parent) = path.parent() {
            tokio::fs::create_dir_all(parent).await?;
        }
        tokio::fs::write(&path, serde_json::to_vec_pretty(&value)?).await?;
        value
    };

    serde_json::from_value(value).with_context(|| format!("не разобрано описание {version_id}"))
}

async fn load_chain(client: &Client, root_id: &str) -> Result<Vec<VersionJson>> {
    let mut chain = Vec::new();
    let mut current = Some(root_id.to_string());

    while let Some(version_id) = current {
        if chain.len() > 8 {
            bail!("слишком длинная цепочка наследования версий");
        }
        let parsed = read_version_json(client, &version_id).await?;
        current = parsed.inherits_from.clone();
        chain.push(parsed);
    }

    Ok(chain)
}

fn merge_chain(chain: Vec<VersionJson>) -> LaunchProfile {
    let mut id = String::new();
    let mut main_class = String::new();
    let mut minecraft_arguments = None;
    let mut jvm = Vec::new();
    let mut game = Vec::new();
    let mut asset_index = None;
    let mut assets = None;
    let mut client_artifact = None;
    let mut libraries = Vec::new();
    let mut java_version = None;

    for version in chain {
        if id.is_empty() {
            id = version.id.clone();
        }
        if main_class.is_empty() && !version.main_class.is_empty() {
            main_class = version.main_class.clone();
        }
        if minecraft_arguments.is_none() {
            minecraft_arguments = version.minecraft_arguments.clone();
        }
        if java_version.is_none() {
            java_version = version.java_version.clone();
        }
        if asset_index.is_none() {
            asset_index = version.asset_index.clone();
        }
        if assets.is_none() {
            assets = version.assets.clone();
        }
        if client_artifact.is_none() {
            if let Some(downloads) = version.downloads.as_ref() {
                if let Some(artifact) = downloads.client.as_ref() {
                    client_artifact = Some((version.id.clone(), artifact.clone()));
                }
            }
        }
        if let Some(arguments) = version.arguments {
            jvm.extend(arguments.jvm);
            game.extend(arguments.game);
        }
        libraries.extend(version.libraries);
    }

    LaunchProfile {
        id,
        main_class,
        minecraft_arguments,
        jvm,
        game,
        asset_index,
        assets,
        client: client_artifact,
        libraries,
        java_version,
    }
}

fn required_java(profile: &LaunchProfile) -> Option<u32> {
    if let Some(version) = &profile.java_version {
        return Some(version.major_version);
    }
    let mut parts = profile.id.split('.');
    if parts.next() == Some("1") {
        if let Some(minor) = parts.next().and_then(|part| part.parse::<u32>().ok()) {
            return Some(if minor <= 16 { 8 } else { 17 });
        }
    }
    None
}

// ---------- правила (rules) ----------

fn os_name() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "osx"
    } else {
        "linux"
    }
}

fn os_arch() -> &'static str {
    if cfg!(target_pointer_width = "64") {
        "x86_64"
    } else {
        "x86"
    }
}

fn rule_matches(rule: &Rule) -> bool {
    if let Some(os) = &rule.os {
        if let Some(name) = &os.name {
            if name != os_name() {
                return false;
            }
        }
        if let Some(arch) = &os.arch {
            if arch != os_arch() {
                return false;
            }
        }
        if os.version.is_some() {
            return false;
        }
    }
    if let Some(features) = &rule.features {
        if features.values().any(|enabled| *enabled) {
            return false;
        }
    }
    true
}

fn rules_allow(rules: &[Rule]) -> bool {
    if rules.is_empty() {
        return true;
    }
    let mut allowed = false;
    for rule in rules {
        if rule_matches(rule) {
            allowed = rule.action == "allow";
        }
    }
    allowed
}

// ---------- аргументы ----------

fn collect_arguments(list: &[Argument]) -> Vec<String> {
    let mut out = Vec::new();
    for argument in list {
        match argument {
            Argument::Plain(value) => out.push(value.clone()),
            Argument::Conditional { rules, value } => {
                if rules_allow(rules) {
                    match value {
                        ArgumentValue::One(single) => out.push(single.clone()),
                        ArgumentValue::Many(many) => out.extend(many.iter().cloned()),
                    }
                }
            }
        }
    }
    out
}

fn substitute(argument: &str, vars: &[(&str, String)]) -> String {
    let mut out = argument.to_string();
    for (key, value) in vars {
        out = out.replace(&format!("${{{key}}}"), value);
    }
    out
}

// ---------- пути к библиотекам ----------

fn library_path_from_name(name: &str) -> Option<PathBuf> {
    let mut parts = name.split(':');
    let group = parts.next()?;
    let artifact = parts.next()?;
    let version = parts.next()?;
    let classifier = parts.next();
    let file = match classifier {
        Some(value) => format!("{artifact}-{version}-{value}.jar"),
        None => format!("{artifact}-{version}.jar"),
    };
    Some(
        paths::libraries_dir()
            .join(group.replace('.', "/"))
            .join(artifact)
            .join(version)
            .join(file),
    )
}

fn artifact_path(artifact: &Artifact, library_name: &str) -> PathBuf {
    match &artifact.path {
        Some(path) => paths::libraries_dir().join(path),
        None => library_path_from_name(library_name)
            .unwrap_or_else(|| paths::libraries_dir().join(library_name)),
    }
}

fn native_classifier(library: &Library) -> Option<String> {
    let natives = library.natives.as_ref()?;
    let template = natives.get(os_name())?;
    let arch = if cfg!(target_pointer_width = "64") {
        "64"
    } else {
        "32"
    };
    Some(
        template
            .replace("${arch}", arch)
            .trim_start_matches('@')
            .to_string(),
    )
}

fn extract_natives(jars: &[(PathBuf, Vec<String>)], dest: &Path) -> Result<()> {
    for (jar, excludes) in jars {
        let file = std::fs::File::open(jar)
            .with_context(|| format!("не удалось открыть архив {}", jar.display()))?;
        let mut archive = zip::ZipArchive::new(file)
            .with_context(|| format!("повреждён архив {}", jar.display()))?;

        for index in 0..archive.len() {
            let mut entry = archive.by_index(index)?;
            if entry.is_dir() {
                continue;
            }
            let name = entry.name().to_string();
            if name.starts_with("META-INF/") || name.ends_with(".git") || name.ends_with(".sha1") {
                continue;
            }
            if excludes
                .iter()
                .any(|excluded| name.starts_with(excluded.trim_end_matches('/')))
            {
                continue;
            }
            let Some(file_name) = Path::new(&name).file_name() else {
                continue;
            };
            let out_path = dest.join(file_name);
            let mut out = std::fs::File::create(&out_path)?;
            std::io::copy(&mut entry, &mut out)?;
        }
    }
    Ok(())
}

fn collect_asset_tasks(index: &serde_json::Value) -> Vec<DownloadTask> {
    let mut tasks = Vec::new();
    let Some(objects) = index.get("objects").and_then(|value| value.as_object()) else {
        return tasks;
    };
    for object in objects.values() {
        let Some(hash) = object.get("hash").and_then(|value| value.as_str()) else {
            continue;
        };
        if hash.len() < 4 {
            continue;
        }
        let prefix = &hash[..2];
        tasks.push(DownloadTask {
            url: format!("https://resources.download.minecraft.net/{prefix}/{hash}"),
            dest: paths::objects_dir().join(prefix).join(hash),
            sha1: Some(hash.to_string()),
        });
    }
    tasks
}

fn explicit_java(override_path: Option<&str>) -> Option<String> {
    override_path
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
}

// ---------- основной сценарий ----------

pub async fn prepare_and_launch(
    app: &AppHandle,
    client: &Client,
    options: LaunchOptions,
) -> Result<()> {
    emit(app, "manifest", 0, 0, "Читаю профиль версии");

    let chain = load_chain(client, &options.version_id).await?;
    let profile = merge_chain(chain);

    if profile.main_class.is_empty() {
        bail!("в профиле версии нет mainClass");
    }

    let Some((jar_id, client_artifact)) = profile.client.clone() else {
        bail!("в профиле версии нет client.jar");
    };
    let Some(client_url) = client_artifact.url.clone() else {
        bail!("в профиле версии нет ссылки на client.jar");
    };

    // --- библиотеки и клиент ---
    let client_jar = paths::versions_dir().join(&jar_id).join(format!("{jar_id}.jar"));
    let mut tasks: Vec<DownloadTask> = vec![DownloadTask {
        url: client_url,
        dest: client_jar.clone(),
        sha1: client_artifact.sha1.clone(),
    }];

    let mut classpath: Vec<PathBuf> = vec![client_jar.clone()];
    let mut native_jars: Vec<(PathBuf, Vec<String>)> = Vec::new();

    for library in &profile.libraries {
        if !rules_allow(&library.rules) {
            continue;
        }
        let Some(downloads) = &library.downloads else {
            continue;
        };

        if let Some(artifact) = &downloads.artifact {
            if let Some(url) = &artifact.url {
                let dest = artifact_path(artifact, &library.name);
                classpath.push(dest.clone());
                tasks.push(DownloadTask {
                    url: url.clone(),
                    dest,
                    sha1: artifact.sha1.clone(),
                });
            }
        }

        if let Some(classifier) = native_classifier(library) {
            if let Some(artifact) = downloads
                .classifiers
                .as_ref()
                .and_then(|map| map.get(&classifier))
            {
                if let Some(url) = &artifact.url {
                    let dest = artifact_path(artifact, &library.name);
                    let excludes = library
                        .extract
                        .as_ref()
                        .map(|extract| extract.exclude.clone())
                        .unwrap_or_default();
                    native_jars.push((dest.clone(), excludes));
                    tasks.push(DownloadTask {
                        url: url.clone(),
                        dest,
                        sha1: artifact.sha1.clone(),
                    });
                }
            }
        }
    }

    emit(
        app,
        "libraries",
        0,
        tasks.len() as u32,
        format!("Скачиваю {} файлов", tasks.len()),
    );
    let progress_app = app.clone();
    download::run(client, tasks, 16, move |done, total| {
        let _ = progress_app.emit(
            "launch-progress",
            Progress {
                phase: "libraries".into(),
                done,
                total,
                message: format!("Файлы {done} из {total}"),
            },
        );
    })
    .await?;

    // --- natives ---
    let natives_dir = paths::natives_dir(&profile.id);
    tokio::fs::create_dir_all(&natives_dir).await?;
    emit(app, "natives", 0, 0, "Распаковываю natives");
    extract_natives(&native_jars, &natives_dir)?;

    // --- ассеты ---
    let asset_index_name = profile
        .asset_index
        .as_ref()
        .map(|index| index.id.clone())
        .or_else(|| profile.assets.clone())
        .unwrap_or_else(|| "legacy".to_string());

    if let Some(asset_index) = &profile.asset_index {
        emit(app, "assets", 0, 0, "Скачиваю индекс ассетов");
        let index_path = paths::indexes_dir().join(format!("{}.json", asset_index.id));
        download::run(
            client,
            vec![DownloadTask {
                url: asset_index.url.clone(),
                dest: index_path.clone(),
                sha1: asset_index.sha1.clone(),
            }],
            1,
            |_, _| {},
        )
        .await?;

        let index: serde_json::Value =
            serde_json::from_slice(&tokio::fs::read(&index_path).await?)?;
        let asset_tasks = collect_asset_tasks(&index);
        let asset_total = asset_tasks.len() as u32;

        emit(
            app,
            "assets",
            0,
            asset_total,
            format!("Скачиваю ассеты ({asset_total})"),
        );
        let progress_app = app.clone();
        download::run(client, asset_tasks, 24, move |done, total| {
            if done % 100 == 0 || done == total {
                let _ = progress_app.emit(
                    "launch-progress",
                    Progress {
                        phase: "assets".into(),
                        done,
                        total,
                        message: format!("Ассеты {done} из {total}"),
                    },
                );
            }
        })
        .await?;
    }

    // --- аргументы ---
    let game_dir = paths::instance_dir(&jar_id);
    tokio::fs::create_dir_all(&game_dir).await?;
    for folder in ["mods", "resourcepacks", "shaderpacks"] {
        let _ = tokio::fs::create_dir_all(game_dir.join(folder)).await;
    }

    let separator = if cfg!(windows) { ";" } else { ":" };
    let classpath_line = classpath
        .iter()
        .map(|path| path.to_string_lossy().to_string())
        .collect::<Vec<_>>()
        .join(separator);

    let vars: Vec<(&str, String)> = vec![
        ("auth_player_name", options.account.name().to_string()),
        ("version_name", profile.id.clone()),
        ("game_directory", game_dir.display().to_string()),
        ("assets_root", paths::assets_dir().display().to_string()),
        (
            "game_assets",
            paths::assets_dir()
                .join("virtual")
                .join("legacy")
                .display()
                .to_string(),
        ),
        ("assets_index_name", asset_index_name.clone()),
        ("auth_uuid", options.account.uuid().to_string()),
        (
            "auth_access_token",
            options.account.access_token().to_string(),
        ),
        ("clientid", String::new()),
        ("auth_xuid", options.account.xuid()),
        ("user_type", options.account.user_type().to_string()),
        ("version_type", "release".to_string()),
        ("user_properties", "{}".to_string()),
        ("natives_directory", natives_dir.display().to_string()),
        ("classpath", classpath_line.clone()),
        ("launcher_name", "McLauncher".to_string()),
        ("launcher_version", "0.1.0".to_string()),
        ("resolution_width", "1280".to_string()),
        ("resolution_height", "720".to_string()),
    ];

    let mut game_arguments: Vec<String> = if profile.game.is_empty() {
        profile
            .minecraft_arguments
            .as_deref()
            .unwrap_or_default()
            .split_whitespace()
            .map(str::to_string)
            .collect()
    } else {
        collect_arguments(&profile.game)
    };
    game_arguments = game_arguments
        .iter()
        .map(|argument| substitute(argument, &vars))
        .filter(|argument| !argument.is_empty())
        .collect();

    let mut jvm_arguments: Vec<String> = if profile.jvm.is_empty() {
        vec![
            format!("-Djava.library.path={}", natives_dir.display()),
            "-cp".to_string(),
            classpath_line.clone(),
        ]
    } else {
        collect_arguments(&profile.jvm)
    };
    jvm_arguments = jvm_arguments
        .iter()
        .map(|argument| substitute(argument, &vars))
        .filter(|argument| !argument.is_empty())
        .collect();

    if !jvm_arguments.iter().any(|arg| arg == "-cp") {
        jvm_arguments.push("-cp".to_string());
        jvm_arguments.push(classpath_line);
    }

    let mut final_arguments: Vec<String> = vec![
        format!("-Xms{}M", options.max_memory_mb.min(1024)),
        format!("-Xmx{}M", options.max_memory_mb),
    ];
    for extra in &options.extra_jvm_args {
        if !extra.trim().is_empty() {
            final_arguments.push(extra.trim().to_string());
        }
    }
    final_arguments.extend(jvm_arguments);
    final_arguments.push(profile.main_class.clone());
    final_arguments.extend(game_arguments);

    // --- запуск ---
    let java_bin = match explicit_java(options.java_path.as_deref()) {
        Some(custom) => custom,
        None => {
            let required = required_java(&profile);
            let component = profile
                .java_version
                .as_ref()
                .and_then(|value| value.component.as_deref());
            java::ensure_java(app, client, required, component).await?
        }
    };
    emit(app, "launch", 0, 0, format!("Запускаю {java_bin}"));

    let mut command = std::process::Command::new(&java_bin);
    command
        .current_dir(&game_dir)
        .args(&final_arguments)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }

    let mut child = command
        .spawn()
        .with_context(|| format!("не удалось запустить Java ({java_bin})"))?;

    let _ = tokio::fs::create_dir_all(paths::root()).await;
    let log_line = format!(
        "java: {java_bin}\nargs: {}\npid: {}\n",
        final_arguments.len(),
        child.id()
    );
    let _ = tokio::fs::write(paths::root().join("launcher.log"), log_line).await;

    for pipe in [
        child.stdout.take().map(StreamKind::Out),
        child.stderr.take().map(StreamKind::Err),
    ]
    .into_iter()
    .flatten()
    {
        let app_handle = app.clone();
        std::thread::spawn(move || {
            use std::io::BufRead;
            let reader: Box<dyn BufRead + Send> = match pipe {
                StreamKind::Out(stream) => Box::new(std::io::BufReader::new(stream)),
                StreamKind::Err(stream) => Box::new(std::io::BufReader::new(stream)),
            };
            for line in reader.lines().map_while(|line| line.ok()) {
                let _ = app_handle.emit("game-log", line);
            }
        });
    }

    let app_handle = app.clone();
    std::thread::spawn(move || {
        let code = child.wait().ok().and_then(|status| status.code()).unwrap_or(-1);
        let path = paths::root().join("launcher.log");
        if let Ok(mut file) = std::fs::OpenOptions::new().append(true).create(true).open(&path) {
            use std::io::Write;
            let _ = writeln!(file, "exit: {code}");
        }
        let _ = app_handle.emit("game-exit", code);
    });

    emit(app, "running", 0, 0, "Игра запущена");
    Ok(())
}

enum StreamKind {
    Out(std::process::ChildStdout),
    Err(std::process::ChildStderr),
}
