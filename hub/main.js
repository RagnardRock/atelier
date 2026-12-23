// Processus principal d'Atelier, le hub de mes outils.
// C'est lui qui crée la fenêtre et qui a le droit de toucher au disque et de lancer des programmes :
// - retrouver Rune, Skald… installés sur le PC et lire leur version (registre de Windows) ;
// - demander à GitHub la dernière version de chacun, télécharger et lancer leur installeur ;
// - lancer un outil ;
// - garder les notes et les réglages dans %APPDATA%\atelier-hub ;
// - mettre Atelier lui-même à jour.

const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, net, screen, session, shell } = require('electron');
const { execFile, spawn } = require('node:child_process');
const crypto = require('node:crypto');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const OUTILS = require('./outils');
const claude = require('./claude');
const terminal = require('./terminal');

// Réglages, notes et journal dans %APPDATA%\atelier-hub, qu'Atelier soit lancé depuis le clone
// (npm start) ou installé avec Atelier-Setup.exe.
app.setPath('userData', path.join(app.getPath('appData'), 'atelier-hub'));
// Même identifiant que l'installeur (package.json › build.appId) : Windows range la fenêtre
// sous l'icône épinglée d'Atelier dans la barre des tâches.
if (process.platform === 'win32') app.setAppUserModelId('fr.ragna.atelier');

// --- Journal (atelier.log) ---
const logPath = () => path.join(app.getPath('userData'), 'atelier.log');
const MAX_LOG_SIZE = 1024 * 1024;

