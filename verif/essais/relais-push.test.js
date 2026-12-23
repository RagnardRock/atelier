// Le relais (relais/relais.js, v10) : « La table est ouverte » en notification (Web Push chiffré, VAPID).
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const PORT = 26000 + Math.floor(Math.random() * 2000);
const BASE = `http://127.0.0.1:${PORT}`;
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

// Ce que ferait le navigateur du joueur : déchiffrer le message (RFC 8291).
function dechiffrer(corps, ua, auth) {
  const sel = corps.subarray(0, 16), n = corps[20], as = corps.subarray(21, 21 + n), chiffre = corps.subarray(21 + n);
  const partage = ua.computeSecret(as);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', partage, auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), as]), 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, sel, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, sel, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(chiffre.subarray(chiffre.length - 16));
  const clair = Buffer.concat([d.update(chiffre.subarray(0, chiffre.length - 16)), d.final()]);
  assert.equal(clair[clair.length - 1], 2);
  return JSON.parse(clair.subarray(0, -1).toString('utf8'));
}
function verifierVapid(entete, cleAttendue) {
  const m = String(entete).match(/^vapid t=([^,]+), k=(.+)$/);
  assert.ok(m, entete);
  assert.equal(m[2], cleAttendue);
  const [h, p, sig] = m[1].split('.');
  const P = Buffer.from(m[2], 'base64url');
  const cle = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: P.subarray(1, 33).toString('base64url'), y: P.subarray(33).toString('base64url') }, format: 'jwk' });
  assert.ok(crypto.verify('sha256', Buffer.from(`${h}.${p}`), { key: cle, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
  return JSON.parse(Buffer.from(p, 'base64url').toString());
}

test('Relais : notification « La table est ouverte »', async (t) => {
  const donnees = fs.mkdtempSync(path.join(os.tmpdir(), 'relais-'));
  const recus = [];
  let statut = 201;
  const service = http.createServer((req, res) => { const l = []; req.on('data', (b) => l.push(b)); req.on('end', () => { recus.push({ url: req.url, entetes: req.headers, corps: Buffer.concat(l) }); res.writeHead(statut); res.end(); }); });
  await new Promise((r) => service.listen(0, '127.0.0.1', r));
  const relais = spawn(process.execPath, [path.join(__dirname, '..', '..', 'relais', 'relais.js')], {
    env: { ...process.env, PORT: String(PORT), HOTE: '127.0.0.1', DONNEES: donnees, COMPTES_CLE: 'cle-essai', PUSH_ESSAI: '1' }, stdio: 'ignore' });
  const controle = new AbortController();
  t.after(() => { controle.abort(); relais.kill(); service.close(); fs.rmSync(donnees, { recursive: true, force: true }); });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`${BASE}/sante`)).ok) break; } catch { /* pas encore */ } await attendre(100); }
  const post = async (route, corps, session) => fetch(`${BASE}/comptes/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: `Bearer ${session}` } : {}) }, body: JSON.stringify(corps) });

  assert.match(await (await fetch(`${BASE}/comptes/sw.js`)).text(), /showNotification/);
  assert.equal((await (await fetch(`${BASE}/comptes/manifest.json`)).json()).display, 'standalone');
  const { cle } = await (await fetch(`${BASE}/comptes/push-cle`)).json();
  assert.equal(Buffer.from(cle, 'base64url').length, 65);

  const k = await (await post('creer', { id: 'karruk', mdp: 'motdepasse' })).json();
  await post('parties', { ajouter: { chemin: '/la-tour/', jeton: 'jetonjetonjeton1', campagne: 'La Tour noire', perso: 'Karruk' } }, k.session);
  const ua = crypto.createECDH('prime256v1');
  ua.generateKeys();
  const auth = crypto.randomBytes(16);
  const abonnement = { endpoint: `http://127.0.0.1:${service.address().port}/push/abc`, p256dh: ua.getPublicKey().toString('base64url'), auth: auth.toString('base64url') };
  assert.equal((await post('push', { abonner: { ...abonnement, endpoint: 'https://ailleurs.example/x' } }, k.session)).status, 400);
  const moi = (await (await post('push', { abonner: abonnement }, k.session)).json()).compte;
  assert.equal(moi.notifications.length, 1);

  // Le MJ ouvre la table : le téléphone de Karruk reçoit le message, chiffré pour lui seul.
  fetch(`${BASE}/hote/ouvrir?campagne=campagneEEEEEEEEEEEE&cs=${'s'.repeat(24)}&nom=la-tour`, { signal: controle.signal }).catch(() => {});
  for (let i = 0; i < 50 && !recus.length; i++) await attendre(100);
  assert.equal(recus.length, 1);
  assert.equal(recus[0].entetes['content-encoding'], 'aes128gcm');
  const jwt = verifierVapid(recus[0].entetes.authorization, cle);
  assert.equal(jwt.aud, `http://127.0.0.1:${service.address().port}`);
  const m = dechiffrer(recus[0].corps, ua, auth);
  assert.equal(m.titre, 'La table est ouverte');
  assert.equal(m.chemin, '/la-tour/');
  assert.match(m.texte, /La Tour noire/);

  // L'abonnement n'existe plus chez le service (410) : le relais l'oublie.
  statut = 410;
  await post('push', { essai: true }, k.session);
  assert.equal(recus.length, 2);
  await attendre(100);
  const relu = (await (await fetch(`${BASE}/comptes/moi`, { headers: { Authorization: `Bearer ${k.session}` } })).json()).compte;
  assert.equal(relu.notifications.length, 0);
});
