// Völva 0.12 : les succès des joueurs. Völva les calcule à partir des statistiques de la campagne
// (stats.json : dés, critiques, échecs, dégâts reçus, séances jouées) et les garde dans stats.succes.
//
//   Succes.LISTE : [{ id, nom, texte, icone }]
//   Succes.nouveaux(st, joueur, presences) → les ids débloqués à l'instant (et notés dans st.succes)
//   Succes.pourJoueur(st, joueur) → [{ id, nom, texte, icone, obtenu }] (obtenu : la date, ou 0)

const Succes = (() => {
  // test(tot, seances, x) : tot = ses chiffres dans la campagne, seances = ses chiffres séance par séance,
  // x = { presences (séances jouées), titres ({ chanceux, malchanceux, critique, amoche }) }.
  const LISTE = [
    { id: 'premiere-table', nom: 'Première table', texte: 'Jouer sa première séance.', icone: 'home', test: (t, s, x) => x.presences >= 1 },
    { id: 'habitue', nom: 'Habitué', texte: 'Jouer 10 séances.', icone: 'calendar', test: (t, s, x) => x.presences >= 10 },
    { id: 'pilier', nom: 'Pilier de la table', texte: 'Jouer 25 séances.', icone: 'organization', test: (t, s, x) => x.presences >= 25 },
    { id: 'marathon', nom: 'Marathon', texte: 'Jouer une séance de plus de 5 heures.', icone: 'watch', test: (t, s) => s.some((c) => c.duree >= 5 * 3600e3) },
    { id: 'premier-20', nom: 'Le premier 20', texte: 'Faire un 20 naturel.', icone: 'star-full', test: (t) => t.critiques >= 1 },
    { id: 'collection-20', nom: 'Collectionneur de 20', texte: 'Faire 10 vingt naturels.', icone: 'star-half', test: (t) => t.critiques >= 10 },
    { id: 'coup-double', nom: 'Coup double', texte: 'Deux 20 naturels de suite.', icone: 'zap', test: (t) => t.suiteMax >= 2 },
    { id: 'ca-arrive', nom: 'Ça arrive', texte: 'Faire un 1 naturel.', icone: 'circle-slash', test: (t) => t.echecs >= 1 },
    { id: 'jour-sans', nom: 'Jour sans', texte: '3 échecs critiques dans la même séance.', icone: 'flame', test: (t, s) => s.some((c) => c.echecs >= 3) },
    { id: 'rouleur', nom: 'Rouleur', texte: 'Lancer 100 dés.', icone: 'symbol-event', test: (t) => t.des >= 100 },
    { id: 'avalanche', nom: 'Avalanche', texte: 'Lancer 1 000 dés.', icone: 'layers', test: (t) => t.des >= 1000 },
    { id: 'chouchou', nom: 'Chouchou des dés', texte: 'Être Béni des dés 3 fois.', icone: 'heart', test: (t, s, x) => x.titres.chanceux >= 3 },
    { id: 'chat-noir', nom: 'Chat noir', texte: 'Avoir les Dés maudits 3 fois.', icone: 'bug', test: (t, s, x) => x.titres.malchanceux >= 3 },
    { id: 'encaisseur', nom: 'Encaisseur', texte: 'Recevoir 100 dégâts.', icone: 'shield', test: (t) => t.degats >= 100 },
    { id: 'dernier-souffle', nom: 'Dernier souffle', texte: 'Tomber à 0 PV.', icone: 'pulse', test: (t) => t.ko >= 1 },
    { id: 'increvable', nom: 'Increvable', texte: 'Tomber à 0 PV 3 fois.', icone: 'debug-restart', test: (t) => t.ko >= 3 },
  ];

  function nouveaux(st, joueur, presences = 0) {
    if (!joueur || joueur === 'mj') return [];
    const tot = st.joueurs[joueur];
    if (!tot) return [];
    const seances = Object.values(st.seances).filter((s) => s.joueurs[joueur]).map((s) => ({ ...s.joueurs[joueur], duree: s.duree }));
    const x = { presences, titres: { chanceux: 0, malchanceux: 0, critique: 0, amoche: 0, ...st.titres[joueur] } };
    const a = (st.succes[joueur] ||= {});
    const faits = [];
    for (const s of LISTE) {
      if (a[s.id]) continue;
      let ok = false;
      try { ok = Boolean(s.test(tot, seances, x)); } catch { ok = false; }
      if (ok) { a[s.id] = Date.now(); faits.push(s.id); }
    }
    return faits;
  }
  const decrire = (s, obtenu = 0) => ({ id: s.id, nom: s.nom, texte: s.texte, icone: s.icone, obtenu });
  const pourJoueur = (st, joueur) => LISTE.map((s) => decrire(s, st?.succes?.[joueur]?.[s.id] || 0));
  const parId = (id) => LISTE.find((s) => s.id === id) || null;
  const nombre = (st, joueur) => Object.keys(st?.succes?.[joueur] || {}).filter((id) => parId(id)).length;

  // La grille des succès (page du joueur) : débloqués en couleur, les autres grisés avec ce qu'il faut faire.
  function grille(liste) {
    const n = (balise, classe, ...enfants) => { const e = document.createElement(balise); if (classe) e.className = classe; e.append(...enfants.filter((c) => c !== null && c !== '')); return e; };
    return n('div', 'grille-succes', ...[...liste].sort((a, b) => Boolean(b.obtenu) - Boolean(a.obtenu)).map((s) => {
      const d = n('div', `succes${s.obtenu ? ' obtenu' : ''}`, n('i', `codicon codicon-${s.icone}`), n('div', '', n('b', '', s.nom), n('small', '', s.texte)));
      if (s.obtenu) d.title = new Date(s.obtenu).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
      return d;
    }));
  }

  return { LISTE: LISTE.map((s) => decrire(s)), nouveaux, pourJoueur, parId: (id) => { const s = parId(id); return s ? decrire(s) : null; }, nombre, grille };
})();

if (typeof module !== 'undefined') module.exports = Succes;
