use crate::urls::{canonical, is_internal, is_unnecessary_wp_url};
use anyhow::{bail, Result};
use reqwest::Client;
use std::collections::{BTreeMap, HashSet};
use url::Url;

pub struct DiscoveredSite {
    pub seeds: BTreeMap<String, Option<String>>,
    pub robots_txt: Option<String>,
    pub sitemaps: BTreeMap<String, Vec<u8>>,
}

fn robots_allows_root(robots_text: &str) -> bool {
    let mut applies = false;
    let mut saw_specific = false;
    let mut specific_disallows: Vec<String> = Vec::new();
    let mut star_disallows: Vec<String> = Vec::new();

    for raw in robots_text.lines() {
        let line = raw.split('#').next().unwrap_or("").trim();
        if line.is_empty() {
            continue;
        }
        let Some((k, v)) = line.split_once(':') else {
            continue;
        };
        let key = k.trim().to_ascii_lowercase();
        let val = v.trim();
        if key == "user-agent" {
            let ua = val.to_ascii_lowercase();
            if ua == "staticpress" {
                applies = true;
                saw_specific = true;
            } else if ua == "*" {
                applies = !saw_specific;
            } else {
                applies = false;
            }
        } else if key == "disallow" && applies && !val.is_empty() {
            if saw_specific {
                specific_disallows.push(val.to_string());
            } else {
                star_disallows.push(val.to_string());
            }
        }
    }

    let rules = if saw_specific {
        specific_disallows
    } else {
        star_disallows
    };
    !rules.iter().any(|r| r == "/")
}

pub async fn fetch_robots_txt(client: &Client, site_url: &str) -> Result<Option<String>> {
    let robots_url = Url::parse(site_url)?.join("/robots.txt")?;
    let resp = match client.get(robots_url).send().await {
        Ok(r) => r,
        Err(_) => return Ok(None),
    };
    if !resp.status().is_success() {
        return Ok(None);
    }
    let text = resp.text().await.unwrap_or_default();
    if !robots_allows_root(&text) {
        bail!("robots.txt disallows crawling {site_url}");
    }
    Ok(Some(text))
}

pub fn extract_sitemaps_from_robots(site_url: &str, robots_text: Option<&str>) -> Vec<String> {
    let mut list = Vec::new();
    if let Some(text) = robots_text {
        for line in text.lines() {
            if line.to_ascii_lowercase().starts_with("sitemap:") {
                if let Some((_, val)) = line.split_once(':') {
                    let sm = val.trim();
                    if !sm.is_empty() && !list.contains(&sm.to_string()) {
                        list.push(sm.to_string());
                    }
                }
            }
        }
    }
    if list.is_empty() {
        if let Ok(base) = Url::parse(site_url) {
            for path in ["/sitemap.xml", "/site-map.xml", "/sitemap_index.xml"] {
                if let Ok(u) = base.join(path) {
                    list.push(u.to_string());
                }
            }
        }
    }
    list
}

pub async fn discover_site(client: &Client, site_url: &str) -> Result<DiscoveredSite> {
    let robots_txt = fetch_robots_txt(client, site_url).await?;
    let initial_sitemaps = extract_sitemaps_from_robots(site_url, robots_txt.as_deref());

    let mut seeds: BTreeMap<String, Option<String>> = BTreeMap::new();
    let mut sitemaps: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    let mut seen: HashSet<String> = HashSet::new();
    let mut queue: Vec<String> = initial_sitemaps;

    while let Some(raw_sm) = queue.pop() {
        let sm = canonical(&raw_sm);
        if !seen.insert(sm.clone()) {
            continue;
        }
        let Ok(resp) = client.get(&sm).send().await else {
            continue;
        };
        if !resp.status().is_success() {
            continue;
        }
        let Ok(bytes) = resp.bytes().await else {
            continue;
        };
        let Ok(xml_text) = std::str::from_utf8(&bytes) else {
            continue;
        };
        let Ok(doc) = roxmltree::Document::parse(xml_text) else {
            continue;
        };
        sitemaps.insert(sm.clone(), bytes.to_vec());
        let root = doc.root_element();
        let is_index = root.tag_name().name() == "sitemapindex";

        for entry in root.children().filter(|n| n.is_element()) {
            let mut loc = None;
            let mut lastmod = None;
            for child in entry.children().filter(|n| n.is_element()) {
                match child.tag_name().name() {
                    "loc" => loc = child.text().map(|t| t.trim().to_string()),
                    "lastmod" => lastmod = child.text().map(|t| t.trim().to_string()),
                    _ => {}
                }
            }
            let Some(loc_val) = loc.filter(|s| !s.is_empty()) else {
                continue;
            };
            if is_index {
                queue.push(loc_val);
            } else if is_internal(&loc_val, site_url) && !is_unnecessary_wp_url(&loc_val, site_url)
            {
                seeds.insert(canonical(&loc_val), lastmod.filter(|s| !s.is_empty()));
            }
        }
    }

    if seeds.is_empty() {
        seeds.insert(site_url.to_string(), None);
    }

    Ok(DiscoveredSite {
        seeds,
        robots_txt,
        sitemaps,
    })
}
