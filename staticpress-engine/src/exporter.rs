use crate::checker::check_links;
use crate::discovery::discover_site;
use crate::postcms::{write_postcms_manifest, PageMetadata};
use crate::rewrite::{rewrite_css, rewrite_html_with_options, RewriteOptions};
use crate::seo::write_static_seo_files;
use crate::state::{AssetRecord, Manifest, PageRecord};
use crate::urls::{canonical, is_unnecessary_wp_url, output_path, relative_url, static_url};
use anyhow::{bail, Context, Result};
use chromiumoxide::browser::{Browser, BrowserConfig};
use chromiumoxide::cdp::browser_protocol::emulation::SetDeviceMetricsOverrideParams;
use futures::stream::{self, StreamExt};
use reqwest::header::{ETAG, IF_MODIFIED_SINCE, IF_NONE_MATCH, LAST_MODIFIED};
use reqwest::Client;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tempfile::TempDir;

#[derive(Debug, Clone)]
pub struct BuildOptions {
    pub url: String,
    pub output: PathBuf,
    pub workers: usize,
    pub incremental: bool,
    pub max_pages: usize,
    pub timeout_ms: u64,
    pub only_urls: Vec<String>,
    pub root_relative_urls: bool,
    pub postcms_sync: bool,
}

#[derive(Debug, Clone, Default)]
pub struct ExportSummary {
    pub pages_written: usize,
    pub assets_written: usize,
    pub broken_links: usize,
}

fn find_system_browser() -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    #[cfg(target_os = "windows")]
    {
        for base in [
            r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe",
        ] {
            candidates.push(PathBuf::from(base));
        }
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            candidates.push(PathBuf::from(&local).join(r"Google\Chrome\Application\chrome.exe"));
            candidates.push(PathBuf::from(&local).join(r"Microsoft\Edge\Application\msedge.exe"));
        }
    }
    #[cfg(target_os = "macos")]
    {
        for base in [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
        ] {
            candidates.push(PathBuf::from(base));
        }
    }
    #[cfg(target_os = "linux")]
    {
        for base in [
            "/usr/bin/google-chrome",
            "/usr/bin/chromium",
            "/usr/bin/chromium-browser",
            "/usr/bin/microsoft-edge",
        ] {
            candidates.push(PathBuf::from(base));
        }
    }
    candidates.into_iter().find(|p| p.is_file())
}

