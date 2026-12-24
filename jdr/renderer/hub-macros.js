// Völva : la section Macros du hub. Une macro = une suite de blocs (lancer, annoncer, si… alors…,
// demander un choix, répéter…), sans code. On l'essaie tout de suite sur une fiche.

const VueMacros = (() => {
  let sel = null; // l'id de la macro ouverte
  let essai = '';
  let sorties = [];

  function rendre(v, ctx) {
    const c = ctx.etat.camp;
    const sauver = () => ctx.sauverFichier('macros');
    const macro = c.macros.find((m) => m.id === sel) || null;
    const ficheDe = (m) => c.fiches.find((f) => f.id === m.fiche);

    // --- La liste : macros de campagne, puis par fiche ---
    const liste = el('div', { className: 'liste' });
    const groupes = new Map([['', []]]);
    for (const m of c.macros) { const k = ficheDe(m) ? m.fiche : ''; if (!groupes.has(k)) groupes.set(k, []); groupes.get(k).push(m); }
    for (const [k, ms] of groupes) {
      if (!ms.length && k) continue;
      liste.append(el('div', { className: 'liste-titre' }, k ? ficheDe(ms[0]).nom : 'Macros de la campagne'));
      if (!ms.length) liste.append(el('p', { className: 'aide' }, 'Aucune pour l\'instant.'));
      for (const m of ms) {
        liste.append(el('div', { className: `ligne${m.id === sel ? ' on' : ''}`, onclick: () => { sel = m.id; sorties = []; ctx.rafraichir(); } },
          ico(m.icone || 'symbol-event'), el('span', { className: 'ligne-nom' }, m.nom), m.auteur === 'joueur' ? el('small', { title: 'Écrite par le joueur' }, ico('account')) : '', m.joueurs ? el('small', { title: 'Visible des joueurs' }, ico('eye')) : ''));
      }
    }
    const nouvelle = (base) => {
      const m = Macros.norm({ ...base, id: B_uid(base.nom, c.macros) });
      m.id = B_uid(base.nom, c.macros);
      c.macros.push(m);
      sel = m.id; sorties = [];
      sauver(); ctx.rafraichir();
    };
    const gauche = el('aside', { className: 'panneau liste-macros' },
      el('div', { className: 'panneau-tete' }, 'Macros', el('button', { className: 'icon-button', title: 'Nouvelle macro', onclick: (ev) => ouvrirMenu(ev.currentTarget, [
        { icone: 'symbol-event', libelle: 'Une formule (simple)', faire: () => nouvelle(Macros.simple('Attaque à l\'épée', '1d20 + @mod_for + @maitrise')) },
        { icone: 'list-tree', libelle: 'Avec des blocs (exemple d\'attaque)', faire: () => nouvelle(exempleAttaque()) },
        { icone: 'heart', libelle: 'Soin (change les PV)', faire: () => nouvelle({ nom: 'Potion de soins', icone: 'heart', joueurs: true, blocs: [{ type: 'jet', libelle: 'Soins', formule: '2d4 + 2', variable: 'soin' }, { type: 'fiche', champ: 'pv', operation: 'ajouter', formule: '@soin' }, { type: 'annonce', texte: '@nom boit une potion et récupère @soin PV.' }] }) },
      ]) }, ico('add'))),
      el('div', { className: 'defile' }, liste));

    let droite;
    if (!macro) {
      droite = el('div', { className: 'vide-centre' }, ico('symbol-event'), el('p', {}, 'Choisis une macro, ou crée-en une avec +.'), el('p', { className: 'aide' }, 'Une macro lance des dés, annonce un résultat, pose une question au joueur, ou change sa fiche. Elle apparaît en bouton pendant la séance.'));
    } else {
      const nom = el('input', { type: 'text', value: macro.nom, className: 'titre-section-input' });
      nom.addEventListener('input', () => { macro.nom = nom.value; sauver(); });
      nom.addEventListener('change', () => ctx.rafraichir());
      const fiche = el('select', {}, el('option', { value: '', textContent: 'Toute la campagne', selected: !macro.fiche }),
        ...c.fiches.filter((f) => f.sorte !== 'objet').map((f) => el('option', { value: f.id, textContent: f.nom, selected: f.id === macro.fiche })));
      fiche.addEventListener('change', () => { macro.fiche = fiche.value; sauver(); ctx.rafraichir(); });
      const resultat = el('select', {}, ...Macros.VUES.map(([v, l]) => el('option', { value: v, textContent: l, selected: (macro.resultat || '') === v })));
      resultat.addEventListener('change', () => { if (resultat.value) macro.resultat = resultat.value; else delete macro.resultat; sauver(); });
      const joueurs = el('input', { type: 'checkbox', checked: macro.joueurs });
      joueurs.addEventListener('change', () => { macro.joueurs = joueurs.checked; sauver(); ctx.rafraichir(); });
      const icone = el('button', { className: 'button small', title: 'Icône', onclick: (ev) => ouvrirMenu(ev.currentTarget, ICONES.map((i) => ({ icone: i, libelle: i, faire: () => { macro.icone = i; sauver(); ctx.rafraichir(); } }))) }, ico(macro.icone), 'Icône');
      const erreurs = Macros.verifier(macro);
      const fiches = c.fiches.filter((f) => f.sorte !== 'objet');
      const choixEssai = el('select', {}, ...fiches.map((f) => el('option', { value: f.id, textContent: f.nom, selected: f.id === (essai || macro.fiche) })));
      choixEssai.addEventListener('change', () => { essai = choixEssai.value; });
      const lancer = async () => {
        const f = c.fiches.find((x) => x.id === choixEssai.value) || ficheDe(macro) || null;
        try { sorties = (await ctx.executerMacro(macro, f)).sorties; } catch (err) { sorties = [{ sorte: 'erreur', texte: err.message }]; }
        ctx.rafraichir();
      };
      droite = el('div', { className: 'editeur-macro' },
        el('div', { className: 'section-tete' }, el('div', { className: 'section-titre' }, ico(macro.icone), nom), el('span', { className: 'spacer' }),
          el('button', { className: 'button small', onclick: () => { const copie = structuredClone(macro); copie.nom += ' (copie)'; nouvelle(copie); } }, ico('copy'), 'Dupliquer'),
          el('button', { className: 'button small danger', onclick: async () => {
            if (!(await Dialogs.ask('Supprimer la macro ?', `« ${macro.nom} » sera supprimée.`, [{ label: 'Annuler', value: false }, { label: 'Supprimer', value: true, primary: true, danger: true }]))) return;
            c.macros.splice(c.macros.indexOf(macro), 1); sel = null; sauver(); ctx.rafraichir();
          } }, ico('trash'), 'Supprimer')),
        macro.auteur === 'joueur' ? el('div', { className: 'alerte' }, ico('account'),
          el('span', { className: 'spacer' }, 'Écrite ou retouchée par le joueur : elle ne lit que ce qu\'il voit, ne tire que les tables visibles et ne change que ce qu\'il peut changer.'),
          el('button', { className: 'button small', title: 'La macro a alors les mêmes droits que les tiennes', onclick: () => { delete macro.auteur; sauver(); ctx.rafraichir(); } }, ico('check'), 'Lui faire confiance')) : '',
        el('div', { className: 'rangee' }, ctx.champ('Pour', fiche), ctx.champ('Résultat', resultat), el('label', { className: 'champ case' }, joueurs, el('span', {}, 'Le joueur la voit et la lance')), icone),
        el('div', { className: 'colonnes-macro' },
          el('div', { className: 'blocs-racine defile' }, editeurBlocs(macro.blocs, ctx, sauver, ficheDe(macro)?.sorte || 'pj')),
          el('aside', { className: 'panneau essai-macro' },
            el('div', { className: 'panneau-tete' }, 'Essai'),
            el('div', { className: 'bloc-corps' },
              fiches.length ? ctx.champ('Sur la fiche', choixEssai) : el('p', { className: 'aide' }, 'Sans fiche : les @variables ne sont pas connues.'),
              el('button', { className: 'button primary', disabled: erreurs.length > 0, onclick: () => lancer() }, ico('debug-start'), 'Lancer'),
              erreurs.length ? el('div', { className: 'alerte' }, ico('warning'), el('ul', {}, ...erreurs.map((e) => el('li', {}, e)))) : '',
              el('div', { className: 'sorties' }, ...sorties.map(sortie))))));
    }
    v.replaceChildren(gauche, el('div', { className: 'centre-macros' }, droite));
  }

  const ICONES = ['symbol-event', 'flame', 'heart', 'shield', 'zap', 'eye', 'wand', 'star-full', 'target', 'compass', 'beaker', 'flash', 'person', 'organization', 'book', 'bug'];
  function B_uid(nom, macros) { return Biblio.uid(nom || 'macro', new Set(macros.map((m) => m.id))); }
  function exempleAttaque() {
    return {
      nom: 'Attaque (avec choix)', icone: 'flame', joueurs: true, blocs: [
        { type: 'choix', question: 'Comment attaques-tu ?', options: [
          { libelle: 'Normalement', blocs: [{ type: 'jet', libelle: 'Attaque', formule: '1d20 + @mod_for + @maitrise', variable: 'attaque' }] },
          { libelle: 'Avec avantage', blocs: [{ type: 'jet', libelle: 'Attaque (avantage)', formule: '2d20kh1 + @mod_for + @maitrise', variable: 'attaque' }] },
        ] },
        { type: 'nombre', question: 'CA de la cible ?', variable: 'ca_cible', defaut: '13' },
        { type: 'si', condition: '@attaque >= @ca_cible', alors: [
          { type: 'jet', libelle: 'Dégâts', formule: '1d8 + @mod_for', variable: 'degats' },
          { type: 'annonce', texte: '@nom touche et inflige @degats dégâts.' },
        ], sinon: [{ type: 'annonce', texte: '@nom rate son attaque.' }] },
      ],
    };
  }
  function sortie(s) {
    if (s.sorte === 'erreur') return el('div', { className: 'sortie erreur' }, ico('error'), s.texte);
    if (s.sorte === 'jet') return el('div', { className: `sortie jet${s.critique ? ` ${s.critique}` : ''}` }, el('span', {}, s.texte), el('b', {}, Formules.joli(s.total)), el('small', {}, s.detail));
    return el('div', { className: 'sortie' }, s.texte);
  }

  // --- L'éditeur de blocs : macros-editeur.js (partagé avec la page des joueurs, Völva 0.10) ---
  function editeurBlocs(liste, ctx, sauver, sorte) {
    const c = ctx.etat.camp;
    return EditeurMacros.blocs(liste, {
      change: sauver, champ: ctx.champ,
      variables: Regles.nomsVariables(c.regles, c.modeles, sorte),
      champsFiche: [['pv', 'PV'], ['pv_max', 'PV max'], ['ca', 'CA'], ...Regles.champsPour(c.modeles, sorte).filter((x) => x.type !== 'calcul' && x.type !== 'texte').map((x) => [x.cle, x.nom])],
      tables: c.tables.map((x) => x.nom),
    });
  }

  return { rendre, sortie, get sel() { return sel; }, set sel(v) { sel = v; } };
})();
