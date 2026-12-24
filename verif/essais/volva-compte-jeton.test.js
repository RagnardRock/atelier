// Völva : un navigateur qui change de compte ne reprend pas la place (le jeton) du compte d'avant.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 28000 + Math.floor(Math.random() * 1500);
const BASE = `http://127.0.0.1:${PORT}`;
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

test('Völva : changer de compte dans le même navigateur donne une nouvelle place', async (t) => {
  const donnees = fs.mkdtempSync(path.join(os.tmpdir(), 'volva-'));
  const relais = spawn(process.execPath, [path.join(__dirname, '..', '..', 'relais', 'relais.js')], { env: { ...process.env, PORT: String(PORT), HOTE: '127.0.0.1', DONNEES: path.join(donnees, 'r'), COMPTES_CLE: 'x' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`${BASE}/sante`)).ok) break; } catch { /* pas encore */ } await attendre(100); }
  const post = async (r, c, s) => (await fetch(`${BASE}/comptes/${r}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(s ? { Authorization: `Bearer ${s}` } : {}) }, body: JSON.stringify(c) })).json();
  const mj = await post('creer', { id: 'ragnardrock', mdp: 'motdepasse' });
  const autre = await post('creer', { id: 'test', mdp: 'motdepasse' });
  const serveur = require('../../jdr/serveur.js').creer({ dossiers: { web: path.join(__dirname, '../../jdr/web'), renderer: path.join(__dirname, '../../jdr/renderer'), codicons: donnees, commun: donnees }, cheminMedia: () => null, donnees: () => donnees });
  t.after(() => { serveur.relais.fermer(); serveur.fermer(); relais.kill(); fs.rmSync(donnees, { recursive: true, force: true }); });
  await serveur.ouvrir({ campagne: { id: 'campagneFFFFFFFFFFFF', nom: 'strike-force' }, port: PORT + 1600 });
  await serveur.relais.ouvrir({ adresse: BASE, session: mj.session, secretCampagne: 's'.repeat(24) });
  const rejoindre = async (session, corps) => (await fetch(`${BASE}/strike-force/rejoindre`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session}` }, body: JSON.stringify(corps) })).json();
  // ragnardrock rejoint, le MJ l'accepte.
  const a = await rejoindre(mj.session, { nom: 'ragnardrock' });
  assert.equal(a.attente, true);
  serveur.accepter(serveur.etat().attente[0].id, true, '');
  const a2 = await rejoindre(mj.session, { nom: 'ragnardrock', jeton: a.jeton });
  assert.equal(a2.nom, 'ragnardrock');
  // Le même navigateur, connecté à @test, garde l'ancien jeton : il ne prend pas la place de ragnardrock.
  const b = await rejoindre(autre.session, { nom: 'test', jeton: a.jeton });
  assert.equal(b.attente, true);
  assert.notEqual(b.jeton, a.jeton);
  assert.equal(b.nom, 'test');
  assert.equal(serveur.etat().clients.find((c) => c.nom === 'ragnardrock').compte, 'ragnardrock');
});