pub async fn run_export<F>(options: BuildOptions, on_log: F) -> Result<ExportSummary>
where
    F: Fn(String) + Send + Sync + 'static,
{
    let on_log: Arc<dyn Fn(String) + Send + Sync> = Arc::new(on_log);
    let site_url = format!("{}/", options.url.trim_end_matches('/'));
    fs::create_dir_all(&options.output)?;
    let manifest = Arc::new(Manifest::load(&options.output));

    let client = Client::builder()
        .timeout(Duration::from_secs((options.timeout_ms / 1000 + 30).max(60)))
        .user_agent("StaticPress/0.2 (+https://github.com/)")
        .build()?;

    let mut original_robots = None;
    let mut original_sitemaps = BTreeMap::new();
    let seeds: BTreeMap<String, Option<String>> = if !options.only_urls.is_empty() {
        options
            .only_urls
            .iter()
            .map(|u| canonical(u))
            .filter(|u| !is_unnecessary_wp_url(u, &site_url))
            .map(|u| (u, None))
            .collect()
    } else {
        on_log("Đang quét robots.txt và sitemap…".to_string());
        let discovered = discover_site(&client, &site_url).await?;
        original_robots = discovered.robots_txt;
        original_sitemaps = discovered.sitemaps;
        discovered.seeds
    };
    on_log(format!("Đã tìm thấy {} URL khởi đầu.", seeds.len()));

    let browser_exe = find_system_browser();
    let profile_dir = TempDir::new()?;
    let mut cfg_builder = BrowserConfig::builder()
        .user_data_dir(profile_dir.path())
        .window_size(1440, 900)
        .new_headless_mode()
        .arg("--disable-gpu")
        .arg("--no-sandbox");
    if let Some(exe) = browser_exe {
        on_log(format!("Sử dụng trình duyệt: {}", exe.display()));
        cfg_builder = cfg_builder.chrome_executable(exe);
    } else {
        on_log("Đang khởi chạy trình duyệt Chromium mặc định…".to_string());
    }
    let config = cfg_builder
        .build()
        .map_err(|e| anyhow::anyhow!("Không khởi tạo được trình duyệt Chrome/Edge: {e}"))?;

    let (browser, mut handler) = Browser::launch(config)
        .await
        .context("Không mở được Chrome/Edge. Hãy đảm bảo máy đã cài Google Chrome hoặc Microsoft Edge.")?;

    let handler_task = tokio::spawn(async move {
        while let Some(h) = handler.next().await {
            if let Err(chromiumoxide::error::CdpError::Ws(_)) = h {
                break;
            }
        }
    });

    let follow_links = options.only_urls.is_empty();
    let mut pending = seeds;
    let mut visited: HashSet<String> = HashSet::new();
    let mut all_assets: HashSet<String> = HashSet::new();
    let mut exported_pages: BTreeMap<String, Option<String>> = BTreeMap::new();
    let mut page_metas: BTreeMap<String, PageMetadata> = BTreeMap::new();
    let pages_written = Arc::new(AtomicUsize::new(0));
    let rewrite_opts = RewriteOptions {
        root_relative_urls: options.root_relative_urls,
        postcms_sync: options.postcms_sync,
    };

    let browser = Arc::new(browser);
    while !pending.is_empty() && visited.len() < options.max_pages {
        let batch: Vec<(String, Option<String>)> = pending
            .keys()
            .take(options.workers.max(1))
            .cloned()
            .collect::<Vec<_>>()
            .into_iter()
            .map(|k| {
                let v = pending.remove(&k).flatten();
                (k, v)
            })
            .collect();

        let results = stream::iter(batch)
            .map(|(url, lastmod)| {
                let browser = browser.clone();
                let manifest = manifest.clone();
                let site_url = site_url.clone();
                let output = options.output.clone();
                let incremental = options.incremental;
                let timeout_ms = options.timeout_ms;
                let on_log = on_log.clone();
                let pages_written = pages_written.clone();
                async move {
                    let res = export_single_page(
                        &browser,
                        &manifest,
                        &url,
                        lastmod.as_deref(),
                        &site_url,
                        &output,
                        incremental,
                        timeout_ms,
                        rewrite_opts,
                        &on_log,
                        &pages_written,
                    )
                    .await;
                    (url, lastmod, res)
                }
            })
            .buffer_unordered(options.workers.max(1))
            .collect::<Vec<_>>()
            .await;

        for (url, lastmod, res) in results {
            visited.insert(url.clone());
            match res {
                Ok((final_url, new_pages, new_assets, maybe_meta)) => {
                    exported_pages.insert(final_url.clone(), lastmod);
                    if let Some(meta) = maybe_meta {
                        page_metas.insert(final_url, meta);
                    }
                    all_assets.extend(new_assets);
                    if follow_links {
                        for link in new_pages {
                            if !visited.contains(&link)
                                && !pending.contains_key(&link)
                                && !is_unnecessary_wp_url(&link, &site_url)
                                && visited.len() + pending.len() < options.max_pages
                            {
                                pending.insert(link, None);
                            }
                        }
                    }
                }
                Err(err) => {
                    on_log(format!("LỖI trang {url}: {err}"));
                }
            }
        }
    }

    if let Ok(mut b) = Arc::try_unwrap(browser) {
        let _ = b.close().await;
    }
    handler_task.abort();

    if options.only_urls.is_empty() {
        on_log("Đang tạo/chuyển đổi robots.txt, sitemap_index.xml, page-sitemap.xml…".to_string());
        let sm_images = write_static_seo_files(
            &options.output,
            &site_url,
            &exported_pages,
            original_robots.as_deref(),
            Some(&original_sitemaps),
        );
        all_assets.extend(sm_images);
    } else if !options.output.join("robots.txt").exists()
        || !options.output.join("sitemap_index.xml").exists()
    {
        let mut combined = manifest.all_pages();
        combined.extend(exported_pages);
        write_static_seo_files(&options.output, &site_url, &combined, None, None);
    }

    let initial_assets: HashSet<String> = all_assets
        .into_iter()
        .map(|a| canonical(&a))
        .filter(|a| !is_unnecessary_wp_url(a, &site_url))
        .collect();

    let assets_written = download_assets(
        &client,
        &manifest,
        initial_assets,
        &site_url,
        &options.output,
        options.workers.max(1) * 3,
        options.incremental,
        &on_log,
    )
    .await;

    if options.postcms_sync {
        match write_postcms_manifest(
            &options.output,
            &site_url,
            options.root_relative_urls,
            &page_metas,
        ) {
            Ok(m) => on_log(format!(
                "PostCMS Manifest: builder={}, seo={}, route={}, posts={}",
                m.builder, m.seo_plugin, m.route_pattern, m.post_count
            )),
            Err(e) => on_log(format!("Cảnh báo: không ghi được staticpress.manifest.json: {e}")),
        }
    }

    let broken = check_links(&options.output);
    on_log(format!(
        "Hoàn tất! Đã ghi {} trang, {} asset. Broken links: {}",
        pages_written.load(Ordering::Relaxed),
        assets_written,
        broken.len()
    ));

    Ok(ExportSummary {
        pages_written: pages_written.load(Ordering::Relaxed),
        assets_written,
        broken_links: broken.len(),
    })
}

