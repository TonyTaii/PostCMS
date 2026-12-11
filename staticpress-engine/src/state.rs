use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PageRecord {
    pub file: String,
    pub lastmod: Option<String>,
    pub sha256: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AssetRecord {
    pub file: String,
    pub etag: Option<String>,
    pub last_modified: Option<String>,
    pub size: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ManifestData {
    pub version: u32,
    #[serde(default)]
    pub pages: BTreeMap<String, PageRecord>,
    #[serde(default)]
    pub assets: BTreeMap<String, AssetRecord>,
}

impl Default for ManifestData {
    fn default() -> Self {
        Self {
            version: 1,
            pages: BTreeMap::new(),
            assets: BTreeMap::new(),
        }
    }
}

pub struct Manifest {
    path: PathBuf,
    data: Mutex<ManifestData>,
}

impl Manifest {
    pub fn load(destination: &Path) -> Self {
        let path = destination.join(".staticpress-manifest.json");
        let data = fs::read_to_string(&path)
            .ok()
            .and_then(|raw| serde_json::from_str::<ManifestData>(&raw).ok())
            .unwrap_or_default();
        Self {
            path,
            data: Mutex::new(data),
        }
    }

    pub fn get_page(&self, url: &str) -> Option<PageRecord> {
        self.data.lock().ok()?.pages.get(url).cloned()
    }

    pub fn get_asset(&self, url: &str) -> Option<AssetRecord> {
        self.data.lock().ok()?.assets.get(url).cloned()
    }

    pub fn all_pages(&self) -> BTreeMap<String, Option<String>> {
        self.data
            .lock()
            .map(|d| {
                d.pages
                    .iter()
                    .map(|(k, v)| (k.clone(), v.lastmod.clone()))
                    .collect()
            })
            .unwrap_or_default()
    }

    pub fn put_page(&self, url: String, record: PageRecord) {
        if let Ok(mut guard) = self.data.lock() {
            guard.pages.insert(url, record);
            let _ = self.persist(&guard);
        }
    }

    pub fn put_asset(&self, url: String, record: AssetRecord) {
        if let Ok(mut guard) = self.data.lock() {
            guard.assets.insert(url, record);
            let _ = self.persist(&guard);
        }
    }

    fn persist(&self, data: &ManifestData) -> std::io::Result<()> {
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent)?;
        }
        let tmp = self.path.with_extension("tmp");
        let serialized = serde_json::to_string_pretty(data).unwrap_or_default();
        fs::write(&tmp, serialized)?;
        fs::rename(&tmp, &self.path)?;
        Ok(())
    }
}
