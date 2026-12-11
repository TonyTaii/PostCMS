use crate::urls::{canonical, is_internal, is_unnecessary_wp_url, static_url};
use chrono::Utc;
use regex::Regex;
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::Path;
use std::sync::OnceLock;
use url::Url;

const SITEMAP_NS: &str = "http://www.sitemaps.org/schemas/sitemap/0.9";
const IMAGE_NS: &str = "http://www.google.com/schemas/sitemap-image/1.1";

const WP_ROBOTS_RULES: &[&str] = &[
    "/wp-admin/",
    "/wp-admin",
    "/wp-admin/admin-ajax.php",
    "/wp-login.php",
    "/wp-includes/",
    "/wp-includes",
    "/xmlrpc.php",
    "/wp-json/",
    "/wp-json",
    "/?s=",
    "/search/",
];

fn wp_robots_comment_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?i)^#\s*(start|end)\s+(yoast|rank\s*math|aioseo|all in one seo)|^#\s*-{3,}")
            .unwrap()
    })
}

pub fn build_robots_txt(
    site_url: &str,
    original_robots: Option<&str>,
    sitemap_paths: &[&str],
) -> String {
    let root = format!("{}/", site_url.trim_end_matches('/'));
    let sitemaps = if sitemap_paths.is_empty() {
        vec!["sitemap_index.xml"]
    } else {
        sitemap_paths.to_vec()
    };

    let mut cleaned: Vec<String> = Vec::new();
    if let Some(orig) = original_robots {
        for raw in orig.lines() {
            let line = raw.trim();
            if line.is_empty() {
                if cleaned.last().map(|s| !s.is_empty()).unwrap_or(false) {
                    cleaned.push(String::new());
                }
                continue;
            }
            if wp_robots_comment_re().is_match(line) {
                continue;
            }
            let lower = line.to_ascii_lowercase();
            if lower.starts_with("sitemap:") {
                continue;
            }
            if lower.starts_with("disallow:") || lower.starts_with("allow:") {
                if let Some((directive, value)) = line.split_once(':') {
                    let path = value.trim();
                    if WP_ROBOTS_RULES.contains(&path.to_ascii_lowercase().as_str()) {
                        continue;
                    }
                    if directive.eq_ignore_ascii_case("disallow") && path.is_empty() {
                        cleaned.push("Allow: /".to_string());
                        continue;
                    }
                }
            }
            cleaned.push(line.to_string());
        }
    }

    while cleaned.last().map(|s| s.is_empty()).unwrap_or(false) {
        cleaned.pop();
    }

    let has_ua = cleaned
        .iter()
        .any(|l| l.to_ascii_lowercase().starts_with("user-agent:"));
    let has_rule = cleaned.iter().any(|l| {
        let low = l.to_ascii_lowercase();
        low.starts_with("allow:") || low.starts_with("disallow:")
    });
    if !has_ua || !has_rule {
        cleaned = vec!["User-agent: *".to_string(), "Allow: /".to_string()];
    }

    cleaned.push(String::new());
    for sm in sitemaps {
        let full = Url::parse(&root)
            .and_then(|u| u.join(sm.trim_start_matches('/')))
            .map(|u| u.to_string())
            .unwrap_or_else(|_| format!("{root}{sm}"));
        cleaned.push(format!("Sitemap: {full}"));
    }

    cleaned.join("\n") + "\n"
}

#[derive(Default, Clone)]
struct UrlEntry {
    lastmod: Option<String>,
    changefreq: Option<String>,
    priority: Option<String>,
    images: Vec<String>,
}

