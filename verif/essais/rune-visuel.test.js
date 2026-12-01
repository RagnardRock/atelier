// Rune : mode visuel de l'aperçu. Retrouver l'élément cliqué, déplacer une section, placer un bloc.
const test = require('node:test');
const assert = require('node:assert/strict');
const { charger } = require('../charger');
// les objets viennent d'un autre contexte (charger) : on compare leur contenu
const egal = (a, b) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b);

const { VisuelTexte: V } = charger('ide/renderer', ['bifrost-flags.js', 'visuel-texte.js']);

const PAGE = `<!doctype html>
<html>
<head><title>A</title><script>const s = '<section>';</script></head>
<body>
  <main>
    <section id="a">
      <h1>A</h1>
    </section>
    <section id="b"><p>B</p></section>
    <section id="c">
      <p>C <img src="x.png"></p>
    </section>
  </main>
</body>
</html>
`;
const pos = (id) => PAGE.indexOf(`<section id="${id}"`);

test('Rune visuel : chaque balise de la page servie porte sa position', () => {
  const h = V.annoter(PAGE);
  assert.match(h, new RegExp(`<section data-rune="${pos('b')}" id="b">`));
  assert.match(h, /<script data-rune="\d+">const s = '<section>';<\/script>/); // pas dans le script
  // retirer les marques redonne le texte d'origine
  assert.equal(h.replace(/ data-rune="\d+"/g, ''), PAGE);
});

test('Rune visuel : trouver l’élément, avec sa balise fermante', () => {
  const e = V.trouver(PAGE, pos('b'), 'section');
  assert.equal(PAGE.slice(e.debut, e.finEl), '<section id="b"><p>B</p></section>');
  assert.equal(V.trouver(PAGE, pos('b'), 'div'), null);
  assert.equal(V.trouver(PAGE, pos('b') + 1), null);
  const img = V.trouver(PAGE, PAGE.indexOf('<img'));
  assert.equal(PAGE.slice(img.debut, img.finEl), '<img src="x.png">');
});

test('Rune visuel : déplacer une section garde l’indentation', () => {
  const r = V.deplacer(PAGE, pos('c'), pos('a'), false);
  const h = V.appliquer(PAGE, r);
  assert.ok(h.includes(`  <main>
    <section id="c">
      <p>C <img src="x.png"></p>
    </section>
    <section id="a">`));
  assert.ok(h.includes('<section id="b"><p>B</p></section>\n  </main>'));
  // descendre la première après la deuxième
  const h2 = V.appliquer(PAGE, V.deplacer(PAGE, pos('a'), pos('b'), true));
  assert.ok(h2.indexOf('id="b"') < h2.indexOf('id="a"') && h2.indexOf('id="a"') < h2.indexOf('id="c"'));
  assert.equal(h2.split('\n').length, PAGE.split('\n').length);
  // déjà à sa place, ou dans elle-même : rien
  assert.equal(V.deplacer(PAGE, pos('b'), pos('a'), true), null);
  assert.equal(V.deplacer(PAGE, pos('a'), PAGE.indexOf('<h1>'), true), null);
});

test('Rune visuel : où insérer un bloc avant ou après une section', () => {
  const p = V.place(PAGE, V.trouver(PAGE, pos('b')), true);
  const h = PAGE.slice(0, p.offset) + p.avant + '<section id="n"></section>' + p.apres + PAGE.slice(p.offset);
  assert.ok(h.includes('<section id="b"><p>B</p></section>\n    <section id="n"></section>\n    <section id="c">'));
  const q = V.place(PAGE, V.trouver(PAGE, pos('a')), false);
  const h2 = PAGE.slice(0, q.offset) + q.avant + '<x></x>' + q.apres + PAGE.slice(q.offset);
  assert.ok(h2.includes('  <main>\n    <x></x>\n    <section id="a">'));
});

test('Rune visuel : texte modifié sur place, seul le contenu change', () => {
  const p = PAGE.indexOf('<h1>');
  const h = V.appliquer(PAGE, V.remplacerContenu(PAGE, p, 'h1', 'Titre &amp; <em>neuf</em>'));
  assert.equal(h, PAGE.replace('<h1>A</h1>', '<h1>Titre &amp; <em>neuf</em></h1>'));
  assert.equal(V.remplacerContenu(PAGE, p, 'h1', 'A'), null);
  assert.equal(V.remplacerContenu(PAGE, p, 'p', 'x'), null);
});

