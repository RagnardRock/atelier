// Processus principal de Völva, l'outil de jeu de rôle sur table de l'Atelier.
// Il crée la fenêtre et garde les campagnes sur le disque. Une campagne est un dossier lisible :
//
//   Ma campagne/
//     campagne.json   nom, description, dossiers de la bibliothèque, réglages
//     fiches/         une fiche par personnage, PNJ, monstre ou objet (<id>.json)
//     notes/          une note par fichier, en Markdown (<id>.md, avec un petit en-tête)
//     tables/         une table aléatoire par fichier (<id>.json)
//     medias/         les images, musiques, vidéos et PDF (copiés à l'import) + medias.json (leur rangement)
//
// L'interface (renderer/) lit et écrit ces fichiers par les fonctions de preload.js. Tout chemin reçu de
// l'interface est vérifié : on n'écrit jamais en dehors du dossier de la campagne ouverte.

const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, net, protocol, shell } = require('electron');
const { execFile, spawn } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const { pathToFileURL } = require('node:url');
const crypto = require('node:crypto');

// Réglages et journal dans %APPDATA%\atelier-jdr (ou le dossier donné par VOLVA_DONNEES, pour les essais).
app.setPath('userData', process.env.VOLVA_DONNEES || path.join(app.getPath('appData'), 'atelier-jdr'));
if (process.platform === 'win32') app.setAppUserModelId('fr.ragna.volva');

// --- Journal (volva.log) ---
const logPath = () => path.join(app.getPath('userData'), 'volva.log');
async function log(level, message) {
  const line = `${new Date().toISOString()} [${level}] ${message}\n`;
  try {
    await fs.mkdir(app.getPath('userData'), { recursive: true });
    const { size } = await fs.stat(logPath()).catch(() => ({ size: 0 }));
    if (size > 1024 * 1024) await fs.rename(logPath(), logPath().replace(/\.log$/, '.old.log'));
    await fs.appendFile(logPath(), line, 'utf8');
  } catch {
    console.error(line);
  }
}
function reportError(context, err) {
  const message = `${context} : ${err && err.message ? err.message : err}`;
  log('ERREUR', `${message}\n${(err && err.stack) || ''}`);
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send('app:error', message);
}
process.on('uncaughtException', (err) => reportError('Erreur interne', err));
process.on('unhandledRejection', (err) => reportError('Erreur interne', err));

function handle(channel, fn) {
  ipcMain.handle(channel, async (...args) => {
    try {
      return await fn(...args);
    } catch (err) {
      log('ERREUR', `${channel} : ${err.message}`);
      throw err;
    }
  });
}

// --- Réglages (config.json) ---
const configPath = () => path.join(app.getPath('userData'), 'config.json');
// Le dossier des campagnes : D:\Projets\JdR si le disque D: existe (là où Ragna range ses projets),
// sinon Documents\JdR.
function dossierParDefaut() {
  if (process.platform === 'win32' && fsSync.existsSync('D:\\')) return 'D:\\Projets\\JdR';
  return path.join(app.getPath('documents'), 'JdR');
}
// relaisAdresse / relaisCle : le relais des séances en ligne (jamais écrit dans le code : saisi dans les Réglages).
const DEFAULT_CONFIG = { accentColor: '#a78bfa', glass: true, windowBlur: false, recents: [], dossierCampagnes: '', relaisAdresse: '', relaisCle: '', portSeance: 7790 };
async function readConfig() {
  let c;
  try { c = { ...DEFAULT_CONFIG, ...JSON.parse(await fs.readFile(configPath(), 'utf8')) }; } catch { c = { ...DEFAULT_CONFIG }; }
  if (!c.dossierCampagnes) c.dossierCampagnes = dossierParDefaut();
  return c;
}
let file = Promise.resolve();
function modifierConfig(fn) {
  const suite = file.then(async () => {
    const config = await readConfig();
    await fn(config);
    await ecrireAtomique(configPath(), JSON.stringify(config, null, 2));
    return config;
  });
  file = suite.catch(() => {});
  return suite;
}
handle('config:read', async () => readConfig());
handle('config:write', async (_e, changes) => modifierConfig((c) => {
  for (const k of ['accentColor', 'glass', 'windowBlur', 'dossierCampagnes', 'relaisAdresse', 'relaisCle', 'portSeance']) if (k in changes) c[k] = changes[k];
}));
handle('app:version', async () => app.getVersion());

