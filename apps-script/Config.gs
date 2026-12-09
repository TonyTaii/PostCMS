/**
 * PostCMS Configuration, Secret Management, Locking, SSRF Guard & Retry Helpers.
 * Secrets (AI API keys, GitHub PAT, Bunny Storage Keys, Cloudflare Token, Preview Secret)
 * are stored ONLY in PropertiesService.getScriptProperties(), never in Google Sheets cells.
 */

const SCHEMA_VERSION = '1.0.0';

const SHEETS = {
  DASHBOARD: 'DASHBOARD',
  WEBSITES: 'WEBSITES',
  PUBLISH_QUEUE: 'PUBLISH QUEUE',
  PUBLISH_BATCHES: 'PUBLISH BATCHES',
  PUBLISH_LOG: 'PUBLISH LOG',
  // Legacy / shared sheets (still supported if used)
  INBOX: 'INBOX',
  EDITOR: 'EDITOR',
  SEO: 'SEO',
  MEDIA: 'MEDIA',
  DISTRIBUTION: 'DISTRIBUTION'
};

const PROJECT_SHEET_PREFIX = 'SITE: ';

const REWRITE_MODES = {
  REWRITE: 'rewrite',
  KEEP_SOURCE: 'keep_source'
};

const REWRITE_TONES = [
  'Báo chí khách quan (súc tích, chuẩn tin tức)',
  'Chuyên sâu phân tích (chuyên gia, dẫn chứng rõ ràng)',
  'Thân thiện dễ hiểu (gần gũi, mạch lạc cho đại chúng)',
  'Kể chuyện Storytelling (giàu hình ảnh, cuốn hút)',
  'Ngắn gọn điểm tin (tập trung ý chính & số liệu)',
  'Marketing / PR nhẹ nhàng (tích cực, không phóng đại)'
];

const SECRET_KEYS = {
  AI_API_KEY: 'POSTCMS_AI_API_KEY',
  GITHUB_TOKEN: 'POSTCMS_GITHUB_TOKEN',
  BUNNY_STORAGE_API_KEY: 'POSTCMS_BUNNY_STORAGE_API_KEY',
  BUNNY_ACCOUNT_API_KEY: 'POSTCMS_BUNNY_ACCOUNT_API_KEY',
  CLOUDFLARE_TOKEN: 'POSTCMS_CLOUDFLARE_API_TOKEN',
  CLOUDFLARE_ACCOUNT_ID: 'POSTCMS_CLOUDFLARE_ACCOUNT_ID',
  PREVIEW_SECRET: 'POSTCMS_PREVIEW_SECRET',
  WORKER_AUTH_TOKEN: 'POSTCMS_WORKER_AUTH_TOKEN',
  PUBLISHER_HMAC_SECRET: 'PUBLISHER_HMAC_SECRET'
};

const SETTING_KEYS = {
  AI_PROVIDER: 'POSTCMS_AI_PROVIDER',
  AI_MODEL: 'POSTCMS_AI_MODEL',
  AI_TEMPERATURE: 'POSTCMS_AI_TEMPERATURE',
  EDITORIAL_PROMPT: 'POSTCMS_EDITORIAL_SYSTEM_PROMPT',
  SEO_PROMPT: 'POSTCMS_SEO_SYSTEM_PROMPT',
  DEFAULT_LANGUAGE: 'POSTCMS_DEFAULT_LANGUAGE',
  EDITORIAL_STYLE: 'POSTCMS_EDITORIAL_STYLE',
  DEFAULT_REWRITE_MODE: 'POSTCMS_DEFAULT_REWRITE_MODE',
  IMAGE_FORMAT: 'POSTCMS_IMAGE_FORMAT',
  IMAGE_MAX_WIDTH: 'POSTCMS_IMAGE_MAX_WIDTH',
  IMAGE_QUALITY: 'POSTCMS_IMAGE_QUALITY',
  WORKER_BASE_URL: 'POSTCMS_WORKER_BASE_URL',
  PUBLISHER_WORKER_URL: 'PUBLISHER_WORKER_URL'
};

