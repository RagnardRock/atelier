// Völva : la section Joueurs. Le lien à donner aux joueurs, qui joue quel personnage, les demandes
// à accepter, et les personnages proposés par les joueurs (à valider).

const VueJoueurs = (() => {
  function rendre(v, ctx) {
    v.replaceChildren(el('div', { className: 'section-page' },
      el('div', { className: 'section-tete' }, el('div', { className: 'section-titre' }, ico('organization'), el('span', { className: 'titre-section' }, 'Joueurs'))),
      contenu(ctx)));
  }

  function contenu(ctx) {
    const c = ctx.etat.camp;
    const S = Seance.S;
    const r = S.reseau || { clients: [], attente: [], connus: [], liens: [], relais: '' };
    const api = ctx.api;
    const copier = async (t) => { await api.copier(t); notify('Lien copié : envoie-le à tes joueurs (Discord…).', 'success', 3000); };
    const ficheNom = (id) => c.fiches.find((f) => f.id === id)?.nom || '';
    const pjs = c.fiches.filter((f) => f.sorte === 'pj');
    const bloc = (titre, ...contenu) => el('section', { className: 'panneau bloc-regles' }, el('div', { className: 'panneau-tete' }, titre), el('div', { className: 'bloc-corps' }, ...contenu));

    // --- L'accueil des joueurs (le serveur) ---
    const accueil = S.ouvert
      ? [
        el('p', { className: 'aide' }, Seance.enCours ? 'La séance est en cours.' : 'L\'accueil est ouvert : les joueurs peuvent se connecter, voir leur fiche ou créer leur personnage.'),
        r.relais ? el('div', { className: 'lien-joueurs' }, ico('globe'), el('code', {}, r.relais), el('button', { className: 'button small primary', onclick: () => copier(r.relais) }, ico('copy'), 'Copier')) : '',
        ...r.liens.map((l) => el('div', { className: 'lien-joueurs' }, ico('home'), el('code', {}, l), el('button', { className: 'button small', onclick: () => copier(l) }, ico('copy'), 'Copier'), el('small', {}, 'même réseau (maison)'))),
        el('div', { className: 'ajouts' },
          !r.relais ? el('button', { className: 'button small primary', onclick: () => Seance.ouvrirRelais().catch(ctx.erreur) }, ico('globe'), 'Ouvrir le lien Internet (relais)') : '',
          !Seance.enCours ? el('button', { className: 'button small', onclick: async () => { await Seance.fermerServeur(); ctx.rafraichir(); } }, ico('debug-stop'), 'Fermer l\'accueil') : ''),
      ]
      : [
        el('p', { className: 'aide' }, 'Ouvre l\'accueil pour que tes joueurs se connectent avant la séance (voir leur fiche, créer leur personnage). « Lancer » une séance l\'ouvre aussi.'),
        el('button', { className: 'button primary', onclick: async () => { try { await Seance.ouvrirServeur(); ctx.rafraichir(); } catch (err) { ctx.erreur(err); } } }, ico('broadcast'), 'Ouvrir l\'accueil des joueurs'),
      ];

    // --- Demandes ---
    const demandes = r.attente.map((a) => el('div', { className: 'ligne' }, ico('bell'), el('span', { className: 'ligne-nom' }, `${a.nom} demande à rejoindre`), el('small', {}, a.ip),
      el('button', { className: 'button small primary', onclick: () => Seance.accepter(a).catch(ctx.erreur) }, 'Accepter'),
      el('button', { className: 'button small', onclick: () => api.seanceAccepter(a.id, false).catch(ctx.erreur) }, 'Refuser')));

    // --- Joueurs là ---
    const presents = r.clients.map((x) => {
      const choix = el('select', {}, el('option', { value: '', textContent: '(aucune fiche)' }), ...pjs.map((f) => el('option', { value: f.id, textContent: f.nom, selected: f.id === x.fiche })));
      choix.addEventListener('change', () => api.seanceAttribuer(x.id, choix.value).catch(ctx.erreur));
      return el('div', { className: 'ligne' }, el('span', { className: `point${x.connecte ? ' en-ligne' : ''}` }), el('span', { className: 'ligne-nom' }, x.nom), el('small', {}, x.connecte ? 'connecté' : 'parti'), choix);
    });

    // --- Personnages proposés ---
    const props = (c.meta.propositions || []).map((p) => el('div', { className: 'proposition' },
      el('div', {}, el('b', {}, p.fiche.nom), el('small', {}, ` · proposé par ${p.nom}${p.fiche.classe ? ` · ${p.fiche.classe} ${p.fiche.niveau}` : ''}`)),
      el('div', { className: 'mini-valeurs' }, ...c.regles.caracs.map((k) => el('span', {}, `${k.court} ${p.fiche.carac?.[k.cle] ?? '?'}`)), el('span', {}, `PV ${p.fiche.pv_max}`), el('span', {}, `CA ${p.fiche.ca}`)),
      p.fiche.notes ? el('p', { className: 'aide' }, p.fiche.notes) : '',
      el('div', { className: 'ajouts' },
        el('button', { className: 'button small primary', onclick: () => Seance.validerProposition(p, true).catch(ctx.erreur) }, ico('check'), 'Valider (fiche créée)'),
        el('button', { className: 'button small', onclick: () => Seance.validerProposition(p, false).catch(ctx.erreur) }, ico('close'), 'Refuser'))));

    // --- Joueurs connus (ils reviennent sans demander) ---
    const connus = (r.connus || []).map((x) => el('div', { className: 'ligne' }, ico('person'), el('span', { className: 'ligne-nom' }, x.nom), el('small', {}, ficheNom(x.fiche) || 'sans fiche'),
      el('button', { className: 'button small', title: 'Il devra redemander à rejoindre', onclick: () => api.seanceOublier(x.jeton).catch(ctx.erreur) }, 'Oublier')));

    return el('div', { className: 'page-joueurs' },
      bloc('Accueil des joueurs', ...accueil),
      demandes.length ? bloc('Demandes', ...demandes) : '',
      S.ouvert ? bloc('Joueurs là', presents.length ? el('div', { className: 'liste' }, ...presents) : el('p', { className: 'aide' }, 'Personne pour l\'instant. Une fiche PJ dont le champ « Joueur » porte son prénom lui est donnée tout seul.')) : '',
      props.length ? bloc('Personnages proposés', ...props) : '',
      connus.length ? bloc('Joueurs connus de la campagne', el('p', { className: 'aide' }, 'Acceptés une fois, ils reviennent sans rien demander (même lien, même navigateur).'), el('div', { className: 'liste' }, ...connus)) : '');
  }

  return { rendre, contenu };
})();