#[allow(clippy::too_many_arguments)]
async fn export_single_page(
    browser: &Browser,
    manifest: &Manifest,
    url: &str,
    lastmod: Option<&str>,
    site_url: &str,
    output: &Path,
    incremental: bool,
    timeout_ms: u64,
    rewrite_opts: RewriteOptions,
    on_log: &Arc<dyn Fn(String) + Send + Sync>,
    pages_written: &Arc<AtomicUsize>,
) -> Result<(String, HashSet<String>, HashSet<String>, Option<PageMetadata>)> {
    if incremental {
        if let Some(saved) = manifest.get_page(url) {
            let dest = output.join(output_path(url, site_url));
            if dest.exists() && (lastmod.is_none() || saved.lastmod.as_deref() == lastmod) {
                on_log(format!("Không đổi: {url}"));
                return Ok((url.to_string(), HashSet::new(), HashSet::new(), None));
            }
        }
    }

    let page = browser.new_page("about:blank").await?;
    let _ = page
        .execute(
            SetDeviceMetricsOverrideParams::builder()
                .width(1440)
                .height(900)
                .device_scale_factor(1.0)
                .mobile(false)
                .build()
                .unwrap(),
        )
        .await;

    let nav = tokio::time::timeout(Duration::from_millis(timeout_ms), page.goto(url)).await;
    if let Err(_) = nav {
        let _ = page.close().await;
        bail!("Hết thời gian tải trang ({timeout_ms}ms)");
    }
    if let Ok(Err(e)) = nav {
        let _ = page.close().await;
        return Err(e.into());
    }

    // Trigger lazy loaders, give Swiper/GSAP/Lottie time to hydrate,
    // and restore detached Elementor Pro popup templates so mobile menus/popups work statically.
    let settle_js = r#"
    (async () => {
      const h = Math.max(document.body?.scrollHeight || 0, document.documentElement?.scrollHeight || 0);
      for (let y = 0; y < h; y += Math.max(300, window.innerHeight * 0.8)) {
        window.scrollTo(0, y);
        await new Promise(r => setTimeout(r, 120));
      }
      window.scrollTo(0, 0);
      document.querySelectorAll('img[loading="lazy"]').forEach(i => { i.loading = 'eager'; if (i.currentSrc) i.src = i.currentSrc; });
      document.querySelectorAll('[data-src],[data-lazy-src]').forEach(e => { if (!e.src) e.src = e.dataset.src || e.dataset.lazySrc; });
      try {
        const seen = new Set();
        const sources = [
          window.elementorFrontend?.documentsManager?.documents,
          window.elementorProFrontend?.modules?.popup?.documents,
        ];
        for (const docs of sources) {
          if (!docs) continue;
          for (const doc of Object.values(docs)) {
            const el = doc?.$element?.[0] || doc?.element;
            if (!el || seen.has(el)) continue;
            if (el.getAttribute?.('data-elementor-type') !== 'popup') continue;
            seen.add(el);
            if (!document.body.contains(el)) {
              el.setAttribute('data-staticpress-popup', '1');
              document.body.appendChild(el);
            }
          }
        }
      } catch (e) {}
    })()
    "#;
    let _ = tokio::time::timeout(Duration::from_secs(15), page.evaluate(settle_js)).await;
    tokio::time::sleep(Duration::from_millis(1500)).await;

    let html = page.content().await?;
    let final_url = page
        .url()
        .await?
        .map(|u| canonical(&u))
        .unwrap_or_else(|| canonical(url));
    let _ = page.close().await;

    let source_rel = output_path(url, site_url);
    let dest_rel = output_path(&final_url, site_url);
    let final_url_clone = final_url.clone();
    let site_url_owned = site_url.to_string();
    let dest_rel_clone = dest_rel.clone();
    let (rewritten, assets, pages, page_meta) = tokio::task::spawn_blocking(move || {
        rewrite_html_with_options(&html, &final_url_clone, &site_url_owned, &dest_rel_clone, rewrite_opts)
    })
    .await?;

    let dest = output.join(&dest_rel);
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(&dest, &rewritten)?;

    // If WordPress redirected `url` -> `final_url` (e.g. menu slug differs from final page folder),
    // write a clean static redirect stub at the original slug so menu links never 404.
    if source_rel != dest_rel {
        let rel_target = relative_url(&source_rel, &dest_rel, true);
        let canon_target = static_url(&final_url, site_url, Some(true));
        let redirect_html = format!(
            "<!DOCTYPE html>\n<html><head>\n<meta charset=\"utf-8\">\n<meta name=\"robots\" content=\"noindex, follow\">\n<link rel=\"canonical\" href=\"{canon_target}\">\n<meta http-equiv=\"refresh\" content=\"0; url={rel_target}\">\n<script>window.location.replace({rel_json});</script>\n<title>Redirecting…</title>\n</head><body><p>Redirecting to <a href=\"{rel_target}\">{rel_target}</a>…</p></body></html>\n",
            rel_json = serde_json::to_string(&rel_target).unwrap_or_else(|_| format!("\"{rel_target}\"")),
        );
        let source_dest = output.join(&source_rel);
        if let Some(parent) = source_dest.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(&source_dest, redirect_html)?;
        on_log(format!("Redirect: {source_rel} -> {dest_rel}"));
    }

    let mut hasher = Sha256::new();
    hasher.update(rewritten.as_bytes());
    let sha = hex::encode(hasher.finalize());
    manifest.put_page(
        url.to_string(),
        PageRecord {
            file: dest_rel,
            lastmod: lastmod.map(|s| s.to_string()),
            sha256: sha,
        },
    );
    pages_written.fetch_add(1, Ordering::Relaxed);
    on_log(format!("Page: {final_url}"));

    Ok((final_url, pages, assets, Some(page_meta)))
}

