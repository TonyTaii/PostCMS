/**
 * Strict TypeScript definitions aligned 100% with schemas/CONTENT_SCHEMA.json v1.0.0
 * and the Batch Static Publishing Engine API contract. Zero `any` allowed.
 */

export type EditorialStatus = 'draft' | 'in_review' | 'approved' | 'published' | 'archived';

export type PublishJobStatus =
  | 'QUEUED'
  | 'SENDING'
  | 'PROCESSING'
  | 'UPLOADING'
  | 'PUBLISHED'
  | 'FAILED'
  | 'RETRYING'
  | 'CANCELLED';

export type PublishAction = 'publish' | 'update' | 'delete';

export interface MediaItem {
  src: string;
  alt: string;
  caption?: string;
  credit?: string;
  width?: number;
  height?: number;
  mimeType: string;
  license?: string;
  originalUrl?: string;
}

export type ContentBlock =
  | { id?: string; type: 'paragraph'; text: string }
  | { id?: string; type: 'heading'; level: number; text: string; anchor?: string }
  | {
      id?: string;
      type: 'image';
      src: string;
      alt: string;
      caption?: string;
      credit?: string;
      width?: number;
      height?: number;
      mimeType?: string;
    }
  | { id?: string; type: 'gallery'; caption?: string; items: MediaItem[] }
  | { id?: string; type: 'quote'; text: string; attribution?: string; sourceUrl?: string }
  | { id?: string; type: 'list'; style: 'unordered' | 'ordered'; items: string[] }
  | { id?: string; type: 'table'; caption?: string; headers: string[]; rows: string[][] }
  | {
      id?: string;
      type: 'video';
      url: string;
      title: string;
      caption?: string;
      thumbnailUrl?: string;
      duration?: string;
      uploadDate?: string;
    }
  | {
      id?: string;
      type: 'embed';
      provider: string;
      url: string;
      title?: string;
      caption?: string;
    }
  | { id?: string; type: 'separator' };

export interface UniversalContentJson {
  schemaVersion: string;
  id: string;
  status: EditorialStatus;
  createdAt: string;
  updatedAt: string;
  content: {
    title: string;
    slug: string;
    excerpt: string;
    content: ContentBlock[];
    category: { id?: string; name: string; slug: string };
    tags: Array<{ id?: string; name: string; slug: string }>;
    author: { id?: string; name: string; slug?: string; url?: string; avatar?: string; bio?: string };
    source: {
      name: string;
      url: string;
      type?: string;
      author?: string;
      publishedAt?: string | null;
      license?: string;
      attribution?: string;
    };
  };
  media: {
    featuredImage: MediaItem;
    thumbnail?: MediaItem;
    gallery?: MediaItem[];
  };
  seo: {
    title: string;
    description: string;
    focusKeyphrase: string;
    keyphraseSynonyms?: string[];
    canonical?: string | null;
    breadcrumbsTitle?: string;
    robots: {
      index: boolean;
      follow: boolean;
      noarchive?: boolean;
      nosnippet?: boolean;
      maxSnippet?: number;
      maxImagePreview?: 'none' | 'standard' | 'large';
      maxVideoPreview?: number;
    };
    openGraph: {
      type: string;
      title: string;
      description: string;
      image: string;
      imageAlt: string;
      locale?: string;
      url?: string | null;
      siteName?: string | null;
    };
    twitter: {
      card: string;
      title: string;
      description: string;
      image: string;
      imageAlt: string;
    };
    schema: {
      pageType: string;
      articleType: string;
    };
  };
  publication: {
    publishedAt: string | null;
    modifiedAt: string | null;
    language: string;
    readingTimeMinutes?: number;
  };
  distribution?: {
    targets?: string[];
    overrides?: Record<string, Record<string, unknown>>;
  };
}

export interface PublishImageRef {
  url: string;
  role?: 'featured' | 'content' | 'gallery';
  filename?: string;
  alt?: string;
  caption?: string;
  credit?: string;
  license?: string;
  mimeType?: string;
  width?: number;
  height?: number;
}

