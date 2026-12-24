// Völva : la section Règles du hub (règles de la campagne et modèle de fiche).
// Tout s'écrit sans code : des listes de lignes, des formules vérifiées pendant qu'on tape.

const VueRegles = (() => {
  let onglet = 'regles';
  let essai = ''; // la fiche choisie pour voir les valeurs calculées

  function rendre(v, ctx) {
    const c = ctx.etat.camp;
    const sauver = () => { ctx.sauverFichier('regles'); verif(); };
    const sauverModeles = () => { ctx.sauverFichier('modeles'); verif(); };
    const zoneVerif = el('div', { className: 'verif' });
    function verif() {
      const erreurs = Regles.verifier(c.regles, c.modeles);
      zoneVerif.replaceChildren(erreurs.length
        ? el('div', { className: 'alerte' }, ico('warning'), el('div', {}, el('b', {}, 'À corriger'), el('ul', {}, ...erreurs.slice(0, 12).map((e) => el('li', {}, e)))))
        : el('div', { className: 'alerte ok' }, ico('pass'), 'Toutes les formules sont bien écrites.'));
      majEssai();
    }

    // --- Une formule : champ + vérification + bouton « insérer une variable » ---
    function formule(objet, cle, apres, sorte = 'pj') {
      const i = el('input', { type: 'text', className: 'formule', value: objet[cle] || '', spellcheck: false });
      const msg = el('span', { className: 'formule-erreur' });
      const montrer = () => { const e = i.value.trim() ? Formules.verifier(i.value) : null; msg.textContent = e || ''; i.classList.toggle('faux', Boolean(e)); };
      i.addEventListener('input', () => { objet[cle] = i.value; montrer(); apres(); });
      montrer();
      const at = el('button', { className: 'icon-button', title: 'Insérer une variable', onclick: (ev) => {
        ouvrirMenu(ev.currentTarget, Regles.nomsVariables(c.regles, c.modeles, sorte).map((x) => ({ icone: 'symbol-variable', libelle: `@${x.cle} · ${x.nom}`, faire: () => {
          const p = i.selectionStart ?? i.value.length;
          i.value = `${i.value.slice(0, p)}@${x.cle}${i.value.slice(i.selectionEnd ?? p)}`;
          i.dispatchEvent(new Event('input'));
          i.focus();
        } })));
      } }, ico('symbol-variable'));
      return el('span', { className: 'formule-cadre' }, i, at, msg);
    }
    const texte = (objet, cle, apres, props = {}) => {
      const i = el('input', { type: 'text', value: objet[cle] ?? '', ...props });
      i.addEventListener('input', () => { objet[cle] = i.value; apres(); });
      i.addEventListener('change', () => ctx.rafraichir());
      return i;
    };
    // Une caractéristique ou une variable toute neuve prend la variable de son nom : « Vigueur » → @vigueur
    // (au lieu de @carac_2). Une fois nommée, sa variable ne bouge plus : des formules peuvent s'en servir.
    const AUTO = /^(carac|variable)(_\d+)?$/;
    const nomAuto = (x, liste) => {
      const i = texte(x, 'nom', sauver);
      i.addEventListener('change', () => {
        const base = Formules.cle(x.nom);
        if (!AUTO.test(x.cle) || !base || AUTO.test(base)) return;
        const pris = new Set(['nom', 'niveau', 'pv', 'pv_max', 'ca', 'vitesse', 'nombre', ...c.regles.caracs.map((y) => y.cle), ...c.regles.variables.map((y) => y.cle)]);
        pris.delete(x.cle);
        let k = base;
        for (let n = 2; pris.has(k); n++) k = `${base}_${n}`;
        x.cle = k;
        if (liste === c.regles.caracs && x.court === 'NOU') x.court = String(x.nom).trim().slice(0, 3).toUpperCase();
        sauver();
        ctx.rafraichir();
      });
      return i;
    };
    const supprimer = (liste, x, apres) => el('button', { className: 'icon-button', title: 'Retirer', onclick: () => { liste.splice(liste.indexOf(x), 1); apres(); ctx.rafraichir(); } }, ico('trash'));
    const bloc = (titre, aide, ...contenu) => el('section', { className: 'panneau bloc-regles' }, el('div', { className: 'panneau-tete' }, titre), el('div', { className: 'bloc-corps' }, aide ? el('p', { className: 'aide' }, aide) : '', ...contenu));

    // --- Essai sur une fiche ---
    const zoneEssai = el('div', { className: 'essai-valeurs' });
    function majEssai() {
      const f = c.fiches.find((x) => x.id === essai) || c.fiches.find((x) => x.sorte === 'pj') || c.fiches[0];
      if (!f) { zoneEssai.replaceChildren(el('p', { className: 'aide' }, 'Ajoute une fiche à la bibliothèque pour voir les valeurs calculées.')); return; }
      const lignes = Regles.calculees(f, c.regles, c.modeles);
      zoneEssai.replaceChildren(...lignes.map((l) => el('div', { className: 'valeur' }, el('span', {}, l.nom), el('code', {}, `@${l.cle}`), l.erreur ? el('b', { className: 'faux', title: l.erreur }, '⚠') : el('b', {}, Formules.joli(l.valeur)))));
    }

    let corps;
    if (onglet === 'regles') {
      const r = c.regles;
      const caracs = el('div', { className: 'lignes-regles' }, el('div', { className: 'ligne-regle tete trois' }, el('span', {}, 'Nom'), el('span', {}, 'Court'), el('span', {}, 'Variable'), el('span')));
      for (const x of r.caracs) caracs.append(el('div', { className: 'ligne-regle trois' }, nomAuto(x, r.caracs), texte(x, 'court', sauver, { maxLength: 6 }), el('code', {}, `@${x.cle}`), supprimer(r.caracs, x, sauver)));
      const variables = el('div', { className: 'lignes-regles' }, el('div', { className: 'ligne-regle tete' }, el('span', {}, 'Nom'), el('span', {}, 'Variable'), el('span', {}, 'Formule'), el('span')));
      for (const x of r.variables) variables.append(el('div', { className: 'ligne-regle' }, nomAuto(x, r.variables), el('code', {}, `@${x.cle}`), formule(x, 'formule', sauver), supprimer(r.variables, x, sauver)));
      const jets = el('div', { className: 'lignes-regles' });
      for (const x of r.jets) {
        const vue = el('select', { title: 'Qui voit le résultat' }, ...Macros.VUES.map(([v, l]) => el('option', { value: v, textContent: l, selected: (x.resultat || '') === v })));
        vue.addEventListener('change', () => { if (vue.value) x.resultat = vue.value; else delete x.resultat; sauver(); });
        jets.append(el('div', { className: 'ligne-regle jets' }, texte(x, 'nom', sauver), formule(x, 'formule', sauver), vue,
          el('button', { className: 'icon-button', title: 'Lancer sur la fiche d\'essai', onclick: () => ctx.lancerFormule(x.nom, x.formule, c.fiches.find((f) => f.id === essai) || c.fiches.find((f) => f.sorte === 'pj')) }, ico('debug-start')),
          supprimer(r.jets, x, sauver)));
      }
      const etats = el('div', { className: 'etats-regles' });
      for (const x of r.etats) {
        const coul = el('input', { type: 'color', value: x.couleur });
        coul.addEventListener('input', () => { x.couleur = coul.value; sauver(); });
        etats.append(el('div', { className: 'etat-regle' }, coul, texte(x, 'nom', sauver), supprimer(r.etats, x, sauver)));
      }
      const ajouter = (liste, objet) => el('button', { className: 'button small ajout-ligne', onclick: () => { liste.push(objet()); sauver(); ctx.rafraichir(); } }, ico('add'), 'Ajouter');
      const nouvelle = (prefixe, existants) => { let k = prefixe; for (let i = 2; existants.some((x) => x.cle === k); i++) k = `${prefixe}_${i}`; return k; };
      const fiches = c.fiches.filter((f) => f.sorte !== 'objet');
      const choixEssai = el('select', {}, ...fiches.map((f) => el('option', { value: f.id, textContent: f.nom, selected: f.id === essai })));
      choixEssai.addEventListener('change', () => { essai = choixEssai.value; majEssai(); });
      corps = el('div', { className: 'regles-grille' },
        el('div', { className: 'regles-col' },
          bloc('Caractéristiques', 'Les valeurs de base de chaque fiche. Leur nom court s\'affiche sur la fiche.', caracs, ajouter(r.caracs, () => ({ cle: nouvelle('carac', r.caracs), nom: 'Nouvelle', court: 'NOU' }))),
          bloc('Variables calculées', 'Une formule par variable, utilisable partout (fiches, macros, jets) avec @variable. Dés possibles : 1d20, 2d6, 4d6kh3 (garder les 3 meilleurs).',
            variables, ajouter(r.variables, () => ({ cle: nouvelle('variable', r.variables), nom: 'Nouvelle variable', formule: '0' }))),
          bloc('Jets de la campagne', 'Les jets proposés à tous (MJ et joueurs) pendant la séance.', jets, ajouter(r.jets, () => ({ nom: 'Nouveau jet', formule: '1d20' }))),
          bloc('Initiative', 'La formule lancée pour chaque pion quand on lance l\'initiative.', formule(r, 'initiative', sauver)),
          bloc('États', 'Les états qu\'on pose sur un pion pendant la séance.', etats, ajouter(r.etats, () => ({ nom: 'Nouvel état', couleur: '#a78bfa' })))),
        el('div', { className: 'regles-col etroite' },
          bloc('Vérification', '', zoneVerif),
          bloc('Essai sur une fiche', 'Les variables calculées pour cette fiche.', fiches.length ? choixEssai : '', zoneEssai)));
    } else if (onglet === 'modele') {
      const m = c.modeles;
      const champs = el('div', { className: 'champs-modele' });
      for (const x of m.champs) {
        const type = el('select', {}, ...Regles.TYPES.map(([t, l]) => el('option', { value: t, textContent: l, selected: x.type === t })));
        type.addEventListener('change', () => { x.type = type.value; sauverModeles(); ctx.rafraichir(); });
        const pour = el('div', { className: 'seg' }, ...Regles.POUR.map(([p, l]) => el('button', { className: x.pour.includes(p) ? 'on' : '', onclick: () => {
          x.pour = x.pour.includes(p) ? x.pour.filter((y) => y !== p) : [...x.pour, p];
          if (!x.pour.length) x.pour = [p];
          sauverModeles(); ctx.rafraichir();
        } }, l)));
        const sel = (cle, options) => { const s = el('select', {}, ...options.map(([v, l]) => el('option', { value: v, textContent: l, selected: x[cle] === v }))); s.addEventListener('change', () => { x[cle] = s.value; sauverModeles(); }); return s; };
        champs.append(el('div', { className: 'champ-modele' },
          el('div', { className: 'rangee' },
            ctx.champ('Nom', texte(x, 'nom', sauverModeles)),
            ctx.champ('Variable', el('code', { className: 'code-champ' }, `@${x.cle}`)),
            ctx.champ('Sorte', type),
            el('div', { className: 'champ-actions' }, supprimer(m.champs, x, sauverModeles))),
          el('div', { className: 'rangee' },
            x.type === 'calcul' ? ctx.champ('Formule', formule(x, 'formule', sauverModeles)) : ctx.champ('Valeur de départ', texte(x, 'defaut', sauverModeles)),
            x.type === 'jauge' ? ctx.champ('Maximum', formule(x, 'max', sauverModeles)) : '',
            ctx.champ('Bloc', texte(x, 'bloc', sauverModeles, { placeholder: 'Ex. : Ressources' }))),
          el('div', { className: 'rangee' },
            ctx.champ('Sur les fiches', pour),
            ctx.champ('Qui le modifie', sel('modif', [['joueur', 'Le joueur et le MJ'], ['mj', 'Le MJ seulement']])),
            ctx.champ('Qui le voit', sel('visible', [['proprietaire', 'Le joueur et le MJ'], ['tous', 'Tout le monde'], ['mj', 'Le MJ seulement']])))));
      }
      const ajouterChamp = (base) => { m.champs.push({ ...base, cle: '' }); c.modeles = Regles.normModeles(m, c.regles); sauverModeles(); ctx.rafraichir(); };
      corps = el('div', { className: 'regles-grille' },
        el('div', { className: 'regles-col' },
          bloc('Champs de la campagne', 'Les champs que tes fiches ont en plus des caractéristiques, PV, CA et vitesse. Coche les sortes de fiches qui les ont : les PNJ et monstres peuvent avoir un modèle plus court.',
            m.champs.length ? champs : el('p', { className: 'aide' }, 'Aucun champ à toi pour l\'instant.'),
            el('div', { className: 'ajouts' },
              el('button', { className: 'button small primary', onclick: () => ajouterChamp({ nom: 'Nouveau champ', type: 'nombre', defaut: '0', pour: ['pj'] }) }, ico('add'), 'Ajouter un champ'),
              ...Regles.EXEMPLES_CHAMPS.map((x) => el('button', { className: 'button small', onclick: () => ajouterChamp(x) }, ico('lightbulb'), x.nom))))),
        el('div', { className: 'regles-col etroite' }, bloc('Vérification', '', zoneVerif)));
    } else {
      // --- La fiche des joueurs : mise en page HTML + CSS, et un aperçu sur une vraie fiche ---
      const m = c.modeles;
      const mise = m.mise;
      const apercu = el('div', { className: 'fiche-hote apercu-fiche' });
      const pjs = c.fiches.filter((x) => x.sorte === 'pj');
      const choix = el('select', {}, ...pjs.map((f) => el('option', { value: f.id, textContent: f.nom, selected: f.id === essai })));
      choix.addEventListener('change', () => { essai = choix.value; majApercu(); });
      let minuterie = null;
      function majApercu() {
        const f = pjs.find((x) => x.id === essai) || pjs[0];
        if (!f) { apercu.replaceChildren(el('p', { className: 'aide' }, 'Ajoute une fiche de personnage joueur pour voir l\'aperçu.')); return; }
        const vue = Seance.ficheVue(f);
        vue.cssJoueur = '';
        const rien = () => {};
        FicheHtml.monter(apercu, { html: mise.html, css: mise.css || undefined, fiche: vue, urlMedia: ctx.urlMedia, agir: { jet: rien, macro: rien, champ: rien },
          blocs: FicheHtml.blocs(vue, { jet: rien, macro: rien, champ: rien }, ctx.urlMedia),
          feuilles: $$('link[rel=stylesheet]').map((l) => l.href) });
      }
      const zoneCode = (cle, defaut, lignes) => {
        const t = el('textarea', { className: 'code-fiche', spellcheck: false, rows: lignes, value: mise[cle] || defaut });
        t.addEventListener('input', () => { mise[cle] = t.value; clearTimeout(minuterie); minuterie = setTimeout(() => { sauverModeles(); majApercu(); }, 250); });
        t.addEventListener('keydown', (ev) => { if (ev.key === 'Tab') { ev.preventDefault(); const p = t.selectionStart; t.setRangeText('  ', p, t.selectionEnd, 'end'); t.dispatchEvent(new Event('input')); } });
        return t;
      };
      const libres = el('input', { type: 'checkbox', checked: mise.stylesJoueurs });
      libres.addEventListener('change', () => { mise.stylesJoueurs = libres.checked; sauverModeles(); });
      const ficheLibre = el('input', { type: 'checkbox', checked: mise.ficheJoueurs !== 'verrou' });
      ficheLibre.addEventListener('change', () => { mise.ficheJoueurs = ficheLibre.checked ? 'libre' : 'verrou'; sauverModeles(); });
      const macrosLibres = el('input', { type: 'checkbox', checked: mise.macrosJoueurs !== false });
      macrosLibres.addEventListener('change', () => { mise.macrosJoueurs = macrosLibres.checked; sauverModeles(); });
      const variables = ['nom', 'classe', 'niveau', 'pv', 'pv_max', 'ca', 'vitesse', ...c.regles.caracs.flatMap((x) => [x.cle, `mod_${x.cle}`]), ...m.champs.filter((x) => x.pour.includes('pj')).map((x) => x.cle)];
      corps = el('div', { className: 'regles-grille' },
        el('div', { className: 'regles-col' },
          bloc('HTML de la fiche', 'Ta mise en page. {{nom}} met une valeur ; data-bloc place un bloc tout fait de Völva ; data-jet fait un bouton de jet ; data-champ un champ du modèle. Pas de script, pas d\'adresse extérieure.',
            zoneCode('html', FicheHtml.HTML_DEFAUT, 16),
            el('div', { className: 'puces aide-code' }, ...FicheHtml.BLOCS.map((b) => el('code', {}, `data-bloc="${b}"`)), el('code', {}, 'data-jet="1d20 + @mod_dex"'), el('code', {}, 'data-macro="Attaque"'), el('code', {}, 'data-champ="cle"'), el('code', {}, 'src="media:image.png"')),
            el('div', { className: 'puces aide-code' }, ...variables.slice(0, 40).map((x) => el('code', {}, `{{${x}}}`)))),
          bloc('CSS de la fiche', 'Le style. Les couleurs de Völva sont dans --accent, --text, --muted, --plate.',
            zoneCode('css', FicheHtml.CSS_DEFAUT, 12),
            el('label', { className: 'champ case' }, libres, el('span', {}, 'Chaque joueur peut ajouter son propre style')),
            el('label', { className: 'champ case' }, ficheLibre, el('span', {}, 'Le joueur modifie sa fiche (caractéristiques, inventaire, capacités, notes)')),
            el('span', { className: 'champ-aide' }, 'Décoché : il ne change que les PV et les champs « modifiables par le joueur ». Chaque changement est écrit dans le journal.'),
            el('label', { className: 'champ case' }, macrosLibres, el('span', {}, 'Le joueur écrit ses propres macros')),
            el('div', { className: 'ajouts' }, el('button', { className: 'button small', onclick: async () => {
              if (!(await Dialogs.ask('Revenir à la fiche de Völva ?', 'Ton HTML et ton CSS sont remplacés par ceux de départ.', [{ label: 'Annuler', value: false }, { label: 'Revenir', value: true, primary: true, danger: true }]))) return;
              mise.html = ''; mise.css = ''; sauverModeles(); ctx.rafraichir();
            } }, ico('discard'), 'Revenir à celle de Völva')))),
        el('div', { className: 'regles-col etroite' },
          bloc('Aperçu', 'Comme le joueur la voit (les boutons ne font rien ici).', pjs.length > 1 ? choix : '', apercu)));
      requestAnimationFrame(majApercu);
    }

    const changerBase = async (base) => {
      const ok = await Dialogs.ask(base === 'dnd5e' ? 'Repartir de D&D 5e ?' : 'Repartir de zéro ?',
        base === 'dnd5e' ? 'Les caractéristiques, variables, jets et états reviennent à ceux de D&D 5e (SRD). Le modèle de fiche ne change pas.' : 'Les caractéristiques, variables, jets et états sont vidés : tu construis tes propres règles. Le modèle de fiche ne change pas.',
        [{ label: 'Annuler', value: false }, { label: 'Remplacer', value: true, primary: true, danger: true }]);
      if (!ok) return;
      c.regles = Regles.norm(base === 'dnd5e' ? Regles.modele5e() : Regles.vides());
      ctx.sauverFichier('regles');
      ctx.rafraichir();
    };
    const nom = el('input', { type: 'text', className: 'titre-section-input', value: c.regles.nom });
    nom.addEventListener('input', () => { c.regles.nom = nom.value; ctx.sauverFichier('regles'); });
    v.replaceChildren(el('div', { className: 'section-page' },
      el('div', { className: 'section-tete' },
        el('div', { className: 'section-titre' }, ico('law'), nom),
        el('div', { className: 'seg' },
          el('button', { className: onglet === 'regles' ? 'on' : '', onclick: () => { onglet = 'regles'; ctx.rafraichir(); } }, 'Règles'),
          el('button', { className: onglet === 'modele' ? 'on' : '', onclick: () => { onglet = 'modele'; ctx.rafraichir(); } }, 'Modèle de fiche'),
          el('button', { className: onglet === 'mise' ? 'on' : '', onclick: () => { onglet = 'mise'; ctx.rafraichir(); } }, 'Fiche des joueurs')),
        el('span', { className: 'spacer' }),
        el('button', { className: 'button small', onclick: (ev) => ouvrirMenu(ev.currentTarget, [
          { icone: 'book', libelle: 'Repartir de D&D 5e (SRD)', faire: () => changerBase('dnd5e').catch(ctx.erreur) },
          { icone: 'edit', libelle: 'Repartir de zéro (sur mesure)', faire: () => changerBase('mesure').catch(ctx.erreur) },
        ]) }, ico('history'), 'Modèle de départ')),
      corps));
    verif();
  }

  return { rendre };
})();
