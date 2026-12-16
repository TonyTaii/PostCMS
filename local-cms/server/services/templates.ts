import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, db, emitDbMutation, getSetting, getWebsite, listArticles, updateArticleFields } from '../db.js';
import { slugify, type ArticleRecord, type WebsiteRecord } from '../types.js';
import { callAiJson } from './ai.js';
import { resolveBunnyStorageAccessKey } from './staticpress.js';
import { buildUniversalJson } from './universal.js';

export interface WebsiteTemplateRecord {
  website_id: string;
  template_mode: 'NEWS01' | 'custom_wp';
  active_template_id: string;
  static_folder_path: string;
  post_template_html: string;
  card_template_html: string;
  home_template_html: string;
  archive_path: string;
  archive_template_html: string;
  archive_per_page: number;
  home_grid_limit: number;
  related_limit: number;
  updated_at: string;
}

export interface SavedTemplateRecord {
  id: string;
  name: string;
  description: string;
  source_website_id: string;
  post_template_html: string;
  card_template_html: string;
  home_template_html: string;
  archive_path?: string;
  archive_template_html?: string;
  archive_per_page?: number;
  home_grid_limit: number;
  related_limit: number;
  updated_at: string;
  used_by_websites?: string[];
}

export const DEFAULT_CARD_TEMPLATE = `<article class="news-card" style="border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;background:#fff;">
  <a href="{{CARD_URL}}" style="display:block;text-decoration:none;color:inherit;">
    <img src="{{CARD_IMAGE}}" alt="{{CARD_ALT}}" loading="lazy" style="width:100%;height:190px;object-fit:cover;display:block;" />
    <div style="padding:14px;">
      <div style="font-size:11px;font-weight:700;color:#2563eb;text-transform:uppercase;">{{CARD_CATEGORY}}</div>
      <h3 style="margin:6px 0;font-size:16px;line-height:1.4;color:#0f172a;">{{CARD_TITLE}}</h3>
      <p style="margin:0 0 8px;font-size:13px;color:#475569;line-height:1.5;">{{CARD_EXCERPT}}</p>
      <time style="font-size:11px;color:#94a3b8;">{{CARD_DATE}}</time>
    </div>
  </a>
</article>`;

