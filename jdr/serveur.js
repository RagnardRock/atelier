// Völva : le petit serveur de la séance, dans le processus principal. Les joueurs ouvrent un lien dans
// leur navigateur (rien à installer) ; par un relais (relais/relais.js sur un VPS), le lien de la
// campagne est toujours le même.
//
// Le serveur ne connaît pas le jeu : il admet les joueurs (le MJ accepte la première fois, ensuite le
// joueur revient tout seul avec son jeton), fait passer leurs actions à l'interface du MJ, et leur envoie
// ce que l'interface du MJ a déjà filtré pour chacun. Il ne sert que les médias que le MJ a permis à ce
// joueur de voir.
//
//   creer({ log, versMj, dossiers: { web, renderer, codicons, commun }, cheminMedia, donnees })
//   → { ouvrir({ campagne }), fermer(), envoyer(id, sorte, objet), accepter(id, oui, fiche), attribuer(id, fiche),
//       oublier(jeton), permettre(id, fichiers), etat(), relais: { ouvrir, fermer } }

const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');

const PORT_DEFAUT = 7790;
const MAX_CLIENTS = 16, MAX_ATTENTE = 8, MAX_CORPS = 256 * 1024;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.flac': 'audio/flac', '.m4a': 'audio/mp4', '.opus': 'audio/ogg', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska', '.pdf': 'application/pdf', '.json': 'application/json' };
const SURETE = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' };
// Les scripts de l'interface que la page des joueurs a le droit de charger.
const SCRIPTS_PARTAGES = ['base.js', 'formules.js', 'regles.js', 'carte.js', 'plateau.js', 'fiche-html.js', 'tableau.js', 'tableau-vue.js', 'des-3d.js', 'des-piste.js', 'panneaux.js', 'macros.js', 'macros-editeur.js', 'volva.svg', 'partage.css'];

