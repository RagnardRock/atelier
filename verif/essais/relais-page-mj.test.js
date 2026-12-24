// Le relais (relais/relais.js, v9) : la page d'un MJ vue par ses joueurs, le MJ de chaque partie, les succès d'une partie.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 24000 + Math.floor(Math.random() * 2000);
const BASE = `http://127.0.0.1:${PORT}`;
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

test('Relais : page du MJ, MJ de la partie, succès gardés avec la partie', async (t) => {
  const donnees = fs.mkdtempSync(path.join(os.tmpdir(), 'relais-'));
  const relais = spawn(process.execPath, [path.join(__dirname, '..', '..', 'relais', 'relais.js')], {
    env: { ...process.env, PORT: String(PORT), HOTE: '127.0.0.1', DONNEES: donnees, COMPTES_CLE: 'cle-essai', RELAIS_ADMIN: 'ragna' }, stdio: 'ignore' });
  const controle = new AbortController();
  t.after(() => { controle.abort(); relais.kill(); fs.rmSync(donnees, { recursive: true, force: true }); });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`${BASE}/sante`)).ok) break; } catch { /* pas encore */ } await attendre(100); }
  const post = async (route, corps, session) => (await fetch(`${BASE}/comptes/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: `Bearer ${session}` } : {}) }, body: JSON.stringify(corps) })).json();
  const get = (route, session) => fetch(`${BASE}/comptes/${route}`, { headers: { Authorization: `Bearer ${session}` } });

  const mj = await post('creer', { id: 'ragna', mdp: 'motdepasse' });
  const karruk = await post('creer', { id: 'karruk', mdp: 'motdepasse' });
  const autre = await post('creer', { id: 'passant', mdp: 'motdepasse' });
  // Le MJ ouvre sa salle avec son compte : la campagne est à lui.
  const h = await fetch(`${BASE}/hote/ouvrir?campagne=campagneDDDDDDDDDDDD&cs=${'s'.repeat(24)}&nom=la-tour`, { signal: controle.signal, headers: { Authorization: `Bearer ${mj.session}` } });
  assert.equal(h.status, 200);
  await post('mj-stats', { campagne: 'campagneDDDDDDDDDDDD', nom: 'La Tour noire', prep: 1, joue: 7200e3, des: 3, seances: [{ debut: Date.now() - 86400e3, duree: 7200e3, des: 3 }], jours: {} }, mj.session);
  const succes = [{ id: 'premier-20', nom: 'Le premier 20', texte: 'Faire un 20 naturel.', obtenu: 1700000000000 }, { id: '../x', nom: 'non' }];
  let moi = (await post('parties', { ajouter: { chemin: '/la-tour/', jeton: 'jetonjetonjeton1', campagne: 'La Tour noire', perso: 'Karruk', succes } }, karruk.session)).compte;
  assert.deepEqual(moi.parties[0].mj, { id: 'ragna', avatar: '' });
  assert.equal(JSON.stringify(moi.parties[0].succes), JSON.stringify([succes[0]]));
  // Sans succès dans l'envoi suivant, ceux d'avant restent.
  moi = (await post('parties', { ajouter: { chemin: '/la-tour/', jeton: 'jetonjetonjeton1', perso: 'Karruk' } }, karruk.session)).compte;
  assert.equal(moi.parties[0].succes.length, 1);

  const page = (await (await get('mj?id=ragna', karruk.session)).json()).mj;
  assert.equal(page.id, 'ragna');
  assert.equal(page.campagnes.length, 1);
  assert.equal(page.campagnes[0].nom, 'La Tour noire');
  assert.equal(page.campagnes[0].direct, true);
  assert.equal(page.campagnes[0].seances, 1);
  assert.equal(JSON.stringify(page.campagnes[0].joueurs.map((j) => [j.id, j.perso])), JSON.stringify([['karruk', 'Karruk']]));
  assert.equal(page.joueurs, 1);
  assert.equal((await get('mj?id=ragna', autre.session)).status, 404);
  // karruk ne mène aucune table : sa page n'a rien à montrer à ragna, qui ne joue pas chez lui.
  assert.equal((await get('mj?id=karruk', mj.session)).status, 404);
  assert.equal((await get('mj?id=ragna', mj.session)).status, 200);
});
