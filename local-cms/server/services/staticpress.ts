import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DATA_ROOT, db, emitDbMutation, getSetting, getWebsite, setSetting, upsertWebsite } from '../db.js';
import {
  extractTemplatesFromStaticFolder,
  getWebsiteTemplate,
  saveWebsiteTemplate
} from './templates.js';

export interface StaticPressManifestSummary {
  schemaVersion?: number;
  generator?: string;
  generatedAt?: string;
  siteUrl?: string;
  rootRelativeUrls?: boolean;
  builder?: string;
  seoPlugin?: string;
  routePattern?: string;
  samplePostPath?: string | null;
  postCount?: number;
  postPaths?: string[];
  pageCount?: number;
  assetsDirs?: string[];
}

export interface StaticPressJob {
  jobId: string;
  type: 'export' | 'bunny_upload' | 'bunny_download';
  websiteId: string;
  siteUrl?: string;
  outputDir: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  startedAt: string;
  finishedAt?: string;
  exitCode?: number | null;
  logs: string[];
  summary?: string;
  manifest?: StaticPressManifestSummary | null;
  autoActions?: string[];
}

export interface StaticPreviewStatus {
  running: boolean;
  url: string;
  folder: string;
  port: number;
}

const MAX_LOG_LINES = 1500;
const jobs = new Map<string, StaticPressJob>();
const activeProcesses = new Map<string, ChildProcess>();

let previewServer: http.Server | null = null;
let previewFolder = '';
let previewPort = 0;

const PREVIEW_MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.eot': 'application/vnd.ms-fontobject',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.pdf': 'application/pdf'
};

export function getStaticPreviewStatus(): StaticPreviewStatus {
  return {
    running: Boolean(previewServer && previewPort > 0),
    url: previewPort > 0 ? `http://127.0.0.1:${previewPort}/` : '',
    folder: previewFolder,
    port: previewPort
  };
}

export async function startStaticPreviewServer(folderPath: string): Promise<StaticPreviewStatus> {
  const dir = path.resolve((folderPath || '').trim());
  if (!folderPath?.trim() || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw new Error(`Thư mục Static không tồn tại: "${folderPath || '(trống)'}". Hãy Convert WP trước.`);
  }

  // If server is already running, just switch its root folder seamlessly
  if (previewServer && previewPort > 0) {
    previewFolder = dir;
    return getStaticPreviewStatus();
  }

  previewFolder = dir;

  const handler = (req: http.IncomingMessage, res: http.ServerResponse) => {
    try {
      const root = path.resolve(previewFolder);
      const rawUrl = (req.url || '/').split('?')[0].split('#')[0];
      let decoded = '/';
      try {
        decoded = decodeURIComponent(rawUrl);
      } catch {
        decoded = rawUrl;
      }
      const rel = decoded.replace(/^\/+/, '');
      let candidate = path.resolve(root, rel);

      if (!candidate.startsWith(root)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }

      if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
        candidate = path.join(candidate, 'index.html');
      } else if (!fs.existsSync(candidate) && !path.extname(candidate)) {
        const asIndex = path.join(candidate, 'index.html');
        if (fs.existsSync(asIndex)) candidate = asIndex;
      }

      if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) {
        const notFound = path.join(root, '404.html');
        if (fs.existsSync(notFound)) {
          res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
          fs.createReadStream(notFound).pipe(res);
        } else {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end(`404 Not Found: ${decoded}`);
        }
        return;
      }

      const ext = path.extname(candidate).toLowerCase();
      res.writeHead(200, {
        'Content-Type': PREVIEW_MIME[ext] || 'application/octet-stream',
        'Cache-Control': 'no-store'
      });
      fs.createReadStream(candidate).pipe(res);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(err instanceof Error ? err.message : 'Preview server error');
    }
  };

  const listenOn = (port: number) =>
    new Promise<http.Server>((resolve, reject) => {
      const srv = http.createServer(handler);
      srv.once('error', reject);
      srv.listen(port, '127.0.0.1', () => {
        srv.removeListener('error', reject);
        resolve(srv);
      });
    });

  let srv: http.Server;
  try {
    srv = await listenOn(4173);
  } catch {
    srv = await listenOn(0);
  }

  const addr = srv.address();
  previewServer = srv;
  previewPort = typeof addr === 'object' && addr ? addr.port : 4173;
  return getStaticPreviewStatus();
}

