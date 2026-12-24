#!/usr/bin/env node
// Le relais de Saga (Saga 1.33) : un petit serveur à poser sur n'importe quel serveur (un VPS), pour que
// des amis rejoignent une partie sans que l'hôte ouvre un port de sa box.
//
// Il ne connaît pas le jeu. Il fait passer des requêtes HTTP, rien d'autre :
//   - Saga (l'hôte) ouvre une « salle » : GET /hote/ouvrir?cle=… → un flux (server-sent events) qui lui
//     apporte les requêtes de ses amis ;
//   - un ami ouvre https://<relais>/p/<salle>/ dans son navigateur : chaque requête part à l'hôte par son
//     flux, et la réponse de l'hôte revient par POST /hote/reponse (par morceaux : le flux de l'ami, lui
//     aussi, est un flux qui dure).
// Tout le reste (le code de la partie, l'accord de l'hôte, ce que chacun voit) se décide chez l'hôte,
// comme sans relais : le relais ne voit passer que ce que l'hôte a déjà filtré pour chaque ami.
//
// Saga 1.38 : les campagnes. Une campagne a sa salle FIXE (/p/<campagne>/, le même lien à chaque séance),
// et un coffre : à la fin d'une séance, Saga y dépose pour chaque joueur une copie de ce qu'il a le droit de
// voir (sa fiche, ses documents, le journal), CHIFFRÉE avec une clé que seuls Saga et le téléphone du joueur
// connaissent. Le relais garde des octets qu'il ne sait pas lire ; le téléphone les relit hors séance. Un
// changement de fiche fait hors séance revient au MJ par le même coffre (une « proposition », chiffrée aussi).
//
// Sans dépendance : node relais.js (Node 18 ou plus). Réglages par variables d'environnement :
//   PORT              le port d'écoute (8790)
//   HOTE              l'adresse d'écoute (127.0.0.1 : derrière Caddy ou nginx, qui fait le HTTPS)
//   RELAIS_CLE        la clé que Saga doit donner pour ouvrir une salle (vide = tout le monde peut)
//   MAX_SALLES        le nombre de salles ouvertes en même temps (20)
//   CONFIANCE_PROXY   1 : lire l'adresse des amis dans X-Forwarded-For (derrière Caddy ou nginx)
//   DONNEES           le dossier des campagnes (./donnees, à côté de relais.js)
//   MAX_CAMPAGNES     le nombre de campagnes gardées (100)
//   MAX_CAMPAGNE_MO   la place d'une campagne dans le coffre, en Mo (20)
//   MAX_COMPTES       le nombre de comptes joueur (500)
// Voir README.md pour l'installer.
//
// Völva 0.12 (relais v5) : les comptes joueur. https://<relais>/ ouvre « Mes parties » (mes-parties.html et
// mes-parties.js, à côté de relais.js) : le joueur se connecte (identifiant ou e-mail + mot de passe) et retrouve
// toutes ses campagnes sur tous ses appareils. Mots de passe : empreinte scrypt ; liste des parties : chiffrée
// avec la clé du serveur. Mot de passe oublié : un lien par mail (SMTP_* ci-dessus), la liste est gardée.
//   COMPTES_CLE       la clé qui chiffre les listes (sinon un fichier .cle-comptes dans DONNEES)
//   SMTP_HOTE, SMTP_PORT (465), SMTP_UTILISATEUR, SMTP_MDP, SMTP_DE    le serveur de mail (TLS direct ; SMTP_TLS=non sinon)
//   ADRESSE_PUBLIQUE  https://… pour le lien du mail (sinon l'en-tête Host, avec CONFIANCE_PROXY=1)
//   FUSEAU            le fuseau horaire des mails de rappel (Europe/Paris)
//
// Völva 0.12.10 (relais v11) : tout compte peut ouvrir une table ; Völva doit se connecter (client=volva), la clé
// reste pour Saga. L'administrateur (RELAIS_ADMIN, facultatif) peut seulement couper un compte.
// Völva 0.12.9 (relais v10) : « La table est ouverte » en notification sur le téléphone (Web Push : /comptes/push,
// /comptes/sw.js, /comptes/manifest.json) ; clés VAPID_PUBLIQUE / VAPID_PRIVEE, sinon .vapid.json dans DONNEES.
// Völva 0.12.8 (relais v9) : la page d'un MJ vue par ses joueurs (GET /comptes/mj?id=), le MJ de chaque partie,
// les succès d'une partie gardés avec elle (le profil du joueur les rassemble).
// Völva 0.12.7 (relais v8) : la prochaine séance et le sondage de dates (/campagne/<id>/agenda), les
// disponibilités des joueurs (/comptes/agenda) et le mail de rappel la veille (coupé dans Mon compte).
// Völva 0.12.6 (relais v7) : les chiffres des campagnes d'un MJ suivent son compte (mj-stats), et Mes parties
// en fait le bilan de l'année (#bilan).
// Völva 0.12.5 (relais v6) : les comptes MJ. Völva ouvre la salle d'une campagne avec la session d'un compte MJ
// (en-tête Authorization) au lieu de la clé partagée. L'administrateur du relais (RELAIS_ADMIN) fait d'un compte
// un compte MJ, ou coupe un MJ (ses salles se ferment, son coffre ne reçoit plus rien), depuis Mon compte.
//   RELAIS_ADMIN      l'identifiant du compte administrateur (avec lui, plus d'ouverture sans clé ni compte)

'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PORT) || 8790;
const HOTE = process.env.HOTE || '127.0.0.1';
const CLE = process.env.RELAIS_CLE || '';
const ADMIN = String(process.env.RELAIS_ADMIN || '').trim().toLowerCase();
const MAX_SALLES = Number(process.env.MAX_SALLES) || 20;
const CONFIANCE_PROXY = process.env.CONFIANCE_PROXY === '1';
const DONNEES = path.resolve(process.env.DONNEES || path.join(__dirname, 'donnees'));
const MAX_CAMPAGNES = Number(process.env.MAX_CAMPAGNES) || 100;
const MAX_CAMPAGNE = (Number(process.env.MAX_CAMPAGNE_MO) || 20) * 1024 * 1024;
const MAX_COPIE = 12 * 1024 * 1024;       // la copie d'un joueur (documents compris)
const MAX_BOITES = 40;                    // les joueurs d'une campagne
const MAX_PROPOSITIONS = 60, MAX_PROPOSITION = 32 * 1024;
const OUBLI = 400 * 86400e3;              // une campagne sans séance depuis plus d'un an s'efface
const ID_CAMPAGNE = /^[A-Za-z0-9_-]{16,32}$/;
// Völva 0.8 : le nom court d'une campagne (https://<relais>/<nom>, au lieu de /p/<id>/).
const NOM_COURT = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const NOMS_PRIS = new Set(['p', 'campagne', 'comptes', 'mes-parties', 'hote', 'sante', 'compagnon', 'saga', 'web', 'r', 'codicons', 'commun', 'favicon.ico', 'robots.txt']);
const MAX_CORPS_AMI = 64 * 1024;          // une demande d'un ami (POST /action, /rejoindre)
const MAX_CORPS_HOTE = 48 * 1024 * 1024;  // une réponse de l'hôte (le jeu peut peser lourd)
const MAX_EN_COURS = 200;                 // requêtes en cours par salle
const DELAI_TETE = 20e3;                  // l'hôte a 20 s pour commencer à répondre
const GRACE = 90e3;                       // une salle dont l'hôte a perdu le fil attend son retour
const MAX_CACHE = 40 * 1024 * 1024;       // les fichiers de l'interface gardés par salle
const PAR_SECONDE = 40, RAFALE = 150;     // requêtes d'une même adresse

const MAX_COMPTES = Number(process.env.MAX_COMPTES) || 500;
const salles = new Map(); // id → { id, secret, flux, requetes: Map(rid → res), cache: Map, poidsCache, fin }
const seaux = new Map();  // ip → { jetons, t }
const journal = (...m) => console.log(new Date().toISOString(), ...m);

const egal = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const ipDe = (req) => (CONFIANCE_PROXY && req.headers['x-forwarded-for'] ? String(req.headers['x-forwarded-for']).split(',')[0].trim() : req.socket.remoteAddress || '');
function permis(ip) {
  const t = Date.now();
  const s = seaux.get(ip) || { jetons: RAFALE, t };
  s.jetons = Math.min(RAFALE, s.jetons + ((t - s.t) / 1000) * PAR_SECONDE);
  s.t = t;
  seaux.set(ip, s);
  if (s.jetons < 1) return false;
  s.jetons--;
  return true;
}
setInterval(() => { const t = Date.now(); for (const [ip, s] of seaux) if (t - s.t > 60e3) seaux.delete(ip); }, 60e3).unref();

