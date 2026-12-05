const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, ipcMain, dialog, Menu, safeStorage } = require('electron');

const APP_DISPLAY_VERSION = '1.4';
const APP_ICON_PATH = path.join(__dirname, '..', '..', 'assets', 'icon.png');
const { SettingsStore } = require('./settingsStore');
const { ConnectionManager } = require('./connectionManager');
const sessionExchange = require('./sessionExchange');

let mainWindow = null;
let settingsStore = null;
let connectionManager = null;

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function buildApplicationMenu() {
  const isMac = process.platform === 'darwin';

  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about', label: '關於 FakePutty' },
              { type: 'separator' },
              {
                label: '外觀與字體設定...',
                accelerator: 'CmdOrCtrl+,',
                click: () => sendToRenderer('menu:action', { type: 'open-settings' })
              },
              { type: 'separator' },
              { role: 'hide', label: '隱藏 FakePutty' },
              { role: 'hideOthers', label: '隱藏其他' },
              { role: 'unhide', label: '全部顯示' },
              { type: 'separator' },
              { role: 'quit', label: '結束 FakePutty' }
            ]
          }
        ]
      : []),
    {
      label: '檔案',
      submenu: [
        {
          label: '新增站台',
          accelerator: 'CmdOrCtrl+N',
          click: () => sendToRenderer('menu:action', { type: 'new-site' })
        },
        {
          label: '站台管理...',
          accelerator: 'CmdOrCtrl+M',
          click: () => sendToRenderer('menu:action', { type: 'open-site-manager' })
        },
        { type: 'separator' },
        {
          label: '匯入伺服器清單 (FakeWinScp / WinSCP / JSON)...',
          accelerator: 'CmdOrCtrl+I',
          click: () => sendToRenderer('menu:action', { type: 'import-sessions' })
        },
        {
          label: '匯出伺服器清單 (相容 FakeWinScp)...',
          accelerator: 'CmdOrCtrl+E',
          click: () => sendToRenderer('menu:action', { type: 'export-sessions' })
        },
        ...(!isMac
          ? [
              {
                label: '外觀與字體設定...',
                accelerator: 'CmdOrCtrl+,',
                click: () => sendToRenderer('menu:action', { type: 'open-settings' })
              }
            ]
          : []),
        { type: 'separator' },
        isMac ? { role: 'close', label: '關閉視窗' } : { role: 'quit', label: '結束' }
      ]
    },
    {
      label: '編輯',
      submenu: [
        { role: 'copy', label: '複製' },
        { role: 'paste', label: '貼上' },
        { role: 'selectAll', label: '全選' }
      ]
    },
    {
      label: '檢視',
      submenu: [
        {
          label: '放大終端機字體',
          accelerator: 'CmdOrCtrl+=',
          click: () => sendToRenderer('menu:action', { type: 'font-increase' })
        },
        {
          label: '縮小終端機字體',
          accelerator: 'CmdOrCtrl+-',
          click: () => sendToRenderer('menu:action', { type: 'font-decrease' })
        },
        {
          label: '重設字體大小 (14px)',
          accelerator: 'CmdOrCtrl+0',
          click: () => sendToRenderer('menu:action', { type: 'font-reset' })
        },
        { type: 'separator' },
        {
          label: '切換側邊欄',
          accelerator: 'CmdOrCtrl+B',
          click: () => sendToRenderer('menu:action', { type: 'toggle-sidebar' })
        }
      ]
    }
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 840,
    minHeight: 540,
    backgroundColor: '#121417',
    title: `FakePutty v${APP_DISPLAY_VERSION}`,
    icon: APP_ICON_PATH,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers() {
  ipcMain.handle('settings:get', () => settingsStore.getSettings());

  ipcMain.handle('settings:updateAppearance', (_event, partial) => {
    return settingsStore.updateAppearance(partial);
  });

  ipcMain.handle('settings:saveSession', (_event, session) => {
    return settingsStore.saveSession(session);
  });

  ipcMain.handle('settings:deleteSession', (_event, sessionId) => {
    return settingsStore.deleteSession(sessionId);
  });

  ipcMain.handle('sessions:export', async () => {
    const sessions = settingsStore.getAllSessionsWithSecrets();
    if (!sessions.length) {
      await dialog.showMessageBox(mainWindow, {
        type: 'info',
        title: '匯出伺服器清單',
        message: '目前沒有已儲存的工作階段可匯出。',
        noLink: true
      });
      return { canceled: true };
    }

    const res = await dialog.showSaveDialog(mainWindow, {
      title: '匯出伺服器清單（相容 FakeWinScp / WinSCP）',
      defaultPath: path.join(app.getPath('documents'), 'FakePutty-sessions.ini'),
      filters: [
        { name: 'FakeWinScp / WinSCP 設定檔 (*.ini)', extensions: ['ini'] },
        { name: 'FakePutty JSON 清單 (*.json)', extensions: ['json'] }
      ]
    });
    if (res.canceled || !res.filePath) {
      return { canceled: true };
    }

    const isJson = /\.json$/i.test(res.filePath);
    const content = isJson ? sessionExchange.exportJson(sessions) : sessionExchange.exportWinscpIni(sessions);
    fs.writeFileSync(res.filePath, content, { encoding: 'utf8', mode: 0o600 });

    await dialog.showMessageBox(mainWindow, {
      type: 'info',
      title: '匯出成功',
      message: `已匯出 ${sessions.length} 筆伺服器設定`,
      detail: `${res.filePath}\n\n此檔案可直接匯入 FakeWinScp（站台管理員 → 匯入）或另一台電腦的 FakePutty。${isJson ? 'JSON 格式不含密碼。' : 'INI 格式中的密碼採 WinSCP 混淆編碼，請妥善保管此檔案。'}`,
      noLink: true
    });
    return { canceled: false, path: res.filePath, count: sessions.length };
  });

  ipcMain.handle('sessions:import', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '匯入伺服器清單（支援 FakeWinScp / WinSCP INI 與 JSON）',
      properties: ['openFile', 'showHiddenFiles'],
      filters: [
        { name: 'FakeWinScp / WinSCP / FakePutty 清單 (*.ini, *.json)', extensions: ['ini', 'json'] },
        { name: '所有檔案', extensions: ['*'] }
      ]
    });
    if (res.canceled || res.filePaths.length === 0) {
      return { canceled: true };
    }

    const filePath = res.filePaths[0];
    let parsed;
    try {
      const text = fs.readFileSync(filePath, 'utf8');
      parsed = sessionExchange.importSessionsText(text, filePath);
    } catch (err) {
      await dialog.showMessageBox(mainWindow, {
        type: 'error',
        title: '匯入失敗',
        message: '無法解析選擇的檔案',
        detail: err.message,
        noLink: true
      });
      return { canceled: true, error: err.message };
    }

    const { sessions: incoming, skipped } = parsed;
    if (!incoming.length) {
      const skipDetail = skipped.length
        ? `\n\n略過項目：\n${skipped.map((x) => `・${x.name}（${x.reason}）`).join('\n')}`
        : '';
      await dialog.showMessageBox(mainWindow, {
        type: 'warning',
        title: '匯入伺服器清單',
        message: '檔案中找不到可匯入的 SSH / Telnet / Raw 伺服器。',
        detail: `請確認檔案為 FakeWinScp / WinSCP 匯出的 .ini 檔或 FakePutty 的 .json 檔。${skipDetail}`,
        noLink: true
      });
      return { canceled: true };
    }

    const existingNames = new Set(settingsStore.getSettings().sessions.map((s) => s.name.toLowerCase()));
    const dupes = incoming.filter((s) => existingNames.has(s.name.toLowerCase()));
    let mode = 'replace';
    if (dupes.length) {
      const choice = await dialog.showMessageBox(mainWindow, {
        type: 'question',
        title: '發現同名工作階段',
        message: `有 ${dupes.length} 個伺服器與現有清單同名，要如何處理？`,
        detail: dupes.slice(0, 10).map((s) => s.name).join('\n') + (dupes.length > 10 ? `\n…共 ${dupes.length} 個` : ''),
        buttons: ['取代現有項目', '保留兩者（加上編號）', '略過同名項目', '取消'],
        defaultId: 0,
        cancelId: 3,
        noLink: true
      });
      if (choice.response === 3) {
        return { canceled: true };
      }
      mode = ['replace', 'both', 'skip'][choice.response];
    }

    const merged = settingsStore.mergeImportedSessions(incoming, mode);
    const summaryParts = [];
    if (merged.added) summaryParts.push(`新增 ${merged.added} 個`);
    if (merged.replaced) summaryParts.push(`取代 ${merged.replaced} 個`);
    if (merged.skippedDupes) summaryParts.push(`略過同名 ${merged.skippedDupes} 個`);

    const detailLines = [];
    if (skipped.length) {
      detailLines.push(`略過不支援的項目（${skipped.length} 個）：\n${skipped.map((x) => `・${x.name}（${x.reason}）`).join('\n')}`);
    }
    const importedWithPw = incoming.filter((s) => Boolean(s.password)).length;
    if (importedWithPw > 0) {
      detailLines.push(`已一併加密儲存 ${importedWithPw} 個站台的密碼。`);
    } else {
      detailLines.push('提示：匯入項目未含密碼，連線時可輸入並按下「儲存站台」記住密碼。');
    }

    await dialog.showMessageBox(mainWindow, {
      type: 'info',
      title: '匯入完成',
      message: summaryParts.join('，') || '未匯入任何項目',
      detail: detailLines.join('\n\n'),
      noLink: true
    });

    return { canceled: false, ...merged, skipped };
  });

  ipcMain.handle('settings:getConfigPath', () => settingsStore.configFilePath);

  ipcMain.handle('dialog:selectKeyFile', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '選擇 SSH 私鑰檔案',
      properties: ['openFile', 'showHiddenFiles'],
      filters: [
        { name: 'SSH Keys', extensions: ['pem', 'key', 'ppk', 'pub'] },
        { name: 'All Files', extensions: ['*'] }
      ]
    });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  });

  ipcMain.on('session:connect', (_event, { tabId, config }) => {
    const resolvedConfig = { ...config };
    if (resolvedConfig.id) {
      const secrets = settingsStore.getSessionSecrets(resolvedConfig.id);
      if (!resolvedConfig.password && secrets.password) {
        resolvedConfig.password = secrets.password;
      }
      if (!resolvedConfig.passphrase && secrets.passphrase) {
        resolvedConfig.passphrase = secrets.passphrase;
      }
    }
    connectionManager.connect(tabId, resolvedConfig);
  });

  ipcMain.on('session:write', (_event, { tabId, data }) => {
    connectionManager.write(tabId, data);
  });

  ipcMain.on('session:resize', (_event, { tabId, cols, rows }) => {
    connectionManager.resize(tabId, cols, rows);
  });

  ipcMain.on('session:disconnect', (_event, { tabId }) => {
    connectionManager.disconnect(tabId);
  });
}