const DEFAULT_EDITORIAL_PROMPT = [
  'You are an independent newsroom editor.',
  'Analyze the main source article and its extracted images, synthesize the key facts, figures, and context, and write an original article in the requested editorial tone/style.',
  'Also REWRITE every image filename (SEO-friendly lowercase hyphenated slug ending in .webp), descriptive alt text, and caption to match the rewritten article.',
  'Insert the provided source images in their natural logical order inside blocks using { "type": "image", "src": "<exact image url>", "alt": "<rewritten alt>", "caption": "<rewritten caption>" }.',
  'Output STRICT JSON only with keys: title, slug, excerpt, category, tags (string[]), featuredImage ({ filename, alt, caption }), rewrittenImages (array of { url, filename, alt, caption }), blocks (array of structured content blocks: paragraph, heading with level 2-6, image, list, quote, table, separator).',
  'Never output raw presentation HTML, CSS, or JavaScript.'
].join(' ');

const DEFAULT_STRUCTURE_ONLY_PROMPT = [
  'You are a newsroom content structurer. The editor chose NOT to rewrite the source text.',
  'Preserve the original wording, facts, and tone faithfully without rewriting or inventing information; only clean noise and organize the text into structured JSON blocks.',
  'Output STRICT JSON only with keys: title, slug, excerpt, category, tags (string[]), blocks (array of structured content blocks: paragraph, heading with level 2-6, list, quote, table, separator).',
  'Never output raw presentation HTML, CSS, or JavaScript.'
].join(' ');

const DEFAULT_SEO_PROMPT = [
  'You are an SEO specialist following the Universal Content Schema and SEO Specification.',
  'Generate accurate SEO metadata strictly grounded in the article content. Never fabricate facts, numbers, or claims.',
  'Output STRICT JSON only with keys: title, description, focusKeyphrase, keyphraseSynonyms (string[]), slug, breadcrumbsTitle, openGraphTitle, openGraphDescription, socialImageAlt, articleType (Article|NewsArticle|BlogPosting|TechArticle|Report).'
].join(' ');

function getSettings_() {
  const props = PropertiesService.getScriptProperties();
  return {
    aiProvider: props.getProperty(SETTING_KEYS.AI_PROVIDER) || 'openai',
    aiModel: props.getProperty(SETTING_KEYS.AI_MODEL) || '',
    aiTemperature: Number(props.getProperty(SETTING_KEYS.AI_TEMPERATURE) || '0.4'),
    editorialPrompt: props.getProperty(SETTING_KEYS.EDITORIAL_PROMPT) || DEFAULT_EDITORIAL_PROMPT,
    seoPrompt: props.getProperty(SETTING_KEYS.SEO_PROMPT) || DEFAULT_SEO_PROMPT,
    defaultLanguage: props.getProperty(SETTING_KEYS.DEFAULT_LANGUAGE) || 'vi-VN',
    editorialStyle: props.getProperty(SETTING_KEYS.EDITORIAL_STYLE) || REWRITE_TONES[0],
    defaultRewriteMode: props.getProperty(SETTING_KEYS.DEFAULT_REWRITE_MODE) || REWRITE_MODES.REWRITE,
    imageFormat: props.getProperty(SETTING_KEYS.IMAGE_FORMAT) || 'webp',
    imageMaxWidth: Number(props.getProperty(SETTING_KEYS.IMAGE_MAX_WIDTH) || '1600'),
    imageQuality: Number(props.getProperty(SETTING_KEYS.IMAGE_QUALITY) || '82'),
    workerBaseUrl: (props.getProperty(SETTING_KEYS.WORKER_BASE_URL) || '').replace(/\/+$/, ''),
    publisherWorkerUrl: (props.getProperty(SETTING_KEYS.PUBLISHER_WORKER_URL) || '').replace(/\/+$/, ''),
    hasAiApiKey: Boolean(props.getProperty(SECRET_KEYS.AI_API_KEY)),
    hasGithubToken: Boolean(props.getProperty(SECRET_KEYS.GITHUB_TOKEN)),
    hasBunnyStorageKey: Boolean(props.getProperty(SECRET_KEYS.BUNNY_STORAGE_API_KEY)),
    hasBunnyAccountKey: Boolean(props.getProperty(SECRET_KEYS.BUNNY_ACCOUNT_API_KEY)),
    hasCloudflareToken: Boolean(props.getProperty(SECRET_KEYS.CLOUDFLARE_TOKEN)),
    hasPreviewSecret: Boolean(props.getProperty(SECRET_KEYS.PREVIEW_SECRET)),
    hasPublisherHmacSecret: Boolean(props.getProperty(SECRET_KEYS.PUBLISHER_HMAC_SECRET)),
    cloudflareAccountId: props.getProperty(SECRET_KEYS.CLOUDFLARE_ACCOUNT_ID) || '',
    availableTones: REWRITE_TONES
  };
}

