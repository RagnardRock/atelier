// Processus principal de Drög.
// Il crée la fenêtre, lit et écrit les fichiers .drog, et fabrique les exports :
// - PNG et PDF : la page est rendue dans une fenêtre cachée de la bonne largeur, puis photographiée ou imprimée ;
// - site pour Rune : les fichiers HTML/CSS/images préparés par l'interface sont écrits dans un dossier.
// Tout le dessin (la toile, les calques, l'inspecteur) se passe dans l'interface (renderer/).

const { app, BrowserWindow, dialog, ipcMain, Menu, net, safeStorage, shell } = require('electron');
const { execFile, spawn } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');

// Réglages et journal dans %APPDATA%\atelier-maquette.
app.setPath('userData', path.join(app.getPath('appData'), 'atelier-maquette'));
if (process.platform === 'win32') app.setAppUserModelId('fr.ragna.drog');

// --- Journal (drog.log) ---
const logPath = () => path.join(app.getPath('userData'), 'drog.log');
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
  for (const win of BrowserWindow.getAllWindows()) if (!win.cache) win.webContents.send('app:error', message);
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
const DEFAULT_CONFIG = { accentColor: '#5ad1e6', glass: true, windowBlur: false, recents: [], dernierDossier: '', dossierExport: '' };
async function readConfig() {
  try { return { ...DEFAULT_CONFIG, ...JSON.parse(await fs.readFile(configPath(), 'utf8')) }; } catch { return { ...DEFAULT_CONFIG }; }
}
let file = Promise.resolve();
function modifierConfig(fn) {
  const suite = file.then(async () => {
    const config = await readConfig();
    await fn(config);
    await fs.mkdir(path.dirname(configPath()), { recursive: true });
    await fs.writeFile(`${configPath()}.tmp`, JSON.stringify(config, null, 2), 'utf8');
    await fs.rename(`${configPath()}.tmp`, configPath());
    return config;
  });
  file = suite.catch(() => {});
  return suite;
}
handle('config:read', async () => readConfig());
handle('config:write', async (_e, changes) => modifierConfig((c) => Object.assign(c, changes)));
handle('app:version', async () => app.getVersion());

// --- Fichiers .drog ---
// Un fichier .drog est un JSON : les pages, leurs éléments, les couleurs du site, et les images
// (gardées dans le fichier, pour qu'une maquette se partage en un seul fichier).
async function ajouterRecent(chemin) {
  await modifierConfig((c) => {
    c.recents = [chemin, ...c.recents.filter((p) => p !== chemin)].slice(0, 10);
    c.dernierDossier = path.dirname(chemin);
  });
}
async function lireDrog(chemin) {
  const full = path.resolve(String(chemin));
  const texte = await fs.readFile(full, 'utf8');
  let doc;
  try { doc = JSON.parse(texte); } catch { throw new Error(`${path.basename(full)} n'est pas une maquette Drög lisible`); }
  if (!doc || !Array.isArray(doc.pages)) throw new Error(`${path.basename(full)} n'est pas une maquette Drög`);
  await ajouterRecent(full);
  return { chemin: full, doc };
}
handle('fichier:ouvrir', async (event) => {
  const config = await readConfig();
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
    title: 'Ouvrir une maquette',
    defaultPath: config.dernierDossier || app.getPath('documents'),
    properties: ['openFile'],
    filters: [{ name: 'Maquettes Drög', extensions: ['drog'] }],
  });
  if (r.canceled || !r.filePaths.length) return null;
  return lireDrog(r.filePaths[0]);
});
handle('fichier:lire', async (_e, chemin) => lireDrog(chemin));
handle('fichier:recents', async () => (await readConfig()).recents.filter((p) => fsSync.existsSync(p)));
handle('fichier:enregistrer', async (event, chemin, texte, nom) => {
  let cible = chemin;
  if (!cible) {
    const config = await readConfig();
    const r = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
      title: 'Enregistrer la maquette',
      defaultPath: path.join(config.dernierDossier || app.getPath('documents'), `${nom || 'maquette'}.drog`),
      filters: [{ name: 'Maquettes Drög', extensions: ['drog'] }],
    });
    if (r.canceled || !r.filePath) return null;
    cible = r.filePath;
  }
  const full = path.resolve(String(cible));
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(`${full}.tmp`, String(texte), 'utf8');
  await fs.rename(`${full}.tmp`, full);
  await ajouterRecent(full);
  return full;
});

