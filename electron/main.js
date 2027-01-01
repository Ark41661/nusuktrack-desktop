/**
 * Electron Main Process — NusukTrack Desktop
 * - Menjalankan Embedded Host API Server (Express + SQLite) di port 8484
 * - Mendukung Auto-Update Hybrid:
 *   1. Internet (GitHub Releases: Ark41661/nusuktrack-desktop) — Opsional
 *   2. LAN Host Feed (http://<IP-HOST>:8484/updates) — Offline-ready
 * - Auto-backup SQLite saat aplikasi ditutup
 */

const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const { DatabaseManager } = require('../server/db');
const { createServerApp, getLocalLanIps } = require('../server/app');

let mainWindow = null;
let dbManager = null;
let httpServer = null;
let updateInterval = null;
let isManualUpdateCheck = false;
let latestUpdateState = null;

function getConfigPath() {
  return path.join(app.getPath('userData'), 'client-config.json');
}

function readLocalConfig() {
  const defaultCfg = {
    mode: 'host', // 'host' | 'client'
    role: 'admin', // 'admin' | 'koordinator'
    hostUrl: 'http://127.0.0.1:8484',
    lanPort: 8484,
    autoUpdateInternet: true, // Opsional: cek update via GitHub Releases
    autoBackupOnClose: true
  };
  try {
    const p = getConfigPath();
    if (fs.existsSync(p)) {
      return { ...defaultCfg, ...JSON.parse(fs.readFileSync(p, 'utf8')) };
    }
  } catch (e) {
    console.error('Gagal baca config lokal:', e);
  }
  return defaultCfg;
}

function saveLocalConfig(partial) {
  const next = { ...readLocalConfig(), ...partial };
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(getConfigPath(), JSON.stringify(next, null, 2), 'utf8');
  return next;
}

function sendUpdateStatus(payload) {
  latestUpdateState = payload;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('updater:status', payload);
  }
}

async function runUpdateCheck({ source = 'github', hostUrl = '', manual = false } = {}) {
  if (!app.isPackaged) {
    if (manual) {
      sendUpdateStatus({
        state: 'info',
        manual: true,
        message: 'Mode uji coba: Auto-update aktif otomatis pada versi installer (.exe).'
      });
    }
    return { ok: false, message: 'Mode development' };
  }

  isManualUpdateCheck = manual;
  try {
    if (source === 'lan' && hostUrl) {
      const cleanHost = hostUrl.replace(/\/+$/, '');
      autoUpdater.setFeedURL({ provider: 'generic', url: `${cleanHost}/updates` });
    } else {
      autoUpdater.setFeedURL({
        provider: 'github',
        owner: 'Ark41661',
        repo: 'nusuktrack-desktop'
      });
    }
    const res = await autoUpdater.checkForUpdates();
    return { ok: true, version: res?.updateInfo?.version || app.getVersion() };
  } catch (err) {
    if (manual) {
      sendUpdateStatus({
        state: 'error',
        manual: true,
        message: 'Belum bisa terhubung ke server pembaruan. Pastikan koneksi internet/LAN aktif lalu coba lagi.'
      });
    }
    return { ok: false, message: err.message };
  }
}

async function startEmbeddedHostServer(port = 8484) {
  if (httpServer) return;
  const dataDir = path.join(app.getPath('userData'), 'nusuktrack-data');
  dbManager = new DatabaseManager(dataDir);
  await dbManager.init();

  const expressApp = createServerApp(dbManager, { appVersion: app.getVersion() });
  await new Promise((resolve, reject) => {
    httpServer = expressApp
      .listen(port, '0.0.0.0', () => {
        console.log(`NusukTrack Host Server aktif di port ${port}`);
        resolve();
      })
      .on('error', reject);
  });
}

