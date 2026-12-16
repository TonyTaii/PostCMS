import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, test } from 'node:test';

const TEST_PORT = 3099;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TEMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'postcms-qa-'));
const SERVER_ENTRY = path.resolve(process.cwd(), 'dist-server', 'server.mjs');

let serverProc: ChildProcess | null = null;

async function waitForServerReady(timeoutMs = 12_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${BASE_URL}/api/settings`, { signal: AbortSignal.timeout(1500) });
      if (r.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Isolated QA server failed to start on ${BASE_URL} within ${timeoutMs}ms`);
}

async function startIsolatedServer(): Promise<void> {
  serverProc = spawn(process.execPath, [SERVER_ENTRY], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      POSTCMS_DATA_DIR: TEMP_ROOT
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  await waitForServerReady();
}

async function stopIsolatedServer(): Promise<void> {
  if (!serverProc) return;
  const proc = serverProc;
  serverProc = null;
  await new Promise<void>((resolve) => {
    proc.once('exit', () => resolve());
    proc.kill('SIGTERM');
    setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch {
        // already exited
      }
      resolve();
    }, 3000);
  });
}

async function apiJson<T = Record<string, unknown>>(
  pathname: string,
  init?: RequestInit
): Promise<{ status: number; data: T }> {
  const resp = await fetch(`${BASE_URL}${pathname}`, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init
  });
  const text = await resp.text();
  let data: T;
  try {
    data = JSON.parse(text) as T;
  } catch {
    data = { raw: text } as unknown as T;
  }
  return { status: resp.status, data };
}

