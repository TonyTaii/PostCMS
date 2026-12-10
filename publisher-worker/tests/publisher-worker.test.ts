import assert from 'node:assert/strict';
import test from 'node:test';
import { createRouter } from '../src/router.js';
import type { StorageAdapter } from '../src/services/storage.js';
import { MemoryPublisherStore } from '../src/services/store.js';
import type { UniversalContentJson, WebsiteRuntimeConfig, WorkerEnv } from '../src/types.js';
import { PublisherError } from '../src/utils/errors.js';
import { hmacSha256Hex, sha256Hex } from '../src/utils/hash.js';

const TEST_HMAC_SECRET = 'super-secret-hmac-key-for-tests-2026';

// Minimal valid 1x1 PNG magic bytes
const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01
]);

// Minimal valid WebP RIFF....WEBP magic bytes
const VALID_WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x14, 0x00, 0x00, 0x00,
  0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20
]);

class MockBunnyStorage implements StorageAdapter {
  public readonly files = new Map<string, { zone: string; body: Uint8Array | string; contentType: string; url: string }>();
  public putCount = 0;
  public purgeCount = 0;
  public failNextPutMatching: string | null = null;

  async getFileText(website: WebsiteRuntimeConfig, relativePath: string): Promise<string | null> {
    const cleanRel = relativePath.replace(/^\/+/, '');
    const entry = this.files.get(`${website.bunnyStorageZone}/${cleanRel}`);
    if (!entry) return null;
    return typeof entry.body === 'string' ? entry.body : new TextDecoder().decode(entry.body);
  }

  async putFile(
    website: WebsiteRuntimeConfig,
    relativePath: string,
    body: Uint8Array | string,
    contentType: string
  ): Promise<string> {
    if (this.failNextPutMatching && relativePath.includes(this.failNextPutMatching)) {
      this.failNextPutMatching = null;
      throw new PublisherError('BUNNY_UPLOAD_ERROR', 'Simulated Bunny Storage 503 outage', 502, true);
    }
    this.putCount++;
    const key = `${website.bunnyStorageZone}/${relativePath}`;
    const url = `${website.cdnDomain}/${relativePath}`;
    this.files.set(key, { zone: website.bunnyStorageZone, body, contentType, url });
    return url;
  }

  async deleteFile(website: WebsiteRuntimeConfig, relativePath: string): Promise<void> {
    this.files.delete(`${website.bunnyStorageZone}/${relativePath}`);
  }

  async purgePullZone(_pullZoneId: string, _accountApiKey: string): Promise<{ purged: boolean; warning?: string }> {
    this.purgeCount++;
    return { purged: true };
  }
}

function createMockFetcher(): typeof fetch {
  return (async (input: RequestInfo | URL): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.endsWith('/redirect-to-loopback.png')) {
      return new Response(null, {
        status: 302,
        headers: { Location: 'http://127.0.0.1/secret.png' }
      });
    }
    if (url.endsWith('/huge-image.png')) {
      return new Response(VALID_PNG_BYTES, {
        status: 200,
        headers: { 'Content-Type': 'image/png', 'Content-Length': String(10 * 1024 * 1024) }
      });
    }
    if (url.endsWith('/fake-image.jpg')) {
      return new Response('<html><body>Not an image</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'image/jpeg' }
      });
    }
    if (url.endsWith('.png')) {
      return new Response(VALID_PNG_BYTES, { status: 200, headers: { 'Content-Type': 'image/png' } });
    }
    if (url.endsWith('.webp')) {
      return new Response(VALID_WEBP_BYTES, { status: 200, headers: { 'Content-Type': 'image/webp' } });
    }
    return new Response('Not found', { status: 404 });
  }) as typeof fetch;
}

function createTestEnv(): WorkerEnv {
  return {
    PUBLISHER_HMAC_SECRET: TEST_HMAC_SECRET,
    BUNNY_ACCOUNT_API_KEY: 'mock-bunny-account-key',
    WEBSITE_SECRETS_JSON: JSON.stringify({
      SITE001: {
        bunnyStorageKey: 'key-site-001',
        siteName: 'Vietnam Tech Daily',
        siteUrl: 'https://techdaily.example.com',
        bunnyStorageZone: 'zone-site001',
        bunnyRegion: 'sg',
        bunnyPullZoneId: 'pz-001',
        cdnDomain: 'https://cdn1.example.com'
      },
      SITE002: {
        bunnyStorageKey: 'key-site-002',
        siteName: 'Saigon Property News',
        siteUrl: 'https://saigonprop.example.com',
        bunnyStorageZone: 'zone-site002',
        bunnyRegion: 'sg',
        bunnyPullZoneId: 'pz-002',
        cdnDomain: 'https://cdn2.example.com'
      },
      SITE003: {
        bunnyStorageKey: 'key-site-003',
        siteName: 'Finance Digest VN',
        siteUrl: 'https://financedigest.example.com',
        bunnyStorageZone: 'zone-site003',
        bunnyRegion: 'de',
        bunnyPullZoneId: 'pz-003',
        cdnDomain: 'https://cdn3.example.com'
      }
    })
  };
}

async function signedRequest(
  method: string,
  pathname: string,
  bodyObj?: unknown,
  opts?: { secret?: string; nonce?: string; timestamp?: string }
): Promise<Request> {
  const rawBody = bodyObj !== undefined ? JSON.stringify(bodyObj) : '';
  const timestamp = opts?.timestamp ?? String(Math.floor(Date.now() / 1000));
  const nonce = opts?.nonce ?? `nonce-${crypto.randomUUID()}`;
  const secret = opts?.secret ?? TEST_HMAC_SECRET;
  const signingInput = `${timestamp}.${nonce}.${method.toUpperCase()}.${pathname}.${rawBody}`;
  const signature = await hmacSha256Hex(signingInput, secret);

  const init: RequestInit = {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Publisher-Timestamp': timestamp,
      'X-Publisher-Nonce': nonce,
      'X-Publisher-Signature': signature
    }
  };
  if (rawBody) init.body = rawBody;
  return new Request(`https://publisher.example.workers.dev${pathname}`, init);
}