function setupAutoUpdater() {
  // Unduh otomatis diam-diam di latar belakang agar saat siap user tinggal 1 klik (tanpa install ulang)
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    if (isManualUpdateCheck) {
      sendUpdateStatus({
        state: 'checking',
        manual: true,
        message: 'Sedang memeriksa apakah ada versi terbaru...'
      });
    }
  });

  autoUpdater.on('update-available', (info) => {
    sendUpdateStatus({
      state: 'available',
      version: info.version,
      releaseDate: info.releaseDate,
      percent: 0,
      message: `Versi baru v${info.version} ditemukan! Sedang mengunduh di latar belakang...`
    });
  });

  autoUpdater.on('update-not-available', (info) => {
    if (isManualUpdateCheck) {
      sendUpdateStatus({
        state: 'not-available',
        manual: true,
        version: info?.version || app.getVersion(),
        message: `Aplikasi Anda sudah versi paling baru (v${app.getVersion()}).`
      });
    }
    isManualUpdateCheck = false;
  });

  autoUpdater.on('download-progress', (progress) => {
    const pct = Math.max(0, Math.min(100, Math.round(progress.percent || 0)));
    sendUpdateStatus({
      state: 'downloading',
      version: latestUpdateState?.version || '',
      percent: pct,
      message: `Menyiapkan pembaruan (${pct}%)... Anda tetap bisa bekerja seperti biasa.`
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    isManualUpdateCheck = false;
    sendUpdateStatus({
      state: 'downloaded',
      version: info.version,
      percent: 100,
      message: `Pembaruan v${info.version} sudah siap dipasang!`
    });
  });

  autoUpdater.on('error', () => {
    // Saat cek berkala di latar belakang (offline), jangan munculkan pesan error yang mengganggu
    if (isManualUpdateCheck) {
      sendUpdateStatus({
        state: 'error',
        manual: true,
        message: 'Belum bisa memeriksa pembaruan. Pastikan internet atau jaringan LAN aktif.'
      });
    }
    isManualUpdateCheck = false;
  });
}

async function createWindow() {
  const cfg = readLocalConfig();
  if (cfg.mode === 'host') {
    try {
      await startEmbeddedHostServer(cfg.lanPort || 8484);
    } catch (err) {
      console.error('Gagal memulai Host Server:', err);
    }
  }

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    title: `NusukTrack Desktop v${app.getVersion()}`,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.setMenuBarVisibility(false);

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    await mainWindow.loadURL(devUrl);
  } else {
    await mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  // Cek pembaruan otomatis saat pertama kali dibuka + berkala setiap 30 menit (siang hari)
  if (app.isPackaged && cfg.autoUpdateInternet) {
    const triggerAutoCheck = () => {
      const currentCfg = readLocalConfig();
      if (!currentCfg.autoUpdateInternet) return;
      // Jangan cek lagi jika pembaruan sudah selesai diunduh
      if (latestUpdateState?.state === 'downloaded' || latestUpdateState?.state === 'downloading') return;
      runUpdateCheck({ source: 'github', manual: false }).catch(() => {});
    };

    setTimeout(triggerAutoCheck, 3500);
    if (updateInterval) clearInterval(updateInterval);
    updateInterval = setInterval(triggerAutoCheck, 30 * 60 * 1000); // Setiap 30 menit
  }
}

app.whenReady().then(async () => {
  setupAutoUpdater();
  await createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  if (updateInterval) clearInterval(updateInterval);
  const cfg = readLocalConfig();
  if (dbManager && cfg.autoBackupOnClose) {
    try {
      const folder = dbManager.getSetting('backup_folder', dbManager.backupDir);
      dbManager.createBackup(folder);
    } catch (e) {
      console.error('Auto-backup saat keluar gagal:', e);
    }
  }
  if (httpServer) {
    httpServer.close();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ==================== IPC HANDLERS ====================
ipcMain.handle('app:get-info', () => {
  return {
    version: app.getVersion(),
    isPackaged: app.isPackaged,
    userDataDir: app.getPath('userData'),
    lanIps: getLocalLanIps(),
    config: readLocalConfig()
  };
});

ipcMain.handle('app:save-config', async (_event, partial) => {
  const next = saveLocalConfig(partial);
  if (next.mode === 'host' && !httpServer) {
    await startEmbeddedHostServer(next.lanPort || 8484);
  }
  return next;
});

ipcMain.handle('dialog:select-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory']
  });
  if (result.canceled || !result.filePaths.length) return null;
  return result.filePaths[0];
});

ipcMain.handle('shell:open-path', async (_event, targetPath) => {
  if (targetPath && fs.existsSync(targetPath)) {
    await shell.openPath(targetPath);
    return true;
  }
  return false;
});

ipcMain.handle('updater:check', async (_event, { source = 'github', hostUrl = '' } = {}) => {
  return runUpdateCheck({ source, hostUrl, manual: true });
});

ipcMain.handle('updater:download', async () => {
  try {
    await autoUpdater.downloadUpdate();
    return { ok: true };
  } catch (err) {
    return { ok: false, message: err.message };
  }
});

ipcMain.handle('updater:install', () => {
  // isSilent = true (tanpa jendela wizard Next-Next / bukan install ulang), isForceRunAfter = true (otomatis buka lagi)
  autoUpdater.quitAndInstall(true, true);
  return { ok: true };
});
