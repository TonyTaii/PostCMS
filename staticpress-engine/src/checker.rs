use percent_encoding::percent_decode_str;
use scraper::{Html, Selector};
use std::fs;
use std::path::{Path, PathBuf};
use walkdir::WalkDir;

pub fn check_links(output: &Path) -> Vec<(PathBuf, String)> {
    let mut broken = Vec::new();
    let output_resolved = output.canonicalize().unwrap_or_else(|_| output.to_path_buf());
    let sel = Selector::parse("[href],[src],[poster]").unwrap();

    for entry in WalkDir::new(output).into_iter().filter_map(Result::ok) {
        let path = entry.path();
        if !path.is_file() || path.extension().and_then(|e| e.to_str()) != Some("html") {
            continue;
        }
        let Ok(content) = fs::read_to_string(path) else {
            continue;
        };
        let doc = Html::parse_document(&content);
        let rel_source = path.strip_prefix(output).unwrap_or(path).to_path_buf();
        let file_parent = path.parent().unwrap_or(output);

        for el in doc.select(&sel) {
            for attr in ["href", "src", "poster"] {
                let Some(val) = el.value().attr(attr) else {
                    continue;
                };
                if val.is_empty()
                    || val.starts_with('#')
                    || val.starts_with("http:")
                    || val.starts_with("https:")
                    || val.starts_with("mailto:")
                    || val.starts_with("tel:")
                    || val.starts_with("data:")
                    || val.starts_with("javascript:")
                {
                    continue;
                }
                let raw_path = val.split('#').next().unwrap_or("").split('?').next().unwrap_or("");
                let decoded = percent_decode_str(raw_path).decode_utf8_lossy().into_owned();
                let mut candidate = if decoded.starts_with('/') {
                    output_resolved.join(decoded.trim_start_matches('/'))
                } else {
                    file_parent.join(&decoded)
                };
                if decoded.ends_with('/') || decoded.is_empty() || candidate.is_dir() {
                    candidate = candidate.join("index.html");
                }
                if !candidate.exists() {
                    broken.push((rel_source.clone(), val.to_string()));
                }
            }
        }
    }
    broken
}