fn xml_escape(val: &str) -> String {
    val.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn parse_urlset(
    xml_bytes: &[u8],
    site_url: &str,
    exported_static_urls: &BTreeMap<String, Option<String>>,
) -> (BTreeMap<String, UrlEntry>, HashSet<String>) {
    let mut entries = BTreeMap::new();
    let mut image_assets = HashSet::new();

    let Ok(xml_text) = std::str::from_utf8(xml_bytes) else {
        return (entries, image_assets);
    };
    let Ok(doc) = roxmltree::Document::parse(xml_text) else {
        return (entries, image_assets);
    };
    let root = doc.root_element();
    if root.tag_name().name() != "urlset" {
        return (entries, image_assets);
    }

    for url_el in root
        .children()
        .filter(|n| n.is_element() && n.tag_name().name() == "url")
    {
        let mut loc = String::new();
        let mut entry = UrlEntry::default();
        for child in url_el.children().filter(|n| n.is_element()) {
            let text = child.text().unwrap_or("").trim().to_string();
            match child.tag_name().name() {
                "loc" => loc = text,
                "lastmod" if !text.is_empty() => entry.lastmod = Some(text),
                "changefreq" if !text.is_empty() => entry.changefreq = Some(text),
                "priority" if !text.is_empty() => entry.priority = Some(text),
                "image" => {
                    for img_child in child.children().filter(|n| n.is_element()) {
                        if img_child.tag_name().name() == "loc" {
                            let img_loc = img_child.text().unwrap_or("").trim();
                            if !img_loc.is_empty() {
                                let canon_img = canonical(img_loc);
                                if is_internal(&canon_img, site_url)
                                    && !is_unnecessary_wp_url(&canon_img, site_url)
                                {
                                    let target_img = static_url(&canon_img, site_url, Some(false));
                                    image_assets.insert(canon_img);
                                    if !entry.images.contains(&target_img) {
                                        entry.images.push(target_img);
                                    }
                                } else if img_loc.starts_with("http://")
                                    || img_loc.starts_with("https://")
                                {
                                    let owned = img_loc.to_string();
                                    if !entry.images.contains(&owned) {
                                        entry.images.push(owned);
                                    }
                                }
                            }
                        }
                    }
                }
                _ => {}
            }
        }
        if loc.is_empty() {
            continue;
        }
        let canon_loc = canonical(&loc);
        if !is_internal(&canon_loc, site_url) || is_unnecessary_wp_url(&canon_loc, site_url) {
            continue;
        }
        let target_loc = static_url(&canon_loc, site_url, Some(true));
        if !exported_static_urls.contains_key(&target_loc) {
            continue;
        }
        if entry.lastmod.is_none() {
            entry.lastmod = exported_static_urls.get(&target_loc).cloned().flatten();
        }
        entries.insert(target_loc, entry);
    }
    (entries, image_assets)
}

fn render_urlset(entries: &BTreeMap<String, UrlEntry>, site_url: &str) -> String {
    let root_url = format!("{}/", site_url.trim_end_matches('/'));
    let has_images = entries.values().any(|e| !e.images.is_empty());
    let header = if has_images {
        format!(
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<urlset xmlns=\"{SITEMAP_NS}\" xmlns:image=\"{IMAGE_NS}\">"
        )
    } else {
        format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<urlset xmlns=\"{SITEMAP_NS}\">")
    };

    let mut keys: Vec<&String> = entries.keys().collect();
    keys.sort_by(|a, b| {
        let ka = if **a == root_url { 0 } else { 1 };
        let kb = if **b == root_url { 0 } else { 1 };
        (ka, *a).cmp(&(kb, *b))
    });

    let mut lines = vec![header];
    for loc in keys {
        let meta = &entries[loc];
        lines.push("\t<url>".to_string());
        lines.push(format!("\t\t<loc>{}</loc>", xml_escape(loc)));
        if let Some(lm) = &meta.lastmod {
            lines.push(format!("\t\t<lastmod>{}</lastmod>", xml_escape(lm)));
        }
        if let Some(cf) = &meta.changefreq {
            lines.push(format!("\t\t<changefreq>{}</changefreq>", xml_escape(cf)));
        }
        if let Some(pr) = &meta.priority {
            lines.push(format!("\t\t<priority>{}</priority>", xml_escape(pr)));
        }
        for img in &meta.images {
            lines.push("\t\t<image:image>".to_string());
            lines.push(format!("\t\t\t<image:loc>{}</image:loc>", xml_escape(img)));
            lines.push("\t\t</image:image>".to_string());
        }
        lines.push("\t</url>".to_string());
    }
    lines.push("</urlset>\n".to_string());
    lines.join("\n")
}

fn render_sitemap_index(items: &[(String, String)], site_url: &str) -> String {
    let root = format!("{}/", site_url.trim_end_matches('/'));
    let mut lines = vec![
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>".to_string(),
        format!("<sitemapindex xmlns=\"{SITEMAP_NS}\">"),
    ];
    for (name, lastmod) in items {
        let full = Url::parse(&root)
            .and_then(|u| u.join(name.trim_start_matches('/')))
            .map(|u| u.to_string())
            .unwrap_or_else(|_| format!("{root}{name}"));
        lines.push("\t<sitemap>".to_string());
        lines.push(format!("\t\t<loc>{}</loc>", xml_escape(&full)));
        lines.push(format!("\t\t<lastmod>{}</lastmod>", xml_escape(lastmod)));
        lines.push("\t</sitemap>".to_string());
    }
    lines.push("</sitemapindex>\n".to_string());
    lines.join("\n")
}