export async function stopStaticPreviewServer(): Promise<StaticPreviewStatus> {
  if (previewServer) {
    const srv = previewServer;
    previewServer = null;
    previewPort = 0;
    previewFolder = '';
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
  return getStaticPreviewStatus();
}

export function getDefaultDistRoot(): string {
  const dir = path.join(DATA_ROOT, 'dist-sites');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function isForeignOsPath(p: string): boolean {
  const s = (p || '').trim();
  if (!s) return false;
  if (process.platform === 'win32') {
    return s.startsWith('/') && !s.startsWith('//');
  }
  return /^[A-Za-z]:[\\/]/.test(s);
}

export function resolveStaticPressBinary(): string | null {
  const exeName = process.platform === 'win32' ? 'StaticPress.exe' : 'StaticPress';
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath || '';
  const candidates = [
    process.env.STATICPRESS_BIN || '',
    resourcesPath ? path.join(resourcesPath, 'bin', exeName) : '',
    path.resolve(process.cwd(), '..', 'staticpress-engine', 'target', 'release', exeName),
    path.resolve(process.cwd(), '..', 'staticpress-engine', 'target', 'debug', exeName),
    path.resolve(process.cwd(), 'bin', exeName)
  ].filter(Boolean);

  for (const p of candidates) {
    if (fs.existsSync(p)) {
      if (process.platform !== 'win32') {
        try {
          fs.chmodSync(p, 0o755);
        } catch {
          // ignore if inside read-only macOS app bundle (already +x)
        }
      }
      return p;
    }
  }
  return null;
}

export function stopAllStaticPressProcesses(): void {
  for (const [jobId, proc] of activeProcesses.entries()) {
    try {
      proc.kill();
    } catch {
      // ignore
    }
    activeProcesses.delete(jobId);
  }
}

export function getStaticPressStatus() {
  const binPath = resolveStaticPressBinary();
  return {
    available: Boolean(binPath),
    binaryPath: binPath || '',
    defaultDistRoot: getDefaultDistRoot(),
    preview: getStaticPreviewStatus(),
    jobs: listStaticPressJobs()
  };
}

export function listStaticPressJobs(): StaticPressJob[] {
  return Array.from(jobs.values()).sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, 30);
}

export function getStaticPressJob(jobId: string): StaticPressJob | null {
  return jobs.get(jobId) || null;
}

export function cancelStaticPressJob(jobId: string): boolean {
  const proc = activeProcesses.get(jobId);
  const job = jobs.get(jobId);
  if (!proc || !job) return false;
  try {
    proc.kill();
  } catch {
    // ignore
  }
  activeProcesses.delete(jobId);
  job.status = 'cancelled';
  job.finishedAt = new Date().toISOString();
  appendJobLog(job, '⛔ Đã hủy tiến trình theo yêu cầu người dùng.');
  return true;
}

function appendJobLog(job: StaticPressJob, line: string) {
  const trimmed = line.replace(/\r$/, '');
  if (!trimmed) return;
  job.logs.push(trimmed);
  if (job.logs.length > MAX_LOG_LINES) {
    job.logs.splice(0, job.logs.length - MAX_LOG_LINES);
  }
}

function readManifestFromDir(dir: string): StaticPressManifestSummary | null {
  const manifestPath = path.join(dir, 'staticpress.manifest.json');
  if (!fs.existsSync(manifestPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as StaticPressManifestSummary;
  } catch {
    return null;
  }
}

export async function discoverWpUrls(siteUrl: string): Promise<string[]> {
  const bin = resolveStaticPressBinary();
  if (!bin) {
    throw new Error('Chưa tìm thấy StaticPress engine. Hãy chạy `cargo build --release` trong thư mục staticpress-engine/.');
  }
  const url = siteUrl.trim();
  if (!/^https?:\/\//i.test(url)) {
    throw new Error('URL website phải bắt đầu bằng http:// hoặc https://');
  }

  return new Promise((resolve, reject) => {
    const child = spawn(bin, ['discover', url], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // ignore
      }
      reject(new Error('Quét sitemap quá thời gian (45s).'));
    }, 45_000);

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !stdout.trim()) {
        reject(new Error(stderr.trim() || `StaticPress discover thoát với mã ${code}`));
        return;
      }
      const urls = stdout
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter((s) => /^https?:\/\//i.test(s));
      resolve(urls);
    });
  });
}

