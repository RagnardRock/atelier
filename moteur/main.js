// Processus principal de Saga, le moteur des jeux faits avec Tafl.
// C'est lui qui crée la fenêtre et qui a le droit de lire le disque.
// Le jeu lui-même (dessin des cartes, déplacements, météo) tourne dans l'interface (renderer/),
// dans un <canvas>. Ici, on ne fait que lire les fichiers du dossier de jeu et garder les réglages.
// Saga n'écrit JAMAIS dans le dossier du jeu : c'est Tafl qui le décrit, Saga ne fait que le jouer.

const { app, BrowserWindow, dialog, ipcMain, Menu, net, shell } = require('electron');
const { execFile, spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');

// Le mode joueur (Saga 0.9) : un jeu exporté en .exe (voir exporter.js) est une copie de Saga avec le
// jeu rangé dans resources/jeu. Saga ouvre alors ce jeu tout de suite, sans ses menus (ouvrir un autre
// jeu, recharger, mise à jour, exporter), et garde réglages et sauvegardes dans %APPDATA%\<NomDuJeu>.
const JEU_INTEGRE = path.join(process.resourcesPath || '', 'jeu');
const joueur = (() => {
  if (!app.isPackaged) return null;
  try {
    const e = JSON.parse(fsSync.readFileSync(path.join(JEU_INTEGRE, 'export.json'), 'utf8'));
    return fsSync.existsSync(path.join(JEU_INTEGRE, 'jeu.json')) ? { titre: String(e.titre || 'Jeu'), cle: String(e.cle || 'MonJeu') } : null;
  } catch {
    return null;
  }
})();

// Réglages et journal dans %APPDATA%\atelier-moteur, que Saga soit lancé depuis le clone
// (npm start) ou installé avec Saga-Setup.exe.
app.setPath('userData', path.join(app.getPath('appData'), joueur ? joueur.cle : 'atelier-moteur'));
// Même identifiant que l'installeur (package.json › build.appId) : Windows range la fenêtre
// sous l'icône épinglée de Saga dans la barre des tâches.
if (process.platform === 'win32') app.setAppUserModelId(joueur ? `fr.ragna.saga.${joueur.cle.toLowerCase()}` : 'fr.ragna.saga');
// La musique du jeu part dès l'ouverture, sans attendre un clic (Saga 0.11).
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// --- Journal (saga.log) ---
const logPath = () => path.join(app.getPath('userData'), 'saga.log');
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
  affichage: 'jeu',      // Saga 1.24 : 'jeu' = le zoom choisi par le jeu dans Tafl, 'perso' = zoom et casesVisibles ci-dessous
  zoom: 0,               // 0 = automatique (le plus grand zoom entier qui montre assez de la carte), sinon ×1 à ×8
  casesVisibles: 11,     // en zoom automatique : combien de cases on voit au moins en hauteur
  courirParDefaut: false, // true : on court sans tenir Maj (Maj fait alors marcher)
  meteo: true,           // montrer la météo des cartes
  effetsSol: true,       // Saga 1.20 : les effets au passage des tuiles (herbes, eau, traces)
  tactile: 'jeu',        // Saga 1.28 : les commandes tactiles : 'jeu' (le choix du jeu), 'auto', 'toujours', 'jamais'
  // Saga 0.11 : le son, le texte et les commandes du joueur (réglages › Son, Texte, Commandes).
  volumeMusique: 70,     // de 0 à 100
  volumeSons: 80,        // bruitages et fonds sonores, de 0 à 100
  vitesseTexte: 'normale', // lente, normale, rapide, instantanee
  touches: null,         // null = les touches par défaut ; sinon { haut: ['ArrowUp', 'KeyW'], … } (event.code)
  manette: null,         // null = les boutons par défaut ; sinon { action: [0], retour: [1], … }
  jeuxRecents: [],       // les dossiers de jeu ouverts, du plus récent au plus ancien
  modeTable: {},         // Saga 0.14 : dossier du jeu → true s'il a été joué en mode table la dernière fois
  // Saga 1.0 : le multijoueur. Le nom qu'on montre aux amis, et l'apparence choisie (un personnage du jeu).
  multiNom: '',
  multiApparence: '',
};