function saveSettingsFromSidebar(payload) {
  const props = PropertiesService.getScriptProperties();
  const updates = {};

  if (payload.aiProvider) updates[SETTING_KEYS.AI_PROVIDER] = String(payload.aiProvider).trim();
  if (payload.aiModel !== undefined) updates[SETTING_KEYS.AI_MODEL] = String(payload.aiModel).trim();
  if (payload.aiTemperature !== undefined && payload.aiTemperature !== '') {
    updates[SETTING_KEYS.AI_TEMPERATURE] = String(payload.aiTemperature);
  }
  if (payload.editorialPrompt) updates[SETTING_KEYS.EDITORIAL_PROMPT] = String(payload.editorialPrompt);
  if (payload.seoPrompt) updates[SETTING_KEYS.SEO_PROMPT] = String(payload.seoPrompt);
  if (payload.defaultLanguage) updates[SETTING_KEYS.DEFAULT_LANGUAGE] = String(payload.defaultLanguage).trim();
  if (payload.editorialStyle) updates[SETTING_KEYS.EDITORIAL_STYLE] = String(payload.editorialStyle).trim();
  if (payload.defaultRewriteMode) updates[SETTING_KEYS.DEFAULT_REWRITE_MODE] = String(payload.defaultRewriteMode).trim();
  if (payload.imageFormat) updates[SETTING_KEYS.IMAGE_FORMAT] = String(payload.imageFormat).trim();
  if (payload.imageMaxWidth) updates[SETTING_KEYS.IMAGE_MAX_WIDTH] = String(payload.imageMaxWidth);
  if (payload.imageQuality) updates[SETTING_KEYS.IMAGE_QUALITY] = String(payload.imageQuality);
  if (payload.workerBaseUrl !== undefined) {
    updates[SETTING_KEYS.WORKER_BASE_URL] = String(payload.workerBaseUrl).trim().replace(/\/+$/, '');
  }
  if (payload.publisherWorkerUrl !== undefined) {
    updates[SETTING_KEYS.PUBLISHER_WORKER_URL] = String(payload.publisherWorkerUrl).trim().replace(/\/+$/, '');
  }
  if (payload.cloudflareAccountId !== undefined) {
    updates[SECRET_KEYS.CLOUDFLARE_ACCOUNT_ID] = String(payload.cloudflareAccountId).trim();
  }

  // Only overwrite secrets when non-empty values are explicitly provided
  if (payload.aiApiKey && payload.aiApiKey.trim()) {
    updates[SECRET_KEYS.AI_API_KEY] = payload.aiApiKey.trim();
  }
  if (payload.githubToken && payload.githubToken.trim()) {
    updates[SECRET_KEYS.GITHUB_TOKEN] = payload.githubToken.trim();
  }
  if (payload.bunnyStorageKey && payload.bunnyStorageKey.trim()) {
    updates[SECRET_KEYS.BUNNY_STORAGE_API_KEY] = payload.bunnyStorageKey.trim();
  }
  if (payload.bunnyAccountKey && payload.bunnyAccountKey.trim()) {
    updates[SECRET_KEYS.BUNNY_ACCOUNT_API_KEY] = payload.bunnyAccountKey.trim();
  }
  if (payload.cloudflareToken && payload.cloudflareToken.trim()) {
    updates[SECRET_KEYS.CLOUDFLARE_TOKEN] = payload.cloudflareToken.trim();
  }
  if (payload.previewSecret && payload.previewSecret.trim()) {
    updates[SECRET_KEYS.PREVIEW_SECRET] = payload.previewSecret.trim();
  }
  if (payload.workerAuthToken && payload.workerAuthToken.trim()) {
    updates[SECRET_KEYS.WORKER_AUTH_TOKEN] = payload.workerAuthToken.trim();
  }
  if (payload.publisherHmacSecret && payload.publisherHmacSecret.trim()) {
    updates[SECRET_KEYS.PUBLISHER_HMAC_SECRET] = payload.publisherHmacSecret.trim();
  }

  props.setProperties(updates, false);
  return { ok: true, settings: getSettings_() };
}