test('Rune visuel : image remplacée (src, srcset retiré) et chemins', () => {
  const html = `<p><img alt="" srcset="a@2x.jpg 2x" src='img/a.jpg' data-src="x"></p>`;
  const h = V.appliquer(html, V.changerSrc(html, 3, 'img/b "c".jpg'));
  assert.equal(h, `<p><img alt="" src="img/b &quot;c&quot;.jpg" data-src="x"></p>`);
  assert.equal(V.cheminImage('services/eau.html', '../assets/photos/x.jpg', 'Ma Photo été.JPG'), 'assets/photos/ma-photo-ete.jpg');
  assert.equal(V.cheminImage('index.html', 'https://x/y.png', 'a.png'), 'assets/img/a.png');
  assert.equal(V.cheminImage('index.html', '../../hors.png', 'a.png'), 'assets/img/a.png');
  assert.equal(V.cheminImage('index.html', 'logo.png', 'b.webp'), 'b.webp');
  assert.equal(V.relatif('services/eau.html', 'assets/img/a.png'), '../assets/img/a.png');
  assert.equal(V.relatif('index.html', 'assets/img/a.png'), 'assets/img/a.png');
  assert.equal(V.relatif('a/b/p.html', 'a/c/x.png'), '../c/x.png');
});

// --- Rune 1.7 : glisser n'importe où, dupliquer, supprimer, propriétés, arbre ---

const SITE = `<body>
  <main>
    <section id="a">
      <h1 data-bf="accueil.titre">A</h1>
      <p>Texte <strong>gras</strong></p>
    </section>
    <div id="vide"></div>
    <ul data-bf-liste="actus">
      <li data-bf-element><h3 data-bf="titre">Un</h3></li>
    </ul>
  </main>
</body>
`;
const at = (s) => SITE.indexOf(s);

test('Rune visuel : déposer dans une section ou dans un conteneur vide', () => {
  // le titre va à la fin de la liste…
  let r = V.deplacer(SITE, at('<h1'), at('<div id="vide"'), false, true);
  assert.equal(V.appliquer(SITE, r).includes('<div id="vide">\n      <h1 data-bf="accueil.titre">A</h1>\n    </div>'), true);
  // … et dans une section : à la fin de son contenu, avec l'indentation de ses enfants
  r = V.deplacer(SITE, at('<div id="vide"'), at('<section id="a"'), false, true);
  assert.match(V.appliquer(SITE, r), /<p>Texte <strong>gras<\/strong><\/p>\n {6}<div id="vide"><\/div>\n {4}<\/section>/);
  // pas dans lui-même, ni dans un paragraphe
  assert.equal(V.deplacer(SITE, at('<section id="a"'), at('<h1'), false, true), null);
  assert.equal(V.placeDedans(SITE, V.trouver(SITE, at('<p>'))), null);
  // placeCible : la même chose pour un bloc ou une image
  const p = V.placeCible(SITE, at('<div id="vide"'), false, true);
  assert.equal(V.appliquer(SITE, [V.inserer(p, '<img src="a.png" alt="">')]).includes('<div id="vide">\n      <img src="a.png" alt="">\n    </div>'), true);
  assert.equal(V.unite(SITE), '  ');
  assert.equal(V.unite('<div>\n    <p>x</p>\n</div>'), '    ');
});

test('Rune visuel : dupliquer renomme les clés Bifrost, sauf dans une liste', () => {
  let t = V.appliquer(SITE, V.dupliquer(SITE, at('<h1')));
  assert.match(t, /<h1 data-bf="accueil.titre">A<\/h1>\n {6}<h1 data-bf="accueil.titre-2">A<\/h1>/);
  t = V.appliquer(t, V.dupliquer(t, t.indexOf('<h1')));
  assert.match(t, /accueil\.titre-3/); // titre-2 est déjà pris
  // un élément de liste garde ses clés (chaque élément a les mêmes)
  t = V.appliquer(SITE, V.dupliquer(SITE, at('<li')));
  assert.equal(t.split('data-bf="titre"').length - 1, 2);
  assert.equal(V.dupliquer(SITE, at('<body')), null);
});

test('Rune visuel : supprimer retire les lignes de l’élément', () => {
  const t = V.appliquer(SITE, V.supprimer(SITE, at('<div id="vide"')));
  assert.equal(t.includes('vide'), false);
  assert.equal(t.includes('    </section>\n    <ul'), true);
  assert.equal(V.supprimer(SITE, at('<body')), null);
});

test('Rune visuel : attributs, classes, parents et arbre de la page', () => {
  const h1 = at('<h1');
  let t = V.appliquer(SITE, V.attribut(SITE, h1, 'class', 'titre grand'));
  assert.match(t, /<h1 data-bf="accueil.titre" class="titre grand">/);
  t = V.appliquer(t, V.ajouterClasse(t, h1, 'rouge'));
  assert.match(t, /class="titre grand rouge"/);
  assert.equal(V.ajouterClasse(t, h1, 'rouge'), null);
  t = V.appliquer(t, V.attribut(t, h1, 'class', null));
  assert.equal(t, SITE);
  assert.match(V.appliquer(SITE, V.attribut(SITE, h1, 'title', 'Il a dit "oui"')), /title="Il a dit &quot;oui&quot;"/);
  assert.match(V.appliquer(SITE, V.attribut(SITE, at('<div id'), 'hidden', true)), /<div id="vide" hidden>/);
  egal(V.ancetres(SITE, at('<strong')).map((e) => e.tag), ['p', 'section', 'main', 'body']);
  const arbre = V.arbre(SITE);
  assert.equal(arbre[0].e.tag, 'main');
  egal(arbre[0].enfants.map((n) => n.e.tag), ['section', 'div', 'ul']);
  assert.equal(V.extrait(SITE, V.trouver(SITE, at('<p>'))), 'Texte gras');
  // un élément vide (<div></div>) a bien sa balise fermante
  const vide = V.trouver(SITE, at('<div id="vide"'));
  assert.equal(SITE.slice(vide.debut, vide.finEl), '<div id="vide"></div>');
});

