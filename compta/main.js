// Processus principal de Fehu (ᚠ), l'outil de comptes perso et pro de l'Atelier.
// Il crée la fenêtre, lit et écrit le fichier des comptes (fehu.json) avec une sauvegarde par jour,
// ouvre les relevés bancaires choisis et enregistre les exports CSV.
// Tout le reste (lecture des relevés, règles, tableau de bord) se passe dans l'interface (renderer/).
// Rien ne part sur Internet : les comptes restent sur ce PC.

const { app, BrowserWindow, dialog, ipcMain, Menu, net, shell } = require('electron');
const { execFile, spawn } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');

// Réglages, journal et données dans %APPDATA%\atelier-compta.
app.setPath('userData', path.join(app.getPath('appData'), 'atelier-compta'));
if (process.platform === 'win32') app.setAppUserModelId('fr.ragna.fehu');

// --- Journal (fehu.log) ---
const logPath = () => path.join(app.getPath('userData'), 'fehu.log');
async function log(level, message) {
  const line = `${new Date().toISOString()} [${level}] ${message}\n`;
  try {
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
const DEFAULT_CONFIG = { accentColor: '#f0c75e', glass: true, windowBlur: false, dossierDonnees: '', dernierDossierReleves: '', vue: 'tableau' };
async function readConfig() {
  try { return { ...DEFAULT_CONFIG, ...JSON.parse(await fs.readFile(configPath(), 'utf8')) }; } catch { return { ...DEFAULT_CONFIG }; }
}
let fileConfig = Promise.resolve();
function modifierConfig(fn) {
  const suite = fileConfig.then(async () => {
    const config = await readConfig();
    await fn(config);
    await fs.mkdir(path.dirname(configPath()), { recursive: true });
    await fs.writeFile(`${configPath()}.tmp`, JSON.stringify(config, null, 2), 'utf8');
    await fs.rename(`${configPath()}.tmp`, configPath());
    return config;
  });
  fileConfig = suite.catch(() => {});
  return suite;
}
handle('config:read', async () => readConfig());
handle('config:write', async (_e, changes) => modifierConfig((c) => Object.assign(c, changes)));
handle('app:version', async () => app.getVersion());

// --- Les comptes (fehu.json) ---
// Un seul fichier JSON, dans %APPDATA%\atelier-compta\donnees (ou le dossier choisi dans les réglages,
// par exemple un dossier synchronisé). Chaque jour, la première écriture garde une copie de la veille
// dans sauvegardes\ (les 30 dernières).
const dossierParDefaut = () => path.join(app.getPath('userData'), 'donnees');
async function dossierDonnees() {
  const c = await readConfig();
  return c.dossierDonnees && fsSync.existsSync(c.dossierDonnees) ? c.dossierDonnees : dossierParDefaut();
}
const NOM = 'fehu.json';
let ecriture = Promise.resolve();
handle('donnees:lire', async () => {
  const dossier = await dossierDonnees();
  const fichier = path.join(dossier, NOM);
  let texte = null;
  try { texte = await fs.readFile(fichier, 'utf8'); } catch { /* pas encore de fichier : premier lancement */ }
  if (texte == null) return { dossier, donnees: null };
  try {
    return { dossier, donnees: JSON.parse(texte) };
  } catch {
    // Fichier abîmé : on le met de côté (rien n'est perdu) et l'interface propose la dernière sauvegarde.
    const abime = path.join(dossier, `fehu-abime-${Date.now()}.json`);
    await fs.copyFile(fichier, abime);
    log('ERREUR', `fehu.json illisible, copié dans ${abime}`);
    return { dossier, donnees: null, abime };
  }
});
async function sauvegarderDuJour(dossier) {
  const fichier = path.join(dossier, NOM);
  if (!fsSync.existsSync(fichier)) return;
  const jour = new Date().toISOString().slice(0, 10);
  const dossierSauv = path.join(dossier, 'sauvegardes');
  const cible = path.join(dossierSauv, `fehu-${jour}.json`);
  if (fsSync.existsSync(cible)) return;
  await fs.mkdir(dossierSauv, { recursive: true });
  await fs.copyFile(fichier, cible);
  const toutes = (await fs.readdir(dossierSauv)).filter((f) => /^fehu-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  for (const f of toutes.slice(0, Math.max(0, toutes.length - 30))) await fs.rm(path.join(dossierSauv, f), { force: true });
}
handle('donnees:ecrire', async (_e, texte) => {
  const suite = ecriture.then(async () => {
    const dossier = await dossierDonnees();
    await fs.mkdir(dossier, { recursive: true });
    await sauvegarderDuJour(dossier);
    const fichier = path.join(dossier, NOM);
    await fs.writeFile(`${fichier}.tmp`, String(texte), 'utf8');
    await fs.rename(`${fichier}.tmp`, fichier);
  });
  ecriture = suite.catch(() => {});
  return suite;
});
handle('donnees:sauvegardes', async () => {
  const dossierSauv = path.join(await dossierDonnees(), 'sauvegardes');
  const fichiers = fsSync.existsSync(dossierSauv) ? (await fs.readdir(dossierSauv)).filter((f) => /^fehu-.*\.json$/.test(f)).sort().reverse() : [];
  return fichiers.map((f) => ({ nom: f, jour: f.slice(5, 15) }));
});
handle('donnees:restaurer', async (_e, nom) => {
  if (!/^fehu-\d{4}-\d{2}-\d{2}\.json$/.test(String(nom))) throw new Error('Sauvegarde inconnue');
  const texte = await fs.readFile(path.join(await dossierDonnees(), 'sauvegardes', nom), 'utf8');
  return JSON.parse(texte);
});
handle('donnees:montrer', async () => {
  const dossier = await dossierDonnees();
  await fs.mkdir(dossier, { recursive: true });
  await shell.openPath(dossier);
});
// Changer de dossier : le fichier actuel y est copié (s'il n'y a pas déjà un fehu.json, qu'on garde alors).
handle('donnees:changerDossier', async (event) => {
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
    title: 'Dossier où garder tes comptes',
    defaultPath: await dossierDonnees(),
    properties: ['openDirectory', 'createDirectory'],
  });
  if (r.canceled || !r.filePaths.length) return null;
  const avant = path.join(await dossierDonnees(), NOM);
  const nouveau = r.filePaths[0];
  const cible = path.join(nouveau, NOM);
  const existait = fsSync.existsSync(cible);
  if (!existait && fsSync.existsSync(avant)) await fs.copyFile(avant, cible);
  await modifierConfig((c) => { c.dossierDonnees = nouveau; });
  log('INFO', `Dossier des comptes : ${nouveau}${existait ? ' (fichier existant repris)' : ''}`);
  return { dossier: nouveau, existait };
});
handle('donnees:dossierParDefaut', async () => {
  await modifierConfig((c) => { c.dossierDonnees = ''; });
  return dossierParDefaut();
});

// --- Relevés bancaires ---
// On rend les octets bruts : l'interface devine l'encodage (UTF-8 ou Windows-1252) et le format.
handle('releves:choisir', async (event) => {
  const config = await readConfig();
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
    title: 'Importer un relevé bancaire',
    defaultPath: config.dernierDossierReleves || app.getPath('downloads'),
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Relevés (CSV, OFX, QIF)', extensions: ['csv', 'ofx', 'qfx', 'qif', 'txt'] }, { name: 'Tous les fichiers', extensions: ['*'] }],
  });
  if (r.canceled || !r.filePaths.length) return [];
  await modifierConfig((c) => { c.dernierDossierReleves = path.dirname(r.filePaths[0]); });
  const fichiers = [];
  for (const f of r.filePaths) {
    const octets = await fs.readFile(f);
    if (octets.length > 20 * 1024 * 1024) throw new Error(`${path.basename(f)} est trop gros pour un relevé (plus de 20 Mo)`);
    fichiers.push({ nom: path.basename(f), octets });
  }
  return fichiers;
});

