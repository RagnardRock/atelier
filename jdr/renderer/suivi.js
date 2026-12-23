// Völva 0.8 : le suivi de la campagne (suivi.json) : les quêtes et les pistes, les factions, le calendrier
// du monde. Rien que des données : la section Suivi du hub (hub-suivi.js) les montre au MJ, et chaque
// joueur voit, dans l'onglet Campagne de sa page, ce que le MJ a rendu visible.
//
//   Suivi.norm(x) → { quetes, factions, calendrier }
//   Suivi.dateTexte(date, cal) · Suivi.avancer(date, jours, cal) · Suivi.comparer(a, b)
//   Suivi.pourJoueur(suivi) → ce qu'un joueur a le droit de voir

const Suivi = (() => {
  const ETATS = [['cours', 'En cours'], ['piste', 'Piste'], ['finie', 'Réussie'], ['echec', 'Échouée']];
  const ATTITUDES = [[-2, 'Hostile'], [-1, 'Méfiante'], [0, 'Neutre'], [1, 'Amicale'], [2, 'Alliée']];
  const MOIS = [['Janvier', 31], ['Février', 28], ['Mars', 31], ['Avril', 30], ['Mai', 31], ['Juin', 30], ['Juillet', 31], ['Août', 31], ['Septembre', 30], ['Octobre', 31], ['Novembre', 30], ['Décembre', 31]];
  const texte = (v, n) => String(v ?? '').slice(0, n);
  const entier = (v, d, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d; };
  const vis = (v) => (v === 'tous' ? 'tous' : 'mj');
  const idDe = (x, i, pris, prefixe) => {
    let id = /^[A-Za-z0-9_-]{1,40}$/.test(String(x?.id || '')) ? x.id : `${prefixe}${i + 1}`;
    while (pris.has(id)) id = `${id}-${i + 1}`;
    pris.add(id);
    return id;
  };

  function normCalendrier(c) {
    const mois = (Array.isArray(c?.mois) && c.mois.length ? c.mois : MOIS.map(([nom, jours]) => ({ nom, jours })))
      .slice(0, 24).map((m) => ({ nom: texte(m?.nom, 30) || 'Mois', jours: entier(m?.jours, 30, 1, 99) }));
    const date = normDate(c?.date, mois);
    const pris = new Set();
    const evenements = (Array.isArray(c?.evenements) ? c.evenements : []).slice(0, 500).map((e, i) => ({
      id: idDe(e, i, pris, 'ev'), ...normDate(e, mois), texte: texte(e?.texte, 300), visible: vis(e?.visible),
    })).filter((e) => e.texte).sort(comparer);
    return { mois, date, evenements, semaine: Array.isArray(c?.semaine) ? c.semaine.slice(0, 14).map((x) => texte(x, 20)).filter(Boolean) : [] };
  }
  function normDate(d, mois) {
    const m = entier(d?.m, 1, 1, mois.length);
    return { a: entier(d?.a, 1, -99999, 99999), m, j: entier(d?.j, 1, 1, mois[m - 1].jours) };
  }

  function norm(x) {
    const pq = new Set(), pf = new Set();
    return {
      quetes: (Array.isArray(x?.quetes) ? x.quetes : []).slice(0, 300).map((q, i) => ({
        id: idDe(q, i, pq, 'q'), nom: texte(q?.nom, 100) || 'Quête', etat: ETATS.some(([k]) => k === q?.etat) ? q.etat : 'cours',
        texte: texte(q?.texte, 6000), visible: vis(q?.visible), maj: Number(q?.maj) || 0,
        objectifs: (Array.isArray(q?.objectifs) ? q.objectifs : []).slice(0, 40).map((o) => ({ texte: texte(o?.texte, 200), fait: Boolean(o?.fait), visible: o?.visible === 'mj' ? 'mj' : 'tous' })),
      })),
      factions: (Array.isArray(x?.factions) ? x.factions : []).slice(0, 200).map((f, i) => ({
        id: idDe(f, i, pf, 'f'), nom: texte(f?.nom, 100) || 'Faction', attitude: entier(f?.attitude, 0, -2, 2),
        texte: texte(f?.texte, 4000), visible: vis(f?.visible), couleur: /^#[0-9a-f]{6}$/i.test(String(f?.couleur || '')) ? f.couleur : '',
      })),
      calendrier: normCalendrier(x?.calendrier),
    };
  }

  const comparer = (a, b) => (a.a - b.a) || (a.m - b.m) || (a.j - b.j);
  function dateTexte(d, cal) {
    if (!d || !cal) return '';
    const m = cal.mois[d.m - 1];
    return `${d.j} ${m ? m.nom.toLowerCase() : `mois ${d.m}`} ${d.a}`;
  }
  // Avancer (ou reculer) de n jours, mois après mois.
  function avancer(d, n, cal) {
    let { a, m, j } = d;
    j += Math.round(Number(n) || 0);
    const jours = (mm) => cal.mois[mm - 1].jours;
    while (j > jours(m)) { j -= jours(m); m += 1; if (m > cal.mois.length) { m = 1; a += 1; } }
    while (j < 1) { m -= 1; if (m < 1) { m = cal.mois.length; a -= 1; } j += jours(m); }
    return { a, m, j };
  }
  // Le nombre de jours de a à b (pour « dans 3 jours »).
  function ecart(a, b, cal) {
    const total = cal.mois.reduce((s, m) => s + m.jours, 0);
    const rang = (d) => d.a * total + cal.mois.slice(0, d.m - 1).reduce((s, m) => s + m.jours, 0) + d.j;
    return rang(b) - rang(a);
  }
  const ETIQUETTE = Object.fromEntries(ETATS);
  const ATTITUDE = Object.fromEntries(ATTITUDES);

  // Ce qu'un joueur voit : quêtes, factions et événements « visibles par tous » (sans les objectifs cachés).
  function pourJoueur(s) {
    const cal = s.calendrier;
    return {
      date: dateTexte(cal.date, cal),
      quetes: s.quetes.filter((q) => q.visible === 'tous').map((q) => ({ nom: q.nom, etat: q.etat, etiquette: ETIQUETTE[q.etat], texte: q.texte, objectifs: q.objectifs.filter((o) => o.visible !== 'mj').map((o) => ({ texte: o.texte, fait: o.fait })) })),
      factions: s.factions.filter((f) => f.visible === 'tous').map((f) => ({ nom: f.nom, attitude: f.attitude, etiquette: ATTITUDE[f.attitude], texte: f.texte, couleur: f.couleur })),
      evenements: cal.evenements.filter((e) => e.visible === 'tous').map((e) => ({ date: dateTexte(e, cal), texte: e.texte, passe: comparer(e, cal.date) < 0, dans: ecart(cal.date, e, cal) })),
    };
  }

  return { ETATS, ATTITUDES, ETIQUETTE, ATTITUDE, norm, normDate, dateTexte, avancer, ecart, comparer, pourJoueur };
})();

if (typeof module !== 'undefined') module.exports = Suivi;
