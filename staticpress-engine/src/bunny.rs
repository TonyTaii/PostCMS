use anyhow::{bail, Context, Result};
use futures::stream::{self, StreamExt};
use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
use reqwest::Client;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use walkdir::WalkDir;

#[derive(Debug, Clone)]
pub struct BunnyTarget {
    pub access_key: String,
    pub storage_endpoint: String,
}

impl BunnyTarget {
    pub fn upload_url(&self, relative_file: &Path) -> String {
        let root = self.storage_endpoint.trim_end_matches('/');
        let encoded_parts: Vec<String> = relative_file
            .components()
            .map(|c| {
                let s = c.as_os_str().to_string_lossy();
                utf8_percent_encode(&s, NON_ALPHANUMERIC).to_string()
            })
            .collect();
        format!("{root}/{}", encoded_parts.join("/"))
    }
}

pub async fn upload_file(
    client: &Client,
    source: &Path,
    relative_file: &Path,
    target: &BunnyTarget,
) -> Result<()> {
    let bytes = tokio::fs::read(source)
        .await
        .with_context(|| format!("Không đọc được file {}", source.display()))?;
    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    let checksum = hex::encode(hasher.finalize()).to_ascii_uppercase();
    let content_type = mime_guess::from_path(source)
        .first_or_octet_stream()
        .essence_str()
        .to_string();

    let url = target.upload_url(relative_file);
    let resp = client
        .put(&url)
        .header("AccessKey", &target.access_key)
        .header("Content-Type", content_type)
        .header("Checksum", checksum)
        .body(bytes)
        .send()
        .await?;

    let status = resp.status();
    if status.as_u16() != 200 && status.as_u16() != 201 {
        let body = resp.text().await.unwrap_or_default();
        bail!("HTTP {}: {}", status.as_u16(), &body[..body.len().min(300)]);
    }
    Ok(())
}

pub async fn upload_directory<F>(
    source_dir: &Path,
    target: BunnyTarget,
    workers: usize,
    on_event: F,
) -> Result<(usize, usize)>
where
    F: Fn(String) + Send + Sync + 'static,
{
    let source_dir = source_dir.canonicalize().unwrap_or_else(|_| source_dir.to_path_buf());
    let files: Vec<PathBuf> = WalkDir::new(&source_dir)
        .into_iter()
        .filter_map(Result::ok)
        .filter(|e| {
            if !e.path().is_file() {
                return false;
            }
            // Skip internal dotfiles (.staticpress-manifest.json, .DS_Store, .git*, etc.)
            let name = e.file_name().to_string_lossy();
            !name.starts_with('.')
        })
        .map(|e| e.into_path())
        .collect();

    let total = files.len();
    on_event(format!("Đang upload {total} file lên {}…", target.storage_endpoint));

    let client = Client::builder()
        .timeout(std::time::Duration::from_secs(90))
        .build()?;

    let succeeded = Arc::new(AtomicUsize::new(0));
    let failed = Arc::new(AtomicUsize::new(0));
    let on_event = Arc::new(on_event);
    let target = Arc::new(target);

    stream::iter(files)
        .for_each_concurrent(workers.max(1), |file| {
            let client = client.clone();
            let source_dir = source_dir.clone();
            let target = target.clone();
            let succeeded = succeeded.clone();
            let failed = failed.clone();
            let on_event = on_event.clone();
            async move {
                let rel = file.strip_prefix(&source_dir).unwrap_or(&file);
                match upload_file(&client, &file, rel, &target).await {
                    Ok(()) => {
                        let done = succeeded.fetch_add(1, Ordering::Relaxed)
                            + failed.load(Ordering::Relaxed)
                            + 1;
                        on_event(format!("Uploaded ({done}/{total}): {}", rel.display()));
                    }
                    Err(err) => {
                        let done = succeeded.load(Ordering::Relaxed)
                            + failed.fetch_add(1, Ordering::Relaxed)
                            + 1;
                        on_event(format!("ERROR ({done}/{total}) {}: {err}", rel.display()));
                    }
                }
            }
        })
        .await;

    Ok((
        succeeded.load(Ordering::Relaxed),
        failed.load(Ordering::Relaxed),
    ))
}
