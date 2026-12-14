import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';
import { getWebsite } from '../db.js';
import { callAiJson } from './ai.js';
import {
  analyzeWebsiteTemplateWorkflow,
  getWebsiteTemplate,
  saveTemplateToLibrary,
  saveWebsiteTemplate,
  type SavedTemplateRecord,
  type TemplateWorkflowAnalysis,
  type WebsiteTemplateRecord
} from './templates.js';

const execFileAsync = promisify(execFile);

export type CrawlTargetPart = 'card' | 'archive' | 'post' | 'home';
export type CrawlRenderMode = 'auto' | 'headless_chrome' | 'fetch_only';

export interface CrawlTemplateRequest {
  sourceUrl: string;
  archiveUrl?: string;
  samplePostUrl?: string;
  renderMode?: CrawlRenderMode;
  targets?: CrawlTargetPart[];
  styleNotes?: string;
  archivePath?: string;
  archivePerPage?: number;
  homeGridLimit?: number;
  relatedLimit?: number;
  saveToLibrary?: boolean;
  libraryName?: string;
  applyToWebsite?: boolean;
}

export interface DetectedSiteTech {
  framework: string;
  isSpa: boolean;
  usedHeadlessChrome: boolean;
  cssFrameworks: string[];
  fonts: string[];
  primaryColor: string;
  accentColor: string;
  bgColor: string;
  textColor: string;
}

export interface CrawlTemplateResult {
  template: WebsiteTemplateRecord;
  appliedToWebsite: boolean;
  workflow: TemplateWorkflowAnalysis;
  savedLibraryItem?: SavedTemplateRecord;
  detectedTech: DetectedSiteTech;
  usedAi: boolean;
  report: string[];
  dynamicFieldsMapped: {
    post: string[];
    card: string[];
    archive: string[];
    home: string[];
  };
}

interface FetchedPageSnapshot {
  url: string;
  html: string;
  usedHeadlessChrome: boolean;
  chromeWarning?: string;
}

interface ExtractedDesignTokens {
  title: string;
  framework: string;
  isSpa: boolean;
  cssFrameworks: string[];
  fontLinks: string[];
  fonts: string[];
  primaryColor: string;
  accentColor: string;
  bgColor: string;
  textColor: string;
  headerSnippet: string;
  footerSnippet: string;
  cardGridSnippet: string;
  paginationSnippet: string;
  articleSnippet: string;
  relatedSnippet: string;
  cssSummary: string;
}

interface AiSynthesizedTemplates {
  card_template_html?: string;
  archive_template_html?: string;
  post_template_html?: string;
  home_template_html?: string;
  design_notes?: string[];
}

function validatePublicHttpUrl(rawUrl: string): URL {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) throw new Error('URL mẫu không được để trống.');
  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith('http://') || trimmed.startsWith('https://') ? trimmed : `https://${trimmed}`);
  } catch {
    throw new Error(`URL không hợp lệ: "${trimmed}"`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Chỉ hỗ trợ giao thức http:// hoặc https://.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    throw new Error('Không hỗ trợ crawl địa chỉ nội bộ (localhost / LAN). Vui lòng nhập URL công khai.');
  }
  return parsed;
}

function findLocalChromeBinary(): string | null {
  const candidates: string[] = [];
  if (process.env.POSTCMS_CHROME_PATH) candidates.push(process.env.POSTCMS_CHROME_PATH);
  if (process.platform === 'win32') {
    const pf = process.env['PROGRAMFILES'] || 'C:\\Program Files';
    const pf86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';
    const localApp = process.env['LOCALAPPDATA'] || '';
    candidates.push(
      `${pf}\\Google\\Chrome\\Application\\chrome.exe`,
      `${pf86}\\Google\\Chrome\\Application\\chrome.exe`,
      `${localApp}\\Google\\Chrome\\Application\\chrome.exe`,
      `${pf}\\Microsoft\\Edge\\Application\\msedge.exe`,
      `${pf86}\\Microsoft\\Edge\\Application\\msedge.exe`
    );
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium'
    );
  } else {
    candidates.push(
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/snap/bin/chromium'
    );
  }
  for (const bin of candidates) {
    if (bin && fs.existsSync(bin)) return bin;
  }
  return null;
}

async function fetchHtmlDirect(url: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 18000);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7'
      }
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText} khi tải ${url}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function renderDomWithHeadlessChrome(url: string): Promise<{ html: string; warning?: string }> {
  const chrome = findLocalChromeBinary();
  if (!chrome) {
    return {
      html: '',
      warning: 'Không tìm thấy Chrome/Edge trên máy để chạy JS SPA; đã chuyển sang đọc HTML trực tiếp.'
    };
  }
  try {
    const { stdout } = await execFileAsync(
      chrome,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--virtual-time-budget=7000',
        '--dump-dom',
        url
      ],
      { timeout: 26000, maxBuffer: 15 * 1024 * 1024 }
    );
    return { html: stdout || '' };
  } catch (err) {
    return {
      html: '',
      warning: `Chrome headless không thể render trang (${err instanceof Error ? err.message : String(err)}); dùng HTML trực tiếp.`
    };
  }
}