function makeSampleArticle(id: string, slug: string, categoryName: string, categorySlug: string, siteDomain: string): UniversalContentJson {
  const now = '2026-12-09T10:00:00.000Z';
  return {
    schemaVersion: '1.0.0',
    id,
    status: 'approved',
    createdAt: now,
    updatedAt: now,
    content: {
      title: `Bai viet ${id} ve ${categoryName}`,
      slug,
      excerpt: `Tom tat chi tiet cho bai viet ${id} trong chuyen muc ${categoryName}.`,
      category: { name: categoryName, slug: categorySlug },
      tags: [{ name: categoryName, slug: categorySlug }],
      author: { name: 'Ban Bien Tap' },
      source: { name: 'Source Daily', url: 'https://source.example.com/original-article' },
      content: [
        { type: 'paragraph', text: `Doan mo dau cho bai viet ${id} voi thong tin cap nhat.` },
        { type: 'heading', level: 2, text: 'Thong tin chi tiet' },
        {
          type: 'image',
          src: 'https://source.example.com/assets/inline-photo.webp',
          alt: `Hinh anh minh hoa ${id}`,
          caption: `Chu thich anh ${id}`,
          mimeType: 'image/webp'
        },
        { type: 'list', style: 'unordered', items: ['Diem noi bat 1', 'Diem noi bat 2'] }
      ]
    },
    media: {
      featuredImage: {
        src: 'https://source.example.com/assets/cover-photo.png',
        alt: `Anh bia bai viet ${id}`,
        caption: `Anh bia ${id}`,
        credit: 'Source',
        mimeType: 'image/png'
      }
    },
    seo: {
      title: `SEO Title ${id}`,
      description: `Meta description chuan SEO cho bai viet ${id}.`,
      focusKeyphrase: `tu khoa ${id}`,
      canonical: `${siteDomain}/news/${slug}/`,
      robots: { index: true, follow: true },
      openGraph: {
        title: `OG Title ${id}`,
        description: `OG Description ${id}`,
        type: 'article',
        image: 'https://source.example.com/assets/cover-photo.png',
        imageAlt: `Anh bia bai viet ${id}`
      },
      twitter: {
        card: 'summary_large_image',
        title: `TW Title ${id}`,
        description: `TW Description ${id}`,
        image: 'https://source.example.com/assets/cover-photo.png',
        imageAlt: `Anh bia bai viet ${id}`
      },
      schema: { pageType: 'WebPage', articleType: 'NewsArticle' }
    },
    publication: {
      publishedAt: now,
      modifiedAt: now,
      language: 'vi-VN'
    }
  };
}

// ============================================================================
// TEST 1: Single Article Static Publish (HMAC + Image + SEO + JSON-LD + Bunny)
// ============================================================================
test('Test 1: Single Article Static Publish renders SEO/JSON-LD HTML and uploads images to Bunny', async () => {
  const store = new MemoryPublisherStore();
  const storage = new MockBunnyStorage();
  const router = createRouter({ store, storage, fetcher: createMockFetcher() });
  const env = createTestEnv();

  const healthRes = await router(new Request('https://publisher.example.workers.dev/api/v1/health'), env);
  assert.equal(healthRes.status, 200);
  const healthJson = (await healthRes.json()) as { ok: boolean; api_version: string };
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.api_version, '1.0');

  const articleJson = makeSampleArticle('ART-0001', 'tien-do-du-an-thang-12', 'Bat Dong San', 'bat-dong-san', 'https://techdaily.example.com');
  const contentHash = await sha256Hex(JSON.stringify(articleJson));

  const req = await signedRequest('POST', '/api/v1/articles/publish', {
    api_version: '1.0',
    batch_id: 'BATCH-TEST-1',
    job_id: 'JOB-TEST-1-001',
    action: 'publish',
    website: { website_id: 'SITE001', template_id: 'NEWS01', template_version: '1.0.0' },
    article: {
      article_id: 'ART-0001',
      slug: articleJson.content.slug,
      content_hash: contentHash,
      content_json: articleJson,
      images: []
    }
  });

  const resp = await router(req, env);
  assert.equal(resp.status, 200);
  const body = (await resp.json()) as {
    ok: boolean;
    idempotent_replay: boolean;
    job: { status: string; article_url: string; uploaded_files: string[] };
  };
  assert.equal(body.ok, true);
  assert.equal(body.idempotent_replay, false);
  assert.equal(body.job.status, 'PUBLISHED');
  assert.equal(body.job.article_url, 'https://techdaily.example.com/news/tien-do-du-an-thang-12/');

  const htmlEntry = storage.files.get('zone-site001/news/tien-do-du-an-thang-12/index.html');
  assert.ok(htmlEntry, 'Article HTML must be uploaded to Bunny zone-site001');
  const html = String(htmlEntry.body);
  assert.ok(html.includes('<title>SEO Title ART-0001</title>'), 'SEO title must be rendered');
  assert.ok(html.includes('application/ld+json'), 'Schema.org JSON-LD must be rendered');
  assert.ok(html.includes('"@type":"NewsArticle"') || html.includes('"@type": "NewsArticle"'), 'NewsArticle schema present');
  assert.ok(html.includes('https://cdn1.example.com/media/ART-0001/'), 'Images must be rewritten to CDN URL');
});

