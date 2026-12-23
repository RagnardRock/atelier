// Völva : la bibliothèque d'une campagne (renderer/biblio.js) : notes, tables aléatoires, dés,
// rangement en dossiers et recherche.
const test = require('node:test');
const assert = require('node:assert/strict');
const { charger } = require('../charger');

const { Biblio: B, Exemple } = charger('jdr/renderer', ['biblio.js', 'exemple.js']);
// Un hasard rejouable : toujours les mêmes « tirages ».
const suite = (...v) => { let i = 0; return () => v[i++ % v.length]; };

test('Völva : une note garde son en-tête et son texte (aller-retour)', () => {
  const n = { nom: 'Secrets : du village', dossier: ' Brumeval / Chapelle ', tags: ['secret', ' prêtresse '], visible: 'mj', maj: 123, texte: '# Titre\n\n---\nUne ligne avec : deux points' };
  const brut = B.ecrireNote(n);
  const lue = B.lireNote('secrets-ab12', brut);
  assert.equal(lue.nom, 'Secrets : du village');
  assert.equal(lue.dossier, 'Brumeval/Chapelle');
  assert.deepEqual([...lue.tags], ['secret', 'prêtresse']);
  assert.equal(lue.maj, 123);
  assert.equal(lue.texte, n.texte);
  // Une note sans en-tête (écrite à la main) reste lisible.
  const libre = B.lireNote('libre', 'Juste du texte');
  assert.equal(libre.nom, 'libre');
  assert.equal(libre.texte, 'Juste du texte');
});

test('Völva : le Markdown des notes est échappé (pas de HTML injecté)', () => {
  const h = B.markdown('# Titre\n- **gras** et *italique*\n<script>alert(1)</script>\n[[Butin]]');
  assert.match(h, /<h2>Titre<\/h2>/);
  assert.match(h, /<ul>\n<li><strong>gras<\/strong> et <em>italique<\/em><\/li>\n<\/ul>/);
  assert.doesNotMatch(h, /<script>/);
  assert.match(h, /&lt;script&gt;/);
  assert.match(h, /<span class="lien-interne">Butin<\/span>/);
});

test('Völva : les dés', () => {
  assert.deepEqual({ ...B.lancer('2d6+3', suite(0, 0.99)) }, { total: 1 + 6 + 3, detail: '[1, 6] +3' });
  assert.equal(B.lancer('d20', suite(0.5)).total, 11);
  assert.equal(B.lancer('1d4 - 1', suite(0)).total, 0);
  assert.equal(B.lancer('deux dés'), null);
});

test('Völva : une table aléatoire, ses plages, ses poids, ses dés et ses tables imbriquées', () => {
  const butin = B.normTable({ nom: 'Butin', lignes: [{ texte: '{2d10} pièces', poids: 3 }, 'Une potion'] });
  const rencontres = B.normTable({ nom: 'Rencontres', lignes: ['{1d4} rats', { texte: 'Rien', poids: 2 }, 'Un coffre : [[butin]]'] });
  assert.equal(B.deTable(rencontres), 'd4');
  assert.deepEqual([...B.plages(rencontres)], ['1', '2-3', '4']);
  assert.deepEqual([...B.plages(butin)], ['1-3', '4']);
  assert.equal(B.deTable(butin), 'd4');
  // 0.99 → jet 4 (le coffre), puis le butin : 0 → ligne 1, 2d10 : 0 et 0.99 → 1 + 10.
  const r = B.tirer(rencontres, [butin, rencontres], suite(0.99, 0, 0, 0.99));
  assert.equal(r.jet, 4);
  assert.equal(r.texte, 'Un coffre : 11 pièces');
  // Une table qui se tire elle-même s'arrête (pas de boucle sans fin).
  const boucle = B.normTable({ nom: 'Boucle', lignes: ['encore [[Boucle]]'] });
  assert.equal(B.tirer(boucle, [boucle], suite(0)).texte, 'encore Boucle');
  assert.equal(B.tirer(B.normTable({ nom: 'Vide' })).texte, '(table vide)');
});

