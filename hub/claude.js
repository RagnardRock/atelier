// Widget Claude : on fait tourner Claude Code (la commande `claude` installée sur ton PC, avec ton
// compte Claude habituel) en arrière-plan, exactement comme le panneau Claude de Rune (ide/claude.js).
//
// Claude Code est lancé en mode "headless" : il lit et écrit des messages JSON, un par ligne
// (stream-json). Atelier lui envoie tes messages, il renvoie sa réponse au fil de l'eau.
//
// Ce qui change par rapport à Rune :
// - Il travaille dans %APPDATA%\atelier-hub\claude. Avant chacun de tes messages, Atelier y écrit
//   tes notes (notes.md), ton calendrier (calendrier.md), l'état de tes projets récents avec leurs
//   derniers commits (projets.md) et Atelier lui-même (atelier.md : ses outils, installés ou non, leurs
//   versions, et ses widgets). Claude les lit avec son outil Read. atelier.md est construit à partir de
//   hub/outils.js : un nouvel outil ajouté là est connu de Loki sans rien changer ici.
// - Ses seuls outils « fichiers » sont ceux de lecture (Read, Glob, Grep) : il ne peut ni modifier
//   un fichier ni lancer une commande.
// - Il peut aussi lire les fichiers de ton dossier de projets (--add-dir), si le réglage est coché.
// - Ses actions dans Atelier (ajouter une note, un évènement, lancer un minuteur, ouvrir un projet…)
//   passent par un petit serveur MCP, mcp-atelier.js, le seul qu'il voit (--strict-mcp-config).
//   Avant chaque action, Claude Code demande la permission : le widget t'affiche une carte
//   Autoriser / Refuser / Toujours autoriser. « Toujours » vaut pour toute la famille d'actions
//   (notes, calendrier, minuteurs, projets, installation…) et se change dans les réglages d'Atelier.
//   Les actions qui ne changent rien (calculer, chercher les mises à jour) ne demandent pas.
//   Toute autre demande de permission est refusée d'office.
// Le presse-papiers n'est jamais donné à Claude (il peut contenir un mot de passe).
//
// L'IA locale (commun/loki-local.js, Ollama) : comme dans les outils, Loki peut répondre avec un
// modèle qui tourne sur le PC (config.lokiMoteur : auto, claude ou local ; Réglages › IA locale).
// En local, les quatre fichiers de contexte sont donnés d'office au modèle (il a moins de mémoire
// et s'en sort mieux sans devoir les lire), avec les mêmes actions et les mêmes cartes.

const { spawn, execFile } = require('node:child_process');
const crypto = require('node:crypto');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const OUTILS = require('./outils');
const ollama = require('./commun/ollama');
const lokiLocal = require('./commun/loki-local');
const { OUTILS: ACTIONS_ATELIER } = require('./mcp-atelier');

let proc = null;          // processus Claude Code en cours
let sender = null;        // webContents de la fenêtre d'Atelier
let buffer = '';          // morceau de ligne pas encore complet
let nextRequestId = 1;
let lastSessionId = null; // pour reprendre la conversation (après un arrêt, ou au redémarrage d'Atelier)
let procOptions = '';     // réglages avec lesquels il a été lancé : s'ils changent, on le relance
let lireConfig = null;     // readConfig de main.js
// Reprise d'une conversation que Claude Code a oubliée (il efface les plus anciennes, par défaut au
// bout de 30 jours) : on relance sans --resume et on renvoie le message en attente.
let lancement = null;      // options du dernier lancement
let initRecu = false;      // Claude Code a démarré la conversation
let messageEnAttente = null;
const PREFIXE_ACTIONS = 'mcp__atelier__'; // nom des outils du serveur MCP d'Atelier vus par Claude Code
// Les familles d'actions : chacune peut être autorisée une fois pour toutes (config.claudeSansDemander).
const FAMILLES = {
  ajouter_note: 'notes', modifier_note: 'notes', supprimer_note: 'notes',
  ajouter_evenement: 'calendrier', modifier_evenement: 'calendrier', supprimer_evenement: 'calendrier',
  lancer_minuteur: 'minuteurs',
  ouvrir_projet: 'projets', lancer_outil: 'projets',
  retenir_projet: 'memoire', oublier_projet: 'memoire',
  installer_outil: 'installation', desinstaller_outil: 'installation',
  calculer: 'lecture', verifier_mises_a_jour: 'lecture',
  // Le terminal : lancer une commande demande TOUJOURS ton accord (jamais « toujours autoriser ») ;
  // lire ce qu'il affiche peut être autorisé pour toujours.
  terminal_executer: 'terminal', terminal_lire: 'terminalLire',
};
// Celles qu'on peut autoriser pour toujours (la famille « lecture » est toujours autorisée : rien ne change).
const FAMILLES_TOUJOURS = ['notes', 'calendrier', 'minuteurs', 'projets', 'memoire', 'installation', 'terminalLire'];
const actionsActives = (config) => config.claudeActions !== false;

function envoyerAuWidget(event) {
  if (sender && !sender.isDestroyed()) sender.send('claude:event', event);
}

// Le moteur de la conversation en cours (voir commun/claude.js : même logique).
let moteurActif = null;   // 'claude' ou 'local'
let claudeIndispo = null; // { jusqua, raison }
let tourAuto = null;      // { texte } : le message envoyé à Claude en « auto »
let basculer = null;      // (raison) => passe en local avec ce message
let session = null;       // la conversation locale
const permissionsLocales = new Map();

function emit(event) {
  if (tourAuto && basculer) {
    const raison = lokiLocal.echecClaude(event);
    if (raison) return basculer(raison);
    if (event.kind === 'result' || event.kind === 'exit' || event.kind === 'error') tourAuto = null;
  }
  envoyerAuWidget(event);
}

function write(message) {
  if (proc && proc.stdin.writable) proc.stdin.write(`${JSON.stringify(message)}\n`);
}

