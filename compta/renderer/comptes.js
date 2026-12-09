// Les comptes : une carte par compte (solde, usage, dernières opérations), modifier, importer, supprimer.

const Comptes = (() => {
  function afficher(racine) {
    const d = App.d;
    racine.textContent = '';
    const total = d.comptes.reduce((s, c) => s + Modele.soldeCompte(d, c.id), 0);
    racine.append(el('div', { className: 'entete' }, el('h1', {}, 'Comptes'), el('span', { className: 'spacer' }),
      el('span', { style: 'color:var(--muted)' }, `Total : `, el('b', { style: 'color:var(--text-strong)' }, Modele.euros(total)))));
    const grille = el('div', { className: 'cartes-comptes' });
    for (const c of d.comptes) {
      const ops = d.operations.filter((o) => o.compte === c.id);
      const derniere = ops.reduce((m, o) => (o.date > m ? o.date : m), '');
      const s = Modele.soldeCompte(d, c.id);
      const type = Fenetres.TYPES_COMPTE.find(([id]) => id === c.type)?.[1] || 'Compte';
      grille.append(el('div', { className: 'plaque carte-compte', style: `--c:${c.couleur || 'var(--accent)'}` },
        el('div', { className: 'haut' }, el('b', {}, c.nom), el('span', { className: `chip ${c.usage}` }, c.usage === 'pro' ? 'Pro' : 'Perso'),
          el('button', { className: 'icon-button', title: 'Supprimer ce compte', onclick: () => Fenetres.supprimerCompte(c.id) }, ico('trash'))),
        el('div', { className: `solde${s < 0 ? ' negatif' : ''}` }, Modele.euros(s)),
        el('div', { className: 'infos' }, [type, c.banque].filter(Boolean).join(' · '), el('br'),
          ops.length ? `${ops.length} opération${ops.length > 1 ? 's' : ''}, la dernière le ${Modele.dateCourte(derniere)}` : 'Pas encore d\'opération'),
        el('div', { className: 'boutons' },
          el('button', { className: 'button small', onclick: () => Import.lancer(c.id) }, ico('cloud-upload'), ' Importer'),
          el('button', { className: 'button small', onclick: () => App.aller('operations', { filtres: { compte: c.id, categorie: '', mois: '', texte: '', usage: '' } }) }, ico('list-flat'), ' Opérations'),
          el('button', { className: 'button small', onclick: () => Fenetres.compte(c.id) }, ico('edit'), ' Modifier'))));
    }
    grille.append(el('button', { className: 'carte-nouveau', onclick: () => Fenetres.compte() }, ico('add'), 'Nouveau compte'));
    racine.append(grille);
    if (!d.comptes.some((c) => c.usage === 'pro')) {
      racine.append(el('p', { className: 'aide', style: 'margin-top:14px' }, 'Pas de compte pro pour l\'instant : classe tes opérations pro (paiements des clients, Urssaf, serveurs…) dans les catégories pro, ou passe-les en « Pro » dans la liste. Le jour où tu ouvres un compte pro, ajoute-le ici.'));
    }
  }

  return { afficher };
})();