// ============================================================================
// TEST 2: Batch 10 Articles on Same Website + Single Finalize
// ============================================================================
test('Test 2: Batch 10 articles on same website publishes all 10 and updates index/category/sitemap/robots ONCE', async () => {
  const store = new MemoryPublisherStore();
  const storage = new MockBunnyStorage();
  const router = createRouter({ store, storage, fetcher: createMockFetcher() });
  const env = createTestEnv();

  const batchId = 'BATCH-TEST-2';
  for (let i = 1; i <= 10; i++) {
    const artId = `ART-${String(i).padStart(4, '0')}`;
    const slug = `bai-viet-so-${i}`;
    const catName = i <= 5 ? 'Cong Nghe' : 'Kinh Te';
    const catSlug = i <= 5 ? 'cong-nghe' : 'kinh-te';
    const articleJson = makeSampleArticle(artId, slug, catName, catSlug, 'https://techdaily.example.com');
    const req = await signedRequest('POST', '/api/v1/articles/publish', {
      api_version: '1.0',
      batch_id: batchId,
      job_id: `JOB-B2-${String(i).padStart(3, '0')}`,
      action: 'publish',
      website: { website_id: 'SITE001', template_id: 'NEWS01', template_version: '1.0.0' },
      article: {
        article_id: artId,
        slug,
        content_hash: await sha256Hex(JSON.stringify(articleJson)),
        content_json: articleJson,
        images: []
      }
    });
    const res = await router(req, env);
    assert.equal(res.status, 200);
  }

  // Finalize ONCE for SITE001
  const finReq = await signedRequest('POST', '/api/v1/batches/finalize', {
    batch_id: batchId,
    website_id: 'SITE001',
    action: 'finalize',
    website: { website_id: 'SITE001', template_id: 'NEWS01', template_version: '1.0.0' }
  });
  const finRes = await router(finReq, env);
  assert.equal(finRes.status, 200);
  const finBody = (await finRes.json()) as {
    ok: boolean;
    finalize: { published_articles_count: number; uploaded_files: string[]; cdn_purged: boolean };
  };
  assert.equal(finBody.ok, true);
  assert.equal(finBody.finalize.published_articles_count, 10);
  assert.equal(finBody.finalize.cdn_purged, true);
  assert.equal(storage.purgeCount, 1);

  const newsIndex = String(storage.files.get('zone-site001/news/index.html')?.body || '');
  const homeIndex = String(storage.files.get('zone-site001/index.html')?.body || '');
  const catTech = String(storage.files.get('zone-site001/category/cong-nghe/index.html')?.body || '');
  const catEcon = String(storage.files.get('zone-site001/category/kinh-te/index.html')?.body || '');
  const sitemap = String(storage.files.get('zone-site001/sitemap.xml')?.body || '');
  const robots = String(storage.files.get('zone-site001/robots.txt')?.body || '');

  assert.ok(newsIndex.includes('bai-viet-so-1') && newsIndex.includes('bai-viet-so-10'));
  assert.ok(homeIndex.includes('bai-viet-so-10'));
  assert.ok(catTech.includes('bai-viet-so-1/') && !catTech.includes('bai-viet-so-10/'));
  assert.ok(catEcon.includes('bai-viet-so-10/') && !catEcon.includes('bai-viet-so-1/'));
  assert.ok(sitemap.includes('https://techdaily.example.com/news/bai-viet-so-1/'));
  assert.ok(sitemap.includes('https://techdaily.example.com/news/bai-viet-so-10/'));
  assert.ok(robots.includes('Sitemap: https://techdaily.example.com/sitemap.xml'));

  // Verify GET /api/v1/batches/:id
  const batchGetRes = await router(await signedRequest('GET', `/api/v1/batches/${batchId}`), env);
  assert.equal(batchGetRes.status, 200);
  const batchGetBody = (await batchGetRes.json()) as { batch: { published_count: number; total_jobs: number } };
  assert.equal(batchGetBody.batch.total_jobs, 10);
  assert.equal(batchGetBody.batch.published_count, 10);
});

// ============================================================================
// TEST 3: Batch 10 Articles Across 3 Websites (Zero Cross-Site Leakage)
// ============================================================================
test('Test 3: Batch 10 articles across 3 websites keeps Storage Zones, domains, and sitemaps strictly isolated', async () => {
  const store = new MemoryPublisherStore();
  const storage = new MockBunnyStorage();
  const router = createRouter({ store, storage, fetcher: createMockFetcher() });
  const env = createTestEnv();

  const siteOrder = [
    { id: 'SITE001', domain: 'https://techdaily.example.com', templateId: 'NEWS01' },
    { id: 'SITE002', domain: 'https://saigonprop.example.com', templateId: 'NEWS02' },
    { id: 'SITE003', domain: 'https://financedigest.example.com', templateId: 'NEWS01' }
  ];

  const batchId = 'BATCH-MULTI-3';
  for (let i = 0; i < 10; i++) {
    const site = siteOrder[i % 3];
    const artId = `ART-M-${i + 1}`;
    const slug = `multi-post-${site.id.toLowerCase()}-${i + 1}`;
    const articleJson = makeSampleArticle(artId, slug, 'Tin Tuc', 'tin-tuc', site.domain);
    const req = await signedRequest('POST', '/api/v1/articles/publish', {
      api_version: '1.0',
      batch_id: batchId,
      job_id: `JOB-M-${i + 1}`,
      action: 'publish',
      website: { website_id: site.id, template_id: site.templateId, template_version: '1.0.0' },
      article: {
        article_id: artId,
        slug,
        content_hash: await sha256Hex(JSON.stringify(articleJson)),
        content_json: articleJson,
        images: []
      }
    });
    const res = await router(req, env);
    assert.equal(res.status, 200);
  }

  for (const site of siteOrder) {
    const finRes = await router(
      await signedRequest('POST', '/api/v1/batches/finalize', {
        batch_id: batchId,
        website_id: site.id,
        action: 'finalize',
        website: { website_id: site.id, template_id: site.templateId, template_version: '1.0.0' }
      }),
      env
    );
    assert.equal(finRes.status, 200);
  }

  const sm1 = String(storage.files.get('zone-site001/sitemap.xml')?.body || '');
  const sm2 = String(storage.files.get('zone-site002/sitemap.xml')?.body || '');
  const sm3 = String(storage.files.get('zone-site003/sitemap.xml')?.body || '');

  assert.ok(sm1.includes('multi-post-site001-1') && !sm1.includes('site002') && !sm1.includes('site003'));
  assert.ok(sm2.includes('multi-post-site002-2') && !sm2.includes('site001') && !sm2.includes('site003'));
  assert.ok(sm3.includes('multi-post-site003-3') && !sm3.includes('site001') && !sm3.includes('site002'));
});

