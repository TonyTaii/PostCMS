import { PublisherError } from '../utils/errors.js';
import { decryptSecret } from '../utils/hash.js';
import type { PublisherStore } from '../services/store.js';
import type { PublishWebsitePayload, StoredWebsiteConfig, WebsiteRuntimeConfig, WorkerEnv } from '../types.js';

interface WebsiteSecretEntry {
  bunnyStorageKey?: string;
  bunnyStorageZone?: string;
  bunnyRegion?: string;
  bunnyPullZoneId?: string;
  cdnDomain?: string;
  siteUrl?: string;
  siteName?: string;
  organizationName?: string;
  logoUrl?: string;
  storagePrefix?: string;
  routePattern?: string;
  language?: string;
}

/**
 * Resolves per-website runtime configuration by combining:
 * 1. Worker Secrets (`WEBSITE_SECRETS_JSON[website_id]`, `BUNNY_STORAGE_KEY`)
 * 2. Request payload website metadata (sourced from Google Sheets WEBSITES tab)
 * 3. Worker env defaults (`BUNNY_STORAGE_ZONE`, `BUNNY_STORAGE_REGION`, `BUNNY_CDN_DOMAIN`)
 *
 * Zero hardcoded website domains, storage zones, or secrets!
 */
export async function resolveWebsiteConfigWithStore(
  websiteId: string,
  payloadWebsite: PublishWebsitePayload | undefined,
  env: WorkerEnv,
  store: PublisherStore
): Promise<WebsiteRuntimeConfig> {
  const stored = await store.getWebsiteConfig(websiteId);
  let decryptedKey = '';
  if (stored?.bunny_storage_key_enc) {
    try {
      decryptedKey = await decryptSecret(stored.bunny_storage_key_enc, env.PUBLISHER_HMAC_SECRET);
    } catch {
      throw new PublisherError(
        'BUNNY_AUTH_ERROR',
        `Failed to decrypt Bunny Storage AccessKey for website "${websiteId}"`,
        500,
        false
      );
    }
  }
  return resolveWebsiteConfig(websiteId, payloadWebsite, env, stored, decryptedKey);
}

export function resolveWebsiteConfig(
  websiteId: string,
  payloadWebsite: PublishWebsitePayload | undefined,
  env: WorkerEnv,
  stored?: StoredWebsiteConfig | null,
  decryptedStorageKey?: string
): WebsiteRuntimeConfig {
  let secretsMap: Record<string, WebsiteSecretEntry> = {};
  if (env.WEBSITE_SECRETS_JSON) {
    try {
      secretsMap = JSON.parse(env.WEBSITE_SECRETS_JSON) as Record<string, WebsiteSecretEntry>;
    } catch {
      throw new PublisherError('INTERNAL_ERROR', 'Invalid WEBSITE_SECRETS_JSON configuration', 500, false);
    }
  }

  const siteSecret = secretsMap[websiteId] || {};
  const bunnyStorageZone = (
    stored?.bunny_storage_zone ||
    siteSecret.bunnyStorageZone ||
    payloadWebsite?.bunny_storage_zone ||
    env.BUNNY_STORAGE_ZONE ||
    ''
  ).trim();

  const bunnyStorageKey = (decryptedStorageKey || siteSecret.bunnyStorageKey || env.BUNNY_STORAGE_KEY || '').trim();
  if (!bunnyStorageZone || !bunnyStorageKey) {
    throw new PublisherError(
      'BUNNY_AUTH_ERROR',
      `Missing Bunny Storage Zone or AccessKey for website "${websiteId}"`,
      500,
      false
    );
  }

  const bunnyRegion = (
    stored?.bunny_region ||
    siteSecret.bunnyRegion ||
    payloadWebsite?.bunny_region ||
    env.BUNNY_STORAGE_REGION ||
    'sg'
  )
    .trim()
    .toLowerCase();

  const cdnDomain = (
    stored?.cdn_domain ||
    siteSecret.cdnDomain ||
    payloadWebsite?.cdn_domain ||
    env.BUNNY_CDN_DOMAIN ||
    `https://${bunnyStorageZone}.b-cdn.net`
  ).replace(/\/+$/, '');

  const siteUrl = (stored?.site_url || siteSecret.siteUrl || payloadWebsite?.site_url || cdnDomain).replace(/\/+$/, '');
  const siteName = stored?.site_name || siteSecret.siteName || payloadWebsite?.site_name || websiteId;

  const rawTemplateId = (payloadWebsite?.template_id || stored?.template_id || 'NEWS01').trim().toUpperCase();
  const normalizedTemplateId = rawTemplateId === 'NEWS01' || rawTemplateId === 'NEWS02' ? rawTemplateId : 'NEWS01';

  return {
    websiteId,
    siteName,
    siteUrl,
    language: siteSecret.language || payloadWebsite?.language || 'vi-VN',
    templateId: normalizedTemplateId,
    templateVersion: stored?.template_version || payloadWebsite?.template_version || '1.0.0',
    routePattern: stored?.route_pattern || siteSecret.routePattern || payloadWebsite?.route_pattern || '/news/{slug}',
    storagePrefix: (siteSecret.storagePrefix ?? payloadWebsite?.storage_prefix ?? '').replace(/^\/+|\/+$/g, ''),
    bunnyStorageZone,
    bunnyRegion,
    bunnyStorageKey,
    bunnyPullZoneId: stored?.bunny_pull_zone_id || siteSecret.bunnyPullZoneId || payloadWebsite?.bunny_pull_zone_id,
    cdnDomain,
    organizationName: siteSecret.organizationName || payloadWebsite?.organization_name || siteName,
    logoUrl: siteSecret.logoUrl || payloadWebsite?.logo_url || '/assets/logo.png'
  };
}
