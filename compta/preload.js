// Pont entre l'interface et le processus principal : seules ces fonctions existent sous `window.fehu`.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('fehu', {
  platform: process.platform,
  // Les comptes (fehu.json) et leurs sauvegardes
  lireDonnees: () => ipcRenderer.invoke('donnees:lire'),
  ecrireDonnees: (texte) => ipcRenderer.invoke('donnees:ecrire', texte),
  sauvegardes: () => ipcRenderer.invoke('donnees:sauvegardes'),
  restaurer: (nom) => ipcRenderer.invoke('donnees:restaurer', nom),
  montrerDonnees: () => ipcRenderer.invoke('donnees:montrer'),
  changerDossier: () => ipcRenderer.invoke('donnees:changerDossier'),
  dossierParDefaut: () => ipcRenderer.invoke('donnees:dossierParDefaut'),
  // Relevés et export
  choisirReleves: () => ipcRenderer.invoke('releves:choisir'),
  exporterCsv: (nom, texte) => ipcRenderer.invoke('export:csv', nom, texte),
  // Fenêtre, réglages, mise à jour
  onAvantFermeture: (callback) => ipcRenderer.on('app:avantFermeture', () => callback()),
  fermer: () => ipcRenderer.invoke('app:fermer'),
  onError: (callback) => ipcRenderer.on('app:error', (_e, message) => callback(message)),
  readConfig: () => ipcRenderer.invoke('config:read'),
  writeConfig: (changes) => ipcRenderer.invoke('config:write', changes),
  version: () => ipcRenderer.invoke('app:version'),
  setWindowTheme: (options) => ipcRenderer.invoke('window:theme', options),
  blurSupported: () => ipcRenderer.invoke('window:blurSupported'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdateProgress: (callback) => ipcRenderer.on('update:progress', (_e, percent) => callback(percent)),
});
