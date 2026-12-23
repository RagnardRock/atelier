// Völva : formules et dés (formules.js), règles et variables d'une fiche (regles.js),
// macros en blocs (macros.js), cartes et ce que voit un joueur (carte.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const { charger } = require('../charger');

const { Formules: F, Regles: R, Macros: M, Carte: C } = charger('jdr/renderer', ['formules.js', 'regles.js', 'macros.js', 'carte.js']);
// Un hasard rejouable : alea() renvoie ces valeurs à tour de rôle (0.5 sur un d20 → 11).
const suite = (...v) => { let i = 0; return () => v[i++ % v.length]; };
const de = (n, faces) => (n - 1) / faces + 1e-9; // la valeur d'alea qui donne n sur ce dé

test('Völva : formules (dés, garder les meilleurs, variables, fonctions, comparaisons)', () => {
  const vars = { mod_for: 3, maitrise: 2, force_du_heros: 4 }; // @{Force du héros} devient @force_du_heros
  const v = (n) => vars[n];
  assert.equal(F.evaluer('1d20 + @mod_for', { variable: v, alea: () => de(12, 20) }).total, 15);
  assert.equal(F.evaluer('2d20kh1 + 3', { alea: suite(de(4, 20), de(17, 20)) }).total, 20);
  assert.equal(F.evaluer('4d6kh3', { alea: suite(de(1, 6), de(5, 6), de(6, 6), de(2, 6)) }).total, 13);
  assert.equal(F.evaluer('d%', { alea: () => de(42, 100) }).total, 42);
  assert.equal(F.evaluer('plancher((15 - 10) / 2)').total, 2);
  assert.equal(F.evaluer('min(3, 10) + max(1, 2) * 2').total, 7);
  assert.equal(F.evaluer('@{Force du héros} + 1', { variable: v }).total, 5);
  assert.equal(F.evaluer('@mod_for >= 3 et non (@maitrise > 5)', { variable: v }).total, 1);
  assert.ok(F.verifier('1d20 +'), 'une formule coupée est signalée');
  assert.equal(F.verifier('2d6 + @mod_for'), null);
  const nat = F.evaluer('1d20 + 5', { alea: () => de(20, 20) });
  assert.equal(F.naturel(nat), 'critique');
  assert.equal(F.texte('Dégâts : {1d6 + @mod_for}', { variable: v, alea: () => de(4, 6) }), 'Dégâts : 7');
});

test('Völva : les variables d\'une fiche suivent les règles et le modèle de la campagne', () => {
  const regles = R.norm(R.modele5e());
  const modeles = R.normModeles({ champs: [
    { nom: 'Points de ki', type: 'jauge', defaut: '2', max: '@niveau', pour: ['pj'] },
    { nom: 'Attaque', type: 'calcul', formule: '@mod_for + @maitrise', pour: ['pj'] },
    { nom: 'Rage', type: 'case', defaut: '0', pour: ['monstre'] },
  ] }, regles);
  const fiche = { sorte: 'pj', niveau: 5, carac: { for: 16, dex: 14 }, valeurs: { points_de_ki: 4 } };
  const ctx = R.contexte(fiche, regles, modeles);
  assert.equal(ctx.variable('mod_for'), 3);
  assert.equal(ctx.variable('maitrise'), 3);
  assert.equal(ctx.variable('attaque'), 6);
  assert.equal(ctx.variable('points_de_ki'), 4);
  assert.equal(ctx.variable('points_de_ki_max'), 5);
  assert.equal(ctx.variable('rage'), undefined, 'un champ des monstres n\'est pas sur un PJ');
  assert.deepEqual([...R.verifier(regles, modeles)], []);
  // Une variable qui dépend d'elle-même est refusée, pas une boucle sans fin.
  const boucle = R.norm({ ...regles, variables: [{ cle: 'a', nom: 'A', formule: '@b + 1' }, { cle: 'b', nom: 'B', formule: '@a' }] });
  assert.throws(() => R.contexte(fiche, boucle, modeles).variable('a'), /lui-même/);
});

