// Pont entre l'interface et le processus principal : seules ces fonctions existent sous `window.drog`.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('drog', {
  platform: process.platform,
  // Fichiers .drog
  ouvrir: () => ipcRenderer.invoke('fichier:ouvrir'),
  lire: (chemin) => ipcRenderer.invoke('fichier:lire', chemin),
  enregistrer: (chemin, texte, nom) => ipcRenderer.invoke('fichier:enregistrer', chemin, texte, nom),
  recents: () => ipcRenderer.invoke('fichier:recents'),
  demarrage: () => ipcRenderer.invoke('startup'),
  onFichierExterne: (callback) => ipcRenderer.on('fichier:externe', (_e, chemin) => callback(chemin)),
  signalerModifie: (valeur) => ipcRenderer.send('etat:modifie', valeur),
  onEnregistrerPuisFermer: (callback) => ipcRenderer.on('fichier:enregistrerPuisFermer', () => callback()),
  fermer: () => ipcRenderer.invoke('app:fermer'),
  // Exports
  choisirDossier: (titre) => ipcRenderer.invoke('export:dossier', titre),
  choisirPdf: (nom) => ipcRenderer.invoke('export:fichierPdf', nom),
  exporterPng: (chemin, html, largeur) => ipcRenderer.invoke('export:png', chemin, html, largeur),
  exporterPdf: (chemin, html, largeur) => ipcRenderer.invoke('export:pdf', chemin, html, largeur),
  exporterSite: (dossier, fichiers) => ipcRenderer.invoke('export:site', dossier, fichiers),
  dossierNonVide: (dossier) => ipcRenderer.invoke('export:existe', dossier),
  montrer: (chemin) => ipcRenderer.invoke('export:montrer', chemin),
  ouvrirDansRune: (dossier) => ipcRenderer.invoke('rune:ouvrir', dossier),
  // Bifrost (bibliothèque de blocs) et Skald
  bifrostEtat: () => ipcRenderer.invoke('bifrost:etat'),
  bifrostConnexion: (infos) => ipcRenderer.invoke('bifrost:connexion', infos),
  bifrostDeconnexion: () => ipcRenderer.invoke('bifrost:deconnexion'),
  bifrostBlocs: () => ipcRenderer.invoke('bifrost:blocs'),
  bifrostPreparerBloc: (id, pris) => ipcRenderer.invoke('bifrost:preparerBloc', id, pris),
  bifrostEnregistrerBloc: (bloc) => ipcRenderer.invoke('bifrost:enregistrerBloc', bloc),
  ouvrirDansSkald: (id, data, nom) => ipcRenderer.invoke('skald:ouvrir', id, data, nom),
  onImageRetouchee: (callback) => ipcRenderer.on('skald:modifiee', (_e, id, data) => callback(id, data)),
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