async function log(level, message) {
  const line = `${new Date().toISOString()} [${level}] ${message}\n`;
  try {
    await fs.mkdir(app.getPath('userData'), { recursive: true });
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
  fenetrePrincipale()?.webContents.send('app:error', message);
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

// La fenêtre d'Atelier (pas celles des widgets détachés, qui n'ont pas de code à elles).
let principale = null;
const fenetrePrincipale = () => (principale && !principale.isDestroyed() ? principale : null);
const sendToWindow = (channel, ...args) => fenetrePrincipale()?.webContents.send(channel, ...args);

// --- Fichiers JSON (réglages, notes) ---
// On écrit d'abord un fichier temporaire, puis on le renomme : si le PC s'éteint en plein milieu,
// l'ancien fichier reste intact au lieu d'être à moitié écrit.
async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}
async function writeJson(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(`${file}.tmp`, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(`${file}.tmp`, file);
}

// --- Réglages (config.json) ---
const configPath = () => path.join(app.getPath('userData'), 'config.json');
const DEFAULT_CONFIG = {
  accentColor: '#5fd4a8',
  glass: true,
  windowBlur: false,
  checkToolUpdates: true, // au démarrage, regarder sur GitHub si Rune, Skald… ont une nouvelle version
  // Le dossier où sont rangés tes projets (widget Projets récents), comme dans Rune.
  // Outil choisi pour certains projets (clic droit › Toujours ouvrir avec…) : { nomDuDossier: 'skald' }.
  outilsProjets: {},
  dossierProjets: process.platform === 'win32' ? 'D:\\Projets' : path.join(os.homedir(), 'Projets'),
  // Presse-papiers : retenir ce que tu copies, et le garder après la fermeture d'Atelier (désactivé par
  // défaut : un mot de passe copié finirait sinon dans un fichier).
  surveillerPressePapiers: true,
  garderPressePapiers: false,
  // Widgets affichés (Réglages › Widgets).
  widgets: { notes: true, projets: true, pressePapiers: true, minuteurs: true, calendrier: true, calculatrice: true, claude: true },
  // Colonne Outils : le filtre choisi (« tous », « installes », « majs ») et les catégories repliées.
  filtreOutils: 'tous',
  categoriesRepliees: [],
  outilsFavoris: [], // ids des outils mis en favori (étoile sur la carte)
  // Widget Claude : la commande de Claude Code, le modèle ('' = celui de Claude Code) et le droit de
  // lire les fichiers du dossier des projets (en plus des notes, du calendrier et de l'état des projets).
  claudeCommand: 'claude',
  claudeModel: '',
  claudeLitProjets: true,
  // Actions de Claude dans Atelier (notes, calendrier, minuteurs, projets) : permises ou non, et
  // les familles pour lesquelles il ne demande plus (sinon : une carte Autoriser / Refuser à chaque fois).
  claudeActions: true,
  claudeSansDemander: { notes: false, calendrier: false, minuteurs: false, projets: false },
  // Correction d'orthographe (notes, message à Claude…) : activée, et dans quelle(s) langue(s).
  orthographe: true,
  languesOrthographe: 'fr',
  // Le prénom de la personne qui utilise Atelier : demandé au premier lancement (« Bonjour … » en haut
  // à gauche), modifiable dans les réglages, recopié dans atelier-commun/utilisateur.json pour Loki.
  prenom: '',
};
const readConfig = async () => {
  const config = { ...DEFAULT_CONFIG, ...(await readJson(configPath(), {})) };
  // Un widget ajouté dans une nouvelle version est affiché, même si config.json date d'avant.
  config.widgets = { ...DEFAULT_CONFIG.widgets, ...config.widgets };
  return config;
};

handle('config:read', async () => ({ config: await readConfig(), path: configPath() }));
handle('config:write', async (_event, changes) => {
  const avant = await readConfig();
  const config = { ...avant, ...changes };
  config.prenom = String(config.prenom || '').trim().slice(0, 40);
  await writeJson(configPath(), config);
  appliquerOrthographe(config);
  if (config.prenom !== avant.prenom) await ecrireUtilisateur(config.prenom).catch((err) => reportError('Dossier partagé', err));
  return config;
});

// --- Correction d'orthographe ---
// Le correcteur de Chromium souligne les fautes dans les zones de texte (notes, message à Claude).
// Sous Windows, il utilise le correcteur de Windows lui-même, avec les langues installées sur le PC.
// Le clic droit sur un mot souligné propose les corrections (menu de l'interface, voir base.js).
const LANGUES_ORTHOGRAPHE = { fr: ['fr-FR', 'fr'], en: ['en-US', 'en-GB', 'en'] };
function appliquerOrthographe(config) {
  const s = session.defaultSession;
  s.setSpellCheckerEnabled(config.orthographe !== false);
  if (config.orthographe === false) return;
  // « fr+en » : les deux à la fois. Pour chaque langue, le premier code que Chromium connaît.
  const dispo = s.availableSpellCheckerLanguages;
  const langues = String(config.languesOrthographe || 'fr').split('+')
    .map((l) => (LANGUES_ORTHOGRAPHE[l] || []).find((code) => !dispo.length || dispo.includes(code)))
    .filter(Boolean);
  try {
    if (langues.length) s.setSpellCheckerLanguages(langues);
  } catch (err) {
    log('ERREUR', `Orthographe : langues ${langues.join(', ')} refusées : ${err.message}`);
  }
}

// Clic droit dans une zone de texte : l'interface affiche le menu (corrections, couper, copier,
// coller…) et demande ici ce que le menu de l'interface ne peut pas faire seul.
// fenetre : la fenêtre d'un widget détaché où était le clic droit (voir fenetresWidgets plus bas).
handle('edition:commande', async (event, commande, mot, fenetre) => {
  const wc = (fenetre && fenetresWidgets.get(fenetre)?.webContents) || event.sender;
  if (commande === 'remplacer') return wc.replaceMisspelling(String(mot));
  if (commande === 'dictionnaire') return wc.session.addWordToSpellCheckerDictionary(String(mot));
  if (['cut', 'copy', 'paste', 'selectAll', 'undo', 'redo'].includes(commande)) return wc[commande]();
  throw new Error(`Commande inconnue : ${commande}`);
});
handle('app:version', async () => app.getVersion());
// Le widget Terminal (terminal.js).
terminal.brancher({ handle, ipcMain, envoyer: sendToWindow, log });
handle('lien:ouvrir', async (_event, url) => {
  if (!/^https?:\/\//.test(String(url))) throw new Error('Seuls les liens http et https s\'ouvrent');
  await shell.openExternal(String(url));
});

// --- Notes (notes.json) ---
// Toutes les notes dans un seul fichier, sur ton PC : [{ id, texte, epinglee, modifiee }].
const notesPath = () => path.join(app.getPath('userData'), 'notes.json');
handle('notes:read', async () => ({ notes: await readJson(notesPath(), []), path: notesPath() }));
handle('notes:write', async (_event, notes) => {
  if (!Array.isArray(notes)) throw new Error('Notes invalides');
  await writeJson(notesPath(), notes);
  await ecrireNotesMd(notes);
});
handle('notes:reveal', async () => shell.showItemInFolder(notesPath()));

// --- Petits fichiers de données des widgets (couleurs, calendrier…) ---
// Un fichier JSON par widget dans %APPDATA%\atelier-hub. Seuls les noms listés ici sont permis.
// projets-memoire : ce que Claude retient sur chaque projet, { nomDuProjet: [{ id, texte, quand }] }.
// claude-conversations : les conversations du widget Claude (claude : l'ancienne, d'avant la liste).
// calculatrice : les derniers calculs du widget Calculatrice, [{ calcul, resultat, quand }].
// disposition : la place des blocs et des fenêtres détachées (renderer/disposition.js).
// terminal : les réglages et commandes favorites du widget Terminal.
const DONNEES = ['couleurs', 'calendrier', 'presse-papiers', 'minuteurs', 'claude', 'claude-conversations', 'projets-memoire', 'calculatrice', 'disposition', 'terminal'];
const donneesPath = (nom) => {
  if (!DONNEES.includes(nom)) throw new Error(`Données inconnues : ${nom}`);
  // La mémoire des projets vit dans le dossier partagé (voir plus bas) : Rune, Skald et Tafl la lisent aussi.
  if (nom === 'projets-memoire') return memoirePath();
  return path.join(app.getPath('userData'), `${nom}.json`);
};
handle('donnees:lire', async (_event, nom, defaut = null) => readJson(donneesPath(nom), defaut));
handle('donnees:ecrire', async (_event, nom, data) => writeJson(donneesPath(nom), data));

// --- Dossier partagé avec les autres outils (%APPDATA%\atelier-commun) ---
// Le Claude de Rune, de Skald et de Tafl y lit ce que celui d'Atelier sait déjà :
// - memoire-projets.json : ce que Claude retient sur chaque projet (le seul exemplaire : Atelier et les
//   outils lisent et écrivent tous ce fichier) ;
// - notes.md : une copie lisible des notes, réécrite à chaque changement ;
// - projet-en-cours.json : le dernier projet ouvert depuis Atelier, et avec quel outil ;
// - utilisateur.json : le prénom de la personne (Réglages d'Atelier), pour que Loki l'appelle par son nom ;
// - LISEZMOI.md : ce mode d'emploi, pour toi et pour Claude.
const communDir = () => path.join(app.getPath('appData'), 'atelier-commun');
const memoirePath = () => path.join(communDir(), 'memoire-projets.json');

const LISEZMOI = `# Dossier partagé de l'Atelier

Écrit par Atelier, lu par Loki dans chaque outil : quand tu passes d'un outil à l'autre, Loki sait
qui tu es, sur quoi tu travailles et ce qui a déjà été décidé.

- utilisateur.json : { "prenom": "…" }, ton prénom (demandé au premier lancement d'Atelier,
  modifiable dans ses réglages). Loki t'appelle par ce prénom dans tous les outils.

- memoire-projets.json : ce que Loki retient sur chaque projet.
  { "NomDuDossierDuProjet": [{ "id": "a1b2c3d4", "texte": "…", "quand": 1760000000000 }] }
  Le nom est celui du dossier du projet. « quand » est en millisecondes depuis 1970.
  Les outils peuvent y ajouter ou retirer des éléments : toujours relire le fichier juste avant
  d'écrire, puis écrire dans memoire-projets.json.tmp et le renommer (jamais à moitié écrit).
- notes.md : les notes du widget Notes d'Atelier (copie en lecture seule, réécrite à chaque changement).
- projet-en-cours.json : { "nom", "dossier", "outil", "quand" }, le dernier projet ouvert depuis Atelier.
`;

async function ecrireNotesMd(notes) {
  await fs.mkdir(communDir(), { recursive: true });
  await fs.writeFile(path.join(communDir(), 'notes.md'), claude.notesMd(Array.isArray(notes) ? notes : []), 'utf8');
}

async function ecrireUtilisateur(prenom) {
  await fs.mkdir(communDir(), { recursive: true });
  await writeJson(path.join(communDir(), 'utilisateur.json'), { prenom: prenom || '' });
}

async function preparerCommun() {
  await fs.mkdir(communDir(), { recursive: true });
  await fs.writeFile(path.join(communDir(), 'LISEZMOI.md'), LISEZMOI, 'utf8');
  await ecrireUtilisateur((await readConfig()).prenom);
  // Avant Atelier 0.8, la mémoire était dans %APPDATA%\atelier-hub\projets-memoire.json : on la déplace
  // (l'ancien fichier reste, en sauvegarde).
  const ancienne = path.join(app.getPath('userData'), 'projets-memoire.json');
  if (!fsSync.existsSync(memoirePath()) && fsSync.existsSync(ancienne)) {
    await writeJson(memoirePath(), await readJson(ancienne, {}));
    log('INFO', `Mémoire des projets déplacée dans ${memoirePath()}`);
  }
  await ecrireNotesMd(await readJson(notesPath(), []));
  // Quand un outil change la mémoire, le widget Projets récents se met à jour.
  let attente = null;
  fsSync.watch(communDir(), (_type, nom) => {
    if (nom !== 'memoire-projets.json') return;
    clearTimeout(attente);
    attente = setTimeout(() => sendToWindow('commun:memoire'), 300);
  });
}
handle('commun:ouvrir', async () => {
  await fs.mkdir(communDir(), { recursive: true });
  const err = await shell.openPath(communDir());
  if (err) throw new Error(err);
});

// --- Widget Presse-papiers ---
// Chaque seconde, on regarde le texte du presse-papiers de Windows. S'il a changé, il rejoint
// l'historique (40 éléments au plus, le plus récent en haut) et l'interface est prévenue.
// Seul le texte est retenu (pas les images ni les fichiers).
const MAX_HISTORIQUE = 40;
let historique = [];
let dernierTexte = null;
let surveillance = null;

async function enregistrerHistorique() {
  if ((await readConfig()).garderPressePapiers) await writeJson(donneesPath('presse-papiers'), historique);
}
function ajouterAuHistorique(texte) {
  historique = [{ texte, quand: Date.now() }, ...historique.filter((h) => h.texte !== texte)].slice(0, MAX_HISTORIQUE);
  sendToWindow('presse:change', historique);
  enregistrerHistorique().catch((err) => log('ERREUR', `presse-papiers.json : ${err.message}`));
}
// (Dans Electron 44, lire le presse-papiers est asynchrone : d'où le await.)
let lectureEnCours = false;
async function verifierPressePapiers() {
  if (lectureEnCours) return;
  lectureEnCours = true;
  const texte = String((await Promise.resolve(clipboard.readText()).catch(() => '')) ?? '');
  lectureEnCours = false;
  if (texte === dernierTexte) return;
  dernierTexte = texte;
  if (texte.trim() && texte.length <= 100_000) ajouterAuHistorique(texte);
}
async function demarrerSurveillance() {
  const config = await readConfig();
  clearInterval(surveillance);
  surveillance = null;
  if (config.garderPressePapiers && !historique.length) historique = await readJson(donneesPath('presse-papiers'), []);
  if (!config.garderPressePapiers) await fs.rm(donneesPath('presse-papiers'), { force: true }).catch(() => {});
  if (!config.surveillerPressePapiers) return;
  dernierTexte = String((await clipboard.readText()) ?? ''); // ce qui était copié avant le lancement ne compte pas
  surveillance = setInterval(verifierPressePapiers, 1000);
}
handle('presse:historique', async () => historique);
// Coller dans le terminal (Ctrl+V).
// readText peut renvoyer une promesse selon la version d'Electron : on l'attend.
handle('presse:lire', async () => String((await clipboard.readText()) ?? ''));
handle('presse:copier', async (_event, texte) => {
  await clipboard.writeText(String(texte));
  dernierTexte = String(texte);
  ajouterAuHistorique(dernierTexte); // remonte en haut de la liste
});
handle('presse:supprimer', async (_event, texte) => {
  historique = historique.filter((h) => h.texte !== texte);
  sendToWindow('presse:change', historique);
  await enregistrerHistorique();
});
handle('presse:vider', async () => {
  historique = [];
  sendToWindow('presse:change', historique);
  await enregistrerHistorique();
});
// Après un changement de réglages (surveiller / garder).
handle('presse:reglages', async () => demarrerSurveillance());

// --- Outils : où ils sont installés ---
// Les installeurs de Rune et Skald (fabriqués par electron-builder) s'inscrivent dans le registre de
// Windows, à l'endroit que lit « Paramètres › Applications » :
//   HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\<identifiant>
// avec DisplayName (« Rune »), DisplayVersion (« 0.11.0 ») et InstallLocation (le dossier choisi).
// Installé « pour tous les utilisateurs », l'outil s'inscrit plutôt dans HKLM (la machine), avec
// WOW6432Node pour les programmes 32 bits, et va dans C:\Program Files.
// On lit ces dossiers du registre d'un coup avec la commande « reg query », puis on cherche
// chaque outil par son nom. Si le registre ne dit rien, on regarde les emplacements par défaut
// (%LOCALAPPDATA%\Programs\<nom>, puis Program Files).

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { windowsHide: true, maxBuffer: 20 * 1024 * 1024, ...options }, (err, stdout, stderr) => {
      if (err) reject(Object.assign(new Error((stderr || err.message).trim()), { code: err.code }));
      else resolve(stdout);
    });
  });
}