// --- Export CSV (pour un tableur, Reikna, ou un comptable) ---
handle('export:csv', async (event, nom, texte) => {
  const r = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
    title: 'Exporter les opérations',
    defaultPath: path.join(app.getPath('documents'), nom),
    filters: [{ name: 'CSV', extensions: ['csv'] }],
  });
  if (r.canceled || !r.filePath) return null;
  // Avec la marque UTF-8 au début, Excel lit bien les accents.
  await fs.writeFile(r.filePath, `﻿${texte}`, 'utf8');
  shell.showItemInFolder(r.filePath);
  return r.filePath;
});

let fermetureAccordee = false;
handle('app:fermer', async (event) => {
  fermetureAccordee = true;
  BrowserWindow.fromWebContents(event.sender)?.close();
});

const { creerGithub, LimiteGithub } = require('./commun/github');

// --- Mise à jour ---
// Comme Skald, Fehu tourne de deux façons et se met à jour selon celle utilisée :
// - Installé avec Fehu-Setup.exe (app.isPackaged) : on cherche sur GitHub la Release fehu-vX.Y.Z
//   la plus récente. On ne peut pas demander « la dernière Release » du dépôt : celle-là est celle de
//   Rune. Une fois la bonne Release trouvée, electron-updater y télécharge l'installeur (décrit par
//   latest.yml), ferme Fehu, l'installe sans rien demander et le relance.
// - Lancé depuis le clone git (npm start) : git pull + npm install, confiés à compta/mettre-a-jour.bat,
//   lancé dans sa propre fenêtre APRÈS la fermeture de Fehu.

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

// 1.10.0 > 1.9.3 : on compare nombre par nombre, pas comme du texte.
function newer(a, b) {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}

