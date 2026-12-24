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

const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, net, protocol, screen, shell } = require('electron');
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
// Völva 0.12.5 : relaisCompte / relaisSession, le compte MJ sur ce relais (la session ne quitte pas ce processus).
const DEFAULT_CONFIG = {
  accentColor: '#a78bfa', glass: true, windowBlur: false, recents: [], dossierCampagnes: '', relaisAdresse: '', relaisCle: '', relaisCompte: '', relaisSession: '', portSeance: 7790,
  claudeCommand: 'claude', claudeModel: '', claudeCommandes: false, claudeSansDemander: {}, // Loki (../commun/claude.js)
};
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
handle('config:read', async () => { const { relaisSession, ...c } = await readConfig(); return { ...c, relaisConnecte: Boolean(relaisSession) }; });
handle('config:write', async (_e, changes) => modifierConfig((c) => {
  for (const k of ['accentColor', 'glass', 'windowBlur', 'dossierCampagnes', 'relaisAdresse', 'relaisCle', 'portSeance', 'claudeCommand', 'claudeModel', 'claudeCommandes', 'claudeSansDemander']) if (k in changes) c[k] = changes[k];
}));

// --- Loki (le panneau Claude commun : voir ../commun/LISEZMOI.md) ---
// Il connaît Völva par loki-savoir.md (ajouté à ses consignes), et agit par les actions de renderer/claude-actions.js.
const claude = require('./commun/claude');
const CLAUDE_CONSIGNES = [
  '- La campagne ouverte vit dans la fenêtre de Völva : lis-la et modifie-la avec ses actions (campagne, chercher, lire,',
  '  creer_fiche, modifier_fiche, creer_note, creer_table, creer_macro…), plutôt que d\'écrire ses fichiers toi-même.',
  '- Pour un jet ou une formule, l\'action lancer vérifie et tire comme Völva.',
  '',
  (() => { try { return fsSync.readFileSync(path.join(__dirname, 'loki-savoir.md'), 'utf8'); } catch { return ''; } })(),
].join('\n');
claude.register({ handle, log, dataDir: app.getPath('userData'), readConfig, writeConfig: (changes) => modifierConfig((c) => Object.assign(c, changes)), outil: { nom: 'Völva', role: 'l\'outil de jeu de rôle sur table (hub de campagne du MJ et séance en ligne)', consignes: CLAUDE_CONSIGNES } });
handle('app:version', async () => app.getVersion());

async function ecrireAtomique(chemin, texte) {
  await fs.mkdir(path.dirname(chemin), { recursive: true });
  await fs.writeFile(`${chemin}.tmp`, texte, 'utf8');
  await fs.rename(`${chemin}.tmp`, chemin);
}

// --- Campagnes ---
const SOUS_DOSSIERS = ['fiches', 'notes', 'tables', 'medias', 'cartes', 'scenes', 'seances', 'tableaux'];
// Les fichiers seuls d'une campagne (règles, modèle de fiche, macros, suivi : quêtes, factions, calendrier ; stats).
const FICHIERS_SEULS = ['regles', 'modeles', 'macros', 'suivi', 'stats'];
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
  return { dossier, nom: String(c.nom || path.basename(dossier)), description: String(c.description || ''), maj: stat ? stat.mtimeMs : 0, bibliotheque: Boolean(c.bibliotheque) };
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
    if (i && !i.bibliotheque) liste.push(i);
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
async function lireCampagne(full) {
  const meta = await lireJson(fichierCampagne(full));
  if (!meta) throw new Error(`${path.basename(full)} n'est pas une campagne Völva (pas de campagne.json)`);
  for (const s of SOUS_DOSSIERS) await fs.mkdir(path.join(full, s), { recursive: true });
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
}
handle('campagne:ouvrir', async (_e, dossier) => {
  const full = path.resolve(String(dossier));
  const c = await lireCampagne(full);
  campagne = full;
  claude.setProjet(full);
  if (!c.meta.bibliotheque) {
    await ajouterRecent(full);
    // Une sauvegarde au plus toutes les 6 heures, à l'ouverture (sans faire attendre la fenêtre).
    sauvegarder(full, { siPlusVieilleQue: 6 * 3600 * 1000 }).catch((err) => log('warn', `Sauvegarde : ${err.message}`));
  }
  return c;
});

