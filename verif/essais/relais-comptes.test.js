// Le relais (relais/relais.js, v10) : les comptes joueur de « Mes parties », les comptes MJ.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const PORT = 20000 + Math.floor(Math.random() * 2000);
const BASE = `http://127.0.0.1:${PORT}`;
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

// Un faux serveur de mail : il garde les messages reçus.
function fauxSmtp(recus) {
  return net.createServer((s) => {
    let donnees = false, texte = '', auth = 0;
    s.write('220 essai\r\n');
    s.on('data', (d) => {
      for (const l of d.toString().split('\r\n')) {
        if (donnees) { if (l === '.') { donnees = false; recus.push(texte); s.write('250 ok\r\n'); } else texte += `${l}\n`; continue; }
        if (!l) continue;
        if (l.startsWith('EHLO')) s.write('250-essai\r\n250 AUTH LOGIN\r\n');
        else if (l === 'AUTH LOGIN') { auth = 2; s.write('334 VXNlcm5hbWU6\r\n'); }
        else if (auth) s.write(--auth ? '334 UGFzc3dvcmQ6\r\n' : '235 ok\r\n');
        else if (l === 'DATA') { donnees = true; texte = ''; s.write('354 vas-y\r\n'); }
        else if (l === 'QUIT') { s.write('221 bye\r\n'); s.end(); }
        else s.write('250 ok\r\n');
      }
    });
  });
}