// La Release de Fehu la plus récente publiée sur GitHub (on ignore celles des autres outils).
// La liste vient de commun/github.js : le flux des Releases d'abord (pas compté dans la limite de
// 60 demandes par heure de GitHub), l'API seulement en complément, gardée sur le disque.
let github = null;
async function latestFehuRelease() {
  github ??= creerGithub({ net, dossier: app.getPath('userData'), agent: 'Fehu' });
  const releases = (await github.releases()).filter((r) => /^fehu-v\d+\.\d+\.\d+$/.test(r.tag_name));
  let best = null;
  for (const r of releases) {
    const version = r.tag_name.slice('fehu-v'.length);
    if (!best || newer(version, best.version)) best = { version, tag: r.tag_name, notes: r.body || '' };
  }
  return best;
}

let autoUpdater = null;
let pendingRelease = null;
function installerUpdater() {
  if (autoUpdater) return autoUpdater;
  ({ autoUpdater } = require('electron-updater'));
  autoUpdater.autoDownload = false; // on télécharge seulement quand tu cliques « Mettre à jour »
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.logger = { info: (m) => log('INFO', `Mise à jour : ${m}`), warn: (m) => log('INFO', `Mise à jour : ${m}`), error: (m) => log('ERREUR', `Mise à jour : ${m}`), debug: () => {} };
  autoUpdater.on('download-progress', (p) => BrowserWindow.getAllWindows()[0]?.webContents.send('update:progress', Math.round(p.percent)));
  return autoUpdater;
}

handle('update:check', async () => {
  if (app.isPackaged) {
    let release;
    try {
      release = await latestFehuRelease();
    } catch (err) {
      if (err instanceof LimiteGithub) throw err; // le message dit déjà quoi faire et quand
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
    if (err.code === 'ENOENT' || /ENOENT/.test(err.message)) throw new Error('git est introuvable : installe Git pour Windows pour pouvoir mettre Fehu à jour');
    throw new Error(`Impossible de contacter GitHub : ${err.message}`);
  }
  const branch = await git(['rev-parse', '--abbrev-ref', 'HEAD']);
  const upstream = await git(['rev-parse', '--abbrev-ref', '@{u}']).catch(() => null);
  if (!upstream) throw new Error(`La branche « ${branch} » n'est reliée à aucune branche GitHub`);
  // Seulement ce qui touche Fehu (les nouveautés des autres outils ne comptent pas ici).
  const changes = await git(['log', '--format=%s', 'HEAD..@{u}', '--', 'compta']);
  return { mode: 'git', branch, changes: changes ? changes.split('\n') : [] };
});

handle('update:install', async () => {
  log('INFO', 'Mise à jour lancée depuis le bouton');
  if (app.isPackaged) {
    if (!pendingRelease) throw new Error('Cherche d\'abord la mise à jour');
    const updater = installerUpdater();
    // L'installeur et latest.yml sont dans les fichiers de la Release fehu-vX.Y.Z trouvée plus haut.
    updater.setFeedURL({ provider: 'generic', url: `https://github.com/${GITHUB_REPO}/releases/download/${pendingRelease.tag}` });
    const result = await updater.checkForUpdates();
    if (!result?.isUpdateAvailable) throw new Error(`La Release ${pendingRelease.tag} ne contient pas d'installeur utilisable`);
    await updater.downloadUpdate();
    // Installation silencieuse (pas de fenêtre d'installeur), puis Fehu se relance tout seul.
    setTimeout(() => updater.quitAndInstall(true, true), 300);
    return;
  }
  const child = process.platform === 'win32'
    ? spawn('cmd.exe', ['/c', 'start', '', path.join(__dirname, 'mettre-a-jour.bat')], { cwd: REPO, detached: true, stdio: 'ignore' })
    : spawn('sh', [path.join(__dirname, 'mettre-a-jour.sh')], { cwd: REPO, detached: true, stdio: 'ignore' });
  child.unref();
  // Le script attend 2 secondes que Fehu soit fermé avant de toucher aux fichiers.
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
    width: 1440, height: 900, minWidth: 900, minHeight: 560,
    backgroundColor: blur ? '#00000000' : '#101014',
    ...(blur ? { backgroundMaterial: 'acrylic' } : {}),
    title: 'Fehu',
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
  // Avant de fermer : l'interface enregistre ce qui ne l'est pas encore (l'enregistrement est automatique).
  win.on('close', (event) => {
    if (fermetureAccordee) return;
    event.preventDefault();
    win.webContents.send('app:avantFermeture');
    setTimeout(() => { fermetureAccordee = true; if (!win.isDestroyed()) win.close(); }, 1500);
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
    log('INFO', `Démarrage de Fehu ${app.getVersion()}`);
    Menu.setApplicationMenu(null);
    createWindow(config);
  });
  app.on('window-all-closed', () => app.quit());
}
