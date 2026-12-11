-- Realtime multi-device CMS sync table (websites, articles, templates, shared settings)
CREATE TABLE IF NOT EXISTS cms_sync_records (
  entity_type TEXT NOT NULL,
  entity_key TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (entity_type, entity_key)
);

CREATE INDEX IF NOT EXISTS idx_cms_sync_updated_at ON cms_sync_records(updated_at);
