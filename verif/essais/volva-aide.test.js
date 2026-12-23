// Völva : l'aide (F1). Les pages de jdr/aide/pages/*.md, rangées dans renderer/aide-pages.js par
// jdr/aide/construire.js : le fichier produit est à jour, chaque lien [[Page]] mène à une page,
// chaque image existe, et aucune adresse de serveur n'y est écrite.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { charger } = require('../charger');

const jdr = path.join(__dirname, '..', '..', 'jdr');
const { AIDE_PAGES: pages } = charger('jdr/renderer', ['aide-pages.js']);

test('Völva : aide-pages.js correspond aux pages (relancer node jdr/aide/construire.js sinon)', () => {
  const fichiers = fs.readdirSync(path.join(jdr, 'aide', 'pages')).filter((f) => f.endsWith('.md')).sort();
  assert.equal(pages.length, fichiers.length);
  fichiers.forEach((f, i) => {
    const md = fs.readFileSync(path.join(jdr, 'aide', 'pages', f), 'utf8').replace(/\r\n/g, '\n').trim() + '\n';
    assert.equal(pages[i].md, md, `${f} a changé depuis la dernière construction`);
  });
  assert.equal(pages[0].id, 'accueil');
});

test('Völva : les liens et les images de l\'aide mènent quelque part', () => {
  const titres = new Set(pages.map((p) => p.titre.toLowerCase()));
  for (const p of pages) {
    const sansCode = p.md.replace(/`[^`]*`/g, '');
    for (const [, cible] of sansCode.matchAll(/\[\[([^\]]+)\]\]/g)) assert.ok(titres.has(cible.toLowerCase()), `${p.id} : lien vers « ${cible} » sans page`);
    for (const [, img] of p.md.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) assert.ok(fs.existsSync(path.join(jdr, 'aide', 'images', img)), `${p.id} : image ${img} absente`);
  }
});

test('Völva : l\'aide ne contient aucune adresse de serveur', () => {
  for (const p of pages) assert.doesNotMatch(p.md, /https?:\/\/(?!<)[^\s)]+/, `${p.id} contient une adresse`);
});
