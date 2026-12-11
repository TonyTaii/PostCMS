use anyhow::{bail, Context, Result};
use futures::stream::{self, StreamExt};
use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
use reqwest::Client;
use serde::Deserialize;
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

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct BunnyStorageObject {
    object_name: String,
    #[serde(default)]
    is_directory: bool,
    #[serde(default)]
    length: u64,
    #[serde(default)]
    checksum: Option<String>,
}

#[derive(Debug, Clone)]
struct RemoteFileEntry {
    rel_posix: String,
    length: u64,
    checksum: Option<String>,
}

fn encode_posix_path(rel_posix: &str) -> String {
    rel_posix
        .split('/')
        .filter(|s| !s.is_empty())
        .map(|seg| utf8_percent_encode(seg, NON_ALPHANUMERIC).to_string())
        .collect::<Vec<_>>()
        .join("/")
}

fn safe_join_rel(target_dir: &Path, rel_posix: &str) -> Option<PathBuf> {
    let mut out = target_dir.to_path_buf();
    let mut has_part = false;
    for seg in rel_posix.split('/') {
        if seg.is_empty() || seg == "." {
            continue;
        }
        if seg == ".." || seg.contains('\\') {
            return None;
        }
        out.push(seg);
        has_part = true;
    }
    if has_part { Some(out) } else { None }
}

async fn list_remote_files<F>(
    client: &Client,
    target: &BunnyTarget,
    on_event: &F,
) -> Result<Vec<RemoteFileEntry>>
where
    F: Fn(String) + Send + Sync,
{
    let root = target.storage_endpoint.trim_end_matches('/');
    let mut queue: Vec<String> = vec![String::new()];
    let mut files: Vec<RemoteFileEntry> = Vec::new();
    let mut dirs_scanned = 0usize;

    while let Some(dir) = queue.pop() {
        let url = if dir.is_empty() {
            format!("{root}/")
        } else {
            format!("{root}/{}/", encode_posix_path(&dir))
        };

        let resp = client
            .get(&url)
            .header("AccessKey", &target.access_key)
            .header("Accept", "application/json")
            .send()
            .await
            .with_context(|| format!("Không liệt kê được thư mục Bunny: {url}"))?;

        let status = resp.status();
        if !status.is_success() {
            let body = resp.text().await.unwrap_or_default();
            bail!(
                "Bunny list HTTP {} tại {}: {}",
                status.as_u16(),
                if dir.is_empty() { "/" } else { &dir },
                &body[..body.len().min(300)]
            );
        }

        let items: Vec<BunnyStorageObject> = resp
            .json()
            .await
            .with_context(|| format!("JSON không hợp lệ từ Bunny Storage tại {url}"))?;

        dirs_scanned += 1;
        if dirs_scanned == 1 || dirs_scanned % 10 == 0 {
            on_event(format!(
                "Đang quét Bunny Storage ({dirs_scanned} thư mục, {} file)...",
                files.len()
            ));
        }

        for item in items {
            let name = item.object_name.trim_matches('/');
            if name.is_empty() || name == "." || name == ".." {
                continue;
            }
            let rel = if dir.is_empty() {
                name.to_string()
            } else {
                format!("{dir}/{name}")
            };
            if item.is_directory {
                queue.push(rel);
            } else {
                files.push(RemoteFileEntry {
                    rel_posix: rel,
                    length: item.length,
                    checksum: item.checksum.filter(|c| !c.trim().is_empty()),
                });
            }
        }
    }

    Ok(files)
}

async fn local_file_matches(local_path: &Path, entry: &RemoteFileEntry) -> bool {
    let meta = match tokio::fs::metadata(local_path).await {
        Ok(m) if m.is_file() => m,
        _ => return false,
    };
    if meta.len() != entry.length {
        return false;
    }
    if let Some(ref expected_hex) = entry.checksum {
        if let Ok(bytes) = tokio::fs::read(local_path).await {
            let mut hasher = Sha256::new();
            hasher.update(&bytes);
            let actual = hex::encode(hasher.finalize()).to_ascii_uppercase();
            return actual.eq_ignore_ascii_case(expected_hex.trim());
        }
        return false;
    }
    true
}

