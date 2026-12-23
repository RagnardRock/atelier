// Pont entre l'interface et le processus principal : seules ces fonctions existent sous `window.volva`.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('volva', {
  platform: process.platform,
  // Campagnes
  campagnes: () => ipcRenderer.invoke('campagnes:liste'),
  creerCampagne: (infos) => ipcRenderer.invoke('campagne:creer', infos),
  choisirCampagne: () => ipcRenderer.invoke('campagne:choisir'),
  choisirDossierCampagnes: () => ipcRenderer.invoke('campagne:choisirDossierCampagnes'),
  ouvrirCampagne: (dossier) => ipcRenderer.invoke('campagne:ouvrir', dossier),
  ecrireMeta: (meta) => ipcRenderer.invoke('campagne:ecrireMeta', meta),
  montrerDossier: (fichier) => ipcRenderer.invoke('dossier:montrer', fichier),
  // Bibliothèque : fiches, notes, tables (sorte = 'fiches' | 'notes' | 'tables')
  ecrireElement: (sorte, id, texte) => ipcRenderer.invoke('element:ecrire', sorte, id, texte),
  supprimerElement: (sorte, id) => ipcRenderer.invoke('element:supprimer', sorte, id),
  // Médias
  importerMedias: (chemins) => ipcRenderer.invoke('medias:importer', chemins),
  choisirMedias: () => ipcRenderer.invoke('medias:choisir'),
  ecrireRangementMedias: (rangement) => ipcRenderer.invoke('medias:ecrireRangement', rangement),
  supprimerMedia: (fichier) => ipcRenderer.invoke('medias:supprimer', fichier),
  renommerMedia: (fichier, nom) => ipcRenderer.invoke('medias:renommer', fichier, nom),
  // Le chemin d'un fichier glissé depuis l'explorateur (pour l'importer).
  cheminFichier: (f) => webUtils.getPathForFile(f),
  onError: (callback) => ipcRenderer.on('app:error', (_e, message) => callback(message)),
  // Réglages, fenêtre, mise à jour
  readConfig: () => ipcRenderer.invoke('config:read'),
  writeConfig: (changes) => ipcRenderer.invoke('config:write', changes),
  version: () => ipcRenderer.invoke('app:version'),
  setWindowTheme: (options) => ipcRenderer.invoke('window:theme', options),
  blurSupported: () => ipcRenderer.invoke('window:blurSupported'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdateProgress: (callback) => ipcRenderer.on('update:progress', (_e, percent) => callback(percent)),
});
