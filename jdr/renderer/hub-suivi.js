// Völva 0.8 : la section Suivi du hub. Les quêtes et les pistes (avec leurs objectifs), les factions et ce
// qu'elles pensent du groupe, le calendrier du monde (la date du jour, les événements à venir). Chaque chose
// est « MJ » ou « visible des joueurs » : ils la voient dans l'onglet Campagne de leur page.

const VueSuivi = (() => {
  const ouvertes = new Set(); // les quêtes dépliées
  let voirFinies = false;
  const COULEUR_ETAT = { cours: '#a78bfa', piste: '#fbbf24', finie: '#4ade80', echec: '#f87171' };
  const COULEUR_ATTITUDE = { '-2': '#f87171', '-1': '#fb923c', 0: '#a1a1aa', 1: '#4ade80', 2: '#38bdf8' };

  function rendre(v, ctx) {
    const c = ctx.etat.camp;
    const s = c.suivi;
    const cal = s.calendrier;
    const sauver = (tout = false) => { ctx.sauverFichier('suivi'); Seance.suiviChange?.(); if (tout) ctx.rafraichir(); };
    const oeil = (x, apres) => el('button', { className: `icon-button${x.visible === 'tous' ? ' on' : ''}`, title: x.visible === 'tous' ? 'Visible des joueurs (cliquer : MJ seulement)' : 'MJ seulement (cliquer : la montrer aux joueurs)', onclick: () => { x.visible = x.visible === 'tous' ? 'mj' : 'tous'; sauver(true); apres?.(); } }, ico(x.visible === 'tous' ? 'eye' : 'eye-closed'));
    const champ = (x, cle, props = {}) => {
      const i = el(props.rows ? 'textarea' : 'input', { value: x[cle], ...props });
      i.addEventListener('change', () => { x[cle] = i.value; if (x.maj !== undefined) x.maj = Date.now(); sauver(); });
      return i;
    };
    const uid = (liste, nom) => Biblio.uid(nom, new Set(liste.map((x) => x.id)));

    // --- Les quêtes ---
    const nouvelleQuete = (etatQ) => {
      const q = Suivi.norm({ quetes: [{ nom: etatQ === 'piste' ? 'Nouvelle piste' : 'Nouvelle quête', etat: etatQ }] }).quetes[0];
      q.id = uid(s.quetes, q.nom); q.maj = Date.now();
      s.quetes.unshift(q);
      ouvertes.add(q.id);
      sauver(true);
      setTimeout(() => { const i = $(`[data-quete="${q.id}"] .nom-quete`); i?.focus(); i?.select(); }, 30);
    };
    function carteQuete(q) {
      const ouverte = ouvertes.has(q.id);
      const faits = q.objectifs.filter((o) => o.fait).length;
      const etatQ = el('select', { className: 'etat-quete', title: 'Où en est-elle ?', style: `--etat:${COULEUR_ETAT[q.etat]}` }, ...Suivi.ETATS.map(([k, n]) => el('option', { value: k, selected: k === q.etat }, n)));
      etatQ.addEventListener('change', () => { q.etat = etatQ.value; q.maj = Date.now(); sauver(true); });
      const nom = champ(q, 'nom', { className: 'nom-quete', maxLength: 100 });
      const tete = el('div', { className: 'quete-tete' },
        el('button', { className: 'icon-button', title: ouverte ? 'Replier' : 'Déplier', onclick: () => { if (ouverte) ouvertes.delete(q.id); else ouvertes.add(q.id); ctx.rafraichir(); } }, ico(ouverte ? 'chevron-down' : 'chevron-right')),
        etatQ, nom,
        q.objectifs.length ? el('small', { className: 'progres', title: 'Objectifs atteints' }, `${faits}/${q.objectifs.length}`) : '',
        oeil(q),
        el('button', { className: 'icon-button', title: 'Supprimer', onclick: async () => {
          if (!await Dialogs.ask(`Supprimer « ${q.nom} » ?`, 'Elle disparaît du suivi (et de la page des joueurs).', [{ label: 'Garder', value: false }, { label: 'Supprimer', value: true, primary: true }])) return;
          s.quetes.splice(s.quetes.indexOf(q), 1); sauver(true);
        } }, ico('trash')));
      if (!ouverte) return el('div', { className: `carte-quete etat-${q.etat}`, dataset: { quete: q.id } }, tete);
      const objectifs = el('div', { className: 'objectifs' }, ...q.objectifs.map((o, i) => {
        const fait = el('input', { type: 'checkbox', checked: o.fait, title: 'Atteint' });
        fait.addEventListener('change', () => { o.fait = fait.checked; q.maj = Date.now(); sauver(true); });
        return el('div', { className: `objectif${o.fait ? ' fait' : ''}` }, fait, champ(o, 'texte', { maxLength: 200, placeholder: 'Objectif' }),
          el('button', { className: `icon-button${o.visible === 'mj' ? '' : ' on'}`, title: o.visible === 'mj' ? 'Caché aux joueurs' : 'Vu des joueurs (si la quête l\'est)', onclick: () => { o.visible = o.visible === 'mj' ? 'tous' : 'mj'; sauver(true); } }, ico(o.visible === 'mj' ? 'eye-closed' : 'eye')),
          el('button', { className: 'icon-button', title: 'Retirer', onclick: () => { q.objectifs.splice(i, 1); sauver(true); } }, ico('close')));
      }));
      const ajout = el('input', { placeholder: 'Ajouter un objectif (Entrée)', maxLength: 200 });
      ajout.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ajout.value.trim()) { q.objectifs.push({ texte: ajout.value.trim(), fait: false, visible: 'tous' }); sauver(true); setTimeout(() => $(`[data-quete="${q.id}"] .ajout-objectif`)?.focus(), 30); } });
      ajout.classList.add('ajout-objectif');
      return el('div', { className: `carte-quete etat-${q.etat} ouverte`, dataset: { quete: q.id } }, tete,
        el('div', { className: 'quete-corps' }, objectifs, ajout,
          champ(q, 'texte', { rows: 3, placeholder: 'Ce qu\'on sait, qui l\'a donnée, la récompense… [[id]] pour un lien.', maxLength: 6000 })));
    }
    const actives = s.quetes.filter((q) => q.etat === 'cours' || q.etat === 'piste');
    const finies = s.quetes.filter((q) => q.etat === 'finie' || q.etat === 'echec');
    const quetes = el('section', { className: 'panneau suivi-quetes' },
      el('div', { className: 'panneau-tete' }, 'Quêtes et pistes', el('span', { className: 'spacer' }),
        el('button', { className: 'button small', onclick: () => nouvelleQuete('piste') }, ico('search'), 'Piste'),
        el('button', { className: 'button small primary', onclick: () => nouvelleQuete('cours') }, ico('add'), 'Quête')),
      el('div', { className: 'bloc-corps' },
        actives.length ? el('div', { className: 'liste-quetes' }, ...actives.map(carteQuete)) : el('p', { className: 'aide' }, 'Aucune quête en cours. Une piste, c\'est une idée que les joueurs n\'ont pas encore suivie.'),
        finies.length ? el('button', { className: 'button small discret', onclick: () => { voirFinies = !voirFinies; ctx.rafraichir(); } }, ico(voirFinies ? 'chevron-down' : 'chevron-right'), `Terminées (${finies.length})`) : '',
        voirFinies && finies.length ? el('div', { className: 'liste-quetes' }, ...finies.map(carteQuete)) : ''));

    // --- Le calendrier ---
    const avancer = (n) => {
      const avant = Suivi.dateTexte(cal.date, cal);
      cal.date = Suivi.avancer(cal.date, n, cal);
      sauver(true);
      Seance.dateChange?.(avant, Suivi.dateTexte(cal.date, cal));
    };
    const allerA = async () => {
      const r = await Dialogs.form({ title: 'Aller à une date', okLabel: 'Aller', fields: [
        { key: 'j', label: 'Jour', type: 'number', value: String(cal.date.j) },
        { key: 'm', label: 'Mois', type: 'select', value: String(cal.date.m), choices: cal.mois.map((m, i) => [String(i + 1), m.nom]) },
        { key: 'a', label: 'Année', type: 'number', value: String(cal.date.a) },
      ] });
      if (!r) return;
      const avant = Suivi.dateTexte(cal.date, cal);
      cal.date = Suivi.normDate({ a: r.a, m: r.m, j: r.j }, cal.mois);
      sauver(true);
      Seance.dateChange?.(avant, Suivi.dateTexte(cal.date, cal));
    };
    const reglerMois = async () => {
      const r = await Dialogs.form({ title: 'Les mois de l\'année', fields: [
        { key: 'mois', label: 'Un mois par ligne : « Nom : jours »', type: 'textarea', value: cal.mois.map((m) => `${m.nom} : ${m.jours}`).join('\n') },
      ] });
      if (!r) return;
      const mois = String(r.mois).split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [nom, jours] = l.split(/\s*:\s*/); return { nom, jours: Number(jours) || 30 }; });
      if (!mois.length) return;
      Object.assign(cal, Suivi.norm({ calendrier: { ...cal, mois } }).calendrier);
      sauver(true);
    };
    const nouvelEvenement = async () => {
      const r = await Dialogs.form({ title: 'Un événement du calendrier', okLabel: 'Ajouter', fields: [
        { key: 'texte', label: 'Ce qui se passe', value: '' },
        { key: 'j', label: 'Jour', type: 'number', value: String(cal.date.j) },
        { key: 'm', label: 'Mois', type: 'select', value: String(cal.date.m), choices: cal.mois.map((m, i) => [String(i + 1), m.nom]) },
        { key: 'a', label: 'Année', type: 'number', value: String(cal.date.a) },
        { key: 'visible', label: 'Visible des joueurs', type: 'checkbox', value: false },
      ] });
      if (!r || !String(r.texte).trim()) return;
      cal.evenements.push({ id: uid(cal.evenements, `ev ${r.texte}`.slice(0, 30)), ...Suivi.normDate({ a: r.a, m: r.m, j: r.j }, cal.mois), texte: String(r.texte).trim().slice(0, 300), visible: r.visible ? 'tous' : 'mj' });
      cal.evenements.sort(Suivi.comparer);
      sauver(true);
    };
    const quand = (e) => {
      const n = Suivi.ecart(cal.date, e, cal);
      return n === 0 ? 'aujourd\'hui' : n === 1 ? 'demain' : n > 1 ? `dans ${n} jours` : n === -1 ? 'hier' : `il y a ${-n} jours`;
    };
    const aVenir = cal.evenements.filter((e) => Suivi.comparer(e, cal.date) >= 0);
    const passes = cal.evenements.filter((e) => Suivi.comparer(e, cal.date) < 0).slice(-5);
    const ligneEv = (e) => el('div', { className: `ligne evenement${Suivi.comparer(e, cal.date) < 0 ? ' passe' : ''}` },
      el('div', { className: 'ev-date' }, el('b', {}, Suivi.dateTexte(e, cal)), el('small', {}, quand(e))),
      champ(e, 'texte', { maxLength: 300 }), oeil(e),
      el('button', { className: 'icon-button', title: 'Retirer', onclick: () => { cal.evenements.splice(cal.evenements.indexOf(e), 1); sauver(true); } }, ico('close')));
    const calendrier = el('section', { className: 'panneau suivi-calendrier' },
      el('div', { className: 'panneau-tete' }, 'Calendrier du monde', el('span', { className: 'spacer' }),
        el('button', { className: 'icon-button', title: 'Les mois de l\'année', onclick: () => reglerMois().catch(ctx.erreur) }, ico('settings-gear'))),
      el('div', { className: 'bloc-corps' },
        el('div', { className: 'date-monde' },
          el('button', { className: 'icon-button', title: 'La veille', onclick: () => avancer(-1) }, ico('chevron-left')),
          el('button', { className: 'date-jour', title: 'Aller à une date', onclick: () => allerA().catch(ctx.erreur) }, Suivi.dateTexte(cal.date, cal)),
          el('button', { className: 'icon-button', title: 'Le lendemain', onclick: () => avancer(1) }, ico('chevron-right'))),
        el('div', { className: 'ajouts centre' },
          el('button', { className: 'button small', onclick: () => avancer(1) }, '+1 jour'),
          el('button', { className: 'button small', onclick: () => avancer(7) }, '+7 jours'),
          el('button', { className: 'button small', onclick: () => avancer(cal.mois[cal.date.m - 1].jours) }, '+1 mois')),
        el('div', { className: 'sous-titre' }, 'Événements', el('span', { className: 'spacer' }), el('button', { className: 'icon-button', title: 'Ajouter un événement', onclick: () => nouvelEvenement().catch(ctx.erreur) }, ico('add'))),
        cal.evenements.length ? el('div', { className: 'liste' }, ...passes.map(ligneEv), ...aVenir.map(ligneEv)) : el('p', { className: 'aide' }, 'Une fête, une échéance, la pleine lune : ce qui arrive, que le groupe y soit ou non.')));

    // --- Les factions ---
    const nouvelleFaction = () => {
      const f = Suivi.norm({ factions: [{ nom: 'Nouvelle faction' }] }).factions[0];
      f.id = uid(s.factions, f.nom);
      s.factions.push(f);
      sauver(true);
      setTimeout(() => { const i = $$('.suivi-factions .nom-faction').at(-1); i?.focus(); i?.select(); }, 30);
    };
    const factions = el('section', { className: 'panneau suivi-factions' },
      el('div', { className: 'panneau-tete' }, 'Factions', el('span', { className: 'spacer' }), el('button', { className: 'icon-button', title: 'Ajouter une faction', onclick: nouvelleFaction }, ico('add'))),
      el('div', { className: 'bloc-corps' },
        s.factions.length ? el('div', { className: 'liste-factions' }, ...s.factions.map((f) => el('div', { className: 'faction' },
          el('div', { className: 'faction-tete' },
            champ(f, 'nom', { className: 'nom-faction', maxLength: 100 }),
            el('div', { className: 'attitude', title: 'Ce qu\'elle pense du groupe' }, ...Suivi.ATTITUDES.map(([k, n]) => el('button', { className: k === f.attitude ? 'on' : '', title: n, style: `--att:${COULEUR_ATTITUDE[k]}`, onclick: () => { f.attitude = k; sauver(true); } }))),
            el('small', { className: 'att-nom', style: `color:${COULEUR_ATTITUDE[f.attitude]}` }, Suivi.ATTITUDE[f.attitude]),
            oeil(f),
            el('button', { className: 'icon-button', title: 'Retirer', onclick: () => { s.factions.splice(s.factions.indexOf(f), 1); sauver(true); } }, ico('close'))),
          champ(f, 'texte', { rows: 2, placeholder: 'Qui la mène, ce qu\'elle veut…', maxLength: 4000 }))))
          : el('p', { className: 'aide' }, 'La guilde, le culte, la garde de la ville : qui aide le groupe, qui lui en veut.')));

    v.replaceChildren(el('div', { className: 'section-page' },
      el('div', { className: 'section-tete' }, el('div', { className: 'section-titre' }, ico('checklist'), el('span', { className: 'titre-section' }, 'Suivi de la campagne')),
        el('span', { className: 'spacer' }), el('small', { className: 'aide' }, 'L\'œil : visible des joueurs (onglet Campagne de leur page).')),
      el('div', { className: 'suivi-colonnes' }, quetes, el('div', { className: 'suivi-droite' }, calendrier, factions))));
  }

  return { rendre };
})();