#[allow(clippy::too_many_arguments)]
async fn download_assets(
    client: &Client,
    manifest: &Manifest,
    initial: HashSet<String>,
    site_url: &str,
    output: &Path,
    concurrency: usize,
    incremental: bool,
    on_log: &Arc<dyn Fn(String) + Send + Sync>,
) -> usize {
    let mut pending = initial;
    let mut seen: HashSet<String> = HashSet::new();
    let written = Arc::new(AtomicUsize::new(0));

    while !pending.is_empty() {
        let batch: Vec<String> = pending
            .difference(&seen)
            .take(concurrency.max(1))
            .cloned()
            .collect();
        if batch.is_empty() {
            break;
        }
        for u in &batch {
            seen.insert(u.clone());
            pending.remove(u);
        }

        let results = stream::iter(batch)
            .map(|url| {
                let client = client.clone();
                let site_url = site_url.to_string();
                let output = output.to_path_buf();
                let on_log = on_log.clone();
                let written = written.clone();
                async move {
                    let res = download_single_asset(
                        &client,
                        manifest,
                        &url,
                        &site_url,
                        &output,
                        incremental,
                        &on_log,
                        &written,
                    )
                    .await;
                    (url, res)
                }
            })
            .buffer_unordered(concurrency.max(1))
            .collect::<Vec<_>>()
            .await;

        for (url, res) in results {
            match res {
                Ok(deps) => {
                    for dep in deps {
                        if !seen.contains(&dep) && !is_unnecessary_wp_url(&dep, site_url) {
                            pending.insert(dep);
                        }
                    }
                }
                Err(err) => on_log(format!("Asset lỗi {url}: {err}")),
            }
        }
    }

    written.load(Ordering::Relaxed)
}