// ============================================================================
// TEST 4: Failure & Retry Without Duplicates + Duplicate-Slug Guard
// ============================================================================
test('Test 4: Simulated Bunny failure marks job FAILED and retry succeeds cleanly without duplicates', async () => {
  const store = new MemoryPublisherStore();
  const storage = new MockBunnyStorage();
  const router = createRouter({ store, storage, fetcher: createMockFetcher() });
  const env = createTestEnv();

  storage.failNextPutMatching = 'retry-article/index.html';

  const articleJson = makeSampleArticle('ART-RETRY-1', 'retry-article', 'Tin Tuc', 'tin-tuc', 'https://techdaily.example.com');
  const payload = {
    api_version: '1.0',
    batch_id: 'BATCH-RETRY',
    job_id: 'JOB-RETRY-001',
    action: 'publish',
    website: { website_id: 'SITE001', template_id: 'NEWS01', template_version: '1.0.0' },
    article: {
      article_id: 'ART-RETRY-1',
      slug: 'retry-article',
      content_hash: await sha256Hex(JSON.stringify(articleJson)),
      content_json: articleJson,
      images: []
    }
  };

  const failRes = await router(await signedRequest('POST', '/api/v1/articles/publish', payload), env);
  assert.equal(failRes.status, 502);

  const jobRes = await router(await signedRequest('GET', '/api/v1/jobs/JOB-RETRY-001'), env);
  const jobBody = (await jobRes.json()) as { job: { status: string } };
  assert.equal(jobBody.job.status, 'FAILED');

  const retryPrepRes = await router(await signedRequest('POST', '/api/v1/jobs/JOB-RETRY-001/retry', {}), env);
  assert.equal(retryPrepRes.status, 200);

  const okRes = await router(await signedRequest('POST', '/api/v1/articles/publish', payload), env);
  assert.equal(okRes.status, 200);
  const okBody = (await okRes.json()) as { job: { status: string } };
  assert.equal(okBody.job.status, 'PUBLISHED');

  // Duplicate slug on a DIFFERENT article_id must be rejected with 409 DUPLICATE_SLUG
  const dupArticle = makeSampleArticle('ART-OTHER-999', 'retry-article', 'Tin Tuc', 'tin-tuc', 'https://techdaily.example.com');
  const dupRes = await router(
    await signedRequest('POST', '/api/v1/articles/publish', {
      api_version: '1.0',
      batch_id: 'BATCH-RETRY',
      job_id: 'JOB-DUP-SLUG',
      action: 'publish',
      website: { website_id: 'SITE001', template_id: 'NEWS01', template_version: '1.0.0' },
      article: {
        article_id: 'ART-OTHER-999',
        slug: 'retry-article',
        content_hash: await sha256Hex(JSON.stringify(dupArticle)),
        content_json: dupArticle,
        images: []
      }
    }),
    env
  );
  assert.equal(dupRes.status, 409);
  const dupErr = (await dupRes.json()) as { error: { code: string } };
  assert.equal(dupErr.error.code, 'DUPLICATE_SLUG');
});

