import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const GITHUB_OWNER = 'TonyTaii';
const GITHUB_REPO = 'PostCMS';
const GITHUB_RELEASES_API = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;

export interface AppUpdateInfo {
  currentVersion: string;
  currentCommit: string;
  mode: 'git' | 'packaged';
  platform: string;
  updateAvailable: boolean;
  latestVersion: string;
  latestCommit: string;
  commitsBehind: number;
  changelog: string[];
  releaseUrl: string;
  installerUrl: string;
  installerName: string;
  checkedAt: string;
  note?: string;
}

export interface AppUpdateJobStatus {
  state: 'idle' | 'checking' | 'updating' | 'ready_to_restart' | 'error';
  progress: number;
  step: string;
  error: string;
  downloadedInstallerPath?: string;
  updatedAt: number;
}

let updateJobStatus: AppUpdateJobStatus = {
  state: 'idle',
  progress: 0,
  step: '',
  error: '',
  updatedAt: 0
};

let cachedCheck: AppUpdateInfo | null = null;

function setJobStatus(patch: Partial<AppUpdateJobStatus>) {
  updateJobStatus = {
    ...updateJobStatus,
    ...patch,
    updatedAt: Date.now()
  };
}

export function getAppUpdateJobStatus(): AppUpdateJobStatus {
  return { ...updateJobStatus };
}

function getLocalCmsDir(): string {
  const cwd = process.cwd();
  if (fs.existsSync(path.join(cwd, 'package.json'))) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8')) as { name?: string };
      if (pkg.name === 'postcms-local-cms') return cwd;
    } catch {
      // fall through
    }
  }
  const nested = path.join(cwd, 'local-cms');
  if (fs.existsSync(path.join(nested, 'package.json'))) return nested;
  return cwd;
}

function getCurrentVersion(): string {
  const envVer = (process.env.POSTCMS_APP_VERSION || '').trim();
  if (envVer) return envVer;

  const candidates: string[] = [];
  try {
    const here = path.dirname(fileURLToPath(import.meta.url));
    candidates.push(path.resolve(here, '..', 'package.json'));
    candidates.push(path.resolve(here, '..', '..', 'package.json'));
  } catch {
    // ignore
  }
  candidates.push(path.join(getLocalCmsDir(), 'package.json'));

  for (const pkgPath of candidates) {
    try {
      if (!fs.existsSync(pkgPath)) continue;
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { name?: string; version?: string };
      if (pkg.version && (!pkg.name || pkg.name === 'postcms-local-cms')) {
        return pkg.version;
      }
    } catch {
      // try next candidate
    }
  }
  return '1.3.1';
}

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

async function runGit(args: string[], cwd: string, timeoutMs = 15_000): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    timeout: timeoutMs,
    windowsHide: true
  });
  return stdout.trim();
}

async function detectGitRepoRoot(): Promise<string | null> {
  if (process.env.POSTCMS_PACKAGED === '1') return null;
  try {
    const root = await runGit(['rev-parse', '--show-toplevel'], getLocalCmsDir(), 4000);
    return root || null;
  } catch {
    return null;
  }
}