const CLES_DESINSTALLATION = [
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall', // pour moi seulement
  'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall', // pour tous les utilisateurs
  'HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall', // idem, programmes 32 bits
];

// Découpe la sortie de « reg query … /s » : chaque programme est un bloc, une ligne « HKEY_… »
// puis ses valeurs (« nom    REG_SZ    valeur »). pourTous : inscrit dans HKLM.
function lireSortieRegistre(out) {
  const entries = [];
  let current = null;
  for (const line of out.split(/\r?\n/)) {
    if (/^HKEY_/.test(line)) entries.push((current = { pourTous: /^HKEY_LOCAL_MACHINE/.test(line) }));
    const m = current && line.match(/^\s+(\S+)\s+REG_\w+\s+(.*)$/);
    if (m) current[m[1]] = m[2].trim();
  }
  return entries;
}

async function readUninstallRegistry() {
  if (process.platform !== 'win32') return [];
  const sorties = await Promise.all(CLES_DESINSTALLATION.map((cle) => run('reg', ['query', cle, '/s']).catch(() => '')));
  return sorties.flatMap(lireSortieRegistre);
}

// Version d'une app Electron installée, lue dans son package.json (si le registre ne la donne pas).
// Attention : lire « …\app.asar\package.json » avec le fs d'Electron ouvre l'archive et la garde
// ouverte jusqu'à la fermeture d'Atelier. L'installeur de la mise à jour ne peut alors plus déplacer
// l'ancienne version (« Échec de désinstallation des anciens fichiers : 2 »). On lit donc l'archive
// nous-mêmes, avec original-fs (le fs de Node, sans la gestion des .asar), et on la referme aussitôt.
// Format asar : 16 octets d'en-tête (taille du sommaire JSON à l'octet 12), le sommaire, puis les fichiers.
const originalFs = (() => { try { return require('original-fs').promises; } catch { return fs; } })();
async function packageJsonDansAsar(archive) {
  const handle = await originalFs.open(archive, 'r').catch(() => null);
  if (!handle) return null;
  try {
    const debut = Buffer.alloc(16);
    await handle.read(debut, 0, 16, 0);
    const tailleEntete = debut.readUInt32LE(4), tailleJson = debut.readUInt32LE(12);
    if (tailleJson > 50 * 1024 * 1024) return null;
    const json = Buffer.alloc(tailleJson);
    await handle.read(json, 0, tailleJson, 16);
    const fichier = JSON.parse(json.toString('utf8')).files?.['package.json'];
    if (!fichier?.size || fichier.unpacked || fichier.size > 1024 * 1024) return null;
    const contenu = Buffer.alloc(fichier.size);
    await handle.read(contenu, 0, fichier.size, 8 + tailleEntete + Number(fichier.offset));
    return JSON.parse(contenu.toString('utf8'));
  } catch {
    return null;
  } finally {
    await handle.close();
  }
}
async function versionInFolder(folder) {
  const pkg = (await packageJsonDansAsar(path.join(folder, 'resources', 'app.asar')))
    || (await readJson(path.join(folder, 'resources', 'app', 'package.json'), null));
  return pkg?.version || null;
}

// Dossier où les installeurs mettent les outils par défaut.
// ATELIER_DOSSIER_OUTILS sert seulement aux tests, hors Windows.
const defaultToolsFolder = () => process.env.ATELIER_DOSSIER_OUTILS || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Programs');

// Installations « pour tous les utilisateurs » (C:\Program Files, et sa version 32 bits).
// ATELIER_DOSSIER_OUTILS_TOUS sert seulement aux tests, hors Windows.
const dossiersPourTous = () => process.env.ATELIER_DOSSIER_OUTILS_TOUS ? [process.env.ATELIER_DOSSIER_OUTILS_TOUS]
  : process.platform === 'win32' ? [...new Set([process.env.ProgramW6432, process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean))] : [];

// Les dossiers où chercher l'outil : ceux que donnent ses inscriptions dans le registre (pour moi
// d'abord, puis pour tous), puis les emplacements par défaut. Chaque dossier garde l'inscription
// qui va avec : elle donne la version et le désinstalleur.
function dossiersCandidats(tool, registry) {
  const candidats = [];
  const entries = registry.filter((e) => e.DisplayName === tool.nom).sort((a, b) => a.pourTous - b.pourTous);
  for (const entry of entries) {
    if (entry.InstallLocation) candidats.push({ folder: entry.InstallLocation.replace(/^"|"$/g, ''), entry, exact: true });
    // electron-builder ne met pas InstallLocation dans cette clé, mais DisplayIcon (« …\Rune.exe,0 »).
    if (entry.DisplayIcon) candidats.push({ folder: path.dirname(entry.DisplayIcon.replace(/^"|"$/g, '').replace(/,\d+$/, '')), entry, exact: true });
  }
  candidats.push({ folder: path.join(defaultToolsFolder(), tool.nom), entry: entries.find((e) => !e.pourTous) || null, pourTous: false });
  for (const dossier of dossiersPourTous()) candidats.push({ folder: path.join(dossier, tool.nom), entry: entries.find((e) => e.pourTous) || null, pourTous: true });
  return candidats;
}

async function findInstalled(tool, registry) {
  for (const { folder, entry, exact, pourTous } of dossiersCandidats(tool, registry)) {
    const exe = path.join(folder, tool.exe);
    if (!fsSync.existsSync(exe)) continue;
    const version = (exact && entry.DisplayVersion) || (await versionInFolder(folder)) || entry?.DisplayVersion || null;
    return { exe, folder, version, entry, pourTous: entry ? entry.pourTous : pourTous };
  }
  return null;
}

// --- Outils : dernières versions publiées sur GitHub ---
// Toutes les versions de tous les outils sont des Releases du même dépôt. On les demande une fois,
// puis on garde pour chaque outil la plus récente dont l'étiquette commence par son préfixe.
// La lecture est dans commun/github.js (partagé avec Skald, Tafl et Brokk) : le flux des Releases
// d'abord, qui n'est pas compté dans la limite de 60 demandes par heure de l'API GitHub, et l'API
// seulement en complément. hub/commun/ est rempli par « npm install » ; depuis le clone, si ce n'est
// pas encore fait, on prend directement le fichier de commun/.
const GITHUB_REPO = 'RagnardRock/atelier';
const { creerGithub, LimiteGithub } = (() => {
  try { return require('./commun/github'); } catch { return require('../commun/github'); }
})();
let depot = null;
const depotGithub = () => depot ??= creerGithub({
  net, dossier: app.getPath('userData'), agent: 'Atelier',
  // ATELIER_GITHUB_API / ATELIER_GITHUB_SITE servent seulement aux tests (un faux GitHub sur le PC).
  ...(process.env.ATELIER_GITHUB_API && { api: process.env.ATELIER_GITHUB_API }),
  ...(process.env.ATELIER_GITHUB_SITE && { site: process.env.ATELIER_GITHUB_SITE }),
});
// Le message à montrer : celui de la limite tel quel (il dit quand réessayer), sinon « Impossible de contacter ».
// Délai dépassé (connexion lente ou coupée) : un message en français plutôt que celui d'Electron.
const messageGithub = (err) => err instanceof LimiteGithub ? err.message
  : err.name === 'TimeoutError' || /timeout|timed out/i.test(err.message) ? 'GitHub ne répond pas (connexion lente ou coupée)'
    : `Impossible de contacter GitHub : ${err.message.split('\n')[0]}`;

// 1.10.0 > 1.9.3 : on compare nombre par nombre, pas comme du texte.
function newer(a, b) {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}