function looksLikeClientRenderedSpa(html: string): boolean {
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const bodyInner = (bodyMatch ? bodyMatch[1] : html)
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const hasRootMount = /<div[^>]+id=["'](root|app|__next|__nuxt)["'][^>]*>\s*<\/div>/i.test(html);
  const hasSpaBundle = /type=["']module["'][^>]+src=|\/_next\/static\/|\/assets\/index-[a-z0-9]+\.js/i.test(html);
  return hasRootMount || (bodyInner.length < 350 && hasSpaBundle);
}

async function fetchPageSnapshot(url: string, renderMode: CrawlRenderMode): Promise<FetchedPageSnapshot> {
  let rawHtml = '';
  let directErr = '';
  if (renderMode !== 'headless_chrome') {
    try {
      rawHtml = await fetchHtmlDirect(url);
    } catch (err) {
      directErr = err instanceof Error ? err.message : String(err);
    }
  }

  const shouldUseChrome =
    renderMode === 'headless_chrome' ||
    (renderMode === 'auto' && (!rawHtml || looksLikeClientRenderedSpa(rawHtml)));

  if (shouldUseChrome) {
    const rendered = await renderDomWithHeadlessChrome(url);
    if (rendered.html && rendered.html.length > 200) {
      return { url, html: rendered.html, usedHeadlessChrome: true };
    }
    if (rawHtml) {
      return { url, html: rawHtml, usedHeadlessChrome: false, chromeWarning: rendered.warning };
    }
    throw new Error(directErr || rendered.warning || `Không thể tải nội dung từ ${url}`);
  }

  if (!rawHtml) {
    throw new Error(directErr || `Không thể tải HTML từ ${url}`);
  }
  return { url, html: rawHtml, usedHeadlessChrome: false };
}

function detectTechFromHtml(html: string): { framework: string; isSpa: boolean; cssFrameworks: string[] } {
  const lower = html.toLowerCase();
  let framework = 'Static HTML / Custom';
  let isSpa = false;

  if (lower.includes('__next_data__') || lower.includes('/_next/static')) {
    framework = 'Next.js (React)';
    isSpa = true;
  } else if (lower.includes('__nuxt__') || lower.includes('/_nuxt/')) {
    framework = 'Nuxt (Vue)';
    isSpa = true;
  } else if (lower.includes('wp-content/') || lower.includes('wp-includes/')) {
    if (lower.includes('elementor')) framework = 'WordPress + Elementor';
    else if (lower.includes('bricks')) framework = 'WordPress + Bricks';
    else if (lower.includes('flatsome')) framework = 'WordPress + Flatsome';
    else framework = 'WordPress';
  } else if (lower.includes('data-wf-site') || lower.includes('webflow')) {
    framework = 'Webflow';
  } else if (lower.includes('astro-island') || lower.includes('data-astro-')) {
    framework = 'Astro';
  } else if (lower.includes('id="root"') || lower.includes('id="app"') || lower.includes('react')) {
    framework = 'React / Vue SPA';
    isSpa = true;
  } else if (lower.includes('shopify')) {
    framework = 'Shopify';
  }

  const cssFrameworks: string[] = [];
  if (/(class="[^"]*\b(flex|grid|grid-cols-|px-\d|py-\d|rounded-|text-slate-|bg-white)\b)/i.test(html)) {
    cssFrameworks.push('Tailwind CSS');
  }
  if (/bootstrap/i.test(lower)) cssFrameworks.push('Bootstrap');
  if (/elementor/i.test(lower)) cssFrameworks.push('Elementor CSS');
  if (/swiper/i.test(lower)) cssFrameworks.push('Swiper');
  if (cssFrameworks.length === 0) cssFrameworks.push('Custom CSS');

  return { framework, isSpa, cssFrameworks };
}

function compactHtmlFragment(html: string, maxLen: number): string {
  const cleaned = (html || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, '')
    .replace(/<svg[\s\S]*?<\/svg>/gi, '<svg class="icon-placeholder"></svg>')
    .replace(/data:image\/[^"'\s)]+/gi, 'https://placehold.co/600x400')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen)}…` : cleaned;
}

function absolutizeSimpleUrls(html: string, baseUrl: string): string {
  try {
    const origin = new URL(baseUrl).origin;
    return html
      .replace(/(href|src)=["']\/(?!\/)([^"']+)["']/gi, `$1="${origin}/$2"`)
      .replace(/url\(\s*['"]?\/(?!\/)([^'")]+)['"]?\s*\)/gi, `url("${origin}/$1")`);
  } catch {
    return html;
  }
}

function extractColorTokens(html: string, cssText: string): {
  primaryColor: string;
  accentColor: string;
  bgColor: string;
  textColor: string;
} {
  const combined = `${cssText}\n${html.slice(0, 25000)}`;
  const varPrimary =
    combined.match(/--(?:primary|brand|main|accent|e-global-color-primary|wp--preset--color--primary)[a-z0-9-]*\s*:\s*(#[0-9a-f]{3,8}|rgb[a]?\([^)]+\))/i)?.[1] ||
    '';
  const varAccent =
    combined.match(/--(?:secondary|accent|highlight|e-global-color-accent)[a-z0-9-]*\s*:\s*(#[0-9a-f]{3,8}|rgb[a]?\([^)]+\))/i)?.[1] ||
    '';

  const hexMatches = combined.match(/#[0-9a-fA-F]{6}\b/g) || [];
  const freq = new Map<string, number>();
  for (const h of hexMatches) {
    const low = h.toLowerCase();
    // Skip pure white/black/near-gray when hunting for brand primary
    if (['#ffffff', '#000000', '#f8fafc', '#f1f5f9', '#e2e8f0', '#cbd5e1', '#94a3b8', '#64748b', '#475569', '#334155', '#1e293b', '#0f172a', '#f5f5f5', '#eeeeee', '#dddddd', '#cccccc', '#999999', '#666666', '#333333', '#222222', '#111111'].includes(low)) {
      continue;
    }
    freq.set(low, (freq.get(low) || 0) + 1);
  }
  const ranked = [...freq.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);

  const primaryColor = varPrimary || ranked[0] || '#1e40af';
  const accentColor = varAccent || ranked[1] || '#0ea5e9';
  const isDarkTheme = /background(?:-color)?\s*:\s*(?:#0[0-9a-f]{5}|#1[0-9a-f]{5}|rgb\(\s*[0-2]\d,\s*[0-2]\d)/i.test(
    cssText.slice(0, 8000)
  );
  return {
    primaryColor,
    accentColor,
    bgColor: isDarkTheme ? '#0f172a' : '#f8fafc',
    textColor: isDarkTheme ? '#f1f5f9' : '#0f172a'
  };
}

function extractDesignTokens(
  mainHtml: string,
  baseUrl: string,
  archiveHtml?: string,
  postHtml?: string
): ExtractedDesignTokens {
  const tech = detectTechFromHtml(mainHtml);
  const title = (mainHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/\s+/g, ' ').trim();

  // Extract Google Fonts & stylesheet links
  const fontLinks: string[] = [];
  const fontRegex = /<link[^>]+href=["']([^"']*(?:fonts\.googleapis\.com|fonts\.bunny\.net)[^"']*)["'][^>]*>/gi;
  let fm: RegExpExecArray | null;
  while ((fm = fontRegex.exec(mainHtml)) !== null) {
    if (fm[1] && !fontLinks.includes(fm[1])) fontLinks.push(fm[1]);
  }

  // Extract inline styles
  const styleBlocks: string[] = [];
  const styleRegex = /<style[^>]*>([\s\S]*?)<\/style>/gi;
  let sm: RegExpExecArray | null;
  while ((sm = styleRegex.exec(mainHtml)) !== null) {
    if (sm[1]) styleBlocks.push(sm[1]);
  }
  const cssText = styleBlocks.join('\n');

  // Extract font families
  const fontFamilies = new Set<string>();
  const ffRegex = /font-family\s*:\s*([^;}{]+)/gi;
  let ffm: RegExpExecArray | null;
  while ((ffm = ffRegex.exec(cssText)) !== null) {
    const first = ffm[1].split(',')[0].replace(/['"]/g, '').trim();
    if (first && first.length < 40 && !/^(inherit|initial|unset|sans-serif|serif|monospace|system-ui)$/i.test(first)) {
      fontFamilies.add(first);
    }
  }
  for (const fl of fontLinks) {
    const famMatches = fl.match(/family=([^&:]+)/g) || [];
    for (const f of famMatches) {
      fontFamilies.add(decodeURIComponent(f.replace(/^family=/, '').replace(/\+/g, ' ')));
    }
  }

  const colors = extractColorTokens(mainHtml, cssText);

  const headerMatch = mainHtml.match(/<header\b[^>]*>[\s\S]*?<\/header>/i)?.[0] || '';
  const footerMatch = mainHtml.match(/<footer\b[^>]*>[\s\S]*?<\/footer>/i)?.[0] || '';

  const listingSource = archiveHtml || mainHtml;
  const gridMatch =
    listingSource.match(/<(?:section|div|ul)[^>]+class=["'][^"']*(?:grid|posts|articles|news|blog|loop|cards)[^"']*["'][^>]*>[\s\S]{100,12000}?<\/(?:section|div|ul)>/i)?.[0] ||
    listingSource.match(/<article\b[^>]*>[\s\S]*?<\/article>/i)?.[0] ||
    '';

  const paginationMatch =
    listingSource.match(/<(?:nav|div|ul)[^>]+class=["'][^"']*(?:paginat|pager|page-numbers)[^"']*["'][^>]*>[\s\S]{20,2500}?<\/(?:nav|div|ul)>/i)?.[0] ||
    '';

  const postSource = postHtml || mainHtml;
  const articleMatch =
    postSource.match(/<article\b[^>]*>[\s\S]{150,15000}?<\/article>/i)?.[0] ||
    postSource.match(/<main\b[^>]*>[\s\S]{150,15000}?<\/main>/i)?.[0] ||
    '';

  const relatedMatch =
    postSource.match(/<(?:section|div|aside)[^>]+(?:class|id)=["'][^"']*(?:related|lien-quan|more-posts|recommended)[^"']*["'][^>]*>[\s\S]{50,5000}?<\/(?:section|div|aside)>/i)?.[0] ||
    '';

  const cssVars = (cssText.match(/--[a-z0-9-]+\s*:\s*[^;}{]+;/gi) || []).slice(0, 45).join(' ');

  return {
    title,
    framework: tech.framework,
    isSpa: tech.isSpa,
    cssFrameworks: tech.cssFrameworks,
    fontLinks: fontLinks.slice(0, 4),
    fonts: [...fontFamilies].slice(0, 4),
    ...colors,
    headerSnippet: compactHtmlFragment(absolutizeSimpleUrls(headerMatch, baseUrl), 3200),
    footerSnippet: compactHtmlFragment(absolutizeSimpleUrls(footerMatch, baseUrl), 2600),
    cardGridSnippet: compactHtmlFragment(absolutizeSimpleUrls(gridMatch, baseUrl), 4500),
    paginationSnippet: compactHtmlFragment(paginationMatch, 1500),
    articleSnippet: compactHtmlFragment(absolutizeSimpleUrls(articleMatch, baseUrl), 5500),
    relatedSnippet: compactHtmlFragment(absolutizeSimpleUrls(relatedMatch, baseUrl), 2500),
    cssSummary: `${cssVars}\n${cssText.slice(0, 3500)}`.slice(0, 4200)
  };
}

function buildFallbackTemplatesFromTokens(
  tokens: ExtractedDesignTokens,
  siteName: string,
  archivePath: string
): Required<Omit<AiSynthesizedTemplates, 'design_notes'>> {
  const fontLinksHtml = tokens.fontLinks
    .map((href) => `  <link rel="stylesheet" href="${href}" />`)
    .join('\n');
  const primaryFont = tokens.fonts[0]
    ? `'${tokens.fonts[0]}', system-ui, -apple-system, sans-serif`
    : `system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
  const headingFont = tokens.fonts[1]
    ? `'${tokens.fonts[1]}', ${primaryFont}`
    : primaryFont;

  const sharedStyles = `<style id="pcms-crawled-theme">
:root {
  --pcms-primary: ${tokens.primaryColor};
  --pcms-accent: ${tokens.accentColor};
  --pcms-bg: ${tokens.bgColor};
  --pcms-surface: ${tokens.bgColor === '#0f172a' ? '#1e293b' : '#ffffff'};
  --pcms-text: ${tokens.textColor};
  --pcms-muted: ${tokens.bgColor === '#0f172a' ? '#94a3b8' : '#64748b'};
  --pcms-border: ${tokens.bgColor === '#0f172a' ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.1)'};
  --pcms-font-body: ${primaryFont};
  --pcms-font-heading: ${headingFont};
}
* { box-sizing: border-box; }
body { margin: 0; font-family: var(--pcms-font-body); background: var(--pcms-bg); color: var(--pcms-text); line-height: 1.65; }
a { color: inherit; }
.pcms-wrap { max-width: 1200px; margin: 0 auto; padding: 0 20px; }
.pcms-site-header { background: var(--pcms-surface); border-bottom: 1px solid var(--pcms-border); position: sticky; top: 0; z-index: 40; }
.pcms-site-header-inner { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 68px; }
.pcms-brand { font-family: var(--pcms-font-heading); font-size: 20px; font-weight: 800; text-decoration: none; color: var(--pcms-primary); }
.pcms-nav { display: flex; gap: 20px; font-size: 14px; font-weight: 600; }
.pcms-nav a { text-decoration: none; opacity: 0.85; }
.pcms-nav a:hover { color: var(--pcms-primary); opacity: 1; }
.pcms-site-footer { margin-top: 64px; border-top: 1px solid var(--pcms-border); background: var(--pcms-surface); padding: 36px 0; font-size: 13.5px; color: var(--pcms-muted); }
.pcms-card-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 24px; }
.pcms-card { display: flex; flex-direction: column; background: var(--pcms-surface); border: 1px solid var(--pcms-border); border-radius: 14px; overflow: hidden; transition: transform .2s ease, box-shadow .2s ease; }
.pcms-card:hover { transform: translateY(-4px); box-shadow: 0 14px 30px rgba(15,23,42,0.09); }
.pcms-card-thumb { display: block; aspect-ratio: 16/10; overflow: hidden; background: #e2e8f0; position: relative; }
.pcms-card-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; transition: transform .35s ease; }
.pcms-card:hover .pcms-card-thumb img { transform: scale(1.04); }
.pcms-card-cat { position: absolute; top: 12px; left: 12px; background: var(--pcms-primary); color: #fff; font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 999px; letter-spacing: 0.02em; }
.pcms-card-body { padding: 16px 18px 18px; display: flex; flex-direction: column; gap: 8px; flex: 1; }
.pcms-card-title { margin: 0; font-family: var(--pcms-font-heading); font-size: 17px; line-height: 1.4; font-weight: 700; }
.pcms-card-title a { text-decoration: none; }
.pcms-card-title a:hover { color: var(--pcms-primary); }
.pcms-card-excerpt { margin: 0; font-size: 13.5px; color: var(--pcms-muted); line-height: 1.55; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.pcms-card-meta { margin-top: auto; padding-top: 10px; border-top: 1px solid var(--pcms-border); display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; color: var(--pcms-muted); }
.pcms-breadcrumbs { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 13px; color: var(--pcms-muted); margin-bottom: 16px; }
.pcms-breadcrumbs a { text-decoration: none; color: var(--pcms-primary); font-weight: 600; }
.pcms-post-shell { max-width: 860px; margin: 36px auto 56px; padding: 0 20px; }
.pcms-post-hero { width: 100%; aspect-ratio: 16/9; object-fit: cover; border-radius: 16px; display: block; margin: 20px 0 8px; }
.pcms-post-caption { font-size: 12.5px; color: var(--pcms-muted); text-align: center; margin: 0 0 24px; }
.pcms-post-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; font-size: 13px; color: var(--pcms-muted); padding: 12px 0; border-top: 1px solid var(--pcms-border); border-bottom: 1px solid var(--pcms-border); margin: 16px 0; }
.pcms-post-tags { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 28px; padding-top: 20px; border-top: 1px solid var(--pcms-border); }
.pcms-post-tag { display: inline-block; padding: 4px 12px; border-radius: 999px; font-size: 12px; font-weight: 600; background: rgba(15,23,42,0.06); color: var(--pcms-text); }
.pcms-related-section { max-width: 1200px; margin: 48px auto 0; padding: 36px 20px 0; border-top: 1px solid var(--pcms-border); }
.pcms-archive-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 14px; margin-bottom: 24px; }
.pcms-archive-cats { display: flex; flex-wrap: wrap; gap: 8px; }
.pcms-archive-cat-btn { padding: 7px 14px; border-radius: 999px; border: 1px solid var(--pcms-border); background: var(--pcms-surface); color: var(--pcms-text); font-size: 13px; font-weight: 600; cursor: pointer; transition: all .15s; }
.pcms-archive-cat-btn.is-active, .pcms-archive-cat-btn:hover { background: var(--pcms-primary); color: #fff; border-color: var(--pcms-primary); }
.pcms-archive-search { padding: 8px 14px; border-radius: 999px; border: 1px solid var(--pcms-border); background: var(--pcms-surface); color: var(--pcms-text); font-size: 13px; min-width: 220px; }
.pcms-archive-pagination { margin-top: 40px; display: flex; justify-content: center; align-items: center; gap: 8px; flex-wrap: wrap; }
.pcms-page-link { display: inline-flex; align-items: center; justify-content: center; min-width: 38px; height: 38px; padding: 0 12px; border-radius: 9px; border: 1px solid var(--pcms-border); background: var(--pcms-surface); color: var(--pcms-text); text-decoration: none; font-size: 13.5px; font-weight: 600; cursor: pointer; }
.pcms-page-link.is-current, .pcms-page-link:hover { background: var(--pcms-primary); color: #fff; border-color: var(--pcms-primary); }
@media (max-width: 1024px) { .pcms-card-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 640px) { .pcms-card-grid { grid-template-columns: 1fr; } }
</style>`;

  const headerHtml = `<header class="pcms-site-header">
  <div class="pcms-wrap pcms-site-header-inner">
    <a class="pcms-brand" href="/">{{SITE_NAME}}</a>
    <nav class="pcms-nav">
      <a href="/">Trang chủ</a>
      <a href="${archivePath}">Tin tức</a>
    </nav>
  </div>
</header>`;

  const footerHtml = `<footer class="pcms-site-footer">
  <div class="pcms-wrap" style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:12px;">
    <div>&copy; ${new Date().getFullYear()} {{SITE_NAME}}. All rights reserved.</div>
    <div>Powered by PostCMS Static Engine</div>
  </div>
</footer>`;

  const card_template_html = `<article class="pcms-card" data-pcms-cat="{{CARD_CATEGORY}}" data-pcms-tags="{{CARD_TAGS_TEXT}}">
  <a class="pcms-card-thumb" href="{{CARD_URL}}">
    <img src="{{CARD_IMAGE}}" alt="{{CARD_ALT}}" loading="lazy" />
    <span class="pcms-card-cat">{{CARD_CATEGORY}}</span>
  </a>
  <div class="pcms-card-body">
    <h3 class="pcms-card-title"><a href="{{CARD_URL}}">{{CARD_TITLE}}</a></h3>
    <p class="pcms-card-excerpt">{{CARD_EXCERPT}}</p>
    <div class="pcms-card-meta">
      <span>{{CARD_AUTHOR}} · <time datetime="{{CARD_DATE_ISO}}">{{CARD_DATE}}</time></span>
      <span>{{CARD_READING_TIME}}</span>
    </div>
  </div>
</article>`;

  const post_template_html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  {{SEO_HEAD}}
${fontLinksHtml}
${sharedStyles}
</head>
<body>
${headerHtml}
<main>
  <article class="pcms-post-shell">
    {{POST_BREADCRUMBS}}
    <div style="margin-bottom:10px;">
      <a href="{{POST_CATEGORY_URL}}" style="display:inline-block;padding:4px 12px;border-radius:999px;background:var(--pcms-primary);color:#fff;font-size:12px;font-weight:700;text-decoration:none;">{{POST_CATEGORY}}</a>
    </div>
    <h1 style="margin:0 0 12px;font-family:var(--pcms-font-heading);font-size:clamp(26px,3.2vw,40px);line-height:1.25;">{{POST_TITLE}}</h1>
    <p style="margin:0;font-size:17px;color:var(--pcms-muted);line-height:1.6;">{{POST_EXCERPT}}</p>
    <div class="pcms-post-meta">
      <span><strong>{{POST_AUTHOR}}</strong> ({{POST_AUTHOR_ROLE}})</span>
      <span>·</span>
      <time datetime="{{POST_DATE_ISO}}">Đăng ngày: {{POST_DATE}}</time>
      <span>·</span>
      <span>Cập nhật: {{POST_MODIFIED_DATE}}</span>
      <span>·</span>
      <span>{{POST_READING_TIME}}</span>
    </div>
    <figure style="margin:0;">
      <img class="pcms-post-hero" src="{{POST_IMAGE}}" alt="{{POST_IMAGE_ALT}}" />
      <figcaption class="pcms-post-caption">{{POST_IMAGE_CAPTION}}</figcaption>
    </figure>
    <div class="pcms-article-body">
      {{POST_CONTENT}}
    </div>
    <div class="pcms-post-tags">{{POST_TAGS}}</div>
  </article>
  <section class="pcms-related-section">
    <h2 style="margin:0 0 22px;font-family:var(--pcms-font-heading);font-size:24px;">Bài viết liên quan</h2>
    <div class="pcms-card-grid">
      {{RELATED_POSTS}}
    </div>
  </section>
</main>
${footerHtml}
</body>
</html>`;

  const archive_template_html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  {{SEO_HEAD}}
${fontLinksHtml}
${sharedStyles}
</head>
<body>
${headerHtml}
<main class="pcms-wrap" style="padding-top:36px;padding-bottom:48px;">
  <section style="margin-bottom:28px;">
    <h1 style="margin:0 0 8px;font-family:var(--pcms-font-heading);font-size:clamp(26px,3vw,38px);">{{ARCHIVE_TITLE}}</h1>
    <p style="margin:0;font-size:14px;color:var(--pcms-muted);">Tổng cộng {{ARCHIVE_TOTAL_POSTS}} bài viết · Trang {{ARCHIVE_PAGE_CURRENT}}/{{ARCHIVE_PAGE_TOTAL}}</p>
  </section>
  <div class="pcms-archive-toolbar">
    <div class="pcms-archive-cats">{{ARCHIVE_CATEGORIES}}</div>
    <input type="search" class="pcms-archive-search" data-pcms-search placeholder="Tìm nhanh bài viết..." aria-label="Tìm bài viết" />
  </div>
  <section class="pcms-card-grid pcms-archive-grid" data-pcms-archive-grid>
    {{ARCHIVE_GRID_CARDS}}
  </section>
  <nav class="pcms-archive-pagination" data-pcms-pagination aria-label="Pagination">
    {{ARCHIVE_PAGINATION}}
  </nav>
</main>
${footerHtml}
</body>
</html>`;

  const home_template_html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{{SITE_NAME}}</title>
${fontLinksHtml}
${sharedStyles}
</head>
<body>
${headerHtml}
<main class="pcms-wrap" style="padding-top:42px;padding-bottom:48px;">
  <section style="display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:24px;">
    <div>
      <h1 style="margin:0 0 6px;font-family:var(--pcms-font-heading);font-size:clamp(26px,3vw,38px);">{{SITE_NAME}} — Tin tức mới nhất</h1>
      <p style="margin:0;color:var(--pcms-muted);font-size:15px;">Cập nhật thông tin và bài viết nổi bật mới nhất.</p>
    </div>
    <a href="{{ARCHIVE_URL}}" style="font-size:14px;font-weight:700;color:var(--pcms-primary);text-decoration:none;">Xem tất cả &rarr;</a>
  </section>
  <section class="pcms-card-grid">
    {{NEWS_GRID_CARDS}}
  </section>
</main>
${footerHtml}
</body>
</html>`;

  return { card_template_html, post_template_html, archive_template_html, home_template_html };
}

function collectPlaceholdersUsed(html: string): string[] {
  const matches = html.match(/\{\{[A-Z0-9_]+\}\}/g) || [];
  return Array.from(new Set(matches)).sort();
}

export async function crawlAndSynthesizeTemplateFromUrl(
  websiteId: string,
  req: CrawlTemplateRequest
): Promise<CrawlTemplateResult> {
  const site = getWebsite(websiteId);
  const existing = getWebsiteTemplate(websiteId);
  const renderMode: CrawlRenderMode = req.renderMode || 'auto';
  const targets: CrawlTargetPart[] =
    req.targets && req.targets.length > 0 ? req.targets : ['card', 'archive', 'post', 'home'];

  const mainUrl = validatePublicHttpUrl(req.sourceUrl);
  const archiveUrl = req.archiveUrl?.trim() ? validatePublicHttpUrl(req.archiveUrl) : null;
  const samplePostUrl = req.samplePostUrl?.trim() ? validatePublicHttpUrl(req.samplePostUrl) : null;

  const report: string[] = [];

  // 1. Fetch crawled pages (with automatic Headless Chrome fallback for React/Next/Vue SPAs)
  const mainSnap = await fetchPageSnapshot(mainUrl.href, renderMode);
  report.push(
    `Đã crawl trang chính: ${mainUrl.href} (${mainSnap.usedHeadlessChrome ? 'Render JS bằng Chrome Headless' : 'Tải HTML trực tiếp'}, ${(mainSnap.html.length / 1024).toFixed(1)} KB)`
  );
  if (mainSnap.chromeWarning) report.push(`Lưu ý Chrome: ${mainSnap.chromeWarning}`);

  let archiveSnap: FetchedPageSnapshot | null = null;
  if (archiveUrl && archiveUrl.href !== mainUrl.href) {
    archiveSnap = await fetchPageSnapshot(archiveUrl.href, renderMode);
    report.push(
      `Đã crawl trang Tin tức/Archive: ${archiveUrl.href} (${archiveSnap.usedHeadlessChrome ? 'Chrome Headless' : 'HTML trực tiếp'})`
    );
  }

  let postSnap: FetchedPageSnapshot | null = null;
  if (samplePostUrl && samplePostUrl.href !== mainUrl.href) {
    postSnap = await fetchPageSnapshot(samplePostUrl.href, renderMode);
    report.push(
      `Đã crawl trang Bài viết mẫu: ${samplePostUrl.href} (${postSnap.usedHeadlessChrome ? 'Chrome Headless' : 'HTML trực tiếp'})`
    );
  }

  // 2. Extract framework, CSS design tokens, header/footer, grid cards, pagination & article layout
  const tokens = extractDesignTokens(
    mainSnap.html,
    mainUrl.href,
    archiveSnap?.html,
    postSnap?.html
  );
  report.push(
    `Nhận diện công nghệ: ${tokens.framework} · CSS: ${tokens.cssFrameworks.join(', ')} · Màu chủ đạo: ${tokens.primaryColor}` +
      (tokens.fonts.length ? ` · Font: ${tokens.fonts.join(', ')}` : '')
  );

  const archivePath = (req.archivePath || existing.archive_path || '/tin-tuc/').trim() || '/tin-tuc/';
  const siteName = site?.website_name || websiteId;
  const fallback = buildFallbackTemplatesFromTokens(tokens, siteName, archivePath);

  // 3. Synthesize clean, zero-dependency static HTML/CSS/JS templates via AI
  let usedAi = false;
  let aiResult: AiSynthesizedTemplates | null = null;

  const systemPrompt = `You are a Principal Frontend Architect specializing in cloning website visual designs (from Static HTML, WordPress, React, Next.js, Vue, Webflow) into ultra-fast, self-contained Static HTML + CSS + Vanilla JS templates for PostCMS.

STRICT OUTPUT RULES:
- Return ONLY a valid JSON object matching:
  {
    "card_template_html": "string (single article card HTML fragment, NO <html>/<head>/<body>)",
    "archive_template_html": "string (full <!DOCTYPE html> document for News Listing page)",
    "post_template_html": "string (full <!DOCTYPE html> document for Single Post Detail page)",
    "home_template_html": "string (full <!DOCTYPE html> document for Homepage with latest news grid)",
    "design_notes": ["short Vietnamese bullets describing cloned visual tokens"]
  }
- Do NOT rely on React/Next.js/Vue JS bundles or external broken relative CSS paths. Embed clean, complete responsive <style> CSS matching the crawled site's colors, typography, spacing, border-radius, card hover effects, header, and footer.
- Include Google Fonts <link> tags if detected from the source site.
- MUST use these EXACT PostCMS WordPress-compatible dynamic placeholders verbatim:
  * card_template_html: {{CARD_URL}}, {{CARD_IMAGE}}, {{CARD_ALT}}, {{CARD_CATEGORY}}, {{CARD_TITLE}}, {{CARD_EXCERPT}}, {{CARD_DATE}}, {{CARD_DATE_ISO}}, {{CARD_AUTHOR}}, {{CARD_READING_TIME}}, {{CARD_TAGS_TEXT}} (put data-pcms-cat="{{CARD_CATEGORY}}" data-pcms-tags="{{CARD_TAGS_TEXT}}" on root card element).
  * post_template_html: {{SEO_HEAD}}, {{SITE_NAME}}, {{POST_BREADCRUMBS}}, {{POST_CATEGORY}}, {{POST_CATEGORY_URL}}, {{POST_TITLE}}, {{POST_EXCERPT}}, {{POST_AUTHOR}}, {{POST_AUTHOR_ROLE}}, {{POST_DATE}}, {{POST_DATE_ISO}}, {{POST_MODIFIED_DATE}}, {{POST_READING_TIME}}, {{POST_IMAGE}}, {{POST_IMAGE_ALT}}, {{POST_IMAGE_CAPTION}}, {{POST_CONTENT}}, {{POST_TAGS}}, {{RELATED_POSTS}}.
  * archive_template_html: {{SEO_HEAD}}, {{SITE_NAME}}, {{ARCHIVE_TITLE}}, {{ARCHIVE_TOTAL_POSTS}}, {{ARCHIVE_PAGE_CURRENT}}, {{ARCHIVE_PAGE_TOTAL}}, {{ARCHIVE_CATEGORIES}}, {{ARCHIVE_GRID_CARDS}}, {{ARCHIVE_PAGINATION}}. Wrap cards in a grid container with class "pcms-archive-grid" and pagination in a nav with class "pcms-archive-pagination". Include a search input with attribute data-pcms-search. Style .pcms-archive-cat-btn, .pcms-archive-cat-btn.is-active, .pcms-page-link, .pcms-page-link.is-current to match the crawled site's aesthetic.
  * home_template_html: {{SITE_NAME}}, {{SITE_URL}}, {{ARCHIVE_URL}}, {{NEWS_GRID_CARDS}}.
- Ensure responsive layout on Desktop (3 cols), Tablet (2 cols), and Mobile (1 col).
- Keep all UI labels in Vietnamese (e.g. "Bài viết liên quan", "Tin tức mới nhất", "Xem tất cả").`;

  const userPrompt = `Clone and adapt the visual design of this crawled website for "${siteName}":
- Source URL: ${mainUrl.href}
- Archive URL: ${archiveUrl?.href || mainUrl.href}
- Sample Post URL: ${samplePostUrl?.href || 'not provided (infer matching editorial style)'}
- Detected Tech: ${tokens.framework} (${tokens.cssFrameworks.join(', ')})
- Primary Color: ${tokens.primaryColor}, Accent: ${tokens.accentColor}, Background: ${tokens.bgColor}, Text: ${tokens.textColor}
- Detected Fonts: ${tokens.fonts.join(', ') || 'system-ui'}
- Google Font Links: ${tokens.fontLinks.join(' | ') || 'none'}
- Requested parts to generate: ${targets.join(', ')}
- Extra user style instructions: ${req.styleNotes?.trim() || 'Giữ sát phong cách, bố cục, card grid và phân trang của website mẫu.'}

EXTRACTED HEADER SNIPPET:
${tokens.headerSnippet || '(not found)'}

EXTRACTED FOOTER SNIPPET:
${tokens.footerSnippet || '(not found)'}

EXTRACTED CARD GRID / POST LOOP SNIPPET:
${tokens.cardGridSnippet || '(not found)'}

EXTRACTED PAGINATION SNIPPET:
${tokens.paginationSnippet || '(not found)'}

EXTRACTED POST DETAIL SNIPPET:
${tokens.articleSnippet || '(not found)'}

EXTRACTED RELATED POSTS SNIPPET:
${tokens.relatedSnippet || '(not found)'}

EXTRACTED CSS VARIABLES & RULES:
${tokens.cssSummary || '(none)'}`;

  try {
    aiResult = await callAiJson<AiSynthesizedTemplates>(systemPrompt, userPrompt);
    usedAi = true;
    report.push('AI đã tổng hợp xong bộ Template HTML/CSS/JS độc lập theo phong cách website mẫu.');
    if (Array.isArray(aiResult.design_notes)) {
      for (const note of aiResult.design_notes.slice(0, 4)) {
        if (typeof note === 'string' && note.trim()) report.push(`AI Design: ${note.trim()}`);
      }
    }
  } catch (err) {
    report.push(
      `AI không khả dụng hoặc chưa cấu hình API Key (${err instanceof Error ? err.message : String(err)}) → Đã tự động dùng bộ tổng hợp Token CSS từ website mẫu.`
    );
  }

  // 4. Validate required placeholders on each synthesized template part; fall back per-part if invalid
  const pickCard = (): string => {
    const c = aiResult?.card_template_html?.trim() || '';
    if (c && c.includes('{{CARD_URL}}') && c.includes('{{CARD_TITLE}}')) return c;
    return fallback.card_template_html;
  };
  const pickPost = (): string => {
    const p = aiResult?.post_template_html?.trim() || '';
    if (p && p.includes('{{POST_TITLE}}') && p.includes('{{POST_CONTENT}}') && p.includes('{{RELATED_POSTS}}')) return p;
    return fallback.post_template_html;
  };
  const pickArchive = (): string => {
    const a = aiResult?.archive_template_html?.trim() || '';
    if (a && a.includes('{{ARCHIVE_GRID_CARDS}}') && a.includes('{{ARCHIVE_PAGINATION}}')) return a;
    return fallback.archive_template_html;
  };
  const pickHome = (): string => {
    const h = aiResult?.home_template_html?.trim() || '';
    if (h && h.includes('{{NEWS_GRID_CARDS}}')) return h;
    return fallback.home_template_html;
  };

  const nextCard = targets.includes('card') ? pickCard() : existing.card_template_html;
  const nextPost = targets.includes('post') ? pickPost() : existing.post_template_html;
  const nextArchive = targets.includes('archive') ? pickArchive() : existing.archive_template_html;
  const nextHome = targets.includes('home') ? pickHome() : existing.home_template_html;

  const candidateTemplate: WebsiteTemplateRecord = {
    ...existing,
    website_id: websiteId,
    template_mode: 'custom_wp',
    active_template_id: 'CUSTOM',
    card_template_html: nextCard,
    post_template_html: nextPost,
    archive_template_html: nextArchive,
    home_template_html: nextHome,
    archive_path: archivePath,
    archive_per_page: req.archivePerPage || existing.archive_per_page || 9,
    home_grid_limit: req.homeGridLimit || existing.home_grid_limit || 6,
    related_limit: req.relatedLimit || existing.related_limit || 4,
    updated_at: new Date().toISOString()
  };

  // CRITICAL: Only overwrite the website's active template when explicitly requested (applyToWebsite === true).
  // By default, AI Crawl returns an unapproved draft candidate so the live website template is never accidentally overwritten!
  const shouldApply = Boolean(req.applyToWebsite);
  const resultTemplate = shouldApply ? saveWebsiteTemplate(candidateTemplate) : candidateTemplate;
  if (!shouldApply) {
    report.push(
      'ℹ️ Chế độ Xem thử (Bản nháp chưa áp dụng): Template đang live của website vẫn được giữ nguyên. Bấm "Xác nhận áp dụng Template này" để chuyển đổi.'
    );
  }

  let savedLibraryItem: SavedTemplateRecord | undefined;
  if (req.saveToLibrary) {
    const libName =
      (req.libraryName || '').trim() || `AI Cloned — ${mainUrl.hostname.replace(/^www\./, '')}`;
    savedLibraryItem = saveTemplateToLibrary({
      name: libName,
      description: `AI Crawl từ ${mainUrl.href} (${tokens.framework})`,
      source_website_id: websiteId,
      post_template_html: resultTemplate.post_template_html,
      card_template_html: resultTemplate.card_template_html,
      home_template_html: resultTemplate.home_template_html,
      archive_path: resultTemplate.archive_path,
      archive_template_html: resultTemplate.archive_template_html,
      archive_per_page: resultTemplate.archive_per_page,
      home_grid_limit: resultTemplate.home_grid_limit,
      related_limit: resultTemplate.related_limit
    });
    report.push(`Đã lưu bộ mẫu "${savedLibraryItem.name}" vào Thư viện dùng chung (đồng bộ D1).`);
  }

  const workflow = analyzeWebsiteTemplateWorkflow(websiteId);

  return {
    template: resultTemplate,
    appliedToWebsite: shouldApply,
    workflow,
    savedLibraryItem,
    detectedTech: {
      framework: tokens.framework,
      isSpa: tokens.isSpa,
      usedHeadlessChrome:
        mainSnap.usedHeadlessChrome ||
        Boolean(archiveSnap?.usedHeadlessChrome) ||
        Boolean(postSnap?.usedHeadlessChrome),
      cssFrameworks: tokens.cssFrameworks,
      fonts: tokens.fonts,
      primaryColor: tokens.primaryColor,
      accentColor: tokens.accentColor,
      bgColor: tokens.bgColor,
      textColor: tokens.textColor
    },
    usedAi,
    report,
    dynamicFieldsMapped: {
      post: collectPlaceholdersUsed(resultTemplate.post_template_html),
      card: collectPlaceholdersUsed(resultTemplate.card_template_html),
      archive: collectPlaceholdersUsed(resultTemplate.archive_template_html),
      home: collectPlaceholdersUsed(resultTemplate.home_template_html)
    }
  };
}