test('Relais : comptes, liste chiffrée, mot de passe oublié par mail', async (t) => {
  const donnees = fs.mkdtempSync(path.join(os.tmpdir(), 'relais-'));
  const recus = [];
  const smtp = fauxSmtp(recus);
  await new Promise((r) => smtp.listen(0, '127.0.0.1', r));
  const relais = spawn(process.execPath, [path.join(__dirname, '..', '..', 'relais', 'relais.js')], {
    env: { ...process.env, PORT: String(PORT), HOTE: '127.0.0.1', DONNEES: donnees, COMPTES_CLE: 'cle-essai',
      SMTP_HOTE: '127.0.0.1', SMTP_PORT: String(smtp.address().port), SMTP_TLS: 'non', SMTP_UTILISATEUR: 'u@essai.fr', SMTP_MDP: 'x', ADRESSE_PUBLIQUE: 'https://relais.essai' },
    stdio: 'ignore' });
  t.after(() => { relais.kill(); smtp.close(); fs.rmSync(donnees, { recursive: true, force: true }); });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`${BASE}/sante`)).ok) break; } catch { /* pas encore */ } await attendre(100); }
  const post = (route, corps, session) => fetch(`${BASE}/comptes/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: `Bearer ${session}` } : {}) }, body: JSON.stringify(corps) });

  assert.deepEqual(await (await fetch(`${BASE}/comptes/etat`)).json(), { comptes: true, mail: true, version: 11 });
  assert.match(await (await fetch(`${BASE}/`)).text(), /Mes parties/);
  assert.equal((await post('creer', { id: 'Ka', mdp: 'motdepasse' })).status, 400);
  assert.equal((await post('creer', { id: 'karruk', mdp: 'court' })).status, 400);
  let r = await post('creer', { id: 'karruk', mdp: 'motdepasse', email: 'Karruk@Essai.fr' });
  assert.equal(r.status, 201);
  const { session } = await r.json();
  assert.equal((await post('creer', { id: 'autre', mdp: 'motdepasse', email: 'karruk@essai.fr' })).status, 409);

  const partie = { chemin: '/la-crypte/', jeton: 'j'.repeat(24), campagne: 'La crypte', perso: 'Karruk' };
  assert.equal((await post('parties', { ajouter: partie })).status, 401);
  r = await post('parties', { ajouter: partie }, session);
  assert.deepEqual([...(await r.json()).compte.parties].map((p) => p.campagne), ['La crypte']);
  assert.equal((await post('parties', { ajouter: { ...partie, chemin: '../x' } }, session)).status, 400);
  // Sur le disque : l'empreinte du mot de passe, la liste chiffrée (ni le nom de la campagne ni le jeton).
  const disque = fs.readFileSync(path.join(donnees, 'comptes.json'), 'utf8');
  assert.ok(!disque.includes('motdepasse') && !disque.includes('La crypte') && !disque.includes('jjjjjjjj'));

  assert.equal((await post('connexion', { id: 'karruk', mdp: 'mauvais!' })).status, 401);
  r = await post('connexion', { id: 'karruk@essai.fr', mdp: 'motdepasse' });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).compte.parties.length, 1);

  // Mot de passe oublié : le lien du mail ouvre un nouveau mot de passe, la liste reste.
  assert.equal((await post('oubli', { id: 'inconnu' })).status, 200);
  assert.equal((await post('oubli', { id: 'karruk' })).status, 200);
  for (let i = 0; i < 50 && !recus.length; i++) await attendre(100);
  assert.equal(recus.length, 1);
  const corps = Buffer.from(recus[0].split('\n\n').slice(1).join('').replace(/\s/g, ''), 'base64').toString('utf8');
  const jeton = corps.match(/https:\/\/relais\.essai\/\?reinit=([A-Za-z0-9_-]+)/)[1];
  r = await post('reinit', { jeton, mdp: 'nouveaumdp' });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).compte.parties[0].perso, 'Karruk');
  assert.equal((await post('reinit', { jeton, mdp: 'encoreun1' })).status, 410);
  assert.equal((await fetch(`${BASE}/comptes/moi`, { headers: { Authorization: `Bearer ${session}` } })).status, 401, 'les anciennes sessions sont fermées');
  r = await post('connexion', { id: 'karruk', mdp: 'nouveaumdp' });
  assert.equal(r.status, 200);
  const s2 = (await r.json()).session;

  // Une partie retirée ne revient pas depuis un appareil qui la garde ; elle revient si le joueur rouvre son lien.
  r = await post('parties', { oublier: '/la-crypte/' }, s2);
  let c = (await r.json()).compte;
  assert.equal(c.parties.length, 0);
  assert.equal(c.oubliees[0].chemin, '/la-crypte/');
  c = (await (await post('parties', { ajouter: partie, appareil: true }, s2)).json()).compte;
  assert.equal(c.parties.length, 0, 'pas de retour depuis la liste de l\'appareil');
  c = (await (await post('parties', { ajouter: partie }, s2)).json()).compte;
  assert.equal(c.parties.length, 1);
  assert.equal(c.oubliees.length, 0);

  // Les appareils connectés : on en ferme un, puis tous les autres. Puis un nouvel identifiant.
  const s3 = (await (await post('connexion', { id: 'karruk', mdp: 'nouveaumdp' })).json()).session;
  c = (await (await fetch(`${BASE}/comptes/moi`, { headers: { Authorization: `Bearer ${s3}` } })).json()).compte;
  assert.equal(c.sessions.length, 3);
  assert.equal(c.sessions.filter((x) => x.actuelle).length, 1);
  const autre = c.sessions.find((x) => !x.actuelle);
  c = (await (await post('sessions', { fermer: autre.id }, s3)).json()).compte;
  assert.equal(c.sessions.length, 2);
  c = (await (await post('sessions', { autres: true }, s3)).json()).compte;
  assert.equal(c.sessions.length, 1);
  assert.equal((await post('reglages', { mdp: 'nouveaumdp', identifiant: 'karruk-le-wookie' }, s3)).status, 200);
  assert.equal((await post('connexion', { id: 'karruk-le-wookie', mdp: 'nouveaumdp' })).status, 200);
  assert.equal((await post('connexion', { id: 'karruk', mdp: 'nouveaumdp' })).status, 401);

  // Rejoindre une partie avec son compte : le relais dit qui il est, et jette ce que le navigateur prétend.
  const controle = new AbortController();
  t.after(() => controle.abort());
  const h = await fetch(`${BASE}/hote/ouvrir?campagne=campagneAAAAAAAAAAAA&cs=${'s'.repeat(24)}&nom=la-crypte`, { signal: controle.signal });
  const lecteur = h.body.getReader();
  let flux = '';
  const suivant = async (sorte) => {
    for (;;) {
      const m = flux.match(new RegExp(`event: ${sorte}\\ndata: (.*)\\n\\n`));
      if (m) { flux = flux.slice(flux.indexOf(m[0]) + m[0].length); return JSON.parse(m[1]); }
      flux += new TextDecoder().decode((await lecteur.read()).value);
    }
  };
  await suivant('salle');
  const rejoindre = (session) => fetch(`${BASE}/la-crypte/rejoindre`, { method: 'POST', signal: controle.signal, headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: `Bearer ${session}` } : {}) }, body: JSON.stringify({ nom: 'Aël', compte: { id: 'imposteur' } }) }).catch(() => {});
  rejoindre(s3);
  let q = await suivant('requete');
  assert.equal(q.chemin, '/rejoindre');
  assert.deepEqual(JSON.parse(Buffer.from(q.corps, 'base64').toString()).compte, { id: 'karruk-le-wookie', avatar: '' });
  rejoindre('');
  q = await suivant('requete');
  assert.equal(JSON.parse(Buffer.from(q.corps, 'base64').toString()).compte, undefined);
});

test('Relais : comptes (tout compte ouvre une salle, Völva doit se connecter, couper)', async (t) => {
  const port = PORT + 1;
  const base = `http://127.0.0.1:${port}`;
  const donnees = fs.mkdtempSync(path.join(os.tmpdir(), 'relais-'));
  const relais = spawn(process.execPath, [path.join(__dirname, '..', '..', 'relais', 'relais.js')], {
    env: { ...process.env, PORT: String(port), HOTE: '127.0.0.1', DONNEES: donnees, COMPTES_CLE: 'cle-essai', RELAIS_ADMIN: 'ragna', RELAIS_CLE: 'cle-de-saga-123' }, stdio: 'ignore' });
  const controles = [];
  t.after(() => { for (const c of controles) c.abort(); relais.kill(); fs.rmSync(donnees, { recursive: true, force: true }); });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`${base}/sante`)).ok) break; } catch { /* pas encore */ } await attendre(100); }
  const post = async (route, corps, session) => fetch(`${base}/comptes/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: `Bearer ${session}` } : {}) }, body: JSON.stringify(corps) });
  const creer = async (id) => (await (await post('creer', { id, mdp: 'motdepasse' })).json());
  const admin = await creer('ragna');
  const mj = await creer('bjorn');
  const joueur = await creer('ael');
  assert.equal(admin.compte.mj, true);
  assert.equal(admin.compte.admin, true);
  assert.equal(mj.compte.mj, true);
  // Völva 0.12.10 : Völva (client=volva) doit avoir un compte, même avec la clé ; Saga passe avec la clé.
  const ouvrir = (session, camp = 'campagneBBBBBBBBBBBB', suite = '&client=volva') => {
    const c = new AbortController(); controles.push(c);
    return fetch(`${base}/hote/ouvrir?campagne=${camp}&cs=${'s'.repeat(24)}&nom=${camp === 'campagneSAGASAGASAGA' ? 'saga' : 'la-tour'}${suite}`, { signal: c.signal, headers: session ? { Authorization: `Bearer ${session}` } : {} });
  };
  assert.equal((await ouvrir('')).status, 403);
  assert.equal((await ouvrir('', 'campagneBBBBBBBBBBBB', '&client=volva&cle=cle-de-saga-123')).status, 403);
  assert.equal((await ouvrir('', 'campagneSAGASAGASAGA', '&cle=cle-de-saga-123')).status, 200);
  assert.equal((await ouvrir('', 'campagneSAGASAGASAGA', '&cle=mauvaise')).status, 403);
  assert.equal((await post('admin', { id: 'bjorn', coupe: true }, joueur.session)).status, 403);
  const h = await ouvrir(mj.session);
  assert.equal(h.status, 200);
  await h.body.getReader().read();
  const moi = (await (await fetch(`${base}/comptes/moi`, { headers: { Authorization: `Bearer ${mj.session}` } })).json()).compte;
  assert.equal(moi.mj, true);
  assert.equal(moi.campagnesMj[0].nom, 'la-tour');
  assert.equal(moi.campagnesMj[0].direct, true);
  // Couper Bjorn : sa salle se ferme, il ne rouvre plus, son coffre refuse le dépôt.
  await post('admin', { id: 'bjorn', coupe: true }, admin.session);
  assert.equal((await fetch(`${base}/comptes/moi`, { headers: { Authorization: `Bearer ${mj.session}` } }).then((r) => r.json())).compte.campagnesMj, undefined);
  const r = await ouvrir(mj.session);
  assert.equal(r.status, 403);
  assert.match(await r.text(), /coupé/);
  assert.equal((await fetch(`${base}/campagne/campagneBBBBBBBBBBBB/coffre/${'b'.repeat(24)}?cs=${'s'.repeat(24)}`, { method: 'PUT', body: 'x' })).status >= 400, true);
  // Rétabli : il rouvre.
  await post('admin', { id: 'bjorn', coupe: false }, admin.session);
  assert.equal((await ouvrir(mj.session)).status, 200);
  assert.equal((await post('admin', { id: 'ragna', coupe: true }, admin.session)).status, 400);
  // Völva 0.12.6 : les chiffres d'une campagne suivent le compte MJ (pas celui d'un joueur).
  const chiffres = { campagne: 'campagneBBBBBBBBBBBB', nom: 'La tour', prep: 3600e3, joue: 7200e3, des: 140, critiques: 6, joueurs: 4, seances: [{ debut: Date.parse('2026-03-01T20:00'), duree: 7200e3, des: 140 }], jours: { '2026-03-01': { prep: 1000, joue: 7200e3, des: 140, critiques: 6 }, mauvais: { prep: 1 } } };
  assert.equal((await post('mj-stats', { ...chiffres, campagne: '../x' }, mj.session)).status, 400);
  assert.equal((await post('mj-stats', chiffres, mj.session)).status, 200);
  const st = (await (await fetch(`${base}/comptes/moi`, { headers: { Authorization: `Bearer ${mj.session}` } })).json()).compte.statsMj;
  assert.equal(st.length, 1);
  assert.equal(st[0].des, 140);
  assert.equal(st[0].seances.length, 1);
  assert.deepEqual(Object.keys(st[0].jours), ['2026-03-01']);
  assert.equal((await (await fetch(`${base}/sante`)).json()).mj, 3);
});
