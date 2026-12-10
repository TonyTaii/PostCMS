import { PublisherError } from '../utils/errors.js';
import type { WebsiteRuntimeConfig } from '../types.js';

export interface BunnyListEntry {
  ObjectName: string;
  Path: string;
  IsDirectory: boolean;
  Length: number;
}

export interface StorageAdapter {
  getFileText(website: WebsiteRuntimeConfig, relativePath: string): Promise<string | null>;
  listDirectory?(website: WebsiteRuntimeConfig, relativeDir: string): Promise<BunnyListEntry[]>;
  putFile(
    website: WebsiteRuntimeConfig,
    relativePath: string,
    body: Uint8Array | string,
    contentType: string
  ): Promise<string>;
  deleteFile(website: WebsiteRuntimeConfig, relativePath: string): Promise<void>;
  purgePullZone(pullZoneId: string, accountApiKey: string): Promise<{ purged: boolean; warning?: string }>;
}

export function buildBunnyStorageUrl(website: WebsiteRuntimeConfig, relativePath: string): string {
  const hostPrefix =
    !website.bunnyRegion || website.bunnyRegion === 'de' || website.bunnyRegion === 'falkenstein'
      ? ''
      : `${website.bunnyRegion}.`;
  const cleanRel = relativePath.replace(/^\/+/, '');
  const fullPath = website.storagePrefix ? `${website.storagePrefix}/${cleanRel}` : cleanRel;
  return `https://${hostPrefix}storage.bunnycdn.com/${encodeURIComponent(website.bunnyStorageZone)}/${fullPath}`;
}

export function buildPublicCdnUrl(website: WebsiteRuntimeConfig, relativePath: string): string {
  const cleanRel = relativePath.replace(/^\/+/, '');
  const fullPath = website.storagePrefix ? `${website.storagePrefix}/${cleanRel}` : cleanRel;
  return `${website.cdnDomain}/${fullPath}`;
}

export class BunnyStorageAdapter implements StorageAdapter {
  constructor(private readonly fetcher: typeof fetch = fetch) {}

  async getFileText(website: WebsiteRuntimeConfig, relativePath: string): Promise<string | null> {
    const url = buildBunnyStorageUrl(website, relativePath);
    try {
      const resp = await this.fetcher(url, {
        method: 'GET',
        headers: { AccessKey: website.bunnyStorageKey }
      });
      if (!resp.ok) return null;
      return await resp.text();
    } catch {
      return null;
    }
  }

  async listDirectory(website: WebsiteRuntimeConfig, relativeDir: string): Promise<BunnyListEntry[]> {
    const cleanDir = relativeDir.replace(/^\/+|\/+$/g, '');
    const pathWithSlash = cleanDir ? `${cleanDir}/` : '';
    const url = buildBunnyStorageUrl(website, pathWithSlash);
    const resp = await this.fetcher(url, {
      method: 'GET',
      headers: { AccessKey: website.bunnyStorageKey, Accept: 'application/json' }
    });
    if (!resp.ok) return [];
    const data = (await resp.json()) as BunnyListEntry[];
    return Array.isArray(data) ? data : [];
  }

  async putFile(
    website: WebsiteRuntimeConfig,
    relativePath: string,
    body: Uint8Array | string,
    contentType: string
  ): Promise<string> {
    const url = buildBunnyStorageUrl(website, relativePath);
    const payload: ArrayBuffer =
      typeof body === 'string' ? new TextEncoder().encode(body).buffer : new Uint8Array(body).buffer;

    const resp = await this.fetcher(url, {
      method: 'PUT',
      headers: {
        AccessKey: website.bunnyStorageKey,
        'Content-Type': contentType
      },
      body: payload
    });

    if (resp.status === 401 || resp.status === 403) {
      throw new PublisherError(
        'BUNNY_AUTH_ERROR',
        `Invalid Bunny Storage AccessKey for website "${website.websiteId}" (zone: ${website.bunnyStorageZone})`,
        502,
        false
      );
    }

    if (!resp.ok) {
      const msg = (await resp.text()).slice(0, 200);
      throw new PublisherError(
        'BUNNY_UPLOAD_ERROR',
        `Bunny Storage PUT failed (${resp.status}) for ${relativePath}: ${msg}`,
        502,
        true
      );
    }

    return buildPublicCdnUrl(website, relativePath);
  }

  async deleteFile(website: WebsiteRuntimeConfig, relativePath: string): Promise<void> {
    const url = buildBunnyStorageUrl(website, relativePath);
    const resp = await this.fetcher(url, {
      method: 'DELETE',
      headers: { AccessKey: website.bunnyStorageKey }
    });
    if (!resp.ok && resp.status !== 404) {
      throw new PublisherError('BUNNY_UPLOAD_ERROR', `Bunny Storage DELETE failed (${resp.status})`, 502, true);
    }
  }

  async purgePullZone(pullZoneId: string, accountApiKey: string): Promise<{ purged: boolean; warning?: string }> {
    try {
      const resp = await this.fetcher(
        `https://api.bunny.net/pullzone/${encodeURIComponent(pullZoneId)}/purgeCache`,
        {
          method: 'POST',
          headers: { AccessKey: accountApiKey }
        }
      );
      if (!resp.ok) {
        return { purged: false, warning: `Bunny CDN purge returned HTTP ${resp.status}` };
      }
      return { purged: true };
    } catch (err) {
      return { purged: false, warning: err instanceof Error ? err.message : 'CDN purge error' };
    }
  }
}
