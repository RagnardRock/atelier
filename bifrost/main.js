// Processus principal de l'appli Bifrost.
// L'appli ne contient pas Bifrost : c'est une fenêtre de l'Atelier qui ouvre ton Bifrost en ligne
// (https://bifrost.ragnardrock.fr par défaut), avec sa propre barre (précédent, suivant, accueil,
// ouvrir dans le navigateur, réglages, mise à jour). La page de Bifrost tourne dans une <webview>
// (renderer/index.html), séparée de l'interface de l'appli : elle n'a accès à rien d'autre qu'à
// Bifrost lui-même. Ta connexion est gardée d'une fois sur l'autre (partition persist:bifrost).

const { app, BrowserWindow, clipboard, ipcMain, Menu, net, session, shell } = require('electron');
const { execFile, spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const os = require('node:os');
const { decider, origine, normaliserAdresse } = require('./liens');

// Réglages, connexion et journal dans %APPDATA%\atelier-bifrost, que l'appli soit lancée depuis le
// clone (npm start) ou installée avec Bifrost-Setup.exe.
app.setPath('userData', path.join(app.getPath('appData'), 'atelier-bifrost'));
// Même identifiant que l'installeur (package.json › build.appId) : Windows range la fenêtre
// sous l'icône épinglée de Bifrost dans la barre des tâches.
if (process.platform === 'win32') app.setAppUserModelId('fr.ragna.bifrost');

const PARTITION = 'persist:bifrost';

// --- Journal (bifrost.log) ---
const logPath = () => path.join(app.getPath('userData'), 'bifrost.log');
const MAX_LOG_SIZE = 1024 * 1024;

async function log(level, message) {
  const line = `${new Date().toISOString()} [${level}] ${message}\n`;
  try {
    const { size } = await fs.stat(logPath()).catch(() => ({ size: 0 }));
    if (size > MAX_LOG_SIZE) await fs.rename(logPath(), logPath().replace(/\.log$/, '.old.log'));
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

// Comme ipcMain.handle, mais chaque erreur est aussi écrite dans le journal.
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
const DEFAULT_CONFIG = {
  adresse: 'https://bifrost.ragnardrock.fr', // ton Bifrost (une autre adresse pour essayer en local)
  rouvrir: true,          // rouvrir au démarrage la dernière page vue (sinon : l'accueil)
  dernierePage: '',
  zoom: 0,                // Ctrl+molette, Ctrl+plus / moins, Ctrl+0
  accentColor: '#a78bfa', // comme les autres outils : accent, verre, flou de Windows 11
  glass: true,
  windowBlur: false,
};

let config = { ...DEFAULT_CONFIG };
async function readConfig() {
  try {
    config = { ...DEFAULT_CONFIG, ...JSON.parse(await fs.readFile(configPath(), 'utf8')) };
  } catch {
    config = { ...DEFAULT_CONFIG };
  }
  return config;
}
async function writeConfig(changes) {
  Object.assign(config, changes);
  await fs.mkdir(path.dirname(configPath()), { recursive: true });
  const temp = `${configPath()}.tmp`;
  await fs.writeFile(temp, JSON.stringify(config, null, 1), 'utf8');
  await fs.rename(temp, configPath());
  return config;
}

handle('config:read', async () => ({ config, path: configPath() }));
handle('config:write', async (_event, changes) => {
  const c = { ...changes };
  if ('adresse' in c) {
    c.adresse = normaliserAdresse(c.adresse);
    if (!c.adresse) throw new Error('Cette adresse n\'est pas une adresse web (exemple : https://bifrost.ragnardrock.fr)');
    if (c.adresse !== config.adresse) c.dernierePage = '';
  }
  return writeConfig(c);
});
handle('app:version', async () => app.getVersion());
handle('clipboard:writeText', async (_event, text) => clipboard.writeText(String(text)));

// La page à ouvrir dans une fenêtre : celle demandée (nouvelle fenêtre), sinon la dernière vue
// (si elle est encore sur le même Bifrost), sinon l'accueil.
const pagesDemandees = new Map(); // id de la fenêtre → adresse
handle('demarrage', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const demandee = pagesDemandees.get(win.id);
  pagesDemandees.delete(win.id);
  const derniere = config.rouvrir && config.dernierePage && origine(config.dernierePage) === origine(config.adresse) ? config.dernierePage : '';
  return { adresse: config.adresse, page: demandee || derniere || config.adresse, zoom: config.zoom, principale: win.id === fenetrePrincipale?.id };
});
// La fenêtre principale retient sa page (écrite dans config.json à la fermeture).
let pageVue = '';
handle('page:vue', async (event, adresse) => {
  if (BrowserWindow.fromWebContents(event.sender)?.id === fenetrePrincipale?.id && origine(adresse) === origine(config.adresse)) pageVue = String(adresse);
});
handle('navigateur:ouvrir', async (_event, adresse) => {
  if (decider(adresse, config.adresse, { nouvelleFenetre: true }) === 'bloquer') throw new Error('Adresse refusée');
  await shell.openExternal(String(adresse));
});
handle('fenetre:nouvelle', async (_event, adresse) => {
  if (origine(adresse) !== origine(config.adresse)) throw new Error('Seules les pages de Bifrost s\'ouvrent dans l\'appli');
  createWindow({ page: adresse });
});

// --- La page de Bifrost (la <webview>) ---
// Ce qu'elle a le droit de demander au navigateur : copier/coller, plein écran, notifications,
// caméra (photo prise depuis l'éditeur), choisir des fichiers. Seulement depuis Bifrost.
const PERMISSIONS = new Set(['clipboard-read', 'clipboard-sanitized-write', 'fullscreen', 'notifications', 'media', 'fileSystem', 'pointerLock']);
function reglerSession() {
  const s = session.fromPartition(PARTITION);
  s.setPermissionRequestHandler((_wc, permission, callback, details) => {
    callback(PERMISSIONS.has(permission) && origine(details.requestingUrl || '') === origine(config.adresse));
  });
  s.setPermissionCheckHandler((_wc, permission, requestingOrigin) => PERMISSIONS.has(permission) && requestingOrigin === origine(config.adresse));
  s.setSpellCheckerLanguages(['fr']);
  // Un export de site (ZIP) ou un fichier téléchargé : Windows demande où l'enregistrer, et on
  // prévient quand c'est fini.
  s.on('will-download', (_event, item, wc) => {
    item.once('done', (_e, etat) => {
      const hote = BrowserWindow.fromWebContents(wc.hostWebContents || wc);
      if (etat === 'completed') hote?.webContents.send('telechargement:fini', { nom: item.getFilename(), chemin: item.getSavePath() });
    });
  });
}

// Menu du clic droit dans la page de Bifrost (Electron n'en met aucun) : couper, copier, coller,
// corrections d'orthographe, liens et images.
function menuContextuel(wc, p) {
  const items = [];
  if (p.misspelledWord) {
    for (const s of p.dictionarySuggestions.slice(0, 5)) items.push({ label: s, click: () => wc.replaceMisspelling(s) });
    if (!p.dictionarySuggestions.length) items.push({ label: 'Aucune suggestion', enabled: false });
    items.push({ label: 'Ajouter au dictionnaire', click: () => wc.session.addWordToSpellCheckerDictionary(p.misspelledWord) }, { type: 'separator' });
  }
  if (p.linkURL) {
    items.push(
      { label: 'Ouvrir le lien dans le navigateur', click: () => decider(p.linkURL, config.adresse, { nouvelleFenetre: true }) !== 'bloquer' && shell.openExternal(p.linkURL) },
      { label: 'Copier l\'adresse du lien', click: () => clipboard.writeText(p.linkURL) },
      { type: 'separator' },
    );
  }
  if (p.mediaType === 'image' && p.srcURL) {
    items.push({ label: 'Copier l\'image', click: () => wc.copyImageAt(p.x, p.y) }, { label: 'Copier l\'adresse de l\'image', click: () => clipboard.writeText(p.srcURL) }, { type: 'separator' });
  }
  const f = p.editFlags;
  if (p.isEditable) {
    items.push(
      { label: 'Annuler', accelerator: 'CmdOrCtrl+Z', enabled: f.canUndo, click: () => wc.undo() },
      { label: 'Rétablir', accelerator: 'CmdOrCtrl+Y', enabled: f.canRedo, click: () => wc.redo() },
      { type: 'separator' },
      { label: 'Couper', accelerator: 'CmdOrCtrl+X', enabled: f.canCut, click: () => wc.cut() },
    );
  }
  if (p.isEditable || p.selectionText) items.push({ label: 'Copier', accelerator: 'CmdOrCtrl+C', enabled: f.canCopy, click: () => wc.copy() });
  if (p.isEditable) {
    items.push(
      { label: 'Coller', accelerator: 'CmdOrCtrl+V', enabled: f.canPaste, click: () => wc.paste() },
      { label: 'Coller sans la mise en forme', accelerator: 'CmdOrCtrl+Shift+V', enabled: f.canPaste, click: () => wc.pasteAndMatchStyle() },
    );
  }
  items.push({ label: 'Tout sélectionner', accelerator: 'CmdOrCtrl+A', click: () => wc.selectAll() });
  if (!p.isEditable && !p.selectionText) {
    items.unshift(
      { label: 'Précédent', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() },
      { label: 'Recharger', click: () => wc.reload() },
      { type: 'separator' },
    );
  }
  while (items.at(-1)?.type === 'separator') items.pop();
  Menu.buildFromTemplate(items).popup({ window: BrowserWindow.fromWebContents(wc.hostWebContents) });
}

// Les raccourcis qui marchent aussi quand la page de Bifrost a le focus.
function raccourcis(wc, event, input) {
  if (input.type !== 'keyDown') return;
  const ctrl = input.control || input.meta;
  const touche = input.key.toLowerCase();
  const zoom = (z) => {
    wc.setZoomLevel(z);
    writeConfig({ zoom: z }).catch(() => {});
  };
  let fait = true;
  if (input.key === 'F5' || (ctrl && !input.shift && touche === 'r')) wc.reload();
  else if (input.key === 'F12') wc.toggleDevTools();
  else if (input.alt && input.key === 'ArrowLeft') wc.navigationHistory.goBack();
  else if (input.alt && input.key === 'ArrowRight') wc.navigationHistory.goForward();
  else if (input.alt && input.key === 'Home') wc.loadURL(config.adresse);
  else if (ctrl && (touche === '+' || touche === '=')) zoom(Math.min(wc.getZoomLevel() + 0.5, 4));
  else if (ctrl && touche === '-') zoom(Math.max(wc.getZoomLevel() - 0.5, -3));
  else if (ctrl && touche === '0') zoom(0);
  else if (ctrl && touche === 'n') createWindow({});
  else if (ctrl && touche === ',') wc.hostWebContents?.send('raccourci', 'reglages');
  else fait = false;
  if (fait) event.preventDefault();
}

app.on('web-contents-created', (_event, wc) => {
  // L'interface de l'appli : la <webview> qu'elle crée ne reçoit aucun pouvoir en plus, et ne peut
  // ouvrir que ton Bifrost.
  wc.on('will-attach-webview', (event, webPreferences, params) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.spellcheck = true;
    if (params.partition !== PARTITION || origine(params.src) !== origine(config.adresse)) {
      log('ERREUR', `Page refusée dans la fenêtre : ${params.src}`);
      event.preventDefault();
    }
  });
  if (wc.getType() !== 'webview') return;

  // Un lien « nouvel onglet » : une page de Bifrost s'ouvre dans une nouvelle fenêtre de l'appli,
  // le reste dans ton navigateur.
  wc.setWindowOpenHandler(({ url }) => {
    const ou = decider(url, config.adresse, { nouvelleFenetre: true });
    if (ou === 'fenetre') createWindow({ page: url });
    else if (ou === 'navigateur') shell.openExternal(url);
    return { action: 'deny' };
  });
  const garder = (event, url) => {
    const ou = decider(url, config.adresse);
    if (ou === 'ici') return;
    event.preventDefault();
    if (ou === 'navigateur') shell.openExternal(url);
  };
  wc.on('will-navigate', garder);
  wc.on('will-redirect', (event, url) => {
    // Une redirection du serveur (connexion Instagram → retour sur Bifrost) : on ne la casse pas,
    // sauf vers un tout autre site.
    if (decider(url, config.adresse) === 'navigateur') garder(event, url);
  });
  wc.on('context-menu', (_e, p) => menuContextuel(wc, p));
  wc.on('before-input-event', (event, input) => raccourcis(wc, event, input));
  wc.on('zoom-changed', (_e, sens) => {
    const z = Math.max(-3, Math.min(4, wc.getZoomLevel() + (sens === 'in' ? 0.5 : -0.5)));
    wc.setZoomLevel(z);
    writeConfig({ zoom: z }).catch(() => {});
  });
});

// --- Mise à jour ---
// Comme les autres outils de l'Atelier, l'appli tourne de deux façons et se met à jour selon celle utilisée :
// - Installée avec Bifrost-Setup.exe (app.isPackaged) : on cherche sur GitHub la Release bifrost-vX.Y.Z
//   la plus récente (pas « la dernière Release » du dépôt : celle-là est celle de Rune), puis
//   electron-updater y télécharge l'installeur, ferme l'appli, l'installe sans rien demander et la relance.
// - Lancée depuis le clone git (npm start) : git pull + npm install, confiés à bifrost/mettre-a-jour.bat,
//   lancé dans sa propre fenêtre APRÈS la fermeture de l'appli.
// Bifrost lui-même (le site en ligne) se met à jour tout seul sur le serveur : rien à faire ici.
const { creerGithub, LimiteGithub } = require('./commun/github');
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

let github = null;
async function derniereRelease() {
  github ??= creerGithub({ net, dossier: app.getPath('userData'), agent: 'Bifrost' });
  const releases = (await github.releases()).filter((r) => /^bifrost-v\d+\.\d+\.\d+$/.test(r.tag_name));
  let best = null;
  for (const r of releases) {
    const version = r.tag_name.slice('bifrost-v'.length);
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
      release = await derniereRelease();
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
    if (err.code === 'ENOENT' || /ENOENT/.test(err.message)) throw new Error('git est introuvable : installe Git pour Windows pour pouvoir mettre l\'appli à jour');
    throw new Error(`Impossible de contacter GitHub : ${err.message}`);
  }
  const branch = await git(['rev-parse', '--abbrev-ref', 'HEAD']);
  const upstream = await git(['rev-parse', '--abbrev-ref', '@{u}']).catch(() => null);
  if (!upstream) throw new Error(`La branche « ${branch} » n'est reliée à aucune branche GitHub`);
  // Seulement ce qui touche l'appli (les nouveautés des autres outils ne comptent pas ici).
  const changes = await git(['log', '--format=%s', 'HEAD..@{u}', '--', 'bifrost']);
  return { mode: 'git', branch, changes: changes ? changes.split('\n') : [] };
});

