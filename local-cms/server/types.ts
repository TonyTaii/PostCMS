export const SCHEMA_VERSION = '1.0.0';

export const REWRITE_TONES = [
  'Báo chí khách quan (súc tích, chuẩn tin tức)',
  'Chuyên sâu phân tích (chuyên gia, dẫn chứng rõ ràng)',
  'Thân thiện dễ hiểu (gần gũi, mạch lạc cho đại chúng)',
  'Kể chuyện Storytelling (giàu hình ảnh, cuốn hút)',
  'Ngắn gọn điểm tin (tập trung ý chính & số liệu)',
  'Marketing / PR nhẹ nhàng (tích cực, không phóng đại)'
] as const;

export const DEFAULT_EDITORIAL_PROMPT = [
  'You are an independent newsroom editor.',
  'Analyze the main source article and its extracted images, synthesize the key facts, figures, and context, and write an original article in the requested editorial tone/style.',
  'Also REWRITE every image filename (SEO-friendly lowercase hyphenated slug ending in .webp), descriptive alt text, and caption to match the rewritten article.',
  'Insert the provided source images in their natural logical order inside blocks using { "type": "image", "src": "<exact image url>", "alt": "<rewritten alt>", "caption": "<rewritten caption>" }.',
  'Output STRICT JSON only with keys: title, slug, excerpt, category, tags (string[]), featuredImage ({ filename, alt, caption }), rewrittenImages (array of { url, filename, alt, caption }), blocks (array of structured content blocks: paragraph, heading with level 2-6, image, list, quote, table, separator).',
  'Never output raw presentation HTML, CSS, or JavaScript.'
].join(' ');

export const DEFAULT_STRUCTURE_ONLY_PROMPT = [
  'You are a newsroom content structurer. The editor chose NOT to rewrite the source text.',
  'Preserve the original wording, facts, and tone faithfully without rewriting or inventing information; only clean noise and organize the text into structured JSON blocks.',
  'Output STRICT JSON only with keys: title, slug, excerpt, category, tags (string[]), blocks (array of structured content blocks: paragraph, heading with level 2-6, list, quote, table, separator).',
  'Never output raw presentation HTML, CSS, or JavaScript.'
].join(' ');

export const DEFAULT_SEO_PROMPT = [
  'You are an SEO specialist following the Universal Content Schema and SEO Specification.',
  'Generate accurate SEO metadata strictly grounded in the article content. Never fabricate facts, numbers, or claims.',
  'Output STRICT JSON only with keys: title, description, focusKeyphrase, keyphraseSynonyms (string[]), slug, breadcrumbsTitle, openGraphTitle, openGraphDescription, socialImageAlt, articleType (Article|NewsArticle|BlogPosting|TechArticle|Report).'
].join(' ');

export interface WebsiteRecord {
  website_id: string;
  website_name: string;
  domain: string;
  framework: string;
  storage_type: 'github' | 'bunny';
  github_repo: string;
  github_branch: string;
  bunny_storage_zone: string;
  bunny_region: string;
  bunny_pull_zone_id: string;
  json_destination: string;
  image_destination: string;
  image_public_base_url: string;
  preview_url: string;
  cloudflare_pages_project: string;
  website_config_json: string;
  publishing_status: string;
  template_id: string;
  template_version: string;
  route_pattern: string;
  origin_type?: 'manual' | 'wp_convert';
}

export type WorkspaceRole = 'admin' | 'editor';
export type UserRole = 'admin' | 'chief_editor' | 'editor' | 'viewer';

export interface UserRecord {
  user_id: string;
  email: string;
  display_name: string;
  password_hash: string;
  role: UserRole;
  allowed_websites_json: string;
  status: 'active' | 'disabled';
  created_at: string;
  updated_at: string;
  last_login_at: string;
}

export interface PublicUser {
  user_id: string;
  email: string;
  display_name: string;
  role: UserRole;
  allowed_websites: string[];
  status: 'active' | 'disabled';
  created_at: string;
  updated_at: string;
  last_login_at: string;
}

