import { app, BrowserWindow, shell } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server/api.js';
import { startScheduler } from '../server/fetcher.js';
import { getDb, DEFAULT_PORT } from '../server/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
app.setName('EasyRSS');

// 桌面版数据放在应用 userData 下，与命令行版（~/.easyrss）隔离
process.env.EASYRSS_DATA = path.join(app.getPath('userData'), 'data');

let mainWindow = null;
let serverPort = 0;

async function startServer() {
  const expressApp = await createApp(process.env.EASYRSS_DATA);
  for (let port = DEFAULT_PORT; port < DEFAULT_PORT + 20; port++) {
    const ok = await new Promise((resolve) => {
      const srv = expressApp.listen(port, '127.0.0.1');
      srv.once('listening', () => resolve(port));
      srv.once('error', () => resolve(null));
    });
    if (ok) return ok;
  }
  throw new Error('找不到可用端口');
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      serverPort = await startServer();
    } catch (e) {
      console.error('启动服务失败:', e);
      app.quit();
      return;
    }
    startScheduler(await getDb(process.env.EASYRSS_DATA));

    mainWindow = new BrowserWindow({
      width: 1440,
      height: 900,
      minWidth: 1024,
      minHeight: 640,
      title: 'EasyRSS',
      backgroundColor: '#f5f6f8',
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    const base = `http://127.0.0.1:${serverPort}`;
    mainWindow.loadURL(base);

    // 所有外链交给系统浏览器
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      shell.openExternal(url);
      return { action: 'deny' };
    });
    mainWindow.webContents.on('will-navigate', (e, url) => {
      if (!url.startsWith(base)) {
        e.preventDefault();
        shell.openExternal(url);
      }
    });
    mainWindow.on('closed', () => { mainWindow = null; });
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}