test('Völva : rangement en dossiers, filtres et recherche sans accents', () => {
  const { fiches, notes, tables } = Exemple.contenu();
  const camp = {
    fiches: fiches.map((f, i) => ({ ...B.normFiche(f), id: `f${i}` })),
    notes: notes.map((n, i) => ({ ...n, id: `n${i}`, maj: 0 })),
    tables: tables.map((t, i) => ({ ...B.normTable(t), id: `t${i}` })),
    medias: [{ fichier: 'Taverne.jpg', taille: 2048, dossier: 'Brumeval/Taverne', tags: [] }, { fichier: 'theme.mp3', taille: 1 }, { fichier: 'lisezmoi.txt' }],
  };
  const liste = B.elements(camp);
  // Le .txt n'est pas un média connu : il n'apparaît pas.
  assert.equal(liste.length, fiches.length + notes.length + tables.length + 2);
  const n = B.compter(liste);
  assert.equal(n.pj, 2);
  assert.equal(n.monstre, 2);
  assert.equal(n.medias, 2);
  // Un dossier compte ses sous-dossiers.
  assert.deepEqual([...B.filtrer(liste, { dans: 'Brumeval' }).map((e) => e.nom)].sort(), ['Hjalmar l\'aubergiste', 'Mère Ysolde', 'Noms de villageois', 'Secrets du village', 'Taverne']);
  assert.deepEqual([...B.tousDossiers(liste, ['Ambiances'])], ['Ambiances', 'Brumeval', 'Brumeval/Taverne', 'La crypte', 'Personnages joueurs']);
  // Recherche : sans accents, tous les mots, dans le nom, les tags ou la petite ligne.
  assert.deepEqual([...B.filtrer(liste, { recherche: 'mere ysolde' }).map((e) => e.nom)], ['Mère Ysolde', 'Secrets du village']);
  assert.deepEqual([...B.filtrer(liste, { recherche: 'ysolde', filtre: 'pnj' }).map((e) => e.nom)], ['Mère Ysolde']);
  assert.deepEqual([...B.filtrer(liste, { recherche: 'SECRET' }).map((e) => e.nom)].sort(), ['Mère Ysolde', 'Secrets du village']);
  assert.deepEqual([...B.filtrer(liste, { filtre: 'monstre', recherche: 'fp 2' }).map((e) => e.nom)], ['Le gardien']);
  // Renommer un dossier déplace ses sous-dossiers, pas les dossiers qui lui ressemblent.
  assert.equal(B.deplacerChemin('Brumeval/Taverne', 'Brumeval', 'Village'), 'Village/Taverne');
  assert.equal(B.deplacerChemin('Brumevaltre', 'Brumeval', 'Village'), 'Brumevaltre');
});

test('Völva : une fiche abîmée ou d\'une autre sorte est remise d\'aplomb', () => {
  const f = B.normFiche({ sorte: 'dragon', nom: 'X', carac: { for: '18', dex: 'abc' }, pv: '', tags: 'a, b,,' });
  assert.equal(f.sorte, 'pnj');
  assert.equal(f.carac.for, 18);
  assert.equal(f.carac.dex, 10);
  assert.equal(f.pv, 10);
  assert.deepEqual([...f.tags], ['a', 'b']);
  assert.equal(B.mod(8), -1);
  assert.equal(B.signe(B.mod(16)), '+3');
  assert.equal(B.ligneFiche({ ...B.ficheVide('monstre', 'Squelette'), nombre: 4, ca: 13, pv_max: 13 }), 'FP 1/4 · CA 13 · PV 13 · ×4');
  assert.match(B.uid('Mère Ysolde'), /^mere-ysolde-[a-z0-9]{4}$/);
});
