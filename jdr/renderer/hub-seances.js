// Völva : la section Séances du hub. Une séance (une soirée de jeu) range ses scènes dans l'ordre
// prévu ; une scène = une carte + son état de départ (pions posés, cachés ou non, brouillard, pièces
// déjà révélées), sa musique, ses notes et ses documents. On la lance d'un clic en séance.

const VueSeances = (() => {
  let selSeance = null, selScene = null, selPion = null;
  let outil = 'main';
  let plateau = null, zone = null;

  const COULEURS = { pj: '#3b82f6', pnj: '#22c55e', monstre: '#ef4444', objet: '#eab308' };
  // Un pion à partir d'une fiche de la bibliothèque.
  function pionDe(f, x, y, n = 0) {
    return Carte.normPion({ id: Carte.id(), nom: n ? `${f.nom} ${n}` : f.nom, fiche: f.id, image: f.image || '', couleur: COULEURS[f.sorte] || '#a78bfa', x, y, taille: f.taille || 1, cache: f.sorte === 'monstre', pv: f.sorte === 'objet' ? null : f.pv, pv_max: f.sorte === 'objet' ? null : f.pv_max });
  }
  function poserFiche(scene, carte, f, x, y) {
    const n = f.sorte === 'monstre' ? Math.max(1, Math.min(20, Number(f.nombre) || 1)) : 1;
    const g = carte.grille.taille;
    const poses = [];
    for (let i = 0; i < n; i++) {
      const [px, py] = Carte.aligner(x + (i % 4) * g, y + Math.floor(i / 4) * g, carte, 1);
      poses.push(pionDe(f, px, py, n > 1 ? i + 1 : 0));
    }
    scene.pions.push(...poses);
    return poses;
  }

  function rendre(v, ctx) {
    const c = ctx.etat.camp;
    const seance = c.seances.find((s) => s.id === selSeance) || null;
    const scene = c.scenes.find((s) => s.id === selScene) || null;

    // --- Gauche : les séances et leurs scènes ---
    const liste = el('div', { className: 'liste' });
    const triees = [...c.seances].sort((a, b) => (a.etat === 'terminee') - (b.etat === 'terminee') || String(a.date || '9').localeCompare(String(b.date || '9')));
    const ligneScene = (s, dans) => el('div', { className: `ligne sous${s.id === selScene ? ' on' : ''}`, draggable: true,
      ondragstart: (ev) => ev.dataTransfer.setData('text/volva-scene', JSON.stringify({ scene: s.id, de: dans?.id || '' })),
      onclick: (ev) => { ev.stopPropagation(); selScene = s.id; selSeance = dans?.id || null; selPion = null; ctx.rafraichir(); } },
    ico(dans?.jouees.includes(s.id) ? 'pass' : 'play-circle'), el('span', { className: 'ligne-nom' }, s.nom), el('small', {}, c.cartes.find((x) => x.id === s.carte)?.nom || 'sans carte'));
    const deposer = (cible) => ({
      ondragover: (ev) => { if ([...ev.dataTransfer.types].includes('text/volva-scene')) { ev.preventDefault(); ev.currentTarget.classList.add('cible'); } },
      ondragleave: (ev) => ev.currentTarget.classList.remove('cible'),
      ondrop: (ev) => {
        ev.currentTarget.classList.remove('cible');
        const d = JSON.parse(ev.dataTransfer.getData('text/volva-scene') || '{}');
        const de = c.seances.find((s) => s.id === d.de);
        if (de === cible) return;
        if (de) { de.scenes = de.scenes.filter((x) => x !== d.scene); ctx.sauverObjet('seances', de); }
        if (cible && !cible.scenes.includes(d.scene)) { cible.scenes.push(d.scene); ctx.sauverObjet('seances', cible); }
        ctx.rafraichir();
      },
    });
    for (const s of triees) {
      liste.append(el('div', { className: `ligne${s.id === selSeance && !selScene ? ' on' : ''}`, onclick: () => { selSeance = s.id; selScene = null; ctx.rafraichir(); }, ...deposer(s) },
        ico(s.etat === 'terminee' ? 'history' : s.etat === 'en_cours' ? 'debug-start' : 'calendar'), el('span', { className: 'ligne-nom' }, s.nom), el('small', {}, s.date ? new Date(`${s.date}T12:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : '')));
      for (const id of s.scenes) { const sc = c.scenes.find((x) => x.id === id); if (sc) liste.append(ligneScene(sc, s)); }
    }
    const libres = c.scenes.filter((sc) => !c.seances.some((s) => s.scenes.includes(sc.id)));
    if (libres.length) {
      liste.append(el('div', { className: 'liste-titre', ...deposer(null) }, 'Scènes sans séance'));
      for (const sc of libres) liste.append(ligneScene(sc, null));
    }
    const nouvelleSeance = async () => {
      const n = c.seances.length + 1;
      const s = await ctx.nouvelObjet('seances', Carte.normSeance({ nom: `Séance ${n}`, date: '' }));
      selSeance = s.id; selScene = null; ctx.rafraichir();
    };
    const gauche = el('aside', { className: 'panneau liste-seances' },
      el('div', { className: 'panneau-tete' }, 'Séances', el('span', {},
        el('button', { className: 'icon-button', title: 'Nouvelle scène', onclick: (ev) => menuNouvelleScene(ev.currentTarget, ctx, seance) }, ico('add')),
        el('button', { className: 'icon-button', title: 'Nouvelle séance', onclick: () => nouvelleSeance().catch(ctx.erreur) }, ico('calendar')))),
      el('div', { className: 'defile' }, c.seances.length || c.scenes.length ? liste : el('p', { className: 'aide' }, 'Une séance = une soirée de jeu, avec ses scènes dans l\'ordre. Crée une séance, puis ajoute des scènes (une carte + ce qu\'il y a dessus).')));

    let centre;
    if (scene) centre = editeurScene(scene, ctx);
    else if (seance) centre = editeurSeance(seance, ctx);
    else {
      zone = null; plateau = null;
      centre = el('div', { className: 'vide-centre' }, ico('calendar'), el('p', {}, 'Prépare tes séances : les scènes dans l\'ordre, avec leur carte, leurs pions et leur brouillard.'),
        el('div', { className: 'ajouts' }, el('button', { className: 'button primary', onclick: () => nouvelleSeance().catch(ctx.erreur) }, ico('add'), 'Nouvelle séance')));
    }
    v.replaceChildren(gauche, ...(Array.isArray(centre) ? centre : [centre]));
  }

  function menuNouvelleScene(bouton, ctx, seance) {
    const c = ctx.etat.camp;
    ouvrirMenu(bouton, c.cartes.length
      ? [{ titre: 'Nouvelle scène sur la carte…' }, ...c.cartes.map((k) => ({ icone: 'map', libelle: k.nom, faire: () => nouvelleScene(ctx, k, seance).catch(ctx.erreur) }))]
      : [{ icone: 'map', libelle: 'Crée d\'abord une carte (section Cartes)', faire: () => ctx.aller('cartes') }]);
  }
  async function nouvelleScene(ctx, carte, seance = null) {
    const c = ctx.etat.camp;
    const cible = seance || c.seances.find((s) => s.etat !== 'terminee') || null;
    const sc = await ctx.nouvelObjet('scenes', Carte.normScene({ nom: carte ? carte.nom : 'Nouvelle scène', carte: carte?.id || '', brouillard: { actif: true, vision: true } }));
    if (cible) { cible.scenes.push(sc.id); ctx.sauverObjet('seances', cible); }
    selScene = sc.id; selSeance = cible?.id || null; selPion = null;
    ctx.aller('seances');
    return sc;
  }

  // --- Une séance : nom, date, scènes dans l'ordre, journal ---
  function editeurSeance(s, ctx) {
    zone = null; plateau = null;
    const c = ctx.etat.camp;
    const sauver = () => ctx.sauverObjet('seances', s);
    const nom = el('input', { type: 'text', className: 'titre-section-input', value: s.nom });
    nom.addEventListener('input', () => { s.nom = nom.value; sauver(); });
    nom.addEventListener('change', () => ctx.rafraichir());
    const date = el('input', { type: 'date', value: s.date });
    date.addEventListener('change', () => { s.date = date.value; sauver(); ctx.synchroAgenda?.(); ctx.rafraichir(); });
    const heure = el('input', { type: 'time', value: s.heure || '' });
    heure.addEventListener('change', () => { s.heure = heure.value; sauver(); ctx.synchroAgenda?.(); });
    const notes = el('textarea', { rows: 5, value: s.notes, placeholder: 'Ce que tu veux garder en tête pour cette soirée…' });
    notes.addEventListener('input', () => { s.notes = notes.value; sauver(); });
    const scenes = el('div', { className: 'liste scenes-seance' });
    s.scenes.forEach((id, i) => {
      const sc = c.scenes.find((x) => x.id === id);
      if (!sc) return;
      scenes.append(el('div', { className: 'ligne' }, el('b', { className: 'numero' }, String(i + 1)), ico(s.jouees.includes(id) ? 'pass' : 'play-circle'),
        el('span', { className: 'ligne-nom', onclick: () => { selScene = id; ctx.rafraichir(); } }, sc.nom),
        el('small', {}, c.cartes.find((x) => x.id === sc.carte)?.nom || ''),
        el('button', { className: 'icon-button', title: 'Monter', disabled: i === 0, onclick: () => { s.scenes.splice(i - 1, 0, ...s.scenes.splice(i, 1)); sauver(); ctx.rafraichir(); } }, ico('arrow-up')),
        el('button', { className: 'icon-button', title: 'Descendre', disabled: i === s.scenes.length - 1, onclick: () => { s.scenes.splice(i + 1, 0, ...s.scenes.splice(i, 1)); sauver(); ctx.rafraichir(); } }, ico('arrow-down')),
        el('button', { className: 'icon-button', title: 'Retirer de la séance (la scène reste)', onclick: () => { s.scenes.splice(i, 1); sauver(); ctx.rafraichir(); } }, ico('close'))));
    });
    const autres = c.scenes.filter((x) => !s.scenes.includes(x.id));
    const journal = el('div', { className: 'journal' }, ...s.journal.slice(-200).map(ligneJournal));
    return el('div', { className: 'section-page editeur-seance' },
      el('div', { className: 'section-tete' }, el('div', { className: 'section-titre' }, ico('calendar'), nom), el('span', { className: 'spacer' }),
        el('span', { className: `badge ${s.etat}` }, { prevue: 'Prévue', en_cours: 'En cours', terminee: 'Jouée' }[s.etat]),
        el('button', { className: 'button primary', onclick: () => ctx.lancerSeance(s).catch(ctx.erreur) }, ico('play'), s.etat === 'en_cours' ? 'Reprendre' : 'Lancer'),
        el('button', { className: 'button small danger', onclick: async () => {
          if (!(await Dialogs.ask('Supprimer la séance ?', `« ${s.nom} » ira dans la corbeille. Ses scènes restent (dans « Scènes sans séance »).`, [{ label: 'Annuler', value: false }, { label: 'Supprimer', value: true, primary: true, danger: true }]))) return;
          await ctx.supprimerObjet('seances', s); selSeance = null; ctx.rafraichir();
        } }, ico('trash'))),
      el('div', { className: 'rangee deux' }, ctx.champ('Date', date), ctx.champ('Heure', heure)),
      el('section', { className: 'panneau bloc-regles' }, el('div', { className: 'panneau-tete' }, 'Scènes, dans l\'ordre'),
        el('div', { className: 'bloc-corps' }, s.scenes.length ? scenes : el('p', { className: 'aide' }, 'Pas encore de scène.'),
          el('div', { className: 'ajouts' },
            el('button', { className: 'button small primary', onclick: (ev) => menuNouvelleScene(ev.currentTarget, ctx, s) }, ico('add'), 'Nouvelle scène'),
            autres.length ? el('button', { className: 'button small', onclick: (ev) => ouvrirMenu(ev.currentTarget, autres.map((x) => ({ icone: 'play-circle', libelle: x.nom, faire: () => { s.scenes.push(x.id); sauver(); ctx.rafraichir(); } }))) }, ico('add'), 'Ajouter une scène existante') : ''),
          el('p', { className: 'aide' }, 'Les scènes non jouées passent à la séance suivante quand tu termines celle-ci.'))),
      ctx.champ('Notes du MJ', notes),
      s.journal.length ? el('section', { className: 'panneau bloc-regles' }, el('div', { className: 'panneau-tete' }, `Journal (${s.journal.length})`), el('div', { className: 'bloc-corps' }, journal)) : '');
  }
  function ligneJournal(j) {
    const h = new Date(j.t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    return el('div', { className: `entree-journal ${j.sorte}` }, el('small', {}, h), j.de ? el('b', {}, j.de) : '', el('span', {}, j.texte), j.detail ? el('small', { className: 'detail' }, j.detail) : '');
  }

  // --- Une scène : la carte et ce qu'on y pose ---
  function editeurScene(scene, ctx) {
    const c = ctx.etat.camp;
    const carte = c.cartes.find((x) => x.id === scene.carte) || null;
    const sauver = () => ctx.sauverObjet('scenes', scene);
    if (!zone || zone.dataset.scene !== scene.id || zone.dataset.carte !== (carte?.id || '')) {
      zone = el('div', { className: 'zone-plateau' });
      zone.dataset.scene = scene.id;
      zone.dataset.carte = carte?.id || '';
      plateau = carte ? Plateau.creer(zone, {
        mj: true, urlMedia: ctx.urlMedia,
        rappels: {
          choisir: (id) => { selPion = id; panneau(); afficher(); },
          deplacer: (id, x, y) => { const p = scene.pions.find((q) => q.id === id); if (p) { p.x = x; p.y = y; sauver(); } },
          double: (id) => { const p = scene.pions.find((q) => q.id === id); if (p?.fiche) ctx.ouvrirElement(`fiches:${p.fiche}`); },
          menu: (id, ev) => { if (id) menuPion(id, ev); },
          trace: (t, points) => {
            if (t === 'reveler') scene.brouillard.zones.push({ id: Carte.id(), points: points.map((p) => p.map(Math.round)) });
            else if (t === 'cacher') { const [a, , b] = points; scene.brouillard.zones = scene.brouillard.zones.filter((z) => !z.points.every(([x, y]) => x >= Math.min(a[0], b[0]) && x <= Math.max(a[0], b[0]) && y >= Math.min(a[1], b[1]) && y <= Math.max(a[1], b[1]))); }
            sauver(); afficher();
          },
          ping: (x, y) => plateau.ping(x, y),
        },
      }) : null;
      if (plateau) brancherDepot(zone, () => ({ scene, carte }), ctx, () => { sauver(); afficher(); panneau(); });
    }
    function menuPion(id, ev) {
      const p = scene.pions.find((q) => q.id === id);
      if (!p) return;
      ouvrirMenu({ x: ev.clientX, y: ev.clientY }, [
        { icone: p.cache ? 'eye' : 'eye-closed', libelle: p.cache ? 'Montrer aux joueurs' : 'Cacher aux joueurs', faire: () => { p.cache = !p.cache; sauver(); afficher(); panneau(); } },
        { icone: 'layers', libelle: 'Calque…', faire: () => ouvrirMenu({ x: ev.clientX, y: ev.clientY }, Carte.menuCalque(carte, p.calque, (k) => { p.calque = k; sauver(); afficher(); })) },
        { icone: 'copy', libelle: 'Dupliquer', faire: () => { scene.pions.push({ ...structuredClone(p), id: Carte.id(), x: p.x + carte.grille.taille }); sauver(); afficher(); } },
        '-',
        { icone: 'trash', libelle: 'Retirer de la scène', danger: true, faire: () => { scene.pions.splice(scene.pions.indexOf(p), 1); selPion = null; sauver(); afficher(); panneau(); } },
      ]);
    }
    function afficher() {
      if (!plateau) return;
      const zones = Carte.zonesVisibles(scene, carte, []);
      plateau.afficher({ carte, pions: scene.pions, brouillard: zones === null ? null : { zones }, pieces: carte.pieces, revelees: scene.brouillard.revele, selection: selPion ? [selPion] : [] });
    }
    plateau?.outil(outil);
    afficher();

    const barre = el('div', { className: 'barre-outils' },
      ...[['main', 'move', 'Déplacer les pions et la vue'], ['reveler', 'eye', 'Révéler une zone (glisser un rectangle)'], ['cacher', 'eye-closed', 'Recacher les zones révélées dans un rectangle']].map(([id, i, t]) => el('button', { className: `icon-button${outil === id ? ' on' : ''}`, title: t, onclick: () => { outil = id; ctx.rafraichir(); } }, ico(i))),
      el('span', { className: 'sep' }),
      el('button', { className: 'icon-button', title: 'Tout voir', onclick: () => plateau?.centrer() }, ico('screen-full')));

    // --- Panneau de droite ---
    const droit = el('aside', { className: 'panneau detail-carte' });
    function panneau() {
      const corps = el('div', { className: 'defile detail-corps' });
      const p = selPion ? scene.pions.find((q) => q.id === selPion) : null;
      if (p) {
        const t = (cle, props = {}) => { const i = el('input', { type: props.type || 'text', value: p[cle] ?? '', ...props }); i.addEventListener('input', () => { p[cle] = props.type === 'number' ? (i.value === '' ? null : Number(i.value)) : i.value; sauver(); afficher(); }); return i; };
        const cache = el('input', { type: 'checkbox', checked: p.cache });
        cache.addEventListener('change', () => { p.cache = cache.checked; sauver(); afficher(); });
        const coul = el('input', { type: 'color', value: p.couleur });
        coul.addEventListener('input', () => { p.couleur = coul.value; sauver(); afficher(); });
        const f = c.fiches.find((x) => x.id === p.fiche);
        corps.append(el('div', { className: 'sous-titre' }, 'Pion'),
          ctx.champ('Nom', t('nom')),
          el('div', { className: 'rangee quatre' }, ctx.champ('PV', t('pv', { type: 'number' })), ctx.champ('PV max', t('pv_max', { type: 'number' })), ctx.champ('Taille (cases)', t('taille', { type: 'number', min: 0.5, max: 8, step: 0.5 })), ctx.champ('Couleur', coul)),
          el('label', { className: 'champ case' }, cache, el('span', {}, 'Caché aux joueurs au départ')),
          f ? el('button', { className: 'button small', onclick: () => ctx.ouvrirElement(`fiches:${f.id}`) }, ico('person'), `Fiche : ${f.nom}`) : el('p', { className: 'aide' }, 'Pion sans fiche.'),
          el('div', { className: 'ajouts' },
            el('button', { className: 'button small', onclick: () => { selPion = null; panneau(); afficher(); } }, ico('arrow-left'), 'Retour à la scène'),
            el('button', { className: 'button small danger', onclick: () => { scene.pions.splice(scene.pions.indexOf(p), 1); selPion = null; sauver(); afficher(); panneau(); } }, ico('trash'), 'Retirer')));
      } else {
        const nom = el('input', { type: 'text', value: scene.nom });
        nom.addEventListener('input', () => { scene.nom = nom.value; sauver(); });
        nom.addEventListener('change', () => ctx.rafraichir());
        const choixCarte = el('select', {}, el('option', { value: '', textContent: '(aucune)' }), ...c.cartes.map((k) => el('option', { value: k.id, textContent: k.nom, selected: k.id === scene.carte })));
        choixCarte.addEventListener('change', () => { scene.carte = choixCarte.value; sauver(); ctx.rafraichir(); });
        const musiques = c.medias.filter((m) => Biblio.sorteMedia(m.fichier) === 'musique');
        const musique = el('select', {}, el('option', { value: '', textContent: '(aucune)' }), ...musiques.map((m) => el('option', { value: m.fichier, textContent: Biblio.nomMedia(m), selected: m.fichier === scene.musique })));
        musique.addEventListener('change', () => { scene.musique = musique.value; sauver(); });
        const brouillard = el('input', { type: 'checkbox', checked: scene.brouillard.actif });
        brouillard.addEventListener('change', () => { scene.brouillard.actif = brouillard.checked; sauver(); afficher(); });
        const vision = el('input', { type: 'checkbox', checked: scene.brouillard.vision });
        vision.addEventListener('change', () => { scene.brouillard.vision = vision.checked; sauver(); afficher(); });
        const intensite = el('input', { type: 'range', min: 30, max: 100, step: 5, value: Math.round(scene.brouillard.intensite * 100), title: `${Math.round(scene.brouillard.intensite * 100)} %` });
        intensite.addEventListener('input', () => { scene.brouillard.intensite = Number(intensite.value) / 100; intensite.title = `${intensite.value} %`; intensite.nextSibling.textContent = `${intensite.value} %`; sauver(); });
        const resume = el('textarea', { rows: 3, value: scene.resume, placeholder: 'Ce qui se passe ici, en deux lignes…' });
        resume.addEventListener('input', () => { scene.resume = resume.value; sauver(); });
        const pieces = carte ? carte.pieces.map((pc) => {
          const k = el('input', { type: 'checkbox', checked: scene.brouillard.revele.includes(pc.id) });
          k.addEventListener('change', () => { scene.brouillard.revele = k.checked ? [...scene.brouillard.revele, pc.id] : scene.brouillard.revele.filter((x) => x !== pc.id); sauver(); afficher(); });
          return el('label', { className: 'champ case' }, k, el('span', {}, pc.nom));
        }) : [];
        const lies = (cle, items, icone) => el('div', { className: 'puces' }, ...items.map(([id, l]) => el('button', { className: `puce${scene[cle].includes(id) ? ' on' : ''}`, onclick: () => { scene[cle] = scene[cle].includes(id) ? scene[cle].filter((x) => x !== id) : [...scene[cle], id]; sauver(); panneau(); } }, ico(icone), l)));
        const fiches = c.fiches.filter((f) => f.sorte !== 'objet');
        corps.append(
          ctx.champ('Nom', nom), ctx.champ('Carte', choixCarte), ctx.champ('En bref', resume),
          el('div', { className: 'sous-titre' }, 'Brouillard'),
          el('label', { className: 'champ case' }, brouillard, el('span', {}, 'Brouillard sur la carte (les joueurs ne voient que ce qui est révélé)')),
          el('label', { className: 'champ case' }, vision, el('span', {}, 'Vision des pions : chaque PJ voit autour de lui, arrêté par les murs')),
          el('div', { className: 'champ' }, el('span', { className: 'champ-nom' }, 'Intensité (côté joueurs)'), el('div', { className: 'rangee curseur-intensite' }, intensite, el('span', {}, `${Math.round(scene.brouillard.intensite * 100)} %`))),
          pieces.length ? el('div', { className: 'champ' }, el('span', { className: 'champ-nom' }, 'Pièces révélées au départ'), ...pieces) : '',
          el('div', { className: 'sous-titre' }, `Pions (${scene.pions.length})`),
          el('p', { className: 'aide' }, 'Glisse une fiche sur la carte, ou :'),
          el('div', { className: 'fiches-glissables' }, ...fiches.map((f) => el('div', { className: 'fiche-glissable', draggable: true, title: 'Glisser sur la carte', ondragstart: (ev) => ev.dataTransfer.setData('text/volva-element', `fiches:${f.id}`),
            onclick: () => { if (!carte) return; poserFiche(scene, carte, f, carte.largeur / 2, carte.hauteur / 2); sauver(); afficher(); panneau(); } },
          el('i', { className: `codicon codicon-${Biblio.SORTES[f.sorte].icone}`, style: `color:${Biblio.SORTES[f.sorte].couleur}` }), f.nom))),
          el('div', { className: 'sous-titre' }, 'Ambiance et documents'),
          ctx.champ('Musique au lancement', musique),
          ctx.champ('Notes liées', lies('notes', c.notes.map((n) => [n.id, n.nom]), 'note')),
          ctx.champ('Documents à montrer', lies('documents', c.medias.filter((m) => ['image', 'video', 'document'].includes(Biblio.sorteMedia(m.fichier))).map((m) => [m.fichier, Biblio.nomMedia(m)]), 'file-media')));
      }
      const pied = el('div', { className: 'detail-pied' },
        el('button', { className: 'button small', onclick: async () => { const copie = await ctx.nouvelObjet('scenes', { ...structuredClone(scene), id: undefined, nom: `${scene.nom} (suite)` }); const s = c.seances.find((x) => x.scenes.includes(scene.id)); if (s) { s.scenes.splice(s.scenes.indexOf(scene.id) + 1, 0, copie.id); ctx.sauverObjet('seances', s); } selScene = copie.id; ctx.rafraichir(); } }, ico('copy'), 'Dupliquer'),
        el('span', { className: 'spacer' }),
        el('button', { className: 'button small danger', onclick: async () => {
          if (!(await Dialogs.ask('Supprimer la scène ?', `« ${scene.nom} » ira dans la corbeille. La carte reste.`, [{ label: 'Annuler', value: false }, { label: 'Supprimer', value: true, primary: true, danger: true }]))) return;
          for (const s of c.seances) if (s.scenes.includes(scene.id)) { s.scenes = s.scenes.filter((x) => x !== scene.id); ctx.sauverObjet('seances', s); }
          await ctx.supprimerObjet('scenes', scene); selScene = null; ctx.rafraichir();
        } }, ico('trash'), 'Supprimer'));
      droit.replaceChildren(el('div', { className: 'detail-tete' }, ico('play-circle'), el('span', { className: 'detail-titre' }, scene.nom), el('span', { className: 'detail-sorte' }, 'Scène')), corps, pied);
    }
    panneau();
    const seance = c.seances.find((s) => s.scenes.includes(scene.id));
    const centre = el('div', { className: 'centre-plateau' },
      barre,
      carte ? zone : el('div', { className: 'vide-centre' }, ico('map'), el('p', {}, 'Choisis une carte pour cette scène (à droite).')),
      el('div', { className: 'aide-outil' }, seance ? `Séance : ${seance.nom}` : 'Scène sans séance', ' · Clic droit sur un pion : cacher, calque, dupliquer'));
    return [centre, droit];
  }

  // Glisser une fiche (ou une image) de la bibliothèque sur la carte : un pion (ou un décor).
  function brancherDepot(zone, courant, ctx, apres) {
    zone.addEventListener('dragover', (ev) => { if ([...ev.dataTransfer.types].includes('text/volva-element')) { ev.preventDefault(); zone.classList.add('cible'); } });
    zone.addEventListener('dragleave', () => zone.classList.remove('cible'));
    zone.addEventListener('drop', (ev) => {
      zone.classList.remove('cible');
      const cle = ev.dataTransfer.getData('text/volva-element');
      if (!cle || !plateau) return;
      ev.preventDefault();
      const { scene, carte } = courant();
      const [x, y] = plateau.depuisEcran(ev.clientX, ev.clientY);
      const [g, id] = [cle.split(':')[0], cle.slice(cle.indexOf(':') + 1)];
      const f = g === 'fiches' ? ctx.etat.camp.fiches.find((q) => q.id === id) : null;
      if (f) { const p = poserFiche(scene, carte, f, x, y); selPion = p[0]?.id || null; apres(); }
    });
  }

  return { rendre, nouvelleScene, pionDe, poserFiche, ligneJournal, set selScene(v) { selScene = v; }, set selSeance(v) { selSeance = v; } };
})();