export async function checkForAppUpdate(forceRefresh = false): Promise<AppUpdateInfo> {
  if (!forceRefresh && cachedCheck && Date.now() - new Date(cachedCheck.checkedAt).getTime() < 5 * 60_000) {
    return cachedCheck;
  }

  const currentVersion = getCurrentVersion();
  const gitRoot = await detectGitRepoRoot();
  const mode: 'git' | 'packaged' = gitRoot ? 'git' : 'packaged';
  let currentCommit = '';
  let latestCommit = '';
  let commitsBehind = 0;
  let changelog: string[] = [];
  let latestVersion = currentVersion;
  let releaseUrl = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`;
  let installerUrl = '';
  let installerName = '';
  let note = '';

  if (gitRoot) {
    try {
      currentCommit = await runGit(['rev-parse', '--short', 'HEAD'], gitRoot, 4000);
      await runGit(['fetch', 'origin', 'main', '--quiet'], gitRoot, 12_000);
      latestCommit = await runGit(['rev-parse', '--short', 'origin/main'], gitRoot, 4000);
      const countStr = await runGit(['rev-list', '--count', 'HEAD..origin/main'], gitRoot, 4000);
      commitsBehind = parseInt(countStr, 10) || 0;
      if (commitsBehind > 0) {
        const logOut = await runGit(['log', 'HEAD..origin/main', '--pretty=format:%h · %s', '-n', '8'], gitRoot, 4000);
        changelog = logOut ? logOut.split(/\r?\n/).filter(Boolean) : [];
      }
    } catch (err) {
      note = `Không thể kiểm tra git origin/main: ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  // Also query latest GitHub Release (covers Packaged Electron installs & shows official version tags)
  try {
    const resp = await fetch(GITHUB_RELEASES_API, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'PostCMS-Studio-Updater'
      },
      signal: AbortSignal.timeout(8_000)
    });
    if (resp.ok) {
      const rel = (await resp.json()) as {
        tag_name?: string;
        html_url?: string;
        body?: string;
        assets?: Array<{ name?: string; browser_download_url?: string }>;
      };
      if (rel.tag_name) {
        const tagVer = rel.tag_name.replace(/^v/i, '');
        if (compareSemver(tagVer, latestVersion) > 0) {
          latestVersion = tagVer;
        }
      }
      if (rel.html_url) releaseUrl = rel.html_url;
      if (mode === 'packaged' && rel.body) {
        changelog = rel.body
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(0, 8);
      }
      const assets = Array.isArray(rel.assets) ? rel.assets : [];
      const wantedExt = process.platform === 'darwin' ? '.dmg' : '.exe';
      const match =
        assets.find((a) => (a.name || '').toLowerCase().endsWith(wantedExt)) ||
        assets.find((a) => (a.name || '').toLowerCase().endsWith('.zip'));
      if (match?.browser_download_url) {
        installerUrl = match.browser_download_url;
        installerName = match.name || '';
      }
    }
  } catch {
    // Non-fatal if offline or no GitHub Release created yet
  }

  const semverNewer = compareSemver(latestVersion, currentVersion) > 0;
  const updateAvailable = mode === 'git' ? commitsBehind > 0 || semverNewer : semverNewer;

  const info: AppUpdateInfo = {
    currentVersion,
    currentCommit,
    mode,
    platform: process.platform,
    updateAvailable,
    latestVersion,
    latestCommit,
    commitsBehind,
    changelog,
    releaseUrl,
    installerUrl,
    installerName,
    checkedAt: new Date().toISOString(),
    ...(note ? { note } : {})
  };
  cachedCheck = info;
  return info;
}