function createCryptoAdapter() {
  return {
    encrypt(text) {
      if (!text) return '';
      if (safeStorage.isEncryptionAvailable()) {
        return 'enc:' + safeStorage.encryptString(String(text)).toString('base64');
      }
      return 'b64:' + Buffer.from(String(text), 'utf8').toString('base64');
    },
    decrypt(stored) {
      if (!stored) return '';
      try {
        if (stored.startsWith('enc:') && safeStorage.isEncryptionAvailable()) {
          return safeStorage.decryptString(Buffer.from(stored.slice(4), 'base64'));
        }
        if (stored.startsWith('b64:')) {
          return Buffer.from(stored.slice(4), 'base64').toString('utf8');
        }
      } catch (_) {
        return '';
      }
      return '';
    }
  };
}

app.whenReady().then(() => {
  app.setAboutPanelOptions({
    applicationName: 'FakePutty',
    applicationVersion: APP_DISPLAY_VERSION,
    version: APP_DISPLAY_VERSION
  });
  if (process.platform === 'darwin' && app.dock && fs.existsSync(APP_ICON_PATH)) {
    app.dock.setIcon(APP_ICON_PATH);
  }

  const configPath = path.join(app.getPath('userData'), 'config.json');
  settingsStore = new SettingsStore(configPath, createCryptoAdapter());
  connectionManager = new ConnectionManager({
    onData: (tabId, data) => sendToRenderer('session:data', { tabId, data }),
    onStatus: (tabId, status, message) => sendToRenderer('session:status', { tabId, status, message }),
    onClose: (tabId, reason) => sendToRenderer('session:close', { tabId, reason })
  });

  registerIpcHandlers();
  buildApplicationMenu();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('before-quit', () => {
  if (connectionManager) {
    connectionManager.disconnectAll();
  }
});

app.on('window-all-closed', () => {
  if (connectionManager) {
    connectionManager.disconnectAll();
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
