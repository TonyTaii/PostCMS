use crate::postcms::{
    clean_frozen_swiper_dom, detect_builder, detect_is_post, detect_seo_plugin, tag_postcms_slots,
    PageMetadata,
};
use crate::urls::{
    canonical, is_asset, is_asset_extension, is_internal, is_unnecessary_wp_url, output_path,
    relative_url, resolve, root_relative_url, static_url,
};

#[derive(Debug, Clone, Copy)]
pub struct RewriteOptions {
    pub root_relative_urls: bool,
    pub postcms_sync: bool,
}

impl Default for RewriteOptions {
    fn default() -> Self {
        Self {
            root_relative_urls: true,
            postcms_sync: true,
        }
    }
}
use kuchikiki::traits::TendrilSink;
use kuchikiki::{NodeData, NodeRef};
use regex::{Captures, Regex};
use serde_json::Value;
use std::collections::HashSet;
use std::path::Path;
use std::sync::OnceLock;
use url::Url;

const URL_ATTRS: &[&str] = &[
    "href",
    "src",
    "poster",
    "data-src",
    "data-lazy-src",
    "data-bg",
    "data-background-image",
];

const WP_UNNECESSARY_RELS: &[&str] = &[
    "https://api.w.org/",
    "edituri",
    "wlwmanifest",
    "pingback",
    "shortlink",
];

const WP_OEMBED_OR_FEED_TYPES: &[&str] = &[
    "application/json+oembed",
    "text/xml+oembed",
    "application/rss+xml",
    "application/atom+xml",
];

const WP_UNNECESSARY_SCRIPT_MARKERS: &[&str] = &[
    "wp-emoji-release",
    "wp-embed.min.js",
    "wp-embed.js",
    "comment-reply.min.js",
    "comment-reply.js",
    "admin-bar.min.js",
    "admin-bar.js",
];

const WP_UNNECESSARY_STYLE_IDS: &[&str] = &[
    "wp-emoji-styles-inline-css",
    "wp-block-styles-placeholder-inline-css",
    "wp-global-styles-placeholder-inline-css",
    "admin-bar-inline-css",
];

const META_MEDIA_URL_KEYS: &[&str] = &[
    "og:image",
    "og:image:url",
    "og:image:secure_url",
    "og:video",
    "og:video:url",
    "og:video:secure_url",
    "og:audio",
    "og:audio:url",
    "twitter:image",
    "twitter:image:src",
    "msapplication-tileimage",
    "thumbnail",
];

const META_PAGE_URL_KEYS: &[&str] = &["og:url", "twitter:url"];

fn css_url_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r#"(?i)url\(\s*(['"]?)(.*?)(['"]?)\s*\)"#).unwrap())
}

fn wp_comment_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?i)(yoast seo|rank math|all in one seo|wp super cache|w3 total cache|litespeed cache|wp rocket|cached page generated)").unwrap()
    })
}

fn wp_generator_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?i)(wordpress|woocommerce|elementor|wpml|yoast|rank\s*math|divi|wpbakery|slider revolution|breakdance|site kit)").unwrap()
    })
}

fn looks_like_url(value: &str) -> bool {
    let v = value.trim();
    if v.is_empty() {
        return false;
    }
    if v.starts_with("http://")
        || v.starts_with("https://")
        || v.starts_with("//")
        || v.starts_with('/')
    {
        return true;
    }
    let path_only = v.split('?').next().unwrap_or(v).split('#').next().unwrap_or(v);
    Path::new(path_only)
        .extension()
        .and_then(|e| e.to_str())
        .map(is_asset_extension)
        .unwrap_or(false)
}

pub fn rewrite_css(
    css: &str,
    css_url: &str,
    site_url: &str,
    current_file: &str,
) -> (String, HashSet<String>) {
    rewrite_css_with_mode(css, css_url, site_url, current_file, false)
}