// --- Exports ---
// Une fenêtre cachée rend le HTML préparé par l'interface (renderer/rendu.js) à la largeur voulue.
const tmpDir = () => path.join(app.getPath('userData'), 'tmp');
async function fenetreRendu(html, largeur) {
  await fs.mkdir(tmpDir(), { recursive: true });
  const fichier = path.join(tmpDir(), `rendu-${Date.now()}.html`);
  await fs.writeFile(fichier, html, 'utf8');
  const win = new BrowserWindow({
    show: false, width: largeur, height: 900, useContentSize: true, paintWhenInitiallyHidden: true,
    webPreferences: { offscreen: true, contextIsolation: true },
  });
  win.cache = true;
  await win.loadFile(fichier);
  return { win, fichier };
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

handle('export:dossier', async (event, titre) => {
  const config = await readConfig();
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
    title: titre || 'Choisir le dossier où exporter',
    defaultPath: config.dossierExport || config.dernierDossier || app.getPath('documents'),
    properties: ['openDirectory', 'createDirectory'],
  });
  if (r.canceled || !r.filePaths.length) return null;
  await modifierConfig((c) => { c.dossierExport = r.filePaths[0]; });
  return r.filePaths[0];
});
handle('export:fichierPdf', async (event, nom) => {
  const config = await readConfig();
  const r = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
    title: 'Enregistrer le PDF pour le client',
    defaultPath: path.join(config.dossierExport || config.dernierDossier || app.getPath('documents'), `${nom || 'maquette'}.pdf`),
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (r.canceled || !r.filePath) return null;
  await modifierConfig((c) => { c.dossierExport = path.dirname(r.filePath); });
  return r.filePath;
});

// Une page entière (toute sa hauteur) en PNG.
handle('export:png', async (_e, chemin, html, largeur) => {
  const { win, fichier } = await fenetreRendu(html, largeur);
  try {
    await pause(150);
    const hauteur = Math.min(16000, Math.ceil(await win.webContents.executeJavaScript('document.documentElement.scrollHeight', true).catch(() => 900)));
    win.setContentSize(largeur, hauteur);
    await pause(250);
    const image = await win.webContents.capturePage({ x: 0, y: 0, width: largeur, height: hauteur });
    await fs.writeFile(path.resolve(String(chemin)), image.toPNG());
    return { chemin, largeur, hauteur };
  } finally {
    win.destroy();
    fs.rm(fichier, { force: true }).catch(() => {});
  }
});

// Toutes les pages dans un PDF : une feuille au format A4 (à la largeur du site), les pages longues continuent sur la feuille suivante.
handle('export:pdf', async (_e, chemin, html, largeur) => {
  const { win, fichier } = await fenetreRendu(html, largeur);
  try {
    await pause(200);
    const pouces = largeur / 96;
    const pdf = await win.webContents.printToPDF({ printBackground: true, margins: { marginType: 'none' }, pageSize: { width: pouces, height: pouces * 1.4142 } });
    await fs.writeFile(path.resolve(String(chemin)), pdf);
    return { chemin };
  } finally {
    win.destroy();
    fs.rm(fichier, { force: true }).catch(() => {});
  }
});