let releasesCache = null; // { at, list, builds } : on ne relit pas GitHub plus d'une fois par minute
let buildsAt = 0; // dernière lecture des fabrications en cours (API, comptée dans la limite)
// suivi : relecture automatique pendant une fabrication. Les fabrications en cours ne sont alors
// relues que toutes les 2 minutes ; sur un clic (↻, Installer), au plus toutes les 30 secondes.
// Une seule lecture à la fois : au démarrage, les cartes des outils, la pastille Nouveautés et la
// vérification de la version d'Atelier demandent toutes GitHub en même temps. Elles se partagent
// la même lecture au lieu de la faire chacune (trois fois moins de demandes sur une connexion lente).
let lectureGithub = null;
function githubReleases(force = false, { suivi = false } = {}) {
  if (!force && releasesCache && Date.now() - releasesCache.at < 60_000) return Promise.resolve(releasesCache.list);
  lectureGithub ??= (async () => {
    let builds = releasesCache?.builds || [];
    let lectureBuilds = null;
    if (Date.now() - buildsAt > (suivi ? 120_000 : 30_000)) {
      buildsAt = Date.now();
      lectureBuilds = githubBuilds().catch(() => builds); // en même temps que les Releases
    }
    const list = await depotGithub().releases();
    if (lectureBuilds) builds = await lectureBuilds;
    releasesCache = { at: Date.now(), list, builds };
    return list;
  })().finally(() => { lectureGithub = null; });
  return lectureGithub;
}

// --- Outils : versions en cours de fabrication ---
// Après la fusion d'une PR, GitHub met quelques minutes à fabriquer l'installeur puis à publier la
// Release. Pendant ce temps, la dernière Release est encore l'ancienne version : installer à ce
// moment-là donnait l'ancienne. On regarde donc aussi les fabrications en cours sur main
// (onglet « Actions » du dépôt) : chaque outil a la sienne (.github/workflows/<id>.yml), et la
// version qu'elle va publier est celle du package.json du commit fabriqué.
// Ces deux lectures passent par l'API (comptée dans la limite de 60 par heure) : si la limite est
// atteinte, demanderApi refuse sans rien demander et on garde ce qu'on savait.
const versionAuCommit = new Map(); // « sha:dossier » → version (un commit ne change jamais)
async function githubBuilds() {
  const api = depotGithub().demanderApi;
  // 15 s au plus par demande : sur une connexion lente, on renonce aux fabrications plutôt que de
  // retarder les versions publiées (on garde alors ce qu'on savait).
  const runs = (await (await api('/actions/runs?branch=main&event=push&per_page=30', undefined, 15_000)).json()).workflow_runs || [];
  const builds = [];
  for (const run of runs) {
    if (run.status === 'completed') continue;
    const tool = OUTILS.find((t) => run.path === `.github/workflows/${t.id}.yml`);
    if (!tool?.dossier) continue;
    const key = `${run.head_sha}:${tool.dossier}`;
    if (!versionAuCommit.has(key)) {
      const r = await api(`/contents/${tool.dossier}/package.json?ref=${run.head_sha}`, 'application/vnd.github.raw+json', 15_000).catch(() => null);
      if (!r) continue;
      versionAuCommit.set(key, JSON.parse(await r.text()).version);
    }
    builds.push({ id: tool.id, version: versionAuCommit.get(key) });
  }
  return builds;
}

// La version plus récente que la dernière Release, en train d'être fabriquée (sinon null).
function versionEnPreparation(tool, latest) {
  let best = null;
  for (const b of releasesCache?.builds || []) {
    if (b.id !== tool.id || !/^\d+\.\d+\.\d+$/.test(b.version || '')) continue;
    if (latest && !newer(b.version, latest.version)) continue;
    if (!best || newer(b.version, best)) best = b.version;
  }
  return best;
}

function latestRelease(releases, prefix) {
  const pattern = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\d+\\.\\d+\\.\\d+$`);
  let best = null;
  for (const r of releases) {
    if (!pattern.test(r.tag_name)) continue;
    const version = r.tag_name.slice(prefix.length);
    if (!best || newer(version, best.version)) best = { version, tag: r.tag_name, notes: r.body || '', assets: r.assets || [] };
  }
  return best;
}

const notesToList = (notes) => notes.split('\n').map((l) => l.replace(/^\s*[-*•]\s*/, '').trim()).filter(Boolean);

// État de chaque outil pour l'interface : installé ou non, quelle version, une plus récente ?
// github: false → on ne lit que ce qui est installé, sans contacter GitHub (réglage décoché au démarrage).
// L'état de chaque outil (installé ? quelle version ? une plus récente ?). Aussi lu par Loki
// (claude.js › atelier.md), sans contacter GitHub : il se sert des Releases déjà lues.
async function etatOutils({ refresh = false, github = true, suivi = false } = {}) {
  const registry = await readUninstallRegistry();
  let releases = null;
  let githubError = null;
  if (github || releasesCache) {
    try {
      releases = github ? await githubReleases(refresh, { suivi }) : releasesCache.list;
      if (github && releases.injoignable) githubError = messageGithub(releases.injoignable);
    } catch (err) {
      githubError = messageGithub(err);
    }
  }
  // Sans GitHub (démarrage, hors ligne) : les versions vues à la dernière lecture, gardées sur le
  // disque. Les cartes et leurs pastilles « mise à jour » s'affichent ainsi tout de suite.
  if (!releases) releases = await depotGithub().connues().catch(() => null);
  if (!releases?.length) releases = null;
  const result = [];
  for (const tool of OUTILS) {
    const installed = await findInstalled(tool, registry);
    const latest = releases ? latestRelease(releases, tool.prefixe) : null;
    result.push({
      id: tool.id,
      nom: tool.affiche || tool.nom, // le nom affiché (Drög) ; tool.nom reste celui de l'installeur (Drog)
      glyphe: tool.glyphe,
      categorie: OUTILS.CATEGORIES.some((c) => c.id === tool.categorie) ? tool.categorie : 'autres',
      description: tool.description,
      icone: tool.icone,
      installe: Boolean(installed),
      version: installed?.version || null,
      dossier: installed?.folder || null,
      derniere: latest?.version || null,
      nouveautes: latest ? notesToList(latest.notes) : [],
      miseAJour: Boolean(installed && latest && installed.version && newer(latest.version, installed.version)),
      enPreparation: releases ? versionEnPreparation(tool, latest) : null,
    });
  }
  return { outils: result, categories: OUTILS.CATEGORIES, erreurGithub: githubError };
}
handle('outils:etat', async (_event, options) => etatOutils(options));

// --- Nouveautés : l'historique de toutes les versions publiées, tous outils réunis ---
// Une ligne par Release : l'outil (reconnu à son préfixe), la version, la date et ses notes telles
// que GitHub les a écrites (les titres des PR, avec leur numéro). Le tri et le filtre se font dans
// l'interface (renderer/nouveautes.js).
async function nouveautes() {
  // Sans réseau : on montre quand même l'historique gardé sur le disque, avec le message d'erreur.
  let recentes = [];
  let erreurRecentes = null;
  try { recentes = await githubReleases(); } catch (err) { erreurRecentes = err; }
  const { liste, erreur: erreurHistorique } = await depotGithub().historique(recentes);
  const erreur = erreurRecentes || erreurHistorique;
  const versions = [];
  // Atelier lui-même n'est pas dans OUTILS : on l'ajoute pour voir aussi ses versions.
  const connus = [...OUTILS, { id: 'atelier', nom: 'Atelier', glyphe: '', icone: 'atelier.svg', prefixe: 'atelier-v' }];
  for (const r of liste) {
    const tool = connus.find((t) => r.tag_name.startsWith(t.prefixe));
    const version = tool && r.tag_name.slice(tool.prefixe.length);
    if (!tool || !/^\d+\.\d+\.\d+$/.test(version)) continue;
    versions.push({ id: tool.id, nom: tool.affiche || tool.nom, glyphe: tool.glyphe, icone: tool.icone, version, tag: r.tag_name, date: r.published_at, notes: notesToList(r.body || ''), url: r.html_url });
  }
  return { versions, depot: `https://github.com/${GITHUB_REPO}`, erreur: erreur ? messageGithub(erreur) : null };
}
handle('nouveautes:liste', async () => {
  try { return await nouveautes(); } catch (err) { return { versions: [], erreur: messageGithub(err) }; }
});

const toolById = (id) => {
  const tool = OUTILS.find((t) => t.id === id);
  if (!tool) throw new Error(`Outil inconnu : ${id}`);
  return tool;
};

// --- Outils : lancer ---
handle('outils:lancer', async (_event, id) => {
  const tool = toolById(id);
  const installed = await findInstalled(tool, await readUninstallRegistry());
  if (!installed) throw new Error(`${tool.nom} n'est pas installé`);
  // « detached » + unref : l'outil vit sa vie, fermer Atelier ne le ferme pas.
  const child = spawn(installed.exe, [], { cwd: installed.folder, detached: true, stdio: 'ignore' });
  child.on('error', (err) => reportError(`Lancement de ${tool.nom}`, err));
  child.unref();
  log('INFO', `Lancement de ${tool.nom} (${installed.exe})`);
});

handle('outils:ouvrirDossier', async (_event, id) => {
  const tool = toolById(id);
  const installed = await findInstalled(tool, await readUninstallRegistry());
  if (installed) shell.showItemInFolder(installed.exe);
});

