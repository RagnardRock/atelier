// Les fenêtres de saisie de Fehu : un compte, une opération, une règle.
// Et les listes de choix partagées par les vues (catégories rangées par type, comptes).

const Fenetres = (() => {
  const TYPES_COMPTE = [['courant', 'Compte courant'], ['epargne', 'Livret, épargne'], ['carte', 'Carte à débit différé'], ['especes', 'Espèces'], ['autre', 'Autre']];
  const USAGES = [['perso', 'Perso'], ['pro', 'Pro']];
  const COULEURS = ['#f0c75e', '#3fb98f', '#7aa7ff', '#e8746a', '#c084fc', '#5ad1e6', '#f472b6'];

  // Les catégories pour un <select>, rangées par type (optgroup).
  function optionsCategories(select, d, { valeur = '', aClasser = 'À classer', tout = null } = {}) {
    select.textContent = '';
    if (tout) select.add(new Option(tout, ''));
    if (aClasser) select.add(new Option(aClasser, tout ? 'a-classer' : ''));
    for (const [type, titre] of [['depense', 'Dépenses'], ['revenu', 'Revenus'], ['neutre', 'Ni l\'un ni l\'autre']]) {
      const g = document.createElement('optgroup');
      g.label = titre;
      for (const c of d.categories.filter((x) => x.type === type)) g.append(new Option(c.usage === 'pro' ? `${c.nom} · pro` : c.nom, c.id));
      if (g.children.length) select.append(g);
    }
    select.value = valeur || (tout ? '' : '');
    return select;
  }
  const choixCategories = (d) => [['', 'À classer'], ...d.categories.map((c) => [c.id, `${c.nom}${c.usage === 'pro' ? ' · pro' : ''}`])];

  // --- Un compte (nouveau ou modifié) ---
  async function compte(id = null) {
    const d = App.d;
    const c = id ? d.comptes.find((x) => x.id === id) : null;
    const solde = c ? Modele.soldeCompte(d, c.id) : 0;
    const v = await Dialogs.form({
      title: c ? `Modifier « ${c.nom} »` : 'Nouveau compte',
      okLabel: c ? 'Enregistrer' : 'Ajouter le compte',
      width: 460,
      fields: [
        { key: 'nom', label: 'Nom', type: 'text', value: c ? c.nom : (d.comptes.length ? '' : 'Compte courant'), placeholder: 'Compte courant, Livret A…' },
        { key: 'banque', label: 'Banque', type: 'text', value: c ? c.banque || '' : (d.comptes[0]?.banque || ''), placeholder: 'Caisse d\'Épargne' },
        { key: 'type', label: 'Type', type: 'select', choices: TYPES_COMPTE, value: c ? c.type || 'courant' : 'courant' },
        { key: 'usage', label: 'Usage', type: 'select', choices: USAGES, value: c ? c.usage : 'perso' },
        { key: 'solde', label: 'Solde aujourd\'hui', type: 'text', value: Modele.saisie(solde), unit: '€' },
        { type: 'info', text: c ? 'Le solde affiché par ta banque aujourd\'hui. Fehu ajuste le point de départ pour tomber juste.' : 'Le solde affiché par ta banque aujourd\'hui (tu pourras le corriger après l\'import d\'un relevé).' },
        { key: 'couleur', label: 'Couleur', type: 'color', value: c ? c.couleur || COULEURS[0] : COULEURS[d.comptes.length % COULEURS.length] },
      ],
    });
    if (!v) return null;
    const nom = v.nom.trim() || 'Compte';
    const montant = Modele.lireMontant(v.solde || '0');
    if (montant == null) { notify(`« ${v.solde} » n'est pas un montant`, 'error'); return null; }
    return App.changer((donnees) => {
      let cpt = c && donnees.comptes.find((x) => x.id === c.id);
      if (!cpt) {
        cpt = { id: Modele.nouvelId(), ref: { montant: 0, date: '0000-00-00' } };
        donnees.comptes.push(cpt);
      }
      const usageAvant = cpt.usage;
      Object.assign(cpt, { nom, banque: v.banque.trim(), type: v.type, usage: v.usage, couleur: v.couleur });
      // Changer l'usage du compte change celui de ses opérations, sauf celles qu'une catégorie pro rend pro.
      if (usageAvant && usageAvant !== v.usage) {
        for (const o of donnees.operations) if (o.compte === cpt.id) o.usage = Modele.usagePour(donnees, o, o.categorie);
      }
      // Le solde donné devient le point connu (seulement s'il a changé : sinon rien ne bouge).
      if (!c || montant !== solde) Modele.fixerSolde(donnees, cpt.id, montant, App.aujourdhui());
      return cpt.id;
    });
  }

  async function supprimerCompte(id) {
    const d = App.d;
    const c = d.comptes.find((x) => x.id === id);
    const n = d.operations.filter((o) => o.compte === id).length;
    const ok = await Dialogs.ask('Supprimer le compte', `Supprimer « ${c.nom} »${n ? ` et ses ${n} opérations` : ''} ?\n\nCtrl+Z annule.`, [
      { label: 'Annuler', value: false },
      { label: 'Supprimer', value: true, primary: true, danger: true },
    ]);
    if (!ok) return;
    App.changer((donnees) => {
      donnees.comptes = donnees.comptes.filter((x) => x.id !== id);
      donnees.operations = donnees.operations.filter((o) => o.compte !== id);
    });
  }

  // --- Une opération (ajoutée à la main : espèces, chèque pas encore passé…) ou modifiée ---
  async function operation(id = null) {
    const d = App.d;
    const o = id ? d.operations.find((x) => x.id === id) : null;
    const v = await Dialogs.form({
      title: o ? 'Modifier l\'opération' : 'Nouvelle opération',
      okLabel: o ? 'Enregistrer' : 'Ajouter',
      width: 480,
      fields: [
        { key: 'date', label: 'Date', type: 'date', value: o ? o.date : App.aujourdhui() },
        { key: 'libelle', label: 'Libellé', type: 'text', value: o ? o.libelle : '' },
        { key: 'montant', label: 'Montant', type: 'text', value: o ? Modele.saisie(o.montant) : '', unit: '€', placeholder: '-12,50 pour une dépense' },
        { key: 'compte', label: 'Compte', type: 'select', choices: d.comptes.map((c) => [c.id, c.nom]), value: o ? o.compte : (Operations.filtres().compte || d.comptes[0]?.id) },
        { key: 'categorie', label: 'Catégorie', type: 'select', choices: choixCategories(d), value: o ? o.categorie || '' : '' },
        { key: 'usage', label: 'Usage', type: 'select', choices: USAGES, value: o ? o.usage : (d.comptes[0]?.usage || 'perso') },
        { key: 'note', label: 'Note', type: 'textarea', value: o ? o.note || '' : '', rows: 2 },
      ],
      onInput(values, f) {
        // Une catégorie pro rend l'opération pro.
        const cat = d.categories.find((c) => c.id === values.categorie);
        if (cat && cat.usage && values.usage !== cat.usage && f.lastCat !== values.categorie) f.setValue('usage', cat.usage);
        f.lastCat = values.categorie;
      },
    });
    if (!v) return;
    const montant = Modele.lireMontant(v.montant);
    if (montant == null || !v.date) { notify(montant == null ? `« ${v.montant} » n'est pas un montant` : 'Il manque la date', 'error'); return; }
    App.changer((donnees) => {
      let op = o && donnees.operations.find((x) => x.id === o.id);
      if (!op) {
        op = { id: Modele.nouvelId(), cle: `manuel|${Modele.nouvelId()}`, ordre: Date.now() };
        donnees.operations.push(op);
      }
      Object.assign(op, { date: v.date, libelle: v.libelle.trim() || '(sans libellé)', montant, compte: v.compte, categorie: v.categorie || null, usage: v.usage, note: v.note.trim() });
    });
  }

  async function supprimerOperations(ids) {
    const n = ids.length;
    const ok = await Dialogs.ask('Supprimer', `Supprimer ${n > 1 ? `ces ${n} opérations` : 'cette opération'} ?\n\nSi elle${n > 1 ? 's sont' : ' est'} dans un relevé, un nouvel import ne la remettra pas (Fehu la reconnaît). Ctrl+Z annule.`, [
      { label: 'Annuler', value: false },
      { label: 'Supprimer', value: true, primary: true, danger: true },
    ]);
    if (!ok) return false;
    const set = new Set(ids);
    App.changer((donnees) => {
      // On garde l'empreinte des opérations supprimées pour qu'un relevé ne les réimporte pas.
      donnees.ignorees = [...new Set([...(donnees.ignorees || []), ...donnees.operations.filter((o) => set.has(o.id) && o.cle && !o.cle.startsWith('manuel|')).map((o) => o.cle)])];
      donnees.operations = donnees.operations.filter((o) => !set.has(o.id));
    });
    return true;
  }

  // --- Une règle ---
  // proposition : { texte, categorie, sens, usage } pour pré-remplir (règle tirée d'une opération).
  async function regle(id = null, proposition = {}) {
    const d = App.d;
    const r = id ? d.regles.find((x) => x.id === id) : null;
    const depart = r || { texte: '', sens: '', categorie: d.categories[0]?.id, usage: '', ...proposition };
    const apercu = el('p', { className: 'modal-info' });
    const v = await Dialogs.form({
      title: r ? 'Modifier la règle' : 'Nouvelle règle',
      okLabel: r ? 'Enregistrer' : 'Créer la règle',
      width: 480,
      fields: [
        { key: 'texte', label: 'Le libellé contient', type: 'text', value: depart.texte },
        { key: 'sens', label: 'Pour', type: 'select', choices: [['', 'Dépenses et entrées'], ['debit', 'Dépenses seulement'], ['credit', 'Entrées seulement']], value: depart.sens || '' },
        { key: 'categorie', label: 'Classer dans', type: 'select', choices: d.categories.map((c) => [c.id, c.nom]), value: depart.categorie },
        { key: 'usage', label: 'Usage', type: 'select', choices: [['', 'Celui du compte'], ...USAGES], value: depart.usage || '' },
        { type: 'element', element: apercu },
      ],
      onInput(values) {
        const essai = { texte: values.texte, sens: values.sens };
        const ops = d.operations.filter((o) => Modele.regleCorrespond(essai, o));
        const libres = ops.filter((o) => !o.categorie).length;
        apercu.textContent = values.texte.trim() ? `${ops.length} opération(s) reconnue(s), dont ${libres} à classer (elles seront classées).` : 'Majuscules et accents ne comptent pas.';
      },
    });
    if (!v || !v.texte.trim()) return null;
    return App.changer((donnees) => {
      let regleCible = r && donnees.regles.find((x) => x.id === r.id);
      if (!regleCible) { regleCible = { id: Modele.nouvelId() }; donnees.regles.push(regleCible); }
      Object.assign(regleCible, { texte: v.texte.trim(), sens: v.sens, categorie: v.categorie, usage: v.usage });
      return Modele.appliquerRegles(donnees);
    });
  }

  return { compte, supprimerCompte, operation, supprimerOperations, regle, optionsCategories, choixCategories, USAGES, TYPES_COMPTE };
})();