export const DEFAULT_POST_TEMPLATE = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  {{SEO_HEAD}}
  <style>
    body{font-family:system-ui,-apple-system,sans-serif;margin:0;background:#f8fafc;color:#1e293b;line-height:1.7}
    .wrap{max-width:860px;margin:0 auto;padding:32px 20px}
    h1{font-size:32px;line-height:1.25;color:#0f172a;margin:12px 0}
    .meta{font-size:13px;color:#64748b;margin-bottom:20px}
    .hero{width:100%;border-radius:12px;margin:16px 0}
    .body img{max-width:100%;border-radius:10px;margin:14px 0}
    .related-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:18px;margin-top:16px}
  </style>
</head>
<body>
  <main class="wrap">
    <div style="font-size:12px;font-weight:700;color:#2563eb;text-transform:uppercase;">{{POST_CATEGORY}}</div>
    <h1>{{POST_TITLE}}</h1>
    <div class="meta">Tác giả: <strong>{{POST_AUTHOR}}</strong> · <time>{{POST_DATE}}</time></div>
    <p style="font-size:17px;color:#475569;">{{POST_EXCERPT}}</p>
    <img class="hero" src="{{POST_IMAGE}}" alt="{{POST_TITLE}}" />
    <article class="body">
      {{POST_CONTENT}}
    </article>
    <section style="margin-top:48px;border-top:1px solid #e2e8f0;padding-top:24px;">
      <h2 style="font-size:20px;margin:0;">Bài viết liên quan</h2>
      <div class="related-grid">
        {{RELATED_POSTS}}
      </div>
    </section>
  </main>
</body>
</html>`;

export const DEFAULT_HOME_TEMPLATE = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{{SITE_NAME}}</title>
  <style>
    body{font-family:system-ui,-apple-system,sans-serif;margin:0;background:#f8fafc;color:#1e293b}
    .wrap{max-width:1120px;margin:0 auto;padding:32px 20px}
    .news-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:20px;margin-top:20px}
  </style>
</head>
<body>
  <main class="wrap">
    <h1 style="margin:0;font-size:28px;">{{SITE_NAME}} — Tin tức mới nhất</h1>
    <section class="news-grid">
      {{NEWS_GRID_CARDS}}
    </section>
  </main>
</body>
</html>`;

export const DEFAULT_ARCHIVE_MAIN_HTML = `<main class="pcms-post-shell pcms-archive-shell" style="max-width:1240px;margin:36px auto 64px;padding:0 20px;">
  <section style="text-align:center;margin-bottom:34px;">
    <div style="display:inline-block;padding:4px 14px;border-radius:999px;font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;background:var(--e-global-color-primary,var(--wp--preset--color--primary,#1f4e3d));color:#fff;margin-bottom:12px;">{{SITE_NAME}}</div>
    <h1 style="margin:0 0 10px;font-size:clamp(28px,3.6vw,42px);line-height:1.22;font-weight:800;">{{ARCHIVE_TITLE}}</h1>
    <p style="margin:0 auto;max-width:680px;font-size:15.5px;opacity:.72;line-height:1.6;">Cập nhật tin tức, tiến độ và thông tin mới nhất từ {{SITE_NAME}}.</p>
    <div class="pcms-archive-cats" style="margin-top:20px;display:flex;flex-wrap:wrap;justify-content:center;gap:8px;">
      {{ARCHIVE_CATEGORIES}}
    </div>
  </section>
  <section class="pcms-archive-grid" style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:28px;">
    {{ARCHIVE_GRID_CARDS}}
  </section>
  <nav class="pcms-archive-pagination" aria-label="Pagination" style="margin-top:44px;display:flex;justify-content:center;align-items:center;gap:8px;flex-wrap:wrap;">
    {{ARCHIVE_PAGINATION}}
  </nav>
</main>
<style>
.pcms-archive-grid > * { min-width: 0; }
.pcms-archive-cat-btn { padding:6px 14px;border-radius:999px;border:1px solid rgba(15,23,42,.14);background:#fff;color:inherit;font-size:12.5px;font-weight:600;cursor:pointer;transition:all .15s; }
.pcms-archive-cat-btn.is-active, .pcms-archive-cat-btn:hover { background:var(--e-global-color-primary,var(--wp--preset--color--primary,#1f4e3d));color:#fff;border-color:transparent; }
.pcms-page-link { display:inline-flex;align-items:center;justify-content:center;min-width:38px;height:38px;padding:0 12px;border-radius:8px;border:1px solid rgba(15,23,42,.14);text-decoration:none;color:inherit;font-size:13.5px;font-weight:600;background:#fff;transition:all .15s; }
.pcms-page-link.is-current, .pcms-page-link:hover { background:var(--e-global-color-primary,var(--wp--preset--color--primary,#1f4e3d));color:#fff;border-color:transparent; }
@media (max-width: 1024px) { .pcms-archive-grid { grid-template-columns:repeat(2,minmax(0,1fr)) !important; gap:20px !important; } }
@media (max-width: 640px) { .pcms-archive-grid { grid-template-columns:1fr !important; gap:18px !important; } }
</style>
<script>
(function(){
  document.addEventListener('click',function(ev){
    var btn=ev.target&&ev.target.closest?ev.target.closest('.pcms-archive-cat-btn'):null;
    if(!btn)return;
    var cat=btn.getAttribute('data-cat')||'__ALL__';
    document.querySelectorAll('.pcms-archive-cat-btn').forEach(function(b){b.classList.toggle('is-active',b===btn);});
    document.querySelectorAll('.pcms-archive-grid > *').forEach(function(card){
      if(cat==='__ALL__'){card.style.display='';return;}
      var text=(card.textContent||'').toLowerCase();
      card.style.display=text.indexOf(cat.toLowerCase())!==-1?'':'none';
    });
  });
})();
</script>`;

export const DEFAULT_ARCHIVE_TEMPLATE = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  {{SEO_HEAD}}
  <style>
    body{font-family:system-ui,-apple-system,sans-serif;margin:0;background:#f8fafc;color:#1e293b}
  </style>
</head>
<body>
${DEFAULT_ARCHIVE_MAIN_HTML}
</body>
</html>`;

export function getWebsiteTemplate(websiteId: string): WebsiteTemplateRecord {
  const row = db
    .prepare('SELECT * FROM website_templates WHERE website_id = ?')
    .get(websiteId) as unknown as WebsiteTemplateRecord | undefined;

  if (row) {
    return {
      ...row,
      active_template_id: row.active_template_id || 'TPL-NEWS01',
      archive_path: row.archive_path ?? '/tin-tuc/',
      archive_template_html: row.archive_template_html || DEFAULT_ARCHIVE_TEMPLATE,
      archive_per_page: row.archive_per_page || 9
    };
  }
  return {
    website_id: websiteId,
    template_mode: 'NEWS01',
    active_template_id: 'TPL-NEWS01',
    static_folder_path: '',
    post_template_html: DEFAULT_POST_TEMPLATE,
    card_template_html: DEFAULT_CARD_TEMPLATE,
    home_template_html: DEFAULT_HOME_TEMPLATE,
    archive_path: '/tin-tuc/',
    archive_template_html: DEFAULT_ARCHIVE_TEMPLATE,
    archive_per_page: 9,
    home_grid_limit: 6,
    related_limit: 4,
    updated_at: ''
  };
}

export interface TemplateWorkflowAnalysis {
  websiteId: string;
  stage: 'need_extract' | 'need_preset' | 'ready';
  sources: {
    hasLocalFolder: boolean;
    localFolderPath: string;
    localHasIndex: boolean;
    hasBunnyStorage: boolean;
    bunnyZone: string;
    bunnyRegion: string;
    recommendedSource: 'local' | 'bunny' | 'none';
  };
  shell: {
    ready: boolean;
    hasHeader: boolean;
    hasFooter: boolean;
    hasCss: boolean;
    hasFontFamily: boolean;
  };
  parts: {
    hasHomeGrid: boolean;
    hasCardTemplate: boolean;
    hasPostPage: boolean;
    hasRelatedPosts: boolean;
    hasArchivePage: boolean;
  };
  missingParts: Array<{
    key: 'home_grid' | 'card_template' | 'post_page' | 'related_posts' | 'archive_page';
    label: string;
  }>;
  recommendedPresetScope: 'both' | 'post_only' | 'grid_only' | 'archive_only';
  previewAllowed: boolean;
  previewAssetOrigin: 'bunny' | 'local' | 'none';
  readinessChecklist: Array<{
    key: string;
    label: string;
    ok: boolean;
    severity: 'error' | 'warn' | 'info';
    hint: string;
  }>;
}

export function analyzeWebsiteTemplateWorkflow(websiteId: string): TemplateWorkflowAnalysis {
  const site = getWebsite(websiteId);
  const tpl = getWebsiteTemplate(websiteId);

  const localFolderPath = (tpl.static_folder_path || '').trim();
  const hasLocalFolder = Boolean(localFolderPath && fs.existsSync(localFolderPath) && fs.statSync(localFolderPath).isDirectory());
  const localHasIndex = Boolean(hasLocalFolder && fs.existsSync(path.join(localFolderPath, 'index.html')));

  const bunnyZone = (site?.bunny_storage_zone || '').trim();
  const bunnyRegion = (site?.bunny_region || 'sg').trim().toLowerCase();
  const hasBunnyStorage = Boolean(site?.storage_type === 'bunny' && bunnyZone);

  // Prioritize Bunny Storage as the shared cloud source of truth for multi-device / new users;
  // fall back to Local Static when Bunny is not configured yet.
  const recommendedSource: 'local' | 'bunny' | 'none' =
    hasBunnyStorage ? 'bunny' : localHasIndex ? 'local' : hasLocalFolder ? 'local' : 'none';

  // Inspect extracted Shell (Header, Footer, CSS links, Font families)
  const combinedShellHtml = [tpl.post_template_html, tpl.home_template_html, tpl.archive_template_html]
    .filter(Boolean)
    .join('\n');

  const hasHeader =
    /<header\b|data-elementor-type=["']header["']|elementor-location-header|class=["'][^"']*\bsite-header\b/i.test(
      combinedShellHtml
    );
  const hasFooter =
    /<footer\b|data-elementor-type=["']footer["']|elementor-location-footer|class=["'][^"']*\bsite-footer\b/i.test(
      combinedShellHtml
    );
  const hasCss =
    /<link\b[^>]*rel=["']stylesheet["']|wp-content\/|elementor\/css|breakdance\/|<style\b[^>]*>[\s\S]{80,}/i.test(
      combinedShellHtml
    );
  const hasFontFamily =
    /fonts\.googleapis|font-family\s*:|@font-face|--e-global-typography|--wp--preset--font|wp-content\/.*font/i.test(
      combinedShellHtml
    );

  const isCustomOrSaved = tpl.template_mode === 'custom_wp' || tpl.active_template_id !== 'TPL-NEWS01';
  const shellReady = Boolean(isCustomOrSaved && (hasHeader || hasCss));

  const hasHomeGrid = tpl.home_template_html.includes('{{NEWS_GRID_CARDS}}');
  const hasCardTemplate =
    tpl.card_template_html.includes('{{CARD_TITLE}}') && tpl.card_template_html.includes('{{CARD_URL}}');
  const hasPostPage =
    tpl.post_template_html.includes('{{POST_TITLE}}') &&
    tpl.post_template_html.includes('{{POST_CONTENT}}') &&
    !tpl.post_template_html.includes('POSTCMS_NEEDS_POST_PRESET');
  const hasRelatedPosts =
    hasPostPage && tpl.post_template_html.includes('{{RELATED_POSTS}}');
  const archiveEnabled = Boolean((tpl.archive_path ?? '').trim());
  const hasArchivePage = !archiveEnabled
    ? true
    : tpl.archive_template_html.includes('{{ARCHIVE_GRID_CARDS}}') &&
      !tpl.archive_template_html.includes('POSTCMS_NEEDS_ARCHIVE_PRESET') &&
      (isCustomOrSaved ? hasHeader || hasCss : true);

  const missingParts: TemplateWorkflowAnalysis['missingParts'] = [];
  if (!hasHomeGrid) missingParts.push({ key: 'home_grid', label: 'Grid Card Post Loop ở Trang chủ' });
  if (!hasCardTemplate) missingParts.push({ key: 'card_template', label: 'Mẫu Card bài viết' });
  if (!hasPostPage) missingParts.push({ key: 'post_page', label: 'Layout Trang bài viết con' });
  if (hasPostPage && !hasRelatedPosts) missingParts.push({ key: 'related_posts', label: 'Lưới Bài viết liên quan' });
  if (archiveEnabled && !hasArchivePage) missingParts.push({ key: 'archive_page', label: 'Trang Tin tức tổng hợp (Archive)' });

  let stage: TemplateWorkflowAnalysis['stage'] = 'ready';
  if (!shellReady) {
    stage = 'need_extract';
  } else if (missingParts.length > 0) {
    stage = 'need_preset';
  }

  let recommendedPresetScope: TemplateWorkflowAnalysis['recommendedPresetScope'] = 'both';
  if (missingParts.length === 1) {
    if (missingParts[0].key === 'home_grid' || missingParts[0].key === 'card_template') {
      recommendedPresetScope = 'grid_only';
    } else if (missingParts[0].key === 'post_page' || missingParts[0].key === 'related_posts') {
      recommendedPresetScope = 'post_only';
    } else if (missingParts[0].key === 'archive_page') {
      recommendedPresetScope = 'archive_only';
    }
  }

  return {
    websiteId,
    stage,
    sources: {
      hasLocalFolder,
      localFolderPath,
      localHasIndex,
      hasBunnyStorage,
      bunnyZone,
      bunnyRegion,
      recommendedSource
    },
    shell: {
      ready: shellReady,
      hasHeader,
      hasFooter,
      hasCss,
      hasFontFamily
    },
    parts: {
      hasHomeGrid,
      hasCardTemplate,
      hasPostPage,
      hasRelatedPosts,
      hasArchivePage
    },
    missingParts,
    recommendedPresetScope,
    previewAllowed: stage === 'ready',
    previewAssetOrigin: hasBunnyStorage ? 'bunny' : hasLocalFolder ? 'local' : 'none',
    readinessChecklist: [
      {
        key: 'bunny_storage',
        label: hasBunnyStorage ? `Bunny Storage (${bunnyZone})` : 'Chưa kết nối Bunny Storage',
        ok: hasBunnyStorage,
        severity: hasBunnyStorage ? 'info' : 'warn',
        hint: hasBunnyStorage
          ? 'Ưu tiên lấy CSS/Ảnh/HTML từ Bunny CDN — mọi máy đều xem thử & xuất bản đồng bộ.'
          : 'Vào tab Websites bấm "Khởi tạo Bunny (1-Click)" để đồng bộ CSS/Ảnh và xuất bản lên Web Live.'
      },
      {
        key: 'shell',
        label: shellReady ? 'Khung giao diện (Header / Footer / CSS)' : 'Thiếu khung giao diện (Header/Footer/CSS)',
        ok: shellReady,
        severity: shellReady ? 'info' : 'error',
        hint: shellReady
          ? 'Đã trích khung giao diện gốc.'
          : hasBunnyStorage
            ? 'Bấm "Trích khung giao diện từ Bunny" ở Bước 1.'
            : 'Bấm "Trích khung giao diện" từ Thư mục Static Local hoặc kết nối Bunny.'
      },
      {
        key: 'slots',
        label:
          missingParts.length === 0
            ? 'Đủ 4 mẫu trang (Bài viết, Card, Trang chủ, Tin tức)'
            : `Thiếu ${missingParts.length} thành phần: ${missingParts.map((m) => m.label).join(', ')}`,
        ok: missingParts.length === 0,
        severity: missingParts.length === 0 ? 'info' : 'warn',
        hint:
          missingParts.length === 0
            ? 'Template đã sẵn sàng để Xem thử & Xuất bản.'
            : 'Bấm "Tự động điền phần thiếu" hoặc chọn 1 Preset giao diện ở Bước 2.'
      },
      {
        key: 'local_static',
        label: hasLocalFolder ? `Có Thư mục Static Local (${localFolderPath})` : 'Chế độ Bunny Cloud (không cần thư mục Local)',
        ok: true,
        severity: 'info',
        hint: hasLocalFolder
          ? 'Khi xuất bản bài mới, app sẽ tự cập nhật đồng thời Local Static và Bunny Live.'
          : 'Máy này đang ưu tiên dữ liệu trực tiếp từ Bunny CDN — bạn có thể xem thử & đăng bài ngay mà không cần tải thư mục Static.'
      }
    ]
  };
}

function buildShellOnlyPlaceholder(
  shell: ReturnType<typeof extractSiteShell>,
  marker: 'POSTCMS_NEEDS_POST_PRESET' | 'POSTCMS_NEEDS_ARCHIVE_PRESET'
): string {
  if (!shell.hasShell) return `<!-- ${marker} -->`;
  return `<!DOCTYPE html>
<html lang="vi">
${shell.headWithSeoSlot}
${shell.bodyOpenTag}
${shell.headerHtml}
<main class="pcms-pending-slot" style="max-width:960px;margin:120px auto 80px;padding:32px;text-align:center;border:2px dashed #cbd5e1;border-radius:16px;background:#f8fafc;">
  <!-- ${marker} -->
  <h2 style="margin:0 0 8px;">Khung Header / Footer / CSS &amp; Font đã tách xong</h2>
  <p style="margin:0;color:#475569;">Hãy chọn 1 Preset Template ở Bước 2 để điền cấu trúc vào đây.</p>
</main>
${shell.footerHtml}
${shell.trailingScripts}
</body>
</html>`;
}

export function getWebsiteTemplateMeta(websiteId: string) {
  const tpl = getWebsiteTemplate(websiteId);
  let name = tpl.template_mode === 'custom_wp' ? 'Custom WP Template' : 'NEWS01';
  if (tpl.active_template_id && tpl.active_template_id !== 'CUSTOM') {
    const saved = db
      .prepare('SELECT name FROM saved_templates WHERE id = ?')
      .get(tpl.active_template_id) as { name?: string } | undefined;
    if (saved?.name) name = saved.name;
  }
  return {
    active_template_id: tpl.active_template_id || 'TPL-NEWS01',
    active_template_name: name,
    template_mode: tpl.template_mode,
    static_folder_path: tpl.static_folder_path || ''
  };
}

export function saveWebsiteTemplate(tpl: WebsiteTemplateRecord): WebsiteTemplateRecord {
  const now = new Date().toISOString();
  const activeId = tpl.active_template_id || 'CUSTOM';
  const normArchivePath = (tpl.archive_path ?? '/tin-tuc/').trim();
  db.prepare(`
    INSERT INTO website_templates (
      website_id, template_mode, active_template_id, static_folder_path,
      post_template_html, card_template_html, home_template_html,
      archive_path, archive_template_html, archive_per_page,
      home_grid_limit, related_limit, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(website_id) DO UPDATE SET
      template_mode = excluded.template_mode,
      active_template_id = excluded.active_template_id,
      static_folder_path = excluded.static_folder_path,
      post_template_html = excluded.post_template_html,
      card_template_html = excluded.card_template_html,
      home_template_html = excluded.home_template_html,
      archive_path = excluded.archive_path,
      archive_template_html = excluded.archive_template_html,
      archive_per_page = excluded.archive_per_page,
      home_grid_limit = excluded.home_grid_limit,
      related_limit = excluded.related_limit,
      updated_at = excluded.updated_at
  `).run(
    tpl.website_id,
    tpl.template_mode || 'custom_wp',
    activeId,
    tpl.static_folder_path || '',
    tpl.post_template_html || DEFAULT_POST_TEMPLATE,
    tpl.card_template_html || DEFAULT_CARD_TEMPLATE,
    tpl.home_template_html || DEFAULT_HOME_TEMPLATE,
    normArchivePath,
    tpl.archive_template_html || DEFAULT_ARCHIVE_TEMPLATE,
    tpl.archive_per_page || 9,
    tpl.home_grid_limit || 6,
    tpl.related_limit || 4,
    now
  );

  // Keep websites.template_id synced with Template Studio selection
  const meta = getWebsiteTemplateMeta(tpl.website_id);
  db.prepare('UPDATE websites SET template_id = ? WHERE website_id = ?').run(meta.active_template_name, tpl.website_id);
  emitDbMutation({ entityType: 'website_template', entityKey: tpl.website_id });
  emitDbMutation({ entityType: 'website', entityKey: tpl.website_id });

  return getWebsiteTemplate(tpl.website_id);
}

// --- SAVED TEMPLATE LIBRARY (Reusable across Websites) ---

function ensureDefaultLibraryTemplate(): void {
  const exists = db.prepare('SELECT id FROM saved_templates WHERE id = ?').get('TPL-NEWS01');
  if (!exists) {
    db.prepare(`
      INSERT INTO saved_templates (
        id, name, description, source_website_id,
        post_template_html, card_template_html, home_template_html,
        home_grid_limit, related_limit, updated_at
      ) VALUES (?, ?, ?, '', ?, ?, ?, 6, 4, ?)
    `).run(
      'TPL-NEWS01',
      'NEWS01 (Mặc định PostCMS)',
      'Mẫu mặc định gọn nhẹ, chuẩn SEO, tự có Grid Loop và Bài viết liên quan.',
      DEFAULT_POST_TEMPLATE,
      DEFAULT_CARD_TEMPLATE,
      DEFAULT_HOME_TEMPLATE,
      new Date().toISOString()
    );
  }
}

export function listSavedTemplates(): SavedTemplateRecord[] {
  ensureDefaultLibraryTemplate();
  const rows = db
    .prepare('SELECT * FROM saved_templates ORDER BY CASE WHEN id = \'TPL-NEWS01\' THEN 0 ELSE 1 END, updated_at DESC')
    .all() as unknown as SavedTemplateRecord[];
  const assignments = db
    .prepare('SELECT website_id, active_template_id FROM website_templates')
    .all() as unknown as Array<{ website_id: string; active_template_id: string }>;

  return rows.map((r) => ({
    ...r,
    used_by_websites: assignments.filter((a) => a.active_template_id === r.id).map((a) => a.website_id)
  }));
}

export function saveTemplateToLibrary(input: {
  id?: string;
  name: string;
  description?: string;
  source_website_id?: string;
  post_template_html: string;
  card_template_html: string;
  home_template_html: string;
  archive_path?: string;
  archive_template_html?: string;
  archive_per_page?: number;
  home_grid_limit?: number;
  related_limit?: number;
}): SavedTemplateRecord {
  ensureDefaultLibraryTemplate();
  const name = input.name.trim();
  if (!name) throw new Error('Tên Template không được để trống.');
  const id = input.id?.trim() || `TPL-${slugify(name).slice(0, 24) || 'custom'}-${Date.now().toString().slice(-4)}`;
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO saved_templates (
      id, name, description, source_website_id,
      post_template_html, card_template_html, home_template_html,
      archive_path, archive_template_html, archive_per_page,
      home_grid_limit, related_limit, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      description = excluded.description,
      source_website_id = excluded.source_website_id,
      post_template_html = excluded.post_template_html,
      card_template_html = excluded.card_template_html,
      home_template_html = excluded.home_template_html,
      archive_path = excluded.archive_path,
      archive_template_html = excluded.archive_template_html,
      archive_per_page = excluded.archive_per_page,
      home_grid_limit = excluded.home_grid_limit,
      related_limit = excluded.related_limit,
      updated_at = excluded.updated_at
  `).run(
    id,
    name,
    (input.description || '').trim(),
    input.source_website_id || '',
    input.post_template_html || DEFAULT_POST_TEMPLATE,
    input.card_template_html || DEFAULT_CARD_TEMPLATE,
    input.home_template_html || DEFAULT_HOME_TEMPLATE,
    input.archive_path ?? '/tin-tuc/',
    input.archive_template_html || DEFAULT_ARCHIVE_TEMPLATE,
    input.archive_per_page || 9,
    input.home_grid_limit || 6,
    input.related_limit || 4,
    now
  );
  emitDbMutation({ entityType: 'saved_template', entityKey: id });

  // If saved from a website, also link that website's active_template_id to this saved template
  if (input.source_website_id) {
    const current = getWebsiteTemplate(input.source_website_id);
    saveWebsiteTemplate({
      ...current,
      template_mode: id === 'TPL-NEWS01' ? 'NEWS01' : 'custom_wp',
      active_template_id: id,
      post_template_html: input.post_template_html,
      card_template_html: input.card_template_html,
      home_template_html: input.home_template_html,
      archive_path: input.archive_path ?? current.archive_path,
      archive_template_html: input.archive_template_html || current.archive_template_html,
      archive_per_page: input.archive_per_page || current.archive_per_page,
      home_grid_limit: input.home_grid_limit || current.home_grid_limit,
      related_limit: input.related_limit || current.related_limit
    });
  }

  return listSavedTemplates().find((t) => t.id === id)!;
}

export function deleteSavedTemplate(templateId: string): void {
  if (templateId === 'TPL-NEWS01') {
    throw new Error('Không thể xóa template mặc định TPL-NEWS01.');
  }
  db.prepare('DELETE FROM saved_templates WHERE id = ?').run(templateId);
  emitDbMutation({ entityType: 'saved_template', entityKey: templateId, deleted: true });
}

export function assignSavedTemplateToWebsite(websiteId: string, templateId: string): WebsiteTemplateRecord {
  ensureDefaultLibraryTemplate();
  const saved = db.prepare('SELECT * FROM saved_templates WHERE id = ?').get(templateId) as unknown as
    | SavedTemplateRecord
    | undefined;
  if (!saved) throw new Error(`Không tìm thấy template "${templateId}" trong Thư viện.`);

  const current = getWebsiteTemplate(websiteId);
  let nextPostHtml = saved.post_template_html;
  let nextCardHtml = saved.card_template_html;
  let nextHomeHtml = saved.home_template_html;
  let nextArchiveHtml = saved.archive_template_html || current.archive_template_html;

  // Cross-site protection: if assigning a saved template from Website A onto Website B,
  // automatically preserve Website B's own Header, Footer, CSS & Font shell (only transplant card + post body layout!)
  const isCrossSite = Boolean(
    saved.source_website_id && saved.source_website_id !== websiteId && templateId !== 'TPL-NEWS01'
  );
  if (isCrossSite) {
    const folder = (current.static_folder_path || '').trim();
    const homeFile = folder ? path.join(folder, 'index.html') : '';
    const targetHomeSource =
      (homeFile && fs.existsSync(homeFile) ? fs.readFileSync(homeFile, 'utf8') : '') ||
      current.home_template_html ||
      '';
    const targetShell = extractSiteShell(targetHomeSource);
    if (targetShell.hasShell) {
      // Extract only the <main> (or <article>) body from the saved post template
      const mainSpan =
        findBalancedSpan(saved.post_template_html || '', /<main\b[^>]*>/i) ||
        findBalancedSpan(saved.post_template_html || '', /<article\b[^>]*>/i);
      const transplantedMain =
        mainSpan && saved.post_template_html.slice(mainSpan.start, mainSpan.end).includes('{{POST_CONTENT}}')
          ? saved.post_template_html.slice(mainSpan.start, mainSpan.end)
          : LAYOUT_PRESETS.modern_magazine.postMainHtml;

      nextPostHtml = `<!DOCTYPE html>
<html lang="vi">
${targetShell.headWithSeoSlot}
${targetShell.bodyOpenTag}
${targetShell.headerHtml}
${transplantedMain}
${targetShell.footerHtml}
${targetShell.trailingScripts}
</body>
</html>`;
      nextHomeHtml = current.home_template_html || targetHomeSource;
      nextArchiveHtml = buildArchiveFromSubpageShell(targetHomeSource);
    }
  }

  const updated = saveWebsiteTemplate({
    ...current,
    website_id: websiteId,
    template_mode: templateId === 'TPL-NEWS01' ? 'NEWS01' : 'custom_wp',
    active_template_id: saved.id,
    post_template_html: nextPostHtml,
    card_template_html: nextCardHtml,
    home_template_html: nextHomeHtml,
    archive_path: saved.archive_path ?? current.archive_path,
    archive_template_html: nextArchiveHtml,
    archive_per_page: saved.archive_per_page || current.archive_per_page,
    home_grid_limit: saved.home_grid_limit,
    related_limit: saved.related_limit
  });

  // Also update websites.template_id for clear visibility across Dashboard / WebsitesView
  db.prepare('UPDATE websites SET template_id = ? WHERE website_id = ?').run(saved.name, websiteId);
  return updated;
}

export function getWebsiteTemplateAssignments() {
  ensureDefaultLibraryTemplate();
  const rows = db
    .prepare('SELECT website_id, active_template_id, static_folder_path, updated_at FROM website_templates')
    .all() as unknown as Array<{
      website_id: string;
      active_template_id: string;
      static_folder_path: string;
      updated_at: string;
    }>;
  return rows;
}

/**
 * Multi-Builder WP Static Template Extractor:
 * Reads a converted static folder (Elementor, Flatsome, Divi, WPBakery, Bricks, Gutenberg...)
 * and converts 1 sample post HTML + homepage index.html into slot-based templates
 * preserving 100% of original CSS, JS, Header, Footer, and animations!
 */
export interface AiStructureMap {
  postContentClass?: string;
  homeCardClass?: string;
  relatedCardClass?: string;
}

export async function extractTemplatesWithAi(
  websiteId: string,
  staticFolderPath: string,
  samplePostRelPath?: string
) {
  const folder = staticFolderPath.trim();
  if (!folder || !fs.existsSync(folder)) {
    throw new Error(`Thư mục Static không tồn tại: "${folder}"`);
  }

  const homePath = path.join(folder, 'index.html');
  const rawHome = fs.existsSync(homePath) ? fs.readFileSync(homePath, 'utf8') : '';
  let postRel = (samplePostRelPath || '').trim().replace(/^\/+/, '');
  if (!postRel) postRel = findFirstSamplePostHtml(folder);
  const rawPost = postRel && fs.existsSync(path.join(folder, postRel)) ? fs.readFileSync(path.join(folder, postRel), 'utf8') : '';

  const homeDigest = buildDomClassDigest(rawHome);
  const postDigest = buildDomClassDigest(rawPost);

  const systemPrompt = [
    'You are a WordPress HTML/CSS template analyzer supporting all builders (Elementor, Flatsome, Divi, Bricks, WPBakery, Kadence, Gutenberg, custom themes).',
    'Given compact DOM class summaries from a converted static homepage and a sample post page, identify the single most specific CSS class name (without leading dot) for:',
    '1. postContentClass: container wrapping the main article body text/images on the post page.',
    '2. homeCardClass: repeating individual post card element inside the homepage news grid/carousel.',
    '3. relatedCardClass: repeating individual post card element inside the related-posts section on the post page.',
    'Return STRICT JSON only with keys: postContentClass, homeCardClass, relatedCardClass (use empty string "" if not present).'
  ].join(' ');

  const userPrompt = [
    'HOMEPAGE DOM CLASSES (tag.classes => sample text):',
    homeDigest.slice(0, 3500),
    '',
    'SAMPLE POST DOM CLASSES (tag.classes => sample text):',
    postDigest.slice(0, 3500)
  ].join('\n');

  const aiMap = await callAiJson<AiStructureMap>(systemPrompt, userPrompt);
  const cleanClass = (s?: string) => (s || '').trim().replace(/^\./, '').split(/\s+/)[0] || '';
  const extra: AiStructureMap = {
    postContentClass: cleanClass(aiMap.postContentClass),
    homeCardClass: cleanClass(aiMap.homeCardClass),
    relatedCardClass: cleanClass(aiMap.relatedCardClass)
  };

  const result = extractTemplatesFromStaticFolder(websiteId, folder, postRel, extra);
  result.report.unshift(
    `🤖 AI đã nhận diện: Content=.${extra.postContentClass || '(auto)'} · HomeCard=.${extra.homeCardClass || '(auto)'} · RelatedCard=.${extra.relatedCardClass || '(auto)'}`
  );
  return { ...result, aiDetectedMap: extra };
}

interface StaticPressManifest {
  schemaVersion?: number;
  generator?: string;
  siteUrl?: string;
  rootRelativeUrls?: boolean;
  builder?: string;
  seoPlugin?: string;
  routePattern?: string;
  samplePostPath?: string | null;
  archivePath?: string | null;
  postCount?: number;
  postPaths?: string[];
}

function normalizeArchiveRoute(raw: string): string {
  const clean = (raw || '').trim().replace(/^https?:\/\/[^/]+/i, '').replace(/index\.html$/i, '').replace(/^\/+|\/+$/g, '');
  return clean ? `/${clean}/` : '';
}

/**
 * Multi-signal Archive / News Listing page detector for ANY WordPress site (supports /tin-tuc/, /news/, /blog/,
 * or any custom slug like /kien-thuc/, /su-kien/, /cap-nhat/!):
 * 1. StaticPress manifest `archivePath`
 * 2. Header navigation menu links matching news/blog keywords
 * 3. Common archive slugs
 * 4. Scanning top-level `slug/index.html` for `body.archive`/`body.blog`/`CollectionPage` or >=3 post cards
 */
export function detectArchivePageInStaticFolder(folder: string): { relFile: string; archivePath: string; reason: string } | null {
  if (!folder || !fs.existsSync(folder)) return null;

  // Signal 1: StaticPress manifest archivePath
  const manifest = readStaticPressManifest(folder);
  if (manifest?.archivePath) {
    const rel = manifest.archivePath.replace(/^\/+/, '');
    if (fs.existsSync(path.join(folder, rel))) {
      return { relFile: rel, archivePath: normalizeArchiveRoute(rel), reason: 'StaticPress Manifest' };
    }
  }

  // Signal 2: Header nav menu links in index.html
  const homePath = path.join(folder, 'index.html');
  if (fs.existsSync(homePath)) {
    const rawHome = fs.readFileSync(homePath, 'utf8');
    const hdrM = rawHome.match(/<(?:header|nav)\b[^>]*>[\s\S]*?<\/(?:header|nav)>/i);
    if (hdrM) {
      const linkRe = /<a\b[^>]*\bhref=["']([^"'#?]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
      let m: RegExpExecArray | null;
      while ((m = linkRe.exec(hdrM[0])) !== null) {
        const href = m[1].trim();
        const label = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
        if (/(tin\s*t[ưu]c|news|blog|b[aà]i\s*vi[eế]t|ki[eế]n\s*th[uứ]c|s[uự]\s*ki[eệ]n|t[aạ]p\s*ch[ií]|c[aậ]p\s*nh[aậ]t)/i.test(label)) {
          const slug = href.replace(/^https?:\/\/[^/]+/i, '').replace(/^\/+|\/+$/g, '');
          if (slug && !slug.includes('/')) {
            const rel = `${slug}/index.html`;
            if (fs.existsSync(path.join(folder, rel))) {
              return { relFile: rel, archivePath: `/${slug}/`, reason: `Header Menu ("${label}")` };
            }
          }
        }
      }
    }
  }

  // Signal 3: Common archive slugs
  const commonSlugs = ['tin-tuc', 'news', 'blog', 'bai-viet', 'kien-thuc', 'su-kien', 'tin-tuc-su-kien', 'tap-chi', 'articles'];
  for (const slug of commonSlugs) {
    const rel = `${slug}/index.html`;
    if (fs.existsSync(path.join(folder, rel))) {
      return { relFile: rel, archivePath: `/${slug}/`, reason: `Đường dẫn chuẩn /${slug}/` };
    }
  }

  // Signal 4: Scan top-level folders for archive/blog/CollectionPage or >=3 post cards
  const skip = new Set(['assets', 'partials', 'media', 'wp-content', 'wp-includes', 'category', 'tag', 'author', 'page']);
  for (const e of fs.readdirSync(folder, { withFileTypes: true })) {
    if (!e.isDirectory() || skip.has(e.name.toLowerCase())) continue;
    const rel = `${e.name}/index.html`;
    const full = path.join(folder, rel);
    if (!fs.existsSync(full)) continue;
    const html = fs.readFileSync(full, 'utf8');
    const isArchiveBody = /<body\b[^>]*class=["'][^"']*\b(?:archive|blog|post-type-archive)\b/i.test(html);
    const isCollectionSchema = /"@type"\s*:\s*"CollectionPage"/i.test(html);
    const cardCount = (html.match(/<(?:article\b|div\b[^>]*class=["'][^"']*\b(?:elementor-post|e-loop-item)\b)/gi) || []).length;
    if (isArchiveBody || isCollectionSchema || cardCount >= 3) {
      return { relFile: rel, archivePath: `/${e.name}/`, reason: 'Nhận diện DOM/Schema Archive' };
    }
  }

  return null;
}

function buildArchiveFromSubpageShell(subpageHtml: string): string {
  const shell = extractSiteShell(subpageHtml);
  if (!shell.hasShell) return DEFAULT_ARCHIVE_TEMPLATE;
  const responsiveHeaderOffsetSnippet = `<style>
  .pcms-archive-shell {
    padding-top: calc(var(--pcms-header-h, 0px) + 28px) !important;
  }
</style>
<script>
(function(){
  function syncHeaderOffset(){
    var hdr = document.querySelector('[data-elementor-type="header"], header');
    if (!hdr) return;
    var pos = window.getComputedStyle(hdr).position;
    var h = (pos === 'fixed' || pos === 'absolute' || pos === 'sticky') ? Math.ceil(hdr.getBoundingClientRect().height) : 0;
    document.documentElement.style.setProperty('--pcms-header-h', h + 'px');
  }
  syncHeaderOffset();
  window.addEventListener('load', syncHeaderOffset);
  window.addEventListener('resize', syncHeaderOffset);
})();
</script>`;
  return `<!DOCTYPE html>
<html lang="vi">
${shell.headWithSeoSlot}
${shell.bodyOpenTag}
${shell.headerHtml}
${DEFAULT_ARCHIVE_MAIN_HTML}
${shell.footerHtml}
${shell.trailingScripts}
${responsiveHeaderOffsetSnippet}
</body>
</html>`;
}

function extractArchiveTemplateFromHtml(rawHtml: string, aiCardClass?: string) {
  let html = rawHtml
    .replace(/<title[^>]*>[\s\S]*?<\/title>/i, '{{SEO_HEAD}}')
    .replace(/<meta[^>]+name=["']description["'][^>]*>/gi, '')
    .replace(/<link[^>]+rel=["']canonical["'][^>]*>/gi, '')
    .replace(/<meta[^>]+property=["']og:[^"']+["'][^>]*>/gi, '')
    .replace(/<meta[^>]+name=["']twitter:[^"']+["'][^>]*>/gi, '')
    .replace(/<script[^>]+type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi, '');
  if (!html.includes('{{SEO_HEAD}}')) {
    html = html.replace(/<\/head>/i, '  {{SEO_HEAD}}\n</head>');
  }

  const grid = extractGridFromHtml(html, '{{ARCHIVE_GRID_CARDS}}', aiCardClass);
  html = grid.templateHtml;

  // Replace existing WP/Elementor pagination <nav> with {{ARCHIVE_PAGINATION}}
  let replacedPagination = false;
  const navSpan = findBalancedSpan(html, /<nav\b[^>]*class=["'][^"']*pagination[^"']*["'][^>]*>/i);
  if (navSpan) {
    const openEnd = html.indexOf('>', navSpan.start) + 1;
    const closeStart = html.lastIndexOf('</', navSpan.end);
    if (openEnd > navSpan.start && closeStart > openEnd) {
      html = `${html.slice(0, openEnd)}\n{{ARCHIVE_PAGINATION}}\n${html.slice(closeStart)}`;
      replacedPagination = true;
    }
  }

  return {
    templateHtml: html,
    cardHtml: grid.cardHtml,
    cardCount: grid.cardCount,
    replacedPagination
  };
}

function readStaticPressManifest(folder: string): StaticPressManifest | null {
  const manifestPath = path.join(folder, 'staticpress.manifest.json');
  if (!fs.existsSync(manifestPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as StaticPressManifest;
  } catch {
    return null;
  }
}

export function extractTemplatesFromStaticFolder(
  websiteId: string,
  staticFolderPath: string,
  samplePostRelPath?: string,
  aiHint?: AiStructureMap
) {
  const folder = staticFolderPath.trim();
  if (!folder || !fs.existsSync(folder)) {
    throw new Error(`Thư mục Static không tồn tại: "${folder}"`);
  }

  const manifest = readStaticPressManifest(folder);
  const homePath = path.join(folder, 'index.html');
  const rawHome = fs.existsSync(homePath) ? fs.readFileSync(homePath, 'utf8') : '';

  let postRel = (samplePostRelPath || '').trim().replace(/^\/+/, '');
  if (!postRel && manifest?.samplePostPath) {
    postRel = manifest.samplePostPath.replace(/^\/+/, '');
  }
  if (!postRel) {
    postRel = findFirstSamplePostHtml(folder);
  }
  const rawPost = postRel && fs.existsSync(path.join(folder, postRel)) ? fs.readFileSync(path.join(folder, postRel), 'utf8') : '';

  // Also locate a fallback non-post subpage HTML for clean subpage Header/Footer when postRel is missing
  let rawSubpage = '';
  if (!rawPost) {
    const subRel = findAnySubpageHtml(folder);
    if (subRel && fs.existsSync(path.join(folder, subRel))) {
      rawSubpage = fs.readFileSync(path.join(folder, subRel), 'utf8');
    }
  }

  const detectedArchive = detectArchivePageInStaticFolder(folder);
  const archiveInfo =
    detectedArchive && fs.existsSync(path.join(folder, detectedArchive.relFile))
      ? {
          ...detectedArchive,
          html: fs.readFileSync(path.join(folder, detectedArchive.relFile), 'utf8')
        }
      : null;

  return runExtractionFromHtmlBundle({
    websiteId,
    sourceLabel: `Local Static (${folder})`,
    staticFolderPath: folder,
    homeHtml: rawHome,
    samplePostRel: postRel,
    postHtml: rawPost,
    subpageHtml: rawSubpage,
    archiveInfo,
    manifest,
    aiHint
  });
}

function findAnySubpageHtml(rootDir: string): string {
  const skip = new Set(['assets', 'partials', 'media', 'wp-content', 'wp-includes', 'category', 'tag', 'author', 'page']);
  for (const e of fs.readdirSync(rootDir, { withFileTypes: true })) {
    if (!e.isDirectory() || skip.has(e.name.toLowerCase())) continue;
    const rel = `${e.name}/index.html`;
    if (fs.existsSync(path.join(rootDir, rel))) return rel;
  }
  return '';
}

function runExtractionFromHtmlBundle(params: {
  websiteId: string;
  sourceLabel: string;
  staticFolderPath: string;
  homeHtml: string;
  samplePostRel: string;
  postHtml: string;
  subpageHtml?: string;
  archiveInfo?: { relFile: string; archivePath: string; reason: string; html: string } | null;
  manifest?: StaticPressManifest | null;
  aiHint?: AiStructureMap;
}) {
  const { websiteId, sourceLabel, staticFolderPath, homeHtml, samplePostRel, postHtml, subpageHtml, archiveInfo, manifest, aiHint } =
    params;
  const report: string[] = [`Nguồn tách: ${sourceLabel}`];
  if (manifest) {
    report.push(
      `StaticPress Manifest: Builder=${manifest.builder || 'auto'} · SEO=${manifest.seoPlugin || 'auto'} · Route=${manifest.routePattern || '/{slug}'} · ${manifest.postCount ?? manifest.postPaths?.length ?? 0} bài viết.`
    );
  }

  // Prefer subpage HTML for Header/Footer/CSS shell so homepage transparent on-top CSS does not leak to subpages
  const shellSourceHtml = postHtml || archiveInfo?.html || subpageHtml || homeHtml;
  const shell = extractSiteShell(shellSourceHtml);
  const homeShell = extractSiteShell(homeHtml);
  const effectiveShell = shell.hasShell ? shell : homeShell;

  let homeTemplate = DEFAULT_HOME_TEMPLATE;
  let cardTemplate = DEFAULT_CARD_TEMPLATE;
  let postTemplate = effectiveShell.hasShell
    ? buildShellOnlyPlaceholder(effectiveShell, 'POSTCMS_NEEDS_POST_PRESET')
    : DEFAULT_POST_TEMPLATE;
  let archiveTemplate = effectiveShell.hasShell
    ? buildShellOnlyPlaceholder(effectiveShell, 'POSTCMS_NEEDS_ARCHIVE_PRESET')
    : DEFAULT_ARCHIVE_TEMPLATE;
  let archivePath = '/tin-tuc/';
  let extractedHomeCard = '';

  // 1. Extract Home & Grid Card from index.html
  if (homeHtml) {
    const extractedHome = extractGridFromHtml(homeHtml, '{{NEWS_GRID_CARDS}}', aiHint?.homeCardClass);
    homeTemplate = extractedHome.templateHtml;
    if (extractedHome.cardHtml && extractedHome.cardCount >= 2) {
      extractedHomeCard = extractedHome.cardHtml;
      cardTemplate = extractedHome.cardHtml;
      report.push(`Trang chủ: Đã tách Header/Footer/CSS & nhận diện Grid Loop (${extractedHome.cardCount} cards).`);
    } else {
      report.push(
        'Trang chủ: Đã tách Header/Footer/CSS & Font Family, nhưng trang chủ gốc CHƯA CÓ Grid Card Post Loop → Cần chọn Preset ở Bước 2.'
      );
    }
  } else {
    report.push('Không tìm thấy index.html trang chủ — dùng mẫu mặc định.');
  }

  // 2. Extract Sample Post Page (preserve shell placeholder if no native post content container exists)
  if (postHtml) {
    const extractedPost = extractPostTemplateFromHtml(postHtml, aiHint);
    if (extractedPost.replacedContent) {
      postTemplate = extractedPost.templateHtml;
      if (!extractedHomeCard && extractedPost.relatedCardHtml) {
        cardTemplate = extractedPost.relatedCardHtml;
      }
      report.push(`Bài viết mẫu (${samplePostRel}): ${extractedPost.summary}`);
    } else {
      const subShell = extractSiteShell(postHtml);
      postTemplate = subShell.hasShell
        ? buildShellOnlyPlaceholder(subShell, 'POSTCMS_NEEDS_POST_PRESET')
        : postTemplate;
      report.push(
        `Trang con (${samplePostRel}): Đã tách Header/Footer/CSS & Font Family, chưa có bố cục bài viết con → Chọn Preset ở Bước 2.`
      );
    }
  } else {
    report.push(
      'Bài viết con: Web gốc chưa có bài viết mẫu → Đã giữ Header/Footer/CSS & Font Family, chọn Preset ở Bước 2 để hoàn thiện.'
    );
  }

  // 3. Extract News Archive / Listing Page (/tin-tuc/, /news/, /blog/, or nav slug)
  if (archiveInfo?.html) {
    const extractedArchive = extractArchiveTemplateFromHtml(archiveInfo.html, aiHint?.homeCardClass);
    archivePath = archiveInfo.archivePath;
    if (extractedArchive.cardCount >= 2) {
      archiveTemplate = extractedArchive.templateHtml;
      if (!extractedHomeCard && extractedArchive.cardHtml && cardTemplate === DEFAULT_CARD_TEMPLATE) {
        cardTemplate = extractedArchive.cardHtml;
      }
      report.push(
        `Trang Tin tức (${archivePath} — ${archiveInfo.reason}): Đã giữ nguyên giao diện gốc & tách Grid (${extractedArchive.cardCount} cards)${extractedArchive.replacedPagination ? ' + Phân trang' : ''}.`
      );
    } else {
      report.push(
        `Trang Tin tức (${archivePath}): Đã tách Header/Footer/CSS, chưa có lưới bài viết → Chọn Preset ở Bước 2 để hoàn thiện.`
      );
    }
  } else {
    report.push(
      `Trang Tin tức: Web gốc chưa có trang Tin tức con → Đã giữ Header/Footer/CSS & Font Family, chọn Preset ở Bước 2 để tạo "${archivePath}".`
    );
  }

  const saved = saveWebsiteTemplate({
    website_id: websiteId,
    template_mode: 'custom_wp',
    active_template_id: 'CUSTOM',
    static_folder_path: staticFolderPath,
    post_template_html: postTemplate,
    card_template_html: cardTemplate,
    home_template_html: homeTemplate,
    archive_path: archivePath,
    archive_template_html: archiveTemplate,
    archive_per_page: 9,
    home_grid_limit: 6,
    related_limit: 4,
    updated_at: new Date().toISOString()
  });

  return {
    template: saved,
    report,
    samplePostUsed: samplePostRel,
    workflow: analyzeWebsiteTemplateWorkflow(websiteId)
  };
}

export async function extractTemplatesFromBunnyStorage(
  websiteId: string,
  opts?: { samplePostRelPath?: string; useAi?: boolean }
) {
  const site = getWebsite(websiteId);
  if (!site || site.storage_type !== 'bunny') {
    throw new Error(`Website "${websiteId}" không cấu hình Bunny Storage.`);
  }
  const zone = (site.bunny_storage_zone || '').trim();
  if (!zone) {
    throw new Error(`Website "${websiteId}" chưa có Bunny Storage Zone.`);
  }
  const region = (site.bunny_region || 'sg').trim().toLowerCase();
  const host = !region || region === 'de' ? 'storage.bunnycdn.com' : `${region}.storage.bunnycdn.com`;
  const endpoint = `https://${host}/${zone}`;

  const accessKey = await resolveBunnyStorageAccessKey(websiteId, zone);
  if (!accessKey) {
    throw new Error(
      `Thiếu Bunny Storage AccessKey cho "${websiteId}". Hãy nhập Bunny Account API Key trong Cài đặt hoặc bấm Tạo Bunny Auto.`
    );
  }

  const fetchText = async (relPath: string): Promise<string> => {
    const clean = relPath.replace(/^\/+/, '');
    const resp = await fetch(`${endpoint}/${clean}`, {
      headers: { AccessKey: accessKey }
    });
    if (!resp.ok) return '';
    return resp.text();
  };

  type BunnyObj = { ObjectName: string; IsDirectory: boolean };
  const listDir = async (relDir = ''): Promise<BunnyObj[]> => {
    const clean = relDir.replace(/^\/+|\/+$/g, '');
    const url = clean ? `${endpoint}/${clean}/` : `${endpoint}/`;
    const resp = await fetch(url, {
      headers: { AccessKey: accessKey, Accept: 'application/json' }
    });
    if (!resp.ok) return [];
    const data = (await resp.json()) as BunnyObj[];
    return Array.isArray(data) ? data : [];
  };

  const rootItems = await listDir('');
  const homeHtml = await fetchText('index.html');
  if (!homeHtml) {
    throw new Error(
      `Không tìm thấy index.html trên Bunny Storage "${zone}". Hãy Upload toàn bộ Static từ tab Convert WP trước.`
    );
  }

  let manifest: StaticPressManifest | null = null;
  if (rootItems.some((it) => !it.IsDirectory && it.ObjectName === 'staticpress.manifest.json')) {
    try {
      const mRaw = await fetchText('staticpress.manifest.json');
      if (mRaw) manifest = JSON.parse(mRaw) as StaticPressManifest;
    } catch {
      // ignore invalid manifest
    }
  }

  const skipDirs = new Set(['assets', 'partials', 'media', 'wp-content', 'wp-includes', 'category', 'tag', 'author', 'page', 'wp-json']);
  const rootDirs = rootItems.filter((it) => it.IsDirectory && !skipDirs.has(it.ObjectName.toLowerCase())).map((it) => it.ObjectName);

  // 1. Detect Archive page from Bunny Storage (manifest -> header nav -> common slugs -> DOM check)
  let archiveInfo: { relFile: string; archivePath: string; reason: string; html: string } | null = null;
  const archiveCandidates: Array<{ rel: string; path: string; reason: string }> = [];
  if (manifest?.archivePath) {
    const rel = manifest.archivePath.replace(/^\/+/, '');
    archiveCandidates.push({ rel, path: normalizeArchiveRoute(rel), reason: 'StaticPress Manifest' });
  }
  const hdrM = homeHtml.match(/<(?:header|nav)\b[^>]*>[\s\S]*?<\/(?:header|nav)>/i);
  if (hdrM) {
    const linkRe = /<a\b[^>]*\bhref=["']([^"'#?]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    let m: RegExpExecArray | null;
    while ((m = linkRe.exec(hdrM[0])) !== null) {
      const label = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
      if (/(tin\s*t[ưu]c|news|blog|b[aà]i\s*vi[eế]t|ki[eế]n\s*th[uứ]c|s[uự]\s*ki[eệ]n|t[aạ]p\s*ch[ií]|c[aậ]p\s*nh[aậ]t)/i.test(label)) {
        const slug = m[1].trim().replace(/^https?:\/\/[^/]+/i, '').replace(/^\/+|\/+$/g, '');
        if (slug && !slug.includes('/')) {
          archiveCandidates.push({ rel: `${slug}/index.html`, path: `/${slug}/`, reason: `Header Menu ("${label}")` });
        }
      }
    }
  }
  for (const slug of ['tin-tuc', 'news', 'blog', 'bai-viet', 'kien-thuc', 'su-kien']) {
    if (rootDirs.includes(slug)) {
      archiveCandidates.push({ rel: `${slug}/index.html`, path: `/${slug}/`, reason: `Đường dẫn chuẩn /${slug}/` });
    }
  }
  const seenArch = new Set<string>();
  for (const c of archiveCandidates) {
    if (seenArch.has(c.rel)) continue;
    seenArch.add(c.rel);
    const html = await fetchText(c.rel);
    if (html && html.includes('<html')) {
      archiveInfo = { relFile: c.rel, archivePath: c.path, reason: c.reason, html };
      break;
    }
  }

  // 2. Locate Sample Post HTML (or clean non-ontop subpage HTML) on Bunny Storage
  let samplePostRel = (opts?.samplePostRelPath || manifest?.samplePostPath || '').trim().replace(/^\/+/, '');
  let postHtml = samplePostRel ? await fetchText(samplePostRel) : '';
  let subpageHtml = '';

  if (!postHtml) {
    const probeDirs: string[] = [];
    if (Array.isArray(manifest?.postPaths)) {
      for (const p of manifest.postPaths.slice(0, 5)) {
        probeDirs.push(p.replace(/^\/+/, '').replace(/\/$/, ''));
      }
    }
    for (const d of rootDirs) {
      if (archiveInfo && archiveInfo.archivePath === `/${d}/`) continue;
      probeDirs.push(d);
      if (probeDirs.length >= 12) break;
    }

    for (const d of probeDirs) {
      const rel = d.endsWith('.html') ? d : `${d}/index.html`;
      const html = await fetchText(rel);
      if (!html) continue;
      if (!subpageHtml) subpageHtml = html;
      const looksLikePost =
        /data-postcms-content=["']1["']|elementor-widget-theme-post-content|et_pb_post_content|brxe-post-content|single-post|<article\b[^>]*class=["'][^"']*post\b/i.test(
          html
        );
      if (looksLikePost) {
        samplePostRel = rel;
        postHtml = html;
        break;
      }
    }
  }

  // Ensure preview_url is populated with CDN URL so CSS/fonts render in Live Preview immediately
  const cdnUrl = `https://${zone}.b-cdn.net`;
  if (!site.preview_url) {
    db.prepare('UPDATE websites SET preview_url = ? WHERE website_id = ?').run(cdnUrl, websiteId);
  }

  let aiHint: AiStructureMap | undefined;
  if (opts?.useAi) {
    const homeDigest = buildDomClassDigest(homeHtml);
    const postDigest = buildDomClassDigest(postHtml || archiveInfo?.html || subpageHtml);
    const aiMap = await callAiJson<AiStructureMap>(
      'Identify CSS class names (no leading dot) for WordPress static HTML: postContentClass, homeCardClass, relatedCardClass. Return strict JSON.',
      `HOMEPAGE:\n${homeDigest.slice(0, 3500)}\n\nSUBPAGE:\n${postDigest.slice(0, 3500)}`
    );
    const cleanClass = (s?: string) => (s || '').trim().replace(/^\./, '').split(/\s+/)[0] || '';
    aiHint = {
      postContentClass: cleanClass(aiMap.postContentClass),
      homeCardClass: cleanClass(aiMap.homeCardClass),
      relatedCardClass: cleanClass(aiMap.relatedCardClass)
    };
  }

  const existingTpl = getWebsiteTemplate(websiteId);
  const res = runExtractionFromHtmlBundle({
    websiteId,
    sourceLabel: `Bunny Storage (${zone} · ${region})`,
    staticFolderPath: existingTpl.static_folder_path || '',
    homeHtml,
    samplePostRel,
    postHtml,
    subpageHtml: subpageHtml || archiveInfo?.html || '',
    archiveInfo,
    manifest,
    aiHint
  });
  if (aiHint) {
    res.report.unshift(
      `🤖 AI đã nhận diện: Content=.${aiHint.postContentClass || '(auto)'} · HomeCard=.${aiHint.homeCardClass || '(auto)'} · RelatedCard=.${aiHint.relatedCardClass || '(auto)'}`
    );
  }
  return res;
}

/**
 * Inspects post_template_html, card_template_html, and home_template_html
 * and automatically injects any missing required placeholders/sections so the template is 100% build-ready.
 */
export function autoFillMissingTemplateSlots(websiteId: string) {
  const tpl = getWebsiteTemplate(websiteId);
  let postHtml = tpl.post_template_html || DEFAULT_POST_TEMPLATE;
  let cardHtml = tpl.card_template_html || DEFAULT_CARD_TEMPLATE;
  let homeHtml = tpl.home_template_html || DEFAULT_HOME_TEMPLATE;
  const added: string[] = [];

  // 1. Check post_template_html
  if (!postHtml.includes('{{SEO_HEAD}}')) {
    postHtml = /<\/head>/i.test(postHtml)
      ? postHtml.replace(/<\/head>/i, '  {{SEO_HEAD}}\n</head>')
      : `{{SEO_HEAD}}\n${postHtml}`;
    added.push('post.template.html: + {{SEO_HEAD}} vào <head>');
  }

  if (!postHtml.includes('{{POST_TITLE}}')) {
    const titleBlock = '\n<h1 class="postcms-auto-title" style="max-width:960px;margin:24px auto 12px;padding:0 20px;">{{POST_TITLE}}</h1>\n';
    if (/<main\b[^>]*>/i.test(postHtml)) {
      postHtml = postHtml.replace(/(<main\b[^>]*>)/i, `$1${titleBlock}`);
    } else if (/<body\b[^>]*>/i.test(postHtml)) {
      postHtml = postHtml.replace(/(<body\b[^>]*>)/i, `$1${titleBlock}`);
    } else {
      postHtml = `${titleBlock}${postHtml}`;
    }
    added.push('post.template.html: + {{POST_TITLE}}');
  }

  if (!postHtml.includes('{{POST_CONTENT}}')) {
    const contentBlock =
      '\n<div class="postcms-auto-content" style="max-width:960px;margin:16px auto 32px;padding:0 20px;line-height:1.75;">\n{{POST_CONTENT}}\n</div>\n';
    if (postHtml.includes('{{POST_TITLE}}')) {
      postHtml = postHtml.replace(/(<h1\b[^>]*>[\s\S]*?\{\{POST_TITLE\}\}[\s\S]*?<\/h1>)/i, `$1${contentBlock}`);
    } else if (/<\/main>/i.test(postHtml)) {
      postHtml = postHtml.replace(/<\/main>/i, `${contentBlock}</main>`);
    } else if (/<\/body>/i.test(postHtml)) {
      postHtml = postHtml.replace(/<\/body>/i, `${contentBlock}</body>`);
    } else {
      postHtml += contentBlock;
    }
    added.push('post.template.html: + {{POST_CONTENT}}');
  }

  if (!postHtml.includes('{{RELATED_POSTS}}')) {
    const relatedBlock = [
      '\n<section class="postcms-auto-related" style="max-width:1160px;margin:48px auto;padding:24px 20px;border-top:1px solid #e2e8f0;">',
      '  <h2 style="font-size:22px;margin:0 0 18px;">Bài viết liên quan</h2>',
      '  <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:20px;">',
      '    {{RELATED_POSTS}}',
      '  </div>',
      '</section>\n'
    ].join('\n');
    if (/<footer\b/i.test(postHtml)) {
      postHtml = postHtml.replace(/(<footer\b)/i, `${relatedBlock}$1`);
    } else if (/<\/main>/i.test(postHtml)) {
      postHtml = postHtml.replace(/<\/main>/i, `${relatedBlock}</main>`);
    } else if (/<\/body>/i.test(postHtml)) {
      postHtml = postHtml.replace(/<\/body>/i, `${relatedBlock}</body>`);
    } else {
      postHtml += relatedBlock;
    }
    added.push('post.template.html: + Khối {{RELATED_POSTS}}');
  }

  // 2. Check home_template_html
  if (!homeHtml.includes('{{NEWS_GRID_CARDS}}')) {
    const gridBlock = [
      '\n<section class="postcms-auto-news-grid" style="max-width:1200px;margin:48px auto;padding:0 20px;">',
      '  <h2 style="font-size:26px;margin:0 0 20px;">Tin tức mới nhất</h2>',
      '  <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:22px;">',
      '    {{NEWS_GRID_CARDS}}',
      '  </div>',
      '</section>\n'
    ].join('\n');
    if (/<footer\b/i.test(homeHtml)) {
      homeHtml = homeHtml.replace(/(<footer\b)/i, `${gridBlock}$1`);
    } else if (/<\/main>/i.test(homeHtml)) {
      homeHtml = homeHtml.replace(/<\/main>/i, `${gridBlock}</main>`);
    } else if (/<\/body>/i.test(homeHtml)) {
      homeHtml = homeHtml.replace(/<\/body>/i, `${gridBlock}</body>`);
    } else {
      homeHtml += gridBlock;
    }
    added.push('home.template.html: + Khối {{NEWS_GRID_CARDS}}');
  }

  // 3. Check card_template_html
  if (!cardHtml.includes('{{CARD_TITLE}}') || !cardHtml.includes('{{CARD_URL}}')) {
    cardHtml = DEFAULT_CARD_TEMPLATE;
    added.push('card.template.html: Khôi phục thẻ Card chuẩn (đủ {{CARD_URL}}, {{CARD_IMAGE}}, {{CARD_TITLE}}, {{CARD_EXCERPT}}, {{CARD_DATE}})');
  }

  const saved = saveWebsiteTemplate({
    ...tpl,
    post_template_html: postHtml,
    card_template_html: cardHtml,
    home_template_html: homeHtml
  });

  return {
    template: saved,
    added,
    summary: added.length > 0 ? `Đã tự bổ sung ${added.length} mục còn thiếu.` : 'Tất cả slot bắt buộc đã đầy đủ 100%, không thiếu gì!',
    workflow: analyzeWebsiteTemplateWorkflow(websiteId)
  };
}

export type LayoutPresetId = 'elysian_biophilic' | 'modern_magazine' | 'real_estate_luxury' | 'editorial_classic' | 'compact_news';

export const LAYOUT_PRESETS: Record<
  LayoutPresetId,
  { name: string; description: string; cardHtml: string; postMainHtml: string; gridWrapperHtml: string }
> = {
  elysian_biophilic: {
    name: 'Elysian Biophilic Luxury (Chuẩn Elysian — BĐS cao cấp)',
    description: 'Phong cách Elysian: Card ảnh 16:10 sắc nét, badge chuyên mục nổi, meta tác giả + ngày gọn đẹp, bài viết thoáng + Related Posts 3 cột.',
    cardHtml: `<article class="pcms-card-elysian pcms-card-mag" style="background:#fff;border:1px solid rgba(15,23,42,.08);border-radius:12px;overflow:hidden;box-shadow:0 6px 20px rgba(15,23,42,.05);display:flex;flex-direction:column;height:100%;">
  <a href="{{CARD_URL}}" style="display:flex;flex-direction:column;height:100%;text-decoration:none;color:inherit;">
    <div style="position:relative;aspect-ratio:16/10;overflow:hidden;background:#e2e8f0;">
      <img src="{{CARD_IMAGE}}" alt="{{CARD_ALT}}" loading="lazy" style="width:100%;height:100%;object-fit:cover;display:block;" />
      <span style="position:absolute;top:12px;left:12px;background:var(--e-global-color-primary,var(--wp--preset--color--primary,#1f4e3d));color:#fff;font-size:11px;font-weight:600;padding:4px 10px;border-radius:999px;letter-spacing:.02em;">{{CARD_CATEGORY}}</span>
    </div>
    <div style="padding:18px 20px 14px;flex:1;display:flex;flex-direction:column;">
      <h3 style="margin:0 0 10px;font-size:17px;line-height:1.42;font-weight:700;color:inherit;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">{{CARD_TITLE}}</h3>
      <p style="margin:0 0 14px;font-size:13.5px;opacity:.76;line-height:1.6;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;flex:1;">{{CARD_EXCERPT}}</p>
      <div style="padding-top:10px;border-top:1px solid rgba(15,23,42,.08);display:flex;align-items:center;justify-content:space-between;font-size:12px;opacity:.62;">
        <span>{{CARD_CATEGORY}}</span>
        <time>{{CARD_DATE}}</time>
      </div>
    </div>
  </a>
</article>`,
    postMainHtml: `<main class="pcms-post-shell" style="max-width:920px;margin:36px auto 56px;padding:0 20px;">
  <header style="margin-bottom:26px;">
    <div style="display:inline-block;padding:4px 12px;border-radius:999px;font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;background:var(--e-global-color-primary,var(--wp--preset--color--primary,#1f4e3d));color:#fff;">{{POST_CATEGORY}}</div>
    <h1 style="margin:14px 0 12px;font-size:clamp(26px,3.4vw,38px);line-height:1.26;font-weight:800;">{{POST_TITLE}}</h1>
    <div style="font-size:13px;opacity:.68;display:flex;flex-wrap:wrap;gap:10px;align-items:center;">
      <span>Tác giả: <strong>{{POST_AUTHOR}}</strong></span>
      <span>&middot;</span>
      <time>{{POST_DATE}}</time>
    </div>
  </header>
  <p style="font-size:17px;line-height:1.68;font-weight:500;opacity:.88;margin:0 0 24px;padding-left:14px;border-left:3px solid var(--e-global-color-primary,var(--wp--preset--color--primary,#1f4e3d));">{{POST_EXCERPT}}</p>
  <figure style="margin:0 0 30px;"><img src="{{POST_IMAGE}}" alt="{{POST_TITLE}}" style="width:100%;border-radius:12px;display:block;" /></figure>
  <article class="pcms-article-body" style="font-size:16.5px;line-height:1.82;">{{POST_CONTENT}}</article>
  <section style="margin-top:56px;padding-top:28px;border-top:1px solid rgba(15,23,42,.12);">
    <h2 style="font-size:22px;font-weight:800;margin:0 0 22px;">Bài viết liên quan</h2>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:22px;">{{RELATED_POSTS}}</div>
  </section>
</main>`,
    gridWrapperHtml: `<section class="pcms-grid-section" style="max-width:1240px;margin:48px auto;padding:0 20px;">
  <h2 style="font-size:28px;font-weight:800;margin:0 0 24px;">Tin tức &amp; Tiến độ mới nhất</h2>
  <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:24px;">{{NEWS_GRID_CARDS}}</div>
</section>`
  },
  modern_magazine: {
    name: 'Modern Magazine (Tạp chí hiện đại — 3 cột)',
    description: 'Card bo tròn đổ bóng nhẹ, ảnh 16:9, bài viết 860px sắc nét — tự thừa hưởng font & màu chủ đạo của web.',
    cardHtml: `<article class="pcms-card-mag" style="border:1px solid rgba(0,0,0,.08);border-radius:14px;overflow:hidden;background:#fff;box-shadow:0 4px 16px rgba(0,0,0,.04);transition:transform .2s;">
  <a href="{{CARD_URL}}" style="display:block;text-decoration:none;color:inherit;">
    <div style="aspect-ratio:16/9;overflow:hidden;background:#f1f5f9;">
      <img src="{{CARD_IMAGE}}" alt="{{CARD_ALT}}" loading="lazy" style="width:100%;height:100%;object-fit:cover;display:block;" />
    </div>
    <div style="padding:16px 18px;">
      <span style="display:inline-block;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:var(--e-global-color-primary,var(--wp--preset--color--primary,#2563eb));">{{CARD_CATEGORY}}</span>
      <h3 style="margin:8px 0 8px;font-size:17px;line-height:1.4;font-weight:700;color:inherit;">{{CARD_TITLE}}</h3>
      <p style="margin:0 0 10px;font-size:13.5px;opacity:.78;line-height:1.55;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;">{{CARD_EXCERPT}}</p>
      <time style="font-size:12px;opacity:.55;">{{CARD_DATE}}</time>
    </div>
  </a>
</article>`,
    postMainHtml: `<main class="pcms-post-shell" style="max-width:880px;margin:40px auto;padding:0 20px;">
  <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--e-global-color-primary,var(--wp--preset--color--primary,#2563eb));">{{POST_CATEGORY}}</div>
  <h1 style="margin:10px 0 14px;font-size:clamp(26px,3.5vw,38px);line-height:1.25;font-weight:800;">{{POST_TITLE}}</h1>
  <div style="font-size:13px;opacity:.65;margin-bottom:20px;">Tác giả: <strong>{{POST_AUTHOR}}</strong> &middot; <time>{{POST_DATE}}</time></div>
  <p style="font-size:17px;line-height:1.65;opacity:.85;margin-bottom:24px;">{{POST_EXCERPT}}</p>
  <figure style="margin:0 0 28px;"><img src="{{POST_IMAGE}}" alt="{{POST_TITLE}}" style="width:100%;border-radius:14px;display:block;" /></figure>
  <article class="pcms-article-body" style="font-size:16.5px;line-height:1.8;">{{POST_CONTENT}}</article>
  <section style="margin-top:56px;padding-top:28px;border-top:1px solid rgba(0,0,0,.1);">
    <h2 style="font-size:22px;font-weight:800;margin:0 0 20px;">Bài viết liên quan</h2>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:22px;">{{RELATED_POSTS}}</div>
  </section>
</main>`,
    gridWrapperHtml: `<section class="pcms-grid-section" style="max-width:1200px;margin:48px auto;padding:0 20px;">
  <h2 style="font-size:28px;font-weight:800;margin:0 0 24px;">Tin tức mới nhất</h2>
  <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:24px;">{{NEWS_GRID_CARDS}}</div>
</section>`
  },
  real_estate_luxury: {
    name: 'Real Estate Luxury (Bất động sản sang trọng — 3 cột)',
    description: 'Phong cách dự án BĐS cao cấp: khung viền mảnh, ảnh lớn sắc nét, badge màu chủ đạo, bố cục bài rộng rãi.',
    cardHtml: `<article class="pcms-card-lux" style="background:#fff;border:1px solid rgba(0,0,0,.09);border-radius:8px;overflow:hidden;">
  <a href="{{CARD_URL}}" style="display:block;text-decoration:none;color:inherit;">
    <div style="position:relative;aspect-ratio:16/10;overflow:hidden;background:#0f172a;">
      <img src="{{CARD_IMAGE}}" alt="{{CARD_ALT}}" loading="lazy" style="width:100%;height:100%;object-fit:cover;display:block;" />
      <span style="position:absolute;top:12px;left:12px;background:var(--e-global-color-primary,var(--wp--preset--color--primary,#1e3a8a));color:#fff;font-size:10px;font-weight:700;padding:4px 10px;border-radius:4px;text-transform:uppercase;">{{CARD_CATEGORY}}</span>
    </div>
    <div style="padding:18px 20px;">
      <time style="font-size:11.5px;opacity:.55;letter-spacing:.04em;">{{CARD_DATE}}</time>
      <h3 style="margin:6px 0 10px;font-size:17px;line-height:1.4;font-weight:700;">{{CARD_TITLE}}</h3>
      <p style="margin:0;font-size:13.5px;opacity:.75;line-height:1.55;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">{{CARD_EXCERPT}}</p>
    </div>
  </a>
</article>`,
    postMainHtml: `<main class="pcms-post-lux" style="max-width:940px;margin:44px auto;padding:0 20px;">
  <div style="text-align:center;margin-bottom:28px;">
    <span style="display:inline-block;padding:4px 12px;border-radius:4px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;background:var(--e-global-color-primary,var(--wp--preset--color--primary,#1e3a8a));color:#fff;">{{POST_CATEGORY}}</span>
    <h1 style="margin:14px 0 12px;font-size:clamp(26px,3.6vw,40px);line-height:1.25;font-weight:800;">{{POST_TITLE}}</h1>
    <div style="font-size:13px;opacity:.65;">{{POST_AUTHOR}} &middot; <time>{{POST_DATE}}</time></div>
  </div>
  <figure style="margin:0 0 32px;"><img src="{{POST_IMAGE}}" alt="{{POST_TITLE}}" style="width:100%;border-radius:10px;display:block;" /></figure>
  <article class="pcms-article-body" style="max-width:780px;margin:0 auto;font-size:16.5px;line-height:1.85;">{{POST_CONTENT}}</article>
  <section style="margin-top:60px;padding-top:32px;border-top:1px solid rgba(0,0,0,.12);">
    <h2 style="font-size:22px;font-weight:800;margin:0 0 22px;text-align:center;">Tin tức &amp; Dự án liên quan</h2>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:24px;">{{RELATED_POSTS}}</div>
  </section>
</main>`,
    gridWrapperHtml: `<section class="pcms-grid-lux" style="max-width:1240px;margin:52px auto;padding:0 20px;">
  <h2 style="font-size:28px;font-weight:800;margin:0 0 26px;text-align:center;">Tin tức &amp; Cập nhật tiến độ</h2>
  <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:26px;">{{NEWS_GRID_CARDS}}</div>
</section>`
  },
  editorial_classic: {
    name: 'Editorial Classic (Báo điện tử — Danh sách ngang)',
    description: 'Card nằm ngang ảnh trái – chữ phải chuẩn báo điện tử, dễ đọc tiêu đề và tóm tắt dài.',
    cardHtml: `<article class="pcms-card-list" style="border-bottom:1px solid rgba(0,0,0,.09);padding:16px 0;">
  <a href="{{CARD_URL}}" style="display:grid;grid-template-columns:220px 1fr;gap:18px;align-items:start;text-decoration:none;color:inherit;">
    <img src="{{CARD_IMAGE}}" alt="{{CARD_ALT}}" loading="lazy" style="width:100%;aspect-ratio:16/10;object-fit:cover;border-radius:8px;display:block;" />
    <div>
      <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:var(--e-global-color-primary,var(--wp--preset--color--primary,#b91c1c));">{{CARD_CATEGORY}} · <time style="opacity:.6;font-weight:500;">{{CARD_DATE}}</time></div>
      <h3 style="margin:6px 0 8px;font-size:18px;line-height:1.35;font-weight:700;">{{CARD_TITLE}}</h3>
      <p style="margin:0;font-size:14px;opacity:.78;line-height:1.55;">{{CARD_EXCERPT}}</p>
    </div>
  </a>
</article>`,
    postMainHtml: `<main class="pcms-post-classic" style="max-width:820px;margin:36px auto;padding:0 20px;">
  <div style="font-size:12px;font-weight:700;text-transform:uppercase;color:var(--e-global-color-primary,var(--wp--preset--color--primary,#b91c1c));">{{POST_CATEGORY}}</div>
  <h1 style="margin:8px 0 12px;font-size:clamp(26px,3.2vw,36px);line-height:1.25;font-weight:800;">{{POST_TITLE}}</h1>
  <div style="font-size:13px;opacity:.65;padding-bottom:14px;border-bottom:1px solid rgba(0,0,0,.08);margin-bottom:20px;">{{POST_AUTHOR}} &middot; <time>{{POST_DATE}}</time></div>
  <p style="font-size:17px;font-weight:600;line-height:1.6;margin-bottom:20px;">{{POST_EXCERPT}}</p>
  <figure style="margin:0 0 24px;"><img src="{{POST_IMAGE}}" alt="{{POST_TITLE}}" style="width:100%;border-radius:6px;display:block;" /></figure>
  <article class="pcms-article-body" style="font-size:16.5px;line-height:1.8;">{{POST_CONTENT}}</article>
  <section class="pcms-related-section" style="margin-top:48px;padding-top:24px;border-top:2px solid rgba(0,0,0,.12);">
    <h2 style="font-size:20px;font-weight:800;margin:0 0 18px;">Bài viết liên quan</h2>
    <div class="pcms-related-grid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:20px;">{{RELATED_POSTS}}</div>
  </section>
</main>`,
    gridWrapperHtml: `<section class="pcms-grid-classic" style="max-width:960px;margin:44px auto;padding:0 20px;">
  <h2 style="font-size:24px;font-weight:800;margin:0 0 12px;padding-bottom:10px;border-bottom:2px solid var(--e-global-color-primary,#111);">Tin tức mới nhất</h2>
  <div>{{NEWS_GRID_CARDS}}</div>
</section>`
  },
  compact_news: {
    name: 'Compact News (Điểm tin gọn nhẹ — 4 cột)',
    description: 'Lưới 4 cột nhỏ gọn hiển thị được nhiều bài cùng lúc trên 1 màn hình.',
    cardHtml: `<article class="pcms-card-compact" style="border:1px solid rgba(0,0,0,.08);border-radius:10px;overflow:hidden;background:#fff;">
  <a href="{{CARD_URL}}" style="display:block;text-decoration:none;color:inherit;">
    <img src="{{CARD_IMAGE}}" alt="{{CARD_ALT}}" loading="lazy" style="width:100%;aspect-ratio:16/10;object-fit:cover;display:block;" />
    <div style="padding:12px;">
      <div style="font-size:10px;font-weight:700;text-transform:uppercase;color:var(--e-global-color-primary,var(--wp--preset--color--primary,#0ea5e9));">{{CARD_CATEGORY}}</div>
      <h3 style="margin:4px 0 6px;font-size:14.5px;line-height:1.35;font-weight:700;">{{CARD_TITLE}}</h3>
      <time style="font-size:11px;opacity:.55;">{{CARD_DATE}}</time>
    </div>
  </a>
</article>`,
    postMainHtml: `<main class="pcms-post-compact" style="max-width:800px;margin:32px auto;padding:0 18px;">
  <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:var(--e-global-color-primary,var(--wp--preset--color--primary,#0ea5e9));">{{POST_CATEGORY}} · {{POST_DATE}}</div>
  <h1 style="margin:8px 0 14px;font-size:clamp(24px,3vw,34px);line-height:1.25;font-weight:800;">{{POST_TITLE}}</h1>
  <figure style="margin:0 0 22px;"><img src="{{POST_IMAGE}}" alt="{{POST_TITLE}}" style="width:100%;border-radius:10px;display:block;" /></figure>
  <article class="pcms-article-body" style="font-size:16px;line-height:1.75;">{{POST_CONTENT}}</article>
  <section style="margin-top:44px;padding-top:20px;border-top:1px solid rgba(0,0,0,.1);">
    <h2 style="font-size:18px;font-weight:800;margin:0 0 16px;">Tin liên quan</h2>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:16px;">{{RELATED_POSTS}}</div>
  </section>
</main>`,
    gridWrapperHtml: `<section class="pcms-grid-compact" style="max-width:1240px;margin:40px auto;padding:0 20px;">
  <h2 style="font-size:22px;font-weight:800;margin:0 0 18px;">Điểm tin mới</h2>
  <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:18px;">{{NEWS_GRID_CARDS}}</div>
</section>`
  }
};

/**
 * Applies a pre-built Post Layout &/or Grid Loop Card preset WHILE PRESERVING
 * the website's own <head> (CSS, fonts, brand colors), <header>, <footer>, and scripts
 * from its current Static Folder!
 */
export function applyPresetWithStaticShell(
  websiteId: string,
  presetId: LayoutPresetId,
  scope: 'both' | 'post_only' | 'grid_only' | 'archive_only' | 'missing_only'
) {
  const preset = LAYOUT_PRESETS[presetId];
  if (!preset) throw new Error(`Không tìm thấy preset: ${presetId}`);

  const tpl = getWebsiteTemplate(websiteId);
  const folder = (tpl.static_folder_path || '').trim();
  const homePath = folder ? path.join(folder, 'index.html') : '';
  const homeRawHtml = homePath && fs.existsSync(homePath) ? fs.readFileSync(homePath, 'utf8') : '';

  // Prefer an ORIGINAL (non-PostCMS-generated) subpage if available in StaticPress manifest;
  // otherwise ALWAYS prefer the website's own homepage (homeRawHtml / tpl.home_template_html)
  // so stale post/archive templates (e.g. copied from another website) can NEVER hijack Header/Footer!
  const isPostCmsGeneratedHtml = (h: string) =>
    /pcms-post-shell|pcms-post-lux|pcms-post-classic|pcms-post-compact|pcms-archive-shell|pcms-card-elysian/i.test(h);

  let subpageRelUsed = '';
  let postShellSourceHtml = '';
  if (folder && fs.existsSync(folder)) {
    const manifest = readStaticPressManifest(folder);
    const manifestSample = (manifest?.samplePostPath || '').replace(/^\/+/, '');
    if (manifestSample && fs.existsSync(path.join(folder, manifestSample))) {
      const cand = fs.readFileSync(path.join(folder, manifestSample), 'utf8');
      if (cand && !isPostCmsGeneratedHtml(cand)) {
        subpageRelUsed = manifestSample;
        postShellSourceHtml = cand;
      }
    }
    if (!postShellSourceHtml) {
      const detectedSubpage = findFirstSamplePostHtml(folder);
      if (detectedSubpage && fs.existsSync(path.join(folder, detectedSubpage))) {
        const cand = fs.readFileSync(path.join(folder, detectedSubpage), 'utf8');
        if (cand && !isPostCmsGeneratedHtml(cand)) {
          subpageRelUsed = detectedSubpage;
          postShellSourceHtml = cand;
        }
      }
    }
  }
  // Always prioritize the website's own homepage shell BEFORE stale post/archive templates!
  if (!postShellSourceHtml) {
    const candidates = [homeRawHtml, tpl.home_template_html, tpl.post_template_html, tpl.archive_template_html];
    postShellSourceHtml =
      candidates.find((h) => h && /<header\b|elementor-location-header|<footer\b|wp-content/i.test(h)) ||
      candidates.find((h) => Boolean(h)) ||
      '';
  }

  const sourceShellHtml = homeRawHtml || tpl.home_template_html || tpl.archive_template_html || tpl.post_template_html || '';
  const shell = extractSiteShell(postShellSourceHtml);
  let postHtml = tpl.post_template_html || DEFAULT_POST_TEMPLATE;
  let cardHtml = tpl.card_template_html || DEFAULT_CARD_TEMPLATE;
  let homeHtml = tpl.home_template_html || DEFAULT_HOME_TEMPLATE;
  let archiveHtml = tpl.archive_template_html || DEFAULT_ARCHIVE_TEMPLATE;
  const notes: string[] = [];

  const needHome = !homeHtml.includes('{{NEWS_GRID_CARDS}}');
  const needCard = !cardHtml.includes('{{CARD_TITLE}}') || !cardHtml.includes('{{CARD_URL}}') || needHome;
  const needPost = !postHtml.includes('{{POST_CONTENT}}') || postHtml.includes('POSTCMS_NEEDS_POST_PRESET');
  const needArchive =
    Boolean((tpl.archive_path ?? '').trim()) &&
    (!archiveHtml.includes('{{ARCHIVE_GRID_CARDS}}') || archiveHtml.includes('POSTCMS_NEEDS_ARCHIVE_PRESET'));

  const applyGrid = scope === 'both' || scope === 'grid_only' || (scope === 'missing_only' && (needHome || needCard));
  const applyPost = scope === 'both' || scope === 'post_only' || (scope === 'missing_only' && needPost);
  const applyArchive = scope === 'both' || scope === 'archive_only' || (scope === 'missing_only' && needArchive);

  if (applyGrid) {
    cardHtml = preset.cardHtml;
    notes.push(`Đã áp dụng mẫu Card "${preset.name}".`);
    if (homeHtml.includes('{{NEWS_GRID_CARDS}}')) {
      notes.push('Trang chủ đã có sẵn vị trí {{NEWS_GRID_CARDS}} — giữ nguyên khung trang chủ và dùng Card mới.');
    } else if (sourceShellHtml) {
      homeHtml = /<footer\b/i.test(sourceShellHtml)
        ? sourceShellHtml.replace(/(<footer\b)/i, `\n${preset.gridWrapperHtml}\n$1`)
        : sourceShellHtml.replace(/<\/body>/i, `\n${preset.gridWrapperHtml}\n</body>`);
      notes.push('Đã chèn khối Grid Loop mới vào ngay trên Footer của Trang chủ gốc (giữ nguyên Header/Footer/CSS/Font).');
    } else {
      homeHtml = `<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>{{SITE_NAME}}</title></head><body>${preset.gridWrapperHtml}</body></html>`;
    }
  }

  if (applyPost) {
    const responsiveHeaderOffsetSnippet = `<style>
  .pcms-post-shell, .pcms-post-lux, .pcms-post-classic, .pcms-post-compact {
    padding-top: calc(var(--pcms-header-h, 0px) + 32px) !important;
  }
</style>
<script>
(function(){
  function syncHeaderOffset(){
    var hdr = document.querySelector('[data-elementor-type="header"], header');
    if (!hdr) return;
    var pos = window.getComputedStyle(hdr).position;
    var h = (pos === 'fixed' || pos === 'absolute' || pos === 'sticky') ? Math.ceil(hdr.getBoundingClientRect().height) : 0;
    document.documentElement.style.setProperty('--pcms-header-h', h + 'px');
  }
  syncHeaderOffset();
  window.addEventListener('load', syncHeaderOffset);
  window.addEventListener('resize', syncHeaderOffset);
  if (typeof ResizeObserver !== 'undefined') {
    var el = document.querySelector('[data-elementor-type="header"], header');
    if (el) new ResizeObserver(syncHeaderOffset).observe(el);
  }
})();
</script>`;

    if (shell.hasShell) {
      postHtml = `<!DOCTYPE html>
<html lang="vi">
${shell.headWithSeoSlot}
${shell.bodyOpenTag}
${shell.headerHtml}
${preset.postMainHtml}
${shell.footerHtml}
${shell.trailingScripts}
${responsiveHeaderOffsetSnippet}
</body>
</html>`;
      notes.push(
        subpageRelUsed
          ? `Đã lấy Header/Footer chuẩn trang con từ "${subpageRelUsed}" (tránh dính CSS transparent on-top của trang chủ) & ghép cấu trúc Bài viết + Related Posts!`
          : 'Đã ghép cấu trúc Bài viết (+ Grid Related Posts + tự động căn padding-top theo chiều cao Header) vào đúng khung Static gốc!'
      );
    } else {
      postHtml = `<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0">{{SEO_HEAD}}</head><body>${preset.postMainHtml}${responsiveHeaderOffsetSnippet}</body></html>`;
      notes.push('Chưa tách được Header/Footer Static — dùng khung HTML chuẩn cho Preset.');
    }
  }

  if (applyArchive) {
    archiveHtml = buildArchiveFromSubpageShell(postShellSourceHtml);
    notes.push(
      `Đã dựng Trang Tin tức tổng hợp (Archive 3 cột + lọc Chuyên mục + Phân trang) với Header/Footer & CSS gốc!`
    );
  }

  const saved = saveWebsiteTemplate({
    ...tpl,
    template_mode: 'custom_wp',
    post_template_html: postHtml,
    card_template_html: cardHtml,
    home_template_html: homeHtml,
    archive_template_html: archiveHtml
  });

  return { template: saved, report: notes, workflow: analyzeWebsiteTemplateWorkflow(websiteId) };
}

function normalizeShellAssetPaths(fragment: string): string {
  if (!fragment) return '';
  // Convert relative wp-content/wp-includes/assets/media paths (e.g. "wp-content/...", "./assets/...", "../wp-content/...")
  // to root-relative "/wp-content/..." so child post & archive pages at /tin-tuc/... NEVER 404 their CSS, fonts, or logos!
  return fragment.replace(
    /(\b(?:href|src|data-src|data-lazy-src)\s*=\s*["'])(?:\.\.?\/)*(wp-content|wp-includes|assets|media)\//gi,
    '$1/$2/'
  );
}

function extractSiteShell(html: string) {
  if (!html || !/<head\b/i.test(html)) {
    return { hasShell: false, headWithSeoSlot: '', bodyOpenTag: '<body>', headerHtml: '', footerHtml: '', trailingScripts: '' };
  }
  const headM = html.match(/<head\b[^>]*>[\s\S]*?<\/head>/i);
  let headWithSeoSlot = headM ? headM[0] : '<head><meta charset="UTF-8">{{SEO_HEAD}}</head>';
  headWithSeoSlot = headWithSeoSlot
    .replace(/<title[^>]*>[\s\S]*?<\/title>/i, '{{SEO_HEAD}}')
    .replace(/<meta[^>]+name=["']description["'][^>]*>/gi, '')
    .replace(/<link[^>]+rel=["']canonical["'][^>]*>/gi, '')
    .replace(/<meta[^>]+property=["']og:[^"']+["'][^>]*>/gi, '')
    .replace(/<meta[^>]+name=["']twitter:[^"']+["'][^>]*>/gi, '')
    .replace(/<script[^>]+type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi, '');
  if (!headWithSeoSlot.includes('{{SEO_HEAD}}')) {
    headWithSeoSlot = headWithSeoSlot.replace(/<\/head>/i, '  {{SEO_HEAD}}\n</head>');
  }
  headWithSeoSlot = normalizeShellAssetPaths(headWithSeoSlot);

  const bodyOpenM = html.match(/<body\b[^>]*>/i);
  const bodyOpenTag = bodyOpenM ? bodyOpenM[0] : '<body>';

  // Extract Elementor header or semantic <header>
  const headerSpan =
    findBalancedSpan(html, /<(?:div|header)\b[^>]*data-elementor-type=["']header["'][^>]*>/i) ||
    findBalancedSpan(html, /<header\b[^>]*>/i);
  const headerHtml = normalizeShellAssetPaths(headerSpan ? html.slice(headerSpan.start, headerSpan.end) : '');

  // Extract Elementor footer or semantic <footer>
  const footerSpan =
    findBalancedSpan(html, /<(?:div|footer)\b[^>]*data-elementor-type=["']footer["'][^>]*>/i) ||
    findBalancedSpan(html, /<footer\b[^>]*>/i);
  const footerHtml = normalizeShellAssetPaths(footerSpan ? html.slice(footerSpan.start, footerSpan.end) : '');

  // Keep stylesheets, inline styles, AND scripts after footer so WP/Elementor footer & menu CSS/JS keep working!
  let trailingScripts = '';
  if (footerSpan) {
    const afterFooter = html.slice(footerSpan.end).replace(/<\/body>[\s\S]*$/i, '');
    const trailingAssets =
      afterFooter.match(
        /<link\b[^>]*rel=["']stylesheet["'][^>]*>|<style\b[\s\S]*?<\/style>|<script\b[\s\S]*?<\/script>/gi
      ) || [];
    trailingScripts = normalizeShellAssetPaths(trailingAssets.join('\n'));
  }

  return {
    hasShell: Boolean(headM),
    headWithSeoSlot,
    bodyOpenTag,
    headerHtml,
    footerHtml,
    trailingScripts
  };
}

function renderArchivePages(params: {
  archiveTpl: string;
  cardTpl: string;
  items: IndexItem[];
  site: WebsiteRecord | undefined;
  websiteId: string;
  archivePath: string;
  perPage: number;
}): Array<{ relFile: string; html: string; url: string }> {
  const normArchive = normalizeArchiveRoute(params.archivePath);
  if (!normArchive) return [];
  const baseSlug = normArchive.replace(/^\/+|\/+$/g, '');
  const perPage = Math.max(1, params.perPage || 9);
  const totalPages = Math.max(1, Math.ceil(params.items.length / perPage));
  const domain = (params.site?.domain || '').replace(/\/+$/, '');
  const siteName = params.site?.website_name || params.websiteId;

  // Build unique category filter pills
  const cats = Array.from(new Set(params.items.map((i) => i.category).filter(Boolean)));
  const catsHtml = [
    `<button type="button" class="pcms-archive-cat-btn is-active" data-cat="__ALL__">Tất cả (${params.items.length})</button>`,
    ...cats.map(
      (c) => `<button type="button" class="pcms-archive-cat-btn" data-cat="${escapeHtml(c)}">${escapeHtml(c)}</button>`
    )
  ].join('\n');

  const archiveGridFixStyle = `<style id="pcms-archive-grid-fix">
.elementor-posts-container.elementor-grid,
.elementor-loop-container.elementor-grid,
.pcms-archive-grid {
  display: grid !important;
  grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
  gap: 24px !important;
  align-items: stretch !important;
  position: static !important;
  height: auto !important;
  padding-bottom: 0 !important;
}
.elementor-posts-container.elementor-grid > *:not([class*="pcms-card"]),
.elementor-loop-container.elementor-grid > *:not([class*="pcms-card"]),
.pcms-archive-grid > *:not([class*="pcms-card"]) {
  width: 100% !important;
  max-width: 100% !important;
  height: auto !important;
  margin: 0 !important;
  position: static !important;
  top: auto !important;
  left: auto !important;
  transform: none !important;
  box-sizing: border-box !important;
  display: flex !important;
  flex-direction: column !important;
  background: #ffffff !important;
  color: #1e293b !important;
  border: 1px solid rgba(15, 23, 42, 0.1) !important;
  border-radius: 12px !important;
  overflow: hidden !important;
  padding: 14px !important;
  gap: 10px !important;
  box-shadow: 0 2px 10px rgba(15, 23, 42, 0.04) !important;
}
.elementor-posts-container.elementor-grid > * .e-con,
.elementor-posts-container.elementor-grid > * .e-con-inner,
.elementor-loop-container.elementor-grid > * .e-con,
.elementor-loop-container.elementor-grid > * .e-con-inner {
  padding: 0 !important;
  margin: 0 !important;
  width: 100% !important;
  max-width: 100% !important;
  min-height: 0 !important;
  background: transparent !important;
  gap: 8px !important;
}
.elementor-posts-container.elementor-grid img,
.elementor-loop-container.elementor-grid img,
.pcms-archive-grid img {
  width: 100% !important;
  height: 210px !important;
  object-fit: cover !important;
  border-radius: 8px !important;
  display: block !important;
}
.elementor-posts-container.elementor-grid h2,
.elementor-posts-container.elementor-grid h3,
.elementor-posts-container.elementor-grid h4,
.elementor-posts-container.elementor-grid h2 a,
.elementor-posts-container.elementor-grid h3 a,
.elementor-posts-container.elementor-grid h4 a,
.elementor-loop-container.elementor-grid h2,
.elementor-loop-container.elementor-grid h3,
.elementor-loop-container.elementor-grid h2 a,
.elementor-loop-container.elementor-grid h3 a,
.pcms-archive-grid h2,
.pcms-archive-grid h3,
.pcms-archive-grid h2 a,
.pcms-archive-grid h3 a {
  color: #0f172a !important;
  font-size: 16px !important;
  font-weight: 700 !important;
  line-height: 1.45 !important;
  margin: 4px 0 !important;
  text-decoration: none !important;
}
.elementor-posts-container.elementor-grid > *:hover h2,
.elementor-posts-container.elementor-grid > *:hover h2 a,
.elementor-posts-container.elementor-grid > *:hover h3,
.elementor-posts-container.elementor-grid > *:hover h3 a,
.elementor-posts-container.elementor-grid h2 a:hover,
.elementor-posts-container.elementor-grid h3 a:hover,
.elementor-posts-container.elementor-grid h4 a:hover,
.elementor-loop-container.elementor-grid > *:hover h2,
.elementor-loop-container.elementor-grid > *:hover h2 a,
.elementor-loop-container.elementor-grid > *:hover h3,
.elementor-loop-container.elementor-grid > *:hover h3 a,
.elementor-loop-container.elementor-grid h2 a:hover,
.elementor-loop-container.elementor-grid h3 a:hover,
.pcms-archive-grid > *:hover h2,
.pcms-archive-grid > *:hover h2 a,
.pcms-archive-grid > *:hover h3,
.pcms-archive-grid > *:hover h3 a,
.pcms-archive-grid h2 a:hover,
.pcms-archive-grid h3 a:hover {
  color: #1b4332 !important;
  text-decoration: underline !important;
}
.elementor-posts-container.elementor-grid h5,
.elementor-posts-container.elementor-grid h5 a,
.elementor-posts-container.elementor-grid h5 a:hover,
.elementor-loop-container.elementor-grid h5,
.elementor-loop-container.elementor-grid h5 a,
.elementor-loop-container.elementor-grid h5 a:hover,
.pcms-archive-grid h5,
.pcms-archive-grid h5 a,
.pcms-archive-grid h5 a:hover {
  color: #1b4332 !important;
  font-size: 12px !important;
  font-weight: 700 !important;
  line-height: 1.3 !important;
  margin: 0 !important;
  text-decoration: none !important;
}
.elementor-posts-container.elementor-grid p,
.elementor-posts-container.elementor-grid span,
.elementor-posts-container.elementor-grid time,
.elementor-loop-container.elementor-grid p,
.elementor-loop-container.elementor-grid span,
.pcms-archive-grid p,
.pcms-archive-grid time {
  color: #475569 !important;
  font-size: 13px !important;
  line-height: 1.5 !important;
  margin: 0 !important;
}
.elementor-posts-container.elementor-grid .elementor-pagination,
nav.elementor-pagination {
  display: flex !important;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-top: 32px !important;
}
@media (max-width: 1024px) {
  .elementor-posts-container.elementor-grid,
  .elementor-loop-container.elementor-grid,
  .pcms-archive-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
  }
}
@media (max-width: 640px) {
  .elementor-posts-container.elementor-grid,
  .elementor-loop-container.elementor-grid,
  .pcms-archive-grid {
    grid-template-columns: 1fr !important;
  }
}
</style>`;

  const out: Array<{ relFile: string; html: string; url: string }> = [];
  for (let p = 1; p <= totalPages; p++) {
    const slice = params.items.slice((p - 1) * perPage, p * perPage);
    // Strip Swiper-only slide classes/inline widths when rendering cards inside a CSS Grid Archive page
    const cardsHtml = slice
      .map((it) =>
        renderCard(params.cardTpl, it)
          .replace(/\bswiper-slide(?:-[a-z0-9_-]+)?\b/gi, '')
          .replace(/\sstyle="[^"]*width\s*:[^"]*"/gi, '')
      )
      .join('\n');
    const pageHref = (num: number) => (num === 1 ? `/${baseSlug}/` : `/${baseSlug}/${num}/`);

    const pagParts: string[] = [];
    if (totalPages > 1) {
      if (p > 1) pagParts.push(`<a class="page-numbers pcms-page-link prev" href="${pageHref(p - 1)}">&laquo; Trước</a>`);
      for (let i = 1; i <= totalPages; i++) {
        if (i === p) {
          pagParts.push(`<span aria-current="page" class="page-numbers current pcms-page-link is-current">${i}</span>`);
        } else {
          pagParts.push(`<a class="page-numbers pcms-page-link" href="${pageHref(i)}">${i}</a>`);
        }
      }
      if (p < totalPages) pagParts.push(`<a class="page-numbers pcms-page-link next" href="${pageHref(p + 1)}">Sau &raquo;</a>`);
    }

    const pageTitle = p === 1 ? `Tin tức — ${siteName}` : `Tin tức (Trang ${p}) — ${siteName}`;
    const canonical = domain ? `${domain}${pageHref(p)}` : pageHref(p);
    const archiveDesc = `Tổng hợp tin tức, cập nhật mới nhất từ ${siteName}`;
    const seoHead = [
      `<title>${escapeHtml(pageTitle)}</title>`,
      `<meta name="description" content="${escapeHtml(archiveDesc)}" />`,
      `<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />`,
      `<link rel="canonical" href="${escapeHtml(canonical)}" />`,
      `<meta property="og:locale" content="vi_VN" />`,
      `<meta property="og:type" content="website" />`,
      `<meta property="og:site_name" content="${escapeHtml(siteName)}" />`,
      `<meta property="og:url" content="${escapeHtml(canonical)}" />`,
      `<meta property="og:title" content="${escapeHtml(pageTitle)}" />`,
      `<meta property="og:description" content="${escapeHtml(archiveDesc)}" />`,
      `<meta name="twitter:card" content="summary_large_image" />`,
      `<meta name="twitter:title" content="${escapeHtml(pageTitle)}" />`,
      `<meta name="twitter:description" content="${escapeHtml(archiveDesc)}" />`
    ].join('\n  ');

    const archiveRuntimeScript = `<script id="pcms-archive-runtime">
(function(){
  if(window.__pcmsArchiveInit) return;
  window.__pcmsArchiveInit = true;
  var perPage = ${perPage};
  var allCards = [];
  var gridEl = document.querySelector('.pcms-archive-grid, .elementor-posts-container, .elementor-loop-container, [data-pcms-archive-grid]');
  var pagEl = document.querySelector('.pcms-archive-pagination, .elementor-pagination, [data-pcms-pagination]');
  var searchEl = document.querySelector('[data-pcms-search], input.pcms-archive-search');
  var activeCat = '__ALL__';
  var searchQuery = '';
  var currentPage = ${p};

  function collectDomCards(){
    if(!gridEl) return [];
    return Array.prototype.slice.call(gridEl.children).filter(function(el){
      return el && el.nodeType === 1 && !el.classList.contains('pcms-archive-empty');
    });
  }

  function applyClientFilter(resetPage){
    if(!gridEl) return;
    if(allCards.length === 0) allCards = collectDomCards();
    if(resetPage) currentPage = 1;
    var q = (searchQuery || '').trim().toLowerCase();
    var matched = allCards.filter(function(card){
      var cCat = (card.getAttribute('data-pcms-cat') || '').toLowerCase();
      var cTags = (card.getAttribute('data-pcms-tags') || '').toLowerCase();
      var text = (card.textContent || '').toLowerCase();
      var catOk = activeCat === '__ALL__' || cCat === activeCat.toLowerCase() || text.indexOf(activeCat.toLowerCase()) !== -1;
      var qOk = !q || text.indexOf(q) !== -1 || cTags.indexOf(q) !== -1;
      return catOk && qOk;
    });

    // Only hijack pagination when filtering/searching is active; otherwise keep native static SEO links working
    var filtering = activeCat !== '__ALL__' || Boolean(q);
    var totalP = Math.max(1, Math.ceil(matched.length / perPage));
    if(currentPage > totalP) currentPage = totalP;
    var start = filtering ? (currentPage - 1) * perPage : 0;
    var end = filtering ? start + perPage : matched.length;
    var visibleSet = new Set(matched.slice(start, end));

    allCards.forEach(function(card){
      card.style.display = visibleSet.has(card) ? '' : 'none';
    });

    var emptyEl = gridEl.querySelector('.pcms-archive-empty');
    if(matched.length === 0){
      if(!emptyEl){
        emptyEl = document.createElement('div');
        emptyEl.className = 'pcms-archive-empty';
        emptyEl.style.cssText = 'grid-column:1/-1;text-align:center;padding:40px 20px;color:#64748b;font-size:14px;';
        emptyEl.textContent = 'Không tìm thấy bài viết phù hợp trong chuyên mục này.';
        gridEl.appendChild(emptyEl);
      }
      emptyEl.style.display = '';
    } else if(emptyEl){
      emptyEl.style.display = 'none';
    }

    if(pagEl && filtering){
      if(totalP <= 1){
        pagEl.innerHTML = '';
      } else {
        var html = '';
        if(currentPage > 1) html += '<button type="button" class="pcms-page-link" data-pcms-page="' + (currentPage - 1) + '">&laquo; Trước</button>';
        for(var i=1;i<=totalP;i++){
          html += '<button type="button" class="pcms-page-link' + (i===currentPage?' is-current':'') + '" data-pcms-page="' + i + '">' + i + '</button>';
        }
        if(currentPage < totalP) html += '<button type="button" class="pcms-page-link" data-pcms-page="' + (currentPage + 1) + '">Sau &raquo;</button>';
        pagEl.innerHTML = html;
      }
    }
  }

  document.addEventListener('click', function(ev){
    var catBtn = ev.target && ev.target.closest ? ev.target.closest('.pcms-archive-cat-btn') : null;
    if(catBtn){
      ev.preventDefault();
      activeCat = catBtn.getAttribute('data-cat') || '__ALL__';
      document.querySelectorAll('.pcms-archive-cat-btn').forEach(function(b){
        b.classList.toggle('is-active', b === catBtn);
      });
      applyClientFilter(true);
      return;
    }
    var pageBtn = ev.target && ev.target.closest ? ev.target.closest('[data-pcms-page]') : null;
    if(pageBtn){
      ev.preventDefault();
      var nextP = parseInt(pageBtn.getAttribute('data-pcms-page') || '1', 10);
      if(!isNaN(nextP) && nextP >= 1){
        currentPage = nextP;
        applyClientFilter(false);
        if(gridEl && gridEl.scrollIntoView) gridEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  });

  if(searchEl){
    searchEl.addEventListener('input', function(){
      searchQuery = searchEl.value || '';
      applyClientFilter(true);
    });
  }

  try {
    var sp = new URLSearchParams(window.location.search);
    var urlCat = sp.get('cat');
    if(urlCat){
      var targetBtn = Array.prototype.slice.call(document.querySelectorAll('.pcms-archive-cat-btn')).find(function(b){
        return (b.getAttribute('data-cat') || '').toLowerCase() === urlCat.toLowerCase();
      });
      if(targetBtn) targetBtn.click();
    }
  } catch(e){}
})();
</script>`;

    let rendered = params.archiveTpl
      .replace(/\belementor-posts-masonry\b/gi, '')
      .replace(/\{\{SEO_HEAD\}\}/g, seoHead)
      .replace(/\{\{SITE_NAME\}\}/g, escapeHtml(siteName))
      .replace(/\{\{SITE_URL\}\}/g, escapeHtml(domain || '/'))
      .replace(/\{\{ARCHIVE_TITLE\}\}/g, p === 1 ? 'Tin tức &amp; Cập nhật' : `Tin tức — Trang ${p}`)
      .replace(/\{\{ARCHIVE_CATEGORIES\}\}/g, catsHtml)
      .replace(/\{\{ARCHIVE_GRID_CARDS\}\}/g, cardsHtml)
      .replace(/\{\{ARCHIVE_PAGINATION\}\}/g, pagParts.join('\n'))
      .replace(/\{\{ARCHIVE_TOTAL_POSTS\}\}/g, String(params.items.length))
      .replace(/\{\{ARCHIVE_PAGE_CURRENT\}\}/g, String(p))
      .replace(/\{\{ARCHIVE_PAGE_TOTAL\}\}/g, String(totalPages));

    if (!rendered.includes('id="pcms-archive-grid-fix"')) {
      rendered = /<\/head>/i.test(rendered)
        ? rendered.replace(/<\/head>/i, `${archiveGridFixStyle}\n</head>`)
        : `${archiveGridFixStyle}\n${rendered}`;
    }
    if (!rendered.includes('id="pcms-archive-runtime"')) {
      rendered = /<\/body>/i.test(rendered)
        ? rendered.replace(/<\/body>/i, `${archiveRuntimeScript}\n</body>`)
        : `${rendered}\n${archiveRuntimeScript}`;
    }

    const finalHtml = normalizeRootAssetUrls(injectBrandTypographySync(rendered));
    const relFile = p === 1 ? `${baseSlug}/index.html` : `${baseSlug}/${p}/index.html`;
    out.push({ relFile, html: finalHtml, url: canonical });
  }
  return out;
}

export function renderTemplatePreview(
  websiteId: string,
  target: 'post' | 'home' | 'archive',
  preferSource: 'auto' | 'bunny' | 'local' = 'auto',
  overrideTpl?: Partial<WebsiteTemplateRecord>,
  articleOverride?: Partial<ArticleRecord>
): string {
  const site = getWebsite(websiteId);
  const baseTpl = getWebsiteTemplate(websiteId);
  const tpl: WebsiteTemplateRecord = overrideTpl
    ? {
        ...baseTpl,
        ...overrideTpl,
        website_id: websiteId,
        template_mode: overrideTpl.template_mode || 'custom_wp'
      }
    : baseTpl;
  const isCustom = tpl.template_mode === 'custom_wp' || tpl.active_template_id !== 'TPL-NEWS01';
  const postTpl = isCustom && tpl.post_template_html ? tpl.post_template_html : DEFAULT_POST_TEMPLATE;
  const cardTpl = isCustom && tpl.card_template_html ? tpl.card_template_html : DEFAULT_CARD_TEMPLATE;
  const homeTpl = isCustom && tpl.home_template_html ? tpl.home_template_html : DEFAULT_HOME_TEMPLATE;
  const archiveTpl = tpl.archive_template_html || DEFAULT_ARCHIVE_TEMPLATE;

  const articles = listArticles(websiteId);
  const realItems = articles.map((a) => articleToIndexItem(a, site));
  const sampleItems = createSampleIndexItems();
  const minPreviewCount = Math.max((tpl.home_grid_limit || 6), (tpl.related_limit || 4) + 1);
  const indexItems =
    realItems.length >= minPreviewCount
      ? realItems
      : [...realItems, ...sampleItems.slice(0, minPreviewCount - realItems.length)];
  const localStaticPrefix =
    tpl.static_folder_path && fs.existsSync(tpl.static_folder_path)
      ? `/api/templates/${encodeURIComponent(websiteId)}/static/`
      : '';
  // Always compute Bunny CDN / live origin so secondary machines (or Bunny-first mode)
  // render 100% real CSS, fonts, and images immediately without needing a local static folder!
  let remoteAssetPrefix = '';
  const rawOrigin = (
    (site?.bunny_storage_zone ? `https://${site.bunny_storage_zone}.b-cdn.net` : '') ||
    site?.preview_url ||
    site?.domain ||
    ''
  ).trim();
  if (rawOrigin) {
    try {
      remoteAssetPrefix = `${new URL(rawOrigin.startsWith('http') ? rawOrigin : `https://${rawOrigin}`).origin}/`;
    } catch {
      remoteAssetPrefix = '';
    }
  }
  // Prefer Bunny CDN when preferSource='bunny' or when local static folder doesn't exist on this machine
  const staticPrefix =
    preferSource === 'bunny'
      ? remoteAssetPrefix || localStaticPrefix
      : preferSource === 'local'
        ? localStaticPrefix || remoteAssetPrefix
        : remoteAssetPrefix || localStaticPrefix;
  const baseTag = staticPrefix ? `<base href="${staticPrefix}" />` : '';

  if (target === 'archive') {
    const pages = renderArchivePages({
      archiveTpl,
      cardTpl,
      items: indexItems,
      site,
      websiteId,
      archivePath: tpl.archive_path || '/tin-tuc/',
      perPage: tpl.archive_per_page || 9
    });
    const firstHtml = pages[0]?.html || DEFAULT_ARCHIVE_TEMPLATE;
    return rewritePreviewAssetUrls(injectBaseTag(firstHtml, baseTag), staticPrefix);
  }

  if (target === 'home') {
    const cardsHtml = indexItems
      .slice(0, tpl.home_grid_limit || 6)
      .map((item) => renderCard(cardTpl, item))
      .join('\n');
    const siteDomain = (site?.domain || '').replace(/\/+$/, '');
    const archiveUrl = normalizeArchiveRoute(tpl.archive_path || '/tin-tuc/') || '/tin-tuc/';
    const html = homeTpl
      .replace(/\{\{SITE_NAME\}\}/g, escapeHtml(site?.website_name || websiteId))
      .replace(/\{\{SITE_URL\}\}/g, escapeHtml(siteDomain || '/'))
      .replace(/\{\{ARCHIVE_URL\}\}/g, escapeHtml(archiveUrl))
      .replace(/\{\{NEWS_GRID_CARDS\}\}/g, cardsHtml);
    return rewritePreviewAssetUrls(injectBaseTag(html, baseTag), staticPrefix);
  }

  const firstArticle = articleOverride
    ? ({
        ...(articles[0] || {}),
        ...articleOverride,
        website_id: websiteId
      } as ArticleRecord)
    : articles[0];
  const sampleItem = articleOverride && firstArticle ? articleToIndexItem(firstArticle, site) : indexItems[0];
  const relatedHtml = indexItems
    .filter((item) => !articleOverride?.slug || item.slug !== articleOverride.slug)
    .slice(0, tpl.related_limit || 4)
    .map((item) => renderCard(cardTpl, item))
    .join('\n');

  const bodyHtml = firstArticle
    ? renderBlocksHtml(safeParse<Array<Record<string, unknown>>>(firstArticle.blocks_json, []))
    : '<p>Đây là đoạn nội dung mẫu giúp bạn kiểm tra font chữ, khoảng cách dòng và bố cục bài viết thực tế trên template này.</p><h2>Tiêu đề phụ H2</h2><p>Toàn bộ Header, Footer, CSS Animation và Related Posts được giữ nguyên 100% từ website WordPress gốc của bạn.</p>';

  const seoHead = `<title>${escapeHtml(sampleItem.seoTitle)}</title>\n<meta name="description" content="${escapeHtml(sampleItem.excerpt)}" />`;
  const html = renderPostHtml(postTpl, {
    seoHead,
    item: sampleItem,
    contentHtml: bodyHtml,
    relatedHtml,
    siteName: site?.website_name || websiteId,
    siteUrl: (site?.domain || '').replace(/\/+$/, '') || '/',
    archivePath: normalizeArchiveRoute(tpl.archive_path || '/tin-tuc/') || '/tin-tuc/'
  });
  return rewritePreviewAssetUrls(injectBaseTag(html, baseTag), staticPrefix);
}

function mimeToExt(contentType: string, fallbackUrl: string): string {
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('image/webp')) return '.webp';
  if (ct.includes('image/png')) return '.png';
  if (ct.includes('image/gif')) return '.gif';
  if (ct.includes('image/avif')) return '.avif';
  if (ct.includes('image/svg')) return '.svg';
  if (ct.includes('image/jpeg') || ct.includes('image/jpg')) return '.jpg';
  const cleanPath = fallbackUrl.split('?')[0].split('#')[0];
  const ext = path.extname(cleanPath).toLowerCase();
  if (['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.svg'].includes(ext)) {
    return ext === '.jpeg' ? '.jpg' : ext;
  }
  return '.jpg';
}

function isLikelyNoiseThumb(url: string): boolean {
  return /thumb_x\d+x\d+|\/print\.png|\/logo|avatar|icon|spacer|1x1/i.test(url);
}

async function downloadImageToLocal(
  rawUrl: string,
  destDir: string,
  baseName: string,
  refererUrl: string
): Promise<{ filename: string; bytes: number }> {
  fs.mkdirSync(destDir, { recursive: true });

  // Support base64 data URIs (e.g. from Smart Rich Paste)
  const dataUriMatch = rawUrl.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
  if (dataUriMatch) {
    const ext = mimeToExt(dataUriMatch[1], '');
    const buf = Buffer.from(dataUriMatch[2], 'base64');
    const filename = `${baseName}${ext}`;
    fs.writeFileSync(path.join(destDir, filename), buf);
    return { filename, bytes: buf.length };
  }

  let referer = '';
  try {
    referer = new URL(refererUrl || rawUrl).origin + '/';
  } catch {
    referer = '';
  }

  let lastErr: Error | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const resp = await fetch(rawUrl, {
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
          ...(referer ? { Referer: referer } : {})
        }
      });
      if (!resp.ok) {
        const err = new Error(`HTTP ${resp.status}`) as Error & { noRetry?: boolean };
        // Only retry on 429 or 5xx — never waste time retrying permanent 404/403/410 dead links!
        if ((resp.status === 429 || resp.status >= 500) && attempt < 2) {
          lastErr = err;
          await new Promise((r) => setTimeout(r, (attempt + 1) * 1000));
          continue;
        }
        err.noRetry = true;
        throw err;
      }
      const contentType = resp.headers.get('content-type') || '';
      if (contentType && !contentType.toLowerCase().startsWith('image/') && !contentType.toLowerCase().includes('octet-stream')) {
        const err = new Error(`Không phải file ảnh (${contentType})`) as Error & { noRetry?: boolean };
        err.noRetry = true;
        throw err;
      }
      const arrBuf = await resp.arrayBuffer();
      const buf = Buffer.from(arrBuf);
      if (buf.length < 100) {
        const err = new Error(`File ảnh quá nhỏ (${buf.length} bytes)`) as Error & { noRetry?: boolean };
        err.noRetry = true;
        throw err;
      }
      const ext = mimeToExt(contentType, rawUrl);
      const filename = `${baseName}${ext}`;
      fs.writeFileSync(path.join(destDir, filename), buf);
      return { filename, bytes: buf.length };
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
      if ((err as { noRetry?: boolean })?.noRetry) {
        throw lastErr;
      }
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, (attempt + 1) * 1000));
        continue;
      }
      throw lastErr;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr || new Error('Tải ảnh thất bại');
}

/**
 * Downloads external / data-URI images of an article into `<outDir>/<mediaBase>/<article_id>/`
 * and synchronizes `featured_image_path` + `blocks_json` in SQLite to root-relative `/<mediaBase>/<article_id>/<file>`
 * so Local Static Live Server, JSON CMS, and Bunny CDN share the exact same path convention!
 */
export function getArticleMediaCacheRoot(websiteId: string): string {
  const tpl = getWebsiteTemplate(websiteId);
  const localOut = (tpl.static_folder_path || '').trim();
  if (localOut && fs.existsSync(localOut)) return localOut;
  return path.join(DATA_DIR, 'media-cache', websiteId);
}

export async function localizeArticleImagesToStaticFolder(
  article: ArticleRecord,
  site: WebsiteRecord,
  outDir: string
): Promise<{ article: ArticleRecord; downloaded: number; warnings: string[] }> {
  const mediaBase = (site.image_destination || 'media').replace(/^\/+|\/+$/g, '') || 'media';
  const articleMediaDir = path.join(outDir, mediaBase, article.article_id);
  const urlToLocalPath = new Map<string, string>();
  const warnings: string[] = [];
  let downloaded = 0;

  const blocks = safeParse<Array<Record<string, unknown>>>(article.blocks_json, []);
  const slugBase = slugify(article.slug || article.title || article.article_id).slice(0, 50) || article.article_id.toLowerCase();

  const ensureLocalized = async (rawSrc: string, nameHint: string, fallbackRemoteUrl = ''): Promise<string> => {
    let src = (rawSrc || '').trim();
    if (!src) return '';
    // Handle locally uploaded images (/api/media/<websiteId>/<filename>) -> copy into /media/<article_id>/ for Bunny CDN!
    const localMediaMatch = src.match(/^\/api\/media\/([^/]+)\/([^/?#]+)$/i);
    if (localMediaMatch) {
      const mSite = decodeURIComponent(localMediaMatch[1]);
      const mFile = path.basename(decodeURIComponent(localMediaMatch[2]));
      const uploadedPath = path.join(DATA_DIR, 'media_cache', mSite, 'uploads', mFile);
      if (fs.existsSync(uploadedPath)) {
        fs.mkdirSync(articleMediaDir, { recursive: true });
        const targetDisk = path.join(articleMediaDir, mFile);
        fs.copyFileSync(uploadedPath, targetDisk);
        const relOut = `/${mediaBase}/${article.article_id}/${mFile}`;
        urlToLocalPath.set(src, relOut);
        downloaded++;
        return relOut;
      }
    }
    // Already localized root-relative path — verify it actually exists on disk!
    if (src.startsWith(`/${mediaBase}/`) || src.startsWith('/wp-content/') || src.startsWith('/assets/')) {
      const diskPath = path.join(outDir, src.replace(/^\/+/, ''));
      if (fs.existsSync(diskPath)) return src;
      // Also check static_folder_path if outDir is media-cache (or vice versa) and copy over if found
      const tplForCopy = getWebsiteTemplate(site.website_id);
      const altRoots = [tplForCopy.static_folder_path?.trim(), getArticleMediaCacheRoot(site.website_id)].filter(
        (r): r is string => Boolean(r && r !== outDir)
      );
      for (const altRoot of altRoots) {
        const altPath = path.join(altRoot, src.replace(/^\/+/, ''));
        if (fs.existsSync(altPath)) {
          fs.mkdirSync(path.dirname(diskPath), { recursive: true });
          fs.copyFileSync(altPath, diskPath);
          return src;
        }
      }
      // File is missing locally (e.g. synced from another device via D1) -> recover from fallbackRemoteUrl!
      if (fallbackRemoteUrl && /^https?:\/\//i.test(fallbackRemoteUrl)) {
        src = fallbackRemoteUrl.trim();
      } else {
        return src;
      }
    }
    // If URL is https://<any-domain>/wp-content/... (e.g. migrated from WP) and that exact file ALREADY exists on disk in outDir,
    // rewrite straight to root-relative `/wp-content/...` (zero network fetch, zero hotlink dead links!)
    if (/^https?:\/\//i.test(src)) {
      try {
        const parsed = new URL(src);
        const relDisk = decodeURIComponent(parsed.pathname).replace(/^\/+/, '');
        if (relDisk && fs.existsSync(path.join(outDir, relDisk))) {
          return `/${relDisk}`;
        }
      } catch {
        // continue to download
      }
    }
    if (/(?:youtube\.com|youtu\.be)/i.test(src)) {
      return src;
    }
    if (!/^https?:\/\//i.test(src) && !/^data:image\//i.test(src)) {
      return src;
    }
    const cached = urlToLocalPath.get(src);
    if (cached) return cached;

    try {
      const cleanName = slugify(nameHint).slice(0, 60) || `${slugBase}-${urlToLocalPath.size + 1}`;
      const res = await downloadImageToLocal(src, articleMediaDir, cleanName, article.source_url || src);
      const localWebPath = `/${mediaBase}/${article.article_id}/${res.filename}`;
      urlToLocalPath.set(src, localWebPath);
      downloaded++;
      return localWebPath;
    } catch (err) {
      warnings.push(`[${article.article_id}] Không tải được ảnh ${src}: ${err instanceof Error ? err.message : String(err)}`);
      return src;
    }
  };

  // Candidate remote URLs for recovering missing /media/... files synced from another machine
  const candidateRemotes = safeParse<Array<{ url?: string }>>(article.candidate_images_json, [])
    .map((c) => String(c.url || '').trim())
    .filter((u) => /^https?:\/\//i.test(u));

  // 1. Localize inline block images first
  let blocksChanged = false;
  let imgIdx = 0;
  const updatedBlocks: Array<Record<string, unknown>> = [];
  for (const b of blocks) {
    if (String(b.type || '') === 'image' && typeof b.src === 'string' && b.src.trim()) {
      imgIdx++;
      const altHint = typeof b.alt === 'string' && b.alt.trim() ? b.alt : `${slugBase}-${imgIdx}`;
      const fallbackUrl =
        (imgIdx === 1 && /^https?:\/\//i.test(article.original_image_url || '') ? article.original_image_url.trim() : '') ||
        candidateRemotes[imgIdx - 1] ||
        '';
      const localSrc = await ensureLocalized(b.src, `${altHint}-${imgIdx}`, fallbackUrl);
      if (localSrc !== b.src) blocksChanged = true;
      updatedBlocks.push({ ...b, src: localSrc });
    } else {
      updatedBlocks.push(b);
    }
  }

  // 2. Localize featured image (if /media/... is missing on disk, recover automatically from original_image_url!)
  let featuredCandidate = (article.featured_image_path || '').trim();
  const origRemote = (article.original_image_url || '').trim();
  if (!featuredCandidate) {
    const firstBlockImg = updatedBlocks.find((b) => String(b.type || '') === 'image' && typeof b.src === 'string' && b.src);
    if (firstBlockImg && (!origRemote || isLikelyNoiseThumb(origRemote))) {
      featuredCandidate = String(firstBlockImg.src);
    } else {
      featuredCandidate = origRemote;
    }
  }

  const featNameHint = (article.image_filename || '').replace(/\.[a-z0-9]+$/i, '') || `${slugBase}-featured`;
  const localFeatured = featuredCandidate ? await ensureLocalized(featuredCandidate, featNameHint, origRemote) : '';

  // 3. Persist synchronized local paths back to SQLite so CMS JSON & Bunny stay 100% consistent
  const updates: Partial<ArticleRecord> = {};
  if (blocksChanged) {
    updates.blocks_json = JSON.stringify(updatedBlocks);
  }
  if (localFeatured && localFeatured !== article.featured_image_path) {
    updates.featured_image_path = localFeatured;
  }
  if (Object.keys(updates).length > 0) {
    updateArticleFields(site.website_id, article.article_id, updates);
  }

  return {
    article: { ...article, ...updates },
    downloaded,
    warnings
  };
}

/**
 * Builds full Static Site locally into `static_folder_path` from SQLite JSON articles:
 * - Downloads & localizes external images to `<outDir>/<mediaBase>/<article_id>/` and syncs CMS JSON
 * - Writes `posts-index.json`
 * - Renders every approved/published article at exact `route_pattern` (preserving WP slugs!) + Related Posts
 * - Updates homepage `index.html` Grid Loop Cards (preserving all other homepage sections)
 * - Writes `sitemap.xml` & `robots.txt`
 */
export async function buildLocalStaticSite(websiteId: string, onlyLocalizeArticleIds?: string[]) {
  const site = getWebsite(websiteId);
  if (!site) throw new Error(`Không tìm thấy website "${websiteId}"`);
  const tpl = getWebsiteTemplate(websiteId);
  const outDir = tpl.static_folder_path.trim();
  if (!outDir) {
    throw new Error('Chưa nhập "Thư mục Static Local" cho website này trong Template Studio.');
  }
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }

  const isCustom = tpl.template_mode === 'custom_wp';
  const postTpl = isCustom && tpl.post_template_html ? tpl.post_template_html : DEFAULT_POST_TEMPLATE;
  const cardTpl = isCustom && tpl.card_template_html ? tpl.card_template_html : DEFAULT_CARD_TEMPLATE;
  const homeTpl = isCustom && tpl.home_template_html ? tpl.home_template_html : DEFAULT_HOME_TEMPLATE;

  const rawArticles = listArticles(websiteId)
    .filter((a) => a.editorial_status === 'approved' || a.editorial_status === 'published')
    .sort((a, b) => (b.publication_date || b.date_added).localeCompare(a.publication_date || a.date_added));

  if (rawArticles.length === 0) {
    throw new Error(
      `Chưa có bài viết nào ở trạng thái "Approved" hoặc "Published" cho website "${websiteId}". Hãy tích chọn bài viết và bấm "Duyệt (Approved)" trước khi đưa vào Local Static!`
    );
  }

  // 0. Download & localize article images into <outDir>/media/<article_id>/ (only target articles during delta publish!)
  const onlySet = onlyLocalizeArticleIds && onlyLocalizeArticleIds.length > 0 ? new Set(onlyLocalizeArticleIds) : null;
  const articles: ArticleRecord[] = [];
  let downloadedImagesCount = 0;
  const imageWarnings: string[] = [];
  for (const art of rawArticles) {
    if (onlySet && !onlySet.has(art.article_id)) {
      articles.push(art);
      continue;
    }
    const loc = await localizeArticleImagesToStaticFolder(art, site, outDir);
    articles.push(loc.article);
    downloadedImagesCount += loc.downloaded;
    imageWarnings.push(...loc.warnings);
  }

  const indexItems = articles.map((a) => articleToIndexItem(a, site));
  const writtenFiles: string[] = [];

  // 1. Write posts-index.json
  fs.writeFileSync(path.join(outDir, 'posts-index.json'), JSON.stringify(indexItems, null, 2), 'utf8');
  writtenFiles.push('posts-index.json');

  // 2. Render each article at exact route_pattern + Related Posts
  for (let i = 0; i < articles.length; i++) {
    const art = articles[i];
    const item = indexItems[i];
    const universal = buildUniversalJson(art, site);

    // Pick related posts (prefer same category, exclude self)
    const sameCat = indexItems.filter((x) => x.slug !== item.slug && x.category === item.category);
    const others = indexItems.filter((x) => x.slug !== item.slug && x.category !== item.category);
    const relatedList = [...sameCat, ...others].slice(0, tpl.related_limit || 4);
    const relatedHtml = relatedList.map((r) => renderCard(cardTpl, r)).join('\n');

    const bodyHtml = renderBlocksHtml(universal.content.content);
    const seoHead = buildSeoHeadForLocalBuild(universal, site, item.url);
    const html = renderPostHtml(postTpl, {
      seoHead,
      item,
      contentHtml: bodyHtml,
      relatedHtml,
      siteName: site.website_name || websiteId,
      siteUrl: (site.domain || '').replace(/\/+$/, '') || '/',
      archivePath: normalizeArchiveRoute(tpl.archive_path || '/tin-tuc/') || '/tin-tuc/'
    });

    const relDir = item.relPath.replace(/^\/+|\/+$/g, '');
    const fullDir = path.join(outDir, relDir);
    fs.mkdirSync(fullDir, { recursive: true });
    fs.writeFileSync(path.join(fullDir, 'index.html'), normalizeRootAssetUrls(html), 'utf8');
    writtenFiles.push(`${relDir}/index.html`);
  }

  // 3. Render Homepage index.html with latest Grid Loop Cards
  const homeCardsHtml = indexItems
    .slice(0, tpl.home_grid_limit || 6)
    .map((item) => renderCard(cardTpl, item))
    .join('\n');
  const homeSiteUrl = (site.domain || '').replace(/\/+$/, '') || '/';
  const homeArchiveUrl = normalizeArchiveRoute(tpl.archive_path || '/tin-tuc/') || '/tin-tuc/';
  const homeHtml = sanitizeStaticDateScripts(
    homeTpl
      .replace(/\{\{SITE_NAME\}\}/g, escapeHtml(site.website_name || websiteId))
      .replace(/\{\{SITE_URL\}\}/g, escapeHtml(homeSiteUrl))
      .replace(/\{\{ARCHIVE_URL\}\}/g, escapeHtml(homeArchiveUrl))
      .replace(/\{\{NEWS_GRID_CARDS\}\}/g, homeCardsHtml)
  );
  fs.writeFileSync(path.join(outDir, 'index.html'), homeHtml, 'utf8');
  writtenFiles.push('index.html');

  // 3b. Render News Archive / Listing Pages (e.g. /tin-tuc/index.html, /tin-tuc/2/index.html, ...)
  const archivePages = renderArchivePages({
    archiveTpl: tpl.archive_template_html || DEFAULT_ARCHIVE_TEMPLATE,
    cardTpl,
    items: indexItems,
    site,
    websiteId,
    archivePath: tpl.archive_path || '',
    perPage: tpl.archive_per_page || 9
  });
  for (const ap of archivePages) {
    const fullArchiveFile = path.join(outDir, ap.relFile);
    fs.mkdirSync(path.dirname(fullArchiveFile), { recursive: true });
    fs.writeFileSync(fullArchiveFile, ap.html, 'utf8');
    writtenFiles.push(ap.relFile);
  }

  // 3c. Auto-heal double-run Vietnamese date scripts in legacy `/category/` static pages so they never show `Tháng NaN, NaN`
  const catRoot = path.join(outDir, 'category');
  if (fs.existsSync(catRoot)) {
    const healDir = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) healDir(full);
        else if (e.isFile() && e.name.toLowerCase() === 'index.html') {
          const raw = fs.readFileSync(full, 'utf8');
          const healed = sanitizeStaticDateScripts(raw);
          if (healed !== raw) fs.writeFileSync(full, healed, 'utf8');
        }
      }
    };
    healDir(catRoot);
  }

  // 4. Write sitemap.xml & robots.txt
  const domain = (site.domain || '').replace(/\/+$/, '');
  const archiveSitemapEntry = archivePages[0]
    ? [`  <url>\n    <loc>${escapeHtml(archivePages[0].url)}</loc>\n    <changefreq>daily</changefreq>\n    <priority>0.9</priority>\n  </url>`]
    : [];
  const sitemapItems = [
    `  <url>\n    <loc>${escapeHtml(domain)}/</loc>\n    <changefreq>daily</changefreq>\n    <priority>1.0</priority>\n  </url>`,
    ...archiveSitemapEntry,
    ...indexItems.map(
      (it) =>
        `  <url>\n    <loc>${escapeHtml(it.url)}</loc>\n    <lastmod>${escapeHtml(it.isoDate)}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>\n  </url>`
    )
  ].join('\n');
  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapItems}\n</urlset>\n`;
  fs.writeFileSync(path.join(outDir, 'sitemap.xml'), sitemapXml, 'utf8');
  writtenFiles.push('sitemap.xml');

  const robotsTxt = `User-agent: *\nAllow: /\n\nSitemap: ${domain}/sitemap.xml\n`;
  fs.writeFileSync(path.join(outDir, 'robots.txt'), robotsTxt, 'utf8');
  writtenFiles.push('robots.txt');

  const articleUrls = indexItems.map((it, idx) => ({
    articleId: articles[idx].article_id,
    title: it.title,
    slug: it.slug,
    relPath: it.relPath
  }));

  return { outDir, articleCount: articles.length, writtenFiles, articleUrls, downloadedImagesCount, imageWarnings };
}

/**
 * Renders all approved/published articles + Homepage Grid Loop + posts-index.json + sitemap.xml + robots.txt
 * in memory using the website's active Template Studio template, ready to upload straight to Bunny Storage!
 */
export function renderWebsiteBundleForBunny(websiteId: string, onlyArticleIds?: string[]) {
  const site = getWebsite(websiteId);
  if (!site) throw new Error(`Không tìm thấy website "${websiteId}"`);
  const tpl = getWebsiteTemplate(websiteId);
  const isCustom = tpl.template_mode === 'custom_wp' || tpl.active_template_id !== 'TPL-NEWS01';
  const postTpl = isCustom && tpl.post_template_html ? tpl.post_template_html : DEFAULT_POST_TEMPLATE;
  const cardTpl = isCustom && tpl.card_template_html ? tpl.card_template_html : DEFAULT_CARD_TEMPLATE;
  const homeTpl = isCustom && tpl.home_template_html ? tpl.home_template_html : DEFAULT_HOME_TEMPLATE;

  const articles = listArticles(websiteId)
    .filter((a) => a.editorial_status === 'approved' || a.editorial_status === 'published')
    .sort((a, b) => (b.publication_date || b.date_added).localeCompare(a.publication_date || a.date_added));

  if (articles.length === 0) {
    throw new Error(
      `Chưa có bài viết nào ở trạng thái "Approved" hoặc "Published" cho website "${websiteId}". Hãy tích chọn bài viết và bấm "Duyệt (Approved)" trước khi đưa vào Local Static!`
    );
  }

  const indexItems = articles.map((a) => articleToIndexItem(a, site));
  const filterSet = onlyArticleIds && onlyArticleIds.length > 0 ? new Set(onlyArticleIds) : null;
  const files: Array<{ path: string; content: string; contentType: string; encoding?: 'utf8' | 'base64' }> = [];

  // 0. Include binary localized images from <static_folder> or DATA_DIR/media-cache/<websiteId>
  const localOutDir = tpl.static_folder_path.trim();
  const mediaCacheDir = path.join(DATA_DIR, 'media-cache', websiteId);
  const mediaBase = (site.image_destination || 'media').replace(/^\/+|\/+$/g, '') || 'media';
  const mediaSearchRoots = [localOutDir, mediaCacheDir].filter((d) => Boolean(d && fs.existsSync(d)));
  const seenMediaPaths = new Set<string>();
  for (const rootDir of mediaSearchRoots) {
    if (rootDir) {
    const extMime: Record<string, string> = {
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.webp': 'image/webp',
      '.gif': 'image/gif',
      '.avif': 'image/avif',
      '.svg': 'image/svg+xml'
    };
    for (const art of articles) {
      if (filterSet && !filterSet.has(art.article_id)) continue;
      const mediaDir = path.join(localOutDir, mediaBase, art.article_id);
      if (!fs.existsSync(mediaDir) || !fs.statSync(mediaDir).isDirectory()) continue;
      for (const fname of fs.readdirSync(mediaDir)) {
        const fullFile = path.join(mediaDir, fname);
        if (!fs.statSync(fullFile).isFile()) continue;
        const ext = path.extname(fname).toLowerCase();
        const relMediaPath = `${mediaBase}/${art.article_id}/${fname}`;
        if (seenMediaPaths.has(relMediaPath)) continue;
        seenMediaPaths.add(relMediaPath);
        const buf = fs.readFileSync(fullFile);
        files.push({
          path: relMediaPath,
          content: buf.toString('base64'),
          encoding: 'base64',
          contentType: extMime[ext] || 'application/octet-stream'
        });
      }
    }
    }
  }

  // 1. posts-index.json
  files.push({
    path: 'posts-index.json',
    content: JSON.stringify(indexItems, null, 2),
    contentType: 'application/json; charset=utf-8'
  });

  // 2. Article HTML files (with real Related Posts Grid Loop!)
  for (let i = 0; i < articles.length; i++) {
    const art = articles[i];
    if (filterSet && !filterSet.has(art.article_id)) continue;
    const item = indexItems[i];
    const universal = buildUniversalJson(art, site);

    const sameCat = indexItems.filter((x) => x.slug !== item.slug && x.category === item.category);
    const others = indexItems.filter((x) => x.slug !== item.slug && x.category !== item.category);
    const relatedList = [...sameCat, ...others].slice(0, tpl.related_limit || 4);
    const relatedHtml = relatedList.map((r) => renderCard(cardTpl, r)).join('\n');

    const bodyHtml = renderBlocksHtml(universal.content.content);
    const seoHead = buildSeoHeadForLocalBuild(universal, site, item.url);
    const html = renderPostHtml(postTpl, {
      seoHead,
      item,
      contentHtml: bodyHtml,
      relatedHtml,
      siteName: site.website_name || websiteId,
      siteUrl: (site.domain || '').replace(/\/+$/, '') || '/',
      archivePath: normalizeArchiveRoute(tpl.archive_path || '/tin-tuc/') || '/tin-tuc/'
    });

    const relDir = item.relPath.replace(/^\/+|\/+$/g, '');
    files.push({ path: `${relDir}/index.html`, content: normalizeRootAssetUrls(html), contentType: 'text/html; charset=utf-8' });
  }

  // 3. Homepage index.html with latest Grid Loop Cards
  const homeCardsHtml = indexItems
    .slice(0, tpl.home_grid_limit || 6)
    .map((item) => renderCard(cardTpl, item))
    .join('\n');
  const homeSiteUrl = (site.domain || '').replace(/\/+$/, '') || '/';
  const homeArchiveUrl = normalizeArchiveRoute(tpl.archive_path || '/tin-tuc/') || '/tin-tuc/';
  const homeHtml = sanitizeStaticDateScripts(
    homeTpl
      .replace(/\{\{SITE_NAME\}\}/g, escapeHtml(site.website_name || websiteId))
      .replace(/\{\{SITE_URL\}\}/g, escapeHtml(homeSiteUrl))
      .replace(/\{\{ARCHIVE_URL\}\}/g, escapeHtml(homeArchiveUrl))
      .replace(/\{\{NEWS_GRID_CARDS\}\}/g, homeCardsHtml)
  );
  files.push({ path: 'index.html', content: homeHtml, contentType: 'text/html; charset=utf-8' });

  // 3b. News Archive / Listing Pages (e.g. /tin-tuc/index.html, /tin-tuc/2/index.html, ...)
  const archivePages = renderArchivePages({
    archiveTpl: tpl.archive_template_html || DEFAULT_ARCHIVE_TEMPLATE,
    cardTpl,
    items: indexItems,
    site,
    websiteId,
    archivePath: tpl.archive_path || '',
    perPage: tpl.archive_per_page || 9
  });
  for (const ap of archivePages) {
    files.push({ path: ap.relFile, content: ap.html, contentType: 'text/html; charset=utf-8' });
  }

  // 4. sitemap.xml & robots.txt
  const domain = (site.domain || '').replace(/\/+$/, '');
  const archiveSitemapEntry = archivePages[0]
    ? [`  <url>\n    <loc>${escapeHtml(archivePages[0].url)}</loc>\n    <changefreq>daily</changefreq>\n    <priority>0.9</priority>\n  </url>`]
    : [];
  const sitemapItems = [
    `  <url>\n    <loc>${escapeHtml(domain)}/</loc>\n    <changefreq>daily</changefreq>\n    <priority>1.0</priority>\n  </url>`,
    ...archiveSitemapEntry,
    ...indexItems.map(
      (it) =>
        `  <url>\n    <loc>${escapeHtml(it.url)}</loc>\n    <lastmod>${escapeHtml(it.isoDate)}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>\n  </url>`
    )
  ].join('\n');
  files.push({
    path: 'sitemap.xml',
    content: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapItems}\n</urlset>\n`,
    contentType: 'application/xml; charset=utf-8'
  });
  files.push({
    path: 'robots.txt',
    content: `User-agent: *\nAllow: /\n\nSitemap: ${domain}/sitemap.xml\n`,
    contentType: 'text/plain; charset=utf-8'
  });

  return { isCustom, articleCount: articles.length, files };
}

// ---------------- EXTRACTION & RENDERING HELPERS ----------------

export interface IndexItem {
  id: string;
  slug: string;
  relPath: string;
  url: string;
  title: string;
  seoTitle: string;
  excerpt: string;
  category: string;
  categorySlug: string;
  categoryUrl: string;
  tags: string[];
  author: string;
  authorRole: string;
  date: string;
  isoDate: string;
  modifiedDate: string;
  readingTime: string;
  image: string;
  imageAlt: string;
  imageCaption: string;
  imageCredit: string;
  breadcrumbTitle: string;
}

function formatDisplayDate(iso: string): string {
  const m = (iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return (iso || '').slice(0, 10);
}

function resolveAuthorRole(authorName: string): string {
  const raw = getSetting('AUTHORS_JSON');
  if (!raw) return 'Biên tập viên';
  try {
    const list = JSON.parse(raw) as Array<{ name?: string; role?: string }>;
    if (Array.isArray(list)) {
      const hit = list.find((x) => (x.name || '').trim().toLowerCase() === authorName.trim().toLowerCase());
      if (hit?.role) return hit.role.trim();
    }
  } catch {
    // ignore malformed authors json
  }
  return 'Biên tập viên';
}

function estimateReadingTime(blocksJson: string | undefined, excerpt: string | undefined): string {
  let text = excerpt || '';
  if (blocksJson) {
    try {
      const blocks = JSON.parse(blocksJson) as Array<Record<string, unknown>>;
      if (Array.isArray(blocks)) {
        for (const b of blocks) {
          if (typeof b.text === 'string') text += ' ' + b.text;
          if (typeof b.content === 'string') text += ' ' + b.content;
          if (Array.isArray(b.items)) text += ' ' + b.items.map(String).join(' ');
        }
      }
    } catch {
      // ignore
    }
  }
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const mins = Math.max(1, Math.round(words / 220));
  return `${mins} phút đọc`;
}

function parseTagsList(tags: string | undefined): string[] {
  return (tags || '')
    .split(/[,;|]/)
    .map((t) => t.trim())
    .filter(Boolean);
}

function renderTagPillsHtml(tags: string[], cls = 'pcms-tag'): string {
  if (!tags.length) return '';
  return tags
    .map((t) => `<span class="${cls}">${escapeHtml(t)}</span>`)
    .join(' ');
}

function renderBreadcrumbsHtml(item: IndexItem, siteName: string, archivePath: string): string {
  const cleanArchive = archivePath.startsWith('/') ? archivePath : `/${archivePath}`;
  const catLink = `${cleanArchive}?cat=${encodeURIComponent(item.category)}`;
  return [
    `<nav class="pcms-breadcrumbs" aria-label="Breadcrumb">`,
    `<a href="/">Trang chủ</a>`,
    `<span class="pcms-bc-sep" aria-hidden="true">/</span>`,
    `<a href="${escapeHtml(catLink)}">${escapeHtml(item.category)}</a>`,
    `<span class="pcms-bc-sep" aria-hidden="true">/</span>`,
    `<span class="pcms-bc-current" aria-current="page">${escapeHtml(item.breadcrumbTitle || item.title)}</span>`,
    `</nav>`
  ].join('');
}

function articleToIndexItem(a: ArticleRecord, site?: WebsiteRecord): IndexItem {
  const slug = slugify(a.slug || a.title || a.article_id);
  const category = a.category || 'Tin tức';
  const catSlug = slugify(category) || 'tin-tuc';
  const pattern = site?.route_pattern || '/news/{slug}';
  const relPath = `/${pattern.replace('{slug}', slug).replace('{category}', catSlug).replace(/^\/+|\/+$/g, '')}/`;
  const domain = (site?.domain || '').replace(/\/+$/, '');
  const iso = a.publication_date || a.date_added || new Date().toISOString();
  const modIso = a.modified_date || iso;
  const author = a.author || 'Ban Biên Tập';
  const tags = parseTagsList(a.tags);
  return {
    id: a.article_id,
    slug,
    relPath,
    url: domain ? `${domain}${relPath}` : relPath,
    title: a.title || a.article_id,
    seoTitle: a.seo_title || a.title || a.article_id,
    excerpt: a.excerpt || a.meta_description || '',
    category,
    categorySlug: catSlug,
    categoryUrl: `/tin-tuc/?cat=${encodeURIComponent(category)}`,
    tags,
    author,
    authorRole: resolveAuthorRole(author),
    date: formatDisplayDate(iso),
    isoDate: iso,
    modifiedDate: formatDisplayDate(modIso),
    readingTime: estimateReadingTime(a.blocks_json, a.excerpt),
    image: a.featured_image_path || a.original_image_url || 'https://placehold.co/800x450?text=PostCMS',
    imageAlt: a.image_alt || a.title || '',
    imageCaption: a.image_caption || '',
    imageCredit: a.image_credit || '',
    breadcrumbTitle: a.breadcrumb_title || a.title || a.article_id
  };
}

function createSampleIndexItems(): IndexItem[] {
  const sampleCats = ['Tin tức', 'Thị trường', 'Phân tích', 'Kiến thức'];
  return [1, 2, 3, 4, 5, 6].map((n) => {
    const cat = sampleCats[(n - 1) % sampleCats.length];
    return {
      id: `SAMPLE-0${n}`,
      slug: `bai-viet-mau-${n}`,
      relPath: `/bai-viet-mau-${n}/`,
      url: `/bai-viet-mau-${n}/`,
      title: `Tiêu đề bài viết mẫu số ${n} — Kiểm tra hiển thị Template chuẩn WP`,
      seoTitle: `SEO Title mẫu số ${n}`,
      excerpt: 'Đoạn tóm tắt ngắn mô phỏng nội dung bài viết hiển thị trong thẻ Card Grid trang chủ, trang Tin tức và mục Bài viết liên quan.',
      category: cat,
      categorySlug: slugify(cat) || 'tin-tuc',
      categoryUrl: `/tin-tuc/?cat=${encodeURIComponent(cat)}`,
      tags: ['Nổi bật', cat, 'Cập nhật 2026'],
      author: 'Ban Biên Tập',
      authorRole: 'Chuyên gia nội dung',
      date: '10/12/2026',
      isoDate: '2026-12-10T10:00:00.000Z',
      modifiedDate: '12/12/2026',
      readingTime: `${3 + (n % 4)} phút đọc`,
      image: `https://placehold.co/800x450/e2e8f0/1e293b?text=Sample+Post+${n}`,
      imageAlt: `Ảnh đại diện mẫu ${n}`,
      imageCaption: `Ảnh minh họa bài viết mẫu số ${n}`,
      imageCredit: 'Nguồn: PostCMS Media',
      breadcrumbTitle: `Bài viết mẫu số ${n}`
    };
  });
}

function renderCard(cardTpl: string, item: IndexItem): string {
  let rendered = cardTpl
    .replace(/\{\{CARD_ID\}\}/g, escapeHtml(item.id))
    .replace(/\{\{CARD_SLUG\}\}/g, escapeHtml(item.slug))
    .replace(/\{\{CARD_URL\}\}/g, escapeHtml(item.relPath))
    .replace(/\{\{CARD_FULL_URL\}\}/g, escapeHtml(item.url))
    .replace(/\{\{CARD_IMAGE\}\}/g, escapeHtml(item.image))
    .replace(/\{\{CARD_ALT\}\}/g, escapeHtml(item.imageAlt || item.title))
    .replace(/\{\{CARD_TITLE\}\}/g, escapeHtml(item.title))
    .replace(/\{\{CARD_EXCERPT\}\}/g, escapeHtml(item.excerpt))
    .replace(/\{\{CARD_DATE\}\}/g, escapeHtml(item.date))
    .replace(/\{\{CARD_DATE_ISO\}\}/g, escapeHtml(item.isoDate))
    .replace(/\{\{CARD_MODIFIED_DATE\}\}/g, escapeHtml(item.modifiedDate))
    .replace(/\{\{CARD_CATEGORY\}\}/g, escapeHtml(item.category))
    .replace(/\{\{CARD_CATEGORY_SLUG\}\}/g, escapeHtml(item.categorySlug))
    .replace(/\{\{CARD_CATEGORY_URL\}\}/g, escapeHtml(item.categoryUrl))
    .replace(/\{\{CARD_AUTHOR\}\}/g, escapeHtml(item.author))
    .replace(/\{\{CARD_AUTHOR_ROLE\}\}/g, escapeHtml(item.authorRole))
    .replace(/\{\{CARD_READING_TIME\}\}/g, escapeHtml(item.readingTime))
    .replace(/\{\{CARD_TAGS\}\}/g, renderTagPillsHtml(item.tags, 'pcms-card-tag'))
    .replace(/\{\{CARD_TAGS_TEXT\}\}/g, escapeHtml(item.tags.join(', ')));

  // Attach data-pcms-cat and data-pcms-tags on the first HTML element for reliable archive filtering
  if (!/\bdata-pcms-cat=/i.test(rendered)) {
    rendered = rendered.replace(
      /^(\s*<[a-zA-Z][a-zA-Z0-9-]*)([^>]*>)/,
      `$1 data-pcms-cat="${escapeHtml(item.category)}" data-pcms-tags="${escapeHtml(item.tags.join(','))}"$2`
    );
  }
  return rendered;
}

const POST_POLISH_SNIPPET = `<style id="pcms-brand-typography">
.pcms-post-shell, .pcms-post-lux, .pcms-post-classic, .pcms-post-compact {
  box-sizing: border-box;
  width: 100%;
  overflow-wrap: break-word;
  word-break: break-word;
}
.pcms-post-shell, .pcms-post-lux, .pcms-post-classic, .pcms-post-compact,
.pcms-article-body, .pcms-article-body p, .pcms-article-body li, .pcms-article-body blockquote,
.pcms-card-mag, .pcms-card-lux, .pcms-card-list, .pcms-card-compact {
  font-family: var(--pcms-body-font, var(--e-global-typography-text-font-family, var(--bde-body-font-family, var(--wp--preset--font-family--body, inherit)))) !important;
}
.pcms-post-shell h1, .pcms-post-shell h2, .pcms-post-shell h3, .pcms-post-shell h4,
.pcms-post-lux h1, .pcms-post-lux h2, .pcms-post-lux h3, .pcms-post-lux h4,
.pcms-post-classic h1, .pcms-post-classic h2, .pcms-post-classic h3, .pcms-post-classic h4,
.pcms-post-compact h1, .pcms-post-compact h2, .pcms-post-compact h3, .pcms-post-compact h4,
.pcms-article-body h2, .pcms-article-body h3, .pcms-article-body h4,
.pcms-card-mag h3, .pcms-card-lux h3, .pcms-card-list h3, .pcms-card-compact h3 {
  font-family: var(--pcms-heading-font, var(--e-global-typography-primary-font-family, var(--bde-heading-font-family, var(--wp--preset--font-family--heading, var(--pcms-body-font, inherit))))) !important;
}
.pcms-article-body {
  font-size: clamp(15px, 0.4vw + 14px, 17px);
  line-height: 1.8;
  color: inherit;
}
.pcms-article-body p {
  margin: 0 0 1.15em;
}
.pcms-article-body h2 {
  font-size: clamp(20px, 1.8vw + 14px, 26px);
  line-height: 1.32;
  font-weight: 700;
  margin: 1.65em 0 0.65em;
}
.pcms-article-body h3 {
  font-size: clamp(17.5px, 1.2vw + 13px, 21px);
  line-height: 1.38;
  font-weight: 700;
  margin: 1.4em 0 0.55em;
}
.pcms-article-body figure {
  margin: 1.6em 0;
  text-align: center;
}
.pcms-article-body img,
.pcms-post-shell figure img,
.pcms-post-lux figure img,
.pcms-post-classic figure img,
.pcms-post-compact figure img {
  max-width: 100% !important;
  height: auto !important;
  border-radius: 10px;
  display: block;
  margin-left: auto;
  margin-right: auto;
}
.pcms-article-body img[src$=".svg"],
.pcms-article-body img.emoji {
  max-width: 24px !important;
  max-height: 24px !important;
  width: 20px !important;
  height: 20px !important;
  display: inline-block !important;
  vertical-align: middle;
  border-radius: 0 !important;
  margin: 0 4px !important;
}
.pcms-article-body figcaption {
  margin-top: 8px;
  font-size: 13px;
  line-height: 1.5;
  opacity: 0.72;
  font-style: italic;
}
.pcms-article-body ul, .pcms-article-body ol {
  margin: 0 0 1.2em;
  padding-left: 1.45em;
}
.pcms-article-body li {
  margin-bottom: 0.45em;
}
.pcms-article-body blockquote {
  margin: 1.4em 0;
  padding: 12px 18px;
  border-left: 4px solid var(--e-global-color-primary, var(--wp--preset--color--primary, #2563eb));
  background: rgba(15, 23, 42, 0.04);
  border-radius: 0 8px 8px 0;
  font-style: italic;
}
.pcms-article-body table {
  display: block;
  width: 100%;
  max-width: 100%;
  overflow-x: auto;
  border-collapse: collapse;
  margin: 1.4em 0;
}
.pcms-article-body th, .pcms-article-body td {
  border: 1px solid rgba(0, 0, 0, 0.12);
  padding: 8px 12px;
  text-align: left;
}
@media (max-width: 1024px) {
  .pcms-post-shell, .pcms-post-lux, .pcms-post-classic, .pcms-post-compact {
    padding-left: 18px !important;
    padding-right: 18px !important;
  }
}
@media (max-width: 640px) {
  .pcms-post-shell, .pcms-post-lux, .pcms-post-classic, .pcms-post-compact {
    margin-top: 16px !important;
    margin-bottom: 28px !important;
    padding-left: 14px !important;
    padding-right: 14px !important;
  }
  .pcms-post-shell h1, .pcms-post-lux h1, .pcms-post-classic h1, .pcms-post-compact h1 {
    font-size: 24px !important;
    line-height: 1.28 !important;
  }
  .pcms-article-body {
    font-size: 15.5px;
    line-height: 1.75;
  }
  .pcms-article-body figure {
    margin: 1.2em 0;
  }
  .pcms-card-list > a {
    grid-template-columns: 1fr !important;
    gap: 12px !important;
  }
}
</style>
<script id="pcms-brand-typography-js">
(function(){
  function isGeneric(ff){
    if(!ff)return true;
    var low=ff.toLowerCase().replace(/["']/g,'').trim();
    return low===''||low==='times new roman'||low==='times'||low==='serif'||low==='sans-serif'||low==='system-ui'||low.indexOf('-apple-system')===0;
  }
  function pickFont(selectors){
    for(var i=0;i<selectors.length;i++){
      var el=document.querySelector(selectors[i]);
      if(!el)continue;
      var ff=getComputedStyle(el).fontFamily;
      if(!isGeneric(ff))return ff;
    }
    return '';
  }
  function parseAlpha(bg){
    if(!bg||bg==='transparent')return 0;
    var m=bg.match(/rgba?\\(\\s*(\\d+)\\s*,\\s*(\\d+)\\s*,\\s*(\\d+)(?:\\s*,\\s*([\\d.]+))?\\s*\\)/i);
    if(!m)return 1;
    return m[4]!==undefined?parseFloat(m[4]):1;
  }
  function isLightColor(color){
    var m=(color||'').match(/rgba?\\(\\s*(\\d+)\\s*,\\s*(\\d+)\\s*,\\s*(\\d+)/i);
    if(!m)return false;
    var lum=(0.299*+m[1]+0.587*+m[2]+0.114*+m[3])/255;
    return lum>0.65;
  }
  function ensureSolidHeaderOnTop(){
    var hdr=document.querySelector('header.bde-header-builder, [data-elementor-type="header"], header');
    if(!hdr)return;
    var hasOverlay=hdr.classList.contains('bde-header-builder--overlay')||hdr.classList.contains('header-transparent');
    var bgAlpha=parseAlpha(getComputedStyle(hdr).backgroundColor);
    var inner=hdr.querySelector('.bde-header-builder__container, .elementor-section, .e-con');
    var innerAlpha=inner?parseAlpha(getComputedStyle(inner).backgroundColor):0;
    // Only act if header is actually transparent/overlay on-top; otherwise leave untouched
    if(!hasOverlay && bgAlpha>=0.08 && innerAlpha>=0.08)return;
    if(!hasOverlay && (bgAlpha>=0.08 || innerAlpha>=0.08))return;

    var lockClasses=function(){
      if(hdr.classList.contains('bde-header-builder--overlay'))hdr.classList.remove('bde-header-builder--overlay');
      if(hdr.classList.contains('header-transparent'))hdr.classList.remove('header-transparent');
      if(hdr.classList.contains('bde-header-builder')){
        if(!hdr.classList.contains('bde-header-builder--sticky-styles'))hdr.classList.add('bde-header-builder--sticky-styles');
        if(!hdr.classList.contains('bde-header-builder--sticky-scroll-slide'))hdr.classList.add('bde-header-builder--sticky-scroll-slide');
      }
      if(!hdr.classList.contains('is-scrolled'))hdr.classList.add('is-scrolled');
      if(hdr.classList.contains('elementor-sticky')&&!hdr.classList.contains('elementor-sticky--effects')){
        hdr.classList.add('elementor-sticky--effects');
      }
    };
    lockClasses();

    // Re-check if CSS scrolled class gave it a solid background; if still transparent, inherit site footer/primary solid bg
    setTimeout(function(){
      var a1=parseAlpha(getComputedStyle(hdr).backgroundColor);
      var a2=inner?parseAlpha(getComputedStyle(inner).backgroundColor):0;
      if(a1<0.08 && a2<0.08){
        var footer=document.querySelector('footer, [data-elementor-type="footer"]');
        var fBg=footer?getComputedStyle(footer).backgroundColor:'';
        var linkEl=hdr.querySelector('a');
        var lightText=linkEl?isLightColor(getComputedStyle(linkEl).color):false;
        var fallbackBg=(parseAlpha(fBg)>=0.5)?fBg:(lightText?'#0f172a':'#ffffff');
        hdr.style.setProperty('background-color',fallbackBg,'important');
        hdr.style.setProperty('box-shadow','0 2px 12px rgba(0,0,0,0.08)','important');
      }
    },60);

    // Keep scrolled/non-ontop state locked if theme scroll handler removes it at scrollY === 0
    if(!hdr.dataset.pcmsHeaderLocked){
      hdr.dataset.pcmsHeaderLocked='1';
      var obs=new MutationObserver(function(){lockClasses();});
      obs.observe(hdr,{attributes:true,attributeFilter:['class']});
      window.addEventListener('scroll',lockClasses,{passive:true});
    }
  }
  function syncFonts(){
    var bodyFont=pickFont(['header a','header nav','footer p','footer a','[data-elementor-type="header"] a','[data-elementor-type="footer"] p','.elementor-widget-text-editor','body']);
    var headFont=pickFont(['[data-elementor-type="header"] .elementor-heading-title','footer h2','footer h3','header h1','header h2','header a','body']);
    if(bodyFont)document.documentElement.style.setProperty('--pcms-body-font',bodyFont);
    if(headFont||bodyFont)document.documentElement.style.setProperty('--pcms-heading-font',headFont||bodyFont);
  }
  function runAll(){syncFonts();ensureSolidHeaderOnTop();}
  if(document.readyState==='loading'){document.addEventListener('DOMContentLoaded',runAll);}else{runAll();}
  window.addEventListener('load',runAll);
})();
</script>`;

/**
 * Guards inline date-formatter scripts (e.g. Elementor `.elementor-post-date` calling `new Date(el.textContent.trim())`)
 * that already ran during static capture and would otherwise overwrite Vietnamese dates with `Tháng NaN, NaN`.
 */
function sanitizeStaticDateScripts(html: string): string {
  return html.replace(
    /(const|let|var)\s+(\w+)\s*=\s*new\s+Date\s*\(\s*el\.textContent\.trim\(\)\s*\)\s*;/g,
    '$1 $2 = new Date(el.textContent.trim()); if (isNaN($2.getTime())) return;'
  );
}

/**
 * Cleans homepage-only inline scripts (BreakdanceEntrance, BreakdanceSwiper, unguarded checkOverlap,
 * broken extensionless proxy <script src="/xxx/">, and double-run Vietnamese date scripts)
 * from child post pages so console stays 100% clean while preserving header menus and footer forms.
 */
function sanitizePostPageScripts(html: string): string {
  let out = sanitizeStaticDateScripts(html);

  // 1. Remove BreakdanceEntrance / BreakdanceSwiper init scripts targeting homepage elements not present in this post
  out = out.replace(/<script\b[^>]*>([\s\S]*?)<\/script>/gi, (full, body: string) => {
    if (/new\s+BreakdanceEntrance\s*\(/i.test(body)) {
      const selM = body.match(/['"]\.breakdance\s+\.([a-z0-9_-]+)['"]/i);
      if (!selM || !out.includes(selM[1])) return '';
    }
    if (/BreakdanceSwiper\s*\(\)\s*\.update\s*\(/i.test(body)) {
      const idM = body.match(/id\s*:\s*['"]([a-z0-9_-]+)['"]/i);
      if (!idM || !out.includes(idM[1])) return '';
    }
    return full;
  });

  // 2. Guard homepage-only `checkOverlap()` without breaking the footer form handler in the same script
  out = out.replace(
    /function\s+checkOverlap\s*\(\s*\)\s*\{/g,
    'function checkOverlap() { if (typeof banner === "undefined" || !banner || typeof bar === "undefined" || !bar) return;'
  );

  // 3. Remove broken internal extensionless proxy <script src="/xxx/"> (e.g. server-side GTM /sdo8/ saved as HTML)
  out = out.replace(/<script\b[^>]*\bsrc=["']\/[^"']*\/["'][^>]*>\s*<\/script>/gi, '');

  // 4. Remove dead WordPress comment forms pointing to wp-comments-post.php (non-functional on static sites)
  out = out.replace(/<div\b[^>]*\bid=["']respond["'][^>]*class=["'][^"']*comment-respond[^"']*["'][^>]*>[\s\S]*?<\/form>\s*<\/div>/gi, '');

  return out;
}

function injectBrandTypographySync(html: string): string {
  const cleaned = sanitizePostPageScripts(html);
  if (cleaned.includes('id="pcms-brand-typography"')) return cleaned;
  if (/<\/body>/i.test(cleaned)) {
    return cleaned.replace(/<\/body>/i, `${POST_POLISH_SNIPPET}\n</body>`);
  }
  return `${cleaned}\n${POST_POLISH_SNIPPET}`;
}

function renderPostHtml(
  postTpl: string,
  data: {
    seoHead: string;
    item: IndexItem;
    contentHtml: string;
    relatedHtml: string;
    siteName: string;
    siteUrl: string;
    archivePath: string;
  }
): string {
  const it = data.item;
  const catUrl = `${data.archivePath.replace(/\/+$/, '')}/?cat=${encodeURIComponent(it.category)}`;
  const breadcrumbsHtml = renderBreadcrumbsHtml(it, data.siteName, data.archivePath);
  const tagsHtml = renderTagPillsHtml(it.tags, 'pcms-post-tag');
  const rendered = postTpl
    .replace(/\{\{SEO_HEAD\}\}/g, data.seoHead)
    .replace(/\{\{POST_ID\}\}/g, escapeHtml(it.id))
    .replace(/\{\{POST_SLUG\}\}/g, escapeHtml(it.slug))
    .replace(/\{\{POST_URL\}\}/g, escapeHtml(it.url))
    .replace(/\{\{POST_TITLE\}\}/g, escapeHtml(it.title))
    .replace(/\{\{POST_EXCERPT\}\}/g, escapeHtml(it.excerpt))
    .replace(/\{\{POST_CATEGORY\}\}/g, escapeHtml(it.category))
    .replace(/\{\{POST_CATEGORY_SLUG\}\}/g, escapeHtml(it.categorySlug))
    .replace(/\{\{POST_CATEGORY_URL\}\}/g, escapeHtml(catUrl))
    .replace(/\{\{POST_TAGS\}\}/g, tagsHtml)
    .replace(/\{\{POST_AUTHOR\}\}/g, escapeHtml(it.author))
    .replace(/\{\{POST_AUTHOR_ROLE\}\}/g, escapeHtml(it.authorRole))
    .replace(/\{\{POST_DATE\}\}/g, escapeHtml(it.date))
    .replace(/\{\{POST_DATE_ISO\}\}/g, escapeHtml(it.isoDate))
    .replace(/\{\{POST_MODIFIED_DATE\}\}/g, escapeHtml(it.modifiedDate))
    .replace(/\{\{POST_READING_TIME\}\}/g, escapeHtml(it.readingTime))
    .replace(/\{\{POST_IMAGE\}\}/g, escapeHtml(it.image))
    .replace(/\{\{POST_IMAGE_ALT\}\}/g, escapeHtml(it.imageAlt || it.title))
    .replace(/\{\{POST_IMAGE_CAPTION\}\}/g, escapeHtml(it.imageCaption))
    .replace(/\{\{POST_IMAGE_CREDIT\}\}/g, escapeHtml(it.imageCredit))
    .replace(/\{\{POST_BREADCRUMBS\}\}/g, breadcrumbsHtml)
    .replace(/\{\{POST_CONTENT\}\}/g, data.contentHtml)
    .replace(/\{\{RELATED_POSTS\}\}/g, data.relatedHtml)
    .replace(/\{\{SITE_NAME\}\}/g, escapeHtml(data.siteName))
    .replace(/\{\{SITE_URL\}\}/g, escapeHtml(data.siteUrl))
    .replace(/\{\{ARCHIVE_URL\}\}/g, escapeHtml(data.archivePath));
  return injectBrandTypographySync(rendered);
}

function renderBlocksHtml(blocks: Array<Record<string, unknown>>): string {
  return blocks
    .map((b) => {
      const type = String(b.type || 'paragraph');
      const bodyText = String(b.text ?? b.content ?? '');
      if (type === 'heading') {
        const lvl = Math.min(6, Math.max(2, Number(b.level) || 2));
        return `<h${lvl}>${escapeHtml(bodyText)}</h${lvl}>`;
      }
      if (type === 'image') {
        const src = String(b.src || '');
        const alt = String(b.alt || '').trim();
        // Skip standalone WordPress emoji SVG blocks (e.g. /media/ART-0046/10.svg with alt="📞" or "🌐")
        if (
          /s\.w\.org\/images\/core\/emoji|twemoji/i.test(src) ||
          (/\.svg(?:[?#]|$)/i.test(src) && Array.from(alt).length <= 3 && !b.caption)
        ) {
          return '';
        }
        const cap = b.caption ? `<figcaption>${escapeHtml(String(b.caption))}</figcaption>` : '';
        return `<figure><img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" loading="lazy" />${cap}</figure>`;
      }
      if (type === 'list' && Array.isArray(b.items)) {
        const tag = b.style === 'ordered' ? 'ol' : 'ul';
        return `<${tag}>${b.items.map((x) => `<li>${escapeHtml(String(x))}</li>`).join('')}</${tag}>`;
      }
      if (type === 'video' || type === 'embed') {
        const videoUrl = String(b.url ?? b.src ?? bodyText ?? '').trim();
        if (!videoUrl) return '';
        return `<p class="pcms-video-link"><a href="${escapeHtml(videoUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(videoUrl)}</a></p>`;
      }
      if (type === 'quote') {
        return `<blockquote><p>${escapeHtml(bodyText)}</p></blockquote>`;
      }
      if (type === 'separator') return '<hr />';
      // Auto-linkify YouTube URLs inside paragraph text while preserving the exact original link
      const ytParagraphRe = /(https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/[^\s<]+|youtu\.be\/[^\s<]+))/gi;
      if (ytParagraphRe.test(bodyText)) {
        const parts = bodyText.split(/(https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/[^\s<]+|youtu\.be\/[^\s<]+))/gi);
        const linked = parts
          .map((part) =>
            /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/|youtu\.be\/)/i.test(part)
              ? `<a href="${escapeHtml(part)}" target="_blank" rel="noopener noreferrer">${escapeHtml(part)}</a>`
              : escapeHtml(part)
          )
          .join('');
        return `<p>${linked}</p>`;
      }
      return `<p>${escapeHtml(bodyText)}</p>`;
    })
    .join('\n');
}

function buildSeoHeadForLocalBuild(universal: ReturnType<typeof buildUniversalJson>, site: WebsiteRecord, url: string): string {
  const siteName = site.website_name || site.website_id;
  const title = universal.seo.title || universal.content.title;
  const desc = universal.seo.description || universal.content.excerpt;
  const canonical = universal.seo.canonical || url;

  // Derive authoritative origin for resolving relative image paths (/media/..., /wp-content/...) to absolute https:// URLs
  let siteOrigin = '';
  for (const candidate of [canonical, site.domain, site.bunny_storage_zone ? `https://${site.bunny_storage_zone}.b-cdn.net` : '']) {
    if (!candidate) continue;
    try {
      siteOrigin = new URL(candidate.startsWith('http') ? candidate : `https://${candidate}`).origin;
      break;
    } catch {
      // try next
    }
  }
  const toAbsUrl = (raw: string): string => {
    const v = (raw || '').trim();
    if (!v) return '';
    if (/^https?:\/\//i.test(v)) return v;
    if (v.startsWith('//')) return `https:${v}`;
    if (siteOrigin) return `${siteOrigin}${v.startsWith('/') ? v : `/${v}`}`;
    return v;
  };

  const ogImg = toAbsUrl(String(universal.seo.openGraph.image || universal.media.featuredImage.src || ''));
  const ogImgAlt = String(universal.media.featuredImage.alt || title);
  const ogImgWidth = Number(universal.media.featuredImage.width || 0);
  const ogImgHeight = Number(universal.media.featuredImage.height || 0);
  const authorName = String(universal.content.author.name || 'Ban Biên Tập');
  const categoryName = String(universal.content.category?.name || 'Tin tức');
  const categorySlug = String(universal.content.category?.slug || 'tin-tuc');
  const publishedAt = String(universal.publication.publishedAt || universal.createdAt || '');
  const modifiedAt = String(universal.publication.modifiedAt || universal.updatedAt || publishedAt || '');
  const tags = (universal.content.tags || []).map((t) => String(t.name || '').trim()).filter(Boolean);

  // Robots directives (supports Google Discover large image preview)
  const robotsObj = universal.seo.robots;
  const robotsDirectives = [
    robotsObj?.index === false ? 'noindex' : 'index',
    robotsObj?.follow === false ? 'nofollow' : 'follow',
    `max-image-preview:${robotsObj?.maxImagePreview || 'large'}`,
    'max-snippet:-1',
    'max-video-preview:-1'
  ].join(', ');

  // Structured Data: NewsArticle + BreadcrumbList (@graph)
  const articleSchema = {
    '@type': universal.seo.schema.articleType || 'NewsArticle',
    headline: universal.content.title,
    description: desc,
    image: ogImg ? [ogImg] : undefined,
    datePublished: publishedAt,
    dateModified: modifiedAt,
    inLanguage: 'vi-VN',
    articleSection: categoryName,
    keywords: tags.length > 0 ? tags.join(', ') : universal.seo.focusKeyphrase || undefined,
    author: { '@type': 'Person', name: authorName },
    publisher: { '@type': 'Organization', name: siteName },
    mainEntityOfPage: { '@type': 'WebPage', '@id': canonical }
  };

  const breadcrumbSchema = {
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Trang chủ',
        item: siteOrigin ? `${siteOrigin}/` : '/'
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: categoryName,
        item: siteOrigin ? `${siteOrigin}/${categorySlug}/` : `/${categorySlug}/`
      },
      {
        '@type': 'ListItem',
        position: 3,
        name: universal.seo.breadcrumbsTitle || universal.content.title,
        item: canonical
      }
    ]
  };

  const ldGraph = {
    '@context': 'https://schema.org',
    '@graph': [articleSchema, breadcrumbSchema]
  };

  const ogTags = [
    `<meta property="og:locale" content="vi_VN" />`,
    `<meta property="og:type" content="article" />`,
    `<meta property="og:site_name" content="${escapeHtml(siteName)}" />`,
    `<meta property="og:url" content="${escapeHtml(canonical)}" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(desc)}" />`,
    ogImg ? `<meta property="og:image" content="${escapeHtml(ogImg)}" />` : '',
    ogImg && ogImg.startsWith('https://') ? `<meta property="og:image:secure_url" content="${escapeHtml(ogImg)}" />` : '',
    ogImg ? `<meta property="og:image:alt" content="${escapeHtml(ogImgAlt)}" />` : '',
    ogImg && ogImgWidth > 0 ? `<meta property="og:image:width" content="${ogImgWidth}" />` : '',
    ogImg && ogImgHeight > 0 ? `<meta property="og:image:height" content="${ogImgHeight}" />` : '',
    // Article metadata for Facebook & LinkedIn
    publishedAt ? `<meta property="article:published_time" content="${escapeHtml(publishedAt)}" />` : '',
    modifiedAt ? `<meta property="article:modified_time" content="${escapeHtml(modifiedAt)}" />` : '',
    `<meta property="article:author" content="${escapeHtml(authorName)}" />`,
    `<meta property="article:section" content="${escapeHtml(categoryName)}" />`,
    ...tags.slice(0, 8).map((tag) => `<meta property="article:tag" content="${escapeHtml(tag)}" />`)
  ];

  const twitterTags = [
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:url" content="${escapeHtml(canonical)}" />`,
    `<meta name="twitter:title" content="${escapeHtml(title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(desc)}" />`,
    ogImg ? `<meta name="twitter:image" content="${escapeHtml(ogImg)}" />` : '',
    ogImg ? `<meta name="twitter:image:alt" content="${escapeHtml(ogImgAlt)}" />` : '',
    `<meta name="twitter:label1" content="Tác giả" />`,
    `<meta name="twitter:data1" content="${escapeHtml(authorName)}" />`,
    `<meta name="twitter:label2" content="Chuyên mục" />`,
    `<meta name="twitter:data2" content="${escapeHtml(categoryName)}" />`
  ];

  return [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(desc)}" />`,
    `<meta name="robots" content="${escapeHtml(robotsDirectives)}" />`,
    `<meta name="author" content="${escapeHtml(authorName)}" />`,
    `<link rel="canonical" href="${escapeHtml(canonical)}" />`,
    ...ogTags,
    ...twitterTags,
    `<script type="application/ld+json">${JSON.stringify(ldGraph).replace(/</g, '\\u003c')}</script>`
  ]
    .filter(Boolean)
    .join('\n  ');
}

function buildDomClassDigest(rawHtml: string): string {
  if (!rawHtml) return '(empty)';
  const bodyM = rawHtml.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  const body = (bodyM ? bodyM[1] : rawHtml)
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');

  const counts = new Map<string, { count: number; sample: string }>();
  const re = /<(div|article|section|main)\b[^>]*\bclass=["']([^"']+)["'][^>]*>([\s\S]{0,180})/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) !== null) {
    const tag = m[1].toLowerCase();
    const classes = m[2].trim().split(/\s+/).slice(0, 6).join('.');
    const key = `${tag}.${classes}`;
    const text = m[3].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    const prev = counts.get(key);
    if (prev) {
      prev.count++;
    } else {
      counts.set(key, { count: 1, sample: text });
    }
  }
  return Array.from(counts.entries())
    .slice(0, 70)
    .map(([k, v]) => `[x${v.count}] ${k} => "${v.sample}"`)
    .join('\n');
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractPostTemplateFromHtml(rawHtml: string, aiHint?: AiStructureMap) {
  let html = rawHtml;
  const notes: string[] = [];

  // 1. Replace SEO tags in <head> with {{SEO_HEAD}}
  html = html
    .replace(/<title[^>]*>[\s\S]*?<\/title>/i, '{{SEO_HEAD}}')
    .replace(/<meta[^>]+name=["']description["'][^>]*>/gi, '')
    .replace(/<link[^>]+rel=["']canonical["'][^>]*>/gi, '')
    .replace(/<meta[^>]+property=["']og:[^"']+["'][^>]*>/gi, '')
    .replace(/<meta[^>]+name=["']twitter:[^"']+["'][^>]*>/gi, '')
    .replace(/<script[^>]+type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi, '');
  if (!html.includes('{{SEO_HEAD}}')) {
    html = html.replace(/<\/head>/i, '  {{SEO_HEAD}}\n</head>');
  }

  // 2. Replace main <h1> inner text with {{POST_TITLE}} (StaticPress data-postcms-title first)
  if (/<h1\b[^>]*data-postcms-title=["']1["'][^>]*>[\s\S]*?<\/h1>/i.test(html)) {
    html = html.replace(/(<h1\b[^>]*data-postcms-title=["']1["'][^>]*>)[\s\S]*?(<\/h1>)/i, '$1{{POST_TITLE}}$2');
    notes.push('data-postcms-title → {{POST_TITLE}}');
  } else if (/<h1\b[^>]*>[\s\S]*?<\/h1>/i.test(html)) {
    html = html.replace(/(<h1\b[^>]*>)[\s\S]*?(<\/h1>)/i, '$1{{POST_TITLE}}$2');
    notes.push('H1 → {{POST_TITLE}}');
  }

  // 3. Detect multi-builder post content container (StaticPress data-postcms-content -> AI-detected class -> heuristics)
  const contentSelectors: RegExp[] = [
    /<(?:div|article|section|main)\b[^>]+data-postcms-content=["']1["'][^>]*>/i
  ];
  if (aiHint?.postContentClass) {
    contentSelectors.push(
      new RegExp(`<(?:div|article|section|main)\\b[^>]+class=["'][^"']*\\b${escapeRegExp(aiHint.postContentClass)}\\b[^"']*["'][^>]*>`, 'i')
    );
  }
  contentSelectors.push(
    /<div[^>]+class=["'][^"']*elementor-widget-theme-post-content[^"']*["'][^>]*>/i,
    /<div[^>]+class=["'][^"']*(?:et_pb_post_content|brxe-post-content|entry-content|post-content|article-content|article-body|single-post-content)[^"']*["'][^>]*>/i
  );
  let replacedContent = false;
  for (const re of contentSelectors) {
    const span = findBalancedSpan(html, re);
    if (span) {
      const openEnd = html.indexOf('>', span.start) + 1;
      const closeStart = html.lastIndexOf('</', span.end);
      if (openEnd > span.start && closeStart > openEnd) {
        html = `${html.slice(0, openEnd)}\n{{POST_CONTENT}}\n${html.slice(closeStart)}`;
        replacedContent = true;
        notes.push('Content → {{POST_CONTENT}}');
        break;
      }
    }
  }
  if (!replacedContent) {
    notes.push('Chưa nhận diện tự động vùng Content (hãy đặt {{POST_CONTENT}} thủ công)');
  }

  // 4. Detect Related Posts grid inside post page
  const relGrid = extractGridFromHtml(html, '{{RELATED_POSTS}}', aiHint?.relatedCardClass || aiHint?.homeCardClass);
  if (relGrid.cardHtml) {
    html = relGrid.templateHtml;
    notes.push(`Related Posts (${relGrid.cardCount} cards) → {{RELATED_POSTS}}`);
  }

  return { templateHtml: html, relatedCardHtml: relGrid.cardHtml, replacedContent, summary: notes.join(' · ') };
}

function extractGridFromHtml(
  rawHtml: string,
  placeholder: string,
  aiCardClass?: string
): { templateHtml: string; cardHtml: string; cardCount: number } {
  // Strategy 1: Multi-builder card items (StaticPress data-postcms-card -> AI-detected class -> Elementor/Flatsome/Divi/WPBakery/Bricks)
  const divCardRegexes: RegExp[] = [
    /<(?:div|article|li)\b[^>]*\bdata-postcms-card=["']1["'][^>]*>/gi
  ];
  if (aiCardClass) {
    divCardRegexes.push(
      new RegExp(`<(?:div|article|li)\\b[^>]*\\bclass=["'][^"']*\\b${escapeRegExp(aiCardClass)}\\b[^"']*["'][^>]*>`, 'gi')
    );
  }
  divCardRegexes.push(
    /<div\b[^>]*\bclass=["'][^"']*\be-loop-item\b[^"']*["'][^>]*>/gi,
    /<div\b[^>]*\bdata-elementor-type=["']loop-item["'][^>]*>/gi,
    /<div\b[^>]*\bclass=["'][^"']*\b(?:post-item|et_pb_post|vc_grid-item|brxe-post)\b[^"']*["'][^>]*>/gi
  );

  for (const re of divCardRegexes) {
    const items = findAllBalancedSpans(rawHtml, re);
    const group = pickBestAdjacentGroup(items, 400);
    if (group.length >= 2) {
      const first = group[0];
      const last = group[group.length - 1];
      // Prefer a non-duplicate slide as the clean card template (Swiper clones have swiper-slide-duplicate)
      const cleanCard = group.find((g) => !/swiper-slide-duplicate/i.test(g.html)) || first;
      let cardHtml = cleanCard.html
        .replace(/\s*swiper-slide-(?:active|next|prev|duplicate(?:-active|-next|-prev)?)/gi, '')
        .replace(/\s+aria-hidden=["']true["']/gi, '')
        .replace(/\s+inert(?:=["'][^"']*["'])?/gi, '');
      const cardTpl = templatizeSingleCard(cardHtml);
      let updated = `${rawHtml.slice(0, first.start)}\n${placeholder}\n${rawHtml.slice(last.end)}`;
      // Reset frozen Swiper transform on swiper-wrapper so carousel starts cleanly at slide 0
      updated = updated.replace(
        /(<div\b[^>]*\bclass=["'][^"']*swiper-wrapper[^"']*["'][^>]*\bstyle=["'])[^"']*transform:[^"']*(["'])/i,
        '$1$2'
      );
      return { templateHtml: updated, cardHtml: cardTpl, cardCount: group.length };
    }
  }

  // Strategy 2: Standard <article> cards (Elementor Posts widget, Astra, Kadence, GeneratePress, WP Query Loop)
  const articleRe = /<article\b[^>]*>[\s\S]*?<\/article>/gi;
  const matches: Array<{ start: number; end: number; html: string }> = [];
  let m: RegExpExecArray | null;
  while ((m = articleRe.exec(rawHtml)) !== null) {
    if (m[0].length < 12000 && /<a\b/i.test(m[0]) && (/<img\b/i.test(m[0]) || /<h[2-5]\b/i.test(m[0]))) {
      matches.push({ start: m.index, end: m.index + m[0].length, html: m[0] });
    }
  }

  const bestGroup = pickBestAdjacentGroup(matches, 300);
  if (bestGroup.length >= 2) {
    const first = bestGroup[0];
    const last = bestGroup[bestGroup.length - 1];
    const cardTpl = templatizeSingleCard(first.html);
    const updated = `${rawHtml.slice(0, first.start)}\n${placeholder}\n${rawHtml.slice(last.end)}`;
    return { templateHtml: updated, cardHtml: cardTpl, cardCount: bestGroup.length };
  }

  return { templateHtml: rawHtml, cardHtml: '', cardCount: 0 };
}

function findAllBalancedSpans(html: string, startRegex: RegExp): Array<{ start: number; end: number; html: string }> {
  const results: Array<{ start: number; end: number; html: string }> = [];
  const re = new RegExp(startRegex.source, 'gi');
  let m: RegExpExecArray | null;
  let lastEnd = 0;
  while ((m = re.exec(html)) !== null) {
    if (m.index < lastEnd) continue;
    const tagM = m[0].match(/^<([a-z0-9]+)/i);
    if (!tagM) continue;
    const tag = tagM[1].toLowerCase();
    const scanRe = new RegExp(`<\\/?${tag}\\b[^>]*>`, 'gi');
    scanRe.lastIndex = m.index;
    let depth = 0;
    let hit: RegExpExecArray | null;
    while ((hit = scanRe.exec(html)) !== null) {
      if (hit[0].startsWith('</')) {
        depth--;
        if (depth <= 0) {
          const end = scanRe.lastIndex;
          const slice = html.slice(m.index, end);
          if (slice.length < 25000) {
            results.push({ start: m.index, end, html: slice });
            lastEnd = end;
          }
          break;
        }
      } else if (!hit[0].endsWith('/>')) {
        depth++;
      }
    }
  }
  return results;
}

function pickBestAdjacentGroup<T extends { start: number; end: number }>(items: T[], maxGap: number): T[] {
  if (items.length < 2) return [];
  let best: T[] = [];
  let current: T[] = [items[0]];
  for (let i = 1; i < items.length; i++) {
    if (items[i].start - items[i - 1].end <= maxGap) {
      current.push(items[i]);
    } else {
      if (current.length > best.length) best = current;
      current = [items[i]];
    }
  }
  if (current.length > best.length) best = current;
  return best;
}

function looksLikeDateText(raw: string): boolean {
  const txt = raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!txt || txt.length > 36) return false;
  return (
    /^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(txt) ||
    /^\d{4}[./-]\d{1,2}[./-]\d{1,2}$/.test(txt) ||
    /^\d{1,2}[.\s/-]+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[.,\s/-]+\d{2,4}$/i.test(txt) ||
    /^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2},?\s+\d{2,4}$/i.test(txt) ||
    /^th[aá]ng\s+\d{1,2}[,/\s]+\d{2,4}$/i.test(txt)
  );
}

function templatizeSingleCard(cardHtml: string): string {
  let c = cardHtml;
  // Replace category tag links (rel="tag" or href*="category/") with {{CARD_CATEGORY}} first
  c = c.replace(/(<a\b[^>]*\b(?:rel=["']tag["']|href=["'][^"']*category\/[^"']*["'])[^>]*>)([\s\S]*?)(<\/a>)/gi, '$1{{CARD_CATEGORY}}$3');
  // Replace post links (non-category <a>) with {{CARD_URL}}
  c = c.replace(/(<a\b(?![^>]*\brel=["']tag["'])(?![^>]*category\/)[^>]*\bhref=["'])([^"']+)(["'])/gi, '$1{{CARD_URL}}$3');
  // Replace image src/alt and strip srcset
  c = c.replace(/(<img\b[^>]*\bsrc=["'])([^"']+)(["'])/i, '$1{{CARD_IMAGE}}$3');
  c = c.replace(/\bsrcset=["'][^"']*["']/gi, '');
  c = c.replace(/(<img\b[^>]*\balt=["'])([^"']*)(["'])/i, '$1{{CARD_ALT}}$3');
  // Replace main post heading (h2/h3/h4 that is NOT a category tag) with {{CARD_TITLE}}
  c = c.replace(
    /(<h[2-4]\b[^>]*>(?:\s*<a\b(?![^>]*\brel=["']tag["'])(?![^>]*category\/)[^>]*>)?)([\s\S]*?)((?:<\/a>\s*)?<\/h[2-4]>)/i,
    '$1{{CARD_TITLE}}$3'
  );
  // Distinguish date <p> (e.g. "03.December.2026") from excerpt <p>
  let replacedExcerpt = false;
  c = c.replace(/(<p\b[^>]*>)([\s\S]*?)(<\/p>)/gi, (full, open: string, inner: string, close: string) => {
    if (looksLikeDateText(inner)) {
      return `${open}{{CARD_DATE}}${close}`;
    }
    if (!replacedExcerpt) {
      replacedExcerpt = true;
      return `${open}{{CARD_EXCERPT}}${close}`;
    }
    return full;
  });
  c = c.replace(/(<time\b[^>]*>)([\s\S]*?)(<\/time>)/i, '$1{{CARD_DATE}}$3');
  return c;
}

function findBalancedSpan(html: string, startRegex: RegExp): { start: number; end: number } | null {
  const m = startRegex.exec(html);
  if (!m) return null;
  const tagM = m[0].match(/^<([a-z0-9]+)/i);
  if (!tagM) return null;
  const tag = tagM[1].toLowerCase();
  const re = new RegExp(`<\\/?${tag}\\b[^>]*>`, 'gi');
  re.lastIndex = m.index;
  let depth = 0;
  let hit: RegExpExecArray | null;
  while ((hit = re.exec(html)) !== null) {
    if (hit[0].startsWith('</')) {
      depth--;
      if (depth <= 0) return { start: m.index, end: re.lastIndex };
    } else if (!hit[0].endsWith('/>')) {
      depth++;
    }
  }
  return null;
}

function findFirstSamplePostHtml(rootDir: string): string {
  const skip = new Set(['assets', 'partials', 'media', 'wp-content', 'wp-includes', 'category', 'tag', 'author', 'page', 'news', 'tin-tuc']);
  const entries = fs.readdirSync(rootDir, { withFileTypes: true });
  for (const e of entries) {
    if (!e.isDirectory() || skip.has(e.name.toLowerCase())) continue;
    const candidate = path.join(rootDir, e.name, 'index.html');
    if (fs.existsSync(candidate)) return `${e.name}/index.html`;
  }
  // Also check 1 level deeper inside /news/ or /tin-tuc/
  for (const sub of ['tin-tuc', 'news']) {
    const subDir = path.join(rootDir, sub);
    if (!fs.existsSync(subDir)) continue;
    for (const e of fs.readdirSync(subDir, { withFileTypes: true })) {
      if (e.isDirectory() && fs.existsSync(path.join(subDir, e.name, 'index.html'))) {
        return `${sub}/${e.name}/index.html`;
      }
    }
  }
  return '';
}

function injectBaseTag(html: string, baseTag: string): string {
  if (!baseTag) return html;
  if (/<head\b[^>]*>/i.test(html)) {
    return html.replace(/(<head\b[^>]*>)/i, `$1\n  ${baseTag}`);
  }
  return `${baseTag}\n${html}`;
}

/**
 * Rewrites root-relative (/wp-content/...) and parent-relative (../wp-content/...)
 * asset URLs so Live Preview loads 100% of CSS, JS, fonts, and images from the local static folder.
 */
function rewritePreviewAssetUrls(html: string, staticPrefix: string): string {
  if (!staticPrefix) return html;
  let out = html;
  // 1. Rewrite href="/..." and src="/..." (excluding //cdn... and /api/...)
  out = out.replace(
    /(\b(?:href|src)=["'])\/(?!\/|api\/)([^"']+["'])/gi,
    `$1${staticPrefix}$2`
  );
  // 2. Rewrite href="../..." and src="../..." (common in converted subfolder post HTML)
  out = out.replace(
    /(\b(?:href|src)=["'])(?:\.\.\/)+([^"']+["'])/gi,
    `$1${staticPrefix}$2`
  );
  // 3. Rewrite CSS url('/...') or url("../...")
  out = out.replace(
    /(url\(\s*["']?)(?:\/(?!\/|api\/)|(?:\.\.\/)+)([^"')]+["']?\s*\))/gi,
    `$1${staticPrefix}$2`
  );
  return out;
}

/**
 * Normalizes relative WP/static asset paths (wp-content/..., ../wp-content/..., assets/...)
 * to root-relative (/wp-content/..., /assets/...) so CSS, JS, fonts, and logos NEVER 404
 * on nested article routes like /news/<slug>/ or /tin-tuc/<slug>/!
 */
function normalizeRootAssetUrls(html: string): string {
  let out = html;
  // Convert href="../wp-content/..." or href="wp-content/..." (and wp-includes, assets, media, images) -> "/..."
  out = out.replace(
    /(\b(?:href|src)=["'])(?:\.\.\/)+((?:wp-content|wp-includes|assets|media|images|css|js|fonts)\/[^"']+["'])/gi,
    '$1/$2'
  );
  out = out.replace(
    /(\b(?:href|src)=["'])((?:wp-content|wp-includes|assets|media|images|css|js|fonts)\/[^"']+["'])/gi,
    '$1/$2'
  );
  // Also normalize CSS url(wp-content/...) or url(../wp-content/...) inside inline <style>
  out = out.replace(
    /(url\(\s*["']?)(?:\.\.\/)*((?:wp-content|wp-includes|assets|media|images|css|js|fonts)\/[^"')]+["']?\s*\))/gi,
    '$1/$2'
  );
  return out;
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
