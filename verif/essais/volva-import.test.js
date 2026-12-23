// Völva : l'import depuis Tafl (renderer/import-tafl.js) : murs des cartes, fiches et macros du pack JDR.
const test = require('node:test');
const assert = require('node:assert/strict');
const { charger } = require('../charger');

const V = charger('jdr/renderer', ['formules.js', 'macros.js', 'biblio.js', 'carte.js', 'import-tafl.js']);
const I = V.ImportTafl;

test('Völva : une carte Tafl donne des murs au bord des cases bloquées, sauf les tuiles transparentes', () => {
  // 4 × 3 cases : une colonne bloquée au milieu (x = 1), dont la case du bas est une tuile transparente.
  const c = {
    largeur: 4, hauteur: 3,
    collisions: [1, 2, 1, 1, 1, 2, 1, 1, 1, 2, 1, 1],
    calques: [{ profondeur: 'dessous', cases: [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0] }],
  };
  const murs = I.murs({ tuiles: [{}, { transparent: true }] }, c, 10);
  const txt = Array.from(murs, (m) => `${m.a.join(',')}-${m.b.join(',')}`).sort();
  // Les bords verticaux de x = 1 sur les deux premières lignes, et le bas de la case (1, 1).
  assert.deepEqual(txt, ['10,0-10,20', '10,20-20,20', '20,0-20,20']);
});

test('Völva : un monstre Tafl devient une fiche, avec une macro valide par attaque', () => {
  const m = {
    id: 'gobelin', nom: 'Gobelin', fp: '1/4', type: 'humanoïde (gobelinoïde)', taille: 'petite', ca: 15, ca_texte: 'cuir', pv: 7, pv_des: '2d6', vitesse: 9,
    carac: { for: 8, dex: 14, con: 10, int: 10, sag: 8, cha: 8 }, sauvegardes: {},
    actions: [{ nom: 'Cimeterre', attaque: 4, degats: '1d6+2', type_degats: 'tranchant' }, { nom: 'Souffle', sauvegarde: { carac: 'dex', dd: 12, moitie: true }, degats: '2d6', type_degats: 'feu' }],
  };
  const f = I.ficheMonstre(m, 'Tafl/Essai');
  assert.equal(f.sorte, 'monstre');
  assert.equal(f.dossier, 'Tafl/Essai/Bestiaire');
  assert.equal(f.carac.dex, 14);
  assert.equal(f.pv_max, 7);
  assert.match(f.notes, /Cimeterre : \+4 pour toucher, 1d6\+2 tranchants/);
  assert.match(f.notes, /Souffle : sauvegarde de DEX DD 12, 2d6 feu \(moitié si réussie\)/);
  assert.doesNotMatch(f.notes, /Sauvegardes :/);
  const macros = I.macrosMonstre(m, 'gobelin');
  assert.deepEqual([...macros.map((x) => x.nom)], ['Cimeterre', 'Souffle']);
  assert.equal(macros[0].fiche, 'gobelin');
  assert.deepEqual([...macros[0].blocs.map((b) => b.formule)], ['1d20 + 4', '1d6 + 2']);
  for (const x of macros) assert.deepEqual([...V.Macros.verifier(x)], []);
});

test('Völva : objets, personnages et sorts de Tafl', () => {
  const o = I.ficheObjet({ id: 'epee-longue', nom: 'Épée longue', prix: 15, categorie: 'arme', jdr: { arme: { degats: '1d8', type: 'tranchant', proprietes: [], polyvalente: '1d10' } } }, 'T');
  assert.equal(o.resume, '1d8 tranchants, polyvalente (1d10), 15 po');
  const p = I.fichePerso({ id: 'pip', nom: 'Pip', description: 'Un roublard.', jdr: { classe: 'roublard', niveau: 1, carac: { dex: 15 }, equipement: { arme: 'dague' }, sorts: [] } }, 'T');
  assert.equal(p.sorte, 'pj');
  assert.equal(p.carac.dex, 15);
  assert.match(p.notes, /Équipement : \[\[dague\]\]/);
  const s = I.noteSort({ id: 'trait-de-feu', nom: 'Trait de feu', niveau: 0, ecole: 'évocation', temps: '1 action', portee: '36 m', composantes: ['V', 'S'], duree: 'instantanée', description: 'Une flamme.' }, 'T');
  assert.equal(s.dossier, 'T/Sorts');
  assert.match(s.texte, /^\*Tour de magie, évocation\*/);
  assert.match(s.texte, /\*\*Composantes\*\* : V, S/);
});