// L'outil est-il ouvert ? (avant une mise à jour : l'installeur ne peut pas remplacer un programme
// en cours d'utilisation). « tasklist » liste les programmes ouverts sous Windows.
handle('outils:ouvert', async (_event, id) => {
  if (process.platform !== 'win32') return false;
  const tool = toolById(id);
  const out = await run('tasklist', ['/FI', `IMAGENAME eq ${tool.exe}`, '/NH', '/FO', 'CSV']).catch(() => '');
  return out.toLowerCase().includes(`"${tool.exe.toLowerCase()}"`);
});

// --- Outils : installer ou mettre à jour ---
// 1. On prend dans la dernière Release de l'outil son installeur (<nom>-Setup-<version>.exe) et
//    latest.yml, un petit fichier qui contient l'empreinte (sha512) de l'installeur.
// 2. On télécharge l'installeur dans le dossier temporaire de Windows, en envoyant l'avancement à
//    l'interface, puis on vérifie son empreinte : un fichier abîmé pendant le téléchargement est refusé.
// 3. On le lance :
//    - première installation : l'installeur s'ouvre normalement, tu choisis le dossier ;
//    - mise à jour : en silence (/S), il remplace l'ancienne version au même endroit. Installé pour
//      tous les utilisateurs, l'installeur le voit tout seul et demande les droits d'administrateur
//      (fenêtre de Windows) avant de remplacer Program Files.
// 4. Quand l'installeur a fini, l'interface relit l'état des outils.
const installing = new Set();
const desinstallations = new Set(); // voir « Outils : désinstaller » plus bas

async function download(url, file, onProgress) {
  const res = await net.fetch(url, { headers: { 'User-Agent': 'Atelier' } });
  if (!res.ok) throw new Error(`Téléchargement refusé par GitHub (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  const hash = crypto.createHash('sha512');
  const out = fsSync.createWriteStream(file);
  let received = 0;
  let lastPercent = -1;
  try {
    for await (const chunk of res.body) {
      hash.update(chunk);
      received += chunk.length;
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
      const percent = total ? Math.floor((received / total) * 100) : 0;
      if (percent !== lastPercent) onProgress((lastPercent = percent));
    }
  } finally {
    await new Promise((r) => out.end(r));
  }
  return hash.digest('base64');
}

handle('outils:installer', async (_event, id) => {
  const tool = toolById(id);
  if (installing.has(id) || desinstallations.has(id)) throw new Error(`${tool.nom} est déjà en cours d'installation ou de désinstallation`);
  installing.add(id);
  const progress = (step, percent = null) => sendToWindow('outils:progression', { id, step, percent });
  try {
    const latest = latestRelease(await githubReleases(true), tool.prefixe);
    if (!latest) throw new Error(`Aucune version de ${tool.nom} n'est publiée sur GitHub`);
    const setupName = `${tool.nom}-Setup-${latest.version}.exe`;
    // Une Release lue dans le flux n'a pas la liste de ses fichiers : leurs adresses se devinent
    // (releases/download/<étiquette>/<nom>), et ces téléchargements ne comptent pas dans la limite.
    if (latest.assets.length && !latest.assets.some((a) => a.name === setupName)) throw new Error(`La Release ${latest.tag} ne contient pas ${setupName}`);
    let expected = null;
    const yml = await net.fetch(depotGithub().urlFichier(latest.tag, 'latest.yml'), { headers: { 'User-Agent': 'Atelier' } }).catch(() => null);
    if (yml?.ok) expected = (await yml.text()).match(/^sha512:\s*(\S+)/m)?.[1] || null;

    const folder = path.join(app.getPath('temp'), 'atelier-installeurs');
    await fs.mkdir(folder, { recursive: true });
    const file = path.join(folder, setupName);
    log('INFO', `Téléchargement de ${setupName}`);
    progress('telechargement', 0);
    const actual = await download(depotGithub().urlFichier(latest.tag, setupName), file, (p) => progress('telechargement', p));
    if (expected && actual !== expected) {
      await fs.rm(file, { force: true });
      throw new Error(`L'installeur de ${tool.nom} téléchargé est abîmé (empreinte différente). Réessaie.`);
    }
    if (process.platform !== 'win32') await fs.chmod(file, 0o755); // hors Windows (tests) : le rendre exécutable

    const already = await findInstalled(tool, await readUninstallRegistry());
    progress('installation');
    // Mise à jour : les options que donne aussi electron-updater. --updated : l'installeur et le
    // désinstalleur de l'ancienne version ferment l'outil s'il tourne encore, sans s'arrêter en erreur.
    // /currentuser ou /allusers : on met à jour la copie qu'Atelier a trouvée, même si l'outil est
    // installé deux fois (pour moi et pour tous) ; sinon l'installeur choisit seul.
    const options = already ? ['--updated', '/S', already.pourTous ? '/allusers' : '/currentuser'] : [];
    log('INFO', `Lancement de ${setupName}${already ? ` en silence (mise à jour de ${already.folder}, ${options.join(' ')})` : ''}`);
    const code = await new Promise((resolve, reject) => {
      const child = spawn(file, options, { detached: false, stdio: 'ignore' });
      child.on('error', reject);
      child.on('exit', resolve);
    });
    await fs.rm(file, { force: true }).catch(() => {});
    // Code 0 : installé. Autre chose : annulé (fenêtre fermée) ou échec.
    if (code !== 0) throw new Error(`L'installation de ${tool.nom} a été annulée ou a échoué (code ${code})`);
    log('INFO', `${tool.nom} ${latest.version} installé`);
    return { version: latest.version };
  } finally {
    installing.delete(id);
    progress('fin');
  }
});

// --- Outils : désinstaller ---
// On utilise le désinstalleur de l'outil lui-même, celui que lance « Paramètres › Applications » :
// electron-builder l'inscrit dans le registre (QuietUninstallString = version silencieuse avec /S,
// sinon UninstallString), et le pose dans le dossier de l'outil (« Uninstall <nom>.exe »).
// Ce désinstalleur se recopie dans le dossier temporaire et se relance de là (pour pouvoir effacer son
// propre dossier) : le programme lancé se termine donc tout de suite. On attend plutôt que l'outil ait
// vraiment disparu du disque, au plus 3 minutes. Les réglages de l'outil (%APPDATA%\<nom>) sont gardés,
// comme quand on désinstalle depuis Windows.

// « "C:\…\Uninstall Rune.exe" /currentuser /S » → { exe, args }
function decouperCommande(commande) {
  const m = commande.trim().match(/^"([^"]+)"\s*(.*)$/) || commande.trim().match(/^(\S+)\s*(.*)$/);
  return { exe: m[1], args: m[2] ? m[2].split(/\s+/).filter(Boolean) : [] };
}

// Installé pour tous les utilisateurs : le désinstalleur demande lui-même les droits d'administrateur
// (fenêtre de Windows « Voulez-vous autoriser… »).
function commandeDesinstallation(tool, installed) {
  const entry = installed.entry;
  if (entry?.QuietUninstallString) return decouperCommande(entry.QuietUninstallString);
  if (entry?.UninstallString) {
    const c = decouperCommande(entry.UninstallString);
    if (!c.args.includes('/S')) c.args.push('/S');
    return c;
  }
  const exe = path.join(installed.folder, `Uninstall ${tool.nom}.exe`);
  if (fsSync.existsSync(exe)) return { exe, args: [installed.pourTous ? '/allusers' : '/currentuser', '/S'] };
  return null;
}

handle('outils:desinstaller', async (_event, id) => {
  const tool = toolById(id);
  if (installing.has(id) || desinstallations.has(id)) throw new Error(`${tool.nom} est déjà en cours d'installation ou de désinstallation`);
  const registry = await readUninstallRegistry();
  const installed = await findInstalled(tool, registry);
  if (!installed) throw new Error(`${tool.nom} n'est pas installé`);
  const commande = commandeDesinstallation(tool, installed);
  if (!commande) throw new Error(`Atelier ne trouve pas le désinstalleur de ${tool.nom}. Passe par « Paramètres › Applications » de Windows.`);
  desinstallations.add(id);
  const progress = (step) => sendToWindow('outils:progression', { id, step, percent: null });
  try {
    progress('desinstallation');
    log('INFO', `Désinstallation de ${tool.nom} (${commande.exe} ${commande.args.join(' ')})`);
    const code = await new Promise((resolve, reject) => {
      const child = spawn(commande.exe, commande.args, { detached: false, stdio: 'ignore', windowsHide: true });
      child.on('error', reject);
      child.on('exit', resolve);
    });
    if (code !== 0) throw new Error(`La désinstallation de ${tool.nom} a été annulée ou a échoué (code ${code})`);
    const limite = Date.now() + 3 * 60_000;
    while (await findInstalled(tool, await readUninstallRegistry())) {
      if (Date.now() > limite) throw new Error(`${tool.nom} est toujours là après 3 minutes. Vérifie qu'il est bien fermé, ou passe par « Paramètres › Applications » de Windows.`);
      await new Promise((r) => setTimeout(r, 1000));
    }
    log('INFO', `${tool.nom} désinstallé`);
  } finally {
    desinstallations.delete(id);
    progress('fin');
  }
});

