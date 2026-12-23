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
          ico(m.icone || 'symbol-event'), el('span', { className: 'ligne-nom' }, m.nom), m.joueurs ? el('small', { title: 'Visible des joueurs' }, ico('eye')) : ''));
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
        el('div', { className: 'rangee' }, ctx.champ('Pour', fiche), el('label', { className: 'champ case' }, joueurs, el('span', {}, 'Le joueur la voit et la lance')), icone),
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

  // --- L'éditeur de blocs (récursif) ---
  function editeurBlocs(liste, ctx, sauver, sorte) {
    const c = ctx.etat.camp;
    const zone = el('div', { className: 'blocs' });
    const redessiner = () => { zone.replaceWith(editeurBlocs(liste, ctx, sauver, sorte)); };
    const change = () => { sauver(); };
    const texte = (b, cle, props = {}) => { const i = el('input', { type: 'text', value: b[cle] ?? '', ...props }); i.addEventListener('input', () => { b[cle] = i.value; change(); }); return i; };
    const formule = (b, cle) => {
      const i = el('input', { type: 'text', className: 'formule', value: b[cle] ?? '', spellcheck: false });
      const montrer = () => { const e = i.value.trim() ? Formules.verifier(i.value) : 'formule vide'; i.classList.toggle('faux', Boolean(e)); i.title = e || ''; };
      i.addEventListener('input', () => { b[cle] = i.value; montrer(); change(); });
      montrer();
      const at = el('button', { className: 'icon-button', title: 'Insérer une variable', onclick: (ev) => ouvrirMenu(ev.currentTarget, Regles.nomsVariables(c.regles, c.modeles, sorte).map((x) => ({ icone: 'symbol-variable', libelle: `@${x.cle} · ${x.nom}`, faire: () => { i.value += `@${x.cle}`; i.dispatchEvent(new Event('input')); i.focus(); } }))) }, ico('symbol-variable'));
      return el('span', { className: 'formule-cadre' }, i, at);
    };
    const ajouter = (cible, apres) => el('button', { className: 'button small ajout-bloc', onclick: (ev) => ouvrirMenu(ev.currentTarget,
      Object.entries(Macros.SORTES).map(([t, s]) => ({ icone: s.icone, libelle: s.libelle, faire: () => { cible.push(Macros.bloc(t)); change(); apres(); } }))) }, ico('add'), 'Bloc');

    liste.forEach((b, i) => {
      const s = Macros.SORTES[b.type];
      const outils = el('span', { className: 'bloc-outils' },
        el('button', { className: 'icon-button', title: 'Monter', disabled: i === 0, onclick: () => { liste.splice(i - 1, 0, ...liste.splice(i, 1)); change(); redessiner(); } }, ico('arrow-up')),
        el('button', { className: 'icon-button', title: 'Descendre', disabled: i === liste.length - 1, onclick: () => { liste.splice(i + 1, 0, ...liste.splice(i, 1)); change(); redessiner(); } }, ico('arrow-down')),
        el('button', { className: 'icon-button', title: 'Retirer', onclick: () => { liste.splice(i, 1); change(); redessiner(); } }, ico('close')));
      const tete = el('div', { className: 'bloc-tete' }, ico(s.icone), el('b', {}, s.libelle), el('span', { className: 'spacer' }), outils);
      const corps = el('div', { className: 'bloc-champs' });
      const sous = (titre, cible) => el('div', { className: 'sous-blocs' }, el('div', { className: 'sous-titre-bloc' }, titre), editeurBlocs(cible, ctx, sauver, sorte));
      if (b.type === 'jet') corps.append(el('div', { className: 'rangee' }, ctx.champ('Libellé', texte(b, 'libelle')), ctx.champ('Formule', formule(b, 'formule')), ctx.champ('Garder dans', texte(b, 'variable', { placeholder: 'resultat' }))));
      else if (b.type === 'annonce') corps.append(ctx.champ('Texte', texte(b, 'texte'), '{1d6} pour un dé, @variable pour une valeur'));
      else if (b.type === 'si') corps.append(ctx.champ('Si', formule(b, 'condition'), 'ex. @attaque >= 15, ou @pv <= 0 et @inconscient = 0'), sous('Alors', b.alors), sous('Sinon', b.sinon));
      else if (b.type === 'choix') {
        corps.append(ctx.champ('Question', texte(b, 'question')));
        b.options.forEach((o, j) => {
          corps.append(el('div', { className: 'sous-blocs' },
            el('div', { className: 'sous-titre-bloc' }, el('span', {}, 'Réponse'), texte(o, 'libelle'), el('button', { className: 'icon-button', title: 'Retirer la réponse', onclick: () => { b.options.splice(j, 1); change(); redessiner(); } }, ico('close'))),
            editeurBlocs(o.blocs, ctx, sauver, sorte)));
        });
        corps.append(el('button', { className: 'button small ajout-bloc', onclick: () => { b.options.push({ libelle: 'Autre', blocs: [] }); change(); redessiner(); } }, ico('add'), 'Réponse'));
      } else if (b.type === 'nombre') corps.append(el('div', { className: 'rangee' }, ctx.champ('Question', texte(b, 'question')), ctx.champ('Garder dans', texte(b, 'variable')), ctx.champ('Par défaut', texte(b, 'defaut'))));
      else if (b.type === 'repeter') corps.append(ctx.champ('Combien de fois', formule(b, 'fois'), '@tour vaut 1, 2, 3… à chaque passage'), sous('Blocs', b.blocs));
      else if (b.type === 'variable') corps.append(el('div', { className: 'rangee' }, ctx.champ('Variable', texte(b, 'variable')), ctx.champ('Formule', formule(b, 'formule'))));
      else if (b.type === 'table') {
        const t = el('select', {}, el('option', { value: '', textContent: '(choisir)' }), ...c.tables.map((x) => el('option', { value: x.nom, textContent: x.nom, selected: x.nom === b.table })));
        t.addEventListener('change', () => { b.table = t.value; change(); });
        corps.append(el('div', { className: 'rangee' }, ctx.champ('Table', t), ctx.champ('Garder dans', texte(b, 'variable', { placeholder: '(facultatif)' }))));
      } else if (b.type === 'fiche') {
        const champs = [['pv', 'PV'], ['pv_max', 'PV max'], ['ca', 'CA'], ...Regles.champsPour(c.modeles, sorte).filter((x) => x.type !== 'calcul' && x.type !== 'texte').map((x) => [x.cle, x.nom])];
        const ch = el('select', {}, ...champs.map(([k, l]) => el('option', { value: k, textContent: l, selected: b.champ === k })));
        ch.addEventListener('change', () => { b.champ = ch.value; change(); });
        const op = el('select', {}, el('option', { value: 'ajouter', textContent: 'Ajouter', selected: b.operation === 'ajouter' }), el('option', { value: 'fixer', textContent: 'Fixer à', selected: b.operation === 'fixer' }));
        op.addEventListener('change', () => { b.operation = op.value; change(); });
        corps.append(el('div', { className: 'rangee' }, ctx.champ('Valeur', ch), ctx.champ('Opération', op), ctx.champ('Formule', formule(b, 'formule'), 'ex. -1d6 pour des dégâts')));
      }
      zone.append(el('div', { className: `bloc bloc-${b.type}` }, tete, corps));
    });
    zone.append(ajouter(liste, redessiner));
    return zone;
  }

  return { rendre, sortie, get sel() { return sel; }, set sel(v) { sel = v; } };
})();
