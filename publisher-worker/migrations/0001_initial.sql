-- Cloudflare D1 Schema for PostCMS Batch Static Publishing Engine

CREATE TABLE IF NOT EXISTS batches (
  batch_id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'QUEUED',
  created_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS jobs (
  job_id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL,
  article_id TEXT NOT NULL,
  website_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  action TEXT NOT NULL,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  content_hash TEXT NOT NULL,
  article_url TEXT,
  uploaded_files_json TEXT,
  error_code TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_jobs_batch_website ON jobs (batch_id, website_id);
CREATE INDEX IF NOT EXISTS idx_jobs_website_slug ON jobs (website_id, slug);

CREATE TABLE IF NOT EXISTS published_articles (
  website_id TEXT NOT NULL,
  article_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  excerpt TEXT NOT NULL,
  category_name TEXT NOT NULL,
  category_slug TEXT NOT NULL,
  author_name TEXT NOT NULL,
  featured_image_url TEXT,
  featured_image_alt TEXT,
  published_at TEXT NOT NULL,
  modified_at TEXT NOT NULL,
  article_url TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  robots_index INTEGER NOT NULL DEFAULT 1,
  template_id TEXT NOT NULL,
  template_version TEXT NOT NULL,
  content_json TEXT NOT NULL,
  PRIMARY KEY (website_id, article_id)
);

CREATE INDEX IF NOT EXISTS idx_articles_website_cat ON published_articles (website_id, category_slug);
CREATE INDEX IF NOT EXISTS idx_articles_website_published ON published_articles (website_id, published_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_articles_website_slug ON published_articles (website_id, slug);

CREATE TABLE IF NOT EXISTS replay_nonces (
  nonce TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS website_locks (
  website_id TEXT PRIMARY KEY,
  locked_by TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