// Sous Windows, on cherche nous-mêmes le vrai programme (claude.exe, ou claude.cmd installé par
// npm) dans le PATH, comme dans Rune : sinon Windows chercherait d'abord dans le dossier courant.
const WINDOWS_EXTENSIONS = ['.exe', '.cmd', '.bat'];

function findWindowsCommand(command) {
  const candidates = (base) => (WINDOWS_EXTENSIONS.includes(path.extname(base).toLowerCase())
    ? [base]
    : WINDOWS_EXTENSIONS.map((ext) => base + ext));
  if (path.isAbsolute(command) || /[\\/]/.test(command)) {
    return candidates(path.resolve(command)).find((f) => fs.existsSync(f)) || null;
  }
  const dirs = (process.env.PATH || '').split(';').filter(Boolean);
  // Emplacements habituels de Claude Code, au cas où ils ne seraient pas dans le PATH.
  if (process.env.USERPROFILE) dirs.push(path.join(process.env.USERPROFILE, '.local', 'bin'));
  if (process.env.APPDATA) dirs.push(path.join(process.env.APPDATA, 'npm'));
  for (const dir of dirs) {
    const found = candidates(path.join(dir.replace(/"/g, ''), command)).find((f) => fs.existsSync(f));
    if (found) return found;
  }
  return null;
}

function spawnClaude(command, args, cwd) {
  const env = { ...process.env };
  delete env.CLAUDECODE; // si Atelier a été lancé depuis Claude Code, ce ne doit pas être vu comme imbriqué
  if (process.platform === 'win32') {
    const file = findWindowsCommand(command);
    if (!file) {
      const err = new Error(`commande introuvable : ${command}`);
      err.code = 'ENOENT';
      throw err;
    }
    // Un .exe se lance directement. Un .cmd ou .bat (installation npm) a besoin de cmd.exe, qui
    // coupe les arguments aux espaces : ceux qui en contiennent (un dossier) sont mis entre guillemets.
    if (path.extname(file).toLowerCase() === '.exe') return spawn(file, args, { cwd, env, windowsHide: true });
    const quoted = args.map((a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '')}"` : a));
    return spawn(`"${file}"`, quoted, { cwd, env, shell: true, windowsHide: true });
  }
  return spawn(command, args, { cwd, env });
}

function start(options) {
  const { command, model, cwd, addDir, mcpConfig, log } = options;
  lancement = options;
  initRecu = false;
  const reprise = Boolean(lastSessionId);
  const args = [
    '-p',
    '--input-format', 'stream-json',
    '--output-format', 'stream-json',
    '--verbose',                      // obligatoire avec stream-json
    '--include-partial-messages',     // le texte arrive mot par mot
    '--permission-prompt-tool=stdio', // les demandes de permission passent par Atelier (qui les refuse)
    '--tools', 'Read,Glob,Grep',      // lecture seule
    '--strict-mcp-config',            // aucun serveur MCP
  ];
  if (model) args.push('--model', model);
  if (addDir) args.push('--add-dir', addDir);
  if (mcpConfig) args.push('--mcp-config', mcpConfig);
  if (lastSessionId) args.push('--resume', lastSessionId);

  log('INFO', `Claude : lancement de « ${command} » dans ${cwd}${lastSessionId ? ' (reprise de la conversation)' : ''}`);
  try {
    proc = spawnClaude(command, args, cwd);
  } catch (err) {
    log('ERREUR', `Claude : ${err.message}`);
    emit({ kind: 'error', notInstalled: err.code === 'ENOENT', message: err.message });
    return false;
  }
  buffer = '';
  const current = proc;
  let stderr = '';

  current.stdout.setEncoding('utf8');
  current.stdout.on('data', (chunk) => {
    if (proc !== current) return;
    buffer += chunk;
    let i;
    while ((i = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, i).trim();
      buffer = buffer.slice(i + 1);
      if (!line) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        stderr = (stderr + line).slice(-2000); // ligne qui n'est pas du JSON (avertissement…) : gardée pour le journal
        continue;
      }
      handleMessage(message, log);
    }
  });
  current.stderr.setEncoding('utf8');
  current.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-2000); });
  current.on('error', (err) => {
    log('ERREUR', `Claude : ${err.message}`);
    emit({ kind: 'error', notInstalled: err.code === 'ENOENT', message: err.message });
  });
  current.on('exit', (code) => {
    if (proc !== current) return; // arrêté exprès (nouvelle conversation, réglages changés)
    proc = null;
    if (reprise && !initRecu && /no conversation found/i.test(stderr)) {
      log('INFO', `Claude : conversation ${lastSessionId} introuvable, nouvelle conversation`);
      lastSessionId = null;
      emit({ kind: 'oubliee' });
      if (start(lancement) && messageEnAttente) write(messageEnAttente);
      return;
    }
    // Sous Windows, une commande introuvable ne déclenche pas "error" mais un code 1 du shell.
    const notFound = process.platform === 'win32' && /n.est pas reconnu|is not recognized/i.test(stderr);
    if (code !== 0 && code !== null) log('ERREUR', `Claude s'est arrêté (code ${code}) : ${stderr.trim()}`);
    emit({ kind: 'exit', code, notInstalled: notFound, stderr: stderr.trim() });
  });

  // Première chose attendue par Claude Code : la "poignée de main" du protocole.
  write({ type: 'control_request', request_id: `init-${nextRequestId++}`, request: { subtype: 'initialize' } });
  return true;
}