// Le site pour Rune : une liste de fichiers { rel, texte } ou { rel, base64 }, écrits dans le dossier choisi.
handle('export:site', async (_e, dossier, fichiers) => {
  const racine = path.resolve(String(dossier));
  const ecrits = [];
  for (const f of fichiers) {
    const full = path.resolve(racine, String(f.rel));
    if (full !== racine && !full.startsWith(racine + path.sep)) throw new Error(`Chemin refusé : ${f.rel}`);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, f.base64 != null ? Buffer.from(f.base64, 'base64') : String(f.texte), f.base64 != null ? undefined : 'utf8');
    ecrits.push(f.rel);
  }
  log('INFO', `Site exporté dans ${racine} (${ecrits.length} fichiers)`);
  return ecrits;
});
handle('export:existe', async (_e, dossier) => fsSync.existsSync(dossier) && fsSync.readdirSync(dossier).length > 0);
handle('export:montrer', async (_e, chemin) => {
  const full = path.resolve(String(chemin));
  if (fsSync.existsSync(full) && fsSync.statSync(full).isFile()) shell.showItemInFolder(full);
  else await shell.openPath(full);
});

// Ouvrir le dossier exporté dans Rune. Rune installé par Atelier est dans %LOCALAPPDATA%\Programs\Rune ;
// lancé depuis le clone, on passe par npm start dans ide/.
function trouverRune() {
  const candidats = [];
  if (process.env.LOCALAPPDATA) candidats.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'Rune', 'Rune.exe'));
  candidats.push(path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'Rune', 'Rune.exe'));
  return candidats.find((c) => fsSync.existsSync(c)) || null;
}
handle('rune:ouvrir', async (_e, dossier) => {
  const full = path.resolve(String(dossier));
  const exe = trouverRune();
  if (exe) {
    spawn(exe, [full], { detached: true, stdio: 'ignore' }).unref();
    log('INFO', `Ouvert dans Rune : ${full}`);
    return { ouvert: true };
  }
  const clone = path.join(__dirname, '..', 'ide');
  if (!app.isPackaged && fsSync.existsSync(path.join(clone, 'node_modules', 'electron'))) {
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    spawn(npm, ['start', '--', full], { cwd: clone, detached: true, stdio: 'ignore', shell: process.platform === 'win32' }).unref();
    return { ouvert: true };
  }
  return { ouvert: false };
});

const { creerGithub, LimiteGithub } = require('./commun/github');

// --- Bifrost : la bibliothèque de blocs (voir bifrost.js) ---
require('./bifrost').register({ handle, app, safeStorage, log });