test('Völva : une macro en blocs (lancer, si, choix, répéter, changer la fiche)', async () => {
  const macro = M.norm({ nom: 'Attaque', blocs: [
    { type: 'choix', question: 'Quelle arme ?', options: [
      { libelle: 'Épée', blocs: [{ type: 'variable', variable: 'degats', formule: '1d8' }] },
      { libelle: 'Arc', blocs: [{ type: 'variable', variable: 'degats', formule: '1d6' }] }] },
    { type: 'jet', libelle: 'Toucher', formule: '1d20 + @mod_for', variable: 'toucher' },
    { type: 'si', condition: '@toucher >= 15', alors: [
      { type: 'annonce', texte: 'Touché pour @degats !' },
      { type: 'fiche', champ: 'pv', operation: 'ajouter', formule: '-@degats' }], sinon: [{ type: 'annonce', texte: 'Raté.' }] },
    { type: 'repeter', fois: '2', blocs: [{ type: 'annonce', texte: 'Tour @tour' }] },
  ] });
  assert.deepEqual([...M.verifier(macro)], []);
  const changes = [];
  const r = await M.executer(macro, {
    variable: (n) => ({ mod_for: 3 }[n]),
    alea: suite(de(5, 6), de(14, 20)),
    demanderChoix: async (q, options) => { assert.equal(q, 'Quelle arme ?'); assert.deepEqual([...options], ['Épée', 'Arc']); return 1; },
    modifierFiche: (champ, op, v) => changes.push([champ, op, v]),
  });
  const textes = r.sorties.map((s) => s.texte);
  assert.deepEqual([...textes], ['Toucher', 'Touché pour 5 !', '@pv − 5', 'Tour 1', 'Tour 2']);
  assert.equal(r.sorties[0].total, 17);
  assert.deepEqual(changes, [['pv', 'ajouter', -5]]);
  // Une boucle trop longue s'arrête.
  const folle = M.norm({ blocs: [{ type: 'repeter', fois: '50', blocs: [{ type: 'repeter', fois: '50', blocs: [{ type: 'variable', variable: 'x', formule: '1' }] }] }] });
  await assert.rejects(M.executer(folle), /trop longtemps/);
});

test('Völva : un joueur ne reçoit que ce qu\'il a le droit de voir', () => {
  // Une carte de 10 × 10 cases de 32 px, un mur vertical au milieu, une pièce à droite.
  const carte = C.normCarte({ largeur: 320, hauteur: 320, grille: { taille: 32 }, murs: [{ a: [160, 0], b: [160, 320] }],
    pieces: [{ id: 'droite', points: [[160, 0], [320, 0], [320, 320], [160, 320]] }],
    decors: [{ media: 'decors/feu.webm', x: 10, y: 10 }, { media: 'decors/piege.png', calque: 'mj' }] });
  const scene = C.normScene({ nom: 'Crypte', brouillard: { actif: true, vision: true }, pions: [
    { id: 'heros', nom: 'Ysolde', fiche: 'pj-ysolde', x: 48, y: 48, pv: 12, pv_max: 20 },
    { id: 'gob', nom: 'Gobelin', fiche: 'monstre-gob', x: 96, y: 200, pv: 3, pv_max: 7 },
    { id: 'cache', nom: 'Assassin', x: 64, y: 64, cache: true },
    { id: 'loin', nom: 'Squelette', x: 240, y: 48 },
  ] });
  const v = C.vueJoueur(scene, carte, ['pj-ysolde']);
  assert.deepEqual(v.pions.map((p) => p.id), ['heros', 'gob'], 'le pion caché et celui derrière le mur ne partent pas');
  assert.equal(v.pions[0].pv, 12);
  assert.equal(v.pions[1].pv, undefined, 'les PV des autres restent chez le MJ');
  assert.equal(v.pions[1].sante, 'Blessé');
  assert.equal(v.carte.murs, undefined, 'les murs restent chez le MJ');
  assert.deepEqual(v.carte.decors.map((d) => d.media), ['decors/feu.webm']);
  assert.deepEqual([...C.mediasDeVue(v)], ['decors/feu.webm']);
  // Le MJ révèle la pièce de droite : le squelette apparaît.
  scene.brouillard.revele.push('droite');
  assert.ok(C.vueJoueur(scene, carte, ['pj-ysolde']).pions.some((p) => p.id === 'loin'));
  // Sans brouillard, tout ce qui n'est pas caché se voit.
  scene.brouillard.actif = false;
  assert.equal(C.vueJoueur(scene, carte, ['pj-ysolde']).brouillard, null);
});

