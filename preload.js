'use strict';
// Pont sécurisé entre les fenêtres et le processus principal.
const { contextBridge, ipcRenderer, webUtils } = require('electron');
const { pathToFileURL } = require('url');
const path = require('path');

contextBridge.exposeInMainWorld('api', {
  platform: process.platform,

  // Messagerie régie <-> sortie
  toOutput: (msg) => ipcRenderer.send('to-output', msg),
  toControl: (msg) => ipcRenderer.send('to-control', msg),
  onCmd: (cb) => ipcRenderer.on('cmd', (_e, m) => cb(m)),
  onOutputEvent: (cb) => ipcRenderer.on('output-event', (_e, m) => cb(m)),
  onMenu: (cb) => ipcRenderer.on('menu', (_e, a) => cb(a)),
  onDisplaysChanged: (cb) => ipcRenderer.on('displays-changed', (_e, d) => cb(d)),
  onMirrorStatus: (cb) => ipcRenderer.on('mirror-status', (_e, m) => cb(m)),
  onOutputPreview: (cb) => ipcRenderer.on('output-preview', (_e, f) => cb(f)),
  enablePreview: (on) => ipcRenderer.send('preview-enable', on),
  openDisplaySettings: () => ipcRenderer.send('open-display-settings'),

  // Écrans
  displays: () => ipcRenderer.invoke('displays'),
  setOutput: (target) => ipcRenderer.invoke('set-output', target),

  // Fichiers
  pickMedia: (kind, multiple) => ipcRenderer.invoke('pick-media', kind, multiple),
  filesExist: (paths) => ipcRenderer.invoke('files-exist', paths),
  openProject: () => ipcRenderer.invoke('open-project'),
  saveProject: (payload) => ipcRenderer.invoke('save-project', payload),
  setDirty: (value, title) => ipcRenderer.send('set-dirty', value, title),

  // Mises à jour
  appVersion: () => ipcRenderer.invoke('app-version'),
  checkUpdates: () => ipcRenderer.send('check-updates'),
  onUpdateAvailable: (cb) => ipcRenderer.on('update-available', (_e, info) => cb(info)),
  onUpdateProgress: (cb) => ipcRenderer.on('update-progress', (_e, p) => cb(p)),

  // Utilitaires
  fileUrl: (p) => pathToFileURL(p).href,
  pathForFile: (file) => webUtils.getPathForFile(file),
  basename: (p) => path.basename(p, path.extname(p)),
  extname: (p) => path.extname(p).slice(1).toLowerCase(),
});