// ============================================================================
// TEST 5: Idempotency, HMAC/Replay Nonce, SSRF/Magic-Byte, Website Rebuild
// ============================================================================
test('Test 5: Idempotent Job replay does not re-upload; HMAC/replay/SSRF/fake-image guards block attacks', async () => {
  const store = new MemoryPublisherStore();
  const storage = new MockBunnyStorage();
  const router = createRouter({ store, storage, fetcher: createMockFetcher() });
  const env = createTestEnv();

  const articleJson = makeSampleArticle('ART-IDEM-1', 'idempotent-post', 'Cong Nghe', 'cong-nghe', 'https://techdaily.example.com');
  const payload = {
    api_version: '1.0',
    batch_id: 'BATCH-IDEM',
    job_id: 'JOB-IDEM-001',
    action: 'publish',
    website: { website_id: 'SITE001', template_id: 'NEWS01', template_version: '1.0.0' },
    article: {
      article_id: 'ART-IDEM-1',
      slug: 'idempotent-post',
      content_hash: await sha256Hex(JSON.stringify(articleJson)),
      content_json: articleJson,
      images: []
    }
  };

  // 1st call
  const res1 = await router(await signedRequest('POST', '/api/v1/articles/publish', payload), env);
  assert.equal(res1.status, 200);
  const putsAfterFirst = storage.putCount;

  // 2nd call with same job_id -> idempotent replay, ZERO extra Bunny puts
  const res2 = await router(await signedRequest('POST', '/api/v1/articles/publish', payload), env);
  assert.equal(res2.status, 200);
  const body2 = (await res2.json()) as { idempotent_replay: boolean };
  assert.equal(body2.idempotent_replay, true);
  assert.equal(storage.putCount, putsAfterFirst, 'Idempotent replay must not re-upload to Bunny');

  // Replay nonce attack
  const fixedNonce = 'replayed-nonce-12345';
  const rA = await router(await signedRequest('GET', '/api/v1/jobs/JOB-IDEM-001', undefined, { nonce: fixedNonce }), env);
  assert.equal(rA.status, 200);
  const rB = await router(await signedRequest('GET', '/api/v1/jobs/JOB-IDEM-001', undefined, { nonce: fixedNonce }), env);
  assert.equal(rB.status, 409);

  // Bad HMAC secret
  const badSig = await router(await signedRequest('GET', '/api/v1/jobs/JOB-IDEM-001', undefined, { secret: 'wrong-secret' }), env);
  assert.equal(badSig.status, 401);

  // SSRF image block (127.0.0.1)
  const ssrfArticle = makeSampleArticle('ART-SSRF', 'ssrf-test', 'Cong Nghe', 'cong-nghe', 'https://techdaily.example.com');
  ssrfArticle.media.featuredImage.src = 'http://127.0.0.1/admin.png';
  const ssrfRes = await router(
    await signedRequest('POST', '/api/v1/articles/publish', {
      api_version: '1.0',
      batch_id: 'BATCH-SEC',
      job_id: 'JOB-SSRF',
      action: 'publish',
      website: { website_id: 'SITE001', template_id: 'NEWS01', template_version: '1.0.0' },
      article: {
        article_id: 'ART-SSRF',
        slug: 'ssrf-test',
        content_hash: await sha256Hex(JSON.stringify(ssrfArticle)),
        content_json: ssrfArticle,
        images: []
      }
    }),
    env
  );
  assert.equal(ssrfRes.status, 400);

  // Fake HTML disguised as .jpg (magic-byte check)
  const fakeImgArticle = makeSampleArticle('ART-FAKE', 'fake-img-test', 'Cong Nghe', 'cong-nghe', 'https://techdaily.example.com');
  fakeImgArticle.media.featuredImage.src = 'https://source.example.com/fake-image.jpg';
  const fakeRes = await router(
    await signedRequest('POST', '/api/v1/articles/publish', {
      api_version: '1.0',
      batch_id: 'BATCH-SEC',
      job_id: 'JOB-FAKE',
      action: 'publish',
      website: { website_id: 'SITE001', template_id: 'NEWS01', template_version: '1.0.0' },
      article: {
        article_id: 'ART-FAKE',
        slug: 'fake-img-test',
        content_hash: await sha256Hex(JSON.stringify(fakeImgArticle)),
        content_json: fakeImgArticle,
        images: []
      }
    }),
    env
  );
  assert.equal(fakeRes.status, 400);

  // Website rebuild endpoint
  const rebuildRes = await router(
    await signedRequest('POST', '/api/v1/websites/SITE001/rebuild', {
      website_id: 'SITE001',
      website: { website_id: 'SITE001', template_id: 'NEWS01', template_version: '1.0.0' }
    }),
    env
  );
  assert.equal(rebuildRes.status, 200);
  const rebuildBody = (await rebuildRes.json()) as { rebuild: { published_articles_count: number } };
  assert.equal(rebuildBody.rebuild.published_articles_count, 1);
});

// ============================================================================
// TEST 6: Audit Hardening — IPv6 SSRF, Redirect SSRF, >8MB Limit, UTF-8 HMAC
// ============================================================================
test('Test 6: Blocks IPv6 SSRF, redirect SSRF, >8MB images, and accepts Vietnamese UTF-8 HMAC', async () => {
  const store = new MemoryPublisherStore();
  const storage = new MockBunnyStorage();
  const router = createRouter({ store, storage, fetcher: createMockFetcher() });
  const env = createTestEnv();

  const blockedUrls = [
    'http://[fe80::1]/a.png',
    'http://[fd00::1]/a.png',
    'http://[::ffff:127.0.0.1]/a.png',
    'https://source.example.com/redirect-to-loopback.png'
  ];

  for (let i = 0; i < blockedUrls.length; i++) {
    const art = makeSampleArticle(`ART-V6-${i}`, `v6-test-${i}`, 'Tin Tuc', 'tin-tuc', 'https://techdaily.example.com');
    art.media.featuredImage.src = blockedUrls[i];
    const res = await router(
      await signedRequest('POST', '/api/v1/articles/publish', {
        api_version: '1.0',
        batch_id: 'BATCH-SEC-V6',
        job_id: `JOB-V6-${i}`,
        action: 'publish',
        website: { website_id: 'SITE001', template_id: 'NEWS01', template_version: '1.0.0' },
        article: {
          article_id: `ART-V6-${i}`,
          slug: `v6-test-${i}`,
          content_hash: await sha256Hex(JSON.stringify(art)),
          content_json: art,
          images: []
        }
      }),
      env
    );
    assert.equal(res.status, 400, `Expected 400 SSRF_BLOCKED for ${blockedUrls[i]}`);
    const body = (await res.json()) as { error: { code: string } };
    assert.equal(body.error.code, 'SSRF_BLOCKED');
  }

  // Huge image (>8MB Content-Length) rejected with 400 IMAGE_TOO_LARGE
  const hugeArt = makeSampleArticle('ART-HUGE', 'huge-img-test', 'Tin Tuc', 'tin-tuc', 'https://techdaily.example.com');
  hugeArt.media.featuredImage.src = 'https://source.example.com/huge-image.png';
  const hugeRes = await router(
    await signedRequest('POST', '/api/v1/articles/publish', {
      api_version: '1.0',
      batch_id: 'BATCH-SEC-V6',
      job_id: 'JOB-HUGE',
      action: 'publish',
      website: { website_id: 'SITE001', template_id: 'NEWS01', template_version: '1.0.0' },
      article: {
        article_id: 'ART-HUGE',
        slug: 'huge-img-test',
        content_hash: await sha256Hex(JSON.stringify(hugeArt)),
        content_json: hugeArt,
        images: []
      }
    }),
    env
  );
  assert.equal(hugeRes.status, 400);
  const hugeBody = (await hugeRes.json()) as { error: { code: string } };
  assert.equal(hugeBody.error.code, 'IMAGE_TOO_LARGE');

  // Vietnamese UTF-8 payload signs & publishes cleanly
  const vnArt = makeSampleArticle('ART-VN', 'tien-do-du-an-viet-nam', 'Bất Động Sản', 'bat-dong-san', 'https://techdaily.example.com');
  vnArt.content.title = 'Tiến độ dự án bất động sản tháng 12/2026 tại TP.HCM';
  const vnRes = await router(
    await signedRequest('POST', '/api/v1/articles/publish', {
      api_version: '1.0',
      batch_id: 'BATCH-VN',
      job_id: 'JOB-VN-001',
      action: 'publish',
      website: { website_id: 'SITE001', template_id: 'NEWS01', template_version: '1.0.0' },
      article: {
        article_id: 'ART-VN',
        slug: 'tien-do-du-an-viet-nam',
        content_hash: await sha256Hex(JSON.stringify(vnArt)),
        content_json: vnArt,
        images: []
      }
    }),
    env
  );
  assert.equal(vnRes.status, 200);
});