function creer({ log = () => {}, versMj = () => {}, dossiers, cheminMedia, donnees }) {
  let serveur = null, port = 0, campagne = null;
  let secretLocal = crypto.randomBytes(24).toString('hex');
  const clients = new Map(); // id → { id, nom, jeton, fiche, flux, ip, vu }
  const attente = new Map(); // jeton → { id, nom, ip, depuis, vu }
  const refuses = new Map(); // jeton → date
  const permis = new Map();  // id → Set(fichiers) ; '*' pour tous
  const essais = new Map();  // ip → [dates]
  let connus = {};           // jeton → { nom, fiche } (gardé d'une séance à l'autre)
  let ping = null, menage = null;

  // --- Les joueurs connus de la campagne (hors du dossier : une copie partagée ne les emporte pas) ---
  const fichierConnus = () => path.join(donnees(), 'joueurs', `${campagne.id}.json`);
  function lireConnus() {
    try { const c = JSON.parse(fs.readFileSync(fichierConnus(), 'utf8')); connus = c && typeof c === 'object' ? c : {}; } catch { connus = {}; }
  }
  function ecrireConnus() {
    try {
      fs.mkdirSync(path.dirname(fichierConnus()), { recursive: true });
      fs.writeFileSync(`${fichierConnus()}.tmp`, JSON.stringify(connus, null, 2));
      fs.renameSync(`${fichierConnus()}.tmp`, fichierConnus());
    } catch (err) { log('ERREUR', `Joueurs connus : ${err.message}`); }
  }

  // Un identifiant stable pour un joueur (le même d'une séance à l'autre), sans jamais montrer son jeton.
  const joueurDe = (jeton) => `p${crypto.createHash('sha256').update(`${campagne?.id || ''}:${jeton}`).digest('hex').slice(0, 12)}`;
  function etat() {
    return {
      ouvert: Boolean(serveur), port,
      liens: serveur ? adresses().map((a) => `http://${a}:${port}/`) : [],
      relais: relais?.lien || '',
      clients: [...clients.values()].map((c) => ({ id: c.id, joueur: joueurDe(c.jeton), nom: c.nom, fiche: c.fiche, connecte: Boolean(c.flux), ip: c.ip })),
      attente: [...attente.values()].map((a) => ({ id: a.id, nom: a.nom, ip: a.ip, depuis: a.depuis })),
      connus: Object.entries(connus).map(([jeton, x]) => ({ jeton: jeton.slice(0, 6), joueur: joueurDe(jeton), nom: x.nom, fiche: x.fiche, vu: x.vu || 0 })),
    };
  }
  let prevenirMinuterie = null;
  const prevenir = () => { clearTimeout(prevenirMinuterie); prevenirMinuterie = setTimeout(() => versMj('etat', etat()), 30); };

  // Völva 0.8 : une seule adresse, celle de la vraie carte réseau (pas celles de WSL, Hyper-V, VirtualBox, VPN…).
  function adresses() {
    const virtuelle = /vethernet|virtual|vmware|vbox|wsl|hyper-v|docker|loopback|tailscale|zerotier|hamachi|radmin|vpn|tap|tun|bluetooth/i;
    const out = [];
    for (const [nom, l] of Object.entries(os.networkInterfaces())) for (const a of l || []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      if (a.internal || a.address.startsWith('169.254.')) continue;
      const rang = (virtuelle.test(nom) ? 10 : 0) + (/^192\.168\./.test(a.address) ? 0 : /^10\./.test(a.address) ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(a.address) ? 2 : 3);
      out.push({ adresse: a.address, rang });
    }
    out.sort((x, y) => x.rang - y.rang);
    return out.length ? [out[0].adresse] : ['127.0.0.1'];
  }

  // --- Réponses ---
  function fin(res, statut, corps = null) {
    if (res.headersSent) { res.end(); return; }
    res.writeHead(statut, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SURETE });
    res.end(corps === null ? '' : JSON.stringify(corps));
  }
  function lireCorps(req) {
    return new Promise((ok) => {
      let n = 0;
      const morceaux = [];
      req.on('data', (b) => { n += b.length; if (n > MAX_CORPS) { req.destroy(); ok(null); } else morceaux.push(b); });
      req.on('end', () => { try { ok(JSON.parse(Buffer.concat(morceaux).toString('utf8') || 'null')); } catch { ok(null); } });
      req.on('error', () => ok(null));
    });
  }
  async function fichier(res, racine, rel, cache = 'no-cache') {
    const p = path.resolve(racine, `.${path.posix.normalize(`/${rel}`)}`);
    if (!p.startsWith(path.resolve(racine) + path.sep)) return fin(res, 404);
    try {
      const data = await fsp.readFile(p);
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(p).toLowerCase()] || 'application/octet-stream', 'Cache-Control': cache, ...SURETE });
      res.end(data);
    } catch { fin(res, 404); }
  }
  // Un média de la campagne, par morceaux (les vidéos et musiques se lisent avant d'être chargées en entier).
  async function media(req, res, p) {
    let stat;
    try { stat = await fsp.stat(p); } catch { return fin(res, 404); }
    const type = TYPES[path.extname(p).toLowerCase()] || 'application/octet-stream';
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
    if (m) {
      const debut = m[1] ? Number(m[1]) : Math.max(0, stat.size - Number(m[2]));
      const finO = m[1] && m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1;
      if (debut > finO || debut >= stat.size) { res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }); return res.end(); }
      res.writeHead(206, { 'Content-Type': type, 'Content-Length': finO - debut + 1, 'Content-Range': `bytes ${debut}-${finO}/${stat.size}`, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=3600', ...SURETE });
      fs.createReadStream(p, { start: debut, end: finO }).pipe(res);
      return;
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': stat.size, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=3600', ...SURETE });
    fs.createReadStream(p).pipe(res);
  }

  const egal = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
  const clientDe = (url, req) => {
    const j = url.searchParams.get('j') || String(req.headers['x-jeton'] || '');
    if (!j) return null;
    for (const c of clients.values()) if (egal(c.jeton, j)) return c;
    return null;
  };
  function admettre(nom, ip, jeton, fiche = '') {
    let c = [...clients.values()].find((x) => x.jeton === jeton);
    if (!c) {
      c = { id: `j-${crypto.randomBytes(4).toString('hex')}`, nom, jeton, fiche, flux: null, ip, vu: Date.now() };
      clients.set(c.id, c);
    }
    c.ip = ip;
    connus[jeton] = { nom, fiche: c.fiche || fiche || '', vu: Date.now() };
    ecrireConnus();
    log('INFO', `Séance : ${nom} est là (${ip})`);
    prevenir();
    return c;
  }

  async function repondre(req, res) {
    const url = new URL(req.url, 'http://volva');
    const p = url.pathname;
    const viaRelais = egal(req.headers['x-relais'], secretLocal);
    const racine = viaRelais && /^(\/[A-Za-z0-9._-]+)*\/(p\/[A-Za-z0-9_-]{4,32}|[a-z0-9-]{3,40})$/.test(String(req.headers['x-relais-racine'] || '')) ? String(req.headers['x-relais-racine']) : '';
    const ip = viaRelais ? `relais:${String(req.headers['x-relais-ip'] || '?').slice(0, 64)}` : (req.socket.remoteAddress || '').replace(/^::ffff:/, '');

    if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
      try {
        const html = (await fsp.readFile(path.join(dossiers.web, 'joueur.html'), 'utf8'))
          .replace('<head>', `<head>\n  <base href="${racine}/">`)
          .replaceAll('{{CAMPAGNE}}', String(campagne?.nom || 'Völva').replace(/[<>&"]/g, ''));
        res.writeHead(200, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-cache', ...SURETE });
        return res.end(html);
      } catch { return fin(res, 500); }
    }
    // Völva 0.8 : la page s'ouvre aussi entre deux séances (sa portée : la racine du lien de la campagne).
    if (req.method === 'GET' && p === '/sw.js') return fichier(res, dossiers.web, 'sw.js', 'no-cache');
    if (req.method === 'GET' && p.startsWith('/web/')) return fichier(res, dossiers.web, p.slice(5));
    if (req.method === 'GET' && p.startsWith('/r/')) {
      const nom = p.slice(3);
      if (SCRIPTS_PARTAGES.includes(nom)) return fichier(res, dossiers.renderer, nom);
      if (nom === 'socle.css') return fichier(res, dossiers.commun, 'socle.css');
      return fin(res, 404);
    }
    if (req.method === 'GET' && p.startsWith('/codicons/')) {
      const nom = p.slice(10);
      if (/^codicon\.(css|ttf)$/.test(nom)) return fichier(res, dossiers.codicons, nom, 'max-age=86400');
      return fin(res, 404);
    }
    if (req.method === 'POST' && p === '/rejoindre') {
      const maintenant = Date.now();
      const l = (essais.get(ip) || []).filter((t) => maintenant - t < 60e3);
      essais.set(ip, l);
      if (l.length >= 12) return fin(res, 429, { erreur: 'Trop d\'essais : attends une minute.' });
      l.push(maintenant);
      const corps = await lireCorps(req);
      const nom = String(corps?.nom || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 24);
      const jeton = typeof corps?.jeton === 'string' && /^[A-Za-z0-9_-]{20,64}$/.test(corps.jeton) ? corps.jeton : '';
      // Déjà dans la séance (la page rechargée, le Wi-Fi coupé) : il retrouve sa place.
      const deja = jeton ? [...clients.values()].find((c) => egal(c.jeton, jeton)) : null;
      if (deja) return fin(res, 200, { ok: true, jeton: deja.jeton, id: deja.id, nom: deja.nom });
      // Connu de la campagne (une séance précédente) : il revient sans rien demander au MJ.
      const connu = jeton ? Object.keys(connus).find((k) => egal(k, jeton)) : null;
      if (connu) {
        if (clients.size >= MAX_CLIENTS) return fin(res, 403, { erreur: 'La séance est pleine.' });
        const c = admettre(connus[connu].nom, ip, connu, connus[connu].fiche);
        return fin(res, 200, { ok: true, jeton: c.jeton, id: c.id, nom: c.nom });
      }
      const a = jeton ? attente.get(jeton) : null;
      if (a) { a.vu = maintenant; return fin(res, 202, { ok: true, attente: true, jeton, nom: a.nom }); }
      if (jeton && refuses.has(jeton)) return fin(res, 403, { erreur: 'Le MJ n\'a pas accepté ta demande.', refuse: true });
      if (!nom) return fin(res, 400, { erreur: 'Écris ton prénom.' });
      if (attente.size >= MAX_ATTENTE) return fin(res, 429, { erreur: 'Le MJ a déjà plusieurs demandes à voir : réessaie dans un moment.' });
      const nouveau = { id: `a-${crypto.randomBytes(4).toString('hex')}`, nom, ip, depuis: maintenant, vu: maintenant, jeton: crypto.randomBytes(24).toString('base64url') };
      attente.set(nouveau.jeton, nouveau);
      log('INFO', `Séance : ${nom} demande à rejoindre (${ip})`);
      prevenir();
      return fin(res, 202, { ok: true, attente: true, jeton: nouveau.jeton, nom });
    }

    const c = clientDe(url, req);
    if (!c) return fin(res, 401, { erreur: 'Pas (ou plus) dans la séance.' });
    c.vu = Date.now();
    if (req.method === 'GET' && p === '/flux') {
      c.flux?.end();
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write('retry: 1500\n\n');
      c.flux = res;
      req.on('close', () => { if (c.flux === res) { c.flux = null; prevenir(); versMj('depart', { id: c.id }); } });
      ecrireA(c, 'bienvenue', { id: c.id, joueur: joueurDe(c.jeton), nom: c.nom, campagne: campagne?.nom || '' });
      prevenir();
      versMj('arrivee', { id: c.id, nom: c.nom, fiche: c.fiche });
      return;
    }
    if (req.method === 'GET' && p === '/media') {
      const f = url.searchParams.get('f') || '';
      const ok = permis.get('*')?.has(f) || permis.get(c.id)?.has(f);
      if (!ok) return fin(res, 403);
      let chemin;
      try { chemin = cheminMedia(f); } catch { return fin(res, 404); }
      return media(req, res, chemin);
    }
    if (req.method === 'POST' && p === '/action') {
      const a = await lireCorps(req);
      if (!a || typeof a !== 'object' || Array.isArray(a) || typeof a.type !== 'string') return fin(res, 400);
      versMj('action', { ...a, client: c.id });
      return fin(res, 200, { ok: true });
    }
    if (req.method === 'POST' && p === '/partir') {
      c.flux?.end();
      clients.delete(c.id);
      prevenir();
      return fin(res, 200, { ok: true });
    }
    return fin(res, 404);
  }

  function ecrireA(c, sorte, objet) {
    if (!c?.flux) return false;
    const json = JSON.stringify(objet);
    c.flux.write(`event: ${sorte}\ndata: ${json.replace(/\n/g, '\ndata: ')}\n\n`);
    return true;
  }

  // --- Ouvrir, fermer ---
  function ouvrir({ campagne: camp, port: voulu = PORT_DEFAUT }) {
    if (serveur && campagne?.id === camp.id) return Promise.resolve(etat());
    fermer();
    campagne = { id: String(camp.id), nom: String(camp.nom || '') };
    lireConnus();
    const essayer = (pt, reste) => new Promise((ok, ko) => {
      const s = http.createServer({ headersTimeout: 10e3, requestTimeout: 0, maxHeaderSize: 8192 }, (req, res) => { repondre(req, res).catch((err) => { log('ERREUR', `Séance : ${err.message}`); fin(res, 500); }); });
      s.once('error', (err) => {
        if (err.code === 'EADDRINUSE' && reste > 0) essayer(pt + 1, reste - 1).then(ok, ko);
        else ko(new Error(err.code === 'EADDRINUSE' ? `Les ports ${PORT_DEFAUT} à ${PORT_DEFAUT + 10} sont déjà pris` : err.message));
      });
      s.maxConnections = 96;
      s.listen(pt, '0.0.0.0', () => { serveur = s; port = pt; ok(); });
    });
    return essayer(Number(voulu) || PORT_DEFAUT, 10).then(() => {
      log('INFO', `Séance : serveur ouvert sur le port ${port}`);
      ping = setInterval(() => { for (const c of clients.values()) c.flux?.write(': ping\n\n'); }, 20e3);
      menage = setInterval(() => {
        const t = Date.now();
        let change = false;
        for (const [j, a] of attente) if (t - a.vu > 30e3) { attente.delete(j); change = true; }
        for (const [j, dd] of refuses) if (t - dd > 10 * 60e3) refuses.delete(j);
        // Un joueur parti depuis longtemps (onglet fermé) quitte la liste ; il revient avec son jeton.
        for (const [id, c] of clients) if (!c.flux && t - c.vu > 10 * 60e3) { clients.delete(id); change = true; }
        if (change) prevenir();
      }, 10e3);
      prevenir();
      return etat();
    });
  }
  function fermer() {
    relais?.fermer();
    if (!serveur) return;
    for (const c of clients.values()) { ecrireA(c, 'fin', { raison: 'ferme' }); c.flux?.end(); }
    clients.clear(); attente.clear(); refuses.clear(); permis.clear();
    clearInterval(ping); clearInterval(menage);
    serveur.close();
    serveur.closeAllConnections?.();
    serveur = null;
    log('INFO', 'Séance : serveur fermé');
    prevenir();
  }

  function envoyer(id, sorte, objet) {
    if (id === '*') { for (const c of clients.values()) ecrireA(c, sorte, objet); return true; }
    return ecrireA(clients.get(id), sorte, objet);
  }
  function accepter(id, oui, fiche = '') {
    const a = [...attente.values()].find((x) => x.id === id);
    if (!a) return false;
    attente.delete(a.jeton);
    if (oui && clients.size < MAX_CLIENTS) admettre(a.nom, a.ip, a.jeton, fiche);
    else { refuses.set(a.jeton, Date.now()); log('INFO', `Séance : demande de ${a.nom} refusée`); prevenir(); }
    return true;
  }
  function attribuer(id, fiche) {
    const c = clients.get(id);
    if (!c) return false;
    c.fiche = String(fiche || '');
    if (connus[c.jeton]) { connus[c.jeton].fiche = c.fiche; ecrireConnus(); }
    prevenir();
    return true;
  }
  // Oublier un joueur connu (par le début de son jeton) : il devra redemander.
  function oublier(debut) {
    for (const j of Object.keys(connus)) if (j.startsWith(debut)) {
      delete connus[j];
      for (const [id, c] of clients) if (c.jeton === j) { ecrireA(c, 'fin', { raison: 'oublie' }); c.flux?.end(); clients.delete(id); }
    }
    ecrireConnus();
    prevenir();
  }
  function permettre(id, fichiers) { permis.set(id, new Set((fichiers || []).map(String))); }

  // --- Le relais (relais-client.js) : le lien fixe de la campagne ---
  let relais = null;
  const { creer: creerRelais } = require('./relais-client');
  const client = creerRelais({ log, perdu: () => versMj('relais', { perdu: true }), lienChange: (lien) => { if (relais) relais.lien = lien; prevenir(); } });
  async function ouvrirRelais({ adresse, cle = '', secretCampagne }) {
    if (!serveur) throw new Error('Ouvre d\'abord la séance.');
    const r = await client.ouvrir({ adresse, cle, port, secretLocal, campagne: { id: campagne.id, nom: campagne.nom, secret: secretCampagne } });
    relais = { lien: r.lien, fixe: r.fixe, fermer: () => { client.fermer(); relais = null; prevenir(); } };
    prevenir();
    return r;
  }

  return {
    ouvrir, fermer, envoyer, accepter, attribuer, oublier, permettre, etat,
    relais: { ouvrir: ouvrirRelais, fermer: () => relais?.fermer() },
    get ouvert() { return Boolean(serveur); },
  };
}

module.exports = { creer };
