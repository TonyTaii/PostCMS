-- Per-website configuration stored in D1 (Bunny Storage AccessKey encrypted with AES-256-GCM)

CREATE TABLE IF NOT EXISTS website_configs (
  website_id TEXT PRIMARY KEY,
  site_name TEXT NOT NULL DEFAULT '',
  site_url TEXT NOT NULL DEFAULT '',
  bunny_storage_zone TEXT NOT NULL DEFAULT '',
  bunny_region TEXT NOT NULL DEFAULT 'sg',
  bunny_pull_zone_id TEXT NOT NULL DEFAULT '',
  cdn_domain TEXT NOT NULL DEFAULT '',
  template_id TEXT NOT NULL DEFAULT 'NEWS01',
  template_version TEXT NOT NULL DEFAULT '1.0.0',
  bunny_storage_key_enc TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