// ============================================================================
// TEST 7: Audit Hardening — Finalize Lock Conflict, In-Flight TTL & originalUrl
// ============================================================================
test('Test 7: Enforces Finalize LOCK_CONFLICT, JOB_IN_PROGRESS TTL takeover, and uploads featured originalUrl', async () => {
  const store = new MemoryPublisherStore();
  const storage = new MockBunnyStorage();
  const router = createRouter({ store, storage, fetcher: createMockFetcher() });
  const env = createTestEnv();

  // 1. Pre-acquire website lock -> Finalize must return 409 LOCK_CONFLICT
  await store.acquireWebsiteLock('SITE001', 'other-batch:123', 60);
  const lockRes = await router(
    await signedRequest('POST', '/api/v1/batches/finalize', {
      batch_id: 'BATCH-LOCK-TEST',
      website_id: 'SITE001',
      action: 'finalize',
      website: { website_id: 'SITE001', template_id: 'NEWS01', template_version: '1.0.0' }
    }),
    env
  );
  assert.equal(lockRes.status, 409);
  const lockBody = (await lockRes.json()) as { error: { code: string } };
  assert.equal(lockBody.error.code, 'LOCK_CONFLICT');
  await store.releaseWebsiteLock('SITE001', 'other-batch:123');

  // 2. Fresh in-flight PROCESSING job -> returns 409 JOB_IN_PROGRESS (never 200!)
  const art = makeSampleArticle('ART-INFLIGHT', 'inflight-post', 'Cong Nghe', 'cong-nghe', 'https://techdaily.example.com');
  const nowIso = new Date().toISOString();
  await store.upsertJob({
    job_id: 'JOB-INFLIGHT-1',
    batch_id: 'BATCH-IF',
    article_id: 'ART-INFLIGHT',
    website_id: 'SITE001',
    slug: 'inflight-post',
    action: 'publish',
    status: 'PROCESSING',
    attempts: 1,
    content_hash: 'hash-1',
    article_url: null,
    uploaded_files: [],
    error_code: null,
    error_message: null,
    created_at: nowIso,
    updated_at: nowIso,
    completed_at: null
  });

  const payload = {
    api_version: '1.0',
    batch_id: 'BATCH-IF',
    job_id: 'JOB-INFLIGHT-1',
    action: 'publish',
    website: { website_id: 'SITE001', template_id: 'NEWS01', template_version: '1.0.0' },
    article: {
      article_id: 'ART-INFLIGHT',
      slug: 'inflight-post',
      content_hash: await sha256Hex(JSON.stringify(art)),
      content_json: art,
      images: []
    }
  };
  const freshRes = await router(await signedRequest('POST', '/api/v1/articles/publish', payload), env);
  assert.equal(freshRes.status, 409);
  const freshBody = (await freshRes.json()) as { error: { code: string } };
  assert.equal(freshBody.error.code, 'JOB_IN_PROGRESS');

  // Stale PROCESSING (>3 min old) -> allowed to take over and succeed!
  const staleIso = new Date(Date.now() - 180_000).toISOString();
  await store.upsertJob({
    job_id: 'JOB-INFLIGHT-1',
    batch_id: 'BATCH-IF',
    article_id: 'ART-INFLIGHT',
    website_id: 'SITE001',
    slug: 'inflight-post',
    action: 'publish',
    status: 'PROCESSING',
    attempts: 1,
    content_hash: 'hash-1',
    article_url: null,
    uploaded_files: [],
    error_code: null,
    error_message: null,
    created_at: staleIso,
    updated_at: staleIso,
    completed_at: null
  });
  const takeoverRes = await router(await signedRequest('POST', '/api/v1/articles/publish', payload), env);
  assert.equal(takeoverRes.status, 200);

  // 3. Featured image with predicted CDN src + external originalUrl must upload originalUrl to media/<id>/
  const origArt = makeSampleArticle('ART-ORIG', 'orig-url-post', 'Cong Nghe', 'cong-nghe', 'https://techdaily.example.com');
  origArt.media.featuredImage.src = 'https://cdn1.example.com/images/posts/ART-ORIG/predicted.webp';
  origArt.media.featuredImage.originalUrl = 'https://source.example.com/assets/cover-photo.png';
  const origRes = await router(
    await signedRequest('POST', '/api/v1/articles/publish', {
      api_version: '1.0',
      batch_id: 'BATCH-ORIG',
      job_id: 'JOB-ORIG-1',
      action: 'publish',
      website: { website_id: 'SITE001', template_id: 'NEWS01', template_version: '1.0.0' },
      article: {
        article_id: 'ART-ORIG',
        slug: 'orig-url-post',
        content_hash: await sha256Hex(JSON.stringify(origArt)),
        content_json: origArt,
        images: []
      }
    }),
    env
  );
  assert.equal(origRes.status, 200);
  const origBody = (await origRes.json()) as { job: { uploaded_files: string[] } };
  assert.ok(
    origBody.job.uploaded_files.some((f) => f.startsWith('media/ART-ORIG/featured-')),
    'Must download and upload originalUrl to Bunny media/ART-ORIG/featured-*'
  );
});