pub async fn download_directory<F>(
    target_dir: &Path,
    target: BunnyTarget,
    workers: usize,
    on_event: F,
) -> Result<(usize, usize, usize)>
where
    F: Fn(String) + Send + Sync + 'static,
{
    tokio::fs::create_dir_all(target_dir)
        .await
        .with_context(|| format!("Không tạo được thư mục đích {}", target_dir.display()))?;

    let client = Client::builder()
        .timeout(std::time::Duration::from_secs(120))
        .build()?;

    on_event(format!(
        "Đang kết nối Bunny Storage {} để quét danh sách file...",
        target.storage_endpoint
    ));

    let files = list_remote_files(&client, &target, &on_event).await?;
    let total = files.len();
    on_event(format!(
        "Tìm thấy {total} file trên Bunny Storage. Bắt đầu đồng bộ về {}...",
        target_dir.display()
    ));

    let downloaded = Arc::new(AtomicUsize::new(0));
    let skipped = Arc::new(AtomicUsize::new(0));
    let failed = Arc::new(AtomicUsize::new(0));
    let on_event = Arc::new(on_event);
    let target = Arc::new(target);
    let target_dir = target_dir.to_path_buf();

    stream::iter(files)
        .for_each_concurrent(workers.max(1), |entry| {
            let client = client.clone();
            let target_dir = target_dir.clone();
            let target = target.clone();
            let downloaded = downloaded.clone();
            let skipped = skipped.clone();
            let failed = failed.clone();
            let on_event = on_event.clone();
            async move {
                let Some(local_path) = safe_join_rel(&target_dir, &entry.rel_posix) else {
                    failed.fetch_add(1, Ordering::Relaxed);
                    on_event(format!("SKIP unsafe path: {}", entry.rel_posix));
                    return;
                };

                if local_file_matches(&local_path, &entry).await {
                    let s = skipped.fetch_add(1, Ordering::Relaxed) + 1;
                    let d = downloaded.load(Ordering::Relaxed);
                    let f = failed.load(Ordering::Relaxed);
                    if (s + d + f) % 50 == 0 || (s + d + f) == total {
                        on_event(format!(
                            "Đã kiểm tra {}/{total} (tải mới: {d}, giữ nguyên: {s}, lỗi: {f})",
                            s + d + f
                        ));
                    }
                    return;
                }

                let root = target.storage_endpoint.trim_end_matches('/');
                let url = format!("{root}/{}", encode_posix_path(&entry.rel_posix));
                let res: Result<()> = async {
                    let resp = client
                        .get(&url)
                        .header("AccessKey", &target.access_key)
                        .send()
                        .await?;
                    let status = resp.status();
                    if !status.is_success() {
                        bail!("HTTP {}", status.as_u16());
                    }
                    let bytes = resp.bytes().await?;
                    if let Some(parent) = local_path.parent() {
                        tokio::fs::create_dir_all(parent).await?;
                    }
                    tokio::fs::write(&local_path, &bytes).await?;
                    Ok(())
                }
                .await;

                match res {
                    Ok(()) => {
                        let d = downloaded.fetch_add(1, Ordering::Relaxed) + 1;
                        let s = skipped.load(Ordering::Relaxed);
                        let f = failed.load(Ordering::Relaxed);
                        on_event(format!(
                            "Downloaded ({}/{total}): {}",
                            d + s + f,
                            entry.rel_posix
                        ));
                    }
                    Err(err) => {
                        let f = failed.fetch_add(1, Ordering::Relaxed) + 1;
                        let d = downloaded.load(Ordering::Relaxed);
                        let s = skipped.load(Ordering::Relaxed);
                        on_event(format!(
                            "ERROR ({}/{total}) {}: {err}",
                            d + s + f,
                            entry.rel_posix
                        ));
                    }
                }
            }
        })
        .await;

    Ok((
        downloaded.load(Ordering::Relaxed),
        skipped.load(Ordering::Relaxed),
        failed.load(Ordering::Relaxed),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_safe_join_rel_blocks_traversal() {
        let base = Path::new("/tmp/site");
        assert!(safe_join_rel(base, "../etc/passwd").is_none());
        assert!(safe_join_rel(base, "a/../../b").is_none());
        let ok = safe_join_rel(base, "wp-content/uploads/2026/a.webp").unwrap();
        assert_eq!(ok, base.join("wp-content").join("uploads").join("2026").join("a.webp"));
    }
}
