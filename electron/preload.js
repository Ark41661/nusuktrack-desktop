const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nusukDesktop', {
  getAppInfo: () => ipcRenderer.invoke('app:get-info'),
  saveLocalConfig: (partial) => ipcRenderer.invoke('app:save-config', partial),
  selectFolder: () => ipcRenderer.invoke('dialog:select-folder'),
  openPath: (targetPath) => ipcRenderer.invoke('shell:open-path', targetPath),
  checkUpdate: (opts) => ipcRenderer.invoke('updater:check', opts),
  downloadUpdate: () => ipcRenderer.invoke('updater:download'),
  installUpdate: () => ipcRenderer.invoke('updater:install'),
  onUpdateStatus: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('updater:status', handler);
    return () => ipcRenderer.removeListener('updater:status', handler);
  }
});