// ============================================================================
// TEST 8: Per-Website Bunny Partials (/partials/header.html, footer.html, site-brand.css/js)
// ============================================================================
test('Test 8: Injects per-website /partials/header.html, /partials/footer.html, /assets/site-brand.css & .js', async () => {
  const store = new MemoryPublisherStore();
  const storage = new MockBunnyStorage();
  const router = createRouter({ store, storage, fetcher: createMockFetcher() });
  const env = createTestEnv();

  // Seed custom branding partials & assets on SITE001 Bunny Storage
  storage.files.set('zone-site001/partials/header.html', {
    zone: 'zone-site001',
    body: '<header class="custom-animated-header"><nav>Custom Brand Menu</nav></header>',
    contentType: 'text/html',
    url: 'https://cdn1.example.com/partials/header.html'
  });
  storage.files.set('zone-site001/partials/footer.html', {
    zone: 'zone-site001',
    body: '<footer class="custom-footer"><form id="newsletter-form"><input type="email" /></form></footer>',
    contentType: 'text/html',
    url: 'https://cdn1.example.com/partials/footer.html'
  });
  storage.files.set('zone-site001/assets/site-brand.css', {
    zone: 'zone-site001',
    body: '.custom-animated-header { animation: fadeIn 0.3s ease; }',
    contentType: 'text/css',
    url: 'https://cdn1.example.com/assets/site-brand.css'
  });
  storage.files.set('zone-site001/assets/site-brand.js', {
    zone: 'zone-site001',
    body: 'console.log("newsletter ready");',
    contentType: 'application/javascript',
    url: 'https://cdn1.example.com/assets/site-brand.js'
  });

  const art = makeSampleArticle('ART-PARTIAL', 'custom-brand-post', 'Cong Nghe', 'cong-nghe', 'https://techdaily.example.com');
  const pubRes = await router(
    await signedRequest('POST', '/api/v1/articles/publish', {
      api_version: '1.0',
      batch_id: 'BATCH-PARTIAL',
      job_id: 'JOB-PARTIAL-1',
      action: 'publish',
      website: { website_id: 'SITE001', template_id: 'NEWS01', template_version: '1.0.0' },
      article: {
        article_id: 'ART-PARTIAL',
        slug: 'custom-brand-post',
        content_hash: await sha256Hex(JSON.stringify(art)),
        content_json: art,
        images: []
      }
    }),
    env
  );
  assert.equal(pubRes.status, 200);

  const articleHtml = String(storage.files.get('zone-site001/news/custom-brand-post/index.html')?.body || '');
  assert.ok(articleHtml.includes('<header class="custom-animated-header">'), 'Custom header injected into article');
  assert.ok(!articleHtml.includes('<header class="masthead">'), 'Default masthead replaced');
  assert.ok(articleHtml.includes('<form id="newsletter-form">'), 'Custom footer form injected into article');
  assert.ok(articleHtml.includes('/assets/site-brand.css'), 'site-brand.css linked');
  assert.ok(articleHtml.includes('/assets/site-brand.js'), 'site-brand.js linked');

  // Finalize listing pages also receive the same custom partials
  const finRes = await router(
    await signedRequest('POST', '/api/v1/batches/finalize', {
      batch_id: 'BATCH-PARTIAL',
      website_id: 'SITE001',
      action: 'finalize',
      website: { website_id: 'SITE001', template_id: 'NEWS01', template_version: '1.0.0' }
    }),
    env
  );
  assert.equal(finRes.status, 200);

  const homeHtml = String(storage.files.get('zone-site001/index.html')?.body || '');
  assert.ok(homeHtml.includes('<header class="custom-animated-header">'), 'Custom header injected into homepage');
  assert.ok(homeHtml.includes('<form id="newsletter-form">'), 'Custom footer injected into homepage');
});

