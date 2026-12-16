import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { app, BrowserWindow, dialog, Menu, shell } from 'electron';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow = null;
let serverHandle = null;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

function getStaticPressBinPath() {
  const exeName = process.platform === 'win32' ? 'StaticPress.exe' : 'StaticPress';
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'bin', exeName);
  }
  const devCandidates = [
    path.resolve(__dirname, '..', '..', 'staticpress-engine', 'target', 'release', exeName),
    path.resolve(__dirname, '..', '..', 'staticpress-engine', 'target', 'debug', exeName)
  ];
  return devCandidates.find((p) => fs.existsSync(p)) || devCandidates[0];
}

async function startBackend() {
  if (serverHandle) return serverHandle;

  // Packaged app uses OS-standard writable userData folder (critical for macOS read-only .app bundles)
  if (app.isPackaged) {
    process.env.POSTCMS_DATA_DIR = app.getPath('userData');
    process.env.POSTCMS_PACKAGED = '1';
  }
  process.env.POSTCMS_APP_VERSION = app.getVersion();
  globalThis.__postcmsRelaunch = () => {
    app.relaunch();
    app.exit(0);
  };
  globalThis.__postcmsOpenPath = (filePath) => {
    void shell.openPath(filePath);
  };
  process.env.POSTCMS_CLIENT_DIST = path.resolve(__dirname, '..', 'dist');
  process.env.STATICPRESS_BIN = getStaticPressBinPath();
  process.env.POSTCMS_NO_AUTOSTART = '1';

  const serverEntry = path.resolve(__dirname, '..', 'dist-server', 'server.mjs');
  if (!fs.existsSync(serverEntry)) {
    throw new Error(`Không tìm thấy server bundle tại ${serverEntry}. Hãy chạy npm run build:server trước.`);
  }

  const mod = await import(pathToFileURL(serverEntry).href);
  const preferredPort = Number(process.env.PORT || '3000');
  serverHandle = await mod.startServer(preferredPort);
  return serverHandle;
}

function setupAppMenu() {
  if (process.platform === 'darwin') {
    const template = [
      {
        label: app.name,
        submenu: [
          { role: 'about' },
          { type: 'separator' },
          { role: 'services' },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          { type: 'separator' },
          { role: 'quit' }
        ]
      },
      {
        label: 'Edit',
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' }
        ]
      },
      {
        label: 'View',
        submenu: [
          { role: 'reload' },
          { role: 'forceReload' },
          { role: 'toggleDevTools' },
          { type: 'separator' },
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { type: 'separator' },
          { role: 'togglefullscreen' }
        ]
      },
      {
        label: 'Window',
        submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'close' }]
      }
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  } else {
    Menu.setApplicationMenu(null);
  }
}

async function createMainWindow() {
  const srv = await startBackend();
  const appUrl = `http://127.0.0.1:${srv.port}`;

  mainWindow = new BrowserWindow({
    width: 1400,
    height: 880,
    minWidth: 1024,
    minHeight: 680,
    title: 'PostCMS Studio',
    show: false,
    autoHideMenuBar: process.platform !== 'darwin',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  // Open Preview Live Server & external URLs (Bunny CDN, WordPress, etc.) in the user's real browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(appUrl);
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  setupAppMenu();
  try {
    await createMainWindow();
  } catch (err) {
    const message = err instanceof Error ? err.stack || err.message : String(err);
    dialog.showErrorBox('PostCMS Studio — Lỗi khởi động', message);
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    void createMainWindow();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', async () => {
  if (serverHandle) {
    const handle = serverHandle;
    serverHandle = null;
    try {
      await handle.close();
    } catch {
      // ignore shutdown error
    }
  }
});