// --- Widget Projets récents ---
// Les dossiers de ton dossier de projets (D:\Projets par défaut), du plus récemment touché au plus
// ancien, avec pour chacun : son type (Vue, Vite, Node, HTML…), sa branche Git, le nombre de fichiers
// modifiés et de commits pas encore poussés. Un clic l'ouvre dans Rune.

async function dossierProjets() {
  const folder = (await readConfig()).dossierProjets;
  return typeof folder === 'string' && folder.trim() ? path.resolve(folder) : null;
}

// Le type d'un projet, d'après son package.json (ou la présence d'un index.html…).
async function typeProjet(folder) {
  const pkg = await readJson(path.join(folder, 'package.json'), null);
  if (pkg) {
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    for (const [dep, label] of [['nuxt', 'Nuxt'], ['vue', 'Vue'], ['react', 'React'], ['svelte', 'Svelte'], ['electron', 'Electron'], ['vite', 'Vite'], ['express', 'Express']]) if (deps[dep]) return label;
    return 'Node';
  }
  if (fsSync.existsSync(path.join(folder, 'composer.json'))) return 'PHP';
  if (fsSync.existsSync(path.join(folder, 'index.html'))) return 'HTML';
  return null;
}

// Projet de code ou projet d'images ? On compte les fichiers du dossier et de ses sous-dossiers
// directs (sans node_modules ni .git) : s'il y a plus d'images (PSD, AI, PNG, SVG…) que de fichiers
// de code, c'est un projet d'images, qui s'ouvre dans Skald. Sinon, dans Rune.
const EXT_IMAGES = new Set(['psd', 'psb', 'ai', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg', 'ico', 'avif', 'tif', 'tiff', 'xcf', 'kra']);
const EXT_CODE = new Set(['js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'vue', 'svelte', 'html', 'htm', 'css', 'scss', 'sass', 'less', 'php', 'py', 'rb', 'go', 'rs', 'java', 'c', 'cpp', 'h', 'cs', 'json', 'md', 'sh', 'bat', 'ps1', 'yml', 'yaml', 'toml', 'sql', 'twig']);
async function categorieProjet(folder) {
  let images = 0, code = 0, vus = 0;
  const compter = (name) => {
    const ext = path.extname(name).slice(1).toLowerCase();
    if (EXT_IMAGES.has(ext)) images++;
    else if (EXT_CODE.has(ext)) code++;
  };
  const entries = await fs.readdir(folder, { withFileTypes: true }).catch(() => []);
  for (const e of entries) {
    if (e.isFile()) compter(e.name);
    else if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules' && vus < 40) {
      vus++;
      for (const sub of await fs.readdir(path.join(folder, e.name), { withFileTypes: true }).catch(() => [])) if (sub.isFile()) compter(sub.name);
    }
  }
  return images > code ? 'images' : 'code';
}

// Branche, fichiers modifiés et commits à pousser / à récupérer. null si ce n'est pas un dépôt git
// (ou si git n'est pas installé).
async function etatGit(folder) {
  if (!fsSync.existsSync(path.join(folder, '.git'))) return null;
  try {
    const opts = { cwd: folder, timeout: 8000 };
    const [branche, status] = await Promise.all([
      run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], opts),
      run('git', ['status', '--porcelain'], opts),
    ]);
    // « 2	1 » : 2 commits sur GitHub pas encore récupérés, 1 commit local pas encore poussé.
    const ecart = await run('git', ['rev-list', '--left-right', '--count', '@{u}...HEAD'], opts).catch(() => null);
    const [aRecuperer, aPousser] = ecart ? ecart.trim().split(/\s+/).map(Number) : [null, null];
    return { branche: branche.trim(), modifies: status.split('\n').filter(Boolean).length, aPousser, aRecuperer };
  } catch {
    return null;
  }
}

// Date de dernière activité : le plus récent entre le dossier, l'index git et le package.json.
async function derniereActivite(folder) {
  let last = 0;
  for (const f of [folder, path.join(folder, '.git', 'index'), path.join(folder, 'package.json'), path.join(folder, 'src')]) {
    const st = await fs.stat(f).catch(() => null);
    if (st && st.mtimeMs > last) last = st.mtimeMs;
  }
  return last;
}

const MAX_PROJETS = 40;
// (Aussi utilisé par le widget Claude, pour lui décrire tes projets.)
async function listeProjets() {
  const racine = await dossierProjets();
  if (!racine || !fsSync.existsSync(racine)) return { racine, existe: false, projets: [], noms: [], memoire: {} };
  const entries = (await fs.readdir(racine, { withFileTypes: true }))
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules');
  const projets = await Promise.all(entries.map(async (e) => {
    const folder = path.join(racine, e.name);
    return { nom: e.name, dossier: folder, activite: await derniereActivite(folder) };
  }));
  projets.sort((a, b) => b.activite - a.activite);
  const garder = projets.slice(0, MAX_PROJETS);
  const { outilsProjets = {} } = await readConfig();
  // Ce que Claude retient sur chaque projet (widget Claude), affiché aussi dans Projets récents.
  const memoire = await readJson(donneesPath('projets-memoire'), {});
  // Type, catégorie et état git en parallèle pour tous les projets gardés.
  await Promise.all(garder.map(async (p) => {
    [p.type, p.categorie, p.git] = await Promise.all([typeProjet(p.dossier), categorieProjet(p.dossier), etatGit(p.dossier)]);
    if (p.categorie === 'images' && !p.type) p.type = 'Images';
    // L'outil qui l'ouvre : ton choix s'il y en a un, sinon Skald pour les images et Rune pour le reste.
    p.outilAuto = p.categorie === 'images' ? 'skald' : 'rune';
    p.outil = outilsProjets[p.nom] || p.outilAuto;
    p.memoire = Array.isArray(memoire[p.nom]) ? memoire[p.nom] : [];
    // Un dossier de jeu de Tafl (il a un jeu.json) : on peut aussi y jouer dans Saga.
    p.jeu = fsSync.existsSync(path.join(p.dossier, 'jeu.json'));
  }));
  return { racine, existe: true, projets: garder, total: projets.length, noms: projets.map((p) => p.nom), memoire };
}
handle('projets:liste', listeProjets);

// Un projet ne peut être ouvert que s'il est bien dans le dossier des projets.
async function projetAutorise(folder) {
  const racine = await dossierProjets();
  const full = path.resolve(String(folder));
  if (!racine || path.dirname(full) !== racine || !fsSync.existsSync(full)) throw new Error(`Ce dossier n'est pas un de tes projets : ${folder}`);
  return full;
}

// Ouvre un projet avec un outil (rune, skald) ou dans l'Explorateur.
handle('projets:ouvrir', async (_event, folder, outil) => {
  const full = await projetAutorise(folder);
  if (outil === 'explorateur') {
    const err = await shell.openPath(full);
    if (err) throw new Error(err);
    return;
  }
  const tool = toolById(outil);
  const installed = await findInstalled(tool, await readUninstallRegistry());
  if (!installed) throw new Error(`${tool.nom} n'est pas installé : installe-le depuis la colonne Outils`);
  // Une version trop ancienne s'ouvrirait, mais sur son dernier dossier et pas sur celui-ci.
  if (tool.ouvreDossier && installed.version && newer(tool.ouvreDossier, installed.version)) {
    throw new Error(`${tool.nom} ${installed.version} ne sait pas encore ouvrir un dossier : mets-le à jour (version ${tool.ouvreDossier} ou plus) depuis la colonne Outils`);
  }
  const child = spawn(installed.exe, [full], { cwd: full, detached: true, stdio: 'ignore' });
  child.on('error', (err) => reportError(`Ouverture dans ${tool.nom}`, err));
  child.unref();
  log('INFO', `Ouverture de ${full} dans ${tool.nom}`);
  await writeJson(path.join(communDir(), 'projet-en-cours.json'), { nom: path.basename(full), dossier: full, outil: tool.id, quand: Date.now() });
});
// Toujours ouvrir ce projet avec cet outil (null : revenir au choix automatique).
handle('projets:choisirOutil', async (_event, nom, outil) => {
  const config = await readConfig();
  const outilsProjets = { ...config.outilsProjets };
  if (outil) outilsProjets[String(nom)] = String(outil);
  else delete outilsProjets[String(nom)];
  await writeJson(configPath(), { ...config, outilsProjets });
});
handle('projets:choisirDossier', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(win, { title: 'Dossier de mes projets', defaultPath: (await dossierProjets()) || os.homedir(), properties: ['openDirectory'] });
  return result.canceled ? null : result.filePaths[0];
});