async function ecrireAtomique(chemin, texte) {
  await fs.mkdir(path.dirname(chemin), { recursive: true });
  await fs.writeFile(`${chemin}.tmp`, texte, 'utf8');
  await fs.rename(`${chemin}.tmp`, chemin);
}

// --- Campagnes ---
const SOUS_DOSSIERS = ['fiches', 'notes', 'tables', 'medias', 'cartes', 'scenes', 'seances', 'tableaux'];
// Les fichiers seuls d'une campagne (règles, modèle de fiche, macros).
const FICHIERS_SEULS = ['regles', 'modeles', 'macros'];
const ID = /^[a-z0-9][a-z0-9_-]{0,79}$/i;
let campagne = null; // le dossier de la campagne ouverte (le seul où l'on écrit)

const fichierCampagne = (dossier) => path.join(dossier, 'campagne.json');
async function lireJson(chemin, defaut = null) {
  try { return JSON.parse(await fs.readFile(chemin, 'utf8')); } catch { return defaut; }
}
async function infosCampagne(dossier) {
  const c = await lireJson(fichierCampagne(dossier));
  if (!c || typeof c !== 'object') return null;
  const stat = await fs.stat(fichierCampagne(dossier)).catch(() => null);
  return { dossier, nom: String(c.nom || path.basename(dossier)), description: String(c.description || ''), maj: stat ? stat.mtimeMs : 0 };
}
async function ajouterRecent(dossier) {
  await modifierConfig((c) => { c.recents = [dossier, ...c.recents.filter((p) => p !== dossier)].slice(0, 12); });
}

// Les campagnes connues : les récentes, puis celles du dossier des campagnes.
handle('campagnes:liste', async () => {
  const config = await readConfig();
  const vus = new Set();
  const liste = [];
  const ajouter = async (d) => {
    const full = path.resolve(d);
    if (vus.has(full)) return;
    vus.add(full);
    const i = await infosCampagne(full);
    if (i) liste.push(i);
  };
  for (const d of config.recents) await ajouter(d);
  const entrees = await fs.readdir(config.dossierCampagnes, { withFileTypes: true }).catch(() => []);
  for (const e of entrees) if (e.isDirectory()) await ajouter(path.join(config.dossierCampagnes, e.name));
  return { dossier: config.dossierCampagnes, campagnes: liste };
});

// Un nom de dossier sûr pour Windows à partir du nom de la campagne.
function nomDeDossier(nom) {
  const n = String(nom).replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
  return n.slice(0, 80) || 'Campagne';
}
handle('campagne:creer', async (_e, { nom, description = '' }) => {
  const config = await readConfig();
  let dossier = path.join(config.dossierCampagnes, nomDeDossier(nom));
  for (let i = 2; fsSync.existsSync(dossier); i++) dossier = path.join(config.dossierCampagnes, `${nomDeDossier(nom)} ${i}`);
  for (const s of SOUS_DOSSIERS) await fs.mkdir(path.join(dossier, s), { recursive: true });
  const c = { version: 1, nom: String(nom).trim() || 'Campagne', description: String(description), regles: 'dnd5e', dossiers: [], creee: new Date().toISOString() };
  await ecrireAtomique(fichierCampagne(dossier), JSON.stringify(c, null, 2));
  await ajouterRecent(dossier);
  return dossier;
});

handle('campagne:choisir', async (event) => {
  const config = await readConfig();
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
    title: 'Ouvrir une campagne (le dossier qui contient campagne.json)',
    defaultPath: config.dossierCampagnes,
    properties: ['openDirectory'],
  });
  if (r.canceled || !r.filePaths.length) return null;
  if (!(await infosCampagne(r.filePaths[0]))) throw new Error(`${path.basename(r.filePaths[0])} n'est pas une campagne Völva (pas de campagne.json)`);
  return r.filePaths[0];
});

handle('campagne:choisirDossierCampagnes', async (event) => {
  const config = await readConfig();
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
    title: 'Dossier des campagnes', defaultPath: config.dossierCampagnes, properties: ['openDirectory', 'createDirectory'],
  });
  return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
});

