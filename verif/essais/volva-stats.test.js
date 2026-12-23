// Völva 0.12 : les chiffres d'une campagne (stats.json) et le récap de fin de séance.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { charger } = require('../charger');

test('Völva : stats (temps, jets, dégâts) et récap de fin de séance', () => {
  const { Stats: S } = charger('jdr/renderer', ['stats.js']);
  const st = S.norm({ prep: -5, jours: { x: 'bidule' }, seances: { s1: { des: 'a' } }, joueurs: [] });
  assert.equal(st.prep, 0);
  assert.equal(st.seances.s1.des, 0);
  assert.equal(Object.keys(st.joueurs).length, 0);
  S.temps(st, 'prep', 90e3, { quand: new Date('2026-12-20T10:00').getTime() });
  S.temps(st, 'joue', 3 * 3600e3 + 12 * 60e3, { seance: 's1' });
  S.temps(st, 'joue', 10 * 3600e3, { seance: 's1' }); // plafonné à 6 h
  assert.equal(st.prep, 90e3);
  assert.equal(st.jours['2026-12-20'].prep, 90e3);
  assert.equal(S.duree(st.seances.s1.duree), '9 h 12');
  assert.equal(S.duree(45 * 60e3), '45 min');
  const d20 = (v) => [{ faces: 20, valeurs: [v], gardes: [true] }, { faces: 6, valeurs: [3, 4], gardes: [true, true] }];
  for (const v of [20, 18, 15]) S.jet(st, { seance: 's1', joueur: 'ael', des: d20(v), critique: v === 20 ? 'critique' : null });
  for (const v of [1, 2, 5]) S.jet(st, { seance: 's1', joueur: 'bran', des: d20(v), critique: v === 1 ? 'echec' : null });
  S.jet(st, { seance: 's1', joueur: 'mj', des: d20(20), critique: 'critique' });
  // Avantage : seul le dé gardé compte.
  S.jet(st, { seance: 's1', joueur: 'bran', des: [{ faces: 20, valeurs: [3, 19], gardes: [false, true] }] });
  S.degats(st, { seance: 's1', joueur: 'bran', n: 7 });
  S.degats(st, { seance: 's1', joueur: 'bran', n: -3 });
  S.degats(st, { seance: 's1', joueur: 'ael', n: 2 });
  assert.equal(st.des, 7 * 3 + 2);
  assert.equal(st.critiques, 2);
  assert.equal(st.joueurs.bran.d20, 4);
  assert.equal(st.joueurs.bran.somme20, 27);
  const r = S.recap(st, 's1');
  assert.equal(r.chanceux.joueur, 'ael');
  assert.equal(r.malchanceux.joueur, 'bran');
  assert.equal(r.critique.joueur, 'ael');
  assert.equal(r.amoche.joueur, 'bran');
  assert.equal(r.degats, 9);
  assert.ok(!('mj' in r.joueurs));
  const x = S.resume(r, (j) => ({ ael: 'Aël', bran: 'Bran' }[j]), 'Séance 3');
  assert.equal(x.distinctions.map((d) => d.nom).join(), 'Aël,Bran,Aël,Bran');
  assert.equal(S.recap(st, 'rien'), null);
  // Relu tel qu'écrit.
  assert.equal(JSON.stringify(S.norm(JSON.parse(JSON.stringify(st)))), JSON.stringify(st));
});

test('Völva : succès des joueurs (débloqués une fois, d\'après les stats)', () => {
  const { Stats: S, Succes: U } = charger('jdr/renderer', ['stats.js', 'succes.js']);
  const st = S.norm({});
  assert.equal(U.nouveaux(st, 'ael', 0).length, 0);
  const d20 = (v) => [{ faces: 20, valeurs: [v], gardes: [true] }];
  S.jet(st, { seance: 's1', joueur: 'ael', des: d20(20), critique: 'critique' });
  S.jet(st, { seance: 's1', joueur: 'ael', des: d20(20), critique: 'critique' });
  assert.equal(U.nouveaux(st, 'ael', 1).join(), 'premiere-table,premier-20,coup-double');
  assert.equal(U.nouveaux(st, 'ael', 1).length, 0); // une seule fois
  for (const v of [1, 1, 1]) S.jet(st, { seance: 's2', joueur: 'ael', des: d20(v), critique: 'echec' });
  S.degats(st, { seance: 's2', joueur: 'ael', n: 120 });
  S.ko(st, { seance: 's2', joueur: 'ael' });
  assert.equal(U.nouveaux(st, 'ael', 2).join(), 'ca-arrive,jour-sans,encaisseur,dernier-souffle');
  // Les distinctions : comptées une fois par séance.
  const r = { chanceux: { joueur: 'bran', valeur: 15 } };
  S.jet(st, { seance: 's3', joueur: 'bran', des: d20(15) });
  for (const id of ['s3', 's3', 's4', 's5']) { st.seances[id] ||= st.seances.s3; S.titres(st, id, r); }
  assert.equal(st.titres.bran.chanceux, 1);
  assert.equal(U.nombre(st, 'ael'), 7);
  assert.equal(U.pourJoueur(st, 'ael').length, U.LISTE.length);
  assert.ok(U.pourJoueur(st, 'ael').find((x) => x.id === 'premier-20').obtenu > 0);
  assert.equal(U.nouveaux(st, 'mj', 5).length, 0);
  // Relu tel qu'écrit.
  assert.equal(JSON.stringify(S.norm(JSON.parse(JSON.stringify(st)))), JSON.stringify(st));
});
