use serde::Serialize;

/// Только локальный профиль: официальный вход убран по требованию.
#[derive(Debug, Clone, Serialize)]
pub struct Account {
    pub kind: &'static str,
    pub name: String,
    pub uuid: String,
}

impl Account {
    pub fn offline(name: &str) -> Self {
        let trimmed = name.trim();
        let safe = if trimmed.is_empty() { "Player" } else { trimmed };
        Account {
            kind: "offline",
            name: safe.to_string(),
            uuid: offline_uuid(safe),
        }
    }

    pub fn name(&self) -> &str {
        &self.name
    }

    pub fn uuid(&self) -> &str {
        &self.uuid
    }

    pub fn access_token(&self) -> &'static str {
        "0"
    }

    pub fn user_type(&self) -> &'static str {
        "legacy"
    }

    pub fn xuid(&self) -> String {
        String::new()
    }
}

/// UUID офлайн-профиля: MD5 от "OfflinePlayer:<ник>" с битами версии 3,
/// как в ванильном клиенте.
pub fn offline_uuid(name: &str) -> String {
    use md5::{Digest, Md5};
    let mut hasher = Md5::new();
    hasher.update(format!("OfflinePlayer:{name}").as_bytes());
    let mut digest = hasher.finalize();
    digest[6] = (digest[6] & 0x0f) | 0x30;
    digest[8] = (digest[8] & 0x3f) | 0x80;
    let hexed = hex::encode(digest);
    format!(
        "{}-{}-{}-{}-{}",
        &hexed[0..8],
        &hexed[8..12],
        &hexed[12..16],
        &hexed[16..20],
        &hexed[20..32]
    )
}