// Ouvrir une campagne : tout ce qu'elle contient, en une fois (une campagne tient en quelques centaines de fichiers).
handle('campagne:ouvrir', async (_e, dossier) => {
  const full = path.resolve(String(dossier));
  const meta = await lireJson(fichierCampagne(full));
  if (!meta) throw new Error(`${path.basename(full)} n'est pas une campagne Völva (pas de campagne.json)`);
  for (const s of SOUS_DOSSIERS) await fs.mkdir(path.join(full, s), { recursive: true });
  campagne = full;
  await ajouterRecent(full);
  const lireDossier = async (sous, ext, lire) => {
    const out = [];
    for (const f of await fs.readdir(path.join(full, sous)).catch(() => [])) {
      if (!f.endsWith(ext) || !ID.test(f.slice(0, -ext.length))) continue;
      try {
        const v = await lire(path.join(full, sous, f));
        if (v) out.push({ id: f.slice(0, -ext.length), ...v });
      } catch (err) {
        log('ERREUR', `Lecture de ${sous}/${f} : ${err.message}`);
      }
    }
    return out;
  };
  const fiches = await lireDossier('fiches', '.json', async (p) => JSON.parse(await fs.readFile(p, 'utf8')));
  const tables = await lireDossier('tables', '.json', async (p) => JSON.parse(await fs.readFile(p, 'utf8')));
  const notes = await lireDossier('notes', '.md', async (p) => ({ texteBrut: await fs.readFile(p, 'utf8') }));
  const json = async (p) => JSON.parse(await fs.readFile(p, 'utf8'));
  const cartes = await lireDossier('cartes', '.json', json);
  const scenes = await lireDossier('scenes', '.json', json);
  const seances = await lireDossier('seances', '.json', json);
  const tableaux = await lireDossier('tableaux', '.json', json);
  const seuls = {};
  for (const f of FICHIERS_SEULS) seuls[f] = await lireJson(path.join(full, `${f}.json`), null);
  // Un identifiant stable pour la campagne (sa salle fixe sur le relais, ses joueurs connus).
  if (!/^[A-Za-z0-9_-]{16,32}$/.test(String(meta.id || ''))) {
    meta.id = crypto.randomBytes(12).toString('base64url');
    await ecrireAtomique(fichierCampagne(full), JSON.stringify(meta, null, 2));
  }
  const rangement = await lireJson(path.join(full, 'medias', 'medias.json'), {});
  const medias = [];
  for (const f of await fs.readdir(path.join(full, 'medias')).catch(() => [])) {
    if (f === 'medias.json' || f.endsWith('.tmp') || !sorteMedia(f)) continue;
    const stat = await fs.stat(path.join(full, 'medias', f)).catch(() => null);
    if (!stat || !stat.isFile()) continue;
    medias.push({ fichier: f, taille: stat.size, maj: stat.mtimeMs, ...(rangement[f] || {}) });
  }
  return { dossier: full, meta, fiches, tables, notes, medias, cartes, scenes, seances, tableaux, ...seuls };
});

handle('campagne:ecrireMeta', async (_e, meta) => {
  exigerCampagne();
  await ecrireAtomique(fichierCampagne(campagne), JSON.stringify(meta, null, 2));
});

function exigerCampagne() {
  if (!campagne) throw new Error('Aucune campagne ouverte');
}
// Le chemin d'un élément de la bibliothèque, toujours dans la campagne ouverte.
const EXT = { fiches: '.json', tables: '.json', notes: '.md', cartes: '.json', scenes: '.json', seances: '.json', tableaux: '.json' };
function cheminElement(sorte, id) {
  exigerCampagne();
  if (!EXT[sorte]) throw new Error(`Sorte inconnue : ${sorte}`);
  if (!ID.test(String(id))) throw new Error(`Identifiant refusé : ${id}`);
  return path.join(campagne, sorte, `${id}${EXT[sorte]}`);
}
handle('element:ecrire', async (_e, sorte, id, texte) => {
  await ecrireAtomique(cheminElement(sorte, id), String(texte));
});
handle('element:supprimer', async (_e, sorte, id) => {
  const p = cheminElement(sorte, id);
  if (fsSync.existsSync(p)) await shell.trashItem(p).catch(() => fs.rm(p));
});

handle('fichier:ecrire', async (_e, nom, texte) => {
  exigerCampagne();
  if (!FICHIERS_SEULS.includes(nom)) throw new Error(`Fichier refusé : ${nom}`);
  await ecrireAtomique(path.join(campagne, `${nom}.json`), String(texte));
});

