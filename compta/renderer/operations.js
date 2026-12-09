// La liste des opérations : recherche, filtres, classement d'un clic (catégorie, perso / pro),
// sélection multiple pour classer ou supprimer d'un coup, export CSV.
// Classer à la main une opération qu'aucune règle ne reconnaît propose d'en créer une.

const Operations = (() => {
  const api = window.fehu;
  const PAGE = 300;
  let filtres = { texte: '', compte: '', categorie: '', usage: '', mois: '' };
  let limite = PAGE;
  const choisies = new Set();
  let racineVue = null;

  function filtrer(f) {
    filtres = { ...filtres, ...f };
    limite = PAGE;
    choisies.clear();
  }

  function afficher(racine) {
    racineVue = racine;
    const d = App.d;
    // Le filtre Perso / Pro de la barre de titre vaut aussi ici, sauf si la liste a le sien.
    const usage = filtres.usage || (App.etat.usage === 'tout' ? '' : App.etat.usage);
    const ops = Modele.chercher(d, { ...filtres, usage });
    for (const id of [...choisies]) if (!d.operations.some((o) => o.id === id)) choisies.delete(id);
    const focus = document.activeElement?.id === 'recherche-ops' ? document.activeElement.selectionStart : null;
    racine.textContent = '';

    // --- Filtres ---
    const recherche = el('input', { type: 'search', id: 'recherche-ops', placeholder: 'Chercher un libellé ou un montant (Ctrl+F)', value: filtres.texte });
    recherche.addEventListener('input', () => { filtres.texte = recherche.value; limite = PAGE; afficher(racine); });
    const selCompte = el('select', { title: 'Compte' }, new Option('Tous les comptes', ''), ...d.comptes.map((c) => new Option(c.nom, c.id)));
    selCompte.value = filtres.compte;
    const selCat = Fenetres.optionsCategories(el('select', { title: 'Catégorie' }), d, { tout: 'Toutes les catégories' });
    selCat.value = filtres.categorie;
    const selUsage = el('select', { title: 'Perso ou pro' }, new Option('Perso et pro', ''), new Option('Perso', 'perso'), new Option('Pro', 'pro'));
    selUsage.value = usage;
    const moisPresents = [...new Set(d.operations.map((o) => o.date.slice(0, 7)))].sort().reverse();
    if (filtres.mois && !moisPresents.includes(filtres.mois)) moisPresents.unshift(filtres.mois);
    const selMois = el('select', { title: 'Mois' }, new Option('Tous les mois', ''), ...moisPresents.map((m) => new Option(Modele.nomMois(m), m)));
    selMois.value = filtres.mois;
    for (const [s, cle] of [[selCompte, 'compte'], [selCat, 'categorie'], [selUsage, 'usage'], [selMois, 'mois']]) {
      s.addEventListener('change', () => { filtrer({ [cle]: s.value }); if (cle === 'usage' && !s.value) App.etat.usage = 'tout'; App.rafraichir(); });
    }
    const filtre = filtres.texte || filtres.compte || filtres.categorie || filtres.mois || usage;
    racine.append(el('div', { className: 'filtres' }, recherche, selCompte, selCat, selUsage, selMois,
      filtre ? el('button', { className: 'button small', onclick: () => { filtrer({ texte: '', compte: '', categorie: '', usage: '', mois: '' }); App.choisirUsage('tout'); } }, ico('clear-all'), ' Tout voir') : null,
      el('span', { className: 'spacer', style: 'flex:1' }),
      el('button', { className: 'button small', title: 'Ajouter une opération à la main (espèces, chèque…)', onclick: () => Fenetres.operation() }, ico('add'), ' Opération'),
      el('button', { className: 'button small', title: 'Exporter cette liste en CSV (Excel, Reikna)', onclick: () => exporter(ops) }, ico('export'), ' CSV')));
    if (focus != null) { recherche.focus(); recherche.setSelectionRange(focus, focus); }

    if (!ops.length) {
      racine.append(el('div', { className: 'plaque' }, el('p', { className: 'vide' }, d.operations.length
        ? (filtres.categorie === 'a-classer' ? 'Tout est classé. Bravo !' : 'Aucune opération ne correspond.')
        : 'Pas encore d\'opération : importe un relevé (bouton en haut à droite) ou ajoutes-en une à la main.')));
      return;
    }

    // --- La table ---
    const multiComptes = d.comptes.length > 1;
    const tousChoisis = el('input', { type: 'checkbox', title: 'Tout sélectionner', checked: ops.length > 0 && ops.every((o) => choisies.has(o.id)) });
    tousChoisis.addEventListener('change', () => { for (const o of ops) tousChoisis.checked ? choisies.add(o.id) : choisies.delete(o.id); afficher(racine); });
    const table = el('table', { className: 'table-ops' }, el('thead', {}, el('tr', {},
      el('th', { className: 'case' }, tousChoisis), el('th', {}, 'Date'), el('th', {}, 'Libellé'), multiComptes ? el('th', {}, 'Compte') : null,
      el('th', {}, 'Catégorie'), el('th', {}, 'Usage'), el('th', { className: 'montant' }, 'Montant'), el('th', {}))));
    const corps = el('tbody');
    for (const o of ops.slice(0, limite)) corps.append(ligne(d, o, multiComptes));
    table.append(corps);
    racine.append(table);

    const total = ops.reduce((s, o) => s + o.montant, 0);
    racine.append(el('div', { className: 'pied-liste' },
      el('span', {}, `${ops.length} opération${ops.length > 1 ? 's' : ''}`), el('span', {}, `Total : ${Modele.eurosSigne(total)}`),
      ops.length > limite ? el('button', { className: 'button small', onclick: () => { limite += PAGE; afficher(racine); } }, `Afficher ${Math.min(PAGE, ops.length - limite)} de plus`) : null));

    if (choisies.size) racine.append(barreSelection(d));
  }

  function ligne(d, o, multiComptes) {
    const compte = d.comptes.find((c) => c.id === o.compte);
    const coche = el('input', { type: 'checkbox', checked: choisies.has(o.id) });
    coche.addEventListener('change', () => { coche.checked ? choisies.add(o.id) : choisies.delete(o.id); afficher(racineVue); });
    const cat = Fenetres.optionsCategories(el('select', { className: o.categorie ? '' : 'a-classer' }), d, { valeur: o.categorie || '' });
    cat.value = o.categorie || '';
    cat.addEventListener('change', () => classer([o.id], cat.value || null));
    const usage = el('button', { className: `chip ${o.usage}`, title: 'Passer en perso ou en pro', onclick: () => App.changer((donnees) => { const op = donnees.operations.find((x) => x.id === o.id); op.usage = op.usage === 'pro' ? 'perso' : 'pro'; }) }, o.usage === 'pro' ? 'Pro' : 'Perso');
    const tr = el('tr', { className: choisies.has(o.id) ? 'choisie' : '', ondblclick: (e) => { if (!/^(SELECT|INPUT|BUTTON)$/.test(e.target.tagName)) Fenetres.operation(o.id); } },
      el('td', { className: 'case' }, coche),
      el('td', { className: 'date' }, Modele.dateCourte(o.date)),
      el('td', { className: 'lib', title: `${o.libelle}${o.note ? `\n${o.note}` : ''}\nDouble-clic : modifier` }, el('div', {}, o.libelle), o.note ? el('small', {}, o.note) : null),
      multiComptes ? el('td', { className: 'compte' }, compte ? compte.nom : '?') : null,
      el('td', { className: 'cat' }, cat),
      el('td', {}, usage),
      el('td', { className: `montant${o.montant > 0 ? ' plus' : ''}` }, Modele.eurosSigne(o.montant)),
      el('td', { className: 'actions-ligne' }, el('button', { className: 'icon-button', title: 'Modifier', onclick: () => Fenetres.operation(o.id) }, ico('edit'))));
    return tr;
  }

  // Classer des opérations. Une catégorie pro (ou perso) impose son usage.
  // Une seule opération, classée à la main, sans règle qui la reconnaisse : on propose d'en créer une.
  function classer(ids, categorie) {
    const set = new Set(ids);
    const avant = App.d.operations.filter((o) => set.has(o.id));
    App.changer((donnees) => {
      const cat = donnees.categories.find((c) => c.id === categorie);
      for (const op of donnees.operations) {
        if (!set.has(op.id)) continue;
        op.categorie = categorie;
        if (cat && cat.usage) op.usage = cat.usage;
      }
    });
    if (ids.length !== 1 || !categorie) return;
    const op = avant[0];
    const regle = Modele.regleFor(App.d, op);
    if (regle && regle.categorie === categorie) return;
    const cle = Modele.motCle(op.libelle);
    const cat = App.d.categories.find((c) => c.id === categorie);
    const autres = App.d.operations.filter((o) => !o.categorie && o.id !== op.id && Modele.regleCorrespond({ texte: cle }, o)).length;
    notify(`Toujours classer « ${cle} » dans ${cat.nom} ?${autres ? ` (${autres} autre${autres > 1 ? 's' : ''} à classer)` : ''}`, 'info', 9000, [
      { label: 'Créer la règle', run: async () => {
        const n = await Fenetres.regle(null, { texte: cle, categorie, sens: op.montant < 0 ? 'debit' : 'credit' });
        if (n != null) notify(n ? `Règle créée, ${n} opération${n > 1 ? 's' : ''} classée${n > 1 ? 's' : ''}.` : 'Règle créée.', 'success');
      } },
    ]);
  }

  function barreSelection(d) {
    const ids = [...choisies];
    const cat = Fenetres.optionsCategories(el('select'), d, { aClasser: 'Classer dans…' });
    cat.value = '';
    cat.addEventListener('change', () => { if (cat.value) { classer(ids, cat.value); notify(`${ids.length} opération${ids.length > 1 ? 's' : ''} classée${ids.length > 1 ? 's' : ''}.`, 'success'); } });
    const usage = (u) => App.changer((donnees) => { for (const op of donnees.operations) if (choisies.has(op.id)) op.usage = u; });
    return el('div', { className: 'barre-selection' },
      el('b', {}, `${ids.length} sélectionnée${ids.length > 1 ? 's' : ''}`), cat,
      el('button', { className: 'button small', onclick: () => usage('perso') }, 'Perso'),
      el('button', { className: 'button small', onclick: () => usage('pro') }, 'Pro'),
      el('button', { className: 'button small danger', onclick: async () => { if (await Fenetres.supprimerOperations(ids)) choisies.clear(); App.rafraichir(); } }, ico('trash'), ' Supprimer'),
      el('span', { style: 'flex:1' }),
      el('button', { className: 'button small', onclick: () => { choisies.clear(); afficher(racineVue); } }, 'Désélectionner'));
  }

  // CSV lisible par Excel en français (point-virgule, virgule décimale).
  async function exporter(ops) {
    const d = App.d;
    const q = (t) => `"${String(t ?? '').replace(/"/g, '""')}"`;
    const lignes = [['Date', 'Libellé', 'Montant', 'Compte', 'Catégorie', 'Usage', 'Note'].join(';')];
    for (const o of ops) {
      const compte = d.comptes.find((c) => c.id === o.compte);
      const cat = d.categories.find((c) => c.id === o.categorie);
      lignes.push([Modele.dateCourte(o.date), q(o.libelle), Modele.saisie(o.montant), q(compte?.nom), q(cat ? cat.nom : 'À classer'), o.usage, q(o.note)].join(';'));
    }
    const nom = `operations-${filtres.mois || App.aujourdhui()}.csv`;
    const chemin = await api.exporterCsv(nom, lignes.join('\r\n'));
    if (chemin) notify(`${ops.length} opérations exportées.`, 'success');
  }

  return { afficher, filtrer, filtres: () => filtres };
})();