// --- Retoucher une image dans Skald ---
// L'image est écrite dans %APPDATA%\atelier-maquette\images\<id>.<ext>, Skald l'ouvre, et chaque fois
// que tu l'enregistres dans Skald, Drög la reprend (surveillance du dossier, comme Brokk).
function trouverOutil(nom, dossierClone) {
  const candidats = [];
  if (process.env.LOCALAPPDATA) candidats.push(path.join(process.env.LOCALAPPDATA, 'Programs', nom, `${nom}.exe`));
  candidats.push(path.join(os.homedir(), 'AppData', 'Local', 'Programs', nom, `${nom}.exe`));
  const exe = candidats.find((c) => fsSync.existsSync(c));
  if (exe) return { exe, args: [] };
  const clone = path.join(__dirname, '..', dossierClone);
  if (!app.isPackaged && fsSync.existsSync(path.join(clone, 'node_modules', 'electron'))) {
    const electron = require(path.join(clone, 'node_modules', 'electron'));
    return { exe: electron, args: [clone] };
  }
  return null;
}
const imagesSuivies = new Map(); // chemin → { id, sender, delai }
let surveillanceImages = null;
handle('skald:ouvrir', async (event, id, dataUrl, nom) => {
  const m = /^data:image\/(png|jpe?g|webp|gif);base64,/.exec(String(dataUrl));
  if (!m) throw new Error('Cette image ne peut pas s\'ouvrir dans Skald (SVG ou format inconnu)');
  const dossier = path.join(app.getPath('userData'), 'images');
  await fs.mkdir(dossier, { recursive: true });
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  const fichier = path.join(dossier, `${String(id).replace(/[^a-z0-9_-]/gi, '')}-${(nom || 'image').replace(/\.[a-z0-9]+$/i, '').replace(/[^a-z0-9_-]+/gi, '-').slice(0, 40)}.${ext}`);
  await fs.writeFile(fichier, Buffer.from(dataUrl.slice(m[0].length), 'base64'));
  const skald = trouverOutil('Skald', 'retouche');
  if (!skald) throw new Error('Skald n\'est pas installé sur ce PC (installe-le depuis Atelier)');
  imagesSuivies.set(fichier, { id, sender: event.sender });
  if (!surveillanceImages) {
    surveillanceImages = fsSync.watch(dossier, (_t, f) => {
      if (!f) return;
      const full = path.join(dossier, f.toString());
      const suivi = imagesSuivies.get(full);
      if (!suivi) return;
      clearTimeout(suivi.delai);
      suivi.delai = setTimeout(async () => {
        try {
          const octets = await fs.readFile(full);
          const type = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }[path.extname(full).slice(1)];
          if (!suivi.sender.isDestroyed()) suivi.sender.send('skald:modifiee', suivi.id, `data:${type};base64,${octets.toString('base64')}`);
        } catch (err) {
          log('ERREUR', `Image retouchée illisible : ${err.message}`);
        }
      }, 800);
    });
    surveillanceImages.on('error', () => {});
  }
  spawn(skald.exe, [...skald.args, fichier], { detached: true, stdio: 'ignore' }).unref();
  log('INFO', `Ouvert dans Skald : ${fichier}`);
  return fichier;
});

// --- Mise à jour ---
// Comme Skald, Drög tourne de deux façons et se met à jour selon celle utilisée :
// - Installé avec Drog-Setup.exe (app.isPackaged) : on cherche sur GitHub la Release drog-vX.Y.Z
//   la plus récente. On ne peut pas demander « la dernière Release » du dépôt : celle-là est celle de
//   Rune. Une fois la bonne Release trouvée, electron-updater y télécharge l'installeur (décrit par
//   latest.yml), ferme Drög, l'installe sans rien demander et le relance.
// - Lancé depuis le clone git (npm start) : git pull + npm install, confiés à maquette/mettre-a-jour.bat,
//   lancé dans sa propre fenêtre APRÈS la fermeture de Drög.

const GITHUB_REPO = 'RagnardRock/atelier-releases'; // les installeurs seulement : le code est privé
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

// La Release de Drög la plus récente publiée sur GitHub (on ignore celles des autres outils).
// La liste vient de commun/github.js : le flux des Releases d'abord (pas compté dans la limite de
// 60 demandes par heure de GitHub), l'API seulement en complément, gardée sur le disque.
let github = null;
async function latestDrogRelease() {
  github ??= creerGithub({ net, dossier: app.getPath('userData'), agent: 'Drog' });
  const releases = (await github.releases()).filter((r) => /^drog-v\d+\.\d+\.\d+$/.test(r.tag_name));
  let best = null;
  for (const r of releases) {
    const version = r.tag_name.slice('drog-v'.length);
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
      release = await latestDrogRelease();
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
    if (err.code === 'ENOENT' || /ENOENT/.test(err.message)) throw new Error('git est introuvable : installe Git pour Windows pour pouvoir mettre Drög à jour');
    throw new Error(`Impossible de contacter GitHub : ${err.message}`);
  }
  const branch = await git(['rev-parse', '--abbrev-ref', 'HEAD']);
  const upstream = await git(['rev-parse', '--abbrev-ref', '@{u}']).catch(() => null);
  if (!upstream) throw new Error(`La branche « ${branch} » n'est reliée à aucune branche GitHub`);
  // Seulement ce qui touche Drög (les nouveautés des autres outils ne comptent pas ici).
  const changes = await git(['log', '--format=%s', 'HEAD..@{u}', '--', 'maquette']);
  return { mode: 'git', branch, changes: changes ? changes.split('\n') : [] };
});