// --- La séance en ligne (serveur.js) ---
const seance = require('./serveur').creer({
  log,
  versMj: (type, data) => { for (const win of BrowserWindow.getAllWindows()) win.webContents.send('seance:evenement', type, data); },
  dossiers: {
    web: path.join(__dirname, 'web'),
    renderer: path.join(__dirname, 'renderer'),
    commun: path.join(__dirname, 'commun'),
    codicons: path.join(__dirname, 'node_modules', '@vscode', 'codicons', 'dist'),
  },
  cheminMedia: (f) => cheminMedia(f),
  donnees: () => app.getPath('userData'),
});
// Le secret de la salle fixe d'une campagne sur le relais (gardé hors du dossier de la campagne).
async function secretSalle(id) {
  const p = path.join(app.getPath('userData'), 'salles.json');
  const s = await lireJson(p, {}) || {};
  if (!s[id]) { s[id] = crypto.randomBytes(24).toString('base64url'); await ecrireAtomique(p, JSON.stringify(s, null, 2)); }
  return s[id];
}
handle('seance:ouvrir', async () => {
  exigerCampagne();
  const meta = await lireJson(fichierCampagne(campagne), {});
  const config = await readConfig();
  return seance.ouvrir({ campagne: { id: meta.id, nom: meta.nom }, port: config.portSeance });
});
handle('seance:relais', async () => {
  const config = await readConfig();
  if (!String(config.relaisAdresse || '').trim()) throw new Error('Donne l\'adresse de ton relais dans les Réglages de Völva.');
  const meta = await lireJson(fichierCampagne(campagne), {});
  return seance.relais.ouvrir({ adresse: config.relaisAdresse, cle: config.relaisCle, secretCampagne: await secretSalle(meta.id) });
});
handle('seance:fermer', async () => seance.fermer());
handle('presse-papiers:ecrire', async (_e, texte) => clipboard.writeText(String(texte).slice(0, 2000)));
handle('seance:etat', async () => seance.etat());
handle('seance:accepter', async (_e, id, oui, fiche) => seance.accepter(id, oui, fiche));
handle('seance:attribuer', async (_e, id, fiche) => seance.attribuer(id, fiche));
handle('seance:oublier', async (_e, jeton) => seance.oublier(String(jeton)));
ipcMain.on('seance:envoyer', (_e, id, sorte, objet) => { try { seance.envoyer(String(id), String(sorte), objet); } catch (err) { log('ERREUR', `Séance : ${err.message}`); } });
ipcMain.on('seance:permettre', (_e, id, fichiers) => seance.permettre(String(id), Array.isArray(fichiers) ? fichiers : []));

// --- Médias ---
const SORTES_MEDIA = {
  image: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'avif'],
  musique: ['mp3', 'ogg', 'wav', 'flac', 'm4a', 'opus'],
  video: ['mp4', 'webm', 'mov', 'mkv'],
  document: ['pdf'],
};
function sorteMedia(nom) {
  const ext = path.extname(nom).slice(1).toLowerCase();
  return Object.keys(SORTES_MEDIA).find((s) => SORTES_MEDIA[s].includes(ext)) || null;
}
function cheminMedia(fichier) {
  exigerCampagne();
  const nom = path.basename(String(fichier));
  if (!nom || nom !== String(fichier) || nom === 'medias.json' || nom.startsWith('.')) throw new Error(`Nom de fichier refusé : ${fichier}`);
  return path.join(campagne, 'medias', nom);
}
// Un nom libre dans medias/ (« carte.png », « carte 2.png »…).
function nomLibre(nom) {
  const base = path.basename(nom).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
  const ext = path.extname(base);
  const racine = base.slice(0, base.length - ext.length) || 'media';
  let n = `${racine}${ext}`;
  for (let i = 2; fsSync.existsSync(path.join(campagne, 'medias', n)) || n === 'medias.json'; i++) n = `${racine} ${i}${ext}`;
  return n;
}
async function importerMedias(chemins) {
  exigerCampagne();
  const faits = [];
  const refuses = [];
  for (const c of chemins.map(String)) {
    if (!sorteMedia(c)) { refuses.push(path.basename(c)); continue; }
    const stat = await fs.stat(c).catch(() => null);
    if (!stat || !stat.isFile()) { refuses.push(path.basename(c)); continue; }
    const nom = nomLibre(c);
    await fs.copyFile(c, path.join(campagne, 'medias', nom));
    faits.push({ fichier: nom, taille: stat.size, maj: Date.now() });
  }
  return { faits, refuses };
}
handle('medias:importer', async (_e, chemins) => importerMedias(chemins || []));
handle('medias:choisir', async (event) => {
  exigerCampagne();
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
    title: 'Ajouter des médias à la bibliothèque',
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Images, musiques, vidéos, PDF', extensions: Object.values(SORTES_MEDIA).flat() },
      ...Object.entries(SORTES_MEDIA).map(([s, ext]) => ({ name: { image: 'Images', musique: 'Musiques', video: 'Vidéos', document: 'PDF' }[s], extensions: ext })),
    ],
  });
  if (r.canceled) return { faits: [], refuses: [] };
  return importerMedias(r.filePaths);
});
handle('medias:ecrireRangement', async (_e, rangement) => {
  exigerCampagne();
  await ecrireAtomique(path.join(campagne, 'medias', 'medias.json'), JSON.stringify(rangement, null, 2));
});
handle('medias:supprimer', async (_e, fichier) => {
  const p = cheminMedia(fichier);
  if (fsSync.existsSync(p)) await shell.trashItem(p).catch(() => fs.rm(p));
});
handle('medias:renommer', async (_e, fichier, nouveau) => {
  const de = cheminMedia(fichier);
  const ext = path.extname(fichier);
  const voulu = `${String(nouveau).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim()}${ext}`;
  if (voulu === fichier) return fichier;
  const nom = nomLibre(voulu);
  await fs.rename(de, path.join(campagne, 'medias', nom));
  return nom;
});
handle('dossier:montrer', async (_e, quoi) => {
  exigerCampagne();
  if (quoi) shell.showItemInFolder(cheminMedia(quoi));
  else shell.openPath(campagne);
});