async function readConfig() {
  try {
    return { ...DEFAULT_CONFIG, ...JSON.parse(await fs.readFile(configPath(), 'utf8')) };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}
async function writeConfig(config) {
  await fs.mkdir(path.dirname(configPath()), { recursive: true });
  // Fichier temporaire puis renommage : un plantage en pleine écriture ne casse pas les réglages.
  const temp = `${configPath()}.tmp`;
  await fs.writeFile(temp, JSON.stringify(config, null, 2), 'utf8');
  await fs.rename(temp, configPath());
}
let file = Promise.resolve();
function modifierConfig(fn) {
  const suite = file.then(async () => {
    const config = await readConfig();
    await fn(config);
    await writeConfig(config);
    return config;
  });
  file = suite.catch(() => {});
  return suite;
}

handle('config:read', async () => ({ config: await readConfig(), path: configPath() }));
handle('config:write', async (_event, changes) => modifierConfig((config) => Object.assign(config, changes)));
handle('app:version', async () => app.getVersion());

// --- Le jeu ---
// Un jeu = un dossier écrit par Tafl (voir tuiles/FORMAT.md) : jeu.json, tuiles.tafl, cartes/*.json,
// donnees/*.json. On lit tout d'un coup et on l'envoie à l'interface sous forme de textes : le moteur
// (renderer/moteur/) ne touche jamais au disque, ce qui lui permettra un jour de tourner dans un
// navigateur (un export web du jeu).
// Le tiret bas est permis : les données du pack JDR s'appellent donnees/classes_jdr.json, monstres_jdr.json…
const MAP_FILE = /^cartes\/[a-z0-9_-]+\.json$/;
const DATA_FILE = /^donnees\/[a-z0-9_-]+\.json$/;
const SCRIPT_FILE = /^scripts\/[a-z0-9][a-z0-9_-]{0,59}\.js$/; // les scripts JS du jeu (Saga 0.12)
const TILES_FILE = /^[\w.-]+\.tafl$/;
const relJeu = (rel) => String(rel || '').replace(/\\/g, '/');

// Le dossier du jeu, que l'on donne le dossier ou son jeu.json.
function dossierDuJeu(cible) {
  let full = path.resolve(String(cible));
  if (path.basename(full).toLowerCase() === 'jeu.json') full = path.dirname(full);
  return full;
}

async function lireJeu(cible) {
  const dossier = dossierDuJeu(cible);
  const jeuPath = path.join(dossier, 'jeu.json');
  const jeu = await fs.readFile(jeuPath, 'utf8').catch(() => null);
  if (jeu === null) throw new Error(`Pas de jeu.json dans ${dossier} : choisis le dossier d'un jeu créé avec Tafl (Fichier › Nouveau jeu)`);
  let data = {};
  try { data = JSON.parse(jeu); } catch { /* le moteur dira que le fichier est abîmé */ }
  const tuilesRel = TILES_FILE.test(relJeu(data.tuiles)) ? relJeu(data.tuiles) : 'tuiles.tafl';
  const tuiles = await fs.readFile(path.join(dossier, tuilesRel), 'utf8').catch(() => null);
  const cartes = {};
  for (const c of Array.isArray(data.cartes) ? data.cartes : []) {
    const rel = relJeu(c?.fichier);
    if (!MAP_FILE.test(rel)) continue;
    const text = await fs.readFile(path.join(dossier, rel), 'utf8').catch(() => null);
    if (text !== null) cartes[rel] = text;
  }
  const donnees = {};
  for (const f of Object.values(data.donnees && typeof data.donnees === 'object' ? data.donnees : {})) {
    const rel = relJeu(f);
    if (!DATA_FILE.test(rel)) continue;
    const text = await fs.readFile(path.join(dossier, rel), 'utf8').catch(() => null);
    if (text !== null) donnees[rel] = text;
  }
  // Les scripts JS (Saga 0.12) : lus comme du texte. Ils tourneront dans le bac à sable du moteur,
  // jamais dans ce processus (qui, lui, a accès au disque).
  const scripts = {};
  for (const s of Array.isArray(data.scripts) ? data.scripts : []) {
    const rel = relJeu(s?.fichier);
    if (!SCRIPT_FILE.test(rel)) continue;
    const text = await fs.readFile(path.join(dossier, rel), 'utf8').catch(() => null);
    if (text !== null) scripts[rel] = text;
  }
  if (!joueur) await modifierConfig((config) => { config.jeuxRecents = [dossier, ...config.jeuxRecents.filter((d) => d !== dossier)].slice(0, 12); });
  dossierOuvert = dossier;
  log('INFO', `Jeu ouvert : ${dossier}`);
  return { dossier, jeu, tuiles, cartes, donnees, scripts };
}

// Les sons du jeu (Saga 0.11) : sons/<fichier>, lus à la demande (une musique peut peser quelques Mo),
// seulement dans le dossier du jeu ouvert. Le moteur les décode lui-même (Web Audio).
let dossierOuvert = null;
const SOUND_FILE = /^sons\/[^/\\:*?"<>|]+\.(ogg|oga|mp3|wav|m4a|aac|opus|flac|webm)$/i;
async function lireSonDuJeu(rel) {
  const r = relJeu(rel);
  if (!dossierOuvert || !SOUND_FILE.test(r) || r.includes('..')) throw new Error(`Son refusé : ${rel}`);
  const full = path.join(dossierOuvert, r);
  if (path.relative(dossierOuvert, full).startsWith('..')) throw new Error(`Son refusé : ${rel}`);
  const octets = await fs.readFile(full).catch(() => null);
  if (!octets) throw new Error(`introuvable dans le dossier du jeu`);
  return octets;
}
handle('jeu:son', async (_event, rel) => {
  const octets = await lireSonDuJeu(rel);
  return new Uint8Array(octets.buffer, octets.byteOffset, octets.byteLength);
});

handle('jeu:choisir', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const config = await readConfig();
  const result = await dialog.showOpenDialog(win, {
    title: 'Ouvrir un jeu (le dossier créé avec Tafl, ou son jeu.json)',
    defaultPath: config.jeuxRecents[0] ? path.dirname(config.jeuxRecents[0]) : app.getPath('documents'),
    properties: ['openFile', 'openDirectory'],
    filters: [{ name: 'Jeu Tafl', extensions: ['json'] }],
  });
  if (result.canceled || !result.filePaths[0]) return null;
  return lireJeu(result.filePaths[0]);
});
// Ouvrir (ou recharger, F5) un jeu dont on connaît le dossier.
handle('jeu:ouvrir', async (_event, dossier) => {
  const textes = await lireJeu(dossier);
  // Le multijoueur : les amis relisent le jeu (Tafl vient peut-être de l'enregistrer).
  if (reseau.ouvert) reseau.oublierJeu();
  return textes;
});
handle('jeu:recents', async () => (await readConfig()).jeuxRecents.filter((d) => fsSync.existsSync(path.join(d, 'jeu.json'))));
handle('jeu:montrer', async (_event, dossier) => {
  const err = await shell.openPath(dossierDuJeu(dossier));
  if (err) throw new Error(err);
});

// --- Sauvegardes ---
// Une sauvegarde par jeu, dans %APPDATA%\atelier-moteur\sauvegardes (jamais dans le dossier du jeu :
// Saga ne l'écrit pas, et la sauvegarde ne doit pas partir dans Git avec le jeu). Le nom du fichier
// vient du chemin du dossier du jeu.
const crypto = require('node:crypto');
// Un test rapide de Tafl (Saga 0.10) sauvegarde à part (…-test.json) : il n'écrase jamais la vraie partie.
// Saga 0.11 : la sauvegarde auto aussi (….auto.json), à côté de celle du joueur.
// place : '' (la sauvegarde du joueur), 'auto', ou 'test' (true, comme avant Saga 0.11).
const suffixe = (place) => (place === true || place === 'test' ? '-test' : place === 'auto' ? '.auto' : '');
const sauvegardePath = (dossier, place = '') => path.join(app.getPath('userData'), 'sauvegardes',
  `${crypto.createHash('sha1').update(dossierDuJeu(dossier).toLowerCase()).digest('hex').slice(0, 16)}${suffixe(place)}.json`);
handle('sauvegarde:lire', async (_event, dossier, place) => {
  try { return JSON.parse(await fs.readFile(sauvegardePath(dossier, place), 'utf8')); } catch { return null; }
});
handle('sauvegarde:ecrire', async (_event, dossier, donnees, place) => {
  const file = sauvegardePath(dossier, place);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  await fs.writeFile(temp, JSON.stringify({ ...donnees, dossier: dossierDuJeu(dossier) }, null, 1), 'utf8');
  await fs.rename(temp, file);
});

// --- Exporter le jeu (Saga 0.9) ---
// En version web et/ou Windows (.exe), pour l'envoyer à des testeurs : voir exporter.js.
// Depuis la pause de Saga (Exporter ce jeu…), ou depuis Tafl (Jeu › Exporter le jeu…), qui lance :
//   Saga.exe D:\Jeux\MonJeu --exporter=web,exe --sortie=D:\Exports --rapport=C:\...\rapport.json
// (sans fenêtre : Saga exporte, écrit le résultat dans le rapport et se ferme).
const Exporter = require('./exporter');
// itch (Saga 1.23) : en plus de MonJeu.html, un .zip avec index.html pour itch.io.
const FORMATS_EXPORT = ['web', 'itch', 'exe'];
const exportes = new Set(); // ce qu'on a le droit de montrer dans l'explorateur

async function exporterJeu(dossier, formats, sortie, progres) {
  formats = FORMATS_EXPORT.filter((f) => formats.includes(f));
  if (!formats.includes('web') && !formats.includes('exe')) throw new Error('Choisis au moins une version : web ou Windows');
  const textes = await lireJeu(dossier);
  let titre = '';
  try { titre = String(JSON.parse(textes.jeu).titre || ''); } catch { /* jeu.json abîmé : le nom du dossier */ }
  titre = titre.trim() || path.basename(textes.dossier);
  await fs.mkdir(sortie, { recursive: true });
  const commun = { textes, titre, sortie, moteur: __dirname, version: app.getVersion(), progres, dossierJeu: textes.dossier };
  const resultat = { titre, sortie };
  if (formats.includes('web')) {
    const { jeuxRecents, ...configDefaut } = DEFAULT_CONFIG;
    resultat.web = await Exporter.exporterWeb({ ...commun, configDefaut, itch: formats.includes('itch') });
  }
  if (formats.includes('exe')) {
    resultat.exe = await Exporter.exporterExe({ ...commun, runtime: path.dirname(process.execPath), exe: path.basename(process.execPath) });
  }
  for (const r of [resultat.web, resultat.exe]) if (r) for (const f of [r.fichier, r.zip, r.itch]) if (f) exportes.add(f);
  log('INFO', `Export de « ${titre} » (${formats.join(', ')}) dans ${sortie}`);
  return resultat;
}

handle('jeu:exporter', async (event, dossier, formats) => {
  if (joueur) throw new Error('Un jeu exporté ne s\'exporte pas');
  const win = BrowserWindow.fromWebContents(event.sender);
  const config = await readConfig();
  const choix = await dialog.showOpenDialog(win, {
    title: 'Où ranger l\'export du jeu ?',
    defaultPath: config.dossierExport || path.dirname(dossierDuJeu(dossier)),
    properties: ['openDirectory', 'createDirectory'],
  });
  if (choix.canceled || !choix.filePaths[0]) return null;
  const sortie = choix.filePaths[0];
  await modifierConfig((c) => { c.dossierExport = sortie; });
  return exporterJeu(dossier, formats, sortie, (texte) => event.sender.send('export:progres', texte));
});
handle('export:montrer', async (_event, chemin) => {
  if (!exportes.has(chemin)) throw new Error('Ce fichier ne vient pas d\'un export');
  shell.showItemInFolder(chemin);
});

// --- Mise à jour ---
// Comme Brokk et Tafl, Saga tourne de deux façons et se met à jour selon celle utilisée :
// - Installé avec Saga-Setup.exe (app.isPackaged) : on cherche sur GitHub la Release saga-vX.Y.Z
//   la plus récente (pas « la dernière Release » du dépôt : celle-là est celle de Rune), puis
//   electron-updater y télécharge l'installeur, ferme Saga, l'installe sans rien demander et le relance.
// - Lancé depuis le clone git (npm start) : git pull + npm install, confiés à moteur/mettre-a-jour.bat,
//   lancé dans sa propre fenêtre APRÈS la fermeture de Saga.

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

// La Release de Saga la plus récente publiée sur GitHub (on ignore celles des autres outils).
// La liste vient de commun/github.js : le flux des Releases d'abord (pas compté dans la limite de
// 60 demandes par heure de GitHub), l'API seulement en complément, gardée sur le disque.
// moteur/commun/ est rempli par « npm install » ; depuis le clone, s'il manque, on prend commun/.
const { creerGithub, LimiteGithub } = (() => {
  try { return require('./commun/github'); } catch { return require('../commun/github'); }
})();
let github = null;
async function latestSagaRelease() {
  github ??= creerGithub({ net, dossier: app.getPath('userData'), agent: 'Saga' });
  const releases = (await github.releases()).filter((r) => /^saga-v\d+\.\d+\.\d+$/.test(r.tag_name));
  let best = null;
  for (const r of releases) {
    const version = r.tag_name.slice('saga-v'.length);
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
  autoUpdater.on('download-progress', (p) => fenetrePrincipale?.webContents.send('update:progress', Math.round(p.percent)));
  return autoUpdater;
}

handle('update:check', async () => {
  if (joueur) return { mode: 'joueur', changes: [] }; // un jeu exporté ne se met pas à jour tout seul
  if (app.isPackaged) {
    let release;
    try {
      release = await latestSagaRelease();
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
    if (err.code === 'ENOENT' || /ENOENT/.test(err.message)) throw new Error('git est introuvable : installe Git pour Windows pour pouvoir mettre Saga à jour');
    throw new Error(`Impossible de contacter GitHub : ${err.message}`);
  }
  const branch = await git(['rev-parse', '--abbrev-ref', 'HEAD']);
  const upstream = await git(['rev-parse', '--abbrev-ref', '@{u}']).catch(() => null);
  if (!upstream) throw new Error(`La branche « ${branch} » n'est reliée à aucune branche GitHub`);
  // Seulement ce qui touche Saga (les nouveautés des autres outils ne comptent pas ici).
  const changes = await git(['log', '--format=%s', 'HEAD..@{u}', '--', 'moteur']);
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
const TITLE_BAR = { color: '#0b0b0f', symbolColor: '#cccccc', height: 40 };
const WINDOW_ICON = path.join(__dirname, 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png');

// Plein écran (F11) : la barre de titre disparaît, le jeu prend tout l'écran.
handle('window:pleinEcran', async (event, oui) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  win.setFullScreen(oui === undefined ? !win.isFullScreen() : Boolean(oui));
  return win.isFullScreen();
});

// Ce qu'on passe en ligne de commande (c'est ainsi que Tafl et Atelier lancent un jeu) :
//   Saga.exe D:\Jeux\MonJeu                     le jeu, depuis le départ du joueur
//   Saga.exe D:\Jeux\MonJeu --carte=route-1 --x=4 --y=7   le jeu, sur cette case (« Jouer ici » de Tafl)
//   Saga.exe D:\Jeux\MonJeu --test=C:\…\tafl-test-rapide.json   un test rapide de Tafl (Saga 0.10) : une partie
//                                               neuve avec l'état de départ écrit dans ce fichier (équipe, objets…)
// (Lancé depuis le clone, un des arguments est le dossier de Saga lui-même : on le saute.)
function lancementDepuis(argv) {
  const args = argv.slice(app.isPackaged ? 1 : 2);
  const option = (nom) => args.find((a) => a.startsWith(`--${nom}=`))?.slice(nom.length + 3) ?? null;
  const dossier = args
    .filter((a) => !a.startsWith('-') && a !== '.')
    .map((a) => dossierDuJeu(a))
    .find((a) => a !== app.getAppPath() && fsSync.existsSync(path.join(a, 'jeu.json'))) || null;
  if (!dossier) return null;
  const carte = option('carte');
  const x = Number(option('x')), y = Number(option('y'));
  return { dossier, depart: carte && Number.isInteger(x) && Number.isInteger(y) ? { carte, x, y, direction: option('direction') || 'bas' } : null, test: lireTest(option('test')) };
}
// L'état de départ d'un test rapide (voir ../tuiles/FORMAT.md › Test rapide), ou null.
function lireTest(fichier) {
  if (!fichier) return null;
  try {
    const test = JSON.parse(fsSync.readFileSync(fichier, 'utf8'));
    return test && typeof test === 'object' && !Array.isArray(test) ? test : null;
  } catch (err) {
    log('ERREUR', `Test rapide illisible (${fichier}) : ${err.message}`);
    return null;
  }
}

let lancement = joueur ? { dossier: JEU_INTEGRE, depart: null } : lancementDepuis(process.argv);
handle('startup', async () => {
  const out = lancement;
  lancement = null;
  return out;
});

let fenetrePrincipale = null;
function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 640,
    minHeight: 420,
    backgroundColor: '#0b0b0f',
    title: joueur ? joueur.titre : 'Saga',
    ...(fsSync.existsSync(WINDOW_ICON) ? { icon: WINDOW_ICON } : {}),
    // Pas de barre de titre système : celle de l'interface la remplace,
    // et Windows y dessine ses boutons réduire / agrandir / fermer.
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 12, y: 13 } } : { titleBarOverlay: TITLE_BAR }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      // Le mode joueur, lu par preload.js (window.saga.joueur).
      ...(joueur ? { additionalArguments: [`--saga-joueur=${encodeURIComponent(JSON.stringify({ titre: joueur.titre }))}`] } : {}),
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== win.webContents.getURL()) event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.on('enter-full-screen', () => win.webContents.send('window:pleinEcran', true));
  win.on('leave-full-screen', () => win.webContents.send('window:pleinEcran', false));
  fenetrePrincipale = win;
  win.on('closed', () => { if (fenetreJoueurs && !fenetreJoueurs.isDestroyed()) fenetreJoueurs.close(); });
  win.webContents.on('before-input-event', (event, input) => {
    // F12 = outils de développement (comme dans Rune, Skald et Tafl). Ctrl+R ne recharge PAS
    // l'interface ici : dans un jeu, on appuie vite sur des touches. F5 recharge le jeu (voir app.js).
    if (input.type === 'keyDown' && input.key === 'F12' && !joueur) {
      event.preventDefault();
      win.webContents.toggleDevTools();
    }
  });
  return win;
}

// --- Le mode table (Saga 0.14) : l'écran des joueurs ---
// Une deuxième fenêtre (sur la télé ou un 2e écran), qui ne reçoit que la vue des joueurs envoyée par la
// fenêtre du MJ : main.js ne fait que passer les messages d'une fenêtre à l'autre. Elle lit le jeu
// elle-même (les tuiles et les cartes) ; l'état de la table, lui, ne vient que du MJ.
let fenetreJoueurs = null;
handle('table:ouvrir', async () => {
  if (fenetreJoueurs && !fenetreJoueurs.isDestroyed()) { fenetreJoueurs.show(); fenetreJoueurs.focus(); return true; }
  if (!dossierOuvert) throw new Error('Aucun jeu ouvert');
  fenetreJoueurs = new BrowserWindow({
    width: 1280, height: 760, minWidth: 480, minHeight: 320,
    backgroundColor: '#05060a',
    title: 'Saga · écran des joueurs',
    ...(fsSync.existsSync(WINDOW_ICON) ? { icon: WINDOW_ICON } : {}),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      additionalArguments: [`--saga-ecran-joueurs=${encodeURIComponent(JSON.stringify({ dossier: dossierOuvert }))}`],
    },
  });
  fenetreJoueurs.setMenu(null);
  fenetreJoueurs.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  fenetreJoueurs.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  fenetreJoueurs.webContents.on('will-navigate', (event) => event.preventDefault());
  fenetreJoueurs.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') { event.preventDefault(); fenetreJoueurs.setFullScreen(!fenetreJoueurs.isFullScreen()); }
  });
  fenetreJoueurs.on('closed', () => { fenetreJoueurs = null; });
  return true;
});
handle('table:fermer', async () => { if (fenetreJoueurs && !fenetreJoueurs.isDestroyed()) fenetreJoueurs.close(); return true; });
// La vue des joueurs (un texte JSON), du MJ vers leur fenêtre ; leurs demandes, de leur fenêtre vers le MJ.
ipcMain.on('table:vue', (event, json) => {
  if (event.sender !== fenetrePrincipale?.webContents || typeof json !== 'string' || json.length > 4e6) return;
  if (fenetreJoueurs && !fenetreJoueurs.isDestroyed()) fenetreJoueurs.webContents.send('table:vue', json);
});
ipcMain.on('table:action', (event, a) => {
  if (event.sender !== fenetreJoueurs?.webContents || !a || typeof a !== 'object') return;
  fenetrePrincipale?.webContents.send('table:action', { type: String(a.type || ''), pion: String(a.pion || ''), id: String(a.id || ''), x: Number(a.x), y: Number(a.y) });
});
// --- Le multijoueur (Saga 1.0) : les amis rejoignent depuis leur navigateur (voir reseau.js) ---
// main.js ne fait que passer les messages : la fenêtre de Saga (l'hôte) calcule la vue de chacun et
// décide de chaque demande.
const Reseau = require('./reseau.js');
const reseau = Reseau.creer({
  moteur: __dirname,
  version: app.getVersion(),
  config: (({ jeuxRecents, modeTable, ...c }) => c)(DEFAULT_CONFIG),
  log,
  // À la table (JDR), les amis ne reçoivent que de quoi dessiner ; dans le monde partagé, le jeu entier.
  lireJeuPublic: async (mode) => {
    if (!dossierOuvert) throw new Error('Aucun jeu ouvert');
    const textes = await lireJeu(dossierOuvert);
    return mode === 'table' ? Reseau.jeuPublic(textes) : { ...textes, dossier: 'reseau' };
  },
  lireSon: (chemin) => lireSonDuJeu(chemin),
  versHote: (a) => fenetrePrincipale?.webContents.send('reseau:action', a),
  clientsChanges: (l) => fenetrePrincipale?.webContents.send('reseau:clients', l),
  // Saga 1.38 : la campagne a changé (un téléphone relié ou coupé) : la fenêtre la garde dans la partie. La
  // boîte d'un téléphone coupé est vidée sur le relais.
  campagneChange: (c) => {
    fenetrePrincipale?.webContents.send('reseau:campagne', { code: c.code, telephones: c.telephones, cles: c.cles });
    if (c.retirer?.length) coffreDu().then((x) => { if (x) for (const boite of c.retirer) coffre.retirer({ ...x, boite }); }).catch(() => {});
  },
});
// Saga 1.38 : le coffre de la campagne, sur le relais des réglages (moteur/coffre.js).
const Coffre = require('./coffre.js');
const coffre = Coffre.creer({ log });
async function coffreDu() {
  const campagne = reseau.campagneRelais;
  if (!campagne) return null;
  let base = relais.base;
  if (!base) {
    const { relais: r = {} } = await readConfig();
    if (!r.adresse) return null;
    try { base = relais.normaliser(r.adresse); } catch { return null; }
  }
  return { base, campagne };
}
async function releverPropositions() {
  const x = await coffreDu();
  if (!x) return [];
  const l = await coffre.relever({ ...x, boites: reseau.boites() });
  if (l.length) fenetrePrincipale?.webContents.send('reseau:propositions', l);
  return l;
}
ipcMain.on('reseau:campagne', (event, c) => { if (event.sender === fenetrePrincipale?.webContents) reseau.campagne(c && typeof c === 'object' ? c : null); });
// Déposer les copies des joueurs : [{ nom, json }] (chacun la sienne, déjà filtrée par la fenêtre du MJ).
handle('reseau:deposer', async (_event, copies) => {
  const x = await coffreDu();
  if (!x) return { deposes: [], erreurs: [{ nom: '', erreur: 'Pas de relais pour cette campagne (Réglages du relais).' }] };
  const boites = reseau.boites();
  const parNom = new Map(Object.entries(boites).map(([boite, b]) => [b.nom.toLowerCase(), { boite, cle: b.cle }]));
  const l = (Array.isArray(copies) ? copies : []).filter((c) => c && typeof c.json === 'string' && c.json.length < 11e6 && parNom.has(String(c.nom || '').toLowerCase()))
    .map((c) => ({ nom: String(c.nom), json: c.json, ...parNom.get(String(c.nom).toLowerCase()) }));
  const r = await coffre.deposer({ ...x, copies: l });
  await releverPropositions().catch(() => {});
  return r;
});
handle('reseau:relever', async () => { try { return { propositions: await releverPropositions() }; } catch (err) { return { propositions: [], erreur: err.message }; } });
handle('reseau:oublier-telephone', async (_event, jeton) => { reseau.oublierTelephone(String(jeton || '')); return true; });
handle('reseau:ouvrir', async (_event, o) => {
  if (joueur) throw new Error('Le multijoueur se lance depuis Saga');
  if (!dossierOuvert) throw new Error('Aucun jeu ouvert');
  return reseau.ouvrir(o && typeof o === 'object' ? o : {});
});
// L'hôte joue aussi : il parle, il bouge, il écrit à un autre joueur (échanges, duels).
ipcMain.on('reseau:dire', (event, texte, pour, jet) => { if (event.sender === fenetrePrincipale?.webContents) reseau.dire(String(texte || ''), String(pour || 'tous'), jet && typeof jet === 'object' ? { nom: String(jet.nom || '') } : null); });
ipcMain.on('reseau:bouger', (event, p) => { if (event.sender === fenetrePrincipale?.webContents) reseau.bouger(p); });
ipcMain.on('reseau:pair', (event, vers, donnees) => { if (event.sender === fenetrePrincipale?.webContents) reseau.pair(String(vers || ''), donnees); });
// Saga 1.38 : la partie se ferme d'abord (chacun reçoit « fin »), le relais un peu après (le temps que ce « fin »
// passe par lui : un téléphone de la campagne sait alors que la séance est finie).
handle('reseau:fermer', async () => {
  const parRelais = relais.ouverte;
  reseau.fermer();
  if (parRelais) await new Promise((r) => setTimeout(r, 400));
  relais.fermer();
  await internet.fermer();
  return reseau.infos();
});
// Saga 1.1 : ouvrir la partie sur Internet. 'upnp' : Saga demande à la box d'ouvrir le port (internet.js) ;
// 'manuel' : Ragna l'a ouvert à la main dans sa box ; false : on referme. Dans tous les cas le port de
// la box se referme avec la partie ou avec Saga.
const Internet = require('./internet.js');
const internet = Internet.creer({ log });
// Saga 1.33 : ou par un relais (relais/relais.js sur un serveur). Son adresse et sa clé sont dans les
// réglages de Saga (config.relais), jamais dans le code.
const Relais = require('./relais-client.js');
const relais = Relais.creer({
  log,
  perdu: () => fenetrePrincipale?.webContents.send('reseau:clients', []),
  lienChange: (lien) => { reseau.passerInternet({ adresse: lien, methode: 'relais' }); fenetrePrincipale?.webContents.send('reseau:clients', []); },
});
handle('reseau:relais-reglages', async (_event, r) => {
  const config = await readConfig();
  if (r && typeof r === 'object') {
    config.relais = { adresse: String(r.adresse || '').trim().slice(0, 300), cle: String(r.cle || '').slice(0, 200) };
    await writeConfig(config);
  }
  return { adresse: config.relais?.adresse || '', cle: config.relais?.cle || '' };
});
handle('reseau:internet', async (_event, voulu) => {
  if (!reseau.ouvert) throw new Error('Ouvre d\'abord la partie');
  if (voulu === 'relais') {
    await internet.fermer();
    const { relais: r = {} } = await readConfig();
    try {
      // Saga 1.38 : une campagne ouvre sa salle fixe (le même lien à chaque séance).
      const campagne = reseau.campagneRelais;
      const { lien, fixe } = await relais.ouvrir({ adresse: r.adresse, cle: r.cle, port: reseau.port, secretLocal: reseau.secretRelais, campagne });
      // Les changements de fiche laissés par les téléphones depuis la dernière séance.
      if (campagne && fixe) setTimeout(() => releverPropositions().catch((err) => log('AVERTISSEMENT', `Campagne : propositions non relevées (${err.message})`)), 500);
      return { ...reseau.passerInternet({ adresse: lien, methode: 'relais' }), echec: null, campagne: campagne ? { fixe } : null };
    } catch (err) {
      return { ...reseau.infos(), echec: { raison: err.message, relais: true } };
    }
  }
  relais.fermer();
  if (voulu === 'upnp') {
    const r = await internet.ouvrir(reseau.port);
    if (!r.ok) return { ...reseau.infos(), echec: r };
    return { ...reseau.passerInternet({ ...r, methode: 'upnp' }), echec: null };
  }
  await internet.fermer();
  if (voulu === 'manuel') {
    const adresse = await internet.adresseVueDehors().catch(() => '');
    return { ...reseau.passerInternet({ adresse, port: reseau.port, methode: 'manuel' }), echec: null };
  }
  return { ...reseau.passerInternet(null), echec: null };
});
handle('reseau:accepter', async (_event, id, oui) => { reseau.accepter(String(id || ''), Boolean(oui)); return reseau.infos(); });
handle('reseau:infos', async () => reseau.infos());
handle('reseau:expulser', async (_event, id) => { reseau.expulser(String(id || '')); return true; });
// Saga 1.34 : le compagnon du MJ (un QR code à scanner avec son téléphone), et couper les téléphones d'un joueur.
handle('reseau:compagnon', async () => reseau.compagnonMj());
ipcMain.on('reseau:fond', (event, url) => { if (event.sender === fenetrePrincipale?.webContents) reseau.fondCompagnon(typeof url === 'string' ? url : ''); });
// Saga 1.37 : les images des documents du MJ (servies aux amis qui les ont reçues), et celle d'un document
// donné à tous pour l'écran des joueurs (la télé).
ipcMain.on('table:documents', (event, liste) => { if (event.sender === fenetrePrincipale?.webContents) reseau.documents(liste); });
ipcMain.handle('table:document', (event, id) => (event.sender === fenetreJoueurs?.webContents ? reseau.documentTous(String(id || '')) : ''));
handle('reseau:compagnon-couper', async (_event, de) => { reseau.couperCompagnons(String(de || '')); return reseau.infos(); });
ipcMain.on('reseau:envoyer', (event, id, sorte, json) => {
  if (event.sender !== fenetrePrincipale?.webContents || typeof json !== 'string' || json.length > 4e6) return;
  reseau.envoyer(String(id), ['vue', 'jeu', 'fin'].includes(sorte) ? sorte : 'vue', json);
});
// En quittant : on attend (un peu) que la box ait refermé le port.
let fermetureFaite = false;
app.on('before-quit', (event) => {
  relais.fermer();
  reseau.fermer();
  if (fermetureFaite || !internet.ouverte) return;
  event.preventDefault();
  fermetureFaite = true;
  Promise.race([internet.fermer(), new Promise((r) => setTimeout(r, 2500))]).finally(() => app.quit());
});

