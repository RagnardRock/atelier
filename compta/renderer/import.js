// Importer un relevé bancaire : choisir le fichier, vérifier ce que Fehu en a compris (colonnes du CSV,
// aperçu, doublons), puis ajouter les opérations au compte. Les colonnes choisies pour un CSV sont
// gardées avec le compte : le relevé suivant de la même banque s'importe sans rien régler.

const Import = (() => {
  const api = window.fehu;
  const CHAMPS = [['date', 'Date'], ['libelle', 'Libellé'], ['detail', 'Détail (en note)'], ['montant', 'Montant'], ['debit', 'Débit'], ['credit', 'Crédit']];
  let dernierCompte = null;

  async function lancer(compteId = null) {
    if (Dialogs.isOpen()) return;
    const fichiers = await api.choisirReleves();
    if (!fichiers.length) return;
    let cible = compteId;
    if (!App.d.comptes.length) {
      notify('D\'abord, le compte de ce relevé.', 'info', 4000);
      cible = await Fenetres.compte();
      if (!cible) return;
    }
    for (const f of fichiers) {
      const id = await importerFichier(f, cible);
      if (id) cible = id;
    }
  }

  async function importerFichier(fichier, compteId) {
    const d = App.d;
    const texte = Lecture.decoder(fichier.octets);
    let compte = d.comptes.find((c) => c.id === (compteId || dernierCompte)) || d.comptes[0];
    let lecture = Lecture.lire(fichier.nom, texte, compte.importCsv);
    let colonnes = lecture.colonnes ? { ...lecture.colonnes } : null;

    const infos = el('p', { className: 'import-fichier' });
    const grille = el('div', { className: 'import-colonnes' });
    const resume = el('p', { className: 'import-resume' });
    const table = el('table', { className: 'import-apercu' });
    const zone = el('div', { style: 'display:flex;flex-direction:column;gap:12px' }, infos, grille, resume, table);
    const selects = {};

    function dessinerColonnes() {
      grille.textContent = '';
      if (lecture.format !== 'csv') { grille.hidden = true; return; }
      grille.hidden = false;
      for (const [cle, nom] of CHAMPS) {
        const s = el('select', { dataset: { cle } });
        s.add(new Option('—', '-1'));
        lecture.titres.forEach((t, i) => s.add(new Option(t || `Colonne ${i + 1}`, String(i))));
        s.value = String(colonnes[cle] ?? -1);
        selects[cle] = s;
        grille.append(el('label', {}, nom, s));
      }
      const ordre = el('select', { dataset: { cle: 'ordreDate' } }, new Option('jour/mois/année', 'jm'), new Option('mois/jour/année', 'mj'));
      ordre.value = colonnes.ordreDate || 'jm';
      selects.ordreDate = ordre;
      grille.append(el('label', {}, 'Dates écrites', ordre));
    }

    function lireColonnes(change) {
      // Montant OU débit + crédit : choisir l'un efface l'autre.
      if (change === 'montant' && selects.montant.value !== '-1') selects.debit.value = selects.credit.value = '-1';
      if ((change === 'debit' || change === 'credit') && selects[change].value !== '-1') selects.montant.value = '-1';
      for (const [cle, s] of Object.entries(selects)) colonnes[cle] = cle === 'ordreDate' ? s.value : Number(s.value);
      lecture = { ...lecture, ...Lecture.lignesDepuis(lecture.donnees, colonnes) };
    }

    function apercu(compteChoisi) {
      const fmt = { csv: `CSV (séparateur « ${lecture.sep === '\t' ? 'tabulation' : lecture.sep} »)`, ofx: 'OFX', qif: 'QIF' }[lecture.format];
      infos.textContent = `${fichier.nom} · ${fmt}`;
      table.textContent = '';
      if (compteChoisi === '__nouveau') {
        resume.innerHTML = '';
        resume.append(`${lecture.lignes.length} opérations lues. Le compte sera créé à l'étape suivante.`);
        return;
      }
      const a = Modele.apercuImport(d, compteChoisi, lecture.lignes);
      resume.textContent = '';
      if (!lecture.lignes.length) {
        resume.append(el('b', {}, 'Aucune opération reconnue. '), lecture.format === 'csv' ? 'Choisis les bonnes colonnes ci-dessus (au moins la date, le libellé et le montant ou débit / crédit).' : 'Ce fichier ne contient pas d\'opération.');
        return;
      }
      resume.append(el('b', {}, `${a.nouvelles.length} nouvelle${a.nouvelles.length > 1 ? 's' : ''} opération${a.nouvelles.length > 1 ? 's' : ''}`),
        ` sur ${a.total} lue${a.total > 1 ? 's' : ''}`,
        a.doublons ? `, ${a.doublons} déjà dans Fehu` : '',
        lecture.ignorees ? `, ${lecture.ignorees} ligne${lecture.ignorees > 1 ? 's' : ''} sautée${lecture.ignorees > 1 ? 's' : ''} (sans date ou sans montant)` : '',
        a.nouvelles.length ? `. ${a.classables} seront classées par tes règles.` : '.');
      for (const l of a.nouvelles.slice(0, 8)) {
        const r = Modele.regleFor(d, { ...l, compte: compteChoisi });
        const cat = r && d.categories.find((c) => c.id === r.categorie);
        table.append(el('tr', {},
          el('td', {}, Modele.dateCourte(l.date)),
          el('td', { className: 'lib', title: l.libelle }, l.libelle),
          el('td', { className: `montant${l.montant > 0 ? ' plus' : ''}` }, Modele.eurosSigne(l.montant)),
          el('td', { className: 'cat' }, cat ? cat.nom : 'À classer')));
      }
      if (a.nouvelles.length > 8) table.append(el('tr', {}, el('td', { colSpan: 4, className: 'vide' }, `… et ${a.nouvelles.length - 8} autres`)));
    }

    grille.addEventListener('input', (e) => { if (e.target.tagName === 'SELECT') lireColonnes(e.target.dataset.cle); });
    dessinerColonnes();
    const derniere = lecture.lignes.reduce((m, l) => (l.date > m ? l.date : m), '');
    const v = await Dialogs.form({
      title: 'Importer un relevé',
      okLabel: 'Importer',
      width: 760,
      fields: [
        { key: 'compte', label: 'Dans le compte', type: 'select', choices: [...d.comptes.map((c) => [c.id, c.nom]), ['__nouveau', 'Nouveau compte…']], value: compte.id },
        { type: 'element', element: zone },
        { key: 'solde', label: `Régler le solde du compte sur ${lecture.solde != null ? Modele.euros(lecture.solde) : ''} au ${derniere ? Modele.dateCourte(derniere) : ''} (lu dans le relevé)`, type: 'checkbox', value: lecture.solde != null, hidden: lecture.solde == null },
      ],
      onInput(values, f) {
        // Autre compte : ses colonnes habituelles, s'il en a.
        if (values.compte !== f.compteVu) {
          f.compteVu = values.compte;
          const c = d.comptes.find((x) => x.id === values.compte);
          if (c && c.importCsv && lecture.format === 'csv') {
            lecture = Lecture.lire(fichier.nom, texte, c.importCsv);
            colonnes = { ...lecture.colonnes };
            dessinerColonnes();
          }
        }
        apercu(values.compte);
      },
    });
    if (!v) return null;
    let id = v.compte;
    if (id === '__nouveau') {
      id = await Fenetres.compte();
      if (!id) return null;
    }
    dernierCompte = id;
    const r = App.changer((donnees) => {
      const c = donnees.comptes.find((x) => x.id === id);
      if (lecture.format === 'csv' && c) c.importCsv = { ...colonnes };
      const res = Modele.importer(donnees, id, lecture.lignes);
      if (v.solde && lecture.solde != null) Modele.fixerSolde(donnees, id, lecture.solde, derniere || null);
      return res;
    });
    const reste = r.ajoutees - r.classees;
    notify(r.ajoutees
      ? `${r.ajoutees} opération${r.ajoutees > 1 ? 's' : ''} ajoutée${r.ajoutees > 1 ? 's' : ''}${r.doublons ? ` (${r.doublons} déjà là)` : ''}, ${r.classees} classée${r.classees > 1 ? 's' : ''} par tes règles.${reste ? ` ${reste} à classer.` : ''}`
      : `Rien de nouveau dans ${fichier.nom} : tout était déjà là.`, r.ajoutees ? 'success' : 'info', 7000,
    reste ? [{ label: 'Classer maintenant', run: () => App.aller('operations', { filtres: { categorie: 'a-classer', compte: '', mois: '', texte: '', usage: '' } }) }] : []);
    return id;
  }

  return { lancer };
})();