// Les médias s'affichent par volva-media://campagne/<fichier> : seulement ceux de la campagne ouverte.
protocol.registerSchemesAsPrivileged([{ scheme: 'volva-media', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } }]);
function brancherProtocole() {
  protocol.handle('volva-media', (req) => {
    try {
      const u = new URL(req.url);
      const p = cheminMedia(decodeURIComponent(u.pathname.replace(/^\//, '')));
      return net.fetch(pathToFileURL(p).toString(), { headers: req.headers });
    } catch {
      return new Response('Introuvable', { status: 404 });
    }
  });
}

// --- Mise à jour ---
// Comme Drög, Völva se met à jour selon la façon dont il tourne :
// - installé avec Volva-Setup.exe (app.isPackaged) : la Release volva-vX.Y.Z la plus récente sur GitHub,
//   installée par electron-updater ;
// - lancé depuis le clone git (npm start) : git pull + npm install, confiés à jdr/mettre-a-jour.bat.
const { creerGithub, LimiteGithub } = require('./commun/github');
const GITHUB_REPO = 'RagnardRock/atelier';
const REPO = path.join(__dirname, '..');

function git(args) {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd: REPO, windowsHide: true }, (err, stdout, stderr) => {
      if (err) reject(Object.assign(new Error((stderr || err.message).trim()), { code: err.code }));
      else resolve(stdout.trim());
    });
  });
}
function newer(a, b) {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}
let github = null;
async function latestRelease() {
  github ??= creerGithub({ net, dossier: app.getPath('userData'), agent: 'Volva' });
  const releases = (await github.releases()).filter((r) => /^volva-v\d+\.\d+\.\d+$/.test(r.tag_name));
  let best = null;
  for (const r of releases) {
    const version = r.tag_name.slice('volva-v'.length);
    if (!best || newer(version, best.version)) best = { version, tag: r.tag_name, notes: r.body || '' };
  }
  return best;
}
let autoUpdater = null;
let pendingRelease = null;
function installerUpdater() {
  if (autoUpdater) return autoUpdater;
  ({ autoUpdater } = require('electron-updater'));
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.logger = { info: (m) => log('INFO', `Mise à jour : ${m}`), warn: (m) => log('INFO', `Mise à jour : ${m}`), error: (m) => log('ERREUR', `Mise à jour : ${m}`), debug: () => {} };
  autoUpdater.on('download-progress', (p) => BrowserWindow.getAllWindows()[0]?.webContents.send('update:progress', Math.round(p.percent)));
  return autoUpdater;
}
handle('update:check', async () => {
  if (app.isPackaged) {
    let release;
    try {
      release = await latestRelease();
    } catch (err) {
      if (err instanceof LimiteGithub) throw err;
      throw new Error(`Impossible de contacter GitHub : ${err.message.split('\n')[0]}`);
    }
    if (!release || !newer(release.version, app.getVersion())) return { mode: 'installer', version: app.getVersion(), changes: [] };
    pendingRelease = release;
    const changes = release.notes.split('\n').map((l) => l.replace(/^\s*[-*•]\s*/, '').trim()).filter(Boolean);
    return { mode: 'installer', version: release.version, changes: changes.length ? changes : [`Version ${release.version}`] };
  }
  try {
    await git(['fetch', '--quiet']);
  } catch (err) {
    if (err.code === 'ENOENT' || /ENOENT/.test(err.message)) throw new Error('git est introuvable : installe Git pour Windows pour pouvoir mettre Völva à jour');
    throw new Error(`Impossible de contacter GitHub : ${err.message}`);
  }
  const branch = await git(['rev-parse', '--abbrev-ref', 'HEAD']);
  const upstream = await git(['rev-parse', '--abbrev-ref', '@{u}']).catch(() => null);
  if (!upstream) throw new Error(`La branche « ${branch} » n'est reliée à aucune branche GitHub`);
  const changes = await git(['log', '--format=%s', 'HEAD..@{u}', '--', 'jdr']);
  return { mode: 'git', branch, changes: changes ? changes.split('\n') : [] };
});
handle('update:install', async () => {
  log('INFO', 'Mise à jour lancée depuis le bouton');
  if (app.isPackaged) {
    if (!pendingRelease) throw new Error('Cherche d\'abord la mise à jour');
    const updater = installerUpdater();
    updater.setFeedURL({ provider: 'generic', url: `https://github.com/${GITHUB_REPO}/releases/download/${pendingRelease.tag}` });
    const result = await updater.checkForUpdates();
    if (!result?.isUpdateAvailable) throw new Error(`La Release ${pendingRelease.tag} ne contient pas d'installeur utilisable`);
    await updater.downloadUpdate();
    setTimeout(() => updater.quitAndInstall(true, true), 300);
    return;
  }
  const child = process.platform === 'win32'
    ? spawn('cmd.exe', ['/c', 'start', '', path.join(__dirname, 'mettre-a-jour.bat')], { cwd: REPO, detached: true, stdio: 'ignore' })
    : spawn('sh', [path.join(__dirname, 'mettre-a-jour.sh')], { cwd: REPO, detached: true, stdio: 'ignore' });
  child.unref();
  setTimeout(() => app.quit(), 300);
});

