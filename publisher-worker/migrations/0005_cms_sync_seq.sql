-- Monotonic sequence cursor & optimistic revision counter for multi-device D1 sync
ALTER TABLE cms_sync_records ADD COLUMN seq INTEGER NOT NULL DEFAULT 0;
ALTER TABLE cms_sync_records ADD COLUMN rev INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS cms_sync_meta (
  key TEXT PRIMARY KEY,
  int_value INTEGER NOT NULL DEFAULT 0
);

INSERT OR IGNORE INTO cms_sync_meta (key, int_value) VALUES ('sync_seq', 0);

CREATE INDEX IF NOT EXISTS idx_cms_sync_seq ON cms_sync_records(seq);
