// commun/github.js sur une connexion coupée (Atelier 0.25.1) : les versions vues la dernière fois
// restent disponibles sans réseau (connues()), et une liste rendue sans que GitHub ait répondu le dit
// (injoignable) au lieu de laisser croire que tout est à jour.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { creerGithub } = require('../../commun/github');

const FLUX = `<feed><entry><id>tag:github.com,2008:Repository/1/rune-v9.0.0</id><updated>2026-12-01T10:00:00Z</updated>
<link rel="alternate" href="https://github.com/x/y/releases/tag/rune-v9.0.0"/><content type="html">&lt;ul&gt;&lt;li&gt;truc&lt;/li&gt;&lt;/ul&gt;</content></entry></feed>`;

// Un faux « net » : en ligne, il répond au flux et à l'API ; hors ligne, toute demande échoue.
function faux(enLigne) {
  return {
    fetch: async (url) => {
      if (!enLigne.valeur) throw new TypeError('net::ERR_INTERNET_DISCONNECTED');
      if (url.endsWith('releases.atom')) return new Response(FLUX);
      if (url.includes('/releases?')) return new Response(JSON.stringify([{ tag_name: 'skald-v2.0.0', body: '- a', draft: false, prerelease: false }]));
      return new Response(null, { status: 404 });
    },
  };
}

test('hors ligne : versions connues, et GitHub signalé injoignable', async () => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-'));
  const enLigne = { valeur: true };
  const opts = { net: faux(enLigne), dossier, agent: 'essai', api: 'http://x/api', site: 'http://x/site' };
  assert.deepStrictEqual(await creerGithub(opts).connues(), []); // tout premier démarrage : rien
  const lues = await creerGithub(opts).releases();
  assert.ok(!lues.injoignable);
  assert.deepStrictEqual(lues.map((r) => r.tag_name).sort(), ['rune-v9.0.0', 'skald-v2.0.0']);

  enLigne.valeur = false;
  const gh = creerGithub(opts); // comme au démarrage suivant : relu depuis le disque
  assert.deepStrictEqual((await gh.connues()).map((r) => r.tag_name).sort(), ['rune-v9.0.0', 'skald-v2.0.0']);
  const horsLigne = await gh.releases();
  assert.ok(horsLigne.injoignable, 'la liste gardée doit dire que GitHub n\'a pas répondu');
});