// --- La bibliothèque du MJ : un dossier « Bibliothèque du MJ » dans le dossier des campagnes, rangé
// comme une campagne (fiches/, notes/, tables/, medias/), commun à toutes. On en copie des éléments
// dans une campagne (la copie se souvient d'où elle vient : origine) et inversement.
async function dossierBiblioMj() {
  const config = await readConfig();
  const d = path.join(config.dossierCampagnes, 'Bibliothèque du MJ');
  if (!fsSync.existsSync(fichierCampagne(d))) {
    for (const s of ['fiches', 'notes', 'tables', 'medias']) await fs.mkdir(path.join(d, s), { recursive: true });
    await ecrireAtomique(fichierCampagne(d), JSON.stringify({ version: 1, nom: 'Bibliothèque du MJ', description: 'Ce qui sert à toutes tes campagnes.', bibliotheque: true, dossiers: [], creee: new Date().toISOString() }, null, 2));
  }
  return d;
}
handle('biblioMj:dossier', async () => dossierBiblioMj());
handle('biblioMj:lire', async () => {
  const d = await dossierBiblioMj();
  if (campagne && path.resolve(d) === path.resolve(campagne)) return null; // on est dedans
  const c = await lireCampagne(d);
  return { dossier: d, meta: c.meta, fiches: c.fiches, notes: c.notes, tables: c.tables, medias: c.medias };
});
// Un identifiant libre dans un dossier : « mere-ysolde-k3f9 ».
function idLibre(dossier, id, ext) {
  // Le même identifiant s'il est libre (les liens [[id]] restent justes), sinon id-2, id-3…
  const base = String(id).slice(0, 70) || 'element';
  if (!fsSync.existsSync(path.join(dossier, `${base}${ext}`))) return base;
  for (let i = 2; ; i++) if (!fsSync.existsSync(path.join(dossier, `${base}-${i}${ext}`))) return `${base}-${i}`;
}
// Copier des éléments d'une bibliothèque à l'autre. vers : 'campagne' (depuis celle du MJ) ou 'mj'.
// elements : [{ groupe: 'fiches' | 'notes' | 'tables' | 'medias', id, remplacer? }]. remplacer : l'id de
// l'élément à remplacer de l'autre côté (mettre à jour une copie), au lieu d'en créer un nouveau.
handle('biblioMj:copier', async (_e, { vers, elements }) => {
  exigerCampagne();
  const mj = await dossierBiblioMj();
  const [de, a] = vers === 'mj' ? [campagne, mj] : [mj, campagne];
  if (path.resolve(de) === path.resolve(a)) throw new Error('Tu es déjà dans la bibliothèque du MJ.');
  const rangDe = await lireJson(path.join(de, 'medias', 'medias.json'), {});
  const rangA = await lireJson(path.join(a, 'medias', 'medias.json'), {});
  const faits = [];
  const medias = new Map(); // fichier de départ → nom à l'arrivée
  const copierMedia = async (fichier) => {
    if (medias.has(fichier)) return medias.get(fichier);
    const nom = path.basename(String(fichier));
    const source = path.join(de, 'medias', nom);
    if (!nom || nom === 'medias.json' || !sorteMedia(nom) || !fsSync.existsSync(source)) return '';
    const stat = await fs.stat(source);
    let cible = nom;
    const ext = path.extname(nom), racine = nom.slice(0, nom.length - ext.length);
    for (let i = 2; fsSync.existsSync(path.join(a, 'medias', cible)); i++) {
      const s = await fs.stat(path.join(a, 'medias', cible));
      if (s.size === stat.size) break; // le même fichier est déjà là
      cible = `${racine} ${i}${ext}`;
    }
    if (!fsSync.existsSync(path.join(a, 'medias', cible))) await fs.copyFile(source, path.join(a, 'medias', cible));
    if (rangDe[nom] && !rangA[cible]) rangA[cible] = { ...rangDe[nom] };
    medias.set(fichier, cible);
    faits.push({ groupe: 'medias', id: cible });
    return cible;
  };
  for (const x of Array.isArray(elements) ? elements.slice(0, 500) : []) {
    const g = String(x.groupe);
    if (g === 'medias') { await copierMedia(x.id); continue; }
    if (!['fiches', 'notes', 'tables'].includes(g) || !ID.test(String(x.id))) continue;
    const ext = g === 'notes' ? '.md' : '.json';
    const source = path.join(de, g, `${x.id}${ext}`);
    if (!fsSync.existsSync(source)) continue;
    const id = x.remplacer && ID.test(String(x.remplacer)) && fsSync.existsSync(path.join(a, g, `${x.remplacer}${ext}`)) ? String(x.remplacer) : idLibre(path.join(a, g), x.id, ext);
    let texte = await fs.readFile(source, 'utf8');
    const stat = await fs.stat(source);
    // La copie se souvient de son modèle dans la bibliothèque du MJ (pour la mettre à jour plus tard).
    const origine = vers === 'mj' ? null : { id: x.id, maj: Math.round(stat.mtimeMs) };
    if (g === 'notes') {
      texte = texte.replace(/^(---\n[\s\S]*?)\norigine:[^\n]*/, '$1');
      if (origine) texte = texte.replace(/^---\n/, `---\norigine: ${origine.id}@${origine.maj}\n`);
    } else {
      const o = JSON.parse(texte);
      delete o.origine;
      if (origine) o.origine = origine;
      if (g === 'fiches' && o.image) o.image = (await copierMedia(o.image)) || o.image;
      texte = JSON.stringify(o, null, 2);
    }
    await ecrireAtomique(path.join(a, g, `${id}${ext}`), texte);
    faits.push({ groupe: g, id, depuis: x.id });
  }
  if (medias.size) await ecrireAtomique(path.join(a, 'medias', 'medias.json'), JSON.stringify(rangA, null, 2));
  return { faits };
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
// Changer l'identifiant d'un élément : le contenu (à jour) va dans le nouveau fichier, l'ancien disparaît.
handle('element:renommer', async (_e, sorte, ancien, nouveau, texte) => {
  const de = cheminElement(sorte, ancien), vers = cheminElement(sorte, nouveau);
  if (de === vers) return;
  if (fsSync.existsSync(vers)) throw new Error(`L'identifiant « ${nouveau} » est déjà pris`);
  await ecrireAtomique(vers, String(texte));
  await fs.rm(de, { force: true });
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

// --- Exporter / importer une campagne : un seul fichier .volva (un zip du dossier) ---
// Pour l'envoyer à un autre MJ, la garder de côté ou la passer sur un autre ordinateur. Les éléments
// pris dans la bibliothèque du MJ sont déjà copiés dans la campagne : ils partent avec elle.
const JSZip = require('jszip');
const SANS_COMPRESSION = /\.(png|jpe?g|webp|gif|avif|mp3|ogg|m4a|flac|wav|mp4|webm|mkv|pdf)$/i;
async function fichiersDe(racine, rel = '') {
  const out = [];
  for (const e of await fs.readdir(path.join(racine, rel), { withFileTypes: true })) {
    if (e.name.startsWith('.') || e.name.endsWith('.tmp')) continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...await fichiersDe(racine, r)); else if (e.isFile()) out.push(r);
  }
  return out;
}
handle('campagne:exporter', async (event) => {
  exigerCampagne();
  const meta = await lireJson(fichierCampagne(campagne), {});
  const r = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
    title: 'Exporter la campagne', defaultPath: path.join(app.getPath('documents'), `${nomDeDossier(meta.nom || path.basename(campagne))}.volva`),
    filters: [{ name: 'Campagne Völva', extensions: ['volva'] }],
  });
  if (r.canceled || !r.filePath) return null;
  const zip = new JSZip();
  const fichiers = await fichiersDe(campagne);
  for (const f of fichiers) {
    zip.file(f, await fs.readFile(path.join(campagne, f)), { compression: SANS_COMPRESSION.test(f) ? 'STORE' : 'DEFLATE' });
  }
  const octets = await zip.generateAsync({ type: 'nodebuffer', compressionOptions: { level: 6 } });
  await ecrireAtomique(r.filePath, octets);
  return { fichier: r.filePath, taille: octets.length, nombre: fichiers.length };
});
// Ce qu'un .volva peut contenir : campagne.json, les fichiers seuls, et un niveau dans les sous-dossiers.
const CHEMIN_PERMIS = new RegExp(`^(campagne\\.json|(${FICHIERS_SEULS.join('|')})\\.json|(${SOUS_DOSSIERS.join('|')})/[^/\\\\:*?"<>|\\x00-\\x1f]+)$`);
async function importerCampagne(fichier, { nom = '', mediasDe = '' } = {}) {
  const config = await readConfig();
  const zip = await JSZip.loadAsync(await fs.readFile(fichier));
  const entrees = Object.values(zip.files).filter((f) => !f.dir);
  // Un zip fait à la main contient souvent le dossier de la campagne : on le retire des chemins.
  const racine = entrees.find((f) => /(^|\/)campagne\.json$/.test(f.name));
  if (!racine) throw new Error(`${path.basename(fichier)} n'est pas une campagne Völva (pas de campagne.json)`);
  const prefixe = racine.name.slice(0, -'campagne.json'.length);
  const meta = JSON.parse(await racine.async('string'));
  if (!meta || typeof meta !== 'object' || meta.bibliotheque) throw new Error('Ce fichier ne contient pas une campagne');
  if (nom) meta.nom = nom;
  let dossier = path.join(config.dossierCampagnes, nomDeDossier(meta.nom || path.basename(fichier, path.extname(fichier))));
  const base = dossier;
  for (let i = 2; fsSync.existsSync(dossier); i++) dossier = `${base} ${i}`;
  // Le même nom qu'une campagne déjà là : la copie prend celui de son dossier (« … 2 »).
  if (dossier !== base) meta.nom = path.basename(dossier);
  // Une campagne qui a déjà le même identifiant (on importe une copie de la sienne) : la copie en prend un autre,
  // pour ne pas partager la salle de séance ni les joueurs.
  const ids = new Set();
  for (const e of await fs.readdir(config.dossierCampagnes, { withFileTypes: true }).catch(() => [])) {
    if (e.isDirectory()) { const m = await lireJson(fichierCampagne(path.join(config.dossierCampagnes, e.name))); if (m?.id) ids.add(m.id); }
  }
  for (const d of config.recents) { const m = await lireJson(fichierCampagne(d)); if (m?.id) ids.add(m.id); }
  if (meta.id && ids.has(meta.id)) delete meta.id;
  let total = 0;
  const ignores = [];
  for (const s of SOUS_DOSSIERS) await fs.mkdir(path.join(dossier, s), { recursive: true });
  for (const f of entrees) {
    if (!f.name.startsWith(prefixe)) continue;
    const rel = f.name.slice(prefixe.length);
    if (rel === 'campagne.json') continue;
    if (!CHEMIN_PERMIS.test(rel) || rel.split('/').some((p) => p === '..' || p === '.')) { ignores.push(rel); continue; }
    const octets = await f.async('nodebuffer');
    total += octets.length;
    if (total > 4 * 1024 * 1024 * 1024) throw new Error('Campagne trop grande (plus de 4 Go)');
    await fs.writeFile(path.join(dossier, ...rel.split('/')), octets);
  }
  // Une sauvegarde n'a pas les médias : on les reprend dans la campagne d'origine.
  if (mediasDe) {
    for (const f of await fs.readdir(path.join(mediasDe, 'medias')).catch(() => [])) {
      if (f === 'medias.json' || f.startsWith('.') || fsSync.existsSync(path.join(dossier, 'medias', f))) continue;
      await fs.copyFile(path.join(mediasDe, 'medias', f), path.join(dossier, 'medias', f)).catch(() => {});
    }
  }
  await ecrireAtomique(fichierCampagne(dossier), JSON.stringify(meta, null, 2));
  await ajouterRecent(dossier);
  if (ignores.length) log('info', `Import de campagne : fichiers ignorés : ${ignores.slice(0, 20).join(', ')}`);
  return dossier;
}
// --- Les sauvegardes automatiques ---
// Un .volva sans les fichiers des médias (gros, et rarement modifiés ; medias.json y est) dans
// <données>/sauvegardes/<id de la campagne>/. À l'ouverture (au plus toutes les 6 h), à la fin d'une
// séance, et à la demande. On garde les 20 dernières.
const GARDER_SAUVEGARDES = 20;
const dossierSauvegardes = (id) => path.join(app.getPath('userData'), 'sauvegardes', String(id).replace(/[^A-Za-z0-9_-]/g, '_'));
async function listeSauvegardes(id) {
  const d = dossierSauvegardes(id);
  const out = [];
  for (const f of await fs.readdir(d).catch(() => [])) {
    if (!f.endsWith('.volva')) continue;
    const st = await fs.stat(path.join(d, f)).catch(() => null);
    if (st) out.push({ fichier: f, date: st.mtimeMs, taille: st.size });
  }
  return out.sort((a, b) => b.date - a.date);
}
async function sauvegarder(dossier, { siPlusVieilleQue = 0 } = {}) {
  const meta = await lireJson(fichierCampagne(dossier));
  if (!meta?.id || meta.bibliotheque) return null;
  const liste = await listeSauvegardes(meta.id);
  if (siPlusVieilleQue && liste[0] && Date.now() - liste[0].date < siPlusVieilleQue) return null;
  const zip = new JSZip();
  for (const f of await fichiersDe(dossier)) {
    if (f.startsWith('medias/') && f !== 'medias/medias.json') continue;
    zip.file(f, await fs.readFile(path.join(dossier, f)));
  }
  const octets = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  const d = dossierSauvegardes(meta.id);
  await fs.mkdir(d, { recursive: true });
  const nom = `${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.volva`;
  await ecrireAtomique(path.join(d, nom), octets);
  for (const vieille of (await listeSauvegardes(meta.id)).slice(GARDER_SAUVEGARDES)) await fs.rm(path.join(d, vieille.fichier), { force: true });
  return { fichier: nom, taille: octets.length };
}
handle('sauvegardes:liste', async () => {
  exigerCampagne();
  const meta = await lireJson(fichierCampagne(campagne), {});
  return listeSauvegardes(meta.id || '');
});
handle('sauvegardes:faire', async () => { exigerCampagne(); return sauvegarder(campagne); });
// Restaurer = une COPIE de la campagne telle qu'elle était (la campagne d'aujourd'hui ne bouge pas).
handle('sauvegardes:restaurer', async (_e, fichier) => {
  exigerCampagne();
  const meta = await lireJson(fichierCampagne(campagne), {});
  const nom = path.basename(String(fichier));
  const p = path.join(dossierSauvegardes(meta.id || ''), nom);
  if (!nom.endsWith('.volva') || !fsSync.existsSync(p)) throw new Error('Sauvegarde introuvable');
  const quand = new Date((await fs.stat(p)).mtimeMs);
  const date = `${String(quand.getDate()).padStart(2, '0')}-${String(quand.getMonth() + 1).padStart(2, '0')} ${String(quand.getHours()).padStart(2, '0')}h${String(quand.getMinutes()).padStart(2, '0')}`;
  return importerCampagne(p, { nom: `${meta.nom || 'Campagne'} (sauvegarde du ${date})`, mediasDe: campagne });
});
handle('sauvegardes:montrer', async () => {
  exigerCampagne();
  const meta = await lireJson(fichierCampagne(campagne), {});
  const d = dossierSauvegardes(meta.id || '');
  await fs.mkdir(d, { recursive: true });
  await shell.openPath(d);
});

handle('campagne:importer', async (event) => {
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
    title: 'Importer une campagne (.volva)', properties: ['openFile'], filters: [{ name: 'Campagne Völva', extensions: ['volva', 'zip'] }],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  return importerCampagne(r.filePaths[0]);
});

// --- Import depuis Tafl / Saga ---
// Un dossier de jeu Tafl (jeu.json, tuiles.tafl, cartes/*.json, donnees/*.json : Saga joue les mêmes)
// ou un fichier .tafl. On ne fait que lire ; la fenêtre choisit quoi prendre et dessine les cartes.
const TAFL_CARTE = /^cartes\/[a-z0-9_-]+\.json$/;
const TAFL_DONNEE = /^donnees\/[a-z0-9_-]+\.json$/;
const TAFL_SORTES = ['monstres_jdr', 'personnages', 'objets', 'sorts', 'groupes'];
handle('tafl:choisir', async (event) => {
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
    title: 'Importer depuis Tafl : le jeu.json d\'un dossier de jeu, ou un fichier .tafl',
    properties: ['openFile'],
    filters: [{ name: 'Jeu Tafl (jeu.json, .tafl)', extensions: ['json', 'tafl'] }],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const fichier = r.filePaths[0];
  const lireTexte = (p) => fs.readFile(p, 'utf8');
  const json = (texte, nom) => { try { return JSON.parse(texte); } catch { throw new Error(`${nom} n'est pas lisible (JSON abîmé)`); } };
  if (fichier.toLowerCase().endsWith('.tafl')) {
    const d = json(await lireTexte(fichier), path.basename(fichier));
    if (d.format !== 'tafl') throw new Error(`${path.basename(fichier)} n'est pas un fichier Tafl`);
    const donnees = {};
    for (const k of TAFL_SORTES) if (Array.isArray(d.donnees?.[k])) donnees[k] = d.donnees[k];
    return { nom: d.name || path.basename(fichier, '.tafl'), tailleTuiles: d.tileSize, tuiles: d.tiles || [], cartes: Array.isArray(d.maps) ? d.maps : [], donnees };
  }
  if (path.basename(fichier).toLowerCase() !== 'jeu.json') throw new Error('Choisis le jeu.json d\'un dossier de jeu Tafl, ou un fichier .tafl');
  const dossier = path.dirname(fichier);
  const jeu = json(await lireTexte(fichier), 'jeu.json');
  if (jeu.format !== 'tafl-jeu') throw new Error('Ce jeu.json n\'est pas un dossier de jeu Tafl');
  const nomTuiles = /^[\w.-]+\.tafl$/.test(String(jeu.tuiles || '')) ? jeu.tuiles : 'tuiles.tafl';
  const tafl = await lireTexte(path.join(dossier, nomTuiles)).then((t) => json(t, nomTuiles)).catch(() => ({}));
  const cartes = [];
  for (const c of Array.isArray(jeu.cartes) ? jeu.cartes : []) {
    const rel = String(c?.fichier || '').replace(/\\/g, '/');
    if (!TAFL_CARTE.test(rel)) continue;
    const texte = await lireTexte(path.join(dossier, rel)).catch(() => null);
    if (texte) cartes.push({ id: c.id, nom: c.nom, ...json(texte, rel) });
  }
  const donnees = {};
  for (const k of TAFL_SORTES) {
    const rel = String(jeu.donnees?.[k] || '').replace(/\\/g, '/');
    if (!TAFL_DONNEE.test(rel)) continue;
    const texte = await lireTexte(path.join(dossier, rel)).catch(() => null);
    if (texte) { const d = json(texte, rel); if (Array.isArray(d[k])) donnees[k] = d[k]; }
  }
  return { nom: jeu.titre || path.basename(dossier), tailleTuiles: jeu.tailleTuiles || tafl.tileSize, tuiles: tafl.tiles || [], cartes, donnees };
});
// Une image faite dans la fenêtre (une carte Tafl dessinée, un portrait) : rangée dans medias/.
handle('medias:ecrireImage', async (_e, nom, base64) => {
  exigerCampagne();
  const octets = Buffer.from(String(base64), 'base64');
  if (!octets.length || octets.length > 80 * 1024 * 1024) throw new Error('Image vide ou trop grande');
  const fichier = nomLibre(`${String(nom).replace(/\.png$/i, '')}.png`);
  await fs.writeFile(path.join(campagne, 'medias', fichier), octets);
  return { fichier, taille: octets.length, maj: Date.now() };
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
  // Völva 0.12.10 : il faut un compte du relais (Réglages › Se connecter) ; la clé reste pour Saga.
  if (!config.relaisSession) throw new Error('Connecte-toi d\'abord : Réglages › Se connecter.');
  return seance.relais.ouvrir({ adresse: config.relaisAdresse, session: config.relaisSession, secretCampagne: await secretSalle(meta.id) });
});
// Völva 0.12.5 : le compte MJ sur le relais (Mes parties). La session sert à ouvrir la salle à la place de la clé.
async function appelCompte(route, corps, session = '') {
  const config = await readConfig();
  if (!String(config.relaisAdresse || '').trim()) throw new Error('Donne d\'abord l\'adresse de ton relais.');
  const base = require('./relais-client').creer().normaliser(config.relaisAdresse);
  const r = await fetch(`${base}/comptes/${route}`, {
    method: corps ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', 'User-Agent': `Volva/${app.getVersion()} (${process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'Mac OS X' : 'Linux'})`, ...(session ? { Authorization: `Bearer ${session}` } : {}) },
    ...(corps ? { body: JSON.stringify(corps) } : {}),
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (!r) throw new Error('Le relais ne répond pas.');
  const t = await r.text();
  if (!r.ok) { const e = new Error(r.status === 404 ? 'Ce relais n\'a pas de comptes (version 6 ou plus).' : t || `Le relais répond ${r.status}.`); e.statut = r.status; throw e; }
  return JSON.parse(t);
}
handle('relais:connexion', async (_e, id, mdp) => {
  const r = await appelCompte('connexion', { id: String(id || ''), mdp: String(mdp || '') });
  await modifierConfig((c) => { c.relaisCompte = r.compte.id; c.relaisSession = r.session; });
  return { id: r.compte.id, mj: r.compte.mj, admin: r.compte.admin };
});
// Völva 0.12.10 : se connecter sur la page du relais (Mes parties), dans une fenêtre de Völva ; sa session revient ici.
handle('relais:connexionWeb', async (event, adresse) => {
  if (String(adresse || '').trim()) await modifierConfig((c) => { c.relaisAdresse = String(adresse).trim(); });
  const config = await readConfig();
  if (!String(config.relaisAdresse || '').trim()) throw new Error('Donne d\'abord l\'adresse de ton relais.');
  const base = require('./relais-client').creer().normaliser(config.relaisAdresse);
  const parent = BrowserWindow.fromWebContents(event.sender);
  const w = new BrowserWindow({ width: 980, height: 760, parent, modal: false, autoHideMenuBar: true, backgroundColor: '#0e0f16', title: 'Se connecter',
    webPreferences: { partition: `connexion-${Date.now()}`, contextIsolation: true, nodeIntegration: false, sandbox: true } });
  w.webContents.setUserAgent(`${w.webContents.getUserAgent()} Volva/${app.getVersion()}`);
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  await w.loadURL(`${base}/`).catch(() => {});
  return new Promise((resoudre) => {
    let fini = false;
    const finir = (r) => { if (fini) return; fini = true; clearInterval(t); if (!w.isDestroyed()) w.close(); resoudre(r); };
    const t = setInterval(async () => {
      if (w.isDestroyed()) return finir(null);
      let s = null;
      try { s = JSON.parse(await w.webContents.executeJavaScript("localStorage.getItem('volva-compte')") || 'null'); } catch { /* page en cours */ }
      if (!s?.session) return;
      try {
        const r = await appelCompte('moi', null, s.session);
        await modifierConfig((c) => { c.relaisCompte = r.compte.id; c.relaisSession = s.session; c.relaisCle = ''; });
        finir({ id: r.compte.id, admin: r.compte.admin });
      } catch { /* session pas encore valide */ }
    }, 700);
    w.on('closed', () => finir(null));
  });
});
handle('relais:compte', async () => {
  const config = await readConfig();
  if (!config.relaisSession) return null;
  try { const r = await appelCompte('moi', null, config.relaisSession); return { id: r.compte.id, mj: r.compte.mj, admin: r.compte.admin }; } catch (err) {
    if (err.statut === 401) { await modifierConfig((c) => { c.relaisSession = ''; }); return null; }
    return { id: config.relaisCompte, hors: err.message };
  }
});
handle('relais:stats', async (_e, d) => {
  const config = await readConfig();
  if (!config.relaisSession || !d || typeof d !== 'object') return false;
  await appelCompte('mj-stats', d, config.relaisSession);
  return true;
});
handle('relais:deconnexion', async () => {
  const config = await readConfig();
  if (config.relaisSession) await appelCompte('deconnexion', {}, config.relaisSession).catch(() => {});
  await modifierConfig((c) => { c.relaisSession = ''; });
});
// Völva 0.8 : le coffre de la campagne sur le relais (les joueurs entre deux séances, coffre.js).
const coffre = require('./coffre').creer({ log, donnees: () => app.getPath('userData') });
async function campagneRelais() {
  const config = await readConfig();
  if (!String(config.relaisAdresse || '').trim()) throw new Error('Donne l\'adresse de ton relais dans les Réglages de Völva.');
  const meta = await lireJson(fichierCampagne(campagne), {});
  return { base: require('./relais-client').creer().normaliser(config.relaisAdresse), campagne: { id: meta.id, secret: await secretSalle(meta.id) } };
}
// { id (la campagne sur le relais), boites: { joueur: { boite, cle } } } : envoyées à chaque joueur en séance.
handle('coffre:boites', async (_e, joueurs) => {
  exigerCampagne();
  const meta = await lireJson(fichierCampagne(campagne), {});
  return { id: meta.id, boites: coffre.boites(meta.id, Array.isArray(joueurs) ? joueurs.map(String).slice(0, 60) : []) };
});
handle('coffre:deposer', async (_e, copies) => {
  exigerCampagne();
  const liste = (Array.isArray(copies) ? copies : []).slice(0, 40).filter((x) => x && typeof x.json === 'string' && x.json.length < 8e6).map((x) => ({ joueur: String(x.joueur), nom: String(x.nom || '').slice(0, 40), json: x.json }));
  return coffre.deposer({ ...(await campagneRelais()), copies: liste });
});
handle('coffre:relever', async () => { exigerCampagne(); return coffre.relever(await campagneRelais()); });
// Völva 0.12.7 : la prochaine séance et le sondage de dates, gardés par le relais (les joueurs les voient
// dans Mes parties). d = null : relire (avec les réponses des joueurs) ; sinon { prochaine, titre, dates }.
handle('agenda:relais', async (_e, d) => {
  exigerCampagne();
  const { base, campagne: c } = await campagneRelais();
  const r = await fetch(`${base}/campagne/${encodeURIComponent(c.id)}/agenda?cs=${encodeURIComponent(c.secret)}`, {
    method: d ? 'PUT' : 'GET', headers: { 'Content-Type': 'application/json' }, ...(d ? { body: JSON.stringify(d) } : {}), signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (!r) throw new Error('Le relais ne répond pas.');
  if (r.status === 404) throw new Error('Le relais ne connaît pas encore cette campagne : ouvre une fois son lien Internet (Joueurs).');
  if (!r.ok) throw new Error((await r.text().catch(() => '')).slice(0, 200) || `Le relais répond ${r.status}.`);
  return r.json();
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
  // Jamais plus grande que l'écran (sinon ses bords sortent et on ne peut plus la tirer).
  const ecran = screen.getPrimaryDisplay().workAreaSize;
  const win = new BrowserWindow({
    width: Math.min(1600, ecran.width - 40), height: Math.min(940, ecran.height - 40), center: true,
    minWidth: Math.min(900, ecran.width), minHeight: Math.min(560, ecran.height), resizable: true, movable: true,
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
  app.on('will-quit', () => claude.stop());
}