// --- Rune 1.9 : plusieurs éléments, copier-coller entre pages, image de fond ---
const LISTE = `<main>
  <section id="a">
    <h2 data-bf="a.titre">A</h2>
    <p>Un</p>
    <p>Deux</p>
  </section>
  <section id="b">
    <p>Trois</p>
  </section>
</main>`;
const ou = (html, s) => html.indexOf(s);

test('Rune visuel : sommets : ordre du texte, sans les éléments contenus dans un autre choisi', () => {
  const r = V.sommets(LISTE, [ou(LISTE, '<p>Deux'), ou(LISTE, '<section id="a"'), ou(LISTE, '<p>Trois')]);
  egal(r.map((e) => e.attrs.id || e.tag), ['a', 'p']);
});

test('Rune visuel : supprimer plusieurs éléments en une fois', () => {
  const r = V.supprimerPlusieurs(LISTE, [ou(LISTE, '<p>Un'), ou(LISTE, '<p>Trois')]);
  const t = V.appliquer(LISTE, r);
  assert.ok(!t.includes('Un') && !t.includes('Trois') && t.includes('<p>Deux</p>'));
});

test('Rune visuel : dupliquer plusieurs : clés renommées sans collision entre les copies', () => {
  const h = '<main>\n  <h2 data-bf="t">A</h2>\n  <h3 data-bf="t-2">B</h3>\n</main>';
  const t = V.appliquer(h, V.dupliquerPlusieurs(h, [ou(h, '<h2'), ou(h, '<h3')]));
  assert.equal(t, '<main>\n  <h2 data-bf="t">A</h2>\n  <h2 data-bf="t-3">A</h2>\n  <h3 data-bf="t-2">B</h3>\n  <h3 data-bf="t-4">B</h3>\n</main>');
});

test('Rune visuel : déplacer plusieurs éléments : les uns sous les autres, à la place visée', () => {
  const r = V.deplacerPlusieurs(LISTE, [ou(LISTE, '<p>Un'), ou(LISTE, '<h2')], ou(LISTE, '<p>Trois'), true);
  const t = V.appliquer(LISTE, r);
  assert.equal(t, `<main>
  <section id="a">
    <p>Deux</p>
  </section>
  <section id="b">
    <p>Trois</p>
    <h2 data-bf="a.titre">A</h2>
    <p>Un</p>
  </section>
</main>`);
  // juste avant le premier choisi : il reste en place, le second le rejoint
  const r2 = V.deplacerPlusieurs(LISTE, [ou(LISTE, '<h2'), ou(LISTE, '<p>Deux')], ou(LISTE, '<h2'), false);
  assert.ok(V.appliquer(LISTE, r2).includes('<h2 data-bf="a.titre">A</h2>\n    <p>Deux</p>\n    <p>Un</p>'));
  // dans un élément choisi : impossible
  assert.equal(V.deplacerPlusieurs(LISTE, [ou(LISTE, '<section id="a"'), ou(LISTE, '<p>Trois')], ou(LISTE, '<p>Un'), true), null);
});

test('Rune visuel : rebaser : chemins réécrits pour une page d\'un autre dossier', () => {
  const m = '<a href="contact.html#x"><img src="assets/a.png" style="background:url(\'img/f.jpg\')"></a><a href="https://x.fr">';
  assert.equal(V.rebaser(m, 'index.html', 'blog/article.html'), '<a href="../contact.html#x"><img src="../assets/a.png" style="background:url(\'../img/f.jpg\')"></a><a href="https://x.fr">');
  assert.equal(V.rebaser('<img src="../assets/a.png">', 'blog/a.html', 'index.html'), '<img src="assets/a.png">');
  assert.equal(V.rebaser(m, 'a.html', 'b.html'), m);
});

test('Rune visuel : renommerCles : seulement les clés déjà prises, site.* gardées si demandé', () => {
  const prises = new Set(['titre', 'site.nom']);
  assert.equal(V.renommerCles('<h2 data-bf="titre"></h2><p data-bf="texte"></p><a data-bf="site.nom">', prises, (c) => c.startsWith('site.')),
    '<h2 data-bf="titre-2"></h2><p data-bf="texte"></p><a data-bf="site.nom">');
});

test('Rune visuel : image de fond dans l\'attribut style, le reste gardé', () => {
  const h = '<section style="color: red; background-image: url(a.png)"><p>x</p></section>';
  assert.equal(V.appliquer(h, V.imageDeFond(h, 0, 'assets/img/fond.jpg')),
    '<section style="color: red; background-image: url(\'assets/img/fond.jpg\'); background-size: cover; background-position: center"><p>x</p></section>');
});
