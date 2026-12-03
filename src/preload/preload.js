const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('fakePutty', {
  platform: process.platform,

  // Settings & Saved Sessions
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateAppearance: (partial) => ipcRenderer.invoke('settings:updateAppearance', partial),
  saveSession: (session) => ipcRenderer.invoke('settings:saveSession', session),
  deleteSession: (sessionId) => ipcRenderer.invoke('settings:deleteSession', sessionId),
  exportSessions: () => ipcRenderer.invoke('sessions:export'),
  importSessions: () => ipcRenderer.invoke('sessions:import'),
  getConfigPath: () => ipcRenderer.invoke('settings:getConfigPath'),
  selectKeyFile: () => ipcRenderer.invoke('dialog:selectKeyFile'),

  // Connection actions
  connect: (tabId, config) => ipcRenderer.send('session:connect', { tabId, config }),
  write: (tabId, data) => ipcRenderer.send('session:write', { tabId, data }),
  resize: (tabId, cols, rows) => ipcRenderer.send('session:resize', { tabId, cols, rows }),
  disconnect: (tabId) => ipcRenderer.send('session:disconnect', { tabId }),

  // Events from main process
  onSessionData: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('session:data', handler);
    return () => ipcRenderer.removeListener('session:data', handler);
  },
  onSessionStatus: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('session:status', handler);
    return () => ipcRenderer.removeListener('session:status', handler);
  },
  onSessionClose: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('session:close', handler);
    return () => ipcRenderer.removeListener('session:close', handler);
  },
  onMenuAction: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('menu:action', handler);
    return () => ipcRenderer.removeListener('menu:action', handler);
  }
});