// --- Widget Claude (voir claude.js) ---
claude.register({ handle, log, dataDir: app.getPath('userData'), readConfig, readJson, notesPath, donneesPath, listeProjets, run, etatOutils: () => etatOutils({ github: false }), version: app.getVersion() });
// « Toujours autoriser » sur une carte du widget : cette famille d'actions ne demande plus
// (Réglages › Sans me demander la permission, pour décocher).
handle('claude:toujours', async (_event, famille) => {
  if (!claude.FAMILLES_TOUJOURS.includes(famille)) throw new Error(`Famille d'actions inconnue : ${famille}`);
  const config = await readConfig();
  await writeJson(configPath(), { ...config, claudeSansDemander: { ...config.claudeSansDemander, [famille]: true } });
});
handle('claude:ouvrirDossier', async () => {
  const err = await shell.openPath(await claude.dossier());
  if (err) throw new Error(err);
});

// --- L'IA locale de Loki (Ollama, voir commun/ollama.js) : installer, télécharger les modèles ---
// Les réglages (modèle choisi, mémoire) sont dans le dossier partagé : tous les outils les lisent.
const ollama = require('./commun/ollama');
ollama.configurer({ commun: communDir() });
const telechargementsIa = new Map(); // nom du modèle -> AbortController
const progresIa = (event, quoi) => (p) => { if (!event.sender.isDestroyed()) event.sender.send('ia:progres', { quoi, ...p }); };
handle('ia:etat', async () => ({ ...(await ollama.etat()), enCours: [...telechargementsIa.keys()] }));
handle('ia:demarrer', async () => ollama.demarrer(log));
handle('ia:installer', async (event) => ollama.installer(progresIa(event, 'ollama'), log));
handle('ia:telecharger', async (event, nom) => {
  if (telechargementsIa.has(nom)) return;
  if (!(await ollama.demarrer(log))) throw new Error('Ollama ne démarre pas : installe-le d\'abord.');
  const arret = new AbortController();
  telechargementsIa.set(nom, arret);
  log('INFO', `Ollama : téléchargement du modèle ${nom}`);
  try { await ollama.telecharger(nom, progresIa(event, nom), arret.signal); } finally { telechargementsIa.delete(nom); }
});
handle('ia:annuler', async (_event, nom) => telechargementsIa.get(nom)?.abort());
handle('ia:supprimer', async (_event, nom) => { await ollama.supprimer(nom); log('INFO', `Ollama : modèle ${nom} supprimé`); });
handle('ia:reglages', async (_event, changements) => {
  const ok = {};
  if (typeof changements?.modele === 'string') ok.modele = changements.modele;
  if (Number.isFinite(changements?.contexte)) ok.contexte = Math.min(65536, Math.max(4096, Math.round(changements.contexte)));
  if (typeof changements?.reflexion === 'boolean') ok.reflexion = changements.reflexion;
  return ollama.changerReglages(ok);
});
handle('ia:liberer', async () => ollama.liberer());
handle('ia:siteOllama', async () => shell.openExternal(ollama.SITE));

// --- Mise à jour d'Atelier lui-même ---
// Même principe que Skald :
// - Installé avec Atelier-Setup.exe (app.isPackaged) : on cherche la Release atelier-vX.Y.Z la plus
//   récente (pas « la dernière Release » du dépôt, qui est celle de Rune), puis electron-updater y
//   télécharge l'installeur décrit par latest.yml, ferme Atelier, l'installe en silence et le relance.
// - Lancé depuis le clone git (npm start) : git pull + npm install, confiés à hub/mettre-a-jour.bat,
//   lancé dans sa propre fenêtre APRÈS la fermeture d'Atelier.
const REPO = path.join(__dirname, '..');
const git = (args) => run('git', args, { cwd: REPO }).then((s) => s.trim());

let autoUpdater = null;
let pendingRelease = null;
function installerUpdater() {
  if (autoUpdater) return autoUpdater;
  ({ autoUpdater } = require('electron-updater'));
  autoUpdater.autoDownload = false; // on télécharge seulement quand tu cliques « Mettre à jour »
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.logger = { info: (m) => log('INFO', `Mise à jour : ${m}`), warn: (m) => log('INFO', `Mise à jour : ${m}`), error: (m) => log('ERREUR', `Mise à jour : ${m}`), debug: () => {} };
  autoUpdater.on('download-progress', (p) => sendToWindow('update:progress', Math.round(p.percent)));
  return autoUpdater;
}

handle('update:check', async () => {
  if (app.isPackaged) {
    let release;
    try {
      release = latestRelease(await githubReleases(), 'atelier-v');
    } catch (err) {
      throw new Error(messageGithub(err));
    }
    if (!release || !newer(release.version, app.getVersion())) return { mode: 'installer', version: app.getVersion(), changes: [] };
    pendingRelease = release;
    const changes = notesToList(release.notes);
    return { mode: 'installer', version: release.version, changes: changes.length ? changes : [`Version ${release.version}`] };
  }
  try {
    await git(['fetch', '--quiet']);
  } catch (err) {
    if (err.code === 'ENOENT' || /ENOENT/.test(err.message)) throw new Error('git est introuvable : installe Git pour Windows pour pouvoir mettre Atelier à jour');
    throw new Error(`Impossible de contacter GitHub : ${err.message}`);
  }
  const branch = await git(['rev-parse', '--abbrev-ref', 'HEAD']);
  const upstream = await git(['rev-parse', '--abbrev-ref', '@{u}']).catch(() => null);
  if (!upstream) throw new Error(`La branche « ${branch} » n'est reliée à aucune branche GitHub`);
  // Seulement ce qui touche Atelier (hub/).
  const changes = await git(['log', '--format=%s', 'HEAD..@{u}', '--', 'hub']);
  return { mode: 'git', branch, changes: changes ? changes.split('\n') : [] };
});

handle('update:install', async () => {
  log('INFO', 'Mise à jour d\'Atelier lancée depuis le bouton');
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
const TITLE_BAR_WIDGET = { ...TITLE_BAR, height: 34 };

// Flou de Windows 11 ("acrylic"), à partir de Windows 11 22H2 (build 22621), comme dans Rune et Skald.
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
  // Les fenêtres des widgets détachés suivent.
  for (const w of fenetresWidgets.values()) {
    if (w.isDestroyed()) continue;
    if (win.blurCapable) {
      w.setBackgroundMaterial(useBlur ? 'acrylic' : 'none');
      w.setBackgroundColor(useBlur ? '#00000000' : '#101014');
    }
    if (process.platform !== 'darwin') w.setTitleBarOverlay({ ...TITLE_BAR_WIDGET, color: useBlur ? '#00000000' : '#101014' });
  }
  win.blurActif = useBlur;
  return { blur: useBlur, needsRestart: wanted && !win.blurCapable };
});
handle('window:blurSupported', async () => blurSupported());

// --- Taille et place de la fenêtre, retrouvées d'une session à l'autre (fenetre.json) ---
// { x, y, width, height, maximized }. x, y, width, height : la fenêtre « normale », même quand elle
// est agrandie (pour qu'un clic sur « Restaurer » la remette à sa taille d'avant).
const fenetrePath = () => path.join(app.getPath('userData'), 'fenetre.json');
const FENETRE_DEFAUT = { width: 1400, height: 860 };

function lireFenetre() {
  let f;
  try {
    f = JSON.parse(fsSync.readFileSync(fenetrePath(), 'utf8'));
  } catch {
    return FENETRE_DEFAUT;
  }
  const nombre = (n) => Number.isFinite(n);
  if (!nombre(f.width) || !nombre(f.height)) return FENETRE_DEFAUT;
  const bounds = { width: Math.max(820, Math.round(f.width)), height: Math.max(520, Math.round(f.height)) };
  // La place n'est reprise que si la fenêtre reste visible sur un écran branché
  // (sinon, après avoir débranché un écran, elle s'ouvrirait hors de vue).
  if (nombre(f.x) && nombre(f.y)) {
    const zone = { x: Math.round(f.x), y: Math.round(f.y), ...bounds };
    if (surUnEcran(zone)) Object.assign(bounds, { x: zone.x, y: zone.y });
  }
  return { ...bounds, maximized: Boolean(f.maximized) };
}

