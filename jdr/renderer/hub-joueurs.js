// Völva : la section Joueurs. L'équipe (joueurs, personnages, présence), le lien à donner aux joueurs, qui joue quel personnage, les demandes
// à accepter, et les personnages proposés par les joueurs (à valider).

const VueJoueurs = (() => {
  function rendre(v, ctx) {
    v.replaceChildren(el('div', { className: 'section-page' },
      el('div', { className: 'section-tete' }, el('div', { className: 'section-titre' }, ico('organization'), el('span', { className: 'titre-section' }, 'Équipe et joueurs'))),
      equipe(ctx), contenu(ctx)));
  }

  // --- L'équipe : chaque joueur, ses personnages (l'actuel et les anciens), sa présence, tes notes ---
  function equipe(ctx) {
    const c = ctx.etat.camp;
    const S = Seance.S;
    const r = S.reseau || { clients: [] };
    const eq = c.meta.equipe || (c.meta.equipe = []);
    const sauver = () => ctx.api.ecrireMeta(c.meta).catch(ctx.erreur);
    const pjs = c.fiches.filter((f) => f.sorte === 'pj');
    const fiche = (id) => c.fiches.find((f) => f.id === id) || null;
    const jouees = c.seances.filter((s) => s.etat !== 'prevue').sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.maj - b.maj);
    const inviter = async () => {
      const v = await Dialogs.form({ title: 'Inviter quelqu\'un', okLabel: 'Ajouter à l\'équipe', fields: [
        { key: 'compte', label: 'Son identifiant « Mes parties » (il entrera sans que tu l\'acceptes)', value: '' },
        { key: 'nom', label: 'Ou son prénom (celui qu\'il tapera en arrivant)', value: '' },
        { key: 'fiche', label: 'Son personnage', type: 'select', value: '', choices: [['', '(il le créera)'], ...pjs.map((f) => [f.id, f.nom])] },
      ] });
      const compte = String(v?.compte || '').trim().toLowerCase().replace(/^@/, '');
      if (!v || (!v.nom.trim() && !compte)) return;
      if (compte && !/^[a-z0-9][a-z0-9._-]{2,31}$/.test(compte)) { notify('Identifiant : 3 à 32 lettres minuscules, chiffres, point, tiret.', 'error'); return; }
      if (compte && eq.some((x) => x.compte === compte)) { notify(`@${compte} est déjà dans l'équipe.`, 'info'); return; }
      v.nom = v.nom.trim() || compte;
      eq.push({ joueur: '', nom: v.nom.trim().slice(0, 24), ...(compte ? { compte } : {}), invite: true, fiche: v.fiche || '', fiches: v.fiche ? [v.fiche] : [], seances: [], depuis: Date.now(), vu: 0, note: '' });
      sauver(); ctx.rafraichir();
      const lien = r.relais || r.liens?.[0];
      if (lien) { await ctx.api.copier(lien); notify(`${v.nom.trim()} est dans l'équipe. Lien copié : envoie-le lui.`, 'success', 5000); }
      else notify(`${v.nom.trim()} est dans l'équipe. Ouvre l'accueil pour avoir le lien à lui envoyer.`, 'info', 5000);
    };
    // Völva 0.12 : ses succès débloqués dans la campagne.
    const succes = (x) => {
      const l = x.joueur ? Succes.pourJoueur(c.stats, x.joueur).filter((u) => u.obtenu) : [];
      return l.length ? el('div', { className: 'equipe-succes' }, ...l.map((u) => el('i', { className: `codicon codicon-${u.icone}`, title: `${u.nom} : ${u.texte}` })), el('small', {}, `${l.length}/${Succes.LISTE.length} succès`)) : '';
    };
    const carte = (x) => {
      const en = r.clients.find((k) => k.joueur && k.joueur === x.joueur);
      const actuel = fiche(en?.fiche || x.fiche);
      const anciens = x.fiches.filter((id) => id !== actuel?.id).map(fiche).filter(Boolean);
      const choix = el('select', {}, el('option', { value: '', textContent: '(sans personnage)' }), ...pjs.map((f) => el('option', { value: f.id, textContent: f.nom, selected: f.id === actuel?.id })));
      choix.addEventListener('change', () => {
        x.fiche = choix.value;
        if (choix.value && !x.fiches.includes(choix.value)) x.fiches.push(choix.value);
        sauver();
        // L'état de la séance n'arrive qu'un peu après : on le met à jour ici pour que la carte suive tout de suite.
        if (en) { en.fiche = choix.value; ctx.api.seanceAttribuer(en.id, choix.value).catch(ctx.erreur); }
        ctx.rafraichir();
      });
      const note = el('textarea', { rows: 2, value: x.note || '', placeholder: 'Tes notes : disponibilités, préférences, ce qu\'il aime dans le jeu…' });
      note.addEventListener('change', () => { x.note = note.value.slice(0, 2000); sauver(); });
      const venu = jouees.filter((s) => x.seances.includes(s.id)).length;
      const statut = en?.connecte ? 'en ligne' : x.invite && !x.joueur ? 'invité, pas encore venu' : x.vu ? `vu le ${dateCourte(x.vu)}` : '';
      return el('div', { className: 'carte-equipe' },
        el('div', { className: 'equipe-tete' },
          x.avatar ? el('img', { className: 'avatar-compte', src: x.avatar, alt: '' }) : actuel?.image ? el('img', { src: ctx.urlMedia(actuel.image), alt: '' }) : el('span', { className: 'pastille grande' }, (x.nom || '?')[0].toUpperCase()),
          el('div', { className: 'equipe-nom' }, el('b', {}, x.nom, x.compte ? el('span', { className: 'compte-joueur', title: 'Son compte « Mes parties »' }, `@${x.compte}`) : ''), el('small', { className: en?.connecte ? 'en-ligne' : '' }, statut)),
          el('button', { className: 'icon-button', title: 'Retirer de l\'équipe', onclick: async () => {
            if (!(await Dialogs.ask(`Retirer ${x.nom} de l'équipe ?`, 'Ses personnages et ses tableaux restent dans la campagne. S\'il revient, il réapparaît ici.', [{ label: 'Annuler', value: false }, { label: 'Retirer', value: true, primary: true, danger: true }]))) return;
            eq.splice(eq.indexOf(x), 1); sauver(); ctx.rafraichir();
          } }, ico('close'))),
        ctx.champ('Personnage', choix),
        anciens.length ? el('div', { className: 'equipe-anciens' }, el('small', {}, 'Avant : '), ...anciens.map((f) => el('button', { className: 'puce', title: 'Ouvrir la fiche', onclick: () => ctx.ouvrirElement(`fiches:${f.id}`) }, f.nom))) : '',
        jouees.length ? el('div', { className: 'equipe-presence', title: jouees.map((s) => `${s.nom} : ${x.seances.includes(s.id) ? 'présent' : 'absent'}`).join('\n') },
          ...jouees.slice(-16).map((s) => el('span', { className: `pt${x.seances.includes(s.id) ? ' on' : ''}` })),
          el('small', {}, `${venu} séance${venu > 1 ? 's' : ''} sur ${jouees.length}`)) : '',
        succes(x),
        note);
    };
    return el('section', { className: 'panneau bloc-regles bloc-equipe' },
      el('div', { className: 'panneau-tete' }, 'L\'équipe', el('span', { className: 'spacer' }), el('button', { className: 'button small', onclick: () => inviter().catch(ctx.erreur) }, ico('person-add'), 'Inviter')),
      el('div', { className: 'bloc-corps' }, eq.length
        ? el('div', { className: 'grille-equipe' }, ...eq.map(carte))
        : el('p', { className: 'aide' }, 'Les joueurs entrent dans l\'équipe à leur première connexion. Tu peux aussi les inviter à l\'avance.')));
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
        r.relais ? el('div', { className: 'lien-joueurs' }, ico('globe'), el('code', { title: r.relais }, r.relais), el('button', { className: 'button small primary', onclick: () => copier(r.relais) }, ico('copy'), 'Copier')) : '',
        ...r.liens.map((l) => el('div', { className: 'lien-joueurs' }, ico('home'), el('code', { title: l }, l), el('button', { className: 'button small', onclick: () => copier(l) }, ico('copy'), 'Copier'), el('small', {}, 'même réseau (maison)'))),
        el('div', { className: 'ajouts' },
          !r.relais ? el('button', { className: 'button small primary', onclick: () => Seance.ouvrirRelais().catch(ctx.erreur) }, ico('globe'), 'Ouvrir le lien Internet (relais)') : '',
          !Seance.enCours ? el('button', { className: 'button small', onclick: async () => { await Seance.fermerServeur(); ctx.rafraichir(); } }, ico('debug-stop'), 'Fermer l\'accueil') : ''),
      ]
      : [
        el('p', { className: 'aide' }, 'Ouvre l\'accueil pour que tes joueurs se connectent avant la séance (voir leur fiche, créer leur personnage). « Lancer » une séance l\'ouvre aussi.'),
        el('button', { className: 'button primary', onclick: async () => { try { await Seance.ouvrirServeur(); ctx.rafraichir(); } catch (err) { ctx.erreur(err); } } }, ico('broadcast'), 'Ouvrir l\'accueil des joueurs'),
      ];

    // --- Demandes ---
    const demandes = r.attente.map((a) => el('div', { className: 'ligne' }, a.avatar ? el('img', { className: 'avatar-mini', src: a.avatar, alt: '' }) : ico('bell'), el('span', { className: 'ligne-nom' }, `${a.nom} demande à rejoindre`), a.compte ? el('span', { className: 'compte-joueur' }, `@${a.compte}`) : '', el('small', {}, a.ip),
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

    // --- Entre deux séances (Völva 0.8) : la copie de chaque joueur au coffre du relais ---
    const depot = c.meta.coffreDepot ? new Date(c.meta.coffreDepot).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
    const entreDeux = [
      el('p', { className: 'aide' }, 'Hors séance, chaque joueur rouvre le même lien et retrouve sa fiche et ses tableaux (une copie chiffrée, déposée sur ton relais à la fin de chaque séance). Ce qu\'il y change t\'arrive à la prochaine ouverture du lien.'),
      S.coffre
        ? el('div', { className: 'ajouts' },
          el('button', { className: 'button small primary', onclick: () => Seance.deposerCopies().then(() => ctx.rafraichir()).catch(ctx.erreur) }, ico('cloud-upload'), 'Déposer les copies maintenant'),
          el('button', { className: 'button small', onclick: () => Seance.releverHors().then((b) => { if (!b.length) notify('Aucun changement fait hors séance.', 'info'); }).catch(ctx.erreur) }, ico('cloud-download'), 'Relever les changements'),
          depot ? el('small', { className: 'pousse-droite' }, `Dernier dépôt : ${depot}`) : '')
        : el('small', { className: 'aide' }, 'Ouvre le lien Internet (relais) pour t\'en servir.'),
    ];

    return el('div', { className: 'page-joueurs' },
      bloc('Accueil des joueurs', ...accueil),
      bloc('Entre deux séances', ...entreDeux),
      demandes.length ? bloc('Demandes', ...demandes) : '',
      S.ouvert ? bloc('Joueurs là', presents.length ? el('div', { className: 'liste' }, ...presents) : el('p', { className: 'aide' }, 'Personne pour l\'instant. Une fiche PJ dont le champ « Joueur » porte son prénom lui est donnée tout seul.')) : '',
      props.length ? bloc('Personnages proposés', ...props) : '',
      connus.length ? bloc('Joueurs connus de la campagne', el('p', { className: 'aide' }, 'Acceptés une fois, ils reviennent sans rien demander (même lien, même navigateur).'), el('div', { className: 'liste' }, ...connus)) : '');
  }

  return { rendre, contenu };
})();
