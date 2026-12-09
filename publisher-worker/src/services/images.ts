import { PublisherError } from '../utils/errors.js';
import { sha256Hex } from '../utils/hash.js';
import { detectImageMagicBytes, fetchWithSafeRedirects } from '../utils/ssrf.js';
import type { StorageAdapter } from './storage.js';
import type { UniversalContentJson, WebsiteRuntimeConfig } from '../types.js';

const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB
const MAX_IMAGES_PER_ARTICLE = 15;

export interface ProcessedImagesResult {
  article: UniversalContentJson;
  uploadedFiles: string[];
}

/**
 * Downloads external source images securely (SSRF + redirect check + magic-byte verification),
 * uploads them to Bunny Storage under `media/{article-id}/...`, and replaces URLs in render data.
 * Deduplicates identical URLs within the same article and preserves original format.
 */
export async function processArticleImages(
  rawArticle: UniversalContentJson,
  website: WebsiteRuntimeConfig,
  storage: StorageAdapter,
  fetcher: typeof fetch = fetch
): Promise<ProcessedImagesResult> {
  const article = structuredClone(rawArticle);
  const uploadedFiles: string[] = [];
  const urlToCdn = new Map<string, string>();
  let imageCounter = 0;

  async function processSingleUrl(sourceUrl: string, preferredStem: string): Promise<string> {
    const trimmed = sourceUrl.trim();
    if (!trimmed) return trimmed;

    // Already hosted on this website's CDN domain — reuse without re-uploading
    if (trimmed.startsWith(website.cdnDomain)) {
      return trimmed;
    }

    // Relative path without external URL — leave as-is
    if (!/^https?:\/\//i.test(trimmed)) {
      return trimmed;
    }

    const cached = urlToCdn.get(trimmed);
    if (cached) return cached;

    if (imageCounter >= MAX_IMAGES_PER_ARTICLE) {
      throw new PublisherError(
        'IMAGE_DOWNLOAD_ERROR',
        `Article exceeds maximum allowed image count (${MAX_IMAGES_PER_ARTICLE})`,
        400,
        false
      );
    }

    const resp = await fetchWithSafeRedirects(trimmed, fetcher);
    if (!resp.ok) {
      throw new PublisherError(
        'IMAGE_DOWNLOAD_ERROR',
        `Failed to download image (${resp.status}): ${trimmed}`,
        502,
        true
      );
    }

    const buf = await resp.arrayBuffer();
    if (buf.byteLength > MAX_IMAGE_BYTES) {
      throw new PublisherError(
        'IMAGE_TOO_LARGE',
        `Image exceeds ${MAX_IMAGE_BYTES} byte limit: ${trimmed}`,
        400,
        false
      );
    }

    const bytes = new Uint8Array(buf);
    const detected = detectImageMagicBytes(bytes);
    if (!detected) {
      throw new PublisherError(
        'IMAGE_INVALID_BINARY',
        `Downloaded resource is not a valid image binary (HTML/script/corrupt rejected): ${trimmed}`,
        400,
        false
      );
    }

    const hashPrefix = (await sha256Hex(bytes)).slice(0, 8);
    const relPath = `media/${article.id}/${preferredStem}-${hashPrefix}.${detected.extension}`;
    const cdnUrl = await storage.putFile(website, relPath, bytes, detected.mimeType);
    uploadedFiles.push(relPath);
    urlToCdn.set(trimmed, cdnUrl);
    imageCounter += 1;
    return cdnUrl;
  }

  // 1. Featured Image
  if (article.media.featuredImage) {
    const featSource =
      /^https?:\/\//i.test(article.media.featuredImage.src)
        ? article.media.featuredImage.src
        : article.media.featuredImage.originalUrl || article.media.featuredImage.src;
    if (/^https?:\/\//i.test(featSource)) {
      const cdnUrl = await processSingleUrl(featSource, 'featured');
      article.media.featuredImage.src = cdnUrl;
      article.seo.openGraph.image = cdnUrl;
      article.seo.twitter.image = cdnUrl;
    }
  }

  // 2. Content Blocks images & galleries
  let seq = 1;
  for (const block of article.content.content) {
    if (block.type === 'image' && /^https?:\/\//i.test(block.src)) {
      const stem = `image-${String(seq).padStart(3, '0')}`;
      block.src = await processSingleUrl(block.src, stem);
      seq += 1;
    } else if (block.type === 'gallery') {
      for (const item of block.items) {
        if (/^https?:\/\//i.test(item.src)) {
          const stem = `image-${String(seq).padStart(3, '0')}`;
          item.src = await processSingleUrl(item.src, stem);
          seq += 1;
        }
      }
    }
  }

  return { article, uploadedFiles };
}
