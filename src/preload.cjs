const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('yoink', { call: (name, body) => ipcRenderer.invoke('yoink', name, body) });