export async function applyAppUpdateInApp(): Promise<AppUpdateJobStatus> {
  if (updateJobStatus.state === 'updating') {
    return getAppUpdateJobStatus();
  }

  setJobStatus({ state: 'updating', progress: 5, step: 'Đang kiểm tra nguồn cập nhật...', error: '' });
  try {
    const info = await checkForAppUpdate(true);
    const gitRoot = await detectGitRepoRoot();

    if (gitRoot && info.mode === 'git') {
      setJobStatus({ progress: 20, step: 'Bước 1/3: Đang tải mã nguồn mới từ GitHub (git pull --ff-only)...' });
      const beforePkg = fs.readFileSync(path.join(getLocalCmsDir(), 'package.json'), 'utf8');
      await runGit(['pull', '--ff-only', 'origin', 'main'], gitRoot, 45_000);
      const afterPkg = fs.readFileSync(path.join(getLocalCmsDir(), 'package.json'), 'utf8');

      const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
      const cmsDir = getLocalCmsDir();

      if (beforePkg !== afterPkg) {
        setJobStatus({ progress: 45, step: 'Bước 2/3: Đang cập nhật thư viện mới (npm install)...' });
        await execFileAsync(npmCmd, ['install', '--no-audit', '--no-fund'], {
          cwd: cmsDir,
          timeout: 180_000,
          windowsHide: true
        });
      }

      setJobStatus({ progress: 70, step: 'Bước 3/3: Đang biên dịch lại giao diện & server (npm run build:all)...' });
      await execFileAsync(npmCmd, ['run', 'build:all'], {
        cwd: cmsDir,
        timeout: 180_000,
        windowsHide: true
      });

      cachedCheck = null;
      setJobStatus({
        state: 'ready_to_restart',
        progress: 100,
        step: 'Cập nhật hoàn tất! Bấm "Khởi động lại App" để áp dụng phiên bản mới.',
        error: ''
      });
      return getAppUpdateJobStatus();
    }

    // Packaged Electron mode: download installer from GitHub Releases and launch it
    if (!info.installerUrl) {
      throw new Error(
        'Chưa có file cài đặt (.exe/.dmg) trên GitHub Releases cho hệ điều hành này. Bạn có thể mở trang Releases để tải thủ công.'
      );
    }

    setJobStatus({ progress: 25, step: `Đang tải bộ cài đặt ${info.installerName || 'mới nhất'} từ GitHub...` });
    const resp = await fetch(info.installerUrl, {
      redirect: 'follow',
      signal: AbortSignal.timeout(180_000)
    });
    if (!resp.ok) throw new Error(`Tải bộ cài thất bại (HTTP ${resp.status})`);
    const arrBuf = await resp.arrayBuffer();
    const outDir = path.join(os.tmpdir(), 'PostCMS-Updates');
    fs.mkdirSync(outDir, { recursive: true });
    const outFile = path.join(outDir, info.installerName || `PostCMS-Update-${info.latestVersion}${process.platform === 'darwin' ? '.dmg' : '.exe'}`);
    fs.writeFileSync(outFile, Buffer.from(arrBuf));

    const openInstaller = (globalThis as { __postcmsOpenPath?: (p: string) => void }).__postcmsOpenPath;
    if (openInstaller) {
      openInstaller(outFile);
    }

    setJobStatus({
      state: 'ready_to_restart',
      progress: 100,
      step: `Đã tải xong bộ cài đặt tại ${outFile}. Hãy chạy bộ cài để hoàn tất cập nhật!`,
      downloadedInstallerPath: outFile,
      error: ''
    });
    return getAppUpdateJobStatus();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    setJobStatus({
      state: 'error',
      progress: 0,
      step: 'Cập nhật thất bại',
      error: msg
    });
    return getAppUpdateJobStatus();
  }
}

export function triggerAppRestart(): { mode: 'electron' | 'node'; message: string } {
  const electronRelaunch = (globalThis as { __postcmsRelaunch?: () => void }).__postcmsRelaunch;
  if (electronRelaunch) {
    setTimeout(() => electronRelaunch(), 350);
    return { mode: 'electron', message: 'Đang khởi động lại PostCMS Studio Desktop...' };
  }

  // Standalone Node server restart (spawns detached fresh process on same port and exits current process)
  const cmsDir = getLocalCmsDir();
  const serverBundle = path.join(cmsDir, 'dist-server', 'server.mjs');
  if (fs.existsSync(serverBundle)) {
    setTimeout(() => {
      const child = spawn(process.execPath, [serverBundle], {
        cwd: cmsDir,
        env: process.env,
        detached: true,
        stdio: 'ignore'
      });
      child.unref();
      process.exit(0);
    }, 450);
    return { mode: 'node', message: 'Đang khởi động lại server PostCMS... Trang sẽ tự tải lại sau vài giây.' };
  }
  return { mode: 'node', message: 'Hãy khởi động lại lệnh npm start trong terminal.' };
}