function fin(res, statut, texte = '') {
  if (res.headersSent) { res.end(); return; }
  res.writeHead(statut, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(texte);
}
function lire(req, max) {
  return new Promise((resoudre) => {
    let n = 0;
    const l = [];
    req.on('data', (b) => { n += b.length; if (n > max) { req.destroy(); resoudre(null); } else l.push(b); });
    req.on('end', () => resoudre(Buffer.concat(l)));
    req.on('error', () => resoudre(null));
  });
}
const envoyer = (salle, sorte, objet) => { if (salle.flux) salle.flux.write(`event: ${sorte}\ndata: ${JSON.stringify(objet)}\n\n`); };
function json(res, statut, objet) {
  res.writeHead(statut, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(objet));
}

// --- Saga 1.38 : les campagnes (gardées sur le disque) ---
// campagnes.json : id → { empreinte (sha256 du secret de la campagne, que seul Saga connaît), cree, vu, depot }
// <DONNEES>/<campagne>/<boite>.copie        la dernière copie d'un joueur (chiffrée par Saga)
// <DONNEES>/<campagne>/<boite>.prop.json    ses propositions (chiffrées par son téléphone)
let campagnes = {};
const FICHIER = path.join(DONNEES, 'campagnes.json');
function chargerCampagnes() {
  try { const c = JSON.parse(fs.readFileSync(FICHIER, 'utf8')); campagnes = c && typeof c === 'object' ? c : {}; } catch { campagnes = {}; }
}
function garderCampagnes() {
  try {
    fs.mkdirSync(DONNEES, { recursive: true });
    fs.writeFileSync(`${FICHIER}.tmp`, JSON.stringify(campagnes));
    fs.renameSync(`${FICHIER}.tmp`, FICHIER);
  } catch (err) { journal('campagnes non gardées', err.message); }
}
const empreinte = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const dossierDe = (id) => path.join(DONNEES, id);
// La campagne si ce secret est le sien ; false si elle est à un autre ; null si elle n'existe pas (creer : la créer).
function proprietaire(id, secret, creer = false) {
  if (!ID_CAMPAGNE.test(String(id || '')) || typeof secret !== 'string' || secret.length < 20) return null;
  let c = campagnes[id];
  if (!c) {
    if (!creer || Object.keys(campagnes).length >= MAX_CAMPAGNES) return null;
    c = campagnes[id] = { empreinte: empreinte(secret), cree: Date.now(), vu: Date.now(), depot: 0 };
    garderCampagnes();
    journal('campagne créée', id);
  }
  return egal(c.empreinte, empreinte(secret)) ? c : false;
}
// Le nom court demandé, ou nom-2, nom-3… s'il est déjà à une autre campagne de ce relais.
function nommer(id, c, voulu) {
  const v = String(voulu || '').toLowerCase();
  if (!NOM_COURT.test(v) || NOMS_PRIS.has(v)) return;
  if (c.nom === v) return;
  const pris = new Set(Object.entries(campagnes).filter(([k]) => k !== id).map(([, x]) => x.nom).filter(Boolean));
  for (let i = 1; i <= 50; i++) {
    const n = i === 1 ? v : `${v.slice(0, 36)}-${i}`;
    if (!pris.has(n)) { c.nom = n; journal('campagne nommée', id, n); return; }
  }
}
const parNom = (nom) => Object.keys(campagnes).find((k) => campagnes[k].nom === nom);
function poids(id) {
  let n = 0;
  try { for (const f of fs.readdirSync(dossierDe(id))) n += fs.statSync(path.join(dossierDe(id), f)).size; } catch { /* vide */ }
  return n;
}
function oublierCampagne(id) {
  fs.rmSync(dossierDe(id), { recursive: true, force: true });
  delete campagnes[id];
  garderCampagnes();
}
// Les vieilles campagnes s'effacent (au départ, puis chaque jour).
function menageCampagnes() {
  const t = Date.now();
  for (const [id, c] of Object.entries(campagnes)) if (t - (c.vu || 0) > OUBLI) { oublierCampagne(id); journal('campagne oubliée', id); }
}
chargerCampagnes();
menageCampagnes();
setInterval(menageCampagnes, 86400e3).unref();

// --- L'hôte ---
function fermerSalle(salle, raison) {
  if (!salles.has(salle.id)) return;
  salles.delete(salle.id);
  for (const r of salle.requetes.values()) fin(r.res, 502, 'L\'hôte a quitté la partie.');
  salle.requetes.clear();
  salle.flux?.end();
  clearTimeout(salle.fin);
  journal('salle fermée', salle.id, raison);
}
function ouvrirFlux(req, res, url) {
  // Völva 0.12.5 : un compte MJ (sa session), sinon la clé du relais.
  const s = req.headers.authorization ? compteDeSession(req) : null;
  if (req.headers.authorization && !s) return fin(res, 403, 'Session MJ finie : reconnecte-toi dans les Réglages de Völva.');
  if (s?.c.coupe) return fin(res, 403, 'Ton accès MJ à ce relais est coupé.');
  const parCompte = Boolean(s) && estMj(s.id, s.c);
  // Völva 0.12.10 : Völva ouvre toujours avec un compte (client=volva) ; la clé ne sert plus qu'à Saga.
  if (url.searchParams.get('client') === 'volva' && !parCompte) return fin(res, 403, 'Connecte-toi d\'abord : Réglages de Völva › Se connecter.');
  const parCle = CLE ? egal(url.searchParams.get('cle') || '', CLE) : !ADMIN;
  if (!parCompte && !parCle) return fin(res, 403, CLE ? 'Mauvaise clé de relais.' : 'Ce relais demande un compte.');
  // Saga 1.38 : une campagne ouvre toujours la même salle (son id), prouvée par son secret.
  const idCampagne = url.searchParams.get('campagne') || '';
  if (idCampagne) {
    const c = proprietaire(idCampagne, url.searchParams.get('cs') || '', true);
    if (c === false) return fin(res, 403, 'Cette campagne appartient à un autre MJ sur ce relais.');
    if (!c) return fin(res, 503, 'Le relais ne peut pas garder de nouvelle campagne (plein, ou identifiant invalide).');
    if (c.compte && comptes[c.compte]?.coupe) return fin(res, 403, 'L\'accès MJ de cette campagne est coupé sur ce relais.');
    if (parCompte) c.compte = s.id;
    c.vu = Date.now();
    nommer(idCampagne, c, url.searchParams.get('nom') || '');
    garderCampagnes();
  }
  // Reprendre sa salle après une coupure (même id, même secret), sinon en ouvrir une.
  let salle = salles.get(idCampagne || url.searchParams.get('salle') || '');
  if (salle && !idCampagne && !egal(url.searchParams.get('secret') || '', salle.secret)) salle = null;
  if (!salle) {
    if (salles.size >= MAX_SALLES) return fin(res, 503, 'Le relais est plein, réessaie plus tard.');
    const id = idCampagne || crypto.randomBytes(6).toString('base64url');
    salle = { id, secret: crypto.randomBytes(24).toString('base64url'), flux: null, requetes: new Map(), cache: new Map(), poidsCache: 0, fin: null };
    salles.set(id, salle);
    journal('salle ouverte', id, ipDe(req));
    if (idCampagne) annoncerTable(idCampagne).catch(() => {});
  }
  salle.flux?.end();
  clearTimeout(salle.fin);
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  salle.flux = res;
  envoyer(salle, 'salle', { salle: salle.id, secret: salle.secret, ...(idCampagne && campagnes[idCampagne]?.nom ? { nom: campagnes[idCampagne].nom } : {}) });
  const ping = setInterval(() => res.write(': ping\n\n'), 20e3);
  ping.unref?.();
  req.on('close', () => {
    clearInterval(ping);
    if (salle.flux !== res) return;
    salle.flux = null;
    // Saga 1.38 : les demandes en cours ne recevront plus rien (l'hôte a perdu le fil) : on les termine, pour que
    // les pages des amis et les téléphones le sachent et se reconnectent (sinon leur flux restait muet).
    for (const r of salle.requetes.values()) { clearTimeout(r.delai); fin(r.res, 502, 'L\'hôte s\'est déconnecté.'); }
    salle.requetes.clear();
    salle.fin = setTimeout(() => fermerSalle(salle, 'hôte parti'), GRACE);
    salle.fin.unref?.();
  });
}
// Ce que l'hôte répond : [{ rid, statut?, entetes?, morceau? (base64), fin? }]
async function reponses(req, res, url) {
  const salle = salles.get(url.searchParams.get('salle') || '');
  if (!salle || !egal(url.searchParams.get('secret') || '', salle.secret)) return fin(res, 403);
  const corps = await lire(req, MAX_CORPS_HOTE);
  let liste;
  try { liste = JSON.parse(corps.toString('utf8')); } catch { return fin(res, 400); }
  for (const m of Array.isArray(liste) ? liste : [liste]) {
    const r = salle.requetes.get(String(m?.rid || ''));
    if (!r) continue;
    if (m.statut && !r.res.headersSent) {
      const e = {};
      for (const [k, v] of Object.entries(m.entetes || {})) if (/^(content-type|cache-control|x-content-type-options|x-frame-options|referrer-policy|x-accel-buffering)$/i.test(k)) e[k] = String(v);
      r.res.writeHead(Math.max(100, Math.min(599, Number(m.statut) || 502)), e);
      clearTimeout(r.delai);
      r.cachable = r.cachable && Number(m.statut) === 200;
      r.type = e['content-type'] || e['Content-Type'] || '';
    }
    if (m.morceau) {
      const b = Buffer.from(String(m.morceau), 'base64');
      if (!r.res.headersSent) r.res.writeHead(200);
      r.res.write(b);
      if (r.cachable) { r.octets.push(b); r.poids += b.length; if (r.poids > 8 * 1024 * 1024) r.cachable = false; }
    }
    if (m.fin) {
      if (!r.res.headersSent) r.res.writeHead(502);
      r.res.end();
      salle.requetes.delete(r.rid);
      if (r.cachable && salle.poidsCache + r.poids <= MAX_CACHE) {
        salle.cache.set(r.cle, { entetes: { 'Content-Type': r.type || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' }, corps: Buffer.concat(r.octets) });
        salle.poidsCache += r.poids;
      }
    }
  }
  fin(res, 200, 'ok');
}

// --- Les amis : tout ce qui est sous /p/<salle>/ part à l'hôte ---
const CACHABLE = /^\/(saga|codicons|commun)\//;
// Relais v4 : un ami passe aussi par le nom court (https://<relais>/<nom>/…) : l'adresse reste courte, la
// page dit à l'hôte par quelle racine elle est venue (racine : '/<nom>' ou '' pour /p/<salle>).
async function ami(req, res, url, court = null) {
  const m = court ? [null, court.id, court.suite] : url.pathname.match(/^\/p\/([A-Za-z0-9_-]{4,32})(\/.*)?$/);
  const racine = court ? `/${court.nom}` : '';
  const salle = m && salles.get(m[1]);
  // Saga 1.38 : le lien d'une campagne sert à chaque séance ; entre deux, il le dit.
  // Saga 1.38.1 : entre deux séances, la page de la partie mène au compagnon (celui d'un PC ou d'un
  // téléphone déjà relié s'ouvre de son cache, hors séance).
  if (!salle?.flux && m && campagnes[m[1]] && req.method === 'GET' && (!m[2] || m[2] === '/')) { res.writeHead(302, { Location: `${m[2] ? '' : `${court ? court.nom : m[1]}/`}compagnon/`, 'Cache-Control': 'no-store' }); return res.end(); }
  if (!salle && m && campagnes[m[1]]) return fin(res, 503, 'La séance n\'est pas ouverte : reviens quand ton MJ la lance (le lien reste le même).');
  if (!salle) return fin(res, 404, 'Cette partie n\'existe pas ou est finie.');
  if (!m[2]) { res.writeHead(301, { Location: `${court ? court.nom : salle.id}/${url.search}` }); return res.end(); }
  if (!salle.flux) return fin(res, 503, 'L\'hôte s\'est déconnecté, réessaie dans un instant.');
  if (!['GET', 'POST'].includes(req.method)) return fin(res, 405);
  const chemin = m[2] + url.search;
  const cle = `${req.method} ${racine} ${chemin}`;
  if (req.method === 'GET' && CACHABLE.test(m[2]) && salle.cache.has(cle)) {
    const c = salle.cache.get(cle);
    res.writeHead(200, c.entetes);
    return res.end(c.corps);
  }
  if (salle.requetes.size >= MAX_EN_COURS) return fin(res, 503, 'Trop de demandes en même temps.');
  let corps = req.method === 'POST' ? await lire(req, MAX_CORPS_AMI) : Buffer.alloc(0);
  if (corps === null) return fin(res, 413);
  // Völva 0.12.8 : un joueur connecté à son compte rejoint avec lui. Le relais seul dit qui il est (le champ
  // « compte » venu du navigateur est jeté) ; le Völva du MJ ne le croit que venu par le relais.
  if (req.method === 'POST' && m[2] === '/rejoindre') {
    let d = null;
    try { d = JSON.parse(corps.toString('utf8')); } catch { /* pas du JSON : tel quel */ }
    if (d && typeof d === 'object' && !Array.isArray(d)) {
      delete d.compte;
      const s = compteDeSession(req);
      if (s) d.compte = { id: s.id, avatar: s.c.avatar || '' };
      corps = Buffer.from(JSON.stringify(d));
    }
  }
  const rid = crypto.randomBytes(9).toString('base64url');
  const r = { rid, res, cle, cachable: req.method === 'GET' && CACHABLE.test(m[2]), octets: [], poids: 0, delai: null };
  r.delai = setTimeout(() => { if (!res.headersSent) { salle.requetes.delete(rid); fin(res, 504, 'L\'hôte ne répond pas.'); } }, DELAI_TETE);
  salle.requetes.set(rid, r);
  res.on('close', () => {
    clearTimeout(r.delai);
    if (salle.requetes.delete(rid)) envoyer(salle, 'annuler', { rid });
  });
  const entetes = {};
  for (const k of ['content-type', 'x-jeton', 'x-compagnon', 'accept', 'last-event-id']) if (req.headers[k]) entetes[k] = String(req.headers[k]).slice(0, 512);
  envoyer(salle, 'requete', { rid, methode: req.method, chemin, entetes, ip: ipDe(req), corps: corps.length ? corps.toString('base64') : '', ...(racine ? { racine } : {}) });
}

// --- Völva 0.12 (relais v5) : les comptes joueur ---
// comptes.json : identifiant → { sel, empreinte (scrypt du mot de passe), email, parties (chiffrées avec la clé du
// serveur), sessions: [{ h (sha256 du jeton de session), fin }], reinit: { h, fin }, cree, vu }
// La clé du serveur : COMPTES_CLE, sinon un fichier .cle-comptes créé à côté des données (lisible par le seul
// utilisateur du service). Une copie de comptes.json seule ne dit rien des parties, et un mot de passe oublié
// ne fait rien perdre : le relais rouvre la liste après la réinitialisation par mail.
const FICHIER_COMPTES = path.join(DONNEES, 'comptes.json');
const SESSION = 120 * 86400e3, REINIT = 3600e3, MAX_PARTIES = 100, MAX_SESSIONS = 10;
let comptes = {};
try { comptes = JSON.parse(fs.readFileSync(FICHIER_COMPTES, 'utf8')) || {}; } catch { comptes = {}; }
function garderComptes() {
  fs.mkdirSync(DONNEES, { recursive: true });
  const tmp = `${FICHIER_COMPTES}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(comptes), { mode: 0o600 });
  fs.renameSync(tmp, FICHIER_COMPTES);
}
let cleServeur = null;
function cleComptes() {
  if (cleServeur) return cleServeur;
  if (process.env.COMPTES_CLE) return (cleServeur = crypto.createHash('sha256').update(process.env.COMPTES_CLE).digest());
  const f = path.join(DONNEES, '.cle-comptes');
  try { cleServeur = Buffer.from(fs.readFileSync(f, 'utf8').trim(), 'base64url'); } catch { /* pas encore */ }
  if (!cleServeur || cleServeur.length !== 32) {
    cleServeur = crypto.randomBytes(32);
    fs.mkdirSync(DONNEES, { recursive: true });
    fs.writeFileSync(f, cleServeur.toString('base64url'), { mode: 0o600 });
  }
  return cleServeur;
}
function chiffrer(objet) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', cleComptes(), iv);
  const corps = Buffer.concat([c.update(JSON.stringify(objet), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), corps]).toString('base64url');
}
function dechiffrer(texte) {
  if (!texte) return [];
  try {
    const b = Buffer.from(texte, 'base64url');
    const d = crypto.createDecipheriv('aes-256-gcm', cleComptes(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
  } catch { return []; }
}
const hacher = (t) => crypto.createHash('sha256').update(String(t)).digest('base64url');
const empreinteMdp = (mdp, sel) => crypto.scryptSync(String(mdp).normalize('NFC'), Buffer.from(sel, 'base64url'), 32).toString('base64url');
const ID_COMPTE = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const EMAIL = /^[^\s@<>"]{1,64}@[^\s@<>"]{1,180}\.[a-z]{2,24}$/i;
const mdpValide = (m) => typeof m === 'string' && m.length >= 8 && m.length <= 200;
function compteParEmail(email) { const e = String(email || '').toLowerCase(); return Object.keys(comptes).find((k) => comptes[k].email && comptes[k].email === e) || null; }
// Les essais : 8 ratés par quart d'heure pour un compte depuis une adresse, 30 par adresse, 30 créations par jour,
// 3 mails « mot de passe oublié » par heure et par compte.
const essais = new Map();
function trop(cle, max, duree) { const t = Date.now(); const l = (essais.get(cle) || []).filter((x) => t - x < duree); essais.set(cle, l); return l.length >= max; }
const noter = (cle) => { (essais.get(cle) || essais.set(cle, []).get(cle)).push(Date.now()); };
setInterval(() => { const t = Date.now(); for (const [k, l] of essais) if (!l.some((x) => t - x < 86400e3)) essais.delete(k); }, 600e3).unref();
// L'appareil d'une session, en clair pour le joueur (« Firefox · Android »), d'après son navigateur.
function appareilDe(req) {
  const ua = String(req.headers['user-agent'] || '');
  const nav = /Volva\//.test(ua) ? 'Völva' : /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Navigateur';
  const os = /iPhone|iPad/.test(ua) ? (/iPad/.test(ua) ? 'iPad' : 'iPhone') : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${nav} · ${os}` : nav;
}
function ouvrirSession(c, req) {
  const jeton = crypto.randomBytes(32).toString('base64url');
  const t = Date.now();
  c.sessions = [...(c.sessions || []).filter((s) => s.fin > t), { h: hacher(jeton), fin: t + SESSION, cree: t, vu: t, appareil: req ? appareilDe(req) : '' }].slice(-MAX_SESSIONS);
  c.vu = t;
  return jeton;
}
function compteDeSession(req) {
  const m = String(req.headers.authorization || '').match(/^Bearer ([A-Za-z0-9_-]{40,60})$/);
  if (!m) return null;
  const h = hacher(m[1]);
  const t = Date.now();
  for (const [id, c] of Object.entries(comptes)) {
    const s = (c.sessions || []).find((x) => egal(x.h, h) && x.fin > t);
    if (s) {
      // « Vu » à l'heure près : pas d'écriture du fichier à chaque requête.
      if (!s.vu || t - s.vu > 3600e3) { s.vu = t; garderComptes(); }
      return { id, c, h };
    }
  }
  return null;
}
// La liste chiffrée : { parties, oubliees }. Une partie oubliée ne revient pas toute seule depuis un appareil qui
// la connaît encore ; elle revient si le joueur rouvre son lien (ou la remet depuis Mon compte).
function listes(c) {
  const d = dechiffrer(c.parties);
  return Array.isArray(d) ? { parties: d, oubliees: [] } : { parties: d.parties || [], oubliees: d.oubliees || [] };
}
// La partie est-elle jouée en ce moment ? Son adresse finit par /p/<salle>/ ou /<nom court>/.
function idDeChemin(chemin) {
  const m = String(chemin).match(/\/p\/([A-Za-z0-9_-]+)\/$/) || String(chemin).match(/\/([a-z0-9-]{3,40})\/$/);
  if (!m) return '';
  return (String(chemin).includes('/p/') ? m[1] : parNom(m[1])) || '';
}
function enDirect(chemin) {
  const id = idDeChemin(chemin);
  return Boolean(id && salles.get(id)?.flux);
}
// Völva 0.12.7 : la prochaine séance et le sondage de dates d'une campagne (campagnes.json, en clair : des dates
// et des identifiants de compte). agenda = { prochaine, dates: [t], dispo: { compte: [t] }, rappel: t }
const DANS_UN_AN = 366 * 86400e3;
function normAgenda(d, avant = {}) {
  const t = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > Date.now() - 86400e3 && n < Date.now() + DANS_UN_AN ? n : 0; };
  const prochaine = t(d?.prochaine);
  const dates = [...new Set((Array.isArray(d?.dates) ? d.dates : []).map(t).filter(Boolean))].sort((a, b) => a - b).slice(0, 12);
  const dispo = {};
  for (const [k, l] of Object.entries(avant.dispo || {})) { const garde = l.filter((x) => dates.includes(x)); if (garde.length || l.length === 0) dispo[k] = garde; }
  return { prochaine, heure: d?.heure !== false, dates, dispo, rappel: prochaine && prochaine === avant.prochaine ? avant.rappel || 0 : 0, titre: String(d?.titre ?? '').replace(/[\x00-\x1f]/g, ' ').slice(0, 80) };
}
// Ce qu'un joueur en voit, sur la carte de la partie.
function agendaPour(chemin, compte) {
  const a = campagnes[idDeChemin(chemin)]?.agenda;
  if (!a || (!a.prochaine && !a.dates?.length)) return undefined;
  return { prochaine: a.prochaine > Date.now() - 6 * 3600e3 ? a.prochaine : 0, heure: a.heure !== false, titre: a.titre || '', dates: (a.dates || []).filter((x) => x > Date.now()), oui: a.dispo?.[compte] || null };
}
// Völva 0.12.8 : le MJ d'une partie (son compte), et sa page vue par ses joueurs.
function mjDe(chemin) {
  const k = campagnes[idDeChemin(chemin)]?.compte;
  return k && comptes[k] && estMj(k, comptes[k]) ? { id: k, avatar: comptes[k].avatar || '' } : undefined;
}
function pageMj(mj, lecteur) {
  const c = comptes[mj];
  if (!c || !estMj(mj, c)) return null;
  const ids = Object.keys(campagnes).filter((k) => campagnes[k].compte === mj);
  const stats = statsMj(c);
  // Les joueurs de chaque campagne : les comptes qui la suivent (leur personnage et son portrait).
  const tables = Object.fromEntries(ids.map((k) => [k, []]));
  for (const [cid, x] of Object.entries(comptes)) {
    let l = [];
    try { l = listes(x).parties; } catch { continue; }
    for (const p of l) { const k = idDeChemin(p.chemin); if (tables[k] && !tables[k].some((y) => y.id === cid)) tables[k].push({ id: cid, avatar: x.avatar || '', perso: p.perso || '', portrait: p.portrait || '', campagne: p.campagne || '', couverture: p.couverture || '' }); }
  }
  if (lecteur !== mj && !ids.some((k) => tables[k].some((y) => y.id === lecteur))) return null;
  const liste = ids.map((k) => {
    const x = campagnes[k];
    const st = stats[k] || {};
    const t = tables[k];
    return { nom: st.nom || t.find((y) => y.campagne)?.campagne || x.nom || '', couverture: t.find((y) => y.couverture)?.couverture || '', direct: Boolean(salles.get(k)?.flux),
      prochaine: x.agenda?.prochaine > Date.now() ? x.agenda.prochaine : 0, seances: (st.seances || []).length, joue: st.joue || 0, vu: x.vu || 0,
      joueurs: t.map(({ id, avatar, perso, portrait }) => ({ id, avatar, perso, portrait })) };
  }).sort((a, b) => Number(b.direct) - Number(a.direct) || b.vu - a.vu);
  return { id: mj, avatar: c.avatar || '', depuis: c.mj || c.cree || 0, campagnes: liste,
    seances: Object.values(stats).reduce((n, x) => n + (x.seances || []).length, 0), joue: Object.values(stats).reduce((n, x) => n + (x.joue || 0), 0),
    joueurs: new Set(liste.flatMap((x) => x.joueurs.map((y) => y.id))).size };
}
// Völva 0.12.9 : « La table est ouverte » sur le téléphone (Web Push, RFC 8291 et 8292, sans dépendance).
// Les clés VAPID du relais : VAPID_PUBLIQUE / VAPID_PRIVEE (base64url), sinon un fichier .vapid.json dans DONNEES.
const SERVICES_PUSH = /^https:\/\/([a-z0-9-]+\.)*(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)\//;
const b64u = (b) => Buffer.from(b).toString('base64url');
let vapid = null;
function clesVapid() {
  if (vapid) return vapid;
  let pub = process.env.VAPID_PUBLIQUE || '', priv = process.env.VAPID_PRIVEE || '';
  const f = path.join(DONNEES, '.vapid.json');
  if (!pub || !priv) {
    try { ({ pub, priv } = JSON.parse(fs.readFileSync(f, 'utf8'))); } catch {
      const e = crypto.createECDH('prime256v1');
      e.generateKeys();
      pub = b64u(e.getPublicKey()); priv = b64u(e.getPrivateKey());
      fs.mkdirSync(DONNEES, { recursive: true });
      fs.writeFileSync(f, JSON.stringify({ pub, priv }), { mode: 0o600 });
    }
  }
  const P = Buffer.from(pub, 'base64url');
  const cle = crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d: priv, x: b64u(P.subarray(1, 33)), y: b64u(P.subarray(33, 65)) }, format: 'jwk' });
  vapid = { pub, cle };
  return vapid;
}
// Le message chiffré pour un abonnement (aes128gcm, un seul bloc).
function chiffrerPush(ab, texte) {
  const ua = Buffer.from(ab.p256dh, 'base64url'), auth = Buffer.from(ab.auth, 'base64url');
  const e = crypto.createECDH('prime256v1');
  e.generateKeys();
  const as = e.getPublicKey();
  const partage = e.computeSecret(ua);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', partage, auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua, as]), 32));
  const sel = crypto.randomBytes(16);
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, sel, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, sel, Buffer.from('Content-Encoding: nonce\0'), 12));
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const corps = Buffer.concat([c.update(Buffer.concat([Buffer.from(texte, 'utf8'), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const tete = Buffer.alloc(21);
  sel.copy(tete, 0); tete.writeUInt32BE(4096, 16); tete[20] = as.length;
  return Buffer.concat([tete, as, corps]);
}
function jetonVapid(endpoint) {
  const { cle } = clesVapid();
  const contact = SMTP.de ? `mailto:${SMTP.de}` : (process.env.ADRESSE_PUBLIQUE || 'mailto:relais@volva.invalid');
  const morceaux = `${b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))}.${b64u(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: contact }))}`;
  return `${morceaux}.${b64u(crypto.sign('sha256', Buffer.from(morceaux), { key: cle, dsaEncoding: 'ieee-p1363' }))}`;
}
const PUSH_ESSAI = process.env.PUSH_ESSAI === '1'; // les essais : un faux service sur 127.0.0.1
const pushValide = (ab) => ab && typeof ab.endpoint === 'string' && ab.endpoint.length < 1000 && (SERVICES_PUSH.test(ab.endpoint) || (PUSH_ESSAI && /^http:\/\/127\.0\.0\.1:\d+\//.test(ab.endpoint)))
  && /^[A-Za-z0-9_-]{80,100}$/.test(String(ab.p256dh || '')) && /^[A-Za-z0-9_-]{16,30}$/.test(String(ab.auth || ''));
const abonnements = (c) => { const d = c.push ? dechiffrer(c.push) : []; return Array.isArray(d) ? d : []; };
async function envoyerPush(c, ab, message) {
  const r = await fetch(ab.endpoint, { method: 'POST', body: chiffrerPush(ab, JSON.stringify(message)), signal: AbortSignal.timeout(15000),
    headers: { TTL: '3600', Urgency: 'high', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Authorization: `vapid t=${jetonVapid(ab.endpoint)}, k=${clesVapid().pub}` } });
  // L'abonnement n'existe plus (le joueur a coupé, ou réinstallé) : on l'oublie.
  if (r.status === 404 || r.status === 410) { c.push = chiffrer(abonnements(c).filter((x) => x.endpoint !== ab.endpoint)); garderComptes(); }
  return r.status;
}
// Une table s'ouvre : chaque joueur qui suit la campagne et a activé les notifications (au plus une fois en 4 h).
async function annoncerTable(id) {
  const x = campagnes[id];
  if (!x || Date.now() - (x.annonce || 0) < 4 * 3600e3) return;
  x.annonce = Date.now();
  garderCampagnes();
  for (const [cid, c] of Object.entries(comptes)) {
    if (!c.push || cid === x.compte) continue;
    let p;
    try { p = listes(c).parties.find((y) => idDeChemin(y.chemin) === id); } catch { continue; }
    if (!p) continue;
    for (const ab of abonnements(c)) {
      envoyerPush(c, ab, { titre: 'La table est ouverte', texte: `${p.campagne || x.nom || 'Ta campagne'} : ton MJ a lancé la séance.`, chemin: p.chemin, tag: `table-${id}` })
        .then((st) => journal('notification', id, cid, st)).catch((err) => journal('notification non envoyée', cid, err.message));
    }
  }
}
// Le service worker de Mes parties (il ne fait qu'afficher les notifications) et son manifeste.
const SW_PARTIES = `self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch { /* vide */ }
  e.waitUntil(self.registration.showNotification(d.titre || 'Völva', { body: d.texte || '', tag: d.tag || 'volva', icon: '/comptes/icone.svg', badge: '/comptes/icone.svg', data: { chemin: d.chemin || '' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const c = e.notification.data && e.notification.data.chemin;
  e.waitUntil(clients.openWindow(c ? '/#ouvrir=' + encodeURIComponent(c) : '/'));
});
`;
// Le mail de rappel, la veille : à chaque compte qui suit la campagne, a un e-mail et n'a pas coupé les rappels.
const FUSEAU = process.env.FUSEAU || 'Europe/Paris';
async function envoyerRappels() {
  if (!SMTP.hote) return;
  const t = Date.now();
  for (const [id, x] of Object.entries(campagnes)) {
    const a = x.agenda;
    if (!a?.prochaine || a.rappel === a.prochaine || a.prochaine - t > 24 * 3600e3 || a.prochaine - t < 3600e3) continue;
    a.rappel = a.prochaine;
    garderCampagnes();
    const date = new Date(a.prochaine);
    const jour = date.toLocaleDateString('fr-FR', { timeZone: FUSEAU, weekday: 'long', day: 'numeric', month: 'long' });
    const heure = a.heure === false ? '' : date.toLocaleTimeString('fr-FR', { timeZone: FUSEAU, hour: '2-digit', minute: '2-digit' });
    const base = (process.env.ADRESSE_PUBLIQUE || '').replace(/\/+$/, '');
    for (const [cid, c] of Object.entries(comptes)) {
      if (!c.email || c.rappels === false) continue;
      let p;
      try { p = listes(c).parties.find((y) => idDeChemin(y.chemin) === id); } catch { continue; }
      if (!p) continue;
      const nom = p.campagne || x.nom || 'ta campagne';
      const texte = [`Bonjour ${cid},`, '', `Prochaine séance de ${nom}${a.titre ? ` (${a.titre})` : ''} : ${jour}${heure ? ` à ${heure}` : ''}.`,
        ...(base ? ['', `${base}${p.chemin}`] : []), '', 'Pour ne plus recevoir ces rappels : Mes parties › Mon compte.'].join('\n');
      try { await envoyerMail(c.email, `Völva : ${nom}, ${jour}${heure ? ` à ${heure}` : ''}`, texte); journal('rappel envoyé', id, cid); } catch (err) { journal('rappel non envoyé', cid, err.message); }
    }
  }
}
setInterval(() => { envoyerRappels().catch(() => {}); }, Number(process.env.RAPPELS_INTERVALLE) || 10 * 60e3).unref();
// Völva 0.12.5 : MJ = l'administrateur, ou un compte qu'il a fait MJ ; un MJ coupé ne l'est plus.
// Völva 0.12.10 : plus de différence entre MJ et joueur, tout compte peut mener (sauf s'il est coupé).
const estMj = (id, c) => Boolean(c) && !c.coupe;
const campagnesDe = (id) => Object.entries(campagnes).filter(([, x]) => x.compte === id).map(([k, x]) => ({ nom: x.nom || '', vu: x.vu || 0, direct: Boolean(salles.get(k)?.flux) }));
// Couper un MJ : ses salles ouvertes se ferment tout de suite.
function couperMj(id) { for (const [k, x] of Object.entries(campagnes)) if (x.compte === id && salles.get(k)) fermerSalle(salles.get(k), 'MJ coupé'); }
const statsMj = (c) => { const d = c.mjStats ? dechiffrer(c.mjStats) : {}; return d && !Array.isArray(d) ? d : {}; };
const nb = (v, max = 1e15) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.min(Number(v), max) : 0);
function normStatsMj(d) {
  if (!ID_CAMPAGNE.test(String(d.campagne || ''))) return null;
  const jours = {};
  for (const [k, j] of Object.entries(d.jours && typeof d.jours === 'object' ? d.jours : {}).slice(-800)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(k) && j && typeof j === 'object') jours[k] = { prep: nb(j.prep, 864e5), joue: nb(j.joue, 864e5), des: nb(j.des, 1e6), critiques: nb(j.critiques, 1e6) };
  }
  return {
    campagne: d.campagne, nom: String(d.nom || '').replace(/[\x00-\x1f]/g, ' ').slice(0, 80), maj: Date.now(),
    prep: nb(d.prep), joue: nb(d.joue), des: nb(d.des), critiques: nb(d.critiques), echecs: nb(d.echecs), degats: nb(d.degats), joueurs: nb(d.joueurs, 1000),
    seances: (Array.isArray(d.seances) ? d.seances : []).slice(-400).map((x) => ({ debut: nb(x?.debut), duree: nb(x?.duree, 864e5), des: nb(x?.des, 1e6) })).filter((x) => x.debut),
    jours,
  };
}
const vueCompte = (id, c, h) => ({ id, email: c.email || '', avatar: c.avatar || '', mj: estMj(id, c), admin: Boolean(ADMIN) && id === ADMIN, ...(estMj(id, c) ? { campagnesMj: campagnesDe(id), statsMj: Object.values(statsMj(c)) } : {}), ...((l) => ({ ...l, parties: l.parties.map((x) => ({ ...x, direct: enDirect(x.chemin), agenda: agendaPour(x.chemin, id), mj: mjDe(x.chemin) })) }))(listes(c)), mail: Boolean(SMTP.hote), rappels: c.rappels !== false, notifications: c.push ? abonnements(c).map((x) => ({ endpoint: x.endpoint, appareil: x.appareil, cree: x.cree })) : [], cree: c.cree,
  sessions: (c.sessions || []).filter((s) => s.fin > Date.now()).map((s) => ({ id: s.h.slice(0, 12), appareil: s.appareil || 'Appareil', cree: s.cree || 0, vu: s.vu || s.cree || 0, actuelle: s.h === h })).sort((a, b) => b.vu - a.vu) });
function normPartie(p) {
  const chemin = String(p?.chemin || '');
  if (!/^(\/[A-Za-z0-9._-]+)*\/(p\/[A-Za-z0-9_-]{4,32}|[a-z0-9-]{3,40})\/$/.test(chemin)) return null;
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(String(p?.jeton || ''))) return null;
  const t = (v, n) => String(v ?? '').replace(/[\x00-\x1f]/g, ' ').slice(0, n);
  // Les vignettes (couverture de la campagne, portrait du personnage) : de petites images que la page a réduites.
  const img = (v, n) => (typeof v === 'string' && new RegExp(`^data:image/(webp|jpeg);base64,[A-Za-z0-9+/=]{20,${n}}$`).test(v) ? v : undefined);
  // Völva 0.12.8 : ses succès dans la campagne (pour son profil), tels que la page les a reçus.
  const succes = Array.isArray(p.succes) ? p.succes.slice(0, 40).filter((x) => /^[a-z0-9-]{2,40}$/.test(String(x?.id))).map((x) => ({ id: x.id, nom: t(x.nom, 60), texte: t(x.texte, 120), obtenu: Math.max(0, Math.round(Number(x.obtenu)) || 0) })) : undefined;
  return { chemin, jeton: String(p.jeton), campagne: t(p.campagne, 80), perso: t(p.perso, 60), joueur: t(p.joueur, 24), vu: Date.now(), couverture: img(p.couverture, 40000), portrait: img(p.portrait, 12000), succes };
}

// Le mail « mot de passe oublié » : un petit client SMTP (TLS direct, port 465), sans dépendance.
//   SMTP_HOTE, SMTP_PORT (465), SMTP_UTILISATEUR, SMTP_MDP, SMTP_DE (l'expéditeur) ; ADRESSE_PUBLIQUE (https://…)
const SMTP = { hote: process.env.SMTP_HOTE || '', port: Number(process.env.SMTP_PORT) || 465, utilisateur: process.env.SMTP_UTILISATEUR || '', mdp: process.env.SMTP_MDP || '', tls: process.env.SMTP_TLS !== 'non', de: process.env.SMTP_DE || process.env.SMTP_UTILISATEUR || '' };
function envoyerMail(a, sujet, texte) {
  return new Promise((resoudre, rejeter) => {
    // SMTP_TLS=non : un serveur de mail sur la même machine, sans chiffrement (sinon TLS direct, le port 465).
    const s = SMTP.tls ? require('node:tls').connect({ host: SMTP.hote, port: SMTP.port, servername: SMTP.hote }) : require('node:net').connect({ host: SMTP.hote, port: SMTP.port });
    s.setTimeout(20e3, () => { s.destroy(); rejeter(new Error('SMTP : délai dépassé')); });
    const b64 = (x) => Buffer.from(x, 'utf8').toString('base64');
    const corps = [
      `From: Völva <${SMTP.de}>`, `To: <${a}>`, `Subject: =?UTF-8?B?${b64(sujet)}?=`, `Date: ${new Date().toUTCString()}`,
      `Message-ID: <${crypto.randomBytes(12).toString('hex')}@${SMTP.de.split('@')[1] || 'volva'}>`,
      'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '',
      b64(texte).replace(/.{76}/g, '$&\r\n'),
    ].join('\r\n');
    const etapes = [
      [220, () => `EHLO ${SMTP.de.split('@')[1] || 'volva'}`], [250, () => 'AUTH LOGIN'], [334, () => b64(SMTP.utilisateur)], [334, () => b64(SMTP.mdp)],
      [235, () => `MAIL FROM:<${SMTP.de}>`], [250, () => `RCPT TO:<${a}>`], [250, () => 'DATA'], [354, () => `${corps}\r\n.`], [250, () => 'QUIT'],
    ];
    let tampon = '', i = 0;
    s.on('data', (d) => {
      tampon += d.toString('utf8');
      const lignes = tampon.split('\r\n');
      tampon = lignes.pop();
      for (const l of lignes) {
        if (/^\d{3}-/.test(l)) continue; // une réponse sur plusieurs lignes : on attend la dernière
        const code = Number(l.slice(0, 3));
        if (i >= etapes.length) { s.end(); resoudre(); return; }
        if (code !== etapes[i][0]) { s.destroy(); rejeter(new Error(`SMTP : ${l.slice(0, 120)}`)); return; }
        s.write(`${etapes[i][1]()}\r\n`);
        i += 1;
      }
    });
    s.on('error', rejeter);
    s.on('end', () => resoudre());
  });
}
function adressePublique(req) {
  if (process.env.ADRESSE_PUBLIQUE) return process.env.ADRESSE_PUBLIQUE.replace(/\/+$/, '');
  // Derrière Caddy (CONFIANCE_PROXY=1) l'en-tête Host est celui du site ; sinon on ne s'y fie pas.
  if (CONFIANCE_PROXY && /^[a-z0-9.-]+(:\d+)?$/i.test(String(req.headers.host || ''))) return `https://${req.headers.host}`;
  return '';
}

let fichiersPage = {};
function lireFichier(nom) { if (!(nom in fichiersPage)) { try { fichiersPage[nom] = fs.readFileSync(path.join(__dirname, nom)); } catch { fichiersPage[nom] = null; } } return fichiersPage[nom]; }
//   GET  /  (et /mes-parties)  la page « Mes parties » ; GET /comptes/page.js son code
//   GET  /comptes/etat                    { comptes: true, mail } : ce relais connaît les comptes
//   POST /comptes/creer      { id, mdp, email? }      → { session, compte }
//   POST /comptes/connexion  { id (ou e-mail), mdp }  → { session, compte }
//   POST /comptes/oubli      { id (ou e-mail) }       → 200 toujours (un mail part si le compte a un e-mail)
//   POST /comptes/reinit     { jeton, mdp }           → { session, compte }
//   (avec Authorization: Bearer <session>)
//   GET  /comptes/moi                                 → { compte }
//   POST /comptes/parties    { ajouter, appareil? } | { oublier | remettre | effacer: chemin }   → { compte }
//   POST /comptes/avatar     { avatar: data:image/webp;base64,… | '' }  → { compte }
//   POST /comptes/sessions   { fermer: id } | { autres: true }    → { compte } (les appareils connectés)
//   POST /comptes/reglages   { mdp (l'actuel), identifiant?, email?, nouveau? }
//   POST /comptes/deconnexion · POST /comptes/supprimer { mdp }
async function routeComptes(req, res, url) {
  const p = url.pathname;
  const ip = ipDe(req);
  if (req.method === 'GET' && p === '/comptes/etat') return json(res, 200, { comptes: true, mail: Boolean(SMTP.hote), version: 11 });
  if (req.method === 'GET' && p === '/comptes/page.js') {
    const f = lireFichier('mes-parties.js');
    if (!f) return fin(res, 404);
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    return res.end(f);
  }
  if (req.method === 'GET' && p === '/comptes/sw.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    return res.end(SW_PARTIES);
  }
  if (req.method === 'GET' && p === '/comptes/manifest.json') {
    res.writeHead(200, { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(JSON.stringify({ name: 'Völva · Mes parties', short_name: 'Völva', start_url: '/', scope: '/', display: 'standalone', background_color: '#0e0f16', theme_color: '#0e0f16', icons: [{ src: '/comptes/icone.svg', sizes: 'any', type: 'image/svg+xml' }] }));
  }
  if (req.method === 'GET' && p === '/comptes/icone.svg') {
    const m = String(lireFichier('mes-parties.html') || '').match(/data:image\/svg\+xml;base64,([A-Za-z0-9+/=]+)/);
    if (!m) return fin(res, 404);
    res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'max-age=86400' });
    return res.end(Buffer.from(m[1], 'base64'));
  }
  if (req.method === 'GET' && p === '/comptes/push-cle') return json(res, 200, { cle: clesVapid().pub });
  if (req.method === 'GET' && p === '/comptes/mj') {
    const s = compteDeSession(req);
    if (!s) return fin(res, 401, 'Connecte-toi.');
    const v = pageMj(String(url.searchParams.get('id') || '').toLowerCase(), s.id);
    return v ? json(res, 200, { mj: v }) : fin(res, 404, 'Ce MJ ne mène aucune de tes parties.');
  }
  if (req.method === 'GET' && p === '/comptes/moi') {
    const s = compteDeSession(req);
    return s ? json(res, 200, { compte: vueCompte(s.id, s.c, s.h) }) : fin(res, 401, 'Connecte-toi.');
  }
  const m = p.match(/^\/comptes\/(creer|connexion|oubli|reinit|parties|reglages|deconnexion|sessions|avatar|supprimer|admin|mj-stats|agenda|push)$/);
  if (!m || req.method !== 'POST') return fin(res, 404);
  const corps = await lire(req, m[1] === 'avatar' || m[1] === 'parties' ? 96 * 1024 : m[1] === 'mj-stats' ? 160 * 1024 : 16 * 1024);
  let d = {};
  try { d = corps && corps.length ? JSON.parse(corps.toString('utf8')) : {}; } catch { return fin(res, 400); }
  if (!d || typeof d !== 'object') return fin(res, 400);
  const quel = (x) => { const v = String(x || '').trim().toLowerCase(); return v.includes('@') ? compteParEmail(v) : v; };

  if (m[1] === 'creer') {
    const id = String(d.id || '').trim().toLowerCase();
    const email = String(d.email || '').trim().toLowerCase();
    if (!ID_COMPTE.test(id)) return fin(res, 400, 'Identifiant : 3 à 32 lettres minuscules, chiffres, point, tiret.');
    if (!mdpValide(d.mdp)) return fin(res, 400, 'Mot de passe : 8 caractères au moins.');
    if (email && !EMAIL.test(email)) return fin(res, 400, 'Adresse e-mail mal écrite.');
    if (comptes[id]) return fin(res, 409, 'Cet identifiant est déjà pris.');
    if (email && compteParEmail(email)) return fin(res, 409, 'Cette adresse e-mail a déjà un compte.');
    if (Object.keys(comptes).length >= MAX_COMPTES) return fin(res, 507, 'Ce relais n\'accepte plus de nouveaux comptes.');
    if (trop(`creer|${ip}`, 30, 86400e3)) return fin(res, 429, 'Trop de comptes créés depuis cette adresse aujourd\'hui.');
    noter(`creer|${ip}`);
    const sel = crypto.randomBytes(16).toString('base64url');
    const c = comptes[id] = { sel, empreinte: empreinteMdp(d.mdp, sel), email, parties: chiffrer({ parties: [], oubliees: [] }), sessions: [], cree: Date.now(), vu: Date.now() };
    const session = ouvrirSession(c, req);
    garderComptes();
    journal('compte créé', id);
    return json(res, 201, { session, compte: vueCompte(id, c, hacher(session)) });
  }
  if (m[1] === 'connexion') {
    const id = quel(d.id);
    if (trop(`rate|${id}|${ip}`, 8, 900e3) || trop(`rate|${ip}`, 30, 900e3)) return fin(res, 429, 'Trop d\'essais : réessaie dans un quart d\'heure.');
    const c = id && comptes[id];
    if (!c || !egal(empreinteMdp(d.mdp || '', c.sel), c.empreinte)) { noter(`rate|${id}|${ip}`); noter(`rate|${ip}`); return fin(res, 401, 'Identifiant ou mot de passe incorrect.'); }
    const session = ouvrirSession(c, req);
    garderComptes();
    return json(res, 200, { session, compte: vueCompte(id, c, hacher(session)) });
  }
  if (m[1] === 'oubli') {
    if (!SMTP.hote) return fin(res, 503, 'Ce relais n\'envoie pas de mail : demande à ton MJ.');
    const base = adressePublique(req);
    if (!base) return fin(res, 503, 'Adresse publique du relais inconnue (ADRESSE_PUBLIQUE).');
    const id = quel(d.id);
    const c = id && comptes[id];
    // Même réponse que le compte existe ou non : la page ne dit pas qui a un compte.
    if (c?.email && !trop(`oubli|${id}`, 3, 3600e3) && !trop(`oubli|${ip}`, 10, 3600e3)) {
      noter(`oubli|${id}`); noter(`oubli|${ip}`);
      const jeton = crypto.randomBytes(32).toString('base64url');
      c.reinit = { h: hacher(jeton), fin: Date.now() + REINIT };
      garderComptes();
      envoyerMail(c.email, 'Völva : nouveau mot de passe',
        `Bonjour,\n\nQuelqu'un (sans doute toi) a demandé un nouveau mot de passe pour le compte « ${id} ».\nPour le choisir, ouvre ce lien dans l'heure :\n\n${base}/?reinit=${jeton}\n\nSi ce n'est pas toi, ne fais rien : ton mot de passe ne change pas.\n\nVölva`)
        .then(() => journal('mail de réinitialisation envoyé', id)).catch((err) => journal('mail', err.message));
    }
    return json(res, 200, { ok: true });
  }
  if (m[1] === 'reinit') {
    if (!mdpValide(d.mdp)) return fin(res, 400, 'Mot de passe : 8 caractères au moins.');
    if (trop(`reinit|${ip}`, 20, 3600e3)) return fin(res, 429, 'Trop d\'essais.');
    const h = hacher(String(d.jeton || ''));
    const id = Object.keys(comptes).find((k) => comptes[k].reinit && egal(comptes[k].reinit.h, h) && comptes[k].reinit.fin > Date.now());
    if (!id) { noter(`reinit|${ip}`); return fin(res, 410, 'Ce lien n\'est plus valable : redemande un mail.'); }
    const c = comptes[id];
    c.sel = crypto.randomBytes(16).toString('base64url');
    c.empreinte = empreinteMdp(d.mdp, c.sel);
    delete c.reinit;
    c.sessions = [];
    const session = ouvrirSession(c, req);
    garderComptes();
    journal('mot de passe réinitialisé', id);
    return json(res, 200, { session, compte: vueCompte(id, c, hacher(session)) });
  }
  // La suite demande une session.
  const s = compteDeSession(req);
  if (!s) return fin(res, 401, 'Connecte-toi.');
  const { id, c } = s;
  const vue = () => json(res, 200, { compte: vueCompte(id, c, s.h) });
  if (m[1] === 'parties') {
    let { parties, oubliees } = listes(c);
    if (d.ajouter) {
      const n = normPartie(d.ajouter);
      if (!n) return fin(res, 400, 'Partie mal formée.');
      // Envoyée par Mes parties à la connexion (une partie gardée par ce navigateur) : pas si le joueur l'a oubliée.
      if (d.appareil && oubliees.some((x) => x.chemin === n.chemin)) return vue();
      const avant = parties.find((x) => x.chemin === n.chemin);
      // Une séance jouée de plus : la page l'envoie quand la table est ouverte, une fois par jour au plus.
      const jour = new Date().toISOString().slice(0, 10);
      const seances = (avant?.seances || 0) + (d.enSeance && avant?.jour !== jour ? 1 : 0);
      const garde = (k) => n[k] || avant?.[k] || '';
      parties = [{ ...avant, ...n, perso: garde('perso'), campagne: garde('campagne'), couverture: garde('couverture'), portrait: garde('portrait'), succes: n.succes || avant?.succes || [], seances, jour: d.enSeance ? jour : avant?.jour || '' }, ...parties.filter((x) => x.chemin !== n.chemin)].slice(0, MAX_PARTIES);
      oubliees = oubliees.filter((x) => x.chemin !== n.chemin);
    } else if (typeof d.oublier === 'string') {
      const x = parties.find((y) => y.chemin === d.oublier);
      parties = parties.filter((y) => y.chemin !== d.oublier);
      if (x) oubliees = [x, ...oubliees.filter((y) => y.chemin !== x.chemin)].slice(0, MAX_PARTIES);
    } else if (typeof d.remettre === 'string') {
      const x = oubliees.find((y) => y.chemin === d.remettre);
      oubliees = oubliees.filter((y) => y.chemin !== d.remettre);
      if (x) parties = [{ ...x, vu: Date.now() }, ...parties].slice(0, MAX_PARTIES);
    } else if (typeof d.effacer === 'string') oubliees = oubliees.filter((y) => y.chemin !== d.effacer);
    c.parties = chiffrer({ parties, oubliees });
    garderComptes();
    return vue();
  }
  // La photo de profil : une petite image carrée (la page la réduit à 128 px), ou rien.
  if (m[1] === 'avatar') {
    const a = String(d.avatar || '');
    if (a && !/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]{100,48000}$/.test(a)) return fin(res, 400, 'Image refusée : trop lourde ou d\'un format inconnu.');
    c.avatar = a;
    garderComptes();
    return vue();
  }
  if (m[1] === 'deconnexion') { c.sessions = (c.sessions || []).filter((x) => x.h !== s.h); garderComptes(); return json(res, 200, { ok: true }); }
  // Fermer un appareil connecté (par son id, les 12 premiers signes de l'empreinte), ou tous les autres.
  if (m[1] === 'sessions') {
    c.sessions = (c.sessions || []).filter((x) => x.h === s.h || (d.autres ? false : x.h.slice(0, 12) !== String(d.fermer || '')));
    garderComptes();
    return vue();
  }
  // Völva 0.12.6 : les chiffres d'une campagne du MJ (temps, dés, séances, jours), gardés chiffrés sur son compte.
  if (m[1] === 'mj-stats') {
    if (!estMj(id, c)) return fin(res, 403, 'Ce compte n\'est pas un compte MJ sur ce relais.');
    const x = normStatsMj(d);
    if (!x) return fin(res, 400);
    const toutes = { ...statsMj(c), [x.campagne]: x };
    c.mjStats = chiffrer(Object.fromEntries(Object.entries(toutes).sort((a, b) => b[1].maj - a[1].maj).slice(0, MAX_CAMPAGNES)));
    garderComptes();
    return json(res, 200, { ok: true });
  }
  // Völva 0.12.7 : ses disponibilités pour le sondage d'une partie { chemin, oui: [t] } ; les rappels { rappels }.
  if (m[1] === 'agenda') {
    if ('rappels' in d) { c.rappels = Boolean(d.rappels); garderComptes(); }
    if (typeof d.chemin === 'string') {
      if (!listes(c).parties.some((x) => x.chemin === d.chemin)) return fin(res, 404, 'Partie inconnue.');
      const a = campagnes[idDeChemin(d.chemin)]?.agenda;
      if (!a?.dates?.length) return fin(res, 404, 'Pas de sondage pour cette partie.');
      a.dispo = { ...a.dispo, [id]: [...new Set((Array.isArray(d.oui) ? d.oui : []).map(Number).filter((x) => a.dates.includes(x)))] };
      garderCampagnes();
    }
    return vue();
  }
  // Völva 0.12.9 : les notifications sur cet appareil. { abonner: {endpoint, p256dh, auth}, appareil } | { desabonner: endpoint } | { essai: true }
  if (m[1] === 'push') {
    let l = abonnements(c);
    if (d.abonner) {
      if (!pushValide(d.abonner)) return fin(res, 400, 'Abonnement refusé.');
      const ab = { endpoint: d.abonner.endpoint, p256dh: d.abonner.p256dh, auth: d.abonner.auth, appareil: String(d.appareil || appareilDe(req) || '').slice(0, 60), cree: Date.now() };
      l = [ab, ...l.filter((x) => x.endpoint !== ab.endpoint)].slice(0, 8);
    } else if (typeof d.desabonner === 'string') l = l.filter((x) => x.endpoint !== d.desabonner);
    c.push = l.length ? chiffrer(l) : undefined;
    garderComptes();
    if (d.essai) for (const ab of l.filter((x) => !d.abonner || x.endpoint === d.abonner.endpoint)) await envoyerPush(c, ab, { titre: 'Völva', texte: 'Les notifications marchent sur cet appareil.', tag: 'essai' }).catch(() => {});
    return vue();
  }
  // Völva 0.12.5 : l'administrateur fait d'un compte un MJ, ou coupe un MJ. { } → la liste ; { id, mj } ; { id, coupe }
  if (m[1] === 'admin') {
    if (!ADMIN || id !== ADMIN) return fin(res, 403, 'Réservé à l\'administrateur du relais.');
    const cible = typeof d.id === 'string' ? comptes[d.id] : null;
    if (typeof d.id === 'string') {
      if (!cible) return fin(res, 404, 'Compte inconnu.');
      if (d.id === ADMIN) return fin(res, 400, 'L\'administrateur reste MJ.');
      if ('mj' in d) { cible.mj = d.mj ? Date.now() : 0; if (!d.mj) couperMj(d.id); journal(d.mj ? 'MJ ajouté' : 'MJ retiré', d.id); }
      if ('coupe' in d) { cible.coupe = d.coupe ? Date.now() : 0; if (d.coupe) couperMj(d.id); journal(d.coupe ? 'MJ coupé' : 'MJ rétabli', d.id); }
      garderComptes();
    }
    return json(res, 200, { comptes: Object.entries(comptes).map(([k, x]) => ({ id: k, avatar: x.avatar || '', mj: estMj(k, x), coupe: Boolean(x.coupe), admin: k === ADMIN, cree: x.cree || 0, vu: x.vu || 0, campagnes: campagnesDe(k) })).sort((a, b) => Number(b.admin) - Number(a.admin) || Number(Boolean(b.mj || b.coupe)) - Number(Boolean(a.mj || a.coupe)) || b.vu - a.vu) });
  }
  // Changer ses réglages ou supprimer son compte : le mot de passe actuel d'abord.
  if (trop(`rate|${id}|${ip}`, 8, 900e3)) return fin(res, 429, 'Trop d\'essais : réessaie dans un quart d\'heure.');
  if (!egal(empreinteMdp(d.mdp || '', c.sel), c.empreinte)) { noter(`rate|${id}|${ip}`); return fin(res, 401, 'Mot de passe actuel incorrect.'); }
  if (m[1] === 'supprimer') { delete comptes[id]; garderComptes(); journal('compte supprimé', id); return json(res, 200, { ok: true }); }
  if (m[1] === 'reglages') {
    // Changer d'identifiant : le compte change de clé, la liste et les sessions suivent.
    let cle = id;
    if (d.identifiant && String(d.identifiant).trim().toLowerCase() !== id) {
      cle = String(d.identifiant).trim().toLowerCase();
      if (!ID_COMPTE.test(cle)) return fin(res, 400, 'Identifiant : 3 à 32 lettres minuscules, chiffres, point, tiret.');
      if (comptes[cle]) return fin(res, 409, 'Cet identifiant est déjà pris.');
      if (id === ADMIN) return fin(res, 400, 'L\'administrateur du relais garde son identifiant (RELAIS_ADMIN).');
    }
    if ('email' in d) {
      const email = String(d.email || '').trim().toLowerCase();
      if (email && !EMAIL.test(email)) return fin(res, 400, 'Adresse e-mail mal écrite.');
      if (email && compteParEmail(email) && compteParEmail(email) !== id) return fin(res, 409, 'Cette adresse e-mail a déjà un compte.');
      c.email = email;
    }
    if (d.nouveau) {
      if (!mdpValide(d.nouveau)) return fin(res, 400, 'Nouveau mot de passe : 8 caractères au moins.');
      c.sel = crypto.randomBytes(16).toString('base64url');
      c.empreinte = empreinteMdp(d.nouveau, c.sel);
      c.sessions = (c.sessions || []).filter((x) => x.h === s.h);
    }
    if (cle !== id) {
      comptes[cle] = c; delete comptes[id]; journal('compte renommé', id, '→', cle);
      for (const x of Object.values(campagnes)) { if (x.compte === id) x.compte = cle; if (x.agenda?.dispo?.[id]) { x.agenda.dispo[cle] = x.agenda.dispo[id]; delete x.agenda.dispo[id]; } }
      garderCampagnes();
    }
    garderComptes();
    return json(res, 200, { compte: vueCompte(cle, c, s.h) });
  }
  return fin(res, 404);
}

const serveur = http.createServer({ headersTimeout: 15e3, requestTimeout: 0, maxHeaderSize: 8192 }, (req, res) => {
  const url = new URL(req.url, 'http://relais');
  if (!permis(ipDe(req))) return fin(res, 429, 'Doucement !');
  const p = url.pathname;
  const suite = (x) => Promise.resolve(x).catch((err) => { journal('erreur', err.message); fin(res, 500); });
  if (req.method === 'GET' && p === '/hote/ouvrir') return ouvrirFlux(req, res, url);
  if (req.method === 'POST' && p === '/hote/reponse') return suite(reponses(req, res, url));
  if (p.startsWith('/p/')) return suite(ami(req, res, url));
  if (p.startsWith('/campagne/')) return suite(coffre(req, res, url));
  if (p.startsWith('/comptes/')) return suite(routeComptes(req, res, url));
  // Völva 0.8 : https://<relais>/<nom> mène à la campagne qui porte ce nom court.
  // Relais v4 : la partie se joue sous ce nom (plus de renvoi vers /p/<id>/ : l'adresse reste courte).
  const court = p.match(/^\/([a-z0-9-]{3,40})(\/.*)?$/);
  if (court && !NOMS_PRIS.has(court[1])) {
    const id = parNom(court[1]);
    if (!id) return fin(res, 404, 'Cette campagne n\'existe pas sur ce relais.');
    return suite(ami(req, res, url, { id, nom: court[1], suite: court[2] || '' }));
  }
  if (req.method === 'GET' && (p === '/' || p === '/mes-parties')) {
    const pageMesParties = lireFichier('mes-parties.html');
    if (!pageMesParties) return fin(res, 200, 'Relais de Saga. Ouvre le lien que ton MJ t\'a donné.');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'" });
    return res.end(pageMesParties);
  }
  if (req.method === 'GET' && p === '/sante') return fin(res, 200, JSON.stringify({ ok: true, salles: salles.size, cle: Boolean(CLE), campagnes: Object.keys(campagnes).length, version: 11, comptes: Object.keys(comptes).length, mj: Object.keys(comptes).filter((k) => estMj(k, comptes[k])).length }));
  return fin(res, 404);
});

// --- Saga 1.38 : le coffre d'une campagne ---
//   GET    /campagne/<id>/etat                          { direct, depot } : la séance est-elle ouverte ?
//   PUT    /campagne/<id>/coffre/<boite>?cs=            Saga dépose la copie (chiffrée) d'un joueur
//   GET    /campagne/<id>/coffre/<boite>                 son téléphone la relit (connaître la boîte suffit)
//   DELETE /campagne/<id>/coffre/<boite>?cs=            Saga retire une boîte (un téléphone coupé)
//   POST   /campagne/<id>/coffre/<boite>/proposition     le téléphone propose un changement (chiffré)
//   GET    /campagne/<id>/propositions?cs=              Saga relève les propositions { boite: [texte] }
//   DELETE /campagne/<id>/propositions?cs=&boites=a,b   …puis les efface
//   DELETE /campagne/<id>?cs=                           Saga oublie la campagne
const ID_BOITE = /^[A-Za-z0-9_-]{20,48}$/;
async function coffre(req, res, url) {
  const m = url.pathname.match(/^\/campagne\/([A-Za-z0-9_-]{16,32})(?:\/(etat|agenda|propositions|coffre\/([A-Za-z0-9_-]{20,48})(\/proposition)?))?$/);
  if (!m) return fin(res, 404);
  const [, id, quoi = '', boite = '', prop = ''] = m;
  const c = campagnes[id];
  if (!c) return fin(res, 404, 'Campagne inconnue.');
  const mj = () => { const x = proprietaire(id, url.searchParams.get('cs') || String(req.headers['x-campagne'] || '')) || null; return x && x.compte && comptes[x.compte]?.coupe ? null : x; };
  const dossier = dossierDe(id);
  const copie = boite ? path.join(dossier, `${boite}.copie`) : '';
  const props = boite ? path.join(dossier, `${boite}.prop.json`) : '';

  if (quoi === 'etat' && req.method === 'GET') return json(res, 200, { direct: Boolean(salles.get(id)?.flux), depot: c.depot || 0, prochaine: c.agenda?.prochaine || 0 });
  // Völva 0.12.7 : le MJ fixe la prochaine séance et propose des dates ; il relit les réponses (avec la photo).
  if (quoi === 'agenda') {
    if (!mj()) return fin(res, 403);
    if (req.method === 'PUT') {
      const corps = await lire(req, 8 * 1024);
      let d = null;
      try { d = JSON.parse(String(corps || '')); } catch { return fin(res, 400); }
      c.agenda = normAgenda(d, c.agenda || {});
      garderCampagnes();
    } else if (req.method !== 'GET') return fin(res, 405);
    const a = c.agenda || { prochaine: 0, dates: [], dispo: {} };
    return json(res, 200, { prochaine: a.prochaine, titre: a.titre || '', dates: a.dates, reponses: Object.entries(a.dispo || {}).map(([k, oui]) => ({ compte: k, avatar: comptes[k]?.avatar || '', oui })) });
  }
  if (!quoi && req.method === 'DELETE') {
    if (!mj()) return fin(res, 403);
    if (salles.get(id)) fermerSalle(salles.get(id), 'campagne oubliée');
    oublierCampagne(id);
    journal('campagne oubliée par son MJ', id);
    return json(res, 200, { ok: true });
  }
  if (quoi === 'propositions') {
    if (!mj()) return fin(res, 403);
    if (req.method === 'GET') {
      const out = {};
      let liste = [];
      try { liste = fs.readdirSync(dossier).filter((f) => f.endsWith('.prop.json')); } catch { /* aucune */ }
      for (const f of liste) {
        try { const l = JSON.parse(fs.readFileSync(path.join(dossier, f), 'utf8')); if (Array.isArray(l) && l.length) out[f.slice(0, -10)] = l; } catch { /* abîmé */ }
      }
      return json(res, 200, out);
    }
    if (req.method === 'DELETE') {
      for (const b of String(url.searchParams.get('boites') || '').split(',')) if (ID_BOITE.test(b)) fs.rmSync(path.join(dossier, `${b}.prop.json`), { force: true });
      return json(res, 200, { ok: true });
    }
    return fin(res, 405);
  }
  if (boite && !prop) {
    if (req.method === 'GET') {
      let st;
      try { st = fs.statSync(copie); } catch { return fin(res, 404, 'Rien de déposé pour l\'instant.'); }
      const etiquette = `"${st.size}-${Math.round(st.mtimeMs)}"`;
      if (req.headers['if-none-match'] === etiquette) { res.writeHead(304, { ETag: etiquette, 'Cache-Control': 'no-cache' }); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-cache', ETag: etiquette, 'X-Content-Type-Options': 'nosniff' });
      return fs.createReadStream(copie).pipe(res);
    }
    if (!mj()) return fin(res, 403);
    if (req.method === 'DELETE') {
      fs.rmSync(copie, { force: true });
      fs.rmSync(props, { force: true });
      return json(res, 200, { ok: true });
    }
    if (req.method === 'PUT') {
      const corps = await lire(req, MAX_COPIE);
      if (!corps) return fin(res, 413, 'Cette copie est trop lourde.');
      let ancienne = 0;
      try { ancienne = fs.statSync(copie).size; } catch { /* nouvelle boîte */ }
      if (!ancienne) {
        let n = 0;
        try { n = fs.readdirSync(dossier).filter((f) => f.endsWith('.copie')).length; } catch { /* vide */ }
        if (n >= MAX_BOITES) return fin(res, 413, 'Trop de joueurs dans cette campagne.');
      }
      if (poids(id) - ancienne + corps.length > MAX_CAMPAGNE) return fin(res, 413, `La campagne est pleine (${Math.round(MAX_CAMPAGNE / 1048576)} Mo) : retire des documents.`);
      fs.mkdirSync(dossier, { recursive: true });
      fs.writeFileSync(`${copie}.tmp`, corps);
      fs.renameSync(`${copie}.tmp`, copie);
      c.depot = Date.now();
      c.vu = c.depot;
      garderCampagnes();
      return json(res, 200, { ok: true, depot: c.depot });
    }
    return fin(res, 405);
  }
  if (prop && req.method === 'POST') {
    // Seule une boîte où Saga a déjà déposé reçoit des propositions (pas de boîte inventée).
    if (!fs.existsSync(copie)) return fin(res, 404);
    const corps = await lire(req, MAX_PROPOSITION);
    const texte = corps ? corps.toString('utf8').trim() : '';
    if (!texte || !/^[A-Za-z0-9_\-+/=]+$/.test(texte)) return fin(res, 400);
    let l = [];
    try { l = JSON.parse(fs.readFileSync(props, 'utf8')); } catch { /* aucune */ }
    if (!Array.isArray(l)) l = [];
    if (l.length >= MAX_PROPOSITIONS) return fin(res, 429, 'Trop de changements en attente : attends la prochaine séance.');
    if (poids(id) + texte.length > MAX_CAMPAGNE) return fin(res, 413);
    l.push(texte);
    fs.writeFileSync(props, JSON.stringify(l));
    return json(res, 200, { ok: true, attente: l.length });
  }
  return fin(res, 405);
}

if (require.main === module) {
  serveur.listen(PORT, HOTE, () => journal(`Relais de Saga sur http://${HOTE}:${PORT}${CLE ? ' (avec clé)' : ADMIN ? '' : ' (SANS clé : tout le monde peut ouvrir une salle)'}${ADMIN ? ` (comptes MJ, administrateur : ${ADMIN})` : ''}`));
}
module.exports = { serveur };
