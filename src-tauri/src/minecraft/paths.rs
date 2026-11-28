use std::path::PathBuf;

/// Корень данных лаунчера: %APPDATA%\Eurune на Windows.
/// Старую папку McLauncher переносим один раз, чтобы не качать всё заново.
pub fn root() -> PathBuf {
    let base = dirs::data_dir().unwrap_or_else(|| PathBuf::from("."));
    let current = base.join("Eurune");
    let legacy = base.join("McLauncher");

    if !current.exists() && legacy.is_dir() {
        let _ = std::fs::rename(&legacy, &current);
    }

    current
}

pub fn versions_dir() -> PathBuf {
    root().join("versions")
}

pub fn libraries_dir() -> PathBuf {
    root().join("libraries")
}

pub fn assets_dir() -> PathBuf {
    root().join("assets")
}

pub fn indexes_dir() -> PathBuf {
    assets_dir().join("indexes")
}

pub fn objects_dir() -> PathBuf {
    assets_dir().join("objects")
}

pub fn natives_dir(version_id: &str) -> PathBuf {
    versions_dir().join(version_id).join("natives")
}

pub fn instance_dir(version_id: &str) -> PathBuf {
    root().join("instances").join(version_id)
}
