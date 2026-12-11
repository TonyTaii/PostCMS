use percent_encoding::percent_decode_str;
use regex::Regex;
use sha1::{Digest, Sha1};
use std::collections::HashSet;
use std::path::Path;
use std::sync::OnceLock;
use url::Url;

pub fn is_asset_extension(ext: &str) -> bool {
    matches!(
        ext.to_ascii_lowercase().as_str(),
        "css"
            | "js"
            | "mjs"
            | "map"
            | "woff"
            | "woff2"
            | "ttf"
            | "otf"
            | "eot"
            | "png"
            | "jpg"
            | "jpeg"
            | "gif"
            | "webp"
            | "avif"
            | "svg"
            | "ico"
            | "mp4"
            | "webm"
            | "ogg"
            | "mp3"
            | "wav"
            | "pdf"
            | "xml"
            | "txt"
            | "json"
    )
}

const WP_BLOCKED_PREFIXES: &[&str] = &["/wp-json", "/wp-admin"];

const WP_BLOCKED_PATHS: &[&str] = &[
    "/wp-login.php",
    "/wp-signup.php",
    "/wp-activate.php",
    "/wp-cron.php",
    "/wp-trackback.php",
    "/wp-comments-post.php",
    "/wp-links-opml.php",
    "/xmlrpc.php",
    "/wp-includes/wlwmanifest.xml",
];

const WP_BLOCKED_QUERY_KEYS: &[&str] = &[
    "rest_route",
    "replytocom",
    "preview",
    "preview_id",
    "preview_nonce",
    "customize_changeset_uuid",
    "customize_theme",
    "wp_scrape_key",
    "rsd",
];

fn multi_slash_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"/{2,}").unwrap())
}

fn whitespace_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"[ \t]+").unwrap())
}

/// Remove fragment and normalise path while retaining query strings.
pub fn canonical(raw: &str) -> String {
    let Ok(mut parsed) = Url::parse(raw) else {
        return raw.to_string();
    };
    parsed.set_fragment(None);
    let path = parsed.path();
    let collapsed = if path.is_empty() {
        "/".to_string()
    } else {
        multi_slash_re().replace_all(path, "/").into_owned()
    };
    parsed.set_path(&collapsed);
    parsed.to_string()
}

pub fn is_internal(raw: &str, site_url: &str) -> bool {
    let (Ok(u), Ok(root)) = (Url::parse(raw), Url::parse(site_url)) else {
        return false;
    };
    matches!(u.scheme(), "http" | "https")
        && u.host_str().map(|h| h.to_ascii_lowercase())
            == root.host_str().map(|h| h.to_ascii_lowercase())
        && u.port_or_known_default() == root.port_or_known_default()
}

pub fn is_asset(raw: &str) -> bool {
    let Ok(u) = Url::parse(raw) else {
        return false;
    };
    let path = u.path();
    Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .map(is_asset_extension)
        .unwrap_or(false)
}

fn posix_normpath(path: &str) -> String {
    let mut stack: Vec<&str> = Vec::new();
    for seg in path.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                stack.pop();
            }
            other => stack.push(other),
        }
    }
    stack.join("/")
}

/// Produce a deterministic POSIX relative output path for a document or asset URL.
pub fn output_path(raw: &str, _site_url: &str) -> String {
    let Ok(parsed) = Url::parse(raw) else {
        return "index.html".to_string();
    };
    let decoded = percent_decode_str(parsed.path()).decode_utf8_lossy().into_owned();
    let mut rel = posix_normpath(&decoded);
    if rel.is_empty() || rel == "." {
        rel = "index.html".to_string();
    }
    let ext = Path::new(&rel)
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase());
    if ext.is_none() {
        rel = format!("{}/index.html", rel.trim_end_matches('/'));
    }
    rel = rel
        .split('/')
        .map(|part| whitespace_re().replace_all(part, "-").into_owned())
        .collect::<Vec<_>>()
        .join("/");

    if let Some(query) = parsed.query() {
        if !query.is_empty() {
            let mut hasher = Sha1::new();
            hasher.update(query.as_bytes());
            let digest = hex::encode(hasher.finalize());
            let short = &digest[..10];
            let p = Path::new(&rel);
            let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("index");
            let suffix = p
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| format!(".{e}"))
                .unwrap_or_default();
            let new_name = format!("{stem}--q-{short}{suffix}");
            rel = match p.parent().and_then(|pp| pp.to_str()) {
                Some(parent) if !parent.is_empty() => format!("{parent}/{new_name}"),
                _ => new_name,
            };
        }
    }
    rel
}

pub fn root_relative_url(to_file: &str, is_page: bool) -> String {
    let trimmed = to_file.trim_start_matches('/');
    if is_page {
        if trimmed == "index.html" || trimmed.is_empty() {
            return "/".to_string();
        }
        if let Some(stripped) = trimmed.strip_suffix("/index.html") {
            return format!("/{stripped}/");
        }
    }
    format!("/{trimmed}")
}

