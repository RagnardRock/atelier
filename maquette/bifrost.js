// Drög et Bifrost : la bibliothèque de blocs du compte dev (blocs fournis + « Mes blocs »), la même
// que celle de Rune et du mode dev de Bifrost.
//
// - Connexion : Drög reprend celle de Rune s'il en trouve une (%APPDATA%\atelier-ide\bifrost.json,
//   jeton chiffré par Windows pour ton compte), sinon il se connecte lui-même (e-mail, mot de passe, code
//   de double authentification) et garde son jeton chiffré dans %APPDATA%\atelier-maquette\bifrost.json.
// - API : /api/dev/blocs (lister), /api/dev/blocs/:id/preparer (le HTML et ses fichiers), POST /api/dev/blocs
//   (enregistrer). Voir packages/server/src/routes/dev.routes.ts dans le dépôt de Bifrost.

const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');

function register({ handle, app, safeStorage, log }) {
  const notre = () => path.join(app.getPath('userData'), 'bifrost.json');
  const deRune = () => path.join(app.getPath('appData'), 'atelier-ide', 'bifrost.json');
  const lire = async (f) => { try { return JSON.parse(await fs.readFile(f, 'utf8')); } catch { return null; } };

  function dechiffrer(c) {
    if (!c || !c.jeton) return null;
    if (!c.chiffre) return c.jeton;
    try { return safeStorage.decryptString(Buffer.from(c.jeton, 'base64')); } catch { return null; }
  }
  function chiffrer(jeton) {
    if (safeStorage && safeStorage.isEncryptionAvailable()) return { jeton: safeStorage.encryptString(jeton).toString('base64'), chiffre: true };
    return { jeton, chiffre: false };
  }
  // Le compte utilisé : le nôtre, sinon celui de Rune.
  async function compte() {
    const a = await lire(notre());
    if (a && dechiffrer(a)) return { ...a, jetonClair: dechiffrer(a), source: 'drog' };
    const r = await lire(deRune());
    if (r && dechiffrer(r)) return { ...r, jetonClair: dechiffrer(r), source: 'rune' };
    return { serveur: (a && a.serveur) || (r && r.serveur) || '', email: (a && a.email) || (r && r.email) || '', jetonClair: null, source: null };
  }

  const normaliserServeur = (s) => {
    let v = String(s || '').trim().replace(/\/+$/, '');
    if (!v) throw new Error("Indique l'adresse de ton Bifrost (par exemple https://bifrost.mon-domaine.fr)");
    if (!/^https?:\/\//i.test(v)) v = `https://${v}`;
    const u = new URL(v);
    if (u.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(u.hostname)) throw new Error("L'adresse doit commencer par https:// (http seulement pour localhost)");
    return u.origin;
  };

  async function api(methode, chemin, { corps, serveur, jeton } = {}) {
    const c = await compte();
    serveur = serveur || c.serveur;
    jeton = jeton === undefined ? c.jetonClair : jeton;
    if (!serveur) throw new Error('Connecte-toi d\'abord à Bifrost');
    const headers = { Accept: 'application/json' };
    if (jeton) headers.Authorization = `Bearer ${jeton}`;
    if (corps !== undefined) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await fetch(`${serveur}/api/dev${chemin}`, { method: methode, headers, body: corps === undefined ? undefined : JSON.stringify(corps), signal: AbortSignal.timeout(60 * 1000) });
    } catch (err) {
      throw new Error(`Bifrost injoignable (${serveur}) : ${(err.cause && err.cause.code) || err.message}`);
    }
    let json = null;
    try { json = await res.json(); } catch { /* page d'erreur du serveur */ }
    if (!res.ok || !json || !json.success) {
      const e = new Error((json && json.error && json.error.message) || `Bifrost a répondu ${res.status}`);
      e.code = (json && json.error && json.error.code) || (res.status === 401 ? 'UNAUTHORIZED' : 'ERREUR');
      if (res.status === 401 && jeton) e.message += ' (reconnecte-toi)';
      throw e;
    }
    return json.data;
  }

  handle('bifrost:etat', async () => {
    const c = await compte();
    return { connecte: Boolean(c.jetonClair), serveur: c.serveur || '', email: c.email || '', source: c.source };
  });
  handle('bifrost:connexion', async (_e, { serveur, email, motDePasse, code }) => {
    const s = normaliserServeur(serveur);
    let r;
    try {
      r = await api('POST', '/connexion', { serveur: s, jeton: null, corps: { email, motDePasse, code: (code && code.trim()) || undefined, appareil: `Drög (${os.hostname()})`.slice(0, 80) } });
    } catch (err) {
      if (err.code === 'CODE_REQUIS' || err.code === 'CODE_INVALIDE') return { codeRequis: true, message: code ? err.message : '' };
      throw err;
    }
    await fs.mkdir(path.dirname(notre()), { recursive: true });
    await fs.writeFile(notre(), JSON.stringify({ serveur: s, email: r.email, ...chiffrer(r.jeton) }, null, 2), 'utf8');
    log('INFO', `Bifrost : connecté à ${s}`);
    return { serveur: s, email: r.email };
  });
  handle('bifrost:deconnexion', async () => {
    const c = await compte();
    if (c.source === 'drog') {
      await api('DELETE', '/connexion').catch(() => {});
      await fs.writeFile(notre(), JSON.stringify({ serveur: c.serveur, email: c.email }, null, 2), 'utf8');
    }
  });
  handle('bifrost:blocs', () => api('GET', '/blocs'));
  // Le HTML d'un bloc (clés déjà prises renommées) et ses fichiers (feuille des blocs, image d'attente).
  handle('bifrost:preparerBloc', (_e, id, pris) => api('POST', `/blocs/${encodeURIComponent(id)}/preparer`, { corps: { pris: (pris || []).slice(0, 5000) } }));
  handle('bifrost:enregistrerBloc', (_e, { nom, categorie, html, description }) => api('POST', '/blocs', { corps: { nom: String(nom || '').trim().slice(0, 60), categorie: categorie || undefined, description: description ? String(description).slice(0, 160) : undefined, html } }));
}

module.exports = { register };
