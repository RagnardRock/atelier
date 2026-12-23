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
  assert.deepEqual([...B.filtrer(liste, { filtre: 'monstre', recherche: '"fp 2"' }).map((e) => e.nom)], ['Le gardien']);
  // #tag : seulement les éléments qui ont ce tag (début du tag, sans accents).
  assert.deepEqual([...B.filtrer(liste, { recherche: '#secr' }).map((e) => e.nom)].sort(), ['Mère Ysolde', 'Secrets du village']);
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
  // L'identifiant d'un nouvel élément : son nom, puis -2, -3… (jamais un nom refusé par Windows).
  assert.equal(B.uid('Mère Ysolde'), 'mere-ysolde');
  assert.equal(B.uid('Mère Ysolde', new Set(['mere-ysolde', 'mere-ysolde-2'])), 'mere-ysolde-3');
  assert.equal(B.uid('Con'), 'con-2');
});

test('Völva : la recherche fouille les textes, et les liens [[id]] relient les éléments', () => {
  const camp = {
    fiches: [B.normFiche({ id: 'epee-longue', sorte: 'objet', nom: 'Épée longue', notes: 'Polyvalente, 1d8 tranchant.' }),
      { ...B.normFiche({ sorte: 'pnj', nom: 'Hjalmar', notes: 'Il garde une [[epee-longue|vieille lame]] sous le comptoir.' }), id: 'hjalmar-x1y2' }],
    notes: [{ ...B.lireNote('armes', '---\nnom: Armes du village\n---\n- [[epee-longue]]\n- [[Hjalmar]]\n- [[hache]]'), id: 'armes' }],
    tables: [{ ...B.normTable({ nom: 'Butin', lignes: [{ texte: 'Une bourse de {2d6} pièces', poids: 1 }] }), id: 'butin' }],
    medias: [],
  };
  const liste = B.elements(camp);
  // Un mot qui n'est que dans le texte (notes d'une fiche, ligne de table), avec un extrait autour.
  assert.deepEqual([...B.filtrer(liste, { recherche: 'comptoir' }).map((e) => e.nom)], ['Hjalmar']);
  assert.deepEqual([...B.filtrer(liste, { recherche: 'bourse' }).map((e) => e.nom)], ['Butin']);
  assert.deepEqual(B.extrait(liste.find((e) => e.nom === 'Hjalmar'), 'comptoir')[1], 'comptoir');
  // Le nom compte plus que le texte.
  const r = B.filtrer(liste, { recherche: 'epee' });
  assert.equal([...r].sort((a, b) => b.score - a.score)[0].nom, 'Épée longue');
  // Résoudre : par id, par nom, par id sans les 4 lettres au hasard ; sinon rien.
  assert.equal(B.resoudre(liste, 'epee-longue').nom, 'Épée longue');
  assert.equal(B.resoudre(liste, 'Épée Longue').cle, 'fiches:epee-longue');
  assert.equal(B.resoudre(liste, 'hjalmar').cle, 'fiches:hjalmar-x1y2');
  assert.equal(B.resoudre(liste, 'hache'), null);
  // Mène à / cité dans.
  const armes = liste.find((e) => e.cle === 'notes:armes');
  assert.deepEqual([...B.liensDe(liste, armes).map((e) => e.nom)], ['Épée longue', 'Hjalmar']);
  assert.deepEqual([...B.citePar(liste, liste.find((e) => e.cle === 'fiches:epee-longue')).map((e) => e.nom).sort()], ['Armes du village', 'Hjalmar']);
  // Le Markdown : un lien trouvé porte sa clé, un lien cassé est marqué, le texte reste échappé.
  const html = B.markdown('- [[epee-longue]] et [[hache]] <b>', B.lienVers(liste));
  assert.match(html, /<a class="lien-interne" data-cle="fiches:epee-longue"[^>]*>Épée longue<\/a>/);
  assert.match(html, /lien-interne casse[^>]*>hache</);
  assert.match(html, /&lt;b&gt;/);
  assert.match(B.markdown('[[x|Texte]]'), /<span class="lien-interne">Texte<\/span>/);
  // Une ligne de table tire dans une autre table par son id aussi ; un lien vers autre chose garde son texte.
  const sous = { ...B.normTable({ nom: 'Gemmes', lignes: [{ texte: 'Un rubis', poids: 1 }] }), id: 'gemmes' };
  const t = B.normTable({ nom: 'Coffre', lignes: [{ texte: '[[gemmes]] et [[epee-longue|une épée]]', poids: 1 }] });
  assert.equal(B.tirer(t, [sous]).texte, 'Un rubis et une épée');
});

test('Völva : inventaire et capacités d\'une fiche, remis d\'aplomb et cités par l\'objet', () => {
  const f = B.normFiche({ sorte: 'pj', nom: 'Thorvald', or: '12',
    inventaire: [{ ref: 'arc-long', nom: 'Arc long', quantite: '2', equipe: 1 }, { nom: '' }, 'rien'],
    capacites: [{ nom: 'Marque', sorte: 'magie', max: '2', restant: 5, recharge: 'jour' }] });
  assert.equal(f.or, 12);
  assert.equal(f.inventaire.length, 1);
  assert.equal(f.inventaire[0].quantite, 2);
  assert.equal(f.inventaire[0].equipe, true);
  const c = f.capacites[0];
  assert.equal(c.sorte, 'aptitude');
  assert.equal(c.max, 2);
  assert.equal(c.restant, 2);
  assert.equal(c.recharge, 'long');
  assert.deepEqual([...f.progression], []);
  const o = B.normFiche({ sorte: 'objet', nom: 'Arc long', jet: '1d8 + @mod_dex', prix: '50 po' });
  assert.equal(o.jet, '1d8 + @mod_dex');
  const camp = { fiches: [{ ...o, id: 'arc-long' }, { ...f, id: 'thorvald' }], notes: [], tables: [], medias: [] };
  const liste = B.elements(camp);
  assert.deepEqual([...B.citePar(liste, liste.find((e) => e.cle === 'fiches:arc-long')).map((e) => e.nom)], ['Thorvald']);
});

test('Völva : le coffre des joueurs chiffre, relit (aussi compressé) et refuse une autre clé', () => {
  const zlib = require('node:zlib');
  const crypto = require('node:crypto');
  const { chiffrer, dechiffrer } = require('../../jdr/coffre');
  const cle = crypto.randomBytes(32).toString('base64url');
  const texte = JSON.stringify({ fiche: { nom: 'Thorvald', pv: 22 } });
  assert.equal(dechiffrer(cle, chiffrer(cle, texte)), texte);
  // Ce que le navigateur envoie : gzip puis chiffré.
  assert.equal(dechiffrer(cle, chiffrer(cle, zlib.gzipSync(Buffer.from(texte)))), texte);
  assert.throws(() => dechiffrer(crypto.randomBytes(32).toString('base64url'), chiffrer(cle, texte)));
});