pub fn relative_url(from_file: &str, to_file: &str, is_page: bool) -> String {
    let from_dir = match from_file.rfind('/') {
        Some(idx) => &from_file[..idx],
        None => "",
    };
    let from_parts: Vec<&str> = if from_dir.is_empty() {
        Vec::new()
    } else {
        from_dir.split('/').collect()
    };
    let to_parts: Vec<&str> = to_file.split('/').collect();

    let mut common = 0;
    while common < from_parts.len()
        && common < to_parts.len()
        && from_parts[common] == to_parts[common]
    {
        common += 1;
    }

    let mut rel_parts: Vec<&str> = Vec::new();
    for _ in common..from_parts.len() {
        rel_parts.push("..");
    }
    for part in &to_parts[common..] {
        rel_parts.push(*part);
    }
    let rel = rel_parts.join("/");

    if is_page {
        if rel == "index.html" {
            return if from_dir.is_empty() {
                "/".to_string()
            } else {
                "./".to_string()
            };
        }
        if let Some(stripped) = rel.strip_suffix("/index.html") {
            return format!("{stripped}/");
        }
    }
    rel
}

pub fn resolve(raw: &str, base: &str) -> Option<String> {
    let trimmed = raw.trim().trim_matches(|c| c == '"' || c == '\'');
    if trimmed.is_empty()
        || trimmed.starts_with('#')
        || trimmed.starts_with("data:")
        || trimmed.starts_with("javascript:")
        || trimmed.starts_with("mailto:")
        || trimmed.starts_with("tel:")
        || trimmed.starts_with("blob:")
    {
        return None;
    }
    let base_url = Url::parse(base).ok()?;
    let joined = base_url.join(trimmed).ok()?;
    Some(canonical(joined.as_str()))
}

pub fn static_url(raw: &str, site_url: &str, is_page: Option<bool>) -> String {
    let target = output_path(raw, site_url);
    let page = is_page.unwrap_or_else(|| !is_asset(raw));
    let mut rel = target;
    if page {
        if rel == "index.html" {
            rel.clear();
        } else if let Some(stripped) = rel.strip_suffix("/index.html") {
            rel = format!("{stripped}/");
        }
    }
    let root = format!("{}/", site_url.trim_end_matches('/'));
    Url::parse(&root)
        .and_then(|u| u.join(&rel))
        .map(|u| u.to_string())
        .unwrap_or_else(|_| format!("{root}{rel}"))
}

pub fn is_unnecessary_wp_url(raw: &str, site_url: &str) -> bool {
    if !is_internal(raw, site_url) {
        return false;
    }
    let Ok(parsed) = Url::parse(raw) else {
        return false;
    };
    let path_lower = parsed.path().to_ascii_lowercase();
    let trimmed = path_lower.trim_end_matches('/');
    let trimmed = if trimmed.is_empty() { "/" } else { trimmed };

    if WP_BLOCKED_PATHS.contains(&trimmed) {
        return true;
    }
    for prefix in WP_BLOCKED_PREFIXES {
        if trimmed == *prefix || trimmed.starts_with(&format!("{prefix}/")) {
            return true;
        }
    }
    if trimmed == "/feed"
        || trimmed.ends_with("/feed")
        || trimmed == "/trackback"
        || trimmed.ends_with("/trackback")
    {
        return true;
    }
    if parsed.query().is_some() {
        let keys: HashSet<String> = parsed
            .query_pairs()
            .map(|(k, _)| k.to_ascii_lowercase())
            .collect();
        for blocked in WP_BLOCKED_QUERY_KEYS {
            if keys.contains(*blocked) {
                return true;
            }
        }
        if trimmed == "/" && (keys.contains("p") || keys.contains("page_id") || keys.contains("s")) {
            return true;
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_paths_and_relative_urls() {
        let root = "https://example.test/";
        assert_eq!(output_path(root, root), "index.html");
        assert_eq!(output_path("https://example.test/gioi-thieu/", root), "gioi-thieu/index.html");
        assert_eq!(
            output_path("https://example.test/wp-content/uploads/hinh%20anh%20dep.jpg", root),
            "wp-content/uploads/hinh-anh-dep.jpg"
        );
        assert!(output_path("https://example.test/?s=hello", root).starts_with("index--q-"));
        assert_eq!(relative_url("index.html", "index.html", true), "/");
        assert_eq!(relative_url("index.html", "vi-tri/index.html", true), "vi-tri/");
        assert_eq!(relative_url("vi-tri/index.html", "index.html", true), "../");
        assert_eq!(relative_url("vi-tri/index.html", "gioi-thieu/index.html", true), "../gioi-thieu/");
    }

    #[test]
    fn test_static_url_and_wp_filter() {
        let root = "https://example.test/";
        assert_eq!(
            static_url("https://example.test/wp-content/uploads/hinh%20anh.jpg", root, Some(false)),
            "https://example.test/wp-content/uploads/hinh-anh.jpg"
        );
        assert!(is_unnecessary_wp_url("https://example.test/wp-json/wp/v2/pages/32/", root));
        assert!(is_unnecessary_wp_url("https://example.test/xmlrpc.php?rsd", root));
        assert!(is_unnecessary_wp_url("https://example.test/feed/", root));
        assert!(is_unnecessary_wp_url("https://example.test/?p=42", root));
        assert!(!is_unnecessary_wp_url("https://example.test/gioi-thieu/", root));
    }
}
