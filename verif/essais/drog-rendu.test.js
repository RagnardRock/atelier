// Drög : une maquette devient du HTML/CSS flaggé Bifrost (renderer/rendu.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const { charger } = require('../charger');

const { Doc, Rendu, Modeles } = charger('maquette/renderer', ['doc.js', 'rendu.js', 'modeles.js']);

test('Drög : le site vitrine sort avec ses pages, son thème et ses flags', () => {
  const d = Modeles.vitrine('Plomberie Martin');
  const fichiers = Rendu.site(structuredClone(d));
  const noms = fichiers.map((f) => f.rel);
  for (const f of ['index.html', 'contact.html', 'assets/style.css', 'assets/bf-theme.css', 'assets/images/attente.svg']) assert.ok(noms.includes(f), f);
  const index = fichiers.find((f) => f.rel === 'index.html').texte;
  assert.match(index, /<h1 class="titre" data-bf="accueil\.titre">/);
  assert.match(index, /data-bf-liste="services"/);
  assert.equal((index.match(/data-bf-element/g) || []).length, 3);
  assert.match(index, /<a href="contact.html" data-bf="menu\.contact">Contact<\/a>/);
  assert.match(index, /<img src="assets\/images\/attente.svg" alt="" data-bf="accueil.photo">/);
  // Pas de reste de l'éditeur dans le site.
  assert.doesNotMatch(index, /data-id=|data-t=|data-page=/);
  const theme = fichiers.find((f) => f.rel === 'assets/bf-theme.css').texte;
  assert.match(theme, /--c-principale: #1f3b4d;/);
  assert.match(theme, /--police-titres:/);
  assert.deepEqual([...Doc.verifier(d)], []);
});

test('Drög : les éléments d\'une liste partagent les classes du premier', () => {
  const index = Rendu.site(structuredClone(Modeles.vitrine('X'))).find((f) => f.rel === 'index.html').texte;
  const cartes = index.match(/<div class="([a-z0-9-]+)" data-bf-element>/g);
  assert.equal(cartes.length, 3);
  assert.equal(new Set(cartes).size, 1);
});

test('Drög : un cadre libre se place en % et s\'empile sur téléphone', () => {
  const d = Doc.nouveau('X');
  const s = Doc.section({ nom: 'Haut' });
  s.enfants.push(Doc.noeud('texte', { nom: 'Bas', x: 10, y: 300, l: 40, h: null }), Doc.noeud('texte', { nom: 'Haut texte', x: 50, y: 20, l: 40, h: null }));
  d.pages[0].racine.enfants.push(s);
  const { css } = Rendu.page(d, d.pages[0], { mode: 'export' });
  assert.match(css, /\.bas \{ position: absolute; left: 10%; top: 300px; width: 40%;/);
  const tel = css.slice(css.indexOf('@media (max-width: 640px)'));
  assert.match(tel, /\.haut \{[^}]*display: flex; flex-direction: column/);
  // Ordre de haut en bas : « Haut texte » (y 20) avant « Bas » (y 300).
  assert.match(tel, /\.haut-texte \{ order: 0; \}/);
  assert.match(tel, /\.bas \{ order: 1; \}/);
});

test('Drög : un cadre découpé en étoile garde sa photo flaggée', () => {
  const d = Doc.nouveau('X');
  const s = Doc.section();
  const etoile = Doc.noeud('cadre', { nom: 'Étoile', decoupe: 'etoile', marge: 0 });
  etoile.enfants.push(Doc.noeud('image', { nom: 'Photo', bf: { cle: 'accueil.photo', type: 'image' } }));
  s.enfants.push(etoile);
  d.pages[0].racine.enfants.push(s);
  const r = Rendu.page(d, d.pages[0], { mode: 'export', images: 'fichiers' });
  assert.match(r.css, /\.etoile \{[^}]*clip-path: polygon\(50% 0%,/);
  assert.match(r.html, /data-bf="accueil\.photo"/);
});

test('Drög : les clés en double sont signalées', () => {
  const d = Doc.nouveau('X');
  const s = Doc.section();
  s.enfants.push(Doc.noeud('texte', { nom: 'A', bf: { cle: 'accueil.titre', type: 'texte' } }), Doc.noeud('texte', { nom: 'B', bf: { cle: 'accueil.titre', type: 'texte' } }));
  d.pages[0].racine.enfants.push(s);
  const a = Doc.verifier(d);
  assert.equal(a.length, 1);
  assert.match(a[0].texte, /accueil\.titre/);
});
