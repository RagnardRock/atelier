// Le relais (relais/relais.js, v8) : la prochaine séance, le sondage de dates et le mail de rappel la veille.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const PORT = 22000 + Math.floor(Math.random() * 2000);
const BASE = `http://127.0.0.1:${PORT}`;
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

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
const lireMail = (texte) => Buffer.from(texte.split('\n\n').slice(1).join('').replace(/\s/g, ''), 'base64').toString('utf8');

test('Relais : prochaine séance, sondage de dates, rappel la veille', async (t) => {
  const donnees = fs.mkdtempSync(path.join(os.tmpdir(), 'relais-'));
  const recus = [];
  const smtp = fauxSmtp(recus);
  await new Promise((r) => smtp.listen(0, '127.0.0.1', r));
  const relais = spawn(process.execPath, [path.join(__dirname, '..', '..', 'relais', 'relais.js')], {
    env: { ...process.env, PORT: String(PORT), HOTE: '127.0.0.1', DONNEES: donnees, COMPTES_CLE: 'cle-essai', RAPPELS_INTERVALLE: '300',
      SMTP_HOTE: '127.0.0.1', SMTP_PORT: String(smtp.address().port), SMTP_TLS: 'non', SMTP_UTILISATEUR: 'u@essai.fr', SMTP_MDP: 'x', ADRESSE_PUBLIQUE: 'https://relais.essai' },
    stdio: 'ignore' });
  const controle = new AbortController();
  t.after(() => { controle.abort(); relais.kill(); smtp.close(); fs.rmSync(donnees, { recursive: true, force: true }); });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`${BASE}/sante`)).ok) break; } catch { /* pas encore */ } await attendre(100); }
  const post = async (route, corps, session) => fetch(`${BASE}/comptes/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: `Bearer ${session}` } : {}) }, body: JSON.stringify(corps) });
  const CS = 's'.repeat(24);
  const agenda = (corps, cs = CS) => fetch(`${BASE}/campagne/campagneCCCCCCCCCCCC/agenda?cs=${cs}`, { method: corps ? 'PUT' : 'GET', body: corps ? JSON.stringify(corps) : undefined });

  // La campagne existe sur le relais dès que son MJ a ouvert sa salle une fois.
  await fetch(`${BASE}/hote/ouvrir?campagne=campagneCCCCCCCCCCCC&cs=${CS}&nom=la-tour`, { signal: controle.signal });
  const a = await (await post('creer', { id: 'karruk', mdp: 'motdepasse', email: 'k@essai.fr' })).json();
  const b = await (await post('creer', { id: 'ael', mdp: 'motdepasse', email: 'a@essai.fr' })).json();
  const partie = { chemin: '/la-tour/', jeton: 'jetonjetonjeton1', campagne: 'La tour', perso: 'Karruk' };
  await post('parties', { ajouter: partie }, a.session);
  await post('parties', { ajouter: { ...partie, jeton: 'jetonjetonjeton2', perso: 'Aël' } }, b.session);
  assert.equal((await post('agenda', { rappels: false }, b.session)).status, 200);

  // Le MJ propose deux dates (une troisième, passée, est jetée) ; un autre secret est refusé.
  const j2 = Date.now() + 2 * 86400e3, j3 = Date.now() + 3 * 86400e3;
  assert.equal((await agenda({ dates: [j3, j2, 1000] }, 't'.repeat(24))).status, 403);
  let r = await (await agenda({ dates: [j3, j2, 1000], titre: 'Séance 4' })).json();
  assert.deepEqual(r.dates, [j2, j3]);
  let moi = (await (await fetch(`${BASE}/comptes/moi`, { headers: { Authorization: `Bearer ${a.session}` } })).json()).compte;
  assert.deepEqual(moi.parties[0].agenda.dates, [j2, j3]);
  assert.equal(moi.parties[0].agenda.oui, null);
  assert.equal(moi.rappels, true);

  // Karruk répond : il vient le 3e jour (une date inconnue est ignorée) ; le MJ le voit.
  moi = (await (await post('agenda', { chemin: '/la-tour/', oui: [j3, 42] }, a.session)).json()).compte;
  assert.deepEqual(moi.parties[0].agenda.oui, [j3]);
  assert.equal((await post('agenda', { chemin: '/ailleurs/', oui: [j3] }, a.session)).status, 404);
  r = await (await agenda()).json();
  assert.equal(JSON.stringify(r.reponses.map((x) => [x.compte, x.oui])), JSON.stringify([['karruk', [j3]]]));

  // Le MJ fixe une séance dans 20 h et retire le sondage : le relais écrit la veille, à Karruk seulement (Aël a coupé).
  const demain = Date.now() + 20 * 3600e3;
  r = await (await agenda({ prochaine: demain, heure: true, titre: 'Séance 4', dates: [] })).json();
  assert.equal(r.prochaine, demain);
  assert.deepEqual(r.reponses, []);
  for (let i = 0; i < 40 && !recus.length; i++) await attendre(100);
  await attendre(400);
  assert.equal(recus.length, 1);
  assert.match(recus[0], /To: <k@essai\.fr>/);
  assert.match(lireMail(recus[0]), /Prochaine séance de La tour \(Séance 4\)/);
  assert.match(lireMail(recus[0]), /https:\/\/relais\.essai\/la-tour\//);
  // Une seule fois par date ; une nouvelle date repart à zéro.
  await attendre(700);
  assert.equal(recus.length, 1);
  assert.equal((await (await fetch(`${BASE}/campagne/campagneCCCCCCCCCCCC/etat`)).json()).prochaine, demain);
});
