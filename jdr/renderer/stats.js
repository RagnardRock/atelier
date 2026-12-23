// Völva 0.12 : les chiffres de la campagne (stats.json). Le temps de préparation (le MJ travaille dans le
// hub, hors séance), le temps de jeu, les dés, les critiques, les dégâts reçus, par séance et par joueur.
// Chaque jour garde aussi son temps de préparation et de jeu, ses dés et ses critiques (pour le bilan de l'année).
//
//   Stats.norm(x) → { prep, joue, des, critiques, echecs, degats, jours, seances, joueurs }
//   Stats.temps(st, 'prep' | 'joue', ms, { seance, quand })
//   Stats.jet(st, { seance, joueur, des, critique }) · Stats.degats(st, { seance, joueur, n }) · Stats.ko(st, { seance, joueur })
//   Stats.titres(st, seanceId, recap) : compte les distinctions de la séance (une fois)
//   Stats.recap(st, seanceId) → le récap de fin de séance (chanceux, malchanceux, critiques, dégâts…)
//   Stats.duree(ms) → « 3 h 12 »

const Stats = (() => {
  const nb = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
  const compteur = (x = {}) => ({ des: nb(x.des), critiques: nb(x.critiques), echecs: nb(x.echecs), degats: nb(x.degats), d20: nb(x.d20), somme20: nb(x.somme20), jets: nb(x.jets), ko: nb(x.ko), suite: nb(x.suite), suiteMax: nb(x.suiteMax) });
  const objet = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
  const parCle = (x, fn) => Object.fromEntries(Object.entries(objet(x)).filter(([k]) => typeof k === 'string' && k.length <= 120).map(([k, v]) => [k, fn(objet(v))]));

  function norm(x) {
    const s = objet(x);
    return {
      prep: nb(s.prep),
      joue: nb(s.joue),
      ...compteur(s),
      jours: parCle(s.jours, (j) => ({ prep: nb(j.prep), joue: nb(j.joue), des: nb(j.des), critiques: nb(j.critiques) })),
      seances: parCle(s.seances, (x2) => ({ duree: nb(x2.duree), debut: nb(x2.debut), titres: nb(x2.titres), ...compteur(x2), joueurs: parCle(x2.joueurs, compteur) })),
      joueurs: parCle(s.joueurs, compteur),
      // Völva 0.12 : les distinctions gagnées (récaps) et les succès débloqués, par joueur.
      titres: parCle(s.titres, (t) => ({ chanceux: nb(t.chanceux), malchanceux: nb(t.malchanceux), critique: nb(t.critique), amoche: nb(t.amoche) })),
      succes: parCle(s.succes, (a) => Object.fromEntries(Object.entries(a).filter(([k, v]) => k.length <= 60 && nb(v)).map(([k, v]) => [k, nb(v)]))),
    };
  }
  const jour = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const jourDe = (st, t = Date.now()) => (st.jours[jour(t)] ||= { prep: 0, joue: 0, des: 0, critiques: 0 });
  const seanceDe = (st, id) => { if (!id) return null; st.seances[id] ||= { duree: 0, debut: Date.now(), titres: 0, ...compteur(), joueurs: {} }; return st.seances[id]; };

  // Du temps passé : la préparation, ou le jeu (et alors la séance).
  function temps(st, sorte, ms, { seance = '', quand = Date.now() } = {}) {
    const d = Math.max(0, Math.min(Number(ms) || 0, 6 * 3600e3));
    if (!d || (sorte !== 'prep' && sorte !== 'joue')) return;
    st[sorte] += d;
    const j = jourDe(st, quand);
    j[sorte] += d;
    if (sorte === 'joue') { const s = seanceDe(st, seance); if (s) s.duree += d; }
  }
  // Ajoute un jet à un compteur : les dés lancés, le premier d20 (critique, échec, moyenne).
  function ajouterJet(c, des, critique) {
    c.jets += 1;
    for (const d of des || []) c.des += Math.min(100, (d.valeurs || []).length);
    if (critique === 'critique') c.critiques += 1;
    if (critique === 'echec') c.echecs += 1;
    const d20 = (des || []).find((d) => d.faces === 20);
    const v = d20 && (Array.isArray(d20.gardes) ? d20.valeurs.find((_, i) => d20.gardes[i]) : d20.valeurs[0]);
    if (Number.isFinite(v)) { c.d20 += 1; c.somme20 += v; c.suite = critique === 'critique' ? c.suite + 1 : 0; c.suiteMax = Math.max(c.suiteMax, c.suite); }
  }
  function jet(st, { seance = '', joueur = 'mj', des = [], critique = null }) {
    ajouterJet(st, des, critique);
    const j = jourDe(st);
    for (const d of des || []) j.des += Math.min(100, (d.valeurs || []).length);
    if (critique === 'critique') j.critiques += 1;
    (st.joueurs[joueur] ||= compteur());
    ajouterJet(st.joueurs[joueur], des, critique);
    const s = seanceDe(st, seance);
    if (s) { ajouterJet(s, des, critique); ajouterJet((s.joueurs[joueur] ||= compteur()), des, critique); }
  }

  // Les dégâts reçus par un personnage joueur (ses PV qui baissent).
  function degats(st, { seance = '', joueur = '', n = 0 }) {
    const d = Math.max(0, Math.min(Math.round(Number(n) || 0), 100000));
    if (!d || !joueur) return;
    st.degats += d;
    (st.joueurs[joueur] ||= compteur()).degats += d;
    const s = seanceDe(st, seance);
    if (s) { s.degats += d; (s.joueurs[joueur] ||= compteur()).degats += d; }
  }
  // Un personnage joueur tombe à 0 PV (ou moins).
  function ko(st, { seance = '', joueur = '' }) {
    if (!joueur) return;
    (st.joueurs[joueur] ||= compteur()).ko += 1;
    const s = seanceDe(st, seance);
    if (s) (s.joueurs[joueur] ||= compteur()).ko += 1;
  }
  // Les distinctions d'un récap, comptées une fois par séance.
  function titres(st, id, r) {
    const s = st.seances[id];
    if (!s || !r || s.titres) return;
    s.titres = 1;
    for (const k of ['chanceux', 'malchanceux', 'critique', 'amoche']) if (r[k]) { const t = (st.titres[r[k].joueur] ||= { chanceux: 0, malchanceux: 0, critique: 0, amoche: 0 }); t[k] += 1; }
  }
  const moyenne = (c) => (c.d20 ? c.somme20 / c.d20 : null);
  // Le récap d'une séance : les totaux, et qui s'est distingué (parmi les joueurs, pas le MJ).
  function recap(st, id) {
    const s = st.seances[id];
    if (!s) return null;
    const joueurs = Object.entries(s.joueurs).filter(([j]) => j !== 'mj');
    const meilleur = (fn, min = 1) => {
      let r = null;
      for (const [j, c] of joueurs) { const v = fn(c); if (v !== null && v >= min && (!r || v > r.valeur)) r = { joueur: j, valeur: v }; }
      return r;
    };
    const avecD20 = joueurs.filter(([, c]) => c.d20 >= 3);
    const chance = avecD20.length >= 2 ? avecD20.map(([j, c]) => ({ joueur: j, valeur: Math.round(moyenne(c) * 10) / 10 })).sort((a, b) => b.valeur - a.valeur) : [];
    return {
      duree: s.duree, des: s.des, jets: s.jets, critiques: s.critiques, echecs: s.echecs, degats: s.degats,
      // Béni : au-dessus de 12 de moyenne ; maudit : sous 9, et 2 points sous le meilleur.
      chanceux: chance[0]?.valeur >= 12 ? chance[0] : null,
      malchanceux: chance.length >= 2 && chance[chance.length - 1].valeur <= 9 && chance[0].valeur - chance[chance.length - 1].valeur >= 2 ? chance[chance.length - 1] : null,
      critique: meilleur((c) => c.critiques),
      amoche: meilleur((c) => c.degats),
      joueurs: Object.fromEntries(joueurs.map(([j, c]) => [j, { des: c.des, jets: c.jets, critiques: c.critiques, echecs: c.echecs, degats: c.degats, moyenne: moyenne(c) === null ? null : Math.round(moyenne(c) * 10) / 10 }])),
    };
  }
  function duree(ms) {
    const min = Math.round((Number(ms) || 0) / 60e3);
    if (min < 60) return `${min} min`;
    return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
  }

  // Ce que voient le MJ et les joueurs à la fin d'une séance (les noms déjà mis, rien de caché).
  function resume(r, nomDe, titre = '') {
    const d = [];
    if (r.chanceux) d.push({ icone: 'star-full', titre: 'Béni des dés', nom: nomDe(r.chanceux.joueur), valeur: `${r.chanceux.valeur.toLocaleString('fr-FR')} de moyenne au d20` });
    if (r.malchanceux) d.push({ icone: 'flame', titre: 'Dés maudits', nom: nomDe(r.malchanceux.joueur), valeur: `${r.malchanceux.valeur.toLocaleString('fr-FR')} de moyenne au d20` });
    if (r.critique) d.push({ icone: 'zap', titre: 'Roi du critique', nom: nomDe(r.critique.joueur), valeur: `${r.critique.valeur} critique${r.critique.valeur > 1 ? 's' : ''}` });
    if (r.amoche) d.push({ icone: 'shield', titre: 'Souffre-douleur', nom: nomDe(r.amoche.joueur), valeur: `${r.amoche.valeur} dégât${r.amoche.valeur > 1 ? 's' : ''} reçu${r.amoche.valeur > 1 ? 's' : ''}` });
    return { titre, duree: r.duree, des: r.des, critiques: r.critiques, echecs: r.echecs, degats: r.degats, distinctions: d };
  }
  // La carte du récap (hub du MJ et page des joueurs). moi : les chiffres du joueur qui la regarde.
  function carte(x, moi = null) {
    const n = (balise, classe, ...enfants) => { const e = document.createElement(balise); if (classe) e.className = classe; e.append(...enfants.filter((c) => c !== null && c !== '')); return e; };
    const ico = (i) => n('i', `codicon codicon-${i}`);
    const chiffre = (v, l) => n('div', 'recap-chiffre', n('b', '', String(v)), n('span', '', l));
    const pl = (v, mot) => `${mot}${v > 1 ? 's' : ''}`;
    return n('div', 'carte-recap',
      x.titre ? n('div', 'recap-titre', x.titre) : '',
      n('div', 'recap-chiffres',
        chiffre(duree(x.duree), 'de jeu'),
        chiffre(x.des, pl(x.des, 'dé')),
        chiffre(x.critiques, pl(x.critiques, 'critique')),
        chiffre(x.echecs, pl(x.echecs, 'échec')),
        x.degats ? chiffre(x.degats, `${pl(x.degats, 'dégât')} ${pl(x.degats, 'reçu')}`) : ''),
      x.distinctions.length ? n('div', 'recap-distinctions', ...x.distinctions.map((d) => n('div', 'recap-distinction', ico(d.icone), n('div', '', n('small', '', d.titre), n('b', '', d.nom), n('span', '', d.valeur))))) : '',
      x.succes?.length ? n('div', 'recap-succes', n('small', '', 'Succès débloqués'), n('div', 'puces-succes', ...x.succes.map((u) => n('span', 'puce-succes', ico(u.icone), n('b', '', u.nom), u.qui ? n('span', '', u.qui) : '')))) : '',
      moi ? n('div', 'recap-moi', n('small', '', 'Toi'), n('span', '', `${moi.des} ${pl(moi.des, 'dé')} · ${moi.critiques} ${pl(moi.critiques, 'critique')} · ${moi.echecs} ${pl(moi.echecs, 'échec')}${moi.moyenne !== null ? ` · ${moi.moyenne.toLocaleString('fr-FR')} au d20` : ''}${moi.degats ? ` · ${moi.degats} ${pl(moi.degats, 'dégât')} ${pl(moi.degats, 'reçu')}` : ''}`)) : '');
  }

  // Völva 0.12.6 : ce que le compte MJ garde sur le relais (les chiffres, sans les joueurs ni les fiches).
  function pourRelais(st) {
    return {
      prep: st.prep, joue: st.joue, des: st.des, critiques: st.critiques, echecs: st.echecs, degats: st.degats,
      joueurs: Object.keys(st.joueurs).filter((j) => j !== 'mj').length,
      seances: Object.values(st.seances).filter((x) => x.duree > 0).map((x) => ({ debut: x.debut, duree: x.duree, des: x.des })).slice(-400),
      jours: Object.fromEntries(Object.entries(st.jours).slice(-800)),
    };
  }

  return { norm, temps, jet, pourRelais, degats, ko, titres, recap, resume, carte, duree, jour, moyenne };
})();

if (typeof module !== 'undefined') module.exports = Stats;
