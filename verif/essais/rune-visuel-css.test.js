// Rune : inspecteur du mode visuel, règles CSS par classe et par appareil (renderer/visuel-css.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const { charger } = require('../charger');
// les objets viennent d'un autre contexte (charger) : on compare leur contenu
const egal = (a, b) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b);

const { VisuelCss: C } = charger('ide/renderer', ['visuel-css.js']);

const FEUILLE = `/* Mon site */
:root { --accent: #c33; }
.titre {
  color: red;
  font-size: 2rem; /* grand */
}

@media (max-width: 640px) {
  .menu { display: none; }
}
`;

test('Rune inspecteur : lire une règle, commentaires et chaînes compris', () => {
  egal(C.lire(FEUILLE, '.titre'), { color: 'red', 'font-size': '2rem' });
  egal(C.lire(FEUILLE, '.menu', 'telephone'), { display: 'none' });
  egal(C.lire(FEUILLE, '.menu'), {});
  egal(C.lire('a { content: "x;y}"; color: blue }', 'a'), { content: '"x;y}"', color: 'blue' });
  egal(C.lire('.b{background:url(data:image/png;base64,AAA)}', '.b'), { background: 'url(data:image/png;base64,AAA)' });
});

test('Rune inspecteur : écrire ne change que la règle visée', () => {
  const t = C.ecrire(FEUILLE, '.titre', 'ordinateur', { color: 'var(--accent)', 'margin-top': '8px' });
  assert.match(t, /\.titre \{\n {2}color: var\(--accent\);\n {2}font-size: 2rem;\n {2}margin-top: 8px;\n\}/);
  assert.equal(t.startsWith('/* Mon site */\n:root { --accent: #c33; }\n'), true);
  assert.equal(t.endsWith('@media (max-width: 640px) {\n  .menu { display: none; }\n}\n'), true);
  // valeur vide = propriété retirée ; plus rien = règle retirée
  const sans = C.ecrire(FEUILLE, '.titre', 'ordinateur', { color: '', 'font-size': '' });
  assert.equal(sans.includes('.titre'), false);
  assert.match(sans, /:root \{ --accent: #c33; \}\n\n@media/);
});

test('Rune inspecteur : une règle par appareil, dans le bon ordre', () => {
  let t = C.ecrire(FEUILLE, '.nouveau', 'ordinateur', { padding: '4px' });
  // une nouvelle règle « ordinateur » va avant le premier @media (sinon elle gagnerait sur téléphone)
  assert.ok(t.indexOf('.nouveau') < t.indexOf('@media'));
  t = C.ecrire(t, '.titre', 'telephone', { 'font-size': '1.4rem' });
  assert.match(t, /@media \(max-width: 640px\) \{\n {2}\.menu \{ display: none; \}\n {2}\.titre \{\n {4}font-size: 1\.4rem;\n {2}\}\n\}/);
  t = C.ecrire(t, '.titre', 'tablette', { 'font-size': '1.7rem' });
  assert.ok(t.indexOf('(max-width: 1024px)') < t.indexOf('(max-width: 640px)'));
  egal(C.lire(t, '.titre', 'tablette'), { 'font-size': '1.7rem' });
  // bloc @media vidé : retiré
  t = C.ecrire(t, '.titre', 'tablette', { 'font-size': '' });
  assert.equal(t.includes('1024px'), false);
  // feuille vide
  assert.equal(C.ecrire('', '.x', 'telephone', { color: 'red' }), '@media (max-width: 640px) {\n  .x {\n    color: red;\n  }\n}\n');
  // « screen and » est reconnu comme le même appareil
  egal(C.lire('@media screen and (max-width:640px){.y{color:red}}', '.y', 'telephone'), { color: 'red' });
});

test('Rune inspecteur : feuille du site, nom de classe, essai et différence', () => {
  const page = '<link rel="stylesheet" href="assets/bifrost-blocs.css"><link rel="stylesheet" href="css/style.css?v=2"><link href="assets/bf-theme.css" rel="stylesheet"><link rel="stylesheet" href="https://cdn/x.css">';
  egal(C.feuilles(page), ['assets/bifrost-blocs.css', 'css/style.css', 'assets/bf-theme.css']);
  assert.equal(C.feuilleDuSite(page), 'css/style.css');
  assert.equal(C.feuilleDuSite('<link rel="stylesheet" href="assets/bf-theme.css">'), null);
  assert.equal(C.nomClasse('h1', 'Bienvenue chez nous'), 'titre-bienvenue');
  assert.equal(C.nomClasse('h1', 'Bienvenue', new Set(['titre-bienvenue'])), 'titre-bienvenue-2');
  assert.equal(C.nomClasse('div', ''), 'bloc');
  egal([...C.classes('<a class="x y"><b class=\'z\'>')], ['x', 'y', 'z']);
  assert.equal(C.texteEssai({ ordinateur: { '.t': { color: 'red', margin: '' } }, telephone: { '.t': { display: 'none' } } }),
    '.t { color: red; }\n@media (max-width: 640px) {\n.t { display: none; }\n}\n');
  egal(C.difference('abcdef', 'abXYef'), { debut: 2, fin: 4, texte: 'XY' });
  assert.equal(C.difference('a', 'a'), null);
});

test('style au survol : essayé aussi sur l\'élément marqué par la page', () => {
  assert.equal(C.texteEssai({ ordinateur: { '.bouton:hover': { color: 'red' } } }), '.bouton:hover, .bouton[data-rune-survol] { color: red; }\n');
});