pub fn write_static_seo_files(
    output: &Path,
    site_url: &str,
    exported_pages: &BTreeMap<String, Option<String>>,
    original_robots: Option<&str>,
    original_sitemaps: Option<&BTreeMap<String, Vec<u8>>>,
) -> HashSet<String> {
    let now_iso = Utc::now().format("%Y-%m-%dT%H:%M:%S+00:00").to_string();
    let mut normalized_pages: BTreeMap<String, Option<String>> = BTreeMap::new();
    for (page_url, lastmod) in exported_pages {
        let canon = canonical(page_url);
        if !is_internal(&canon, site_url) || is_unnecessary_wp_url(&canon, site_url) {
            continue;
        }
        let target = static_url(&canon, site_url, Some(true));
        let existing = normalized_pages.get(&target).cloned().flatten();
        normalized_pages.insert(target, lastmod.clone().or(existing));
    }
    if normalized_pages.is_empty() {
        normalized_pages.insert(format!("{}/", site_url.trim_end_matches('/')), Some(now_iso.clone()));
    }

    let mut sub_sitemaps: BTreeMap<String, BTreeMap<String, UrlEntry>> = BTreeMap::new();
    let mut image_assets = HashSet::new();
    let mut had_sitemap_xml = false;

    if let Some(orig_map) = original_sitemaps {
        for (sm_url, xml_bytes) in orig_map {
            let name = Url::parse(sm_url)
                .ok()
                .and_then(|u| {
                    Path::new(u.path())
                        .file_name()
                        .and_then(|f| f.to_str())
                        .map(|s| s.to_string())
                })
                .unwrap_or_default();
            if name.is_empty() || !name.to_ascii_lowercase().ends_with(".xml") {
                continue;
            }
            if name.eq_ignore_ascii_case("sitemap.xml") {
                had_sitemap_xml = true;
            }
            let (entries, imgs) = parse_urlset(xml_bytes, site_url, &normalized_pages);
            image_assets.extend(imgs);
            if entries.is_empty() {
                continue;
            }
            let target_name = if name.eq_ignore_ascii_case("sitemap.xml")
                || name.eq_ignore_ascii_case("sitemap_index.xml")
            {
                "page-sitemap.xml".to_string()
            } else {
                name
            };
            sub_sitemaps
                .entry(target_name)
                .or_default()
                .extend(entries);
        }
    }

    let mut covered_by_other = HashSet::new();
    for (name, entries) in &sub_sitemaps {
        if name != "page-sitemap.xml" {
            for loc in entries.keys() {
                covered_by_other.insert(loc.clone());
            }
        }
    }

    let page_entries = sub_sitemaps.entry("page-sitemap.xml".to_string()).or_default();
    for (loc, lastmod) in &normalized_pages {
        if !page_entries.contains_key(loc) && !covered_by_other.contains(loc) {
            page_entries.insert(
                loc.clone(),
                UrlEntry {
                    lastmod: Some(lastmod.clone().unwrap_or_else(|| now_iso.clone())),
                    ..Default::default()
                },
            );
        }
    }

    let mut names: Vec<String> = sub_sitemaps.keys().cloned().collect();
    names.sort_by(|a, b| {
        let ka = if a == "page-sitemap.xml" { 0 } else { 1 };
        let kb = if b == "page-sitemap.xml" { 0 } else { 1 };
        (ka, a).cmp(&(kb, b))
    });

    let mut index_items = Vec::new();
    for name in names {
        if let Some(entries) = sub_sitemaps.get(&name) {
            if entries.is_empty() {
                continue;
            }
            let _ = fs::write(output.join(&name), render_urlset(entries, site_url));
            let latest = entries
                .values()
                .filter_map(|e| e.lastmod.clone())
                .max()
                .unwrap_or_else(|| now_iso.clone());
            index_items.push((name, latest));
        }
    }

    let index_xml = render_sitemap_index(&index_items, site_url);
    let _ = fs::write(output.join("sitemap_index.xml"), &index_xml);
    // Always write sitemap.xml alongside sitemap_index.xml for PostCMS & standard crawlers
    let _ = fs::write(output.join("sitemap.xml"), &index_xml);
    let _ = had_sitemap_xml;

    let robots = build_robots_txt(site_url, original_robots, &["sitemap_index.xml"]);
    let _ = fs::write(output.join("robots.txt"), robots);

    image_assets
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_robots_conversion_and_default() {
        let root = "https://example.test/";
        let wp = "# START YOAST BLOCK\nUser-agent: *\nDisallow: /wp-admin/\nDisallow: /private/\nSitemap: https://example.test/sitemap_index.xml\n# END YOAST BLOCK";
        let out = build_robots_txt(root, Some(wp), &["sitemap_index.xml"]);
        assert!(!out.contains("YOAST"));
        assert!(!out.contains("/wp-admin/"));
        assert!(out.contains("Disallow: /private/"));
        assert!(out.contains("Sitemap: https://example.test/sitemap_index.xml"));

        let def = build_robots_txt(root, None, &["sitemap_index.xml"]);
        assert_eq!(
            def,
            "User-agent: *\nAllow: /\n\nSitemap: https://example.test/sitemap_index.xml\n"
        );
    }
}
