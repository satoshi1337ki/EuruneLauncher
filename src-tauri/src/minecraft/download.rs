use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Arc;

use anyhow::{Context, Result};
use futures::StreamExt;
use reqwest::Client;
use sha1::{Digest, Sha1};

pub struct DownloadTask {
    pub url: String,
    pub dest: PathBuf,
    pub sha1: Option<String>,
}

pub fn sha1_of_file(path: &Path) -> Option<String> {
    use std::io::Read;
    let mut file = std::fs::File::open(path).ok()?;
    let mut hasher = Sha1::new();
    let mut buf = vec![0u8; 64 * 1024];
    loop {
        let read = file.read(&mut buf).ok()?;
        if read == 0 {
            break;
        }
        hasher.update(&buf[..read]);
    }
    Some(hex::encode(hasher.finalize()))
}

pub fn is_valid(path: &Path, expected: Option<&str>) -> bool {
    if !path.is_file() {
        return false;
    }
    match expected {
        None => true,
        Some(exp) => sha1_of_file(path)
            .map(|actual| actual.eq_ignore_ascii_case(exp))
            .unwrap_or(false),
    }
}

async fn download_one(client: &Client, task: &DownloadTask) -> Result<()> {
    if is_valid(&task.dest, task.sha1.as_deref()) {
        return Ok(());
    }
    if let Some(parent) = task.dest.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .with_context(|| format!("не удалось создать {}", parent.display()))?;
    }

    let bytes = client
        .get(&task.url)
        .timeout(std::time::Duration::from_secs(60))
        .send()
        .await
        .with_context(|| format!("запрос не удался: {}", task.url))?
        .error_for_status()?
        .bytes()
        .await
        .context("не удалось прочитать тело ответа")?;

    if let Some(expected) = &task.sha1 {
        let actual = hex::encode(Sha1::digest(&bytes));
        if !actual.eq_ignore_ascii_case(expected) {
            anyhow::bail!(
                "несовпадение SHA-1 для {} (ожидался {expected}, получен {actual})",
                task.dest.display()
            );
        }
    }

    let tmp = task.dest.with_extension("part");
    tokio::fs::write(&tmp, &bytes).await?;
    if task.dest.exists() {
        let _ = tokio::fs::remove_file(&task.dest).await;
    }
    tokio::fs::rename(&tmp, &task.dest)
        .await
        .with_context(|| format!("не удалось записать {}", task.dest.display()))?;
    Ok(())
}

/// Скачивает пачку файлов параллельно, пропуская уже корректные (по SHA-1).
pub async fn run<F>(
    client: &Client,
    tasks: Vec<DownloadTask>,
    concurrency: usize,
    on_progress: F,
) -> Result<()>
where
    F: Fn(u32, u32) + Send + Sync + 'static,
{
    let mut seen = HashSet::new();
    let tasks: Vec<DownloadTask> = tasks
        .into_iter()
        .filter(|task| seen.insert(task.dest.clone()))
        .collect();

    let total = tasks.len() as u32;
    if total == 0 {
        return Ok(());
    }

    let done = Arc::new(AtomicU32::new(0));
    let on_progress = Arc::new(on_progress);

    let results = futures::stream::iter(tasks.into_iter().map(|task| {
        let client = client.clone();
        let done = Arc::clone(&done);
        let on_progress = Arc::clone(&on_progress);
        async move {
            let result = download_one(&client, &task).await;
            let downloaded = done.fetch_add(1, Ordering::Relaxed) + 1;
            if downloaded % 25 == 0 || downloaded == total {
                on_progress(downloaded, total);
            }
            result
        }
    }))
    .buffer_unordered(concurrency.max(1))
    .collect::<Vec<_>>()
    .await;

    let failures: Vec<String> = results
        .into_iter()
        .filter_map(|result| result.err().map(|err| format!("{err:#}")))
        .collect();

    if !failures.is_empty() {
        anyhow::bail!(
            "не удалось скачать {} из {total} файлов. Первая ошибка: {}",
            failures.len(),
            failures[0]
        );
    }

    on_progress(total, total);
    Ok(())
}
