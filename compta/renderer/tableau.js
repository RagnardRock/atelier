// Le tableau de bord : le mois choisi (entrées, sorties, résultat), les dépenses par catégorie avec le
// budget, les soldes des comptes et les 12 derniers mois. Le filtre Tout / Perso / Pro s'applique partout.

const Tableau = (() => {
  function afficher(racine) {
    const d = App.d;
    const { mois, usage } = App.etat;
    racine.textContent = '';
    const b = Modele.bilanMois(d, mois, usage);
    const comptes = d.comptes.filter((c) => usage === 'tout' || c.usage === usage);
    const total = comptes.reduce((s, c) => s + Modele.soldeCompte(d, c.id), 0);
    const budget = Modele.budgetMois(d, mois, usage);

    // En-tête : le mois, avec ‹ ›
    const ceMois = App.aujourdhui().slice(0, 7);
    racine.append(el('div', { className: 'entete' },
      el('button', { className: 'icon-button', title: 'Mois précédent', onclick: () => App.choisirMois(Modele.decalerMois(mois, -1)) }, ico('chevron-left')),
      el('h1', {}, Modele.nomMois(mois)),
      el('button', { className: 'icon-button', title: 'Mois suivant', onclick: () => App.choisirMois(Modele.decalerMois(mois, 1)) }, ico('chevron-right')),
      mois !== ceMois ? el('button', { className: 'button small', onclick: () => App.choisirMois(ceMois) }, 'Ce mois-ci') : null,
      el('span', { className: 'spacer' }),
      usage !== 'tout' ? el('span', { className: `chip ${usage}` }, usage === 'pro' ? 'Seulement le pro' : 'Seulement le perso') : null));

    // Les tuiles
    const tuile = (classe, etiquette, valeur, detail, options = {}) => el('div', { className: `plaque tuile ${classe}`, ...options },
      el('span', { className: 'etiquette' }, etiquette), el('span', { className: 'valeur' }, valeur), detail ? el('span', { className: 'detail' }, detail) : null);
    const tuiles = el('div', { className: 'tuiles' },
      tuile('', comptes.length > 1 ? `Solde de ${comptes.length} comptes` : 'Solde du compte', comptes.length ? Modele.euros(total) : '—',
        comptes.length ? 'aujourd\'hui' : (usage === 'pro' ? 'Pas encore de compte pro : les opérations pro sont dans les comptes perso.' : 'Aucun compte')),
      tuile('entrees', 'Entrées', Modele.euros(b.entrees), `${b.nombre} opération${b.nombre > 1 ? 's' : ''} ce mois-ci`),
      tuile('sorties', 'Sorties', Modele.euros(b.sorties), budget.budget ? `${Modele.euros(budget.depense)} sur ${Modele.euros(budget.budget)} de budget` : 'sans les virements entre tes comptes'),
      tuile('resultat', 'Reste', Modele.eurosSigne(b.resultat), b.resultat >= 0 ? 'mis de côté ce mois-ci' : 'dépensé de plus que reçu'));
    if (b.aClasser) {
      tuiles.append(tuile('a-classer', 'À classer', String(b.aClasser), 'Cliquer pour les classer', {
        title: 'Voir les opérations à classer de ce mois',
        onclick: () => App.aller('operations', { filtres: { categorie: 'a-classer', mois, usage: usage === 'tout' ? '' : usage, compte: '', texte: '' } }),
      }));
    }
    racine.append(tuiles);

    // Dépenses par catégorie | Comptes + 12 mois
    const gauche = el('div', { className: 'colonne' }, depenses(d, mois, usage));
    const droite = el('div', { className: 'colonne' }, listeComptes(d, comptes), graphe(d, mois, usage));
    racine.append(el('div', { className: 'grille-bord' }, gauche, droite));
  }

  function depenses(d, mois, usage) {
    const lignes = Modele.depensesParCategorie(d, mois, usage);
    const plaque = el('div', { className: 'plaque' }, el('h2', {}, 'Dépenses par catégorie', el('span', { className: 'spacer' }),
      el('button', { className: 'lien', onclick: () => App.aller('categories') }, 'Budgets')));
    if (!lignes.length) {
      plaque.append(el('p', { className: 'vide' }, 'Aucune dépense ce mois-ci.'));
      return plaque;
    }
    const max = Math.max(...lignes.map((l) => Math.max(l.montant, l.budget || 0)), 1);
    for (const l of lignes) {
      const depasse = l.budget && l.montant > l.budget;
      const barre = el('div', { className: `barre${depasse ? ' depasse' : ''}` }, el('i', { style: `width:${Math.max(0, l.montant) / max * 100}%;background:${l.couleur}` }));
      if (l.budget) barre.append(el('span', { style: `position:absolute;top:-2px;bottom:-2px;left:calc(${l.budget / max * 100}% - 1px);width:2px;background:rgba(255,255,255,.55);border-radius:1px`, title: `Budget : ${Modele.euros(l.budget)}` }));
      plaque.append(el('div', {
        className: 'cat-ligne',
        title: l.budget ? `${l.nom} : ${Modele.euros(l.montant)} sur ${Modele.euros(l.budget)} de budget` : l.nom,
        onclick: () => App.aller('operations', { filtres: { categorie: l.id || 'a-classer', mois, usage: usage === 'tout' ? '' : usage, compte: '', texte: '' } }),
      },
      el('span', { className: 'pastille', style: `background:${l.couleur}` }),
      el('span', { className: 'cat-nom' }, l.nom),
      barre,
      el('span', { className: `cat-montant${depasse ? ' depasse' : ''}` }, Modele.euros(l.montant), l.budget ? el('small', {}, `/ ${Modele.euros(l.budget)}`) : null)));
    }
    return plaque;
  }

  function listeComptes(d, comptes) {
    const plaque = el('div', { className: 'plaque' }, el('h2', {}, 'Comptes', el('span', { className: 'spacer' }),
      el('button', { className: 'lien', onclick: () => App.aller('comptes') }, 'Gérer')));
    if (!comptes.length) plaque.append(el('p', { className: 'vide' }, 'Aucun compte ici.'));
    for (const c of comptes) {
      const s = Modele.soldeCompte(d, c.id);
      plaque.append(el('div', { className: 'compte-ligne', onclick: () => App.aller('operations', { filtres: { compte: c.id, categorie: '', mois: '', texte: '', usage: '' } }) },
        el('span', { className: 'pastille', style: `background:${c.couleur || 'var(--accent)'}` }),
        el('span', { className: 'nom' }, c.nom, c.banque ? el('small', {}, c.banque) : null),
        el('span', { className: `chip ${c.usage}` }, c.usage === 'pro' ? 'Pro' : 'Perso'),
        el('span', { className: `montant${s < 0 ? '' : ''}`, style: s < 0 ? 'color:var(--sortie)' : '' }, Modele.euros(s))));
    }
    return plaque;
  }

  // Les 12 derniers mois : deux barres par mois (entrées, sorties). Clic sur un mois : on y va.
  function graphe(d, mois, usage) {
    const h = Modele.historique(d, mois, 12, usage);
    const max = Math.max(1, ...h.map((m) => Math.max(m.entrees, m.sorties)));
    const W = 600, H = 190, bas = 22, haut = 8, pas = W / h.length, lb = Math.min(14, pas / 3.2);
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('class', 'graphe');
    const mk = (tag, attrs, parent = svg) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); parent.append(n); return n; };
    for (const f of [0.5, 1]) mk('line', { x1: 0, x2: W, y1: H - bas - (H - bas - haut) * f, y2: H - bas - (H - bas - haut) * f, stroke: 'rgba(255,255,255,0.06)' });
    h.forEach((m, i) => {
      const g = mk('g', { class: `mois${m.mois === mois ? ' mois-on' : ''}` });
      g.addEventListener('click', () => App.choisirMois(m.mois));
      mk('rect', { class: 'fond', x: i * pas + 2, y: 0, width: pas - 4, height: H, rx: 6, fill: m.mois === mois ? 'rgba(255,255,255,0.05)' : 'transparent' }, g);
      const cx = i * pas + pas / 2;
      const he = (H - bas - haut) * m.entrees / max, hs = (H - bas - haut) * m.sorties / max;
      mk('rect', { class: 'e', x: cx - lb - 1, y: H - bas - he, width: lb, height: Math.max(0, he), rx: 2 }, g);
      mk('rect', { class: 's', x: cx + 1, y: H - bas - hs, width: lb, height: Math.max(0, hs), rx: 2 }, g);
      const t = mk('text', { x: cx, y: H - 6, 'text-anchor': 'middle' }, g);
      t.textContent = Modele.moisCourt(m.mois) + (m.mois.endsWith('-01') ? ` ${m.mois.slice(2, 4)}` : '');
      const titre = mk('title', {}, g);
      titre.textContent = `${Modele.nomMois(m.mois)}\nEntrées : ${Modele.euros(m.entrees)}\nSorties : ${Modele.euros(m.sorties)}`;
    });
    return el('div', { className: 'plaque' }, el('h2', {}, '12 derniers mois', el('span', { className: 'spacer' }),
      el('span', { className: 'legende' }, el('span', { style: '--c:var(--entree)' }, 'Entrées'), el('span', { style: '--c:var(--sortie)' }, 'Sorties'))), svg);
  }

  return { afficher };
})();