handle('update:install', async () => {
  log('INFO', 'Mise à jour lancée depuis le bouton');
  if (app.isPackaged) {
    if (!pendingRelease) throw new Error('Cherche d\'abord la mise à jour');
    const updater = installerUpdater();
    // L'installeur et latest.yml sont dans les fichiers de la Release drog-vX.Y.Z trouvée plus haut.
    updater.setFeedURL({ provider: 'generic', url: `https://github.com/${GITHUB_REPO}/releases/download/${pendingRelease.tag}` });
    const result = await updater.checkForUpdates();
    if (!result?.isUpdateAvailable) throw new Error(`La Release ${pendingRelease.tag} ne contient pas d'installeur utilisable`);
    await updater.downloadUpdate();
    // Installation silencieuse (pas de fenêtre d'installeur), puis Drög se relance tout seul.
    setTimeout(() => updater.quitAndInstall(true, true), 300);
    return;
  }
  const child = process.platform === 'win32'
    ? spawn('cmd.exe', ['/c', 'start', '', path.join(__dirname, 'mettre-a-jour.bat')], { cwd: REPO, detached: true, stdio: 'ignore' })
    : spawn('sh', [path.join(__dirname, 'mettre-a-jour.sh')], { cwd: REPO, detached: true, stdio: 'ignore' });
  child.unref();
  // Le script attend 2 secondes que Drög soit fermé avant de toucher aux fichiers.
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

// Fermer avec des changements non enregistrés : on demande d'abord.
let modifie = false;
let fermetureAccordee = false;
ipcMain.on('etat:modifie', (_e, valeur) => { modifie = Boolean(valeur); });
handle('app:fermer', async (event) => {
  fermetureAccordee = true;
  BrowserWindow.fromWebContents(event.sender)?.close();
});

const WINDOW_ICON = path.join(__dirname, 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
// Une maquette passée en ligne de commande (double-clic sur un fichier .drog).
const drogFromArgs = (argv) => argv.slice(1).filter((a) => !a.startsWith('-') && /\.drog$/i.test(a) && fsSync.existsSync(a)).map((a) => path.resolve(a))[0] || null;
let fichierDemarrage = drogFromArgs(process.argv);
handle('startup', async () => {
  const f = fichierDemarrage;
  fichierDemarrage = null;
  return f;
});

function createWindow(config) {
  const blur = wantsBlur(config);
  const win = new BrowserWindow({
    width: 1600, height: 940, minWidth: 900, minHeight: 560,
    backgroundColor: blur ? '#00000000' : '#101014',
    ...(blur ? { backgroundMaterial: 'acrylic' } : {}),
    title: 'Drög',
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
  win.on('close', (event) => {
    if (!modifie || fermetureAccordee) return;
    event.preventDefault();
    const choix = dialog.showMessageBoxSync(win, {
      type: 'question', title: 'Drög', message: 'Enregistrer la maquette avant de fermer ?',
      buttons: ['Enregistrer', 'Ne pas enregistrer', 'Annuler'], defaultId: 0, cancelId: 2,
    });
    if (choix === 0) win.webContents.send('fichier:enregistrerPuisFermer');
    else if (choix === 1) { fermetureAccordee = true; win.close(); }
  });
  return win;
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const win = BrowserWindow.getAllWindows().find((w) => !w.cache);
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    const f = drogFromArgs(argv);
    if (f) win.webContents.send('fichier:externe', f);
  });
  app.whenReady().then(async () => {
    const config = await readConfig();
    log('INFO', `Démarrage de Drög ${app.getVersion()}`);
    Menu.setApplicationMenu(null);
    createWindow(config);
  });
  app.on('window-all-closed', () => app.quit());
}