export interface AuditLogRecord {
  log_id: string;
  actor_id: string;
  actor_name: string;
  actor_email: string;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string;
  website_id: string;
  summary: string;
  changes_json: string;
  created_at: string;
}

export interface ArticleRecord {
  id: number;
  article_id: string;
  website_id: string;
  source_url: string;
  source_name: string;
  source_type: string;
  date_added: string;
  processing_status: string;
  rewrite_mode: 'rewrite' | 'keep_source';
  rewrite_tone: string;
  rewrite_count: number;
  extracted_text: string;
  error_message: string;
  title: string;
  slug: string;
  excerpt: string;
  blocks_json: string;
  category: string;
  tags: string;
  author: string;
  source_attribution_json: string;
  editorial_status: 'draft' | 'in_review' | 'approved' | 'published' | 'archived';
  modified_date: string;
  seo_title: string;
  meta_description: string;
  focus_keyphrase: string;
  keyphrase_synonyms: string;
  canonical: string;
  robots_json: string;
  og_json: string;
  twitter_json: string;
  schema_type: string;
  breadcrumb_title: string;
  featured_image_path: string;
  original_image_url: string;
  image_filename: string;
  image_alt: string;
  image_caption: string;
  image_credit: string;
  image_width: number;
  image_height: number;
  image_mime_type: string;
  candidate_images_json: string;
  validation_status: string;
  validation_report: string;
  publication_date: string;
  scheduled_at: string;
  last_commit_id: string;
  deployment_status: string;
  publish_status: string;
  published_url: string;
  content_hash: string;
  last_publish_error: string;
  last_job_id: string;
  created_by?: string;
  updated_by?: string;
  approved_by?: string;
  published_by?: string;
  deleted_at?: string;
}

export interface ArticleVersionRecord {
  version_id: string;
  website_id: string;
  article_id: string;
  title: string;
  slug: string;
  excerpt: string;
  blocks_json: string;
  seo_title: string;
  meta_description: string;
  reason: string;
  created_by: string;
  created_at: string;
}

export interface MediaAssetRecord {
  asset_id: string;
  website_id: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  local_path: string;
  public_url: string;
  uploaded_by: string;
  created_at: string;
}

export interface PublishBatchRecord {
  batch_id: string;
  total_articles: number;
  success_count: number;
  failed_count: number;
  pending_count: number;
  processing_count: number;
  website_count: number;
  batch_status: string;
  created_at: string;
  completed_at: string;
}

export interface PublishQueueRecord {
  job_id: string;
  batch_id: string;
  article_id: string;
  website_id: string;
  action: string;
  status: string;
  attempts: number;
  worker_job_id: string;
  error_message: string;
  created_at: string;
  completed_at: string;
}

export interface PublishLogRecord {
  id: number;
  timestamp: string;
  article_id: string;
  website_id: string;
  storage_type: string;
  commit_sha: string;
  published_files: string;
  image_files: string;
  publication_time: string;
  deployment_result: string;
  error_details: string;
  batch_id: string;
  job_id: string;
  action: string;
  article_url: string;
}

export interface AuthorProfile {
  id: string;
  name: string;
  role?: string;
  isDefault?: boolean;
}

export interface PublicSettings {
  aiProvider: string;
  aiModel: string;
  aiTemperature: number;
  editorialPrompt: string;
  seoPrompt: string;
  defaultLanguage: string;
  editorialStyle: string;
  defaultRewriteMode: 'rewrite' | 'keep_source';
  publisherWorkerUrl: string;
  cloudflareAccountId: string;
  hasAiApiKey: boolean;
  hasGithubToken: boolean;
  hasBunnyStorageKey: boolean;
  hasBunnyAccountKey: boolean;
  hasCloudflareToken: boolean;
  hasPublisherHmacSecret: boolean;
  availableTones: readonly string[];
  authors: AuthorProfile[];
  defaultAuthor: string;
  workspaceRole: WorkspaceRole;
}

export function slugify(input: string): string {
  if (!input) return '';
  return String(input)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 160);
}
