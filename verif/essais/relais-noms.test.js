// Le relais (relais/relais.js) : le nom court d'une campagne de Völva mène à sa salle fixe.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 18000 + Math.floor(Math.random() * 2000);
const BASE = `http://127.0.0.1:${PORT}`;
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

// Ouvre la salle d'une campagne et rend le premier message « salle » du flux (et de quoi lire la suite).
async function ouvrir(id, secret, nom, controle) {
  const r = await fetch(`${BASE}/hote/ouvrir?campagne=${id}&cs=${secret}&nom=${encodeURIComponent(nom)}`, { signal: controle.signal });
  const lecteur = r.body.getReader();
  let t = '';
  const suivant = async (sorte) => {
    for (;;) {
      const m = t.match(new RegExp(`event: ${sorte}\\ndata: (.*)\\n\\n`));
      if (m) { t = t.slice(t.indexOf(m[0]) + m[0].length); return JSON.parse(m[1]); }
      t += new TextDecoder().decode((await lecteur.read()).value);
    }
  };
  return { ...(await suivant('salle')), suivant };
}

test('Relais : nom court d\'une campagne, -2 si pris, la partie se joue sous ce nom', async (t) => {
  const donnees = fs.mkdtempSync(path.join(os.tmpdir(), 'relais-'));
  const relais = spawn(process.execPath, [path.join(__dirname, '..', '..', 'relais', 'relais.js')], { env: { ...process.env, PORT: String(PORT), HOTE: '127.0.0.1', DONNEES: donnees }, stdio: 'ignore' });
  const controle = new AbortController();
  t.after(() => { controle.abort(); relais.kill(); fs.rmSync(donnees, { recursive: true, force: true }); });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`${BASE}/sante`)).ok) break; } catch { /* pas encore */ } await attendre(100); }
  assert.equal((await (await fetch(`${BASE}/sante`)).json()).version, 11);

  const a = await ouvrir('campagneAAAAAAAAAAAA', 's'.repeat(24), 'la-crypte', controle);
  assert.equal(a.nom, 'la-crypte');
  const b = await ouvrir('campagneBBBBBBBBBBBB', 't'.repeat(24), 'la-crypte', controle);
  assert.equal(b.nom, 'la-crypte-2');
  const nul = await ouvrir('campagneCCCCCCCCCCCC', 'u'.repeat(24), 'sante', controle);
  assert.equal(nul.nom, undefined);

  // Le nom court sans « / » : on ajoute la barre (relatif) ; avec : la requête part à l'hôte, avec sa racine.
  let r = await fetch(`${BASE}/la-crypte`, { redirect: 'manual' });
  assert.equal(r.status, 301);
  assert.equal(r.headers.get('location'), 'la-crypte/');
  fetch(`${BASE}/la-crypte-2/web/joueur.js?v=1`, { signal: controle.signal }).catch(() => {});
  const q = await b.suivant('requete');
  assert.equal(q.chemin, '/web/joueur.js?v=1');
  assert.equal(q.racine, '/la-crypte-2');
  fetch(`${BASE}/p/campagneAAAAAAAAAAAA/web/x.js`, { signal: controle.signal }).catch(() => {});
  assert.equal((await a.suivant('requete')).racine, undefined);
  assert.equal((await fetch(`${BASE}/inconnue`, { redirect: 'manual' })).status, 404);
  r = await fetch(`${BASE}/p/campagneAAAAAAAAAAAA`, { redirect: 'manual' });
  assert.equal(r.headers.get('location'), 'campagneAAAAAAAAAAAA/');
});
