use chrono::Utc;
use kuchikiki::NodeRef;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageMetadata {
    pub file: String,
    pub url: String,
    pub is_post: bool,
    pub has_content_slot: bool,
    pub has_grid_slot: bool,
    pub builder: Option<String>,
    pub seo_plugin: Option<String>,
    pub title: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PostCmsManifest {
    pub schema_version: u32,
    pub generator: String,
    pub generated_at: String,
    pub site_url: String,
    pub root_relative_urls: bool,
    pub builder: String,
    pub seo_plugin: String,
    pub route_pattern: String,
    pub sample_post_path: Option<String>,
    pub post_count: usize,
    pub post_paths: Vec<String>,
    pub page_count: usize,
    pub assets_dirs: Vec<String>,
}

fn get_attr(node: &NodeRef, name: &str) -> Option<String> {
    node.as_element()
        .and_then(|el| el.attributes.borrow().get(name).map(|v| v.to_string()))
}

fn set_attr(node: &NodeRef, name: &str, val: &str) {
    if let Some(el) = node.as_element() {
        el.attributes.borrow_mut().insert(name, val.to_string());
    }
}

fn remove_attr(node: &NodeRef, name: &str) {
    if let Some(el) = node.as_element() {
        el.attributes.borrow_mut().remove(name);
    }
}

fn tag_name(node: &NodeRef) -> Option<String> {
    node.as_element()
        .map(|el| el.name.local.as_ref().to_ascii_lowercase())
}

fn has_class(node: &NodeRef, needle: &str) -> bool {
    get_attr(node, "class")
        .map(|c| c.split_whitespace().any(|cls| cls.eq_ignore_ascii_case(needle)))
        .unwrap_or(false)
}

fn class_contains(node: &NodeRef, substr: &str) -> bool {
    get_attr(node, "class")
        .map(|c| c.to_ascii_lowercase().contains(&substr.to_ascii_lowercase()))
        .unwrap_or(false)
}

/// Detect WordPress page builder from raw HTML before WP generator/comment cleanup.
pub fn detect_builder(raw_html: &str) -> Option<String> {
    let lower = raw_html.to_ascii_lowercase();
    if lower.contains("data-elementor-type")
        || lower.contains("elementor-widget")
        || lower.contains("wp-content/plugins/elementor")
    {
        return Some("elementor".to_string());
    }
    if lower.contains("breakdance")
        || lower.contains("bde-section")
        || lower.contains("wp-content/plugins/breakdance")
    {
        return Some("breakdance".to_string());
    }
    if lower.contains("et_pb_section") || lower.contains("wp-content/themes/divi") {
        return Some("divi".to_string());
    }
    if lower.contains("wp-content/themes/flatsome") || lower.contains("ux-builder") {
        return Some("flatsome".to_string());
    }
    if lower.contains("brxe-") || lower.contains("wp-content/themes/bricks") {
        return Some("bricks".to_string());
    }
    if lower.contains("vc_row") || lower.contains("wpb_wrapper") {
        return Some("wpbakery".to_string());
    }
    if lower.contains("wp-block-") {
        return Some("gutenberg".to_string());
    }
    None
}

/// Detect SEO plugin (Yoast / RankMath / AIOSEO) from raw HTML before WP comment cleanup.
pub fn detect_seo_plugin(raw_html: &str) -> Option<String> {
    let lower = raw_html.to_ascii_lowercase();
    if lower.contains("yoast seo") || lower.contains("yoast-schema-graph") {
        return Some("yoast".to_string());
    }
    if lower.contains("rank math") || lower.contains("rank-math-schema") {
        return Some("rankmath".to_string());
    }
    if lower.contains("all in one seo") || lower.contains("aioseo") {
        return Some("aioseo".to_string());
    }
    None
}

/// Detect whether the parsed document represents a WordPress single post/article.
pub fn detect_is_post(doc: &NodeRef, page_file: &str) -> bool {
    let norm = page_file.replace('\\', "/");
    let trimmed = norm.trim_end_matches("/index.html").trim_matches('/');
    let segs: Vec<&str> = trimmed.split('/').filter(|s| !s.is_empty()).collect();
    if segs.is_empty()
        || norm == "index.html"
        || norm.starts_with("category/")
        || norm.starts_with("tag/")
        || norm.starts_with("author/")
        || norm.starts_with("page/")
    {
        return false;
    }
    // Reject pagination pages (e.g. tin-tuc/3/index.html, news/2/index.html)
    if let Some(last) = segs.last() {
        if last.chars().all(|c| c.is_ascii_digit()) {
            return false;
        }
    }
    // Reject top-level archive / utility pages (e.g. tin-tuc/index.html, news/index.html, lien-he/index.html)
    if segs.len() == 1 {
        let s = segs[0].to_ascii_lowercase();
        if matches!(
            s.as_str(),
            "news"
                | "tin-tuc"
                | "blog"
                | "bai-viet"
                | "su-kien"
                | "lien-he"
                | "contact"
                | "gioi-thieu"
                | "about"
        ) {
            return false;
        }
    }

    for node in doc.descendants() {
        let Some(name) = tag_name(&node) else {
            continue;
        };
        if name == "body" {
            if has_class(&node, "single-post")
                || (has_class(&node, "single") && has_class(&node, "post-template-default"))
                || has_class(&node, "type-post")
            {
                return true;
            }
            let body_cls = get_attr(&node, "class").unwrap_or_default().to_ascii_lowercase();
            let is_wp_page = body_cls.split_whitespace().any(|c| {
                c == "page"
                    || c == "page-template"
                    || c == "page-template-default"
                    || c.starts_with("page-id-")
                    || c == "archive"
                    || c == "paged"
                    || c == "category"
                    || c == "blog"
            });
            if is_wp_page {
                return false;
            }
        } else if name == "meta" {
            let prop = get_attr(&node, "property")
                .or_else(|| get_attr(&node, "name"))
                .unwrap_or_default()
                .to_ascii_lowercase();
            let content = get_attr(&node, "content")
                .unwrap_or_default()
                .to_ascii_lowercase();
            if prop == "og:type" && content == "article" {
                return true;
            }
        } else if name == "script" {
            let stype = get_attr(&node, "type")
                .unwrap_or_default()
                .to_ascii_lowercase();
            if stype == "application/ld+json" {
                let text = node.text_contents();
                if text.contains(r#""Article""#)
                    || text.contains(r#""NewsArticle""#)
                    || text.contains(r#""BlogPosting""#)
                {
                    return true;
                }
            }
        }
    }
    false
}

/// Clean frozen Swiper / Carousel runtime DOM artifacts captured by headless Chrome
/// so Swiper can re-initialize cleanly and PostCMS can inject dynamic JSON cards.
pub fn clean_frozen_swiper_dom(doc: &NodeRef) {
    let runtime_swiper_classes = [
        "swiper-initialized",
        "swiper-pointer-events",
        "swiper-watch-progress",
        "swiper-backface-hidden",
    ];
    let runtime_slide_classes = [
        "swiper-slide-active",
        "swiper-slide-prev",
        "swiper-slide-next",
        "swiper-slide-visible",
        "swiper-slide-fully-visible",
    ];

    let all_nodes: Vec<NodeRef> = doc.descendants().collect();
    for node in all_nodes {
        let Some(_) = node.as_element() else {
            continue;
        };

        // 1. Remove duplicated loop slides created by Swiper runtime
        if has_class(&node, "swiper-slide-duplicate") {
            node.detach();
            continue;
        }

        // 2. Clean runtime classes on .swiper / .swiper-container
        if has_class(&node, "swiper") || has_class(&node, "swiper-container") {
            if let Some(cls) = get_attr(&node, "class") {
                let cleaned: Vec<&str> = cls
                    .split_whitespace()
                    .filter(|c| !runtime_swiper_classes.iter().any(|r| c.eq_ignore_ascii_case(r)))
                    .collect();
                set_attr(&node, "class", &cleaned.join(" "));
            }
        }

        // 3. Reset frozen transform/transition on .swiper-wrapper
        if has_class(&node, "swiper-wrapper") {
            if let Some(style) = get_attr(&node, "style") {
                let kept: Vec<&str> = style
                    .split(';')
                    .map(|s| s.trim())
                    .filter(|s| !s.is_empty())
                    .filter(|s| {
                        let low = s.to_ascii_lowercase();
                        !low.starts_with("transform:")
                            && !low.starts_with("transition-duration:")
                            && !low.starts_with("-webkit-transform:")
                    })
                    .collect();
                if kept.is_empty() {
                    remove_attr(&node, "style");
                } else {
                    set_attr(&node, "style", &kept.join("; "));
                }
            }
        }

        // 4. Clean frozen slide state on .swiper-slide
        if has_class(&node, "swiper-slide") {
            if let Some(cls) = get_attr(&node, "class") {
                let cleaned: Vec<&str> = cls
                    .split_whitespace()
                    .filter(|c| !runtime_slide_classes.iter().any(|r| c.eq_ignore_ascii_case(r)))
                    .collect();
                set_attr(&node, "class", &cleaned.join(" "));
            }
            remove_attr(&node, "aria-hidden");
            remove_attr(&node, "inert");
            if let Some(style) = get_attr(&node, "style") {
                let kept: Vec<&str> = style
                    .split(';')
                    .map(|s| s.trim())
                    .filter(|s| !s.is_empty())
                    .filter(|s| {
                        let low = s.to_ascii_lowercase();
                        !low.starts_with("width:") && !low.starts_with("margin-right:")
                    })
                    .collect();
                if kept.is_empty() {
                    remove_attr(&node, "style");
                } else {
                    set_attr(&node, "style", &kept.join("; "));
                }
            }
        }
    }
}

/// Non-destructively attach `data-postcms-*` attributes so PostCMS Template Studio
/// can identify post content, title, post grids, cards, and related sections in 0.01s.
/// Returns (has_content_slot, has_grid_slot).
pub fn tag_postcms_slots(doc: &NodeRef, is_post: bool) -> (bool, bool) {
    let mut has_content_slot = false;
    let mut has_grid_slot = false;
    let mut tagged_title = false;

    let all_nodes: Vec<NodeRef> = doc.descendants().collect();

    // 1. Tag Elementor Loop Grids / Carousels (`.e-loop-item` cards)
    for node in &all_nodes {
        if has_class(node, "e-loop-item") {
            set_attr(node, "data-postcms-card", "1");
            if let Some(parent) = node.parent() {
                if is_post {
                    set_attr(&parent, "data-postcms-related", "1");
                } else {
                    set_attr(&parent, "data-postcms-grid", "1");
                    has_grid_slot = true;
                }
            }
        }
    }

    // 2. Tag standard multi-card `<article>` / `.post-item` grids if not already tagged
    if !has_grid_slot {
        for node in &all_nodes {
            let Some(el_name) = tag_name(node) else {
                continue;
            };
            if !matches!(el_name.as_str(), "div" | "section" | "ul" | "main") {
                continue;
            }
            let card_children: Vec<NodeRef> = node
                .children()
                .filter(|c| {
                    tag_name(c).as_deref() == Some("article")
                        || has_class(c, "post-item")
                        || has_class(c, "elementor-post")
                        || has_class(c, "et_pb_post")
                        || has_class(c, "bde-loop-item")
                })
                .collect();
            if card_children.len() >= 2 {
                if is_post {
                    set_attr(node, "data-postcms-related", "1");
                } else {
                    set_attr(node, "data-postcms-grid", "1");
                    has_grid_slot = true;
                }
                for card in card_children {
                    set_attr(&card, "data-postcms-card", "1");
                }
            }
        }
    }

    // 3. On single posts, tag title, main content, and related section
    if is_post {
        for node in &all_nodes {
            let Some(name) = tag_name(node) else {
                continue;
            };
            if !tagged_title && name == "h1" {
                let text_len = node.text_contents().trim().len();
                if text_len >= 6 {
                    set_attr(node, "data-postcms-title", "1");
                    tagged_title = true;
                }
            }
            if !has_content_slot {
                let is_content_el = has_class(node, "entry-content")
                    || has_class(node, "post-content")
                    || has_class(node, "elementor-widget-theme-post-content")
                    || has_class(node, "bde-post-content")
                    || has_class(node, "et_pb_post_content")
                    || has_class(node, "brxe-post-content")
                    || has_class(node, "single-post-content");
                if is_content_el {
                    set_attr(node, "data-postcms-content", "1");
                    has_content_slot = true;
                }
            }
            if class_contains(node, "related-post") || class_contains(node, "related_post") {
                set_attr(node, "data-postcms-related", "1");
            }
        }
    }

    (has_content_slot, has_grid_slot)
}

/// Infer the most likely PostCMS route pattern from exported post file paths.
pub fn infer_route_pattern(post_paths: &[String]) -> String {
    if post_paths.is_empty() {
        return "/{slug}".to_string();
    }
    let mut prefix_counts: HashMap<String, usize> = HashMap::new();
    let mut root_slug_count = 0usize;

    for path in post_paths {
        let norm = path.replace('\\', "/");
        let trimmed = norm.trim_end_matches("/index.html").trim_matches('/');
        let segs: Vec<&str> = trimmed.split('/').filter(|s| !s.is_empty()).collect();
        match segs.len() {
            1 => root_slug_count += 1,
            2 => {
                let prefix = segs[0].to_ascii_lowercase();
                *prefix_counts.entry(prefix).or_insert(0) += 1;
            }
            _ => {}
        }
    }

    if let Some((best_prefix, best_count)) = prefix_counts.iter().max_by_key(|(_, c)| *c) {
        if *best_count > root_slug_count {
            if matches!(
                best_prefix.as_str(),
                "news" | "tin-tuc" | "blog" | "posts" | "bai-viet" | "articles" | "kien-thuc"
            ) {
                return format!("/{best_prefix}/{{slug}}");
            }
            if prefix_counts.len() == 1 {
                return format!("/{best_prefix}/{{slug}}");
            }
            return "/{category}/{slug}".to_string();
        }
    }

    "/{slug}".to_string()
}

/// Write `staticpress.manifest.json` at the root of the static output directory
/// for instant 0.01s consumption by PostCMS Template Studio and Migration Center.
pub fn write_postcms_manifest(
    output: &Path,
    site_url: &str,
    root_relative_urls: bool,
    page_metas: &BTreeMap<String, PageMetadata>,
) -> std::io::Result<PostCmsManifest> {
    let mut builder_counts: HashMap<String, usize> = HashMap::new();
    let mut seo_counts: HashMap<String, usize> = HashMap::new();
    let mut post_paths: Vec<String> = Vec::new();
    let mut sample_post_path: Option<String> = None;

    for meta in page_metas.values() {
        if let Some(ref b) = meta.builder {
            *builder_counts.entry(b.clone()).or_insert(0) += 1;
        }
        if let Some(ref s) = meta.seo_plugin {
            *seo_counts.entry(s.clone()).or_insert(0) += 1;
        }
        if meta.is_post {
            post_paths.push(meta.file.clone());
            if sample_post_path.is_none() || meta.has_content_slot {
                if sample_post_path.is_none() {
                    sample_post_path = Some(meta.file.clone());
                } else if meta.has_content_slot {
                    // Prefer a post where we confirmed `data-postcms-content`
                    let current_is_confirmed = sample_post_path
                        .as_ref()
                        .and_then(|p| page_metas.values().find(|m| &m.file == p))
                        .map(|m| m.has_content_slot)
                        .unwrap_or(false);
                    if !current_is_confirmed {
                        sample_post_path = Some(meta.file.clone());
                    }
                }
            }
        }
    }
    post_paths.sort();
    post_paths.dedup();

    let builder = builder_counts
        .into_iter()
        .max_by_key(|(_, c)| *c)
        .map(|(k, _)| k)
        .unwrap_or_else(|| "custom".to_string());
    let seo_plugin = seo_counts
        .into_iter()
        .max_by_key(|(_, c)| *c)
        .map(|(k, _)| k)
        .unwrap_or_else(|| "auto".to_string());

    let mut assets_dirs = Vec::new();
    for dir in ["wp-content", "wp-includes", "assets"] {
        if output.join(dir).is_dir() {
            assets_dirs.push(dir.to_string());
        }
    }

    let manifest = PostCmsManifest {
        schema_version: 1,
        generator: "StaticPress".to_string(),
        generated_at: Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string(),
        site_url: site_url.to_string(),
        root_relative_urls,
        builder,
        seo_plugin,
        route_pattern: infer_route_pattern(&post_paths),
        sample_post_path,
        post_count: post_paths.len(),
        post_paths,
        page_count: page_metas.len(),
        assets_dirs,
    };

    let json = serde_json::to_string_pretty(&manifest).unwrap_or_default();
    fs::write(output.join("staticpress.manifest.json"), json)?;
    Ok(manifest)
}

#[cfg(test)]
mod tests {
    use super::*;
    use kuchikiki::traits::TendrilSink;

    #[test]
    fn test_clean_frozen_swiper_and_tag_slots() {
        let html = r#"<!DOCTYPE html><html><body class="home">
        <div class="swiper elementor-loop-container swiper-initialized swiper-pointer-events">
          <div class="swiper-wrapper" style="transition-duration: 0ms; transform: translate3d(-2300px, 0px, 0px);">
            <div class="swiper-slide e-loop-item swiper-slide-duplicate" aria-hidden="true" inert="">Dup</div>
            <div class="swiper-slide e-loop-item swiper-slide-active" style="width: 373px; margin-right: 10px;">Real 1</div>
            <div class="swiper-slide e-loop-item" aria-hidden="true">Real 2</div>
          </div>
        </div>
        </body></html>"#;

        let doc = kuchikiki::parse_html().one(html);
        clean_frozen_swiper_dom(&doc);
        let (has_content, has_grid) = tag_postcms_slots(&doc, false);

        let mut out = Vec::new();
        doc.serialize(&mut out).unwrap();
        let serialized = String::from_utf8(out).unwrap();

        assert!(!has_content);
        assert!(has_grid);
        assert!(!serialized.contains("swiper-slide-duplicate"));
        assert!(!serialized.contains("swiper-initialized"));
        assert!(!serialized.contains("translate3d"));
        assert!(!serialized.contains("aria-hidden"));
        assert!(!serialized.contains("inert"));
        assert!(serialized.contains(r#"data-postcms-grid="1""#));
        assert!(serialized.contains(r#"data-postcms-card="1""#));
        assert!(serialized.contains("Real 1"));
        assert!(serialized.contains("Real 2"));
    }

    #[test]
    fn test_infer_route_pattern() {
        assert_eq!(
            infer_route_pattern(&[
                "tin-tuc/bai-1/index.html".to_string(),
                "tin-tuc/bai-2/index.html".to_string(),
            ]),
            "/tin-tuc/{slug}"
        );
        assert_eq!(
            infer_route_pattern(&[
                "bai-viet-1/index.html".to_string(),
                "bai-viet-2/index.html".to_string(),
            ]),
            "/{slug}"
        );
    }
}