#[allow(clippy::too_many_arguments)]
async fn download_single_asset(
    client: &Client,
    manifest: &Manifest,
    url: &str,
    site_url: &str,
    output: &Path,
    incremental: bool,
    on_log: &Arc<dyn Fn(String) + Send + Sync>,
    written: &Arc<AtomicUsize>,
) -> Result<HashSet<String>> {
    let url = canonical(url);
    if is_unnecessary_wp_url(&url, site_url) {
        return Ok(HashSet::new());
    }
    let rel = output_path(&url, site_url);
    let target = output.join(&rel);
    let old = manifest.get_asset(&url);

    let mut req = client.get(&url);
    if incremental {
        if let Some(ref rec) = old {
            if let Some(ref etag) = rec.etag {
                req = req.header(IF_NONE_MATCH, etag);
            }
            if let Some(ref lm) = rec.last_modified {
                req = req.header(IF_MODIFIED_SINCE, lm);
            }
        }
    }

    let resp = req.send().await?;
    if resp.status().as_u16() == 304 && target.exists() {
        return Ok(HashSet::new());
    }
    if !resp.status().is_success() {
        bail!("HTTP {}", resp.status().as_u16());
    }

    let etag = resp
        .headers()
        .get(ETAG)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());
    let last_modified = resp
        .headers()
        .get(LAST_MODIFIED)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());
    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();

    let mut bytes = resp.bytes().await?.to_vec();
    let mut deps = HashSet::new();

    if rel.to_ascii_lowercase().ends_with(".css") || content_type.contains("text/css") {
        let text = String::from_utf8_lossy(&bytes).into_owned();
        let url_clone = url.clone();
        let site_url_clone = site_url.to_string();
        let rel_clone = rel.clone();
        let (rewritten, css_deps) = tokio::task::spawn_blocking(move || {
            rewrite_css(&text, &url_clone, &site_url_clone, &rel_clone)
        })
        .await?;
        bytes = rewritten.into_bytes();
        deps = css_deps;
    }

    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(&target, &bytes)?;
    manifest.put_asset(
        url.clone(),
        AssetRecord {
            file: rel,
            etag,
            last_modified,
            size: bytes.len(),
        },
    );
    written.fetch_add(1, Ordering::Relaxed);
    on_log(format!("Asset: {url}"));
    Ok(deps)
}
