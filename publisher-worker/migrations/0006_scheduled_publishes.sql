-- Scheduled article publishing queue for Cloudflare Worker Cron Triggers
CREATE TABLE IF NOT EXISTS scheduled_publishes (
  schedule_id TEXT PRIMARY KEY,
  website_id TEXT NOT NULL,
  article_id TEXT NOT NULL,
  scheduled_at TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  last_error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_scheduled_due ON scheduled_publishes(status, scheduled_at);