export interface PublishWebsitePayload {
  website_id: string;
  site_name?: string;
  site_url?: string;
  language?: string;
  template_id: string;
  template_version: string;
  route_pattern?: string;
  storage_prefix?: string;
  bunny_storage_zone?: string;
  bunny_region?: string;
  bunny_pull_zone_id?: string;
  cdn_domain?: string;
  organization_name?: string;
  logo_url?: string;
}

export interface PublishArticleRequest {
  api_version: '1.0';
  batch_id: string;
  job_id: string;
  action: PublishAction;
  website: PublishWebsitePayload;
  article: {
    article_id: string;
    slug: string;
    content_hash: string;
    content_json: UniversalContentJson;
    images?: PublishImageRef[];
  };
}

export interface FinalizeBatchRequest {
  batch_id: string;
  website_id: string;
  action: 'finalize';
  website?: PublishWebsitePayload;
}

export interface RebuildWebsiteRequest {
  website_id: string;
  website?: PublishWebsitePayload;
}

export interface JobRecord {
  job_id: string;
  batch_id: string;
  article_id: string;
  website_id: string;
  slug: string;
  action: PublishAction;
  status: PublishJobStatus;
  attempts: number;
  content_hash: string;
  article_url: string | null;
  uploaded_files: string[];
  error_code: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface PublishedArticleIndexEntry {
  website_id: string;
  article_id: string;
  slug: string;
  title: string;
  excerpt: string;
  category_name: string;
  category_slug: string;
  author_name: string;
  featured_image_url: string;
  featured_image_alt: string;
  published_at: string;
  modified_at: string;
  article_url: string;
  content_hash: string;
  robots_index: boolean;
  template_id: string;
  template_version: string;
  content_json: UniversalContentJson;
}

export interface BatchSummary {
  batch_id: string;
  total_jobs: number;
  published_count: number;
  failed_count: number;
  pending_count: number;
  processing_count: number;
  websites: string[];
  status: 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'PARTIAL_FAILED' | 'FAILED';
  jobs: JobRecord[];
}

export type CmsSyncEntityType =
  | 'website'
  | 'article'
  | 'website_template'
  | 'saved_template'
  | 'setting'
  | 'user'
  | 'audit_log';

export interface CmsSyncRecord {
  entity_type: CmsSyncEntityType;
  entity_key: string;
  payload_json: string;
  deleted: boolean;
  updated_at: string;
  updated_by: string;
  seq?: number;
  rev?: number;
}

export interface WebsiteRuntimeConfig {
  websiteId: string;
  siteName: string;
  siteUrl: string;
  language: string;
  templateId: string;
  templateVersion: string;
  routePattern: string;
  storagePrefix: string;
  bunnyStorageZone: string;
  bunnyRegion: string;
  bunnyStorageKey: string;
  bunnyPullZoneId?: string;
  cdnDomain: string;
  organizationName: string;
  logoUrl: string;
}

export interface StoredWebsiteConfig {
  website_id: string;
  site_name: string;
  site_url: string;
  route_pattern?: string;
  bunny_storage_zone: string;
  bunny_region: string;
  bunny_pull_zone_id: string;
  cdn_domain: string;
  template_id: string;
  template_version: string;
  bunny_storage_key_enc: string;
  updated_at: string;
}

export interface WorkerEnv {
  PUBLISHER_HMAC_SECRET: string;
  BUNNY_STORAGE_KEY?: string;
  BUNNY_ACCOUNT_API_KEY?: string;
  BUNNY_STORAGE_ZONE?: string;
  BUNNY_STORAGE_REGION?: string;
  BUNNY_CDN_DOMAIN?: string;
  WEBSITE_SECRETS_JSON?: string;
  ALLOWED_TIMESTAMP_SKEW_SECONDS?: string;
  DB?: D1Database;
}