// ============================================================================
// TEST 9: Dynamic Website Config in D1 (AES-256-GCM Encrypted Bunny Key, Zero CLI)
// ============================================================================
test('Test 9: Saves encrypted per-website Bunny Storage AccessKey via API and publishes without WEBSITE_SECRETS_JSON', async () => {
  const store = new MemoryPublisherStore();
  const storage = new MockBunnyStorage();
  const router = createRouter({ store, storage, fetcher: createMockFetcher() });
  // Only ONE secret (PUBLISHER_HMAC_SECRET) — NO WEBSITE_SECRETS_JSON at all!
  const minimalEnv: WorkerEnv = {
    PUBLISHER_HMAC_SECRET: TEST_HMAC_SECRET
  };

  // 1. Register brand-new website dynamically via PUT /api/v1/websites/SITE_DYN/config
  const putRes = await router(
    await signedRequest('PUT', '/api/v1/websites/SITE_DYN/config', {
      site_name: 'Dynamic Site VN',
      site_url: 'https://dynamic.example.com',
      bunny_storage_zone: 'zone-dynamic',
      bunny_region: 'sg',
      cdn_domain: 'https://cdn-dyn.example.com',
      template_id: 'NEWS01',
      template_version: '1.0.0',
      bunny_storage_key: 'super-secret-bunny-password-123'
    }),
    minimalEnv
  );
  assert.equal(putRes.status, 200);
  const putBody = (await putRes.json()) as { ok: boolean; has_bunny_storage_key: boolean };
  assert.equal(putBody.ok, true);
  assert.equal(putBody.has_bunny_storage_key, true);

  // Verify stored key is encrypted (never plain-text!)
  const storedCfg = await store.getWebsiteConfig('SITE_DYN');
  assert.ok(storedCfg && storedCfg.bunny_storage_key_enc !== 'super-secret-bunny-password-123');

  // 2. Publish article to SITE_DYN using ONLY D1 decrypted key
  const art = makeSampleArticle('ART-DYN-1', 'dynamic-site-post', 'Tin Tuc', 'tin-tuc', 'https://dynamic.example.com');
  const pubRes = await router(
    await signedRequest('POST', '/api/v1/articles/publish', {
      api_version: '1.0',
      batch_id: 'BATCH-DYN',
      job_id: 'JOB-DYN-1',
      action: 'publish',
      website: { website_id: 'SITE_DYN', template_id: 'NEWS01', template_version: '1.0.0' },
      article: {
        article_id: 'ART-DYN-1',
        slug: 'dynamic-site-post',
        content_hash: await sha256Hex(JSON.stringify(art)),
        content_json: art,
        images: []
      }
    }),
    minimalEnv
  );
  assert.equal(pubRes.status, 200);
  assert.ok(storage.files.has('zone-dynamic/news/dynamic-site-post/index.html'));
});

// ============================================================================
// TEST 10: WP Migration — Custom route_pattern (/{slug}) + Adopt Without Overwrite
// ============================================================================
test('Test 10: Supports custom route_pattern (/{slug}) and Adopt merges legacy posts into sitemap without overwriting HTML', async () => {
  const store = new MemoryPublisherStore();
  const storage = new MockBunnyStorage();
  const router = createRouter({ store, storage, fetcher: createMockFetcher() });
  const env: WorkerEnv = { PUBLISHER_HMAC_SECRET: TEST_HMAC_SECRET };

  // Configure site with root /{slug} route pattern (WordPress default)
  await router(
    await signedRequest('PUT', '/api/v1/websites/WP_SITE/config', {
      site_name: 'WP Converted Static',
      site_url: 'https://wpconverted.example.com',
      route_pattern: '/{slug}',
      bunny_storage_zone: 'zone-wp',
      bunny_region: 'sg',
      cdn_domain: 'https://wpconverted.example.com',
      bunny_storage_key: 'wp-secret-key'
    }),
    env
  );

  // Pre-existing legacy HTML on Bunny Storage
  storage.files.set('zone-wp/bai-viet-wp-cu/index.html', {
    zone: 'zone-wp',
    body: '<html><body>LEGACY WP HTML UNTOUCHED</body></html>',
    contentType: 'text/html',
    url: 'https://wpconverted.example.com/bai-viet-wp-cu/index.html'
  });
  const putsBeforeAdopt = storage.putCount;

  // Adopt legacy post into D1 index (must NOT overwrite HTML!)
  const legacyArt = makeSampleArticle('ART-WP-001', 'bai-viet-wp-cu', 'Tin Tuc', 'tin-tuc', 'https://wpconverted.example.com');
  const adoptRes = await router(
    await signedRequest('POST', '/api/v1/articles/adopt', {
      website: { website_id: 'WP_SITE', template_id: 'NEWS01', template_version: '1.0.0' },
      article_id: 'ART-WP-001',
      article_url: 'https://wpconverted.example.com/bai-viet-wp-cu/',
      content_json: legacyArt
    }),
    env
  );
  assert.equal(adoptRes.status, 200);
  assert.equal(storage.putCount, putsBeforeAdopt, 'Adopt must not upload or overwrite HTML');
  assert.equal(
    String(storage.files.get('zone-wp/bai-viet-wp-cu/index.html')?.body),
    '<html><body>LEGACY WP HTML UNTOUCHED</body></html>'
  );

  // Publish a brand-new post -> lands at /bai-viet-moi/index.html (respecting /{slug} route_pattern!)
  const newArt = makeSampleArticle('ART-WP-002', 'bai-viet-moi', 'Tin Tuc', 'tin-tuc', 'https://wpconverted.example.com');
  const pubRes = await router(
    await signedRequest('POST', '/api/v1/articles/publish', {
      api_version: '1.0',
      batch_id: 'BATCH-WP',
      job_id: 'JOB-WP-2',
      action: 'publish',
      website: { website_id: 'WP_SITE', template_id: 'NEWS01', template_version: '1.0.0' },
      article: {
        article_id: 'ART-WP-002',
        slug: 'bai-viet-moi',
        content_hash: await sha256Hex(JSON.stringify(newArt)),
        content_json: newArt,
        images: []
      }
    }),
    env
  );
  assert.equal(pubRes.status, 200);
  assert.ok(storage.files.has('zone-wp/bai-viet-moi/index.html'), 'New post must follow /{slug} route_pattern');

  // Finalize merges BOTH adopted legacy post AND new post into sitemap.xml!
  const finRes = await router(
    await signedRequest('POST', '/api/v1/batches/finalize', {
      batch_id: 'BATCH-WP',
      website_id: 'WP_SITE',
      action: 'finalize',
      website: { website_id: 'WP_SITE', template_id: 'NEWS01', template_version: '1.0.0' }
    }),
    env
  );
  assert.equal(finRes.status, 200);
  const sitemap = String(storage.files.get('zone-wp/sitemap.xml')?.body || '');
  assert.ok(sitemap.includes('https://wpconverted.example.com/bai-viet-wp-cu/'), 'Adopted legacy post in sitemap');
  assert.ok(sitemap.includes('https://wpconverted.example.com/bai-viet-moi/'), 'New post in sitemap');
});