// --- Fenêtre ---
const TITLE_BAR = { color: '#101014', symbolColor: '#cccccc', height: 40 };
function blurSupported() {
  if (process.platform !== 'win32') return false;
  return Number(os.release().split('.')[2]) >= 22621;
}
const wantsBlur = (config) => Boolean(config.glass && config.windowBlur && blurSupported());
handle('window:theme', async (event, { glass, blur }) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const wanted = Boolean(glass && blur && blurSupported());
  const useBlur = wanted && win.blurCapable;
  if (win.blurCapable) {
    win.setBackgroundMaterial(useBlur ? 'acrylic' : 'none');
    win.setBackgroundColor(useBlur ? '#00000000' : '#101014');
  }
  if (process.platform !== 'darwin') win.setTitleBarOverlay({ ...TITLE_BAR, color: useBlur ? '#00000000' : '#101014' });
  return { blur: useBlur, needsRestart: wanted && !win.blurCapable };
});
handle('window:blurSupported', async () => blurSupported());

const WINDOW_ICON = path.join(__dirname, 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
function createWindow(config) {
  const blur = wantsBlur(config);
  const win = new BrowserWindow({
    width: 1600, height: 940, minWidth: 900, minHeight: 560,
    backgroundColor: blur ? '#00000000' : '#101014',
    ...(blur ? { backgroundMaterial: 'acrylic' } : {}),
    title: 'Völva',
    ...(fsSync.existsSync(WINDOW_ICON) ? { icon: WINDOW_ICON } : {}),
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 12, y: 13 } } : { titleBarOverlay: { ...TITLE_BAR, color: blur ? '#00000000' : '#101014' } }),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.blurCapable = blur;
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.on('will-navigate', (event, url) => { if (url !== win.webContents.getURL()) event.preventDefault(); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F12') {
      event.preventDefault();
      win.webContents.toggleDevTools();
    }
  });
  return win;
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(async () => {
    const config = await readConfig();
    log('INFO', `Démarrage de Völva ${app.getVersion()}`);
    Menu.setApplicationMenu(null);
    brancherProtocole();
    createWindow(config);
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => seance.fermer());
}
