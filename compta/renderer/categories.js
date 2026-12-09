// Catégories (nom, couleur, perso / pro, budget du mois) et règles de classement automatique.
// Tout se modifie sur place ; chaque changement s'annule avec Ctrl+Z.

const Categories = (() => {
  let rechercheRegles = '';

  function afficher(racine) {
    const d = App.d;
    const defile = racine.scrollTop;
    racine.textContent = '';
    racine.append(el('div', { className: 'entete' }, el('h1', {}, 'Catégories et règles')));
    racine.append(el('div', { className: 'grille-cat' }, plaqueCategories(d), plaqueRegles(d)));
    racine.scrollTop = defile;
  }

  // --- Catégories ---
  function plaqueCategories(d) {
    const plaque = el('div', { className: 'plaque groupe-cat' }, el('h2', {}, 'Catégories', el('span', { className: 'spacer' }),
      el('button', { className: 'button small', onclick: nouvelle }, ico('add'), ' Catégorie')));
    plaque.append(el('p', { className: 'aide' }, 'Une catégorie « pro » rend pro les opérations qu\'on y range. Le budget est un plafond par mois, suivi sur le tableau de bord.'));
    const compte = new Map();
    for (const o of d.operations) compte.set(o.categorie, (compte.get(o.categorie) || 0) + 1);
    for (const [type, titre] of [['depense', 'Dépenses'], ['revenu', 'Revenus'], ['neutre', 'Ni dépense ni revenu (virements entre tes comptes, épargne)']]) {
      plaque.append(el('h3', {}, titre));
      for (const c of d.categories.filter((x) => x.type === type)) plaque.append(ligneCategorie(c, compte.get(c.id) || 0));
    }
    return plaque;
  }

  function ligneCategorie(c, n) {
    const modifier = (fn, fusion) => App.changer((donnees) => fn(donnees.categories.find((x) => x.id === c.id)), { fusion });
    const couleur = el('input', { type: 'color', value: c.couleur || '#888888', title: 'Couleur' });
    couleur.addEventListener('change', () => modifier((x) => { x.couleur = couleur.value; }));
    const nom = el('input', { type: 'text', value: c.nom });
    nom.addEventListener('change', () => { if (nom.value.trim()) modifier((x) => { x.nom = nom.value.trim(); }); });
    const usage = el('select', { title: 'Une catégorie perso ou pro impose cet usage aux opérations qu\'on y range' }, new Option('—', ''), new Option('Perso', 'perso'), new Option('Pro', 'pro'));
    usage.value = c.usage || '';
    usage.addEventListener('change', () => modifier((x) => { x.usage = usage.value; }));
    const ligne = el('div', { className: `ligne-cat${c.type === 'depense' ? '' : ' sans-budget'}` }, couleur, nom, usage);
    if (c.type === 'depense') {
      const budget = el('input', { type: 'text', value: c.budget ? Modele.saisie(c.budget).replace(/,00$/, '') : '', placeholder: 'budget', title: 'Budget par mois (vide : pas de budget)' });
      budget.addEventListener('change', () => {
        const m = budget.value.trim() ? Modele.lireMontant(budget.value) : null;
        if (budget.value.trim() && m == null) { notify(`« ${budget.value} » n'est pas un montant`, 'error'); return; }
        modifier((x) => { x.budget = m ? Math.abs(m) : null; });
      });
      ligne.append(el('span', { className: 'budget' }, budget, el('span', {}, '€')));
    }
    ligne.append(el('span', { className: 'nb', title: 'Opérations dans cette catégorie' }, String(n)),
      el('button', { className: 'icon-button', title: 'Supprimer la catégorie', onclick: () => supprimer(c, n) }, ico('trash')));
    return ligne;
  }

  async function nouvelle() {
    const v = await Dialogs.form({
      title: 'Nouvelle catégorie',
      okLabel: 'Créer',
      fields: [
        { key: 'nom', label: 'Nom', type: 'text', value: '' },
        { key: 'type', label: 'Type', type: 'select', choices: [['depense', 'Dépense'], ['revenu', 'Revenu'], ['neutre', 'Ni l\'un ni l\'autre']], value: 'depense' },
        { key: 'usage', label: 'Usage', type: 'select', choices: [['', 'Celui du compte'], ['perso', 'Perso'], ['pro', 'Pro']], value: '' },
        { key: 'couleur', label: 'Couleur', type: 'color', value: '#9ca3af' },
      ],
    });
    if (!v || !v.nom.trim()) return;
    App.changer((d) => { d.categories.push({ id: Modele.nouvelId(), nom: v.nom.trim(), type: v.type, usage: v.usage, couleur: v.couleur, budget: null }); });
  }

  async function supprimer(c, n) {
    const regles = App.d.regles.filter((r) => r.categorie === c.id).length;
    if (n || regles) {
      const ok = await Dialogs.ask('Supprimer la catégorie', `« ${c.nom} » contient ${n} opération${n > 1 ? 's' : ''}${regles ? ` et ${regles} règle${regles > 1 ? 's' : ''} y mène${regles > 1 ? 'nt' : ''}` : ''}.\nLes opérations repassent « À classer », les règles sont supprimées. Ctrl+Z annule.`, [
        { label: 'Annuler', value: false }, { label: 'Supprimer', value: true, primary: true, danger: true }]);
      if (!ok) return;
    }
    App.changer((d) => {
      d.categories = d.categories.filter((x) => x.id !== c.id);
      d.regles = d.regles.filter((r) => r.categorie !== c.id);
      for (const o of d.operations) if (o.categorie === c.id) o.categorie = null;
    });
  }

  // --- Règles ---
  function plaqueRegles(d) {
    const aClasser = d.operations.filter((o) => !o.categorie).length;
    const plaque = el('div', { className: 'plaque' }, el('h2', {}, 'Règles', el('span', { className: 'spacer' }),
      aClasser ? el('button', { className: 'button small', title: 'Classer les opérations « À classer » que les règles reconnaissent', onclick: appliquer }, ico('play'), ` Appliquer aux ${aClasser} à classer`) : null,
      el('button', { className: 'button small', onclick: () => Fenetres.regle() }, ico('add'), ' Règle')));
    plaque.append(el('p', { className: 'aide' }, 'À l\'import, une opération dont le libellé contient le texte d\'une règle est classée toute seule. Si plusieurs règles la reconnaissent, la plus précise (le texte le plus long) gagne.'));
    const recherche = el('input', { type: 'search', placeholder: 'Chercher une règle', value: rechercheRegles, style: 'width:100%;margin-bottom:10px' });
    recherche.addEventListener('input', () => {
      rechercheRegles = recherche.value;
      const debut = recherche.selectionStart;
      App.rafraichir();
      const r = $('#vue-categories input[type=search]');
      r?.focus();
      r?.setSelectionRange(debut, debut);
    });
    plaque.append(recherche, el('div', { className: 'titres-regles' }, el('span', {}, 'Le libellé contient'), el('span', {}, 'Pour'), el('span', {}, 'Classer dans'), el('span', {}, 'Usage'), el('span', { style: 'text-align:right' }, 'Ops'), el('span')));
    const t = Modele.normaliserTexte(rechercheRegles);
    const regles = d.regles.filter((r) => !t || Modele.normaliserTexte(r.texte).includes(t) || Modele.normaliserTexte(d.categories.find((c) => c.id === r.categorie)?.nom).includes(t))
      .sort((a, b) => a.texte.localeCompare(b.texte, 'fr'));
    for (const r of regles) plaque.append(ligneRegle(d, r));
    if (!regles.length) plaque.append(el('p', { className: 'vide' }, 'Aucune règle.'));
    return plaque;
  }

  function ligneRegle(d, r) {
    const modifier = (fn) => App.changer((donnees) => { fn(donnees.regles.find((x) => x.id === r.id)); Modele.appliquerRegles(donnees); });
    const texte = el('input', { type: 'text', value: r.texte });
    texte.addEventListener('change', () => { if (texte.value.trim()) modifier((x) => { x.texte = texte.value.trim(); }); });
    const sens = el('select', {}, new Option('Tout', ''), new Option('Dépenses', 'debit'), new Option('Entrées', 'credit'));
    sens.value = r.sens || '';
    sens.addEventListener('change', () => modifier((x) => { x.sens = sens.value; }));
    const cat = Fenetres.optionsCategories(el('select'), d, { aClasser: null, valeur: r.categorie });
    cat.value = r.categorie;
    cat.addEventListener('change', () => modifier((x) => { x.categorie = cat.value; }));
    const usage = el('select', { title: 'Usage donné aux opérations (sinon celui de la catégorie ou du compte)' }, new Option('—', ''), new Option('Perso', 'perso'), new Option('Pro', 'pro'));
    usage.value = r.usage || '';
    usage.addEventListener('change', () => modifier((x) => { x.usage = usage.value; }));
    const n = d.operations.filter((o) => Modele.regleCorrespond(r, o)).length;
    return el('div', { className: 'ligne-regle' }, texte, sens, cat, usage, el('span', { className: 'nb', title: 'Opérations dont le libellé correspond' }, String(n)),
      el('button', { className: 'icon-button', title: 'Supprimer la règle', onclick: () => App.changer((donnees) => { donnees.regles = donnees.regles.filter((x) => x.id !== r.id); }) }, ico('trash')));
  }

  function appliquer() {
    const n = App.changer((d) => Modele.appliquerRegles(d));
    notify(n ? `${n} opération${n > 1 ? 's' : ''} classée${n > 1 ? 's' : ''}.` : 'Aucune opération à classer n\'est reconnue par tes règles.', n ? 'success' : 'info');
  }

  return { afficher };
})();