function setRoleInTempDb(role: 'admin' | 'editor') {
  const db = new DatabaseSync(path.join(TEMP_ROOT, 'data', 'cms.db'));
  db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('WORKSPACE_ROLE', ?)`).run(role);
  db.close();
}

describe('PostCMS Studio — Real-World QA Suite (Isolated Server & SQLite)', () => {
  before(async () => {
    assert.ok(fs.existsSync(SERVER_ENTRY), `Build server first: ${SERVER_ENTRY} not found`);
    await startIsolatedServer();
  });

  after(async () => {
    await stopIsolatedServer();
    fs.rmSync(TEMP_ROOT, { recursive: true, force: true });
  });

  // --- A. NORMAL USAGE ---
  test('TC-01: Create and list valid website', async () => {
    const res = await apiJson('/api/websites', {
      method: 'POST',
      body: JSON.stringify({
        website_id: 'qa-site-1',
        website_name: 'QA Site One',
        domain: 'https://qa-site-1.example.com',
        framework: 'static',
        storage_type: 'bunny',
        bunny_storage_zone: 'qa-site-1',
        route_pattern: '/tin-tuc/{slug}'
      })
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.ok, true);

    const list = await apiJson<{ websites: Array<{ website_id: string; stats: { total: number } }> }>('/api/websites');
    assert.equal(list.status, 200);
    const found = list.data.websites.find((w) => w.website_id === 'qa-site-1');
    assert.ok(found, 'Created website must appear in GET /api/websites');
    assert.equal(found.stats.total, 0);
  });

  test('TC-02: Manual article lifecycle (create -> patch -> validate -> universal-json)', async () => {
    const created = await apiJson<{ article: { article_id: string } }>('/api/websites/qa-site-1/articles/manual', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Bài viết kiểm thử đầu tiên về bất động sản',
        excerpt: 'Đoạn mô tả ngắn phục vụ kiểm thử SEO và nội dung bài viết.',
        category: 'Tin tức',
        blocks_json: JSON.stringify([
          { type: 'paragraph', text: 'Nội dung chi tiết đoạn một của bài viết kiểm thử chất lượng thương mại.' },
          { type: 'heading', level: 2, text: 'Phân tích chi tiết' },
          { type: 'paragraph', text: 'Nội dung đoạn hai đủ dài để vượt qua kiểm định chất lượng nội dung và SEO.' }
        ]),
        seo_title: 'Bài viết kiểm thử đầu tiên về bất động sản | QA Site',
        meta_description: 'Đoạn mô tả ngắn phục vụ kiểm thử SEO và nội dung bài viết chuẩn Google Search.'
      })
    });
    assert.equal(created.status, 200);
    const id = created.data.article.article_id;
    assert.match(id, /^ART-[A-Z0-9-]+$/);

    const patched = await apiJson<{ article: { editorial_status: string; tags: string } }>(
      `/api/websites/qa-site-1/articles/${id}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ tags: 'bất động sản, qa', editorial_status: 'approved' })
      }
    );
    assert.equal(patched.status, 200);
    assert.equal(patched.data.article.editorial_status, 'approved');

    const val = await apiJson<{ report: { canPublish: boolean }; article: { validation_status: string } }>(
      `/api/websites/qa-site-1/articles/${id}/validate`,
      { method: 'POST' }
    );
    assert.equal(val.status, 200);
    assert.ok(['PASS', 'WARNING'].includes(val.data.article.validation_status));

    const ujson = await apiJson<{ json: { content: { title: string }; seo: { title: string } } }>(
      `/api/websites/qa-site-1/articles/${id}/universal-json`
    );
    assert.equal(ujson.status, 200);
    assert.equal(ujson.data.json.content.title, 'Bài viết kiểm thử đầu tiên về bất động sản');
  });

  test('TC-03: Import multiple valid URLs', async () => {
    const res = await apiJson<{ created: string[] }>('/api/websites/qa-site-1/articles/import', {
      method: 'POST',
      body: JSON.stringify({
        urls: ['https://example.com/bai-bao-1', 'https://example.com/bai-bao-2']
      })
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.created.length, 2);
  });

  test('TC-04 & TC-05: Template Studio read/save & preview-draft with articleOverride + full Social/SEO tags', async () => {
    const tplRes = await apiJson<{ template: { website_id: string } }>('/api/templates/qa-site-1');
    assert.equal(tplRes.status, 200);
    assert.equal(tplRes.data.template.website_id, 'qa-site-1');

    const previewResp = await fetch(`${BASE_URL}/api/templates/qa-site-1/preview-draft/post`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'auto',
        article: {
          title: 'Tiêu đề xem trước thật trên Template',
          slug: 'tieu-de-xem-truoc-that',
          excerpt: 'Sapo bài viết thử nghiệm SEO Social',
          category: 'Phân tích',
          tags: 'facebook, x, linkedin',
          author: 'TonyTaii',
          featured_image_path: '/media/ART-TEST/hero.webp',
          blocks_json: JSON.stringify([{ type: 'paragraph', text: 'Đoạn nội dung xem thử trực tiếp.' }])
        }
      })
    });
    assert.equal(previewResp.status, 200);
    const html = await previewResp.text();
    assert.ok(html.includes('Tiêu đề xem trước thật trên Template'), 'Article title must render in preview');
    assert.ok(html.includes('Đoạn nội dung xem thử trực tiếp.'), 'Article body must render in preview');

    // Regression: Applying a Preset must use site's own homepage shell (NEVER stale Elysian archive/post shell),
    // normalize relative wp-content paths to /wp-content/..., and preserve <style>/<link> after <footer>
    await apiJson('/api/templates/qa-site-1', {
      method: 'PUT',
      body: JSON.stringify({
        home_template_html:
          '<!DOCTYPE html><html><head><title>Park</title><link rel="stylesheet" href="wp-content/themes/park/style.css"></head><body><header><img src="wp-content/uploads/park-logo.png">PARK HEADER</header><main>{{NEWS_GRID_CARDS}}</main><footer>PARK FOOTER</footer><style>.park-footer-css{color:red}</style></body></html>',
        post_template_html:
          '<!DOCTYPE html><html><head><title>Old</title></head><body><header>ELYSIAN OLD HEADER</header><main>{{POST_CONTENT}}</main><footer>ELYSIAN OLD FOOTER</footer></body></html>',
        archive_template_html:
          '<!DOCTYPE html><html><head><title>Old</title></head><body><header>ELYSIAN OLD HEADER</header><main>{{ARCHIVE_GRID_CARDS}}</main><footer>ELYSIAN OLD FOOTER</footer></body></html>'
      })
    });
    const presetRes = await apiJson<{
      template: { post_template_html: string; archive_template_html: string };
    }>('/api/templates/qa-site-1/apply-preset', {
      method: 'POST',
      body: JSON.stringify({ presetId: 'modern_magazine', scope: 'both' })
    });
    assert.equal(presetRes.status, 200);
    for (const rendered of [presetRes.data.template.post_template_html, presetRes.data.template.archive_template_html]) {
      assert.ok(!rendered.includes('ELYSIAN OLD'), 'Must never leak old Elysian header/footer into preset');
      assert.ok(rendered.includes('PARK HEADER') && rendered.includes('PARK FOOTER'), 'Must preserve site own header/footer');
      assert.ok(rendered.includes('href="/wp-content/themes/park/style.css"'), 'Relative CSS path must be root-relative');
      assert.ok(rendered.includes('src="/wp-content/uploads/park-logo.png"'), 'Relative image path must be root-relative');
      assert.ok(rendered.includes('.park-footer-css'), 'Stylesheet/style tags after <footer> must be preserved');
    }

    // Regression: Cross-site saved template assignment must also preserve target website's Header/Footer/CSS!
    const savedTpl = await apiJson<{ template: { id: string } }>('/api/saved-templates', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Other Brand Snapshot',
        source_website_id: 'other-brand-site',
        post_template_html:
          '<!DOCTYPE html><html><head><title>Other</title></head><body><header>OTHER BRAND HEADER</header><main class="custom-body">{{POST_TITLE}}{{POST_CONTENT}}</main><footer>OTHER BRAND FOOTER</footer></body></html>',
        card_template_html: '<article class="other-card">{{CARD_TITLE}}</article>',
        home_template_html: '<!DOCTYPE html><html><body><header>OTHER BRAND HEADER</header>{{NEWS_GRID_CARDS}}<footer>OTHER BRAND FOOTER</footer></body></html>'
      })
    });
    assert.equal(savedTpl.status, 200);
    const assigned = await apiJson<{ template: { post_template_html: string; archive_template_html: string; card_template_html: string } }>(
      '/api/websites/qa-site-1/assign-template',
      {
        method: 'POST',
        body: JSON.stringify({ templateId: savedTpl.data.template.id })
      }
    );
    assert.equal(assigned.status, 200);
    assert.ok(!assigned.data.template.post_template_html.includes('OTHER BRAND HEADER'), 'Cross-site assign must NOT overwrite target header');
    assert.ok(assigned.data.template.post_template_html.includes('PARK HEADER') && assigned.data.template.post_template_html.includes('custom-body'), 'Cross-site assign must wrap transplanted body in target header/footer');
    assert.ok(assigned.data.template.card_template_html.includes('other-card'), 'Cross-site assign must apply saved card layout');
  });

  test('TC-06: Settings save & mask secrets (never expose plaintext API key)', async () => {
    const save = await apiJson<{ settings: Record<string, unknown> }>('/api/settings', {
      method: 'POST',
      body: JSON.stringify({
        aiProvider: 'gemini',
        aiModel: 'gemini-2.5-flash',
        aiApiKey: 'sk-super-secret-test-key-12345',
        bunnyAccountKey: 'bunny-super-secret-999'
      })
    });
    assert.equal(save.status, 200);
    const raw = JSON.stringify(save.data);
    assert.ok(!raw.includes('sk-super-secret-test-key-12345'), 'AI API Key must NEVER be returned in response');
    assert.ok(!raw.includes('bunny-super-secret-999'), 'Bunny Account Key must NEVER be returned in response');
    assert.equal(save.data.settings.hasAiApiKey, true);
    assert.equal(save.data.settings.hasBunnyAccountKey, true);
  });

  // --- B. INVALID INPUT ---
  test('TC-07: Reject empty website_id', async () => {
    const res = await apiJson('/api/websites', {
      method: 'POST',
      body: JSON.stringify({ website_id: '   ', website_name: 'Empty ID' })
    });
    assert.notEqual(res.status, 200);
  });

  test('TC-08: Reject path-traversal / unsafe characters in website_id', async () => {
    const res = await apiJson('/api/websites', {
      method: 'POST',
      body: JSON.stringify({ website_id: '../evil-site', website_name: 'Evil' })
    });
    assert.notEqual(res.status, 200, 'website_id with path traversal "../" MUST be rejected');
  });

  test('TC-09: Vietnamese Unicode title & slugify accuracy', async () => {
    const res = await apiJson<{ article: { slug: string; title: string } }>('/api/websites/qa-site-1/articles/manual', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Đường Đời 100% — "Áo Ấm Mùa Đông" & Dự Án Mới!'
      })
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.article.slug, 'duong-doi-100-ao-am-mua-dong-du-an-moi');
  });

  test('TC-10: Corrupted blocks_json must not crash validate or preview', async () => {
    const created = await apiJson<{ article: { article_id: string } }>('/api/websites/qa-site-1/articles/manual', {
      method: 'POST',
      body: JSON.stringify({ title: 'Broken JSON test', blocks_json: '{NOT VALID JSON[[[' })
    });
    assert.equal(created.status, 200);
    const id = created.data.article.article_id;
    const val = await apiJson(`/api/websites/qa-site-1/articles/${id}/validate`, { method: 'POST' });
    assert.equal(val.status, 200);
  });

  test('TC-11: Import empty URLs or unsafe javascript: URLs must be rejected/filtered', async () => {
    const empty = await apiJson('/api/websites/qa-site-1/articles/import', {
      method: 'POST',
      body: JSON.stringify({ urls: [] })
    });
    assert.equal(empty.status, 200);
    assert.equal((empty.data as { created: string[] }).created.length, 0);

    const bad = await apiJson('/api/websites/qa-site-1/articles/import', {
      method: 'POST',
      body: JSON.stringify({ urls: ['javascript:alert(1)', 'file:///etc/passwd'] })
    });
    // Must either reject with 4xx/5xx or create 0 articles — NEVER import javascript:/file: URLs!
    const createdCount = Array.isArray((bad.data as { created?: string[] }).created)
      ? (bad.data as { created: string[] }).created.length
      : 0;
    assert.ok(bad.status >= 400 || createdCount === 0, 'Unsafe javascript:/file: URLs must not be imported');
  });

  // --- C. USER MISTAKES ---
  test('TC-12: Double delete article is safe and idempotent', async () => {
    const created = await apiJson<{ article: { article_id: string } }>('/api/websites/qa-site-1/articles/manual', {
      method: 'POST',
      body: JSON.stringify({ title: 'To delete twice' })
    });
    const id = created.data.article.article_id;
    const d1 = await apiJson(`/api/websites/qa-site-1/articles/${id}`, { method: 'DELETE' });
    const d2 = await apiJson(`/api/websites/qa-site-1/articles/${id}`, { method: 'DELETE' });
    assert.equal(d1.status, 200);
    assert.equal(d2.status, 200);
  });

  test('TC-13: Publish batch skips draft articles & cancelPending cancels queued jobs', async () => {
    const draft = await apiJson<{ article: { article_id: string } }>('/api/websites/qa-site-1/articles/manual', {
      method: 'POST',
      body: JSON.stringify({ title: 'Draft only', editorial_status: 'draft' })
    });
    const approved = await apiJson<{ article: { article_id: string } }>('/api/websites/qa-site-1/articles/manual', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Approved for queue cancel',
        editorial_status: 'approved',
        seo_title: 'Approved for queue cancel | QA Site',
        meta_description: 'Mô tả SEO đầy đủ cho bài viết kiểm thử hủy hàng đợi xuất bản.',
        blocks_json: JSON.stringify([{ type: 'paragraph', text: 'Test body' }])
      })
    });

    const batch = await apiJson<{ created: { batchId: string; queuedCount: number; skipped: string[] } }>(
      '/api/publish/batch',
      {
        method: 'POST',
        body: JSON.stringify({
          websiteId: 'qa-site-1',
          articleIds: [draft.data.article.article_id, approved.data.article.article_id],
          runImmediately: false
        })
      }
    );
    assert.equal(batch.status, 200);
    assert.equal(batch.data.created.queuedCount, 1);
    assert.equal(batch.data.created.skipped.length, 1);

    const cancel = await apiJson<{ cancelled: number }>('/api/publish/cancel', {
      method: 'POST',
      body: JSON.stringify({ batchId: batch.data.created.batchId })
    });
    assert.equal(cancel.status, 200);
    assert.equal(cancel.data.cancelled, 1);
  });

  test('TC-14: Preview for nonexistent website does not crash server', async () => {
    const r = await fetch(`${BASE_URL}/api/templates/nonexistent-site-xyz/preview/post`);
    assert.equal(r.status, 200);
  });

  // --- D. BOUNDARY CONDITIONS ---
  test('TC-15 & TC-17: Huge 50k-char article + scheduled_at ISO timezone persistence', async () => {
    const bigText = 'Nội dung dài kiểm thử hiệu năng. '.repeat(1500);
    const sched = '2026-12-25T14:30:00.000Z';
    const created = await apiJson<{ article: { article_id: string; scheduled_at: string } }>(
      '/api/websites/qa-site-1/articles/manual',
      {
        method: 'POST',
        body: JSON.stringify({
          title: 'A'.repeat(280),
          scheduled_at: sched,
          blocks_json: JSON.stringify([{ type: 'paragraph', text: bigText }])
        })
      }
    );
    assert.equal(created.status, 200);
    assert.equal(created.data.article.scheduled_at, sched);
  });

  // --- E. NETWORK & EXTERNAL SERVICES ---
  test('TC-18 & TC-20: Worker health without URL & live-progress endpoint', async () => {
    const health = await apiJson('/api/worker/health');
    assert.notEqual(health.status, 200);

    const prog = await apiJson<{ progress: { active: boolean; progress: number } }>('/api/publish/live-progress');
    assert.equal(prog.status, 200);
    assert.equal(typeof prog.data.progress.active, 'boolean');
  });

  // --- F. DATA INTEGRITY ---
  test('TC-21: Persistence across full server restart', async () => {
    const created = await apiJson<{ article: { article_id: string } }>('/api/websites/qa-site-1/articles/manual', {
      method: 'POST',
      body: JSON.stringify({ title: 'Persistent Article Across Restart' })
    });
    const persistId = created.data.article.article_id;

    await stopIsolatedServer();
    await startIsolatedServer();

    const list = await apiJson<{ articles: Array<{ article_id: string; title: string }> }>('/api/websites/qa-site-1/articles');
    assert.equal(list.status, 200);
    const found = list.data.articles.find((a) => a.article_id === persistId);
    assert.ok(found, 'Article must persist after full server restart');
    assert.equal(found.title, 'Persistent Article Across Restart');
  });

  test('TC-22: 10 concurrent manual article creations produce 10 unique article_ids', async () => {
    const promises = Array.from({ length: 10 }, (_, i) =>
      apiJson<{ article: { article_id: string } }>('/api/websites/qa-site-1/articles/manual', {
        method: 'POST',
        body: JSON.stringify({ title: `Concurrent Post #${i + 1}` })
      })
    );
    const results = await Promise.all(promises);
    const ids = results.map((r) => {
      assert.equal(r.status, 200);
      return r.data.article.article_id;
    });
    assert.equal(new Set(ids).size, 10, `Expected 10 unique article_ids, got ${new Set(ids).size}: ${ids.join(', ')}`);
  });

  // --- G. SECURITY & PERMISSION ---
  test('TC-23: RBAC Enforcement — Editor role MUST be blocked from all Admin endpoints', async () => {
    setRoleInTempDb('editor');
    try {
      const checks: Array<[string, string, unknown?]> = [
        ['POST', '/api/websites', { website_id: 'hack-site', website_name: 'Hack' }],
        ['DELETE', '/api/websites/qa-site-1'],
        ['POST', '/api/publish/batch', { websiteId: 'qa-site-1', articleIds: ['ART-0001'] }],
        ['POST', '/api/publish/run', {}],
        ['POST', '/api/publish/retry', {}],
        ['POST', '/api/d1-sync/push-all', {}],
        ['POST', '/api/workspace/invite-token', { role: 'admin' }],
        ['POST', '/api/websites/qa-site-1/purge-cache', {}],
        ['POST', '/api/websites/qa-site-1/rebuild', {}],
        ['PUT', '/api/templates/qa-site-1', { post_template_html: '<p>hacked</p>' }],
        ['POST', '/api/templates/qa-site-1/publish-bunny', {}],
        ['POST', '/api/migration/execute', { websiteId: 'qa-site-1', items: [] }],
        ['POST', '/api/staticpress/export', { websiteId: 'qa-site-1', siteUrl: 'https://example.com', outputDir: 'C:/tmp' }],
        ['POST', '/api/settings', { aiApiKey: 'stolen', publisherHmacSecret: 'hacked' }],
        ['POST', '/api/app/update/apply', {}],
        ['POST', '/api/app/restart', {}]
      ];
      const bypassed: string[] = [];
      for (const [method, url, body] of checks) {
        const res = await apiJson(url, {
          method,
          ...(body !== undefined ? { body: JSON.stringify(body) } : {})
        });
        if (res.status === 200 && (res.data as { ok?: boolean }).ok !== false) {
          bypassed.push(`${method} ${url} (HTTP ${res.status})`);
        }
      }
      assert.equal(bypassed.length, 0, `Editor role bypassed Admin RBAC on: ${bypassed.join(', ')}`);
    } finally {
      setRoleInTempDb('admin');
    }
  });

  test('TC-24: SSRF protection blocks localhost & cloud metadata IPs on extract', async () => {
    const imp = await apiJson<{ created: string[] }>('/api/websites/qa-site-1/articles/import', {
      method: 'POST',
      body: JSON.stringify({ urls: ['http://127.0.0.1:3099/api/settings', 'http://169.254.169.254/latest/meta-data/'] })
    });
    // If import allowed them, extract MUST block them with SSRF error
    for (const id of imp.data.created || []) {
      const ext = await apiJson(`/api/websites/qa-site-1/articles/${id}/extract`, { method: 'POST' });
      assert.notEqual(ext.status, 200, `SSRF extract must be blocked for ${id}`);
    }
  });

  test('TC-25: Path Traversal blocked on /api/templates/:id/static/*', async () => {
    const r1 = await fetch(`${BASE_URL}/api/templates/qa-site-1/static/../../data/cms.db`);
    assert.ok(r1.status === 403 || r1.status === 404, `Expected 403/404 for traversal, got ${r1.status}`);
    const r2 = await fetch(`${BASE_URL}/api/templates/qa-site-1/static/%2e%2e/%2e%2e/data/cms.db`);
    assert.ok(r2.status === 403 || r2.status === 404, `Expected 403/404 for encoded traversal, got ${r2.status}`);
  });

  test('TC-26: XSS payload in article fields is properly escaped in rendered HTML', async () => {
    const xss = '<script>alert("xss")</script>';
    const resp = await fetch(`${BASE_URL}/api/templates/qa-site-1/preview-draft/post`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'auto',
        article: {
          title: `Test ${xss}`,
          slug: 'test-xss',
          excerpt: `Excerpt ${xss}`,
          author: `Author ${xss}`,
          seo_title: `SEO ${xss}`,
          blocks_json: JSON.stringify([{ type: 'paragraph', text: `Body ${xss}` }])
        }
      })
    });
    assert.equal(resp.status, 200);
    const html = await resp.text();
    assert.ok(!html.includes('<script>alert("xss")</script>'), 'Raw <script> XSS tag must NEVER appear unescaped in rendered HTML!');
  });

  // --- H. PERFORMANCE ---
  test('TC-27: Scale test — 500 articles list & stats stay fast (< 500ms)', async () => {
    const db = new DatabaseSync(path.join(TEMP_ROOT, 'data', 'cms.db'));
    const now = new Date().toISOString();
    const stmt = db.prepare(`
      INSERT INTO articles (article_id, website_id, title, slug, category, editorial_status, date_added, modified_date)
      VALUES (?, 'qa-site-1', ?, ?, 'Tin tức', 'draft', ?, ?)
    `);
    db.exec('BEGIN');
    for (let i = 1; i <= 500; i++) {
      stmt.run(`ART-PERF-${i}`, `Perf Article ${i}`, `perf-article-${i}`, now, now);
    }
    db.exec('COMMIT');
    db.close();

    const t0 = Date.now();
    const list = await apiJson<{ articles: unknown[] }>('/api/websites/qa-site-1/articles');
    const listMs = Date.now() - t0;
    assert.equal(list.status, 200);
    assert.ok(list.data.articles.length >= 500);
    assert.ok(listMs < 500, `GET articles (500+ rows) took ${listMs}ms (limit 500ms)`);

    const t1 = Date.now();
    const sites = await apiJson('/api/websites');
    const sitesMs = Date.now() - t1;
    assert.equal(sites.status, 200);
    assert.ok(sitesMs < 300, `GET websites stats took ${sitesMs}ms (limit 300ms)`);
  });

  // --- I. UI/UX & SPA DELIVERY ---
  test('TC-28: Built SPA HTML, CSS/JS assets & Brand SVGs return HTTP 200', async () => {
    const root = await fetch(`${BASE_URL}/`);
    assert.equal(root.status, 200);
    const html = await root.text();
    assert.ok(html.includes('<div id="root">'), 'SPA root mount point missing');
    assert.ok(html.includes('Baloo+2'), 'Claymorphism Baloo 2 font link missing');

    for (const asset of ['/brand/favicon.svg', '/brand/logo-light.svg', '/brand/logo-dark.svg', '/brand/spinner-loading.svg']) {
      const r = await fetch(`${BASE_URL}${asset}`);
      assert.equal(r.status, 200, `Brand asset ${asset} returned HTTP ${r.status}`);
    }
  });

  test('TC-29: AI usage quota endpoint & smart extractor rejects logo/SVG/noise images', async () => {
    const usage = await apiJson<{ ok: boolean; usage: { date: string; rpdUsed: number; rpmCurrent: number; tpmCurrent: number } }>('/api/ai/usage');
    assert.equal(usage.status, 200);
    assert.equal(usage.data.ok, true);
    assert.equal(typeof usage.data.usage.rpdUsed, 'number');
    assert.equal(typeof usage.data.usage.rpmCurrent, 'number');

    const { extractMainArticleFromHtml } = await import('../server/services/extractor.js');
    const sampleHtml = `<!doctype html>
      <html><head>
        <title>Tiến độ dự án tháng 12 | Demo Site</title>
        <meta property="og:site_name" content="Demo Site" />
        <meta property="og:image" content="https://cdn.example.com/2bad72b0-c37c-4fd3-bc60.png" />
      </head><body>
        <header><img src="https://cdn.example.com/2bad72b0-c37c-4fd3-bc60.png" alt="" /><a href="/contact">Liên hệ</a></header>
        <main></main>
        <div hidden id="S:0">
          <div class="wb-post-body-content">
            <img src="https://cdn.example.com/2bad72b0-c37c-4fd3-bc60.png" alt="" />
            <img src="https://cdn.example.com/brand-logo.svg" alt="" />
            <img src="https://cdn.example.com/uuid-loading.png" alt="Loading..." />
            <img src="https://cdn.example.com/uuid-social.png" alt="social" />
            <img src="https://cdn.example.com/tiny-icon.png" width="48" height="48" />
            <p>Dự án đã hoàn thành đổ bê tông tầng 5 và đang thi công kết cấu phần thân đúng tiến độ cam kết với khách hàng.</p>
            <img src="/_next/image?url=https%3A%2F%2Fcdn.example.com%2Freal-construction-photo.jpg&w=1200&q=75" alt="Ảnh thực tế công trường tháng 12" width="1200" height="800" />
            <p>Khu nhà mẫu dự kiến khai trương vào đầu quý tới để đón khách hàng tham quan trải nghiệm trực tiếp.</p>
          </div>
        </div>
        <footer><p>Copyright 2026 Demo Site. All rights reserved.</p></footer>
      </body></html>`;
    const extracted = extractMainArticleFromHtml(sampleHtml, 'https://demo.example.com/vi/posts/tien-do-thang-12');
    assert.equal(extracted.featuredImageUrl, 'https://cdn.example.com/real-construction-photo.jpg');
    assert.ok(!extracted.images.some((im) => /2bad72b0|logo|svg|loading|social|tiny-icon/i.test(im.url)), 'Chrome UUID logo or junk images leaked into candidate list');
    assert.ok(extracted.text.includes('hoàn thành đổ bê tông tầng 5'), 'Main content from Next.js Suspense container was missed');
    assert.ok(!extracted.text.includes('All rights reserved'), 'Footer noise leaked into main article text');
  });

  test('TC-30: Multi-user Auth (Bootstrap -> Login -> Per-Website RBAC -> Viewer/Editor blocks -> Revoke -> Audit Log)', async () => {
    // 1. Before bootstrap: authEnabled = false
    const st0 = await apiJson<{ authEnabled: boolean; userCount: number }>('/api/auth/status');
    assert.equal(st0.status, 200);
    assert.equal(st0.data.authEnabled, false);

    // 2. Bootstrap first Admin
    const boot = await apiJson<{ ok: boolean; token: string; user: { user_id: string; role: string } }>('/api/auth/bootstrap', {
      method: 'POST',
      body: JSON.stringify({ email: 'admin@postcms.test', displayName: 'Tai Admin', password: 'AdminPassword123' })
    });
    assert.equal(boot.status, 200);
    assert.equal(boot.data.user.role, 'admin');
    const adminToken = boot.data.token;
    assert.ok(adminToken.length >= 32);

    // 3. Unauthenticated request MUST now return 401 AUTH_REQUIRED
    const unauth = await apiJson<{ ok: boolean; code?: string }>('/api/websites');
    assert.equal(unauth.status, 401);
    assert.equal(unauth.data.code, 'AUTH_REQUIRED');

    // 4. Create second website qa-site-2 as Admin
    const site2 = await apiJson<{ ok: boolean }>('/api/websites', {
      method: 'POST',
      headers: { 'X-PostCMS-Session': adminToken },
      body: JSON.stringify({ website_id: 'qa-site-2', website_name: 'QA Site Two', domain: 'https://site2.test' })
    });
    assert.equal(site2.status, 200);

    // 5. Create Editor scoped ONLY to qa-site-1, and Viewer scoped to qa-site-1
    const edCreate = await apiJson<{ user: { user_id: string } }>('/api/users', {
      method: 'POST',
      headers: { 'X-PostCMS-Session': adminToken },
      body: JSON.stringify({
        email: 'editor1@postcms.test',
        displayName: 'Minh Editor',
        password: 'EditorPassword123',
        role: 'editor',
        allowedWebsites: ['qa-site-1']
      })
    });
    assert.equal(edCreate.status, 200);
    const editorUserId = edCreate.data.user.user_id;

    const vwCreate = await apiJson<{ user: { user_id: string } }>('/api/users', {
      method: 'POST',
      headers: { 'X-PostCMS-Session': adminToken },
      body: JSON.stringify({
        email: 'viewer1@postcms.test',
        displayName: 'Lan Viewer',
        password: 'ViewerPassword123',
        role: 'viewer',
        allowedWebsites: ['qa-site-1']
      })
    });
    assert.equal(vwCreate.status, 200);

    // 6. Login as Editor -> can only see qa-site-1, blocked from qa-site-2, blocked from /api/users
    const edLogin = await apiJson<{ token: string; user: { display_name: string } }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'editor1@postcms.test', password: 'EditorPassword123' })
    });
    assert.equal(edLogin.status, 200);
    const edToken = edLogin.data.token;

    const edSites = await apiJson<{ websites: Array<{ website_id: string }> }>('/api/websites', {
      headers: { 'X-PostCMS-Session': edToken }
    });
    assert.equal(edSites.status, 200);
    assert.deepEqual(
      edSites.data.websites.map((w) => w.website_id),
      ['qa-site-1'],
      'Editor must only see allowed websites'
    );

    const edBlockedSite2 = await apiJson('/api/websites/qa-site-2/articles', {
      headers: { 'X-PostCMS-Session': edToken }
    });
    assert.equal(edBlockedSite2.status, 403, 'Editor must be blocked from non-allowed website qa-site-2');

    const edBlockedUsers = await apiJson('/api/users', {
      headers: { 'X-PostCMS-Session': edToken }
    });
    assert.equal(edBlockedUsers.status, 403, 'Editor must be blocked from user management');

    // 7. Editor creates an article on qa-site-1 -> created_by & updated_by stamped with Minh Editor
    const edArt = await apiJson<{ article: { article_id: string; created_by?: string; updated_by?: string } }>(
      '/api/websites/qa-site-1/articles/manual',
      {
        method: 'POST',
        headers: { 'X-PostCMS-Session': edToken },
        body: JSON.stringify({ title: 'Bài viết của Minh Editor' })
      }
    );
    assert.equal(edArt.status, 200);
    assert.ok(edArt.data.article.created_by?.includes('Minh Editor'), 'created_by must record Minh Editor');
    assert.ok(edArt.data.article.updated_by?.includes('Minh Editor'), 'updated_by must record Minh Editor');

    // 8. Viewer can read qa-site-1 articles, but is blocked from creating/editing
    const vwLogin = await apiJson<{ token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'viewer1@postcms.test', password: 'ViewerPassword123' })
    });
    assert.equal(vwLogin.status, 200);
    const vwRead = await apiJson('/api/websites/qa-site-1/articles', {
      headers: { 'X-PostCMS-Session': vwLogin.data.token }
    });
    assert.equal(vwRead.status, 200);
    const vwWrite = await apiJson('/api/websites/qa-site-1/articles/manual', {
      method: 'POST',
      headers: { 'X-PostCMS-Session': vwLogin.data.token },
      body: JSON.stringify({ title: 'Viewer should not write' })
    });
    assert.equal(vwWrite.status, 403, 'Viewer must be blocked from all write operations');

    // 9. Admin disables Editor -> Editor session is IMMEDIATELY invalidated (401)
    const disableRes = await apiJson('/api/users/' + encodeURIComponent(editorUserId), {
      method: 'PATCH',
      headers: { 'X-PostCMS-Session': adminToken },
      body: JSON.stringify({ status: 'disabled' })
    });
    assert.equal(disableRes.status, 200);
    const edAfterDisable = await apiJson('/api/websites', {
      headers: { 'X-PostCMS-Session': edToken }
    });
    assert.equal(edAfterDisable.status, 401, 'Disabled user session must be revoked immediately');

    // 10. Audit Logs recorded all actions with actor identity
    const audit = await apiJson<{ logs: Array<{ action: string; actor_email: string; summary: string }> }>('/api/audit-logs', {
      headers: { 'X-PostCMS-Session': adminToken }
    });
    assert.equal(audit.status, 200);
    assert.ok(audit.data.logs.some((l) => l.action === 'article.create' && l.actor_email === 'editor1@postcms.test'));
    assert.ok(audit.data.logs.some((l) => l.action === 'user.update' && l.actor_email === 'admin@postcms.test'));

    // 11. IMP-01 Regression: Admin MUST NOT get 403 on assertAdmin routes when Multi-User Auth is active
    const adminRetry = await apiJson('/api/publish/retry', {
      method: 'POST',
      headers: { 'X-PostCMS-Session': adminToken },
      body: JSON.stringify({})
    });
    assert.equal(adminRetry.status, 200, 'Admin must be allowed to call /api/publish/retry under Multi-User Auth');

    const adminTplSave = await apiJson('/api/templates/qa-site-1', {
      method: 'PUT',
      headers: { 'X-PostCMS-Session': adminToken },
      body: JSON.stringify({ home_grid_limit: 6 })
    });
    assert.equal(adminTplSave.status, 200, 'Admin must be allowed to call PUT /api/templates/:id under Multi-User Auth');

    // 12. IMP-03 Regression: SQLi column injection & protected field override via PATCH must be blocked/ignored
    const sqliPatch = await apiJson<{ article: { publish_status: string; title: string } }>(
      `/api/websites/qa-site-1/articles/${encodeURIComponent(edArt.data.article.article_id)}`,
      {
        method: 'PATCH',
        headers: { 'X-PostCMS-Session': adminToken },
        body: JSON.stringify({
          title: 'Safe Updated Title',
          publish_status: 'PUBLISHED',
          "title = 'HACKED' --": 'evil'
        })
      }
    );
    assert.equal(sqliPatch.status, 200);
    assert.equal(sqliPatch.data.article.title, 'Safe Updated Title');
    assert.notEqual(sqliPatch.data.article.publish_status, 'PUBLISHED', 'PATCH must not allow forging publish_status');

    // 13. IMP-03 Regression: Cross-origin CSRF Origin header MUST be blocked with 403
    const csrfRes = await apiJson('/api/auth/status', {
      headers: { Origin: 'https://evil-attacker.example.com' }
    });
    assert.equal(csrfRes.status, 403, 'Cross-origin request must be blocked with 403 CSRF_FORBIDDEN');

    // 14. IMP-07: Soft-delete Trash -> Restore lifecycle
    const trashArtId = edArt.data.article.article_id;
    const delTrash = await apiJson(`/api/websites/qa-site-1/articles/${encodeURIComponent(trashArtId)}`, {
      method: 'DELETE',
      headers: { 'X-PostCMS-Session': adminToken }
    });
    assert.equal(delTrash.status, 200);
    const trashedList = await apiJson<{ articles: Array<{ article_id: string }> }>('/api/websites/qa-site-1/articles?trash=1', {
      headers: { 'X-PostCMS-Session': adminToken }
    });
    assert.ok(trashedList.data.articles.some((a) => a.article_id === trashArtId), 'Soft-deleted article must appear in Trash');
    const restoreRes = await apiJson(`/api/websites/qa-site-1/articles/${encodeURIComponent(trashArtId)}/restore`, {
      method: 'POST',
      headers: { 'X-PostCMS-Session': adminToken }
    });
    assert.equal(restoreRes.status, 200);

    // 15. IMP-09 & IMP-14: Local Media Upload (magic-bytes validation + serve + list)
    const validPngB64 = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52
    ]).toString('base64');
    const upOk = await apiJson<{ url: string; assetId: string }>('/api/websites/qa-site-1/media/upload', {
      method: 'POST',
      headers: { 'X-PostCMS-Session': adminToken },
      body: JSON.stringify({ dataUrl: `data:image/png;base64,${validPngB64}`, filename: 'hero-test.png' })
    });
    assert.equal(upOk.status, 200);
    assert.ok(upOk.data.url.startsWith('/api/media/qa-site-1/'));

    const upFake = await apiJson('/api/websites/qa-site-1/media/upload', {
      method: 'POST',
      headers: { 'X-PostCMS-Session': adminToken },
      body: JSON.stringify({ base64: Buffer.from('NOT_A_REAL_IMAGE_HTML_SCRIPT').toString('base64'), filename: 'evil.png' })
    });
    assert.equal(upFake.status, 400, 'Fake non-image payload must be rejected by magic-bytes check');

    // 16. IMP-11 & IMP-12: Bulk Edit Metadata & Article Duplicate (Cross-site Syndication)
    const bulkRes = await apiJson<{ updated: number }>('/api/websites/qa-site-1/articles/bulk-edit', {
      method: 'POST',
      headers: { 'X-PostCMS-Session': adminToken },
      body: JSON.stringify({ articleIds: [trashArtId], category: 'Thị trường', author: 'Ban Biên Tập QA' })
    });
    assert.equal(bulkRes.status, 200);
    assert.equal(bulkRes.data.updated, 1);

    const dupRes = await apiJson<{ article: { article_id: string; website_id: string } }>(
      `/api/websites/qa-site-1/articles/${encodeURIComponent(trashArtId)}/duplicate`,
      {
        method: 'POST',
        headers: { 'X-PostCMS-Session': adminToken },
        body: JSON.stringify({ targetWebsiteId: 'qa-site-2' })
      }
    );
    assert.equal(dupRes.status, 200);
    assert.equal(dupRes.data.article.website_id, 'qa-site-2');

    // 17. IMP-08: Verify API keys are encrypted at rest in SQLite (not plaintext)
    const dbCheck = new DatabaseSync(path.join(TEMP_ROOT, 'data', 'cms.db'));
    const rawAiRow = dbCheck.prepare("SELECT value FROM settings WHERE key = 'AI_API_KEY'").get() as { value?: string } | undefined;
    dbCheck.close();
    assert.ok(rawAiRow?.value?.startsWith('enc:v1:'), 'AI_API_KEY must be encrypted with AES-256-GCM in SQLite');

    // 18. Delete website with deleteLocalStatic: true cleans up local static folder & orphan records
    const fakeStaticDir = path.join(TEMP_ROOT, 'dist-sites', 'qa-site-2');
    fs.mkdirSync(fakeStaticDir, { recursive: true });
    fs.writeFileSync(path.join(fakeStaticDir, 'index.html'), '<html>site2</html>', 'utf8');
    await apiJson('/api/templates/qa-site-2', {
      method: 'PUT',
      headers: { 'X-PostCMS-Session': adminToken },
      body: JSON.stringify({ static_folder_path: fakeStaticDir })
    });
    const delSite2 = await apiJson<{ ok: boolean; cleanup?: { deletedLocalStatic: boolean } }>('/api/websites/qa-site-2', {
      method: 'DELETE',
      headers: { 'X-PostCMS-Session': adminToken },
      body: JSON.stringify({ deleteBunny: false, deleteLocalStatic: true })
    });
    assert.equal(delSite2.status, 200);
    assert.equal(delSite2.data.cleanup?.deletedLocalStatic, true);
    assert.equal(fs.existsSync(fakeStaticDir), false, 'Local static folder must be deleted when deleteLocalStatic=true');
  });
});