// La zone reste-t-elle visible sur un écran branché ?
function surUnEcran(zone) {
  return screen.getAllDisplays().some(({ workArea: w }) => {
    const largeur = Math.min(zone.x + zone.width, w.x + w.width) - Math.max(zone.x, w.x);
    const hauteur = Math.min(zone.y + zone.height, w.y + w.height) - Math.max(zone.y, w.y);
    return largeur >= 100 && hauteur >= 40;
  });
}

// --- Widgets détachés (renderer/disposition.js) ---
// L'interface ouvre une fenêtre vide (window.open) nommée « widget-<clé> » et y déplace le widget :
// son code continue de tourner dans la fenêtre d'Atelier. Ici, on donne à cette fenêtre le même habit
// que celle d'Atelier (verre, barre de titre de Windows), sa taille et sa place d'avant.
const fenetresWidgets = new Map(); // nom -> BrowserWindow
const preparations = new Map();    // nom -> { x, y, width, height, titre }
handle('widget:preparer', async (_event, nom, options) => {
  if (!/^widget-[\w-]+$/.test(String(nom))) throw new Error('Nom de fenêtre invalide');
  preparations.set(nom, options || {});
});
handle('widget:devant', async (_event, nom, oui) => fenetresWidgets.get(nom)?.setAlwaysOnTop(Boolean(oui), 'floating'));

function optionsFenetreWidget(parent, nom) {
  const o = preparations.get(nom) || {};
  preparations.delete(nom);
  const nombre = (n) => Number.isFinite(n);
  const bornes = { width: Math.max(280, Math.round(nombre(o.width) ? o.width : 520)), height: Math.max(180, Math.round(nombre(o.height) ? o.height : 420)) };
  if (nombre(o.x) && nombre(o.y) && surUnEcran({ x: o.x, y: o.y, ...bornes })) Object.assign(bornes, { x: Math.round(o.x), y: Math.round(o.y) });
  const blur = Boolean(parent.blurActif ?? parent.blurCapable);
  return {
    ...bornes,
    minWidth: 280,
    minHeight: 180,
    title: String(o.titre || 'Atelier'),
    backgroundColor: blur ? '#00000000' : '#101014',
    ...(parent.blurCapable ? { backgroundMaterial: blur ? 'acrylic' : 'none' } : {}),
    ...(fsSync.existsSync(WINDOW_ICON) ? { icon: WINDOW_ICON } : {}),
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 10, y: 10 } } : { titleBarOverlay: { ...TITLE_BAR_WIDGET, color: blur ? '#00000000' : '#101014' } }),
    autoHideMenuBar: true,
  };
}

function brancherFenetreWidget(parent, child, nom) {
  fenetresWidgets.set(nom, child);
  child.setMenu(null);
  child.on('closed', () => { if (fenetresWidgets.get(nom) === child) fenetresWidgets.delete(nom); });
  child.on('focus', () => child.flashFrame(false));
  // Clic droit dans une zone de texte : le menu est dessiné par l'interface, dans cette fenêtre.
  child.webContents.on('context-menu', (_event, params) => {
    if (!params.isEditable) return;
    parent.webContents.send('menu:edition', {
      x: params.x,
      y: params.y,
      mot: params.misspelledWord,
      suggestions: params.dictionarySuggestions || [],
      selection: Boolean(params.selectionText),
      peutCouper: params.editFlags.canCut,
      peutCopier: params.editFlags.canCopy,
      peutColler: params.editFlags.canPaste,
      fenetre: nom,
    });
  });
  child.webContents.on('will-navigate', (event) => event.preventDefault());
  child.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  child.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F12') {
      event.preventDefault();
      parent.webContents.toggleDevTools();
    } else if (input.type === 'keyDown' && input.control && !input.alt && !input.shift && input.key.toLowerCase() === 'r') {
      event.preventDefault(); // recharger une fenêtre détachée la viderait : on recharge Atelier
      parent.webContents.reload();
    }
  });
}

function retenirFenetre(win) {
  let minuteur = null;
  const ecrire = () => {
    if (win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
    const etat = { ...win.getNormalBounds(), maximized: win.isMaximized() };
    try {
      fsSync.writeFileSync(fenetrePath(), JSON.stringify(etat, null, 2));
    } catch (err) {
      log('ERREUR', `Taille de la fenêtre non enregistrée : ${err.message}`);
    }
  };
  // Pendant un déplacement, on attend la fin du mouvement ; à la fermeture, on écrit tout de suite.
  const bientot = () => { clearTimeout(minuteur); minuteur = setTimeout(ecrire, 500); };
  for (const evenement of ['resize', 'move', 'maximize', 'unmaximize']) win.on(evenement, bientot);
  win.on('close', () => { clearTimeout(minuteur); ecrire(); });
}
// Un minuteur a sonné : l'icône d'Atelier clignote dans la barre des tâches jusqu'à ce que tu y reviennes.
handle('window:attention', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  // Pas si tu es déjà dans une fenêtre d'Atelier (ou d'un de ses widgets détachés).
  if (!BrowserWindow.getAllWindows().some((w) => w.isFocused())) win.flashFrame(true);
});

const WINDOW_ICON = path.join(__dirname, 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png');

function createWindow(config) {
  const blur = wantsBlur(config);
  const { maximized, ...bounds } = lireFenetre();
  const win = new BrowserWindow({
    ...bounds,
    show: false,
    minWidth: 820,
    minHeight: 520,
    backgroundColor: blur ? '#00000000' : '#101014',
    ...(blur ? { backgroundMaterial: 'acrylic' } : {}),
    title: 'Atelier',
    ...(fsSync.existsSync(WINDOW_ICON) ? { icon: WINDOW_ICON } : {}),
    // Pas de barre de titre système : celle de l'interface la remplace,
    // et Windows y dessine ses boutons réduire / agrandir / fermer.
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 12, y: 13 } } : { titleBarOverlay: { ...TITLE_BAR, color: blur ? '#00000000' : '#101014' } }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // Les widgets détachés sont dessinés par cette page : elle doit continuer de tourner
      // normalement quand la fenêtre d'Atelier est réduite ou cachée.
      backgroundThrottling: false,
    },
  });
  win.blurCapable = blur;
  // Agrandie à la dernière fermeture : elle se rouvre agrandie (sur l'écran où elle était).
  if (maximized) win.maximize();
  win.show();
  retenirFenetre(win);
  win.on('focus', () => win.flashFrame(false));
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // Clic droit dans une zone de texte : le menu (corrections d'orthographe, couper, copier, coller)
  // est dessiné par l'interface, avec le même style que les autres menus d'Atelier.
  win.webContents.on('context-menu', (_event, params) => {
    if (!params.isEditable) return;
    win.webContents.send('menu:edition', {
      x: params.x,
      y: params.y,
      mot: params.misspelledWord,
      suggestions: params.dictionarySuggestions || [],
      selection: Boolean(params.selectionText),
      peutCouper: params.editFlags.canCut,
      peutCopier: params.editFlags.canCopy,
      peutColler: params.editFlags.canPaste,
    });
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== win.webContents.getURL()) event.preventDefault();
  });
  // Un lien dans une note s'ouvre dans le navigateur, pas dans Atelier.
  // Une fenêtre vide nommée « widget-… » : un widget qu'on détache (voir plus haut).
  win.webContents.setWindowOpenHandler(({ url, frameName }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    else if (url === 'about:blank' && /^widget-[\w-]+$/.test(frameName)) {
      return { action: 'allow', overrideBrowserWindowOptions: optionsFenetreWidget(win, frameName) };
    }
    return { action: 'deny' };
  });
  win.webContents.on('did-create-window', (child, { frameName }) => brancherFenetreWidget(win, child, frameName));
  win.webContents.on('before-input-event', (event, input) => {
    // F12 = outils de développement, Ctrl+R = recharger l'interface (comme dans Rune et Skald).
    if (input.type === 'keyDown' && input.key === 'F12') {
      event.preventDefault();
      win.webContents.toggleDevTools();
    } else if (input.type === 'keyDown' && input.control && !input.alt && !input.shift && input.key.toLowerCase() === 'r') {
      event.preventDefault();
      win.webContents.reload();
    }
  });
  return win;
}

// Une seule fenêtre Atelier : relancer Atelier remet simplement la fenêtre au premier plan.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const win = fenetrePrincipale();
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  app.whenReady().then(async () => {
    const config = await readConfig();
    log('INFO', `Démarrage d'Atelier ${app.getVersion()}`);
    Menu.setApplicationMenu(null);
    appliquerOrthographe(config);
    // Avant la fenêtre : la mémoire des projets doit être à sa nouvelle place quand le widget la lit.
    await preparerCommun().catch((err) => reportError('Dossier partagé', err));
    principale = createWindow(config);
    demarrerSurveillance();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => { claude.stop(); terminal.toutFermer(); });
}