function getSecret_(key) {
  return PropertiesService.getScriptProperties().getProperty(key) || '';
}

/**
 * Supports per-website Bunny Storage Key override (POSTCMS_BUNNY_KEY_<SITE_ID>)
 * with fallback to global POSTCMS_BUNNY_STORAGE_API_KEY.
 */
function getBunnyStorageKeyForSite_(websiteId) {
  const siteKey = getSecret_('POSTCMS_BUNNY_KEY_' + String(websiteId || '').toUpperCase().replace(/[^A-Z0-9_]/g, '_'));
  return siteKey || getSecret_(SECRET_KEYS.BUNNY_STORAGE_API_KEY);
}

function withLock_(fn, timeoutMs) {
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(timeoutMs || 15000)) {
    throw new Error('Another AI Newsroom task is currently running. Please wait a moment and try again.');
  }
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function fetchWithRetry_(url, options, maxRetries) {
  const retries = typeof maxRetries === 'number' ? maxRetries : 4;
  let lastError = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const resp = UrlFetchApp.fetch(url, Object.assign({ muteHttpExceptions: true }, options || {}));
      const code = resp.getResponseCode();
      if (code >= 200 && code < 300) {
        return resp;
      }
      // Retry on rate limit (429) and transient server/overload errors (500, 502, 503, 504)
      if (code >= 400 && code < 500 && code !== 429) {
        return resp;
      }
      lastError = new Error('HTTP ' + code + ': ' + resp.getContentText().slice(0, 300));
    } catch (err) {
      lastError = err;
    }
    if (attempt < retries) {
      const delayMs = Math.min(12000, Math.pow(2, attempt + 1) * 1000) + Math.floor(Math.random() * 500);
      Utilities.sleep(delayMs);
    }
  }
  throw lastError || new Error('Network request failed after retries.');
}

function validateExternalUrl_(url) {
  if (!url || typeof url !== 'string') throw new Error('URL is required.');
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new Error('Only http:// or https:// URLs are allowed.');
  }
  const match = trimmed.match(/^https?:\/\/([^\/:?#]+)/i);
  if (!match) throw new Error('Invalid URL format.');
  const host = match[1].toLowerCase();
  const blocked = [
    /^localhost$/,
    /^127\./,
    /^10\./,
    /^192\.168\./,
    /^169\.254\./,
    /^0\.0\.0\.0$/,
    /^::1$/,
    /^172\.(1[6-9]|2\d|3[0-1])\./,
    /\.local$/,
    /\.internal$/
  ];
  for (let i = 0; i < blocked.length; i++) {
    if (blocked[i].test(host)) {
      throw new Error('Blocked private or internal host for SSRF protection: ' + host);
    }
  }
  return trimmed;
}

function slugify_(input) {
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

function generateNextArticleId_(projectSheet) {
  let maxNum = 0;
  if (projectSheet) {
    const lastRow = projectSheet.getLastRow();
    if (lastRow >= 3) {
      const colA = projectSheet.getRange(3, 1, lastRow - 2, 1).getValues();
      for (let i = 0; i < colA.length; i++) {
        const val = String(colA[i][0] || '').trim();
        const match = val.match(/^ART-(\d+)$/i);
        if (match) {
          const n = parseInt(match[1], 10);
          if (n > maxNum) maxNum = n;
        }
      }
    }
  }
  return 'ART-' + String(maxNum + 1).padStart(4, '0');
}

function generateArticleId_() {
  return generateNextArticleId_(SpreadsheetApp.getActiveSheet());
}