handle('update:install', async () => {
  log('INFO', 'Mise à jour lancée depuis le bouton');
  await enregistrerFenetre();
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

// --- Fenêtres ---
// La barre de titre reprend le fond sombre de Bifrost (#0b0c12).
const TITLE_BAR = { color: '#0b0c12', symbolColor: '#c9cbd6', height: 40 };
const WINDOW_ICON = path.join(__dirname, 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
// Flou de Windows 11 derrière la barre (comme les autres outils ; la page de Bifrost reste opaque).
function blurSupported() {
  if (process.platform !== 'win32') return false;
  return Number(os.release().split('.')[2]) >= 22621;
}
const wantsBlur = () => Boolean(config.glass && config.windowBlur && blurSupported());
handle('window:theme', async (event, { glass, blur }) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const wanted = Boolean(glass && blur && blurSupported());
  const useBlur = wanted && win.blurCapable;
  if (win.blurCapable) {
    win.setBackgroundMaterial(useBlur ? 'acrylic' : 'none');
    win.setBackgroundColor(useBlur ? '#00000000' : '#0b0c12');
  }
  if (process.platform !== 'darwin') win.setTitleBarOverlay({ ...TITLE_BAR, color: useBlur ? '#00000000' : '#0b0c12' });
  return { blur: useBlur, needsRestart: wanted && !win.blurCapable };
});
handle('window:blurSupported', async () => blurSupported());
const fenetrePath = () => path.join(app.getPath('userData'), 'fenetre.json');
let fenetrePrincipale = null;

// Taille et position de la fenêtre principale, et sa page, gardées d'une fois sur l'autre.
async function enregistrerFenetre() {
  const win = fenetrePrincipale;
  if (!win || win.isDestroyed()) return;
  const b = win.getNormalBounds();
  try { fsSync.writeFileSync(fenetrePath(), JSON.stringify({ ...b, maximized: win.isMaximized() })); } catch { /* pas grave */ }
  // Écrit tout de suite (pas d'attente) : l'appli se ferme juste après.
  if (pageVue) {
    config.dernierePage = pageVue;
    try { fsSync.writeFileSync(configPath(), JSON.stringify(config, null, 1)); } catch { /* pas grave */ }
  }
}

function createWindow({ page, bornes } = {}) {
  const principale = !fenetrePrincipale || fenetrePrincipale.isDestroyed();
  // Les autres fenêtres (l'éditeur d'un site…) s'ouvrent un peu décalées de celle d'où elles viennent.
  const parent = BrowserWindow.getFocusedWindow();
  const decale = !principale && parent ? parent.getBounds() : null;
  const win = new BrowserWindow({
    width: bornes?.width || decale?.width || 1400,
    height: bornes?.height || decale?.height || 900,
    ...(bornes?.x !== undefined ? { x: bornes.x, y: bornes.y } : decale ? { x: decale.x + 32, y: decale.y + 32 } : {}),
    minWidth: 420,
    minHeight: 400,
    backgroundColor: wantsBlur() ? '#00000000' : '#0b0c12',
    ...(wantsBlur() ? { backgroundMaterial: 'acrylic' } : {}),
    title: 'Bifrost',
    ...(fsSync.existsSync(WINDOW_ICON) ? { icon: WINDOW_ICON } : {}),
    // Pas de barre de titre système : celle de l'interface la remplace,
    // et Windows y dessine ses boutons réduire / agrandir / fermer.
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 12, y: 13 } } : { titleBarOverlay: { ...TITLE_BAR, color: wantsBlur() ? '#00000000' : '#0b0c12' } }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
    },
  });
  win.blurCapable = wantsBlur();
  if (principale) fenetrePrincipale = win;
  if (page) pagesDemandees.set(win.id, page);
  if (bornes?.maximized) win.maximize();
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // L'interface de l'appli ne change jamais de page.
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('before-input-event', (event, input) => {
    // Ctrl+Maj+I : outils de développement de l'interface de l'appli (F12 = ceux de la page de Bifrost).
    if (input.type === 'keyDown' && input.control && input.shift && input.key.toLowerCase() === 'i') {
      event.preventDefault();
      win.webContents.toggleDevTools();
    }
  });
  if (principale) win.on('close', () => { enregistrerFenetre(); });
  return win;
}

// Une seule appli Bifrost : la relancer (depuis Atelier ou le menu Démarrer) ramène sa fenêtre.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const win = fenetrePrincipale && !fenetrePrincipale.isDestroyed() ? fenetrePrincipale : BrowserWindow.getAllWindows()[0];
    if (!win) return createWindow({});
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  app.whenReady().then(async () => {
    await readConfig();
    log('INFO', `Démarrage de Bifrost ${app.getVersion()} (${config.adresse})`);
    Menu.setApplicationMenu(null);
    reglerSession();
    let bornes = null;
    try { bornes = JSON.parse(await fs.readFile(fenetrePath(), 'utf8')); } catch { /* première fois */ }
    createWindow({ bornes });
  });
  app.on('window-all-closed', () => app.quit());
}
