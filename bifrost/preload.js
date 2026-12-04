// Pont entre l'interface de l'appli (la barre du haut) et le processus principal.
// Seules les fonctions listées ici existent côté interface, sous `window.bifrost`.
// La page de Bifrost elle-même (la <webview>) n'a PAS ce pont : elle ne voit que le web.

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bifrost', {
  platform: process.platform,
  demarrage: () => ipcRenderer.invoke('demarrage'),
  pageVue: (adresse) => ipcRenderer.invoke('page:vue', adresse),
  ouvrirNavigateur: (adresse) => ipcRenderer.invoke('navigateur:ouvrir', adresse),
  nouvelleFenetre: (adresse) => ipcRenderer.invoke('fenetre:nouvelle', adresse),
  copierTexte: (text) => ipcRenderer.invoke('clipboard:writeText', text),
  onRaccourci: (callback) => ipcRenderer.on('raccourci', (_event, quoi) => callback(quoi)),
  onTelechargement: (callback) => ipcRenderer.on('telechargement:fini', (_event, infos) => callback(infos)),
  onError: (callback) => ipcRenderer.on('app:error', (_event, message) => callback(message)),

  readConfig: () => ipcRenderer.invoke('config:read'),
  writeConfig: (changes) => ipcRenderer.invoke('config:write', changes),
  version: () => ipcRenderer.invoke('app:version'),
  setWindowTheme: (options) => ipcRenderer.invoke('window:theme', options),
  blurSupported: () => ipcRenderer.invoke('window:blurSupported'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdateProgress: (callback) => ipcRenderer.on('update:progress', (_event, percent) => callback(percent)),
});