test('Völva : murs, portes, grille et scènes reportées', () => {
  const carte = C.normCarte({ largeur: 320, hauteur: 320, grille: { taille: 32, metres: 1.5 }, murs: [{ a: [160, 0], b: [160, 320], porte: true }] });
  assert.equal(C.traverseMur([100, 100], [200, 100], carte), true, 'porte fermée');
  carte.murs[0].ouverte = true;
  assert.equal(C.traverseMur([100, 100], [200, 100], carte), false, 'porte ouverte');
  assert.equal(C.traverseMur([100, 100], [100, 200], carte), false);
  assert.deepEqual([...C.aligner(40, 70, carte)], [48, 80]);
  assert.deepEqual([...C.aligner(40, 70, carte, 2)], [32, 64]);
  assert.equal(C.distance([16, 16], [16 + 32 * 4, 16 + 32 * 2], carte).metres, 6, 'la diagonale compte une case');
  assert.equal(C.sante({ pv: 0, pv_max: 10 }), 'À terre');
  const r = C.reporter({ scenes: ['a', 'b', 'c'], jouees: ['a'] }, { scenes: ['d'] });
  assert.deepEqual([...r.seance.scenes], ['a']);
  assert.deepEqual([...r.suivante.scenes], ['b', 'c', 'd']);
});

test('Völva : le tableau blanc (liens entre cartes, traits, gomme)', () => {
  const { Tableau: T } = charger('jdr/renderer', ['tableau.js']);
  const t = T.norm({ elements: [{ id: 'a', sorte: 'note', x: 0, y: 0, l: 100, h: 50 }, { id: 'b', sorte: 'ref', ref: 'fiches:ysolde', x: 300, y: 0, l: 100, h: 50 }, { sorte: 'inconnue' }],
    liens: [{ de: 'a', a: 'zz' }], traits: [{ sorte: 'crayon', points: [[0, 0]] }, { sorte: 'cercle', x: 0, y: 200, l: 100, h: 50 }] });
  assert.equal(t.elements.length, 3);
  assert.equal(t.elements[2].sorte, 'note', 'une sorte inconnue devient une note');
  assert.equal(t.liens.length, 0, 'un lien vers une carte absente est retiré');
  assert.equal(t.traits.length, 1, 'un trait d\'un seul point est retiré');
  assert.ok(T.relier(t, 'a', 'b'));
  assert.equal(T.relier(t, 'b', 'a'), null, 'pas deux liens entre les mêmes cartes');
  const [p, q] = T.segment(t.elements[0], t.elements[1]);
  assert.deepEqual([...p], [100, 25]); assert.deepEqual([...q], [300, 25]);
  assert.equal(T.traitA(t, 100, 225)?.sorte, 'cercle', 'on touche le bord du cercle');
  assert.equal(T.traitA(t, 50, 225), null, 'pas son milieu');
  assert.ok(T.alleger([[0, 0], [1, 0], [2, 0], [10, 0], [11, 1]]).length <= 4);
  T.retirer(t, 'a');
  assert.equal(t.liens.length, 0, 'retirer une carte retire ses liens');
  assert.deepEqual({ ...T.cadreTout(t) }, { x: 0, y: 0, l: 400, h: 250 });
});