// Traduit les messages de Claude Code en événements simples pour l'interface.
function handleMessage(m, log) {
  if (m.type === 'system' && m.subtype === 'init') {
    lastSessionId = m.session_id;
    initRecu = true;
    messageEnAttente = null;
    return emit({ kind: 'init', model: m.model, sessionId: m.session_id });
  }
  if (m.type === 'stream_event') {
    const e = m.event;
    if (m.parent_tool_use_id) return;
    if (e.type === 'content_block_delta' && e.delta.type === 'text_delta') return emit({ kind: 'text', text: e.delta.text });
    return;
  }
  if (m.type === 'assistant' && !m.parent_tool_use_id) {
    for (const block of m.message.content || []) {
      if (block.type === 'tool_use') emit({ kind: 'tool', id: block.id, name: block.name, input: block.input });
    }
    return;
  }
  if (m.type === 'user' && Array.isArray(m.message?.content)) {
    for (const block of m.message.content) {
      if (block.type === 'tool_result') emit({ kind: 'tool-result', id: block.tool_use_id, isError: Boolean(block.is_error) });
    }
    return;
  }
  // Demande de permission.
  if (m.type === 'control_request' && m.request?.subtype === 'can_use_tool') {
    const { tool_name: nom, tool_use_id: toolUseId, input } = m.request;
    const action = nom.startsWith(PREFIXE_ACTIONS) ? nom.slice(PREFIXE_ACTIONS.length) : null;
    const famille = FAMILLES[action];
    // Pas une action d'Atelier (modifier un fichier, lancer une commande…) : refusée sans te déranger.
    if (!famille) {
      repondrePermission(m.request_id, toolUseId, false, input);
      log('INFO', `Claude : permission refusée pour ${nom}`);
      return emit({ kind: 'denied', toolName: nom, input });
    }
    // Une action d'Atelier : autorisée d'office si sa famille est en « sans demander »,
    // sinon la carte Autoriser / Refuser du widget.
    lireConfig().then((config) => {
      if (!actionsActives(config)) return repondrePermission(m.request_id, toolUseId, false, input);
      if (famille === 'lecture') return repondrePermission(m.request_id, toolUseId, true, input);
      if (config.claudeSansDemander?.[famille]) return repondrePermission(m.request_id, toolUseId, true, input);
      emit({ kind: 'permission', requestId: m.request_id, toolUseId, action, famille, input });
    });
    return;
  }
  if (m.type === 'result') {
    return emit({ kind: 'result', isError: Boolean(m.is_error) || m.subtype !== 'success', text: m.result, sessionId: m.session_id });
  }
}

function repondrePermission(requestId, toolUseId, autoriser, input) {
  const response = autoriser
    ? { behavior: 'allow', updatedInput: input, toolUseID: toolUseId }
    : { behavior: 'deny', message: 'Refusé : dans Atelier, Loki peut lire, et agir seulement avec les actions d\'Atelier autorisées par l\'utilisateur.', toolUseID: toolUseId };
  write({ type: 'control_response', response: { subtype: 'success', request_id: requestId, response } });
}

// --- Canal entre le serveur MCP (mcp-atelier.js) et Atelier ---
// Un « named pipe » de Windows (un fichier socket ailleurs), ouvert seulement sur ce PC, avec un nom
// et un jeton tirés au hasard à chaque démarrage d'Atelier. Chaque action reçue est confiée à
// l'interface (les widgets), qui renvoie le résultat.
let canal = null;              // { chemin, jeton }
const enAttente = new Map();   // id d'action -> resolve