pub fn rewrite_css_with_mode(
    css: &str,
    css_url: &str,
    site_url: &str,
    current_file: &str,
    root_relative: bool,
) -> (String, HashSet<String>) {
    let mut downloads = HashSet::new();
    let rewritten = css_url_re()
        .replace_all(css, |caps: &Captures| {
            let inner = caps.get(2).map(|m| m.as_str()).unwrap_or("");
            let Some(absolute) = resolve(inner, css_url) else {
                return caps.get(0).map(|m| m.as_str()).unwrap_or("").to_string();
            };
            if !is_internal(&absolute, site_url) || is_unnecessary_wp_url(&absolute, site_url) {
                return caps.get(0).map(|m| m.as_str()).unwrap_or("").to_string();
            }
            let target = output_path(&absolute, site_url);
            downloads.insert(absolute);
            let url_out = if root_relative {
                root_relative_url(&target, false)
            } else {
                relative_url(current_file, &target, false)
            };
            format!("url('{url_out}')")
        })
        .into_owned();
    (rewritten, downloads)
}

fn get_attr(node: &NodeRef, name: &str) -> Option<String> {
    node.as_element()
        .and_then(|el| el.attributes.borrow().get(name).map(|v| v.to_string()))
}

fn set_attr(node: &NodeRef, name: &str, val: String) {
    if let Some(el) = node.as_element() {
        el.attributes.borrow_mut().insert(name, val);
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

fn tag_rels(node: &NodeRef) -> HashSet<String> {
    get_attr(node, "rel")
        .map(|r| {
            r.split_whitespace()
                .map(|s| s.to_ascii_lowercase())
                .collect()
        })
        .unwrap_or_default()
}

fn text_content(node: &NodeRef) -> String {
    let mut buf = String::new();
    for child in node.children() {
        if let NodeData::Text(t) = child.data() {
            buf.push_str(&t.borrow());
        }
    }
    buf
}

fn set_text_content(node: &NodeRef, text: String) {
    let children: Vec<NodeRef> = node.children().collect();
    for child in children {
        child.detach();
    }
    node.append(NodeRef::new_text(text));
}

fn clean_wordpress_elements(doc: &NodeRef, page_url: &str, site_url: &str) {
    let all_nodes: Vec<NodeRef> = doc.descendants().collect();
    for node in all_nodes {
        if let NodeData::Comment(c) = node.data() {
            if wp_comment_re().is_match(&c.borrow()) {
                node.detach();
            }
            continue;
        }
        let Some(name) = tag_name(&node) else {
            continue;
        };
        if get_attr(&node, "id").as_deref() == Some("wpadminbar") {
            node.detach();
            continue;
        }
        match name.as_str() {
            "link" => {
                let rels = tag_rels(&node);
                let href = get_attr(&node, "href").unwrap_or_default();
                let link_type = get_attr(&node, "type")
                    .unwrap_or_default()
                    .to_ascii_lowercase();
                if WP_UNNECESSARY_RELS.iter().any(|r| rels.contains(*r)) {
                    node.detach();
                    continue;
                }
                if rels.contains("alternate") {
                    if WP_OEMBED_OR_FEED_TYPES.contains(&link_type.as_str()) {
                        node.detach();
                        continue;
                    }
                    if link_type == "application/json"
                        && href.to_ascii_lowercase().contains("/wp-json")
                    {
                        node.detach();
                        continue;
                    }
                }
                if rels.contains("dns-prefetch") || rels.contains("preconnect") {
                    let probe = if href.starts_with("//") {
                        format!("https:{href}")
                    } else {
                        href.clone()
                    };
                    if let Ok(u) = Url::parse(&probe) {
                        if let Some(host) = u.host_str() {
                            let h = host.to_ascii_lowercase();
                            if h == "s.w.org" || h == "api.w.org" {
                                node.detach();
                                continue;
                            }
                        }
                    }
                }
                let lower_href = href.to_ascii_lowercase();
                if lower_href.contains("admin-bar.min.css") || lower_href.contains("admin-bar.css") {
                    node.detach();
                    continue;
                }
                if !href.is_empty() {
                    if let Some(abs_href) = resolve(&href, page_url) {
                        if is_unnecessary_wp_url(&abs_href, site_url) {
                            node.detach();
                        }
                    }
                }
            }
            "meta" => {
                let mname = get_attr(&node, "name")
                    .unwrap_or_default()
                    .to_ascii_lowercase();
                let content = get_attr(&node, "content").unwrap_or_default();
                if mname == "generator" && wp_generator_re().is_match(&content) {
                    node.detach();
                }
            }
            "script" => {
                let stype = get_attr(&node, "type")
                    .unwrap_or_default()
                    .to_ascii_lowercase();
                if stype == "application/ld+json" {
                    continue;
                }
                if let Some(src) = get_attr(&node, "src") {
                    let lower_src = src.to_ascii_lowercase();
                    if WP_UNNECESSARY_SCRIPT_MARKERS
                        .iter()
                        .any(|m| lower_src.contains(m))
                    {
                        node.detach();
                        continue;
                    }
                    if let Some(abs_src) = resolve(&src, page_url) {
                        if is_unnecessary_wp_url(&abs_src, site_url) {
                            node.detach();
                            continue;
                        }
                        // Detach internal extensionless proxy script URLs (e.g. server-side GTM `/sdo8/`)
                        // that cannot be served as static JS files and would otherwise cause `Unexpected token '<'`.
                        if is_internal(&abs_src, site_url) && !is_asset(&abs_src) {
                            node.detach();
                            continue;
                        }
                    }
                } else {
                    let body = text_content(&node);
                    if body.contains("window._wpemojiSettings") || body.contains("wp-embed-message")
                    {
                        node.detach();
                    }
                }
            }
            "style" => {
                let sid = get_attr(&node, "id")
                    .unwrap_or_default()
                    .to_ascii_lowercase();
                if WP_UNNECESSARY_STYLE_IDS.contains(&sid.as_str()) {
                    node.detach();
                }
            }
            _ => {}
        }
    }
}

fn is_search_action(val: &Value) -> bool {
    let Some(obj) = val.as_object() else {
        return false;
    };
    match obj.get("@type") {
        Some(Value::String(s)) => s == "SearchAction",
        Some(Value::Array(arr)) => arr.iter().any(|v| v.as_str() == Some("SearchAction")),
        _ => false,
    }
}

fn rewrite_json_ld_value(val: Value, site_url: &str, assets: &mut HashSet<String>) -> Value {
    match val {
        Value::Array(arr) => Value::Array(
            arr.into_iter()
                .map(|item| rewrite_json_ld_value(item, site_url, assets))
                .collect(),
        ),
        Value::Object(map) => {
            let mut out = serde_json::Map::new();
            for (k, v) in map {
                if k == "potentialAction" {
                    match v {
                        Value::Array(arr) => {
                            let filtered: Vec<Value> = arr
                                .into_iter()
                                .filter(|item| !is_search_action(item))
                                .map(|item| rewrite_json_ld_value(item, site_url, assets))
                                .collect();
                            if !filtered.is_empty() {
                                out.insert(k, Value::Array(filtered));
                            }
                            continue;
                        }
                        other if is_search_action(&other) => continue,
                        other => {
                            out.insert(k, rewrite_json_ld_value(other, site_url, assets));
                            continue;
                        }
                    }
                }
                out.insert(k, rewrite_json_ld_value(v, site_url, assets));
            }
            Value::Object(out)
        }
        Value::String(s) => {
            if (s.starts_with("http://") || s.starts_with("https://")) && !s.contains('{') {
                let frag = Url::parse(&s)
                    .ok()
                    .and_then(|u| u.fragment().map(|f| format!("#{f}")))
                    .unwrap_or_default();
                let base = canonical(&s);
                if is_internal(&base, site_url) && !is_unnecessary_wp_url(&base, site_url) {
                    if is_asset(&base) {
                        let rewritten = static_url(&base, site_url, Some(false)) + &frag;
                        assets.insert(base);
                        return Value::String(rewritten);
                    }
                    return Value::String(static_url(&base, site_url, Some(true)) + &frag);
                }
            }
            Value::String(s)
        }
        other => other,
    }
}

fn rewrite_url_attr(
    value: &str,
    page_url: &str,
    site_url: &str,
    page_file: &str,
    root_relative: bool,
    assets: &mut HashSet<String>,
    pages: &mut HashSet<String>,
) -> Option<String> {
    let frag = value
        .split_once('#')
        .map(|(_, f)| format!("#{f}"))
        .unwrap_or_default();
    let Some(absolute) = resolve(value, page_url) else {
        return Some(value.to_string());
    };
    if !is_internal(&absolute, site_url) {
        return Some(value.to_string());
    }
    if is_unnecessary_wp_url(&absolute, site_url) {
        return None;
    }
    let target = output_path(&absolute, site_url);
    let page = !is_asset(&absolute);
    if page {
        pages.insert(absolute);
    } else {
        assets.insert(absolute);
    }
    let out = if root_relative {
        root_relative_url(&target, page)
    } else {
        relative_url(page_file, &target, page)
    };
    Some(out + &frag)
}

/// Return (rewritten HTML, asset URLs, crawlable page URLs).
pub fn rewrite_html(
    html: &str,
    page_url: &str,
    site_url: &str,
    page_file: &str,
) -> (String, HashSet<String>, HashSet<String>) {
    let (out, assets, pages, _) = rewrite_html_with_options(
        html,
        page_url,
        site_url,
        page_file,
        RewriteOptions::default(),
    );
    (out, assets, pages)
}

/// Return (rewritten HTML, asset URLs, crawlable page URLs, PostCMS page metadata).
pub fn rewrite_html_with_options(
    html: &str,
    page_url: &str,
    site_url: &str,
    page_file: &str,
    opts: RewriteOptions,
) -> (String, HashSet<String>, HashSet<String>, PageMetadata) {
    let builder = detect_builder(html);
    let seo_plugin = detect_seo_plugin(html);

    let doc = kuchikiki::parse_html().one(html);
    let mut assets = HashSet::new();
    let mut pages = HashSet::new();

    clean_wordpress_elements(&doc, page_url, site_url);
    let is_post = detect_is_post(&doc, page_file);
    let (has_content_slot, has_grid_slot) = if opts.postcms_sync {
        clean_frozen_swiper_dom(&doc);
        tag_postcms_slots(&doc, is_post)
    } else {
        (false, false)
    };

    let mut page_title: Option<String> = None;

    let nodes: Vec<NodeRef> = doc.descendants().collect();
    for node in nodes {
        let Some(name) = tag_name(&node) else {
            continue;
        };

        if name == "title" && page_title.is_none() {
            let t = text_content(&node).trim().to_string();
            if !t.is_empty() {
                page_title = Some(t);
            }
            continue;
        }

        if name == "link" {
            let rels = tag_rels(&node);
            let href = get_attr(&node, "href");
            let has_hreflang = get_attr(&node, "hreflang").is_some();
            if let Some(h) = href {
                if rels.contains("canonical") || (rels.contains("alternate") && has_hreflang) {
                    if let Some(abs_href) = resolve(&h, page_url) {
                        if is_internal(&abs_href, site_url)
                            && !is_unnecessary_wp_url(&abs_href, site_url)
                        {
                            set_attr(&node, "href", static_url(&abs_href, site_url, Some(true)));
                            if rels.contains("alternate") && has_hreflang {
                                pages.insert(abs_href);
                            }
                        }
                    }
                    continue;
                }
            }
        }

        if name == "meta" {
            if let Some(content) = get_attr(&node, "content") {
                let prop = get_attr(&node, "property")
                    .or_else(|| get_attr(&node, "name"))
                    .or_else(|| get_attr(&node, "itemprop"))
                    .unwrap_or_default()
                    .to_ascii_lowercase();
                if META_MEDIA_URL_KEYS.contains(&prop.as_str()) && looks_like_url(&content) {
                    if let Some(abs_url) = resolve(&content, page_url) {
                        if is_internal(&abs_url, site_url)
                            && !is_unnecessary_wp_url(&abs_url, site_url)
                        {
                            let new_val = if prop == "msapplication-tileimage" {
                                let target = output_path(&abs_url, site_url);
                                if opts.root_relative_urls {
                                    root_relative_url(&target, false)
                                } else {
                                    relative_url(page_file, &target, false)
                                }
                            } else {
                                static_url(&abs_url, site_url, Some(false))
                            };
                            assets.insert(abs_url);
                            set_attr(&node, "content", new_val);
                        }
                    }
                } else if META_PAGE_URL_KEYS.contains(&prop.as_str()) && looks_like_url(&content) {
                    if let Some(abs_url) = resolve(&content, page_url) {
                        if is_internal(&abs_url, site_url)
                            && !is_unnecessary_wp_url(&abs_url, site_url)
                        {
                            set_attr(&node, "content", static_url(&abs_url, site_url, Some(true)));
                        }
                    }
                }
            }
            continue;
        }

        if name == "script" {
            let stype = get_attr(&node, "type")
                .unwrap_or_default()
                .to_ascii_lowercase();
            if stype == "application/ld+json" {
                let raw = text_content(&node);
                if let Ok(parsed) = serde_json::from_str::<Value>(&raw) {
                    let updated = rewrite_json_ld_value(parsed, site_url, &mut assets);
                    if let Ok(serialized) = serde_json::to_string(&updated) {
                        set_text_content(&node, serialized);
                    }
                }
                continue;
            }
        }

        if name == "style" {
            let raw = text_content(&node);
            if !raw.is_empty() {
                let (rewritten, urls) =
                    rewrite_css_with_mode(&raw, page_url, site_url, page_file, opts.root_relative_urls);
                set_text_content(&node, rewritten);
                assets.extend(urls);
            }
            continue;
        }

        for attr in URL_ATTRS {
            if let Some(val) = get_attr(&node, attr) {
                match rewrite_url_attr(
                    &val,
                    page_url,
                    site_url,
                    page_file,
                    opts.root_relative_urls,
                    &mut assets,
                    &mut pages,
                ) {
                    Some(new_val) => set_attr(&node, attr, new_val),
                    None => remove_attr(&node, attr),
                }
            }
        }

        if let Some(srcset) = get_attr(&node, "srcset") {
            let mut items = Vec::new();
            for part in srcset.split(',') {
                let mut bits: Vec<String> = part.split_whitespace().map(|s| s.to_string()).collect();
                if let Some(first) = bits.first().cloned() {
                    if let Some(rewritten) = rewrite_url_attr(
                        &first,
                        page_url,
                        site_url,
                        page_file,
                        opts.root_relative_urls,
                        &mut assets,
                        &mut pages,
                    ) {
                        bits[0] = rewritten;
                        items.push(bits.join(" "));
                    }
                }
            }
            set_attr(&node, "srcset", items.join(", "));
        }

        if let Some(style) = get_attr(&node, "style") {
            let (rewritten, urls) =
                rewrite_css_with_mode(&style, page_url, site_url, page_file, opts.root_relative_urls);
            set_attr(&node, "style", rewritten);
            assets.extend(urls);
        }
    }

    let mut out = Vec::new();
    let _ = doc.serialize(&mut out);
    let mut html_out = String::from_utf8_lossy(&out).into_owned();

    // Guard inline date-formatter scripts (e.g. Elementor `.elementor-post-date` calling `new Date(el.textContent.trim())`)
    // that already ran during Chrome capture and would otherwise turn Vietnamese dates into `Tháng NaN, NaN` on reload.
    if html_out.contains("new Date(el.textContent.trim())") && !html_out.contains("isNaN(d.getTime())") {
        html_out = html_out.replace(
            "const d = new Date(el.textContent.trim());",
            "const d = new Date(el.textContent.trim()); if (isNaN(d.getTime())) return;",
        );
    }

    // Inject lightweight static fallback for Elementor Pro popup links (e.g. mobile hamburger menu)
    // in case Elementor Pro's dynamic webpack popup bundle cannot load on static hosting.
    if html_out.contains("elementor-action") && html_out.contains(r#"data-elementor-type="popup""#) {
        const POPUP_FALLBACK: &str = r#"<style id="staticpress-elementor-popup-css">
[data-elementor-type="popup"][data-staticpress-popup="1"]{display:none}
.sp-popup-overlay{position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.6);display:flex;align-items:stretch;justify-content:flex-end;overflow-y:auto}
.sp-popup-overlay .sp-popup-box{position:relative;max-width:100%;max-height:100vh;overflow-y:auto}
.sp-popup-overlay [data-elementor-type="popup"]{display:block!important}
.sp-popup-close{position:fixed;top:14px;right:16px;z-index:100001;width:36px;height:36px;border:none;border-radius:50%;background:rgba(0,0,0,.65);color:#fff;font-size:22px;line-height:1;cursor:pointer}
</style>
<script id="staticpress-elementor-popup-js">(function(){
function decodeAction(href){
  if(!href||href.indexOf('elementor-action')===-1)return null;
  var hash=href.slice(href.indexOf('#')+1);
  try{hash=decodeURIComponent(hash);}catch(e){}
  var mAct=hash.match(/action=([^&]+)/);
  var mSet=hash.match(/settings=([^&]+)/);
  if(!mAct||!mSet)return null;
  try{return{action:mAct[1],settings:JSON.parse(atob(decodeURIComponent(mSet[1])))};}catch(e){return null;}
}
var activeOverlay=null,activeEl=null,activeParent=null,activeNext=null;
function closeFallback(){
  if(activeOverlay){
    if(activeEl&&activeParent){activeEl.style.display='none';activeParent.insertBefore(activeEl,activeNext);}
    activeOverlay.remove();activeOverlay=null;activeEl=null;activeParent=null;activeNext=null;
    document.documentElement.style.overflow='';
  }
}
function openFallback(id){
  closeFallback();
  var el=document.querySelector('[data-elementor-type="popup"][data-elementor-id="'+id+'"]');
  if(!el)return;
  activeEl=el;activeParent=el.parentNode;activeNext=el.nextSibling;
  var ov=document.createElement('div');ov.className='sp-popup-overlay';
  var box=document.createElement('div');box.className='sp-popup-box';
  var btn=document.createElement('button');btn.type='button';btn.className='sp-popup-close';btn.setAttribute('aria-label','Close');btn.innerHTML='&times;';
  btn.addEventListener('click',closeFallback);
  ov.addEventListener('click',function(ev){if(ev.target===ov)closeFallback();});
  el.style.display='block';
  box.appendChild(el);ov.appendChild(box);ov.appendChild(btn);
  document.body.appendChild(ov);activeOverlay=ov;
  document.documentElement.style.overflow='hidden';
}
document.addEventListener('keydown',function(ev){if(ev.key==='Escape')closeFallback();});
document.addEventListener('click',function(ev){
  var a=ev.target&&ev.target.closest?ev.target.closest('a[href*="elementor-action"]'):null;
  if(!a)return;
  var parsed=decodeAction(a.getAttribute('href'));
  if(!parsed||!parsed.settings||!parsed.settings.id)return;
  var id=String(parsed.settings.id);
  if(parsed.action==='popup:close'){closeFallback();return;}
  if(parsed.action==='popup:open'||parsed.action==='popup:toggle'){
    ev.preventDefault();
    if(activeOverlay&&parsed.settings.toggle){closeFallback();return;}
    try{if(window.elementorProFrontend&&window.elementorProFrontend.modules&&window.elementorProFrontend.modules.popup){window.elementorProFrontend.modules.popup.showPopup({id:id});}}catch(e){}
    setTimeout(function(){
      var nativeModal=document.getElementById('elementor-popup-modal-'+id);
      var visible=nativeModal&&getComputedStyle(nativeModal).display!=='none';
      if(!visible)openFallback(id);
    },120);
  }
},true);
})();</script>"#;
        if let Some(idx) = html_out.rfind("</body>") {
            html_out.insert_str(idx, POPUP_FALLBACK);
        } else {
            html_out.push_str(POPUP_FALLBACK);
        }
    }

    let meta = PageMetadata {
        file: page_file.to_string(),
        url: page_url.to_string(),
        is_post,
        has_content_slot,
        has_grid_slot,
        builder,
        seo_plugin,
        title: page_title,
    };

    (html_out, assets, pages, meta)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_seo_and_wp_cleanup() {
        let root = "https://example.test/";
        let html = r#"<!DOCTYPE html><html><head>
<!-- This site is optimized with the Yoast SEO Premium plugin -->
<link rel="canonical" href="https://example.test/gioi-thieu/"/>
<meta property="og:image" content="https://example.test/wp-content/uploads/hero%20img.webp"/>
<meta property="og:image:width" content="2000"/>
<meta property="og:image:type" content="image/webp"/>
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite","url":"https://example.test/","potentialAction":[{"@type":"SearchAction","target":{"@type":"EntryPoint","urlTemplate":"https://example.test/?s={search_term_string}"}}]},{"@type":"Organization","logo":{"@type":"ImageObject","url":"https://example.test/wp-content/uploads/logo%20site.webp"}}]}</script>
<link rel="https://api.w.org/" href="https://example.test/wp-json/"/>
<link rel="EditURI" href="https://example.test/xmlrpc.php?rsd"/>
<meta name="generator" content="WordPress 7.1.2"/>
<script src="https://example.test/wp-includes/js/wp-emoji-release.min.js"></script>
</head><body><div id="wpadminbar">Admin</div><a href="/wp-login.php">Login</a><a href="/lien-he/">Contact</a></body></html>"#;

        let (result, assets, pages) = rewrite_html(
            html,
            "https://example.test/gioi-thieu/",
            root,
            "gioi-thieu/index.html",
        );
        assert!(result.contains(r#"href="https://example.test/gioi-thieu/""#));
        assert!(result.contains(r#"content="https://example.test/wp-content/uploads/hero-img.webp""#));
        assert!(result.contains(r#"content="2000""#));
        assert!(result.contains(r#"content="image/webp""#));
        assert!(!result.contains("SearchAction"));
        assert!(!result.contains("wp-json"));
        assert!(!result.contains("xmlrpc"));
        assert!(!result.contains("WordPress 7.1.2"));
        assert!(!result.contains("wp-emoji-release"));
        assert!(!result.contains("wpadminbar"));
        assert!(!result.contains("wp-login.php"));
        assert!(assets.contains("https://example.test/wp-content/uploads/hero%20img.webp"));
        assert!(assets.contains("https://example.test/wp-content/uploads/logo%20site.webp"));
        assert!(pages.contains("https://example.test/lien-he/"));
    }

    #[test]
    fn test_postcms_root_relative_and_metadata() {
        let root = "https://example.test/";
        let html = r#"<!DOCTYPE html><html><head>
<!-- This site is optimized with the Yoast SEO plugin -->
<title>Tin tức bất động sản</title>
<meta property="og:type" content="article"/>
<link rel="stylesheet" href="https://example.test/wp-content/plugins/elementor/assets/css/frontend.min.css"/>
</head><body class="single-post">
<header><a href="https://example.test/gioi-thieu/">Giới thiệu</a><img src="https://example.test/wp-content/uploads/logo.png"/></header>
<h1>Tiêu đề bài viết mẫu</h1>
<div class="elementor-widget-theme-post-content"><p>Nội dung bài viết</p></div>
</body></html>"#;

        let (result, _assets, _pages, meta) = rewrite_html_with_options(
            html,
            "https://example.test/tin-tuc/bai-viet-mau/",
            root,
            "tin-tuc/bai-viet-mau/index.html",
            RewriteOptions::default(),
        );
        assert!(result.contains(r#"href="/wp-content/plugins/elementor/assets/css/frontend.min.css""#));
        assert!(result.contains(r#"href="/gioi-thieu/""#));
        assert!(result.contains(r#"src="/wp-content/uploads/logo.png""#));
        assert!(result.contains(r#"data-postcms-title="1""#));
        assert!(result.contains(r#"data-postcms-content="1""#));
        assert!(meta.is_post);
        assert!(meta.has_content_slot);
        assert_eq!(meta.builder.as_deref(), Some("elementor"));
        assert_eq!(meta.seo_plugin.as_deref(), Some("yoast"));
    }
}