export interface StartExportRequest {
  websiteId: string;
  createNewWebsite?: {
    websiteId: string;
    websiteName?: string;
    domain?: string;
    bunnyStorageZone?: string;
    bunnyRegion?: string;
  };
  siteUrl: string;
  outputDir?: string;
  workers?: number;
  incremental?: boolean;
  postcmsSync?: boolean;
  onlyUrl?: string;
  maxPages?: number;
  autoLinkTemplate?: boolean;
  autoExtractTemplate?: boolean;
  autoUpdateRoute?: boolean;
}

function slugFromSiteUrl(siteUrl: string): string {
  try {
    const host = new URL(siteUrl).hostname.replace(/^www\./i, '');
    return host.replace(/[^a-zA-Z0-9-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'new-site';
  } catch {
    return 'new-site';
  }
}

export function startStaticPressExport(req: StartExportRequest): StaticPressJob {
  const bin = resolveStaticPressBinary();
  if (!bin) {
    throw new Error('Chưa tìm thấy StaticPress engine (staticpress-engine/target/release/StaticPress.exe).');
  }
  const siteUrl = req.siteUrl.trim();
  if (!/^https?:\/\//i.test(siteUrl)) {
    throw new Error('URL website WordPress phải bắt đầu bằng https:// hoặc http://');
  }

  let effectiveWebsiteId = (req.websiteId || '').trim();
  const initialAutoActions: string[] = [];

  if (req.createNewWebsite) {
    const newId = (req.createNewWebsite.websiteId || slugFromSiteUrl(siteUrl))
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (!newId) {
      throw new Error('Website ID mới không hợp lệ.');
    }
    const existing = getWebsite(newId);
    if (!existing) {
      const cleanDomain = (req.createNewWebsite.domain || siteUrl).trim().replace(/\/+$/, '');
      const siteName = (req.createNewWebsite.websiteName || newId).trim();
      const zone = (req.createNewWebsite.bunnyStorageZone || newId).trim();
      const region = (req.createNewWebsite.bunnyRegion || 'sg').trim().toLowerCase();
      upsertWebsite({
        website_id: newId,
        website_name: siteName,
        domain: cleanDomain,
        framework: 'static',
        storage_type: 'bunny',
        github_repo: '',
        github_branch: 'main',
        bunny_storage_zone: zone,
        bunny_region: region,
        bunny_pull_zone_id: '',
        json_destination: 'posts',
        image_destination: 'media',
        image_public_base_url: `${cleanDomain}/media`,
        preview_url: cleanDomain,
        cloudflare_pages_project: '',
        website_config_json: '{}',
        publishing_status: 'active',
        template_id: 'NEWS01',
        template_version: '1.0.0',
        route_pattern: '/{slug}',
        origin_type: 'wp_convert'
      });
      initialAutoActions.push(`Đã tự động tạo Website mới "${newId}" (${siteName}) trong PostCMS`);
    }
    effectiveWebsiteId = newId;
  }

  const safeFolderName = (effectiveWebsiteId || slugFromSiteUrl(siteUrl)).replace(/[^a-zA-Z0-9._-]+/g, '-');
  const outputDir = req.outputDir?.trim()
    ? path.resolve(req.outputDir.trim())
    : path.join(getDefaultDistRoot(), safeFolderName);

  const workers = Math.min(Math.max(Number(req.workers) || 4, 1), 16);
  const args: string[] = ['export', siteUrl, '-o', outputDir, '-w', String(workers)];
  if (req.incremental === false) args.push('--no-incremental');
  if (req.postcmsSync === false) {
    args.push('--no-postcms', '--relative-urls');
  }
  if (req.maxPages && req.maxPages > 0) {
    args.push('--max-pages', String(Math.min(req.maxPages, 50_000)));
  }
  if (req.onlyUrl?.trim()) {
    args.push('--only-url', req.onlyUrl.trim());
  }

  const jobId = `SP-EXP-${Date.now()}`;
  const job: StaticPressJob = {
    jobId,
    type: 'export',
    websiteId: effectiveWebsiteId,
    siteUrl,
    outputDir,
    status: 'running',
    startedAt: new Date().toISOString(),
    logs: [
      ...initialAutoActions.map((a) => `✨ ${a}`),
      `🚀 Bắt đầu Convert: ${siteUrl} → ${outputDir} (workers=${workers})`
    ],
    autoActions: [...initialAutoActions]
  };
  jobs.set(jobId, job);

  const child = spawn(bin, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  });
  activeProcesses.set(jobId, child);

  let outBuf = '';
  let errBuf = '';
  child.stdout.on('data', (chunk: Buffer) => {
    outBuf += chunk.toString('utf8');
    const lines = outBuf.split('\n');
    outBuf = lines.pop() || '';
    for (const line of lines) appendJobLog(job, line);
  });
  child.stderr.on('data', (chunk: Buffer) => {
    errBuf += chunk.toString('utf8');
    const lines = errBuf.split('\n');
    errBuf = lines.pop() || '';
    for (const line of lines) appendJobLog(job, `[ERR] ${line}`);
  });

  child.on('error', (err) => {
    activeProcesses.delete(jobId);
    job.status = 'failed';
    job.finishedAt = new Date().toISOString();
    appendJobLog(job, `❌ Không khởi chạy được StaticPress: ${err.message}`);
  });

  child.on('close', (code) => {
    if (outBuf.trim()) appendJobLog(job, outBuf);
    if (errBuf.trim()) appendJobLog(job, `[ERR] ${errBuf}`);
    activeProcesses.delete(jobId);
    if (job.status === 'cancelled') return;

    job.exitCode = code;
    job.finishedAt = new Date().toISOString();
    if (code === 0) {
      job.status = 'completed';
      const manifest = readManifestFromDir(outputDir);
      job.manifest = manifest;

      // Auto-link static folder, route pattern, and template extraction when a Website is selected
      if (effectiveWebsiteId) {
        const site = getWebsite(effectiveWebsiteId);
        if (site) {
          if (req.autoLinkTemplate !== false) {
            const tpl = getWebsiteTemplate(effectiveWebsiteId);
            saveWebsiteTemplate({ ...tpl, static_folder_path: outputDir });
            job.autoActions?.push(`Đã tự động gắn Thư mục Static Local cho "${effectiveWebsiteId}"`);
          }
          if (req.autoUpdateRoute !== false && manifest?.routePattern) {
            db.prepare('UPDATE websites SET route_pattern = ? WHERE website_id = ?').run(
              manifest.routePattern,
              effectiveWebsiteId
            );
            emitDbMutation({ entityType: 'website', entityKey: effectiveWebsiteId });
            job.autoActions?.push(`Đã cập nhật Route Pattern → ${manifest.routePattern}`);
          }
          if (req.autoExtractTemplate) {
            try {
              const extracted = extractTemplatesFromStaticFolder(effectiveWebsiteId, outputDir);
              job.autoActions?.push(`Đã tự trích Template Studio (${extracted.report.length} hạng mục)`);
            } catch (e) {
              job.autoActions?.push(`Cảnh báo trích Template: ${e instanceof Error ? e.message : String(e)}`);
            }
          }
        }
      }
      const lastSummary = [...job.logs].reverse().find((l) => l.startsWith('Hoàn tất!') || l.startsWith('SUMMARY'));
      job.summary = lastSummary || 'Convert hoàn tất.';
    } else {
      job.status = 'failed';
      job.summary = `StaticPress thoát với mã lỗi ${code}`;
    }
  });

  return job;
}

export interface StartBunnyUploadRequest {
  websiteId: string;
  folderPath?: string;
  workers?: number;
  bunnyAccessKey?: string;
}

export interface StartBunnyDownloadRequest {
  websiteId: string;
  folderPath?: string;
  workers?: number;
  bunnyAccessKey?: string;
}

export async function resolveBunnyStorageAccessKey(
  websiteId: string,
  zone: string,
  explicitKey?: string
): Promise<string> {
  const direct = (
    explicitKey?.trim() ||
    getSetting(`BUNNY_STORAGE_KEY_${websiteId}`) ||
    getSetting('BUNNY_STORAGE_KEY') ||
    ''
  ).trim();
  if (direct) return direct;

  // Fallback: auto-fetch zone Password from Bunny Management API using BUNNY_ACCOUNT_KEY
  const accountKey = getSetting('BUNNY_ACCOUNT_KEY').trim();
  if (accountKey) {
    try {
      const resp = await fetch('https://api.bunny.net/storagezone', {
        headers: { AccessKey: accountKey, Accept: 'application/json' }
      });
      if (resp.ok) {
        const zones = (await resp.json()) as Array<{ Name?: string; Password?: string }>;
        const match = zones.find((z) => (z.Name || '').toLowerCase() === zone.toLowerCase());
        if (match?.Password) {
          setSetting(`BUNNY_STORAGE_KEY_${websiteId}`, match.Password);
          return match.Password;
        }
      }
    } catch {
      // fall through to user-facing error
    }
  }
  return '';
}

export async function startStaticPressBunnyUpload(req: StartBunnyUploadRequest): Promise<StaticPressJob> {
  const bin = resolveStaticPressBinary();
  if (!bin) {
    const exeName = process.platform === 'win32' ? 'StaticPress.exe' : 'StaticPress';
    throw new Error(`Chưa tìm thấy StaticPress engine (${exeName}).`);
  }
  const site = getWebsite(req.websiteId);
  if (!site) {
    throw new Error(`Không tìm thấy website "${req.websiteId}".`);
  }
  const tpl = getWebsiteTemplate(req.websiteId);
  const folder = (req.folderPath?.trim() || tpl.static_folder_path || '').trim();
  if (!folder || !fs.existsSync(folder)) {
    throw new Error(`Thư mục Static không tồn tại: "${folder || '(trống)'}". Hãy Convert WP hoặc kéo từ Bunny về trước.`);
  }
  const zone = (site.bunny_storage_zone || '').trim();
  if (!zone) {
    throw new Error(`Website "${req.websiteId}" chưa cấu hình Bunny Storage Zone trong tab Quản lý Websites.`);
  }
  const region = (site.bunny_region || 'sg').trim().toLowerCase();
  const host = !region || region === 'de' ? 'storage.bunnycdn.com' : `${region}.storage.bunnycdn.com`;
  const endpoint = `https://${host}/${zone}`;

  const accessKey = await resolveBunnyStorageAccessKey(req.websiteId, zone, req.bunnyAccessKey);
  if (!accessKey) {
    throw new Error(
      `Thiếu Bunny Storage AccessKey (Password) cho "${req.websiteId}". Hãy nhập vào ô AccessKey bên dưới hoặc lưu Bunny Account API Key trong Cài đặt.`
    );
  }

  const workers = Math.min(Math.max(Number(req.workers) || 6, 1), 16);
  const jobId = `SP-BNY-${Date.now()}`;
  const job: StaticPressJob = {
    jobId,
    type: 'bunny_upload',
    websiteId: req.websiteId,
    outputDir: folder,
    status: 'running',
    startedAt: new Date().toISOString(),
    logs: [`☁ Bắt đầu Upload toàn bộ thư mục Static (${folder}) → ${endpoint} (workers=${workers})`]
  };
  jobs.set(jobId, job);

  const child = spawn(bin, ['bunny-upload', folder, '--endpoint', endpoint, '-w', String(workers)], {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    env: {
      ...process.env,
      BUNNY_ACCESS_KEY: accessKey
    }
  });
  activeProcesses.set(jobId, child);

  let outBuf = '';
  let errBuf = '';
  child.stdout.on('data', (chunk: Buffer) => {
    outBuf += chunk.toString('utf8');
    const lines = outBuf.split('\n');
    outBuf = lines.pop() || '';
    for (const line of lines) appendJobLog(job, line);
  });
  child.stderr.on('data', (chunk: Buffer) => {
    errBuf += chunk.toString('utf8');
    const lines = errBuf.split('\n');
    errBuf = lines.pop() || '';
    for (const line of lines) appendJobLog(job, `[ERR] ${line}`);
  });

  child.on('error', (err) => {
    activeProcesses.delete(jobId);
    job.status = 'failed';
    job.finishedAt = new Date().toISOString();
    appendJobLog(job, `❌ Lỗi khởi chạy upload Bunny: ${err.message}`);
  });

  child.on('close', (code) => {
    if (outBuf.trim()) appendJobLog(job, outBuf);
    if (errBuf.trim()) appendJobLog(job, `[ERR] ${errBuf}`);
    activeProcesses.delete(jobId);
    if (job.status === 'cancelled') return;

    job.exitCode = code;
    job.finishedAt = new Date().toISOString();
    job.status = code === 0 ? 'completed' : 'failed';
    const lastSummary = [...job.logs].reverse().find((l) => l.startsWith('SUMMARY'));
    job.summary = lastSummary || (code === 0 ? 'Upload Bunny hoàn tất.' : `Upload thất bại (mã ${code}).`);
  });

  return job;
}

export async function startStaticPressBunnyDownload(req: StartBunnyDownloadRequest): Promise<StaticPressJob> {
  const bin = resolveStaticPressBinary();
  if (!bin) {
    const exeName = process.platform === 'win32' ? 'StaticPress.exe' : 'StaticPress';
    throw new Error(`Chưa tìm thấy StaticPress engine (${exeName}).`);
  }
  const site = getWebsite(req.websiteId);
  if (!site) {
    throw new Error(`Không tìm thấy website "${req.websiteId}".`);
  }
  const zone = (site.bunny_storage_zone || '').trim();
  if (!zone) {
    throw new Error(`Website "${req.websiteId}" chưa cấu hình Bunny Storage Zone trong tab Quản lý Websites.`);
  }
  const region = (site.bunny_region || 'sg').trim().toLowerCase();
  const host = !region || region === 'de' ? 'storage.bunnycdn.com' : `${region}.storage.bunnycdn.com`;
  const endpoint = `https://${host}/${zone}`;

  const accessKey = await resolveBunnyStorageAccessKey(req.websiteId, zone, req.bunnyAccessKey);
  if (!accessKey) {
    throw new Error(
      `Thiếu Bunny Storage AccessKey (Password) cho "${req.websiteId}". Hãy nhập vào ô AccessKey bên dưới hoặc lưu Bunny Account API Key trong Cài đặt.`
    );
  }

  const tpl = getWebsiteTemplate(req.websiteId);
  const rawCandidate = (req.folderPath?.trim() || tpl.static_folder_path || '').trim();
  const safeFolder =
    rawCandidate && !isForeignOsPath(rawCandidate)
      ? path.resolve(rawCandidate)
      : path.join(getDefaultDistRoot(), site.website_id);
  if (!fs.existsSync(safeFolder)) {
    fs.mkdirSync(safeFolder, { recursive: true });
  }

  const workers = Math.min(Math.max(Number(req.workers) || 8, 1), 16);
  const jobId = `SP-PULL-${Date.now()}`;
  const job: StaticPressJob = {
    jobId,
    type: 'bunny_download',
    websiteId: req.websiteId,
    outputDir: safeFolder,
    status: 'running',
    startedAt: new Date().toISOString(),
    logs: [`⬇ Bắt đầu kéo toàn bộ Static từ ${endpoint} → ${safeFolder} (workers=${workers})`],
    autoActions: []
  };
  jobs.set(jobId, job);

  const child = spawn(bin, ['bunny-download', safeFolder, '--endpoint', endpoint, '-w', String(workers)], {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    env: {
      ...process.env,
      BUNNY_ACCESS_KEY: accessKey
    }
  });
  activeProcesses.set(jobId, child);

  let outBuf = '';
  let errBuf = '';
  child.stdout.on('data', (chunk: Buffer) => {
    outBuf += chunk.toString('utf8');
    const lines = outBuf.split('\n');
    outBuf = lines.pop() || '';
    for (const line of lines) appendJobLog(job, line);
  });
  child.stderr.on('data', (chunk: Buffer) => {
    errBuf += chunk.toString('utf8');
    const lines = errBuf.split('\n');
    errBuf = lines.pop() || '';
    for (const line of lines) appendJobLog(job, `[ERR] ${line}`);
  });

  child.on('error', (err) => {
    activeProcesses.delete(jobId);
    job.status = 'failed';
    job.finishedAt = new Date().toISOString();
    appendJobLog(job, `❌ Lỗi khởi chạy kéo Static từ Bunny: ${err.message}`);
  });

  child.on('close', (code) => {
    if (outBuf.trim()) appendJobLog(job, outBuf);
    if (errBuf.trim()) appendJobLog(job, `[ERR] ${errBuf}`);
    activeProcesses.delete(jobId);
    if (job.status === 'cancelled') return;

    job.exitCode = code;
    job.finishedAt = new Date().toISOString();
    if (code === 0) {
      job.status = 'completed';
      const currentTpl = getWebsiteTemplate(req.websiteId);
      saveWebsiteTemplate({ ...currentTpl, static_folder_path: safeFolder });
      job.autoActions?.push(`Đã gắn Thư mục Static Local (${safeFolder}) cho "${req.websiteId}"`);
      const manifest = readManifestFromDir(safeFolder);
      if (manifest) {
        job.manifest = manifest;
      }
      const lastSummary = [...job.logs].reverse().find((l) => l.startsWith('SUMMARY'));
      job.summary = lastSummary || 'Kéo Static từ Bunny hoàn tất.';
    } else {
      job.status = 'failed';
      job.summary = `Kéo Static từ Bunny thất bại (mã ${code}).`;
    }
  });

  return job;
}