// Les sons du dossier sons/ du jeu ouvert (le panneau Musique du MJ).
handle('jeu:listeSons', async () => {
  if (!dossierOuvert) return [];
  const noms = await fs.readdir(path.join(dossierOuvert, 'sons')).catch(() => []);
  return noms.map((n) => `sons/${n}`).filter((r) => SOUND_FILE.test(r)).sort((a, b) => a.localeCompare(b, 'fr'));
});

// Une seule fenêtre Saga : « Jouer » dans Tafl alors que Saga est déjà ouvert recharge le jeu
// dans la fenêtre existante (avec les cartes que Tafl vient d'enregistrer).
const optionLigne = (nom) => process.argv.find((a) => a.startsWith(`--${nom}=`))?.slice(nom.length + 3) ?? null;
if (optionLigne('exporter') !== null && !joueur) {
  // Export demandé par Tafl : pas de fenêtre, pas de verrou (Saga peut déjà être ouvert à côté).
  app.whenReady().then(async () => {
    const rapport = optionLigne('rapport');
    let resultat, code = 0;
    try {
      const l = lancementDepuis(process.argv);
      if (!l) throw new Error('Pas de jeu.json dans le dossier à exporter');
      if (!optionLigne('sortie')) throw new Error('Il manque le dossier de sortie (--sortie=)');
      resultat = { ok: true, ...await exporterJeu(l.dossier, optionLigne('exporter').split(','), path.resolve(optionLigne('sortie'))) };
    } catch (err) {
      log('ERREUR', `Export : ${err.message}`);
      resultat = { ok: false, erreur: err.message };
      code = 1;
    }
    if (rapport) await fs.writeFile(rapport, JSON.stringify(resultat, null, 2), 'utf8').catch(() => {});
    else console.log(JSON.stringify(resultat, null, 2));
    app.exit(code);
  });
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const win = fenetrePrincipale;
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    const l = lancementDepuis(argv);
    if (l) win.webContents.send('jeu:externe', l);
  });

  app.whenReady().then(() => {
    log('INFO', `Démarrage de Saga ${app.getVersion()}`);
    Menu.setApplicationMenu(null);
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