function ouvrirCanal(log) {
  if (canal) return Promise.resolve(canal);
  const nom = `atelier-claude-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  const chemin = process.platform === 'win32' ? `\\\\.\\pipe\\${nom}` : path.join(os.tmpdir(), `${nom}.sock`);
  const jeton = crypto.randomBytes(24).toString('hex');
  const serveur = net.createServer((socket) => {
    let recu = '';
    socket.setEncoding('utf8');
    socket.on('error', () => {});
    socket.on('data', async (chunk) => {
      recu += chunk;
      const i = recu.indexOf('\n');
      if (i < 0) return;
      let demande;
      try { demande = JSON.parse(recu.slice(0, i)); } catch { return socket.end(); }
      // Comparaison à durée constante : on ne laisse pas deviner le jeton.
      const ok = typeof demande.jeton === 'string' && demande.jeton.length === jeton.length
        && crypto.timingSafeEqual(Buffer.from(demande.jeton), Buffer.from(jeton));
      if (!ok) return socket.end(`${JSON.stringify({ erreur: 'Jeton refusé' })}\n`);
      const reponse = await executerAction(demande.outil, demande.args || {}, log);
      socket.end(`${JSON.stringify(reponse)}\n`);
    });
  });
  return new Promise((resolve, reject) => {
    serveur.once('error', reject);
    serveur.listen(chemin, () => {
      canal = { chemin, jeton };
      resolve(canal);
    });
  });
}

function executerAction(outil, args, log) {
  if (!sender || sender.isDestroyed()) return Promise.resolve({ erreur: 'La fenêtre d\'Atelier est fermée' });
  const id = crypto.randomUUID();
  log('INFO', `Claude : action ${outil} ${JSON.stringify(args).slice(0, 200)}`);
  return new Promise((resolve) => {
    const delai = setTimeout(() => { enAttente.delete(id); resolve({ erreur: 'Atelier n\'a pas répondu à temps' }); }, 60_000);
    enAttente.set(id, (r) => { clearTimeout(delai); enAttente.delete(id); resolve(r); });
    sender.send('claude:action', { id, outil, args });
  });
}

// Le fichier qui dit à Claude Code comment lancer le serveur MCP d'Atelier : avec Electron lui-même,
// en mode Node. Dans Atelier installé, le script est hors de l'archive app.asar (build › asarUnpack).
async function ecrireConfigMcp(cwd, log) {
  const { chemin, jeton } = await ouvrirCanal(log);
  const script = path.join(__dirname, 'mcp-atelier.js').replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
  const config = {
    mcpServers: {
      atelier: {
        command: process.execPath,
        args: [script],
        env: { ELECTRON_RUN_AS_NODE: '1', ATELIER_CANAL: chemin, ATELIER_JETON: jeton },
      },
    },
  };
  const fichier = path.join(cwd, 'mcp.json');
  await fsp.writeFile(fichier, JSON.stringify(config, null, 2), 'utf8');
  return fichier;
}

function stop() {
  session?.arreter();
  if (!proc) return;
  const current = proc;
  proc = null;
  if (process.platform === 'win32') {
    // Avec le shell, kill() n'arrêterait que cmd.exe : taskkill arrête aussi Claude Code.
    execFile('taskkill', ['/pid', String(current.pid), '/T', '/F'], () => {});
  } else {
    current.kill();
  }
}

// --- Fichiers de contexte ---
// Écrits en Markdown, lisibles par toi aussi (bouton « Ouvrir le dossier » du widget).

const jour = (d) => new Date(d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const dateHeure = (ms) => new Date(ms).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });

function notesMd(notes) {
  const triees = [...notes].sort((a, b) => (b.epinglee - a.epinglee) || (b.modifiee - a.modifiee));
  const lignes = [`# Notes (${notes.length})`, '', 'Écrites dans le widget Notes d\'Atelier. La première ligne de chaque note est son titre.', ''];
  for (const n of triees) {
    const titre = n.texte.split('\n').find((l) => l.trim())?.trim().replace(/^#+\s*/, '') || 'Sans titre';
    lignes.push('---', '', `## ${titre}`, '', `_id : ${n.id} · ${n.epinglee ? 'épinglée · ' : ''}modifiée le ${dateHeure(n.modifiee)}_`, '', n.texte.trim(), '');
  }
  if (!notes.length) lignes.push('(aucune note pour l\'instant)');
  return lignes.join('\n');
}

function calendrierMd(evenements, maintenant) {
  const auj = new Date(maintenant);
  const cleAuj = `${auj.getFullYear()}-${String(auj.getMonth() + 1).padStart(2, '0')}-${String(auj.getDate()).padStart(2, '0')}`;
  const tries = [...evenements].sort((a, b) => (a.date + (a.heure || '')).localeCompare(b.date + (b.heure || '')));
  const ligne = (e) => `- ${e.date}${e.heure ? ` ${e.heure}` : ' (journée)'} : ${e.titre}${e.note ? ` (note : ${e.note.replace(/\n/g, ' ')})` : ''} [id : ${e.id}]`;
  const passes = tries.filter((e) => e.date < cleAuj);
  const lignes = [
    '# Calendrier',
    '',
    `Aujourd'hui : ${jour(maintenant)} (${cleAuj}). Dates au format AAAA-MM-JJ, heures locales.`,
    '',
    '## Aujourd\'hui et à venir',
    '',
    ...(tries.filter((e) => e.date >= cleAuj).map(ligne)),
    '',
    '## Passés (les 30 plus récents)',
    '',
    ...(passes.length ? passes.slice(-30).map(ligne) : ['(aucun)']),
  ];
  if (!evenements.length) lignes.push('', '(aucun évènement)');
  return lignes.join('\n');
}

// Pour chaque projet : son état Git et ce qui a bougé ces 30 derniers jours (commits de toutes les
// branches, fichiers modifiés pas encore commités).
async function detailsGit(folder, run) {
  if (!fs.existsSync(path.join(folder, '.git'))) return null;
  const opts = { cwd: folder, timeout: 8000 };
  const [commits, status] = await Promise.all([
    run('git', ['log', '--all', '--no-merges', '--since=30.days', '-n', '12', '--date=format:%Y-%m-%d %H:%M', '--format=%ad%x09%D%x09%s'], opts).catch(() => ''),
    run('git', ['status', '--porcelain'], opts).catch(() => ''),
  ]);
  return {
    commits: commits.split('\n').filter(Boolean).map((l) => {
      const [date, refs, ...sujet] = l.split('\t');
      return { date, refs, sujet: sujet.join('\t') };
    }),
    fichiers: status.split('\n').filter(Boolean).map((l) => l.slice(3).trim()),
  };
}

async function projetsMd(liste, run) {
  if (!liste.existe) return `# Projets\n\nLe dossier des projets (${liste.racine || 'aucun'}) n'existe pas.`;
  const details = await Promise.all(liste.projets.map((p) => detailsGit(p.dossier, run)));
  const lignes = [
    '# Projets',
    '',
    `Dossier des projets : ${liste.racine}. Du plus récemment touché au plus ancien (${liste.projets.length} sur ${liste.total}).`,
    'Pour chaque projet : type, outil d\'Atelier qui l\'ouvre (voir atelier.md), dernière activité,',
    'état Git (branche, fichiers modifiés pas encore commités, commits pas encore poussés / à récupérer)',
    'et les commits des 30 derniers jours, toutes branches confondues.',
    '« Mémoire » : ce que tu as retenu toi-même sur le projet (actions retenir_projet / oublier_projet),',
    'gardé d\'une conversation à l\'autre. L\'utilisateur peut aussi le modifier dans le widget Projets récents.',
    '',
  ];
  const memoireMd = (infos) => {
    if (!infos?.length) return;
    lignes.push('- Mémoire :');
    for (const m of infos) lignes.push(`  - ${m.texte.replace(/\n/g, ' ')} [id : ${m.id}, ${new Date(m.quand).toLocaleDateString('fr-FR')}]`);
  };
  liste.projets.forEach((p, i) => {
    const d = details[i];
    lignes.push(`## ${p.nom}`, '');
    lignes.push(`- Dossier : ${p.dossier}`);
    lignes.push(`- Type : ${p.type || 'inconnu'} · s'ouvre dans ${p.outil === 'explorateur' ? 'l\'Explorateur' : OUTILS.find((o) => o.id === p.outil)?.nom || 'Rune'}`);
    lignes.push(`- Dernière activité : ${p.activite ? dateHeure(p.activite) : 'inconnue'}`);
    if (p.git) {
      lignes.push(`- Git : branche ${p.git.branche}, ${p.git.modifies} fichier(s) modifié(s) non commité(s)`
        + `${p.git.aPousser ? `, ${p.git.aPousser} commit(s) à pousser` : ''}${p.git.aRecuperer ? `, ${p.git.aRecuperer} commit(s) à récupérer` : ''}`
        + `${p.git.aPousser === null ? ' (branche pas reliée à GitHub)' : ''}`);
    } else {
      lignes.push('- Pas un dépôt Git');
    }
    if (d?.fichiers.length) lignes.push(`- Fichiers modifiés : ${d.fichiers.slice(0, 15).join(', ')}${d.fichiers.length > 15 ? `, et ${d.fichiers.length - 15} autres` : ''}`);
    if (d?.commits.length) {
      lignes.push('- Commits des 30 derniers jours :');
      for (const c of d.commits) lignes.push(`  - ${c.date}${c.refs ? ` [${c.refs}]` : ''} : ${c.sujet}`);
    } else if (d) {
      lignes.push('- Aucun commit ces 30 derniers jours');
    }
    memoireMd(p.memoire);
    lignes.push('');
  });
  // Projets plus anciens (hors des plus récents) dont tu as retenu quelque chose.
  const affiches = new Set(liste.projets.map((p) => p.nom));
  const autres = Object.entries(liste.memoire || {}).filter(([nom, infos]) => !affiches.has(nom) && infos?.length);
  if (autres.length) {
    lignes.push('# Projets plus anciens avec une mémoire', '');
    for (const [nom, infos] of autres) {
      lignes.push(`## ${nom}${liste.noms?.includes(nom) ? '' : ' (dossier introuvable)'}`, '');
      memoireMd(infos);
      lignes.push('');
    }
  }
  return lignes.join('\n');
}

// Les widgets d'Atelier (mêmes clés que WIDGETS dans renderer/app.js, et config.widgets) : ce qu'ils
// font, et ce que Loki peut y faire. À compléter ici quand un widget arrive ou change.
const WIDGETS = [
  ['notes', 'Notes', 'notes rapides en Markdown ; la première ligne est le titre ; épingler une note la garde en haut ; correction d\'orthographe au clic droit ; cases à cocher : une ligne « - [ ] tâche » s\'affiche comme une case (« - [x] » = faite, barrée), clic = cocher, bouton ou Ctrl+Shift+L = ligne ↔ tâche, compteur « 2/5 » dans la liste.', 'Lire (notes.md), ajouter, modifier, supprimer ; pour cocher une tâche, modifier la note en remplaçant « - [ ] » par « - [x] » sur sa ligne.'],
  ['projets', 'Projets récents', 'les dossiers du dossier des projets, du plus récent au plus ancien, avec leur état Git ; clic = ouvrir dans l\'outil choisi ; clic droit = choisir l\'outil (Rune, Skald, Tafl…) ou l\'Explorateur ; signet = la mémoire du projet.', 'Lire (projets.md), ouvrir un projet, retenir / oublier des infos.'],
  ['pressePapiers', 'Presse-papiers et couleurs', 'historique de ce que l\'utilisateur copie (texte), et une palette de couleurs partagée avec Skald et Rune, avec une pipette.', 'aucun accès (il peut contenir des mots de passe).'],
  ['minuteurs', 'Minuteurs', 'comptes à rebours qui tournent en même temps (raccourcis 5, 15, 25 min, Pomodoro), carillon et notification à la fin, gardés si Atelier se ferme.', 'Lancer un minuteur.'],
  ['calendrier', 'Calendrier', 'évènements à une date, avec ou sans heure, et une note.', 'Lire (calendrier.md), ajouter, modifier, supprimer.'],
  ['terminal', 'Terminal', 'un vrai terminal (PowerShell, PowerShell 7, invite de commandes, Git Bash, WSL : choix par la flèche à côté du « + ») ; onglets, volets côte à côte ou l\'un sous l\'autre (boutons Diviser, Alt+Maj+= / Alt+Maj+-), Ctrl+C copie s\'il y a une sélection (sinon interrompt), Ctrl+V colle, clic droit = menu, Ctrl+F cherche, Ctrl+clic ouvre un lien ; barre de commandes favorites (étoile : ajouter, clic droit sur une commande : modifier) ; bouton Loki = t\'envoie la sortie pour que tu l\'expliques ; clic droit sur un projet récent = « Ouvrir un terminal ici ».', 'Lire ce qu\'il affiche (terminal_lire) et y lancer une commande (terminal_executer) : chaque commande lancée demande l\'accord de l\'utilisateur, toujours.'],
  ['calculatrice', 'Calculatrice', 'calcul tapé ou cliqué, résultat pendant la frappe ; + − × ÷, ^, √, parenthèses, %, π, « Rés » ; historique des 30 derniers calculs.', 'Calculer (action calculer, même interpréteur que le widget).'],
  ['nouveautes', 'Nouveautés (bouton mégaphone de la barre de titre, Ctrl+Maj+N ; aussi sur chaque carte d\'outil)', 'toutes les versions publiées de tous les outils et d\'Atelier, les plus récentes en tête, rangées par jour ; pour chaque version, les notes de GitHub (titres des PR, lien vers chaque PR) ; filtre par outil, « Nouveau » = sorti depuis la dernière visite (pastille sur le bouton), recherche dans les notes. Ce n\'est pas un widget qu\'on cache.', 'aucun accès direct : propose à l\'utilisateur d\'ouvrir cette page.'],
  ['claude', 'Loki', 'toi : cette conversation ; « + » nouvelle conversation, horloge = conversations précédentes.', ''],
];

// atelier.md : Atelier lui-même, construit à partir de hub/outils.js et de l'état réel du PC.
function atelierMd(etat, config, version) {
  const outils = etat?.outils || [];
  const versionDe = (o) => {
    if (!o.installe) return `Pas installé${o.derniere ? ` (dernière version publiée : ${o.derniere})` : ' (aucune version publiée)'}`;
    const v = `Installé${o.version ? `, version ${o.version}` : ''}`;
    if (o.miseAJour) return `${v}, mise à jour disponible : ${o.derniere}`;
    return o.derniere && o.derniere === o.version ? `${v}, à jour` : v;
  };
  const lignes = [
    `# Atelier ${version}`,
    '',
    'Atelier est un hub d\'outils : il lance, installe, met à jour et désinstalle ses outils (colonne Outils),',
    'et affiche des widgets. Le code de tous les outils est dans un seul dépôt GitHub privé',
    '(RagnardRock/atelier) ; chacun publie ses versions (Releases) tout seul après une fusion sur main,',
    'dans le dépôt public RagnardRock/atelier-releases (installeurs seulement),',
    'en 2 à 5 minutes.',
    '',
    '## Les outils',
    '',
    'Rangés par catégorie dans la colonne Outils. Un filtre en haut montre Tous / Favoris / Installés / Mises à jour.',
    'L\'étoile en haut à droite d\'une carte met l\'outil en favori : les favoris passent en tête de leur catégorie.',
    'Sur chaque carte : Installer, Mettre à jour ou Lancer ; un outil installé a aussi un bouton dossier',
    '(dossier d\'installation) et une corbeille (Désinstaller : réglages et fichiers de l\'utilisateur gardés).',
    'Si une version est en préparation sur GitHub, Atelier propose d\'attendre et de l\'installer dès sa publication.',
    'Le bouton ↻ relit les versions sur GitHub (les versions « dernière publiée » ci-dessous datent de la dernière',
    'lecture ; l\'action verifier_mises_a_jour les relit).',
    'Chaque outil a aussi son propre Loki (sauf Saga), qui partage la mémoire des projets avec toi.',
    '',
  ];
  for (const c of OUTILS.CATEGORIES) {
    const dedans = outils.filter((o) => o.categorie === c.id);
    if (!dedans.length) continue;
    lignes.push(`### ${c.nom}`, '');
    for (const o of dedans) lignes.push(`- **${o.nom}** ${o.glyphe} (id : ${o.id})${config.outilsFavoris?.includes(o.id) ? ' ★ favori' : ''} : ${o.description}. ${versionDe(o)}${o.enPreparation ? ` ; ${o.enPreparation} en préparation sur GitHub` : ''}.`);
    lignes.push('');
  }
  if (!outils.length) lignes.push('(état des outils indisponible)', '');
  if (etat?.erreurGithub) lignes.push(`GitHub n'a pas répondu à la dernière lecture : ${etat.erreurGithub}.`, '');
  lignes.push('## Les widgets', '', 'Affichés ou cachés dans Réglages (Ctrl+,) › Widgets affichés.', '');
  for (const [cle, nom, quoi, loki] of WIDGETS) {
    lignes.push(`- **${nom}**${config.widgets?.[cle] === false ? ' (caché en ce moment)' : ''} : ${quoi}${loki ? ` Toi : ${loki}` : ''}`);
  }
  lignes.push(
    '',
    '## Disposition',
    '',
    'Les blocs (la colonne Outils et chaque widget) sont posés sur une grille libre : bouton Disposition de la',
    'barre de titre (ou Ctrl+Maj+D) pour les déplacer en les glissant, changer leur taille par les bords et les',
    'coins, les cacher (œil) ou les remettre (« Afficher un bloc »). Plusieurs dispositions enregistrées, avec un',
    'nom (clic droit sur le bouton Disposition, ou Ctrl+Alt+1…9 pour passer de l\'une à l\'autre). Chaque widget',
    'peut être détaché dans sa propre fenêtre (bouton ↗ au survol de son titre, ou clic droit sur le titre) :',
    'on la met où on veut, sur un autre écran, au-dessus des autres fenêtres (punaise) ; la fermer le ramène.',
    'Tu ne peux pas changer la disposition toi-même : explique comment faire.',
  );
  const sans = FAMILLES_TOUJOURS.filter((f) => config.claudeSansDemander?.[f]);
  lignes.push(
    '',
    '## Réglages (bouton engrenage ou Ctrl+,)',
    '',
    'Couleur d\'accent, verre dépoli, flou de Windows 11, recherche des mises à jour au démarrage, dossier',
    `des projets (${config.dossierProjets || 'non choisi'}), orthographe, historique du presse-papiers, et pour Loki :`,
    `modèle, accès aux fichiers des projets, actions dans Atelier, actions autorisées sans demander${sans.length ? ` (en ce moment : ${sans.join(', ')})` : ' (aucune en ce moment)'}.`,
    'Le bouton « Dossier partagé avec les outils » ouvre %APPDATA%\\atelier-commun (mémoire des projets, notes, projet en cours).',
    'Atelier se met lui-même à jour : bouton « Mise à jour » de la barre de titre (notification au démarrage si une version existe).',
    '',
  );
  return lignes.join('\n');
}

// Le prénom donné au premier lancement d'Atelier (Réglages › Ton prénom) : Loki appelle la personne ainsi.
function lignePrenom(prenom) {
  return prenom
    ? `La personne qui te parle s'appelle ${prenom} : appelle-la par son prénom (tutoie-la).`
    : 'Tu ne connais pas encore le prénom de l\'utilisateur : s\'il te le donne, dis-lui de l\'écrire dans les réglages d\'Atelier (Ctrl+,), pour que tous les outils le sachent.';
}

// Instructions pour Claude, lues par Claude Code au lancement (CLAUDE.md du dossier de travail).
function claudeMd(addDir, actions, prenom = '') {
  const qui = prenom || 'l\'utilisateur';
  return [
    '# Assistant d\'Atelier',
    '',
    'Tu es Loki, l\'assistant intégré à Atelier, un hub d\'outils sous Windows.',
    'Dans l\'Atelier, l\'assistant s\'appelle Loki (il est propulsé par Claude) : présente-toi sous ce nom.',
    lignePrenom(prenom),
    'Réponds en français, simplement et brièvement, avec des listes quand c\'est plus clair.',
    '',
    'Ce dossier contient quatre fichiers, réécrits par Atelier avant chaque message :',
    '- atelier.md : Atelier lui-même, ses outils (installés ou non, versions) et ses widgets ;',
    '- notes.md : toutes les notes du widget Notes ;',
    '- calendrier.md : les évènements du calendrier, avec la date du jour ;',
    '- projets.md : les projets récents, leur état Git et leurs commits des 30 derniers jours.',
    '',
    'Lis le ou les fichiers utiles avant de répondre, et relis-les à chaque question : ils changent.',
    'Pour toute question sur Atelier, ses outils ou ses widgets, lis atelier.md : ne te fie pas à ta mémoire,',
    'de nouveaux outils et widgets arrivent souvent.',
    'Pour dire quels projets ont avancé, appuie-toi sur les commits récents, les fichiers modifiés et la date d\'activité.',
    addDir
      ? `Tu peux aussi lire les fichiers des projets eux-mêmes, dans ${addDir}, si la question le demande.`
      : 'Tu ne peux pas lire les fichiers des projets eux-mêmes : seulement ces quatre fichiers.',
    ...(actions
      ? [
        'Tu ne peux ni modifier de fichier ni lancer de commande. Mais tu peux agir dans Atelier avec ses outils',
        '(mcp__atelier__…) : ajouter, modifier ou supprimer une note ou un évènement (avec leur id, donné dans',
        'notes.md et calendrier.md), lancer un minuteur, ouvrir un projet, lancer, installer, mettre à jour ou',
        'désinstaller un des outils d\'Atelier (par son id, voir atelier.md), relire les versions sur GitHub',
        '(verifier_mises_a_jour), et calculer (calculer) : pour tout calcul, sers-t\'en plutôt que de calculer de tête.',
        'Tu as aussi une mémoire par projet (retenir_projet, oublier_projet), recopiée dans projets.md :',
        'retiens-y ce qui sera utile plus tard (décisions, client, hébergement, étapes restantes…) quand',
        `${qui} te le demande ou te l'apprend. Une info courte et datée par élément ; oublie ce qui n'est plus vrai.`,
        `Atelier demande à ${qui} de valider tes actions (sauf celles autorisées pour toujours) : quand ${qui}`,
        'te demande quelque chose, fais-le directement, sans le reproposer d\'abord.',
        'Pour modifier une note, envoie son texte complet. Les dates sont au format AAAA-MM-JJ.',
        'Le widget Terminal : terminal_lire te montre ce qu\'il affiche ; terminal_executer y tape une commande et',
        `te renvoie ce qu'elle affiche. ${qui} valide chaque commande : n'en lance que si on te le demande, une à la`,
        'fois, et explique ce qu\'elle fait. Jamais de commande qui efface ou casse quelque chose sans que ce soit demandé.',
        'Quand on t\'envoie la sortie d\'un terminal, explique l\'erreur simplement et propose la commande qui corrige.',
      ]
      : [
        `Tu ne peux rien modifier ni lancer de commande : si ${qui} te demande d'ajouter une note ou un évènement,`,
        'propose-lui le texte à copier dans le widget correspondant.',
      ]),
    '',
  ].join('\n');
}

function register({ handle, log, dataDir, readConfig, readJson, notesPath, donneesPath, listeProjets, run, etatOutils, version }) {
  const cwd = path.join(dataDir, 'claude');
  lireConfig = readConfig;
  const empreintes = {}; // contenu de chaque fichier au dernier message, pour dire à Claude ce qui a changé

  // Réécrit les fichiers de contexte. Renvoie les noms de ceux qui ont changé depuis le dernier message.
  async function preparerContexte(addDir, actions) {
    await fsp.mkdir(cwd, { recursive: true });
    const maintenant = Date.now();
    const [notes, evenements, projets, etat, config] = await Promise.all([
      readJson(notesPath(), []),
      readJson(donneesPath('calendrier'), []),
      listeProjets(),
      etatOutils().catch(() => null),
      readConfig(),
    ]);
    const fichiers = {
      'CLAUDE.md': claudeMd(addDir, actions, config.prenom),
      'atelier.md': atelierMd(etat, config, version),
      'notes.md': notesMd(Array.isArray(notes) ? notes : []),
      'calendrier.md': calendrierMd(Array.isArray(evenements) ? evenements : [], maintenant),
      'projets.md': await projetsMd(projets, run),
    };
    const changes = [];
    for (const [nom, contenu] of Object.entries(fichiers)) {
      if (empreintes[nom] !== undefined && empreintes[nom] !== contenu && nom !== 'CLAUDE.md') changes.push(nom);
      empreintes[nom] = contenu;
      await fsp.writeFile(path.join(cwd, nom), contenu, 'utf8');
    }
    return changes;
  }

  // --- Loki en local ---
  ollama.configurer({ commun: path.join(path.dirname(dataDir), 'atelier-commun') });
  const dossierLocal = path.join(dataDir, 'loki-local');
  async function autoriserLocal({ id, nomAffiche, entree }) {
    const action = nomAffiche.startsWith(PREFIXE_ACTIONS) ? nomAffiche.slice(PREFIXE_ACTIONS.length) : null;
    const famille = FAMILLES[action];
    if (!action) return true; // lire un fichier de contexte
    const config = await readConfig();
    if (!famille || !actionsActives(config)) return false;
    if (famille === 'lecture' || config.claudeSansDemander?.[famille]) return true;
    const requestId = `local-${id}`;
    return new Promise((resolve) => {
      permissionsLocales.set(requestId, resolve);
      envoyerAuWidget({ kind: 'permission', requestId, toolUseId: id, action, famille, input: entree });
    });
  }
  session = lokiLocal.creerSession({ log, emit: envoyerAuWidget, autoriser: autoriserLocal, dossier: dossierLocal });

  const COUPE = 8000; // caractères par fichier de contexte donnés d'office au modèle local
  async function envoyerLocal(text) {
    moteurActif = 'local';
    const config = await readConfig();
    const actions = actionsActives(config);
    await preparerContexte(null, actions);
    const contexte = [];
    for (const nom of ['atelier.md', 'notes.md', 'calendrier.md', 'projets.md']) {
      let t = '';
      try { t = await fsp.readFile(path.join(cwd, nom), 'utf8'); } catch { /* pas encore écrit */ }
      contexte.push('', `## ${nom} (à jour)`, '', t.length > COUPE ? `${t.slice(0, COUPE)}\n… (coupé : lire_fichier ${nom} pour la suite)` : t);
    }
    const consignes = `${claudeMd(null, actions, config.prenom)
      .replace('(il est propulsé par Claude)', '(ici, il tourne sur un modèle local)')
      .replace('Lis le ou les fichiers utiles avant de répondre, et relis-les à chaque question : ils changent.', 'Ils sont recopiés plus bas, à jour : pas besoin de les relire.')
      .replace('Tu ne peux pas lire les fichiers des projets eux-mêmes : seulement ces quatre fichiers.', 'En local, tu ne lis pas les fichiers des projets eux-mêmes : seulement ces quatre fichiers.')
      .replace(/\(mcp__atelier__…\) /, '')}${contexte.join('\n')}`;
    const lecture = lokiLocal.outilsFichiers(cwd).filter((o) => o.lecture);
    const deLAtelier = actions ? ACTIONS_ATELIER.map((a) => ({
      name: a.name, description: a.description, parameters: a.inputSchema, affiche: `${PREFIXE_ACTIONS}${a.name}`,
      faire: (args) => executerAction(a.name, args, log),
    })) : [];
    await session.envoyer(text, { consignes, outils: [...lecture, ...deLAtelier] });
  }

  basculer = (raison) => {
    const texte = tourAuto?.texte;
    tourAuto = null;
    stop();
    claudeIndispo = { jusqua: Date.now() + 30 * 60_000, raison };
    log('INFO', `Loki : ${raison}, passage au modèle local`);
    ollama.reglages().then((r) => envoyerAuWidget({ kind: 'notice', message: `${raison.charAt(0).toUpperCase()}${raison.slice(1)} : Loki continue avec l'IA locale (${r.modele}). Plus lent, et moins fiable sur les longues tâches : une chose à la fois.` }));
    if (texte) envoyerLocal(texte).catch((err) => log('ERREUR', `Loki local : ${err.message}`));
  };

  handle('claude:send', async (event, text) => {
    sender = event.sender;
    const config = await readConfig();
    const choix = config.lokiMoteur || 'auto';
    const local = choix === 'local' || (choix === 'auto' && (moteurActif === 'local' || (!moteurActif && claudeIndispo?.jusqua > Date.now())));
    if (local) {
      if (moteurActif === 'claude') { stop(); lastSessionId = null; }
      return envoyerLocal(String(text));
    }
    if (moteurActif === 'local') session.reinitialiser();
    moteurActif = 'claude';
    tourAuto = choix === 'auto' ? { texte: String(text) } : null;
    const projetsDir = config.dossierProjets && fs.existsSync(config.dossierProjets) ? path.resolve(config.dossierProjets) : null;
    const addDir = config.claudeLitProjets !== false ? projetsDir : null;
    const actions = actionsActives(config);
    const changes = await preparerContexte(addDir, actions);
    // Réglages changés depuis le lancement (commande, modèle, accès aux projets, actions) : on relance,
    // la conversation reprend là où elle en était (--resume).
    const options = JSON.stringify([config.claudeCommand, config.claudeModel, addDir, actions]);
    if (proc && options !== procOptions) stop();
    if (!proc) {
      procOptions = options;
      let mcpConfig = null;
      if (actions) {
        try {
          mcpConfig = await ecrireConfigMcp(cwd, log);
        } catch (err) {
          log('ERREUR', `Claude : canal des actions impossible à ouvrir : ${err.message}`);
          emit({ kind: 'notice', message: `Les actions dans Atelier sont indisponibles (${err.message}) : Loki pourra seulement lire.` });
        }
      }
      if (!start({ command: config.claudeCommand || 'claude', model: config.claudeModel, cwd, addDir, mcpConfig, log })) return;
    }
    // Petite précision invisible pour toi : ce qui a changé depuis ton message précédent.
    const prefixe = changes.length ? `(Atelier : ${changes.join(', ')} ${changes.length > 1 ? 'ont changé' : 'a changé'} depuis mon message précédent.)\n\n` : '';
    const message = { type: 'user', message: { role: 'user', content: prefixe + text }, parent_tool_use_id: null, session_id: '' };
    if (!initRecu) messageEnAttente = message;
    write(message);
  });

  // Ta réponse sur la carte Autoriser / Refuser.
  handle('claude:permission', async (_event, { requestId, toolUseId, autoriser, input }) => {
    const local = permissionsLocales.get(String(requestId));
    if (local) { permissionsLocales.delete(String(requestId)); return local(Boolean(autoriser)); }
    repondrePermission(String(requestId), String(toolUseId), Boolean(autoriser), input);
  });
  // Résultat d'une action, exécutée par les widgets.
  handle('claude:actionFaite', async (_event, id, resultat) => enAttente.get(id)?.(resultat));

  // Bouton stop : Claude arrête ce qu'il est en train de faire, la conversation continue.
  handle('claude:interrupt', async () => {
    if (moteurActif === 'local') { session.arreter(); for (const r of permissionsLocales.values()) r(false); permissionsLocales.clear(); return; }
    write({ type: 'control_request', request_id: `interrupt-${nextRequestId++}`, request: { subtype: 'interrupt' } });
  });

  // Nouvelle conversation.
  handle('claude:reset', async () => {
    lastSessionId = null; messageEnAttente = null; stop();
    session.reinitialiser(); moteurActif = null; tourAuto = null;
    for (const r of permissionsLocales.values()) r(false);
    permissionsLocales.clear();
  });

  // Au démarrage d'Atelier, ou en rouvrant une conversation de la liste : elle reprend au prochain message.
  handle('claude:reprendre', async (_event, sessionId) => {
    if (String(sessionId).startsWith('local:')) {
      stop();
      session.reinitialiser();
      await session.reprendre(dossierLocal, sessionId);
      moteurActif = 'local';
      return;
    }
    if (moteurActif === 'local') { session.reinitialiser(); moteurActif = null; }
    if (!proc) lastSessionId = typeof sessionId === 'string' && /^[\w-]+$/.test(sessionId) ? sessionId : null;
  });

  dossierContexte = cwd;
}

// Le dossier des fichiers de contexte (bouton « Ouvrir le dossier » du widget).
let dossierContexte = null;
async function dossier() {
  await fsp.mkdir(dossierContexte, { recursive: true });
  return dossierContexte;
}

module.exports = { register, stop, dossier, notesMd, atelierMd, FAMILLES_TOUJOURS };
