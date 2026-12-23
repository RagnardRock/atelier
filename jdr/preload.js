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
  // La bibliothèque du MJ (commune aux campagnes)
  dossierBiblioMj: () => ipcRenderer.invoke('biblioMj:dossier'),
  lireBiblioMj: () => ipcRenderer.invoke('biblioMj:lire'),
  copierBiblioMj: (vers, elements) => ipcRenderer.invoke('biblioMj:copier', { vers, elements }),
  montrerDossier: (fichier) => ipcRenderer.invoke('dossier:montrer', fichier),
  // Bibliothèque : fiches, notes, tables (sorte = 'fiches' | 'notes' | 'tables')
  ecrireElement: (sorte, id, texte) => ipcRenderer.invoke('element:ecrire', sorte, id, texte),
  ecrireFichier: (nom, texte) => ipcRenderer.invoke('fichier:ecrire', nom, texte),
  supprimerElement: (sorte, id) => ipcRenderer.invoke('element:supprimer', sorte, id),
  exporterCampagne: () => ipcRenderer.invoke('campagne:exporter'),
  importerCampagne: () => ipcRenderer.invoke('campagne:importer'),
  choisirTafl: () => ipcRenderer.invoke('tafl:choisir'),
  ecrireImage: (nom, base64) => ipcRenderer.invoke('medias:ecrireImage', nom, base64),
  renommerElement: (sorte, ancien, nouveau, texte) => ipcRenderer.invoke('element:renommer', sorte, ancien, nouveau, texte),
  // Médias
  importerMedias: (chemins) => ipcRenderer.invoke('medias:importer', chemins),
  choisirMedias: () => ipcRenderer.invoke('medias:choisir'),
  ecrireRangementMedias: (rangement) => ipcRenderer.invoke('medias:ecrireRangement', rangement),
  supprimerMedia: (fichier) => ipcRenderer.invoke('medias:supprimer', fichier),
  renommerMedia: (fichier, nom) => ipcRenderer.invoke('medias:renommer', fichier, nom),
  // Le chemin d'un fichier glissé depuis l'explorateur (pour l'importer).
  cheminFichier: (f) => webUtils.getPathForFile(f),
  // La séance en ligne
  seanceOuvrir: () => ipcRenderer.invoke('seance:ouvrir'),
  seanceRelais: () => ipcRenderer.invoke('seance:relais'),
  seanceFermer: () => ipcRenderer.invoke('seance:fermer'),
  seanceEtat: () => ipcRenderer.invoke('seance:etat'),
  seanceAccepter: (id, oui, fiche) => ipcRenderer.invoke('seance:accepter', id, oui, fiche),
  seanceAttribuer: (id, fiche) => ipcRenderer.invoke('seance:attribuer', id, fiche),
  seanceOublier: (jeton) => ipcRenderer.invoke('seance:oublier', jeton),
  seanceEnvoyer: (id, sorte, objet) => ipcRenderer.send('seance:envoyer', id, sorte, objet),
  seancePermettre: (id, fichiers) => ipcRenderer.send('seance:permettre', id, fichiers),
  onSeance: (callback) => ipcRenderer.on('seance:evenement', (_e, type, data) => callback(type, data)),
  copier: (texte) => ipcRenderer.invoke('presse-papiers:ecrire', texte),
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

// Loki (../commun/claude-panneau.js), sous `window.claude`.
contextBridge.exposeInMainWorld('claude', {
  send: (text) => ipcRenderer.invoke('claude:send', text),
  permission: (answer) => ipcRenderer.invoke('claude:permission', answer),
  interrupt: () => ipcRenderer.invoke('claude:interrupt'),
  reset: () => ipcRenderer.invoke('claude:reset'),
  resume: (sessionId) => ipcRenderer.invoke('claude:resume', sessionId),
  projet: () => ipcRenderer.invoke('claude:projet'),
  history: () => ipcRenderer.invoke('claude:history'),
  historyGet: (id) => ipcRenderer.invoke('claude:history:get', id),
  historySave: (conversation) => ipcRenderer.invoke('claude:history:save', conversation),
  historyDelete: (id) => ipcRenderer.invoke('claude:history:delete', id),
  autorisations: () => ipcRenderer.invoke('claude:autorisations'),
  retirerAutorisation: (quoi) => ipcRenderer.invoke('claude:autorisations:retirer', quoi),
  moteur: (choix) => ipcRenderer.invoke('claude:moteur', choix),
  onEvent: (callback) => ipcRenderer.on('claude:event', (_event, e) => callback(e)),
  declarerActions: (liste) => ipcRenderer.invoke('claude:actions', liste),
  onAction: (callback) => ipcRenderer.on('claude:action', (_event, a) => callback(a)),
  actionFaite: (id, resultat) => ipcRenderer.invoke('claude:actionFaite', id, resultat),
  ecrireFichier: (chemin, bytes) => ipcRenderer.invoke('claude:ecrireFichier', chemin, bytes),
  lireFichier: (chemin) => ipcRenderer.invoke('claude:lireFichier', chemin),
});
