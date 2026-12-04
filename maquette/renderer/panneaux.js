// Les panneaux de Drög : à gauche les Pages, les Calques et les Couleurs du site ; à droite l'Inspecteur
// de l'élément choisi (place, disposition, style, texte, image, lien, Bifrost).
// Chaque réglage passe par App.changer, donc s'annule avec Ctrl+Z.

const Panneaux = (() => {
  let onglet = 'calques';
  const E = () => App.etat;
  const ICONES = { cadre: 'layout', texte: 'text-size', image: 'file-media', forme: 'circle-large', bouton: 'debug-stop', menu: 'list-flat', formulaire: 'mail', bloc: 'package' };
  const TYPES_BF = [['', 'Pas modifiable'], ['texte', 'Texte'], ['riche', 'Texte riche'], ['image', 'Image'], ['lien', 'Lien'], ['liste', 'Liste (éléments répétés)']];
  const POLICES = [
    ['"Segoe UI", system-ui, sans-serif', 'Segoe UI (moderne)'],
    ['Arial, Helvetica, sans-serif', 'Arial'],
    ['Verdana, Geneva, sans-serif', 'Verdana (large)'],
    ['"Trebuchet MS", sans-serif', 'Trebuchet'],
    ['Georgia, "Times New Roman", serif', 'Georgia (avec empattements)'],
    ['"Palatino Linotype", Palatino, serif', 'Palatino (élégant)'],
    ['"Times New Roman", Times, serif', 'Times'],
    ['"Courier New", monospace', 'Courier (machine à écrire)'],
    ['Impact, "Arial Black", sans-serif', 'Impact (affiche)'],
  ];

  function init() {
    for (const b of $$('#onglets-gauche button')) b.addEventListener('click', () => { onglet = b.dataset.onglet; rendre(); });
  }

  function rendre() {
    if (!E().doc) return;
    for (const b of $$('#onglets-gauche button')) b.classList.toggle('on', b.dataset.onglet === onglet);
    const g = $('#gauche-contenu');
    g.replaceChildren(onglet === 'pages' ? pages() : onglet === 'couleurs' ? couleurs() : onglet === 'blocs' ? Blocs.onglet() : calques());
    inspecteur();
  }

  // --- Pages ---
  function pages() {
    const d = E().doc;
    const liste = el('div', { className: 'liste' });
    d.pages.forEach((p, i) => {
      const actif = p.id === App.page().id;
      liste.append(el('div', { className: `ligne${actif ? ' on' : ''}`, onclick: () => App.allerPage(p.id), ondblclick: () => reglerPage(p) },
        ico(i === 0 ? 'home' : 'file'), el('span', { className: 'ligne-nom', textContent: p.nom }), el('small', { textContent: p.fichier }),
        el('span', { className: 'ligne-actions' },
          bouton('edit', 'Renommer', () => reglerPage(p)),
          bouton('copy', 'Dupliquer la page', () => App.changer(() => {
            const c = structuredClone(p);
            c.id = Doc.nouvelId('p');
            c.nom = `${p.nom} (copie)`;
            c.fichier = fichierLibre(Doc.slug(c.nom));
            c.racine = Doc.copier(p.racine);
            c.notes = [];
            d.pages.splice(i + 1, 0, c);
            E().pageId = c.id;
          })),
          i > 0 ? bouton('arrow-up', 'Monter', () => App.changer(() => { d.pages.splice(i, 1); d.pages.splice(i - 1, 0, p); })) : null,
          d.pages.length > 1 ? bouton('trash', 'Supprimer la page', async () => {
            const c = await Dialogs.ask('Supprimer la page', `Supprimer « ${p.nom} » et tout ce qu'elle contient ?`, [{ label: 'Annuler', value: false }, { label: 'Supprimer', value: true, primary: true }]);
            if (c) App.changer(() => { d.pages.splice(i, 1); if (E().pageId === p.id) { E().pageId = d.pages[0].id; E().sel = null; } });
          }) : null)));
    });
    return el('div', {}, liste,
      el('button', { className: 'button small large', onclick: nouvellePage }, ico('add'), ' Nouvelle page'),
      el('p', { className: 'aide', textContent: 'La première page devient index.html. Un élément Menu liste toutes les pages.' }));
  }
  function fichierLibre(base) {
    const pris = new Set(E().doc.pages.map((p) => p.fichier));
    let f = `${base}.html`, i = 2;
    while (pris.has(f)) f = `${base}-${i++}.html`;
    return f;
  }
  async function nouvellePage() {
    const d = E().doc;
    const r = await Dialogs.form({
      title: 'Nouvelle page',
      fields: [
        { key: 'nom', label: 'Nom', type: 'text', value: 'Nouvelle page' },
        { key: 'base', label: 'Partir de', type: 'select', value: 'commun', choices: [['commun', 'Entête et pied de la page actuelle'], ['vide', 'Une page vide']] },
      ],
      okLabel: 'Créer',
    });
    if (!r) return;
    App.changer(() => {
      const p = Doc.page(r.nom.trim() || 'Page', fichierLibre(Doc.slug(r.nom)));
      const sections = App.page().racine.enfants;
      if (r.base === 'commun' && sections.length) {
        const haut = sections.find((s) => s.balise === 'header');
        const bas = [...sections].reverse().find((s) => s.balise === 'footer');
        if (haut) p.racine.enfants.push(Doc.copier(haut));
        p.racine.enfants.push(Doc.section({ hpx: 500 }));
        if (bas) p.racine.enfants.push(Doc.copier(bas));
      } else p.racine.enfants.push(Doc.section({ hpx: 600 }));
      d.pages.push(p);
      E().pageId = p.id;
      E().sel = null;
    });
  }
  async function reglerPage(p) {
    const r = await Dialogs.form({
      title: 'Page',
      fields: [
        { key: 'nom', label: 'Nom (dans le menu)', type: 'text', value: p.nom },
        { key: 'fichier', label: 'Fichier', type: 'text', value: p.fichier },
      ],
    });
    if (!r) return;
    let f = Doc.slug(r.fichier.replace(/\.html?$/i, ''), 'page') + '.html';
    if (E().doc.pages.indexOf(p) === 0) f = 'index.html';
    App.changer(() => { p.nom = r.nom.trim() || p.nom; p.fichier = E().doc.pages.some((x) => x !== p && x.fichier === f) ? fichierLibre(f.replace(/\.html$/, '')) : f; });
  }

  // --- Calques ---
  function calques() {
    const racine = App.page().racine;
    const liste = el('div', { className: 'liste arbre' });
    const s = App.selection();
    const ouverts = new Set();
    if (s) for (const { n } of Doc.parcourir(racine)) if (n.enfants && Doc.contient(n, s.n.id)) ouverts.add(n.id);
    const visiter = (n, prof, parent) => {
      const on = E().sel === n.id;
      const ligne = el('div', { className: `ligne${on ? ' on' : ''}`, style: `padding-left:${8 + prof * 14}px`, onclick: () => App.selectionner(n.id), ondblclick: () => renommer(n) },
        ico(n.type === 'cadre' && parent === racine ? 'symbol-namespace' : n.type === 'forme' && n.forme === 'etoile' ? 'star-empty' : ICONES[n.type]),
        el('span', { className: 'ligne-nom', textContent: n.nom }),
        n.bf && n.bf.cle ? el('span', { className: 'pastille-bf', title: `Bifrost : ${n.bf.cle}`, textContent: n.bf.type === 'liste' ? 'liste' : 'bf' }) : null,
        n.masqueTel ? el('span', { className: 'pastille', title: 'Masqué sur téléphone', textContent: 'tél.' }) : null,
        el('span', { className: 'ligne-actions' },
          bouton('arrow-up', 'Monter (avant)', (e) => { e.stopPropagation(); App.selectionner(n.id); App.deplacerOrdre(-1); }),
          bouton('arrow-down', 'Descendre (après)', (e) => { e.stopPropagation(); App.selectionner(n.id); App.deplacerOrdre(1); })));
      liste.append(ligne);
      if (n.enfants && (prof < 1 || ouverts.has(n.id) || on)) for (const e of n.enfants) visiter(e, prof + 1, n);
    };
    for (const e of racine.enfants) visiter(e, 0, racine);
    if (!racine.enfants.length) liste.append(el('p', { className: 'aide', textContent: 'Page vide : dessine un cadre (F) ou ajoute une section.' }));
    const notes = App.page().notes;
    const blocNotes = notes.length ? el('div', { className: 'liste' }, el('div', { className: 'sous-titre', textContent: 'Annotations pour le client' }),
      ...notes.map((nt, i) => el('div', { className: `ligne${E().sel === `note:${nt.id}` ? ' on' : ''}`, onclick: () => { E().notes = true; App.selectionner(`note:${nt.id}`); App.rafraichir(); } },
        el('span', { className: 'num-note', textContent: String(i + 1) }), el('span', { className: 'ligne-nom', textContent: nt.texte || '(sans texte)' })))) : null;
    return el('div', {}, liste, blocNotes);
  }
  async function renommer(n) {
    const r = await Dialogs.form({ title: 'Renommer', fields: [{ key: 'nom', label: 'Nom du calque', type: 'text', value: n.nom }] });
    if (r && r.nom.trim()) App.changer(() => { n.nom = r.nom.trim(); });
  }

  // --- Couleurs et polices du site ---
  function couleurs() {
    const d = E().doc;
    const liste = el('div', { className: 'liste' });
    d.couleurs.forEach((c, i) => {
      const nom = el('input', { type: 'text', value: c.nom, onchange: () => App.changer(() => { c.nom = nom.value.trim() || c.nom; }) });
      const val = el('input', { type: 'color', value: c.valeur, oninput: () => { App.changer(() => { c.valeur = val.value; }, { fusion: `couleur-${c.id}`, redessiner: false }); Toile.rendre(); } });
      liste.append(el('div', { className: 'ligne couleur' }, val, nom, el('small', { textContent: `--c-${c.id}` }),
        el('span', { className: 'ligne-actions' }, d.couleurs.length > 1 ? bouton('trash', 'Retirer (les éléments qui l\'utilisent n\'auront plus de couleur)', () => App.changer(() => d.couleurs.splice(i, 1))) : null)));
    });
    const police = (cle, libelle) => champ(libelle, select(POLICES.some(([v]) => v === d.polices[cle]) ? POLICES : [[d.polices[cle], d.polices[cle]], ...POLICES], d.polices[cle], (v) => App.changer(() => { d.polices[cle] = v; })));
    return el('div', {}, el('div', { className: 'sous-titre', textContent: 'Couleurs du site' }), liste,
      el('button', { className: 'button small large', onclick: async () => {
        const r = await Dialogs.form({ title: 'Nouvelle couleur', fields: [{ key: 'nom', label: 'Nom', type: 'text', value: 'Couleur' }, { key: 'valeur', label: 'Couleur', type: 'color', value: '#6b8fa3' }] });
        if (!r) return;
        let id = Doc.slug(r.nom, 'couleur'), k = 2;
        while (d.couleurs.some((c) => c.id === id)) id = `${Doc.slug(r.nom, 'couleur')}-${k++}`;
        App.changer(() => d.couleurs.push({ id, nom: r.nom.trim() || id, valeur: r.valeur }));
      } }, ico('add'), ' Ajouter une couleur'),
      el('div', { className: 'sous-titre', textContent: 'Polices' }), police('titres', 'Titres'), police('texte', 'Texte'),
      el('p', { className: 'aide', textContent: 'Elles deviennent le thème Bifrost (assets/bf-theme.css), modifiable ensuite dans Rune.' }));
  }

  // --- Petits morceaux d'interface ---
  function bouton(icone, titre, fn) {
    return el('button', { className: 'icon-button', title: titre, onclick: (e) => { e.stopPropagation(); fn(e); } }, ico(icone));
  }
  function champ(libelle, controle, aide) {
    return el('label', { className: 'champ' }, el('span', { className: 'champ-nom', textContent: libelle }), controle, aide ? el('small', { className: 'champ-aide', textContent: aide }) : null);
  }
  function nombre(valeur, fn, { min = null, max = null, pas = 1, unite = '', vide = false, cle = null } = {}) {
    const i = el('input', { type: 'number', value: valeur == null ? '' : valeur, step: pas });
    if (min != null) i.min = min;
    if (max != null) i.max = max;
    if (vide) i.placeholder = 'auto';
    i.addEventListener('change', () => {
      if (i.value === '' && vide) return fn(null);
      const v = Number(i.value);
      if (Number.isFinite(v)) fn(min != null || max != null ? borne(v, min ?? -1e9, max ?? 1e9) : v);
    });
    i.addEventListener('wheel', (e) => { if (document.activeElement === i) e.stopPropagation(); }, { passive: true });
    void cle;
    return unite ? el('span', { className: 'avec-unite' }, i, el('span', { className: 'unite', textContent: unite })) : i;
  }
  function select(choix, valeur, fn) {
    const s = el('select', { onchange: () => fn(s.value) });
    for (const [v, l] of choix) s.add(new Option(l, v));
    s.value = valeur == null ? '' : String(valeur);
    return s;
  }
  function puces(choix, valeur, fn) {
    return el('div', { className: 'puces' }, ...choix.map(([v, l, t]) => el('button', { className: `puce${String(v) === String(valeur) ? ' on' : ''}`, title: t || '', textContent: l, onclick: () => fn(v) })));
  }
  function curseur(valeur, fn, { min, max, pas = 1, unite = '', cle }) {
    const r = el('input', { type: 'range', min, max, step: pas, value: valeur });
    const v = el('span', { className: 'valeur', textContent: `${valeur}${unite}` });
    r.addEventListener('input', () => { v.textContent = `${r.value}${unite}`; fn(Number(r.value), cle); });
    return el('span', { className: 'curseur' }, r, v);
  }
  // Une couleur : aucune, une variable du site, ou une couleur libre.
  function couleur(valeur, fn, { aucune = 'Aucune' } = {}) {
    const d = E().doc;
    const perso = valeur && !String(valeur).startsWith('var:');
    const s = el('select');
    s.add(new Option(aucune, ''));
    for (const c of d.couleurs) s.add(new Option(c.nom, `var:${c.id}`));
    s.add(new Option('Couleur libre…', 'perso'));
    s.value = perso ? 'perso' : valeur || '';
    const pastille = el('input', { type: 'color', value: Doc.couleur(d, valeur) || '#ffffff', hidden: !perso });
    s.addEventListener('change', () => {
      if (s.value === 'perso') { pastille.hidden = false; fn(pastille.value); } else fn(s.value);
    });
    pastille.addEventListener('input', () => fn(pastille.value, true));
    const apercu = el('span', { className: 'pastille-couleur', style: `background:${Doc.couleur(d, valeur) || 'transparent'}` });
    return el('span', { className: 'couleur-champ' }, apercu, s, pastille);
  }
  const section = (titre, ...enfants) => el('div', { className: 'insp-section' }, titre ? el('div', { className: 'sous-titre', textContent: titre }) : null, ...enfants);
  const rangee = (...enfants) => el('div', { className: 'rangee' }, ...enfants);

  // --- Inspecteur ---
  function inspecteur() {
    const out = $('#inspecteur');
    const note = App.noteChoisie();
    if (note) return out.replaceChildren(inspecteurNote(note));
    const s = App.selection();
    if (!s || !s.parent) return out.replaceChildren(inspecteurPage());
    out.replaceChildren(...inspecteurNoeud(s.n, s.parent));
  }
  function focusNote() {
    setTimeout(() => { const t = $('#inspecteur textarea'); if (t) t.focus(); }, 30);
  }

  function inspecteurPage() {
    const d = E().doc, p = App.page();
    const alertes = Doc.verifier(d);
    return el('div', {},
      section('Maquette',
        champ('Nom du site', el('input', { type: 'text', value: d.nom, onchange: (e) => App.changer(() => { d.nom = e.target.value.trim() || d.nom; App.titre(); }) })),
        champ('Largeur de dessin (ordinateur)', nombre(d.largeur, (v) => App.changer(() => { d.largeur = v; }), { min: 960, max: 1920, unite: 'px' }))),
      section('Page',
        champ('Nom', el('input', { type: 'text', value: p.nom, onchange: (e) => App.changer(() => { p.nom = e.target.value.trim() || p.nom; }) })),
        champ('Fichier', el('input', { type: 'text', value: p.fichier, disabled: true }), 'Se change dans l\'onglet Pages.')),
      section('Bifrost',
        alertes.length ? el('div', { className: 'alertes' }, ...alertes.map((a) => el('div', { className: 'alerte', textContent: a.texte, onclick: () => { App.allerPage(a.page); App.selectionner(a.id); } })))
          : el('p', { className: 'aide ok', textContent: 'Aucune clé en double : prêt pour l\'export.' })),
      el('p', { className: 'aide', textContent: 'Choisis un élément sur la toile pour le régler. Échap remonte au cadre parent.' }));
  }

  function inspecteurNote(note) {
    const i = App.page().notes.indexOf(note) + 1;
    const t = el('textarea', { rows: 5, value: note.texte, placeholder: 'Ce que tu veux expliquer au client à cet endroit…' });
    t.addEventListener('input', () => { App.changer(() => { note.texte = t.value; }, { fusion: `note-${note.id}`, redessiner: false }); Toile.rendre(); });
    t.addEventListener('change', () => App.rafraichir());
    return el('div', {},
      section(`Annotation ${i}`, champ('Texte', t), el('p', { className: 'aide', textContent: 'Visible dans le PDF client et la présentation, jamais dans le site.' })),
      el('button', { className: 'button small danger large', onclick: () => App.supprimer() }, ico('trash'), ' Supprimer l\'annotation'));
  }

  function inspecteurNoeud(n, parent) {
    // Un réglage qu'on fait glisser ou qu'on tape (fusion) ne redessine que la toile : l'inspecteur reste
    // tel quel, sinon le curseur ou la zone de texte perdraient la souris ou le clavier.
    const set = (fn, fusion) => {
      if (!fusion) return App.changer(fn);
      App.changer(fn, { fusion: `${n.id}-${fusion}`, redessiner: false });
      Toile.rendre();
    };
    const racine = App.page().racine;
    const estSection = parent === racine;
    const blocs = [];
    // En-tête : nom
    const nom = el('input', { type: 'text', value: n.nom, className: 'nom-calque', onchange: () => set(() => { n.nom = nom.value.trim() || n.nom; }) });
    blocs.push(el('div', { className: 'insp-tete' }, ico(ICONES[n.type]), nom, el('span', { className: 'type', textContent: estSection && n.type === 'cadre' ? 'Section' : Doc.NOMS[n.type] })));

    // Place
    if (n.type === 'bloc' && estSection) { /* un bloc posé comme section : il prend toute la largeur */ } else if (estSection) {
      blocs.push(section('Taille',
        rangee(champ('Hauteur', select([['fixe', 'Au moins…'], ['auto', 'Selon le contenu']], n.hauteur, (v) => set(() => { n.hauteur = v; }))),
          n.hauteur === 'fixe' ? champ('Px', nombre(n.hpx, (v) => set(() => { n.hpx = v; }), { min: 20, max: 4000, unite: 'px' })) : null),
        champ('Contenu', puces([['pleine', 'Pleine largeur'], ['centre', 'Centré (1140 px)']], n.contenu, (v) => set(() => { n.contenu = v; })))));
    } else if (parent.disposition === 'libre') {
      blocs.push(section('Place',
        rangee(champ('X', nombre(n.x, (v) => set(() => { n.x = v; }), { pas: 0.5, unite: '%' })), champ('Y', nombre(n.y, (v) => set(() => { n.y = v; }), { unite: 'px' }))),
        rangee(champ('Largeur', nombre(n.l, (v) => set(() => { n.l = v; }), { min: 1, max: 200, pas: 0.5, unite: '%' })),
          champ('Hauteur', nombre(n.h, (v) => set(() => { n.h = v; }), { min: 4, unite: 'px', vide: true }))),
        el('p', { className: 'aide', textContent: 'X et largeur en % du cadre : la mise en page suit la taille de l\'écran.' })));
    } else {
      blocs.push(section('Taille',
        rangee(champ('Largeur', select([['auto', 'Selon le contenu'], ['remplir', 'Remplir'], ['fixe', 'Fixe']], n.largeur, (v) => set(() => { n.largeur = v; }))),
          n.largeur === 'fixe' ? champ('Px', nombre(n.lpx, (v) => set(() => { n.lpx = v; }), { min: 4, unite: 'px' })) : null),
        rangee(champ('Hauteur', select([['auto', 'Selon le contenu'], ['fixe', 'Fixe']], n.hauteur, (v) => set(() => { n.hauteur = v; }))),
          n.hauteur === 'fixe' ? champ('Px', nombre(n.hpx, (v) => set(() => { n.hpx = v; }), { min: 4, unite: 'px' })) : null),
        parent.disposition === 'grille' ? champ('Colonnes occupées', nombre(n.span, (v) => set(() => { n.span = v; }), { min: 1, max: parent.colonnes })) : null));
    }

    // Disposition d'un cadre
    if (n.type === 'cadre') {
      const d = [];
      d.push(puces([['libre', 'Libre', 'Placer chaque élément où tu veux'], ['colonne', 'Colonne', 'Empiler de haut en bas'], ['ligne', 'Ligne', 'Ranger de gauche à droite'], ['grille', 'Grille', 'Des colonnes égales']], n.disposition,
        (v) => set(() => convertirDisposition(n, v))));
      if (n.disposition === 'grille') d.push(champ('Colonnes', nombre(n.colonnes, (v) => set(() => { n.colonnes = v; }), { min: 1, max: 12 })));
      d.push(rangee(
        n.disposition !== 'libre' ? champ('Écart', nombre(n.ecart, (v) => set(() => { n.ecart = v; }), { min: 0, max: 400, unite: 'px' })) : null,
        champ('Marge intérieure', nombre(n.marge, (v) => set(() => { n.marge = v; }), { min: 0, max: 400, unite: 'px' }))));
      if (n.disposition === 'colonne' || n.disposition === 'ligne' || n.disposition === 'grille') {
        d.push(champ('Aligner', puces([['debut', 'Début'], ['centre', 'Centre'], ['fin', 'Fin'], ['etirer', 'Étirer']], n.aligner, (v) => set(() => { n.aligner = v; }))));
        if (n.disposition !== 'grille') d.push(champ('Répartir', puces([['debut', 'Début'], ['centre', 'Centre'], ['fin', 'Fin'], ['entre', 'Espacer']], n.justifier, (v) => set(() => { n.justifier = v; }))));
      }
      if (n.disposition !== 'colonne') d.push(champ('Sur téléphone', puces([['empiler', 'Empiler'], ['garder', 'Garder']], n.telephone, (v) => set(() => { n.telephone = v; }))));
      d.push(rangee(
        champ('Balise', select([['div', 'div'], ['section', 'section'], ['header', 'header (entête)'], ['footer', 'footer (pied)'], ['nav', 'nav'], ['article', 'article'], ['aside', 'aside']], n.balise, (v) => set(() => { n.balise = v; }))),
        champ('Découpe', select([['aucune', 'Aucune'], ...Object.entries(Rendu.LIBELLES_FORMES).filter(([k]) => k !== 'rect')], n.decoupe, (v) => set(() => { n.decoupe = v; })))));
      blocs.push(section('Disposition', ...d));
    }

    // Style
    const st = [];
    if (n.type === 'formulaire') st.push(rangee(champ('Bouton', couleur(n.fond, (v, f) => set(() => { n.fond = v; }, f && 'fond'))), champ('Texte du bouton', couleur(n.couleur, (v, f) => set(() => { n.couleur = v; }, f && 'couleur')))),
      champ('Arrondi', curseur(n.rayon || 0, (v) => set(() => { n.rayon = v; }, 'rayon'), { min: 0, max: 40, unite: ' px' })),
      rangee(champ('Taille du texte', nombre(n.taille, (v) => set(() => { n.taille = v; }), { min: 10, max: 32, unite: 'px' })), champ('Écart', nombre(n.ecart, (v) => set(() => { n.ecart = v; }), { min: 0, max: 80, unite: 'px' }))));
    if (['cadre', 'forme', 'bouton', 'texte'].includes(n.type)) st.push(champ(n.type === 'forme' ? 'Remplissage' : 'Fond', couleur(n.fond, (v, f) => set(() => { n.fond = v; }, f && 'fond'))));
    if (n.type === 'forme') st.push(champ('Forme', select(Object.entries(Rendu.LIBELLES_FORMES), n.forme, (v) => set(() => { n.forme = v; if (Object.values(Rendu.LIBELLES_FORMES).includes(n.nom)) n.nom = Rendu.LIBELLES_FORMES[v]; }))));
    if (['cadre', 'forme', 'bouton', 'image'].includes(n.type)) {
      st.push(rangee(champ('Bordure', nombre(n.bordure, (v) => set(() => { n.bordure = v; }), { min: 0, max: 40, unite: 'px' })),
        n.bordure > 0 ? champ('Couleur', couleur(n.bordureCouleur, (v, f) => set(() => { n.bordureCouleur = v; }, f && 'bordure'))) : null));
      if (n.type !== 'forme' || n.forme === 'rect') st.push(champ('Arrondi', curseur(n.rayon || 0, (v) => set(() => { n.rayon = v; }, 'rayon'), { min: 0, max: 200, unite: ' px' })));
    }
    if (n.type === 'cadre') st.push(champ('Ombre', puces([['aucune', 'Aucune'], ['douce', 'Douce'], ['forte', 'Forte']], n.ombre, (v) => set(() => { n.ombre = v; }))));
    st.push(champ('Opacité', curseur(n.opacite ?? 100, (v) => set(() => { n.opacite = v; }, 'opacite'), { min: 0, max: 100, unite: ' %' })));
    if (n.type !== 'bloc') blocs.push(section('Style', ...st));
    if (n.type === 'forme') blocs.push(el('button', { className: 'button small large', title: 'La forme devient un cadre découpé : ce que tu y mets (photo, texte) prend sa forme', onclick: () => set(() => {
      n.type = 'cadre';
      Object.assign(n, { ...structuredClone(Doc.DEFAUTS.cadre), ...n, decoupe: n.forme === 'rect' ? 'aucune' : n.forme, disposition: 'libre', marge: 0, enfants: [] });
      delete n.forme;
    }) }, ico('symbol-namespace'), ' Utiliser comme cadre'));

    // Texte
    if (n.type === 'texte' || n.type === 'bouton' || n.type === 'menu') {
      const t = [];
      if (n.type !== 'menu') {
        const zone = el('textarea', { rows: n.type === 'texte' ? 4 : 2, value: n.texte });
        zone.addEventListener('input', () => set(() => { n.texte = zone.value; }, 'texte'));
        t.push(champ('Contenu', zone));
      }
      if (n.type === 'texte') t.push(rangee(champ('Niveau', select([['h1', 'Titre 1'], ['h2', 'Titre 2'], ['h3', 'Titre 3'], ['h4', 'Titre 4'], ['p', 'Paragraphe']], n.niveau, (v) => set(() => {
        n.niveau = v;
        if (v !== 'p') { n.police = 'titres'; n.graisse = Math.max(n.graisse, 700); }
      }))), champ('Police', select([['titres', 'Des titres'], ['texte', 'Du texte']], n.police, (v) => set(() => { n.police = v; })))));
      t.push(rangee(champ('Taille', nombre(n.taille, (v) => set(() => { n.taille = v; }), { min: 8, max: 200, unite: 'px' })),
        champ('Graisse', select([[300, 'Fine'], [400, 'Normale'], [500, 'Moyenne'], [600, 'Demi-gras'], [700, 'Gras'], [800, 'Très gras']], n.graisse, (v) => set(() => { n.graisse = Number(v); })))));
      t.push(champ('Couleur', couleur(n.couleur, (v, f) => set(() => { n.couleur = v; }, f && 'couleur'), { aucune: 'Couleur du texte du site' })));
      if (n.type === 'texte') {
        t.push(champ('Alignement', puces([['gauche', 'Gauche'], ['centre', 'Centre'], ['droite', 'Droite'], ['justifie', 'Justifié']], n.alignement, (v) => set(() => { n.alignement = v; }))));
        t.push(champ('Interligne', curseur(n.interligne, (v) => set(() => { n.interligne = v; }, 'interligne'), { min: 0.9, max: 2.4, pas: 0.05 })));
      }
      if (n.type === 'menu') {
        t.push(champ('Écart entre les liens', nombre(n.ecart, (v) => set(() => { n.ecart = v; }), { min: 0, max: 120, unite: 'px' })));
        t.push(el('label', { className: 'case' }, el('input', { type: 'checkbox', checked: n.burger, onchange: (e) => set(() => { n.burger = e.target.checked; }) }), ' Sur téléphone, replier derrière ☰'));
      }
      blocs.push(section(n.type === 'menu' ? 'Menu (toutes les pages)' : 'Texte', ...t));
    }

    if (n.type === 'formulaire') blocs.push(...inspecteurFormulaire(n, set));
    if (n.type === 'bloc') {
      blocs.push(section('Bloc Bifrost',
        el('p', { className: 'aide', textContent: `« ${n.source || n.nom} », gardé tel quel : ses textes et photos se modifient dans Bifrost ou dans Rune, après l'export. Il se range comme une section.` })));
    }

    // Lien d'un bouton
    if (n.type === 'bouton') {
      const choix = [['', 'Aucun'], ...E().doc.pages.map((p) => [`page:${p.id}`, `Page : ${p.nom}`]), ['url', 'Adresse web…']];
      const estUrl = n.lien && !String(n.lien).startsWith('page:');
      const url = el('input', { type: 'text', value: estUrl ? n.lien : '', placeholder: 'https://… ou tel:… ou mailto:…', hidden: !estUrl, onchange: () => set(() => { n.lien = url.value.trim(); }) });
      blocs.push(section('Lien', select(choix, estUrl ? 'url' : n.lien, (v) => {
        if (v === 'url') { url.hidden = false; url.focus(); } else set(() => { n.lien = v; });
      }), url,
      champ('Au survol de la souris', select([['aucun', 'Rien'], ['eclaircir', 'S\'éclaircit'], ['assombrir', 'S\'assombrit'], ['soulever', 'Se soulève'], ['inverser', 'Couleurs inversées']], n.survol || 'aucun', (v) => set(() => { n.survol = v; })))));
    }

    // Image
    if (n.type === 'image') {
      const img = E().doc.images[n.image];
      blocs.push(section('Image',
        el('div', { className: 'image-apercu' }, img ? el('img', { src: img.data, alt: '' }) : el('span', { textContent: 'Aucune image (zone d\'attente)' })),
        rangee(el('button', { className: 'button small', onclick: async () => { const f = await choisirFichierImage(); if (f) Toile.mettreImage(n.id, f); } }, ico('folder-opened'), img ? ' Changer' : ' Choisir'),
          img ? el('button', { className: 'button small', onclick: () => set(() => { n.image = ''; }) }, ico('close'), ' Retirer') : null),
        img ? el('button', { className: 'button small large', title: 'Ouvre la photo dans Skald : quand tu l\'enregistres là-bas, elle se met à jour ici', onclick: async () => {
          try { await window.drog.ouvrirDansSkald(n.image, img.data, img.nom); notify('Ouverte dans Skald : enregistre-la (Ctrl+S) pour la mettre à jour ici'); } catch (err) { notify(err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 'error'); }
        } }, ico('edit'), ' Retoucher dans Skald') : null,
        champ('Remplir', puces([['couvrir', 'Couvrir (recadre)'], ['contenir', 'Contenir (entière)']], n.ajustement, (v) => set(() => { n.ajustement = v; }))),
        champ('Zoom', curseur(n.zoom, (v) => set(() => { n.zoom = v; }, 'zoom'), { min: 50, max: 300, unite: ' %' })),
        champ('Cadrage horizontal', curseur(n.px, (v) => set(() => { n.px = v; }, 'px'), { min: 0, max: 100, unite: ' %' })),
        champ('Cadrage vertical', curseur(n.py, (v) => set(() => { n.py = v; }, 'py'), { min: 0, max: 100, unite: ' %' })),
        champ('Rotation', curseur(n.rotation, (v) => set(() => { n.rotation = v; }, 'rotation'), { min: -180, max: 180, unite: '°' })),
        champ('Texte de remplacement (alt)', el('input', { type: 'text', value: n.alt, onchange: (e) => set(() => { n.alt = e.target.value; }) }))));
    }

    // Bifrost
    const bf = n.bf || { cle: '', type: '' };
    const page = App.page();
    const suggestion = () => {
      const parentListe = [...Doc.parcourir(racine)].find((x) => x.n.bf && x.n.bf.type === 'liste' && x.n.enfants.some((e) => Doc.contient(e, n.id)) && x.n.id !== n.id);
      const base = Doc.slug(n.nom).replace(/-/g, '_');
      return parentListe ? base : `${page.fichier === 'index.html' ? 'accueil' : Doc.slug(page.nom)}.${base}`;
    };
    const typeParDefaut = { texte: 'texte', image: 'image', bouton: 'lien', cadre: 'liste' }[n.type] || 'texte';
    const cle = el('input', { type: 'text', value: bf.cle, placeholder: suggestion(), onchange: () => set(() => {
      const v = cle.value.trim();
      n.bf = v ? { cle: v, type: bf.type || typeParDefaut } : null;
    }) });
    const typesPossibles = TYPES_BF.filter(([v]) => v === '' || ({ texte: ['texte', 'riche'], image: ['image'], bouton: ['lien', 'texte'], cadre: ['liste', 'riche'], forme: [], menu: [] }[n.type] || []).includes(v));
    const alertes = Doc.verifier(E().doc).filter((a) => a.id === n.id);
    blocs.push(section('Bifrost',
      typesPossibles.length > 1 ? el('div', { className: 'bf-zone' },
        champ('Le client peut modifier', select(typesPossibles, bf.cle ? bf.type : '', (v) => set(() => {
          n.bf = v ? { cle: bf.cle || suggestion(), type: v } : null;
        }))),
        n.bf ? champ('Clé', cle, n.bf.type === 'liste' ? 'Chaque élément du cadre devient un élément de la liste.' : null) : null,
        ...alertes.map((a) => el('div', { className: 'alerte', textContent: a.texte })))
        : el('p', { className: 'aide', textContent: n.type === 'menu' ? 'Chaque lien du menu est modifiable (menu.<page>).' : n.type === 'formulaire' ? 'Les messages arrivent dans Bifrost (formulaire « ' + n.cle + ' »).' : n.type === 'bloc' ? 'Déjà flaggé par Bifrost.' : 'Décoratif : rien à modifier pour le client.' }),
      n.type === 'cadre' ? el('button', { className: 'button small large', title: 'Le range dans « Mes blocs » de ta bibliothèque Bifrost : tu le retrouves dans Drög, Rune et le mode dev de Bifrost', onclick: () => Blocs.enregistrer(n) }, ico('package'), ' Enregistrer comme bloc') : null));

    // Téléphone et actions
    blocs.push(section('Téléphone', el('label', { className: 'case' }, el('input', { type: 'checkbox', checked: n.masqueTel, onchange: (e) => set(() => { n.masqueTel = e.target.checked; }) }), ' Masquer sur téléphone')));
    blocs.push(el('div', { className: 'insp-actions' },
      el('button', { className: 'button small', title: 'Ctrl+D', onclick: () => App.dupliquer() }, ico('copy'), ' Dupliquer'),
      el('button', { className: 'button small danger', title: 'Suppr', onclick: () => App.supprimer() }, ico('trash'), ' Supprimer')));
    return blocs;
  }

  // Les champs d'un formulaire : libellé, type, obligatoire ; ajouter, retirer, monter.
  function inspecteurFormulaire(n, set) {
    const TYPES = [['texte', 'Texte court'], ['email', 'E-mail'], ['tel', 'Téléphone'], ['message', 'Message (plusieurs lignes)']];
    const lignes = n.champs.map((ch, i) => el('div', { className: 'champ-form' },
      el('input', { type: 'text', value: ch.libelle, onchange: (e) => set(() => { ch.libelle = e.target.value.trim() || ch.libelle; }) }),
      select(TYPES, ch.type, (v) => set(() => { ch.type = v; })),
      el('label', { className: 'case', title: 'Obligatoire' }, el('input', { type: 'checkbox', checked: ch.requis, onchange: (e) => set(() => { ch.requis = e.target.checked; }) }), ' *'),
      i > 0 ? bouton('arrow-up', 'Monter', () => set(() => { n.champs.splice(i, 1); n.champs.splice(i - 1, 0, ch); })) : el('span'),
      n.champs.length > 1 ? bouton('trash', 'Retirer', () => set(() => { n.champs.splice(i, 1); })) : el('span')));
    return [section('Formulaire',
      champ('Nom (dans Bifrost)', el('input', { type: 'text', value: n.cle, onchange: (e) => set(() => { n.cle = e.target.value.trim(); }) }), 'Les messages de ce formulaire arrivent sous ce nom.'),
      el('div', { className: 'sous-titre', textContent: 'Champs' }), ...lignes,
      el('button', { className: 'button small large', onclick: () => set(() => { n.champs.push({ libelle: 'Champ', type: 'texte', requis: false }); }) }, ico('add'), ' Ajouter un champ'),
      champ('Bouton d\'envoi', el('input', { type: 'text', value: n.envoyer, onchange: (e) => set(() => { n.envoyer = e.target.value.trim() || n.envoyer; }) })),
      champ('Page de remerciement', select([['', 'Message de Bifrost'], ...E().doc.pages.map((p) => [p.fichier, p.nom])], n.merci || '', (v) => set(() => { n.merci = v; }))))];
  }

  // Passer un cadre d'une disposition à l'autre en gardant ses enfants à peu près à leur place.
  function convertirDisposition(n, v) {
    const avant = n.disposition;
    if (avant === v) return;
    n.disposition = v;
    if (v === 'libre') {
      // On fige la place actuelle : chacun garde sa position à l'écran.
      const parentEl = Toile.largeurInterieure(n.id) || 1000;
      let y = n.marge || 0;
      for (const e of n.enfants) {
        e.x = 2; e.y = y; e.l = e.largeur === 'fixe' ? arrondi(Math.min(96, (e.lpx / parentEl) * 100)) : 60;
        e.h = e.type === 'texte' || e.type === 'menu' ? null : e.hpx || 120;
        y += (e.h || 40) + (n.ecart || 16);
      }
      n.hauteur = 'fixe';
      n.hpx = Math.max(n.hpx || 0, y + (n.marge || 0));
    } else if (avant === 'libre') {
      n.enfants.sort((a, b) => a.y - b.y || a.x - b.x);
      for (const e of n.enfants) {
        if (e.type === 'texte') e.largeur = 'remplir';
        else if (e.type !== 'bouton' && e.type !== 'menu') { e.largeur = 'fixe'; e.lpx = Math.round((e.l / 100) * (Toile.largeurInterieure(n.id) || 1000)); e.hauteur = 'fixe'; e.hpx = e.h || 120; }
      }
      if (n.hauteur === 'fixe' && n.enfants.length) n.hauteur = 'auto';
    }
  }

  // Le petit menu des formes (outil U, clic droit ou second clic).
  function menuFormes(ancre) {
    const r = ancre.getBoundingClientRect();
    const menu = el('div', { className: 'menu', style: `left:${r.right + 6}px;top:${r.top}px` },
      ...Object.entries(Rendu.LIBELLES_FORMES).map(([k, l]) => el('button', { className: `menu-item${E().forme === k ? ' on' : ''}`, onclick: () => { E().forme = k; App.choisirOutil('forme'); menu.remove(); } }, apercuForme(k), el('span', { textContent: l }))));
    document.body.append(menu);
    setTimeout(() => document.addEventListener('pointerdown', (e) => { if (!menu.contains(e.target)) menu.remove(); }, { once: true }), 0);
  }
  function apercuForme(k) {
    const ns = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(ns, 'svg');
    s.setAttribute('viewBox', '0 0 100 100');
    s.classList.add('apercu-forme');
    let f;
    if (k === 'rect') { f = document.createElementNS(ns, 'rect'); f.setAttribute('x', 8); f.setAttribute('y', 8); f.setAttribute('width', 84); f.setAttribute('height', 84); } else if (k === 'ellipse') { f = document.createElementNS(ns, 'ellipse'); f.setAttribute('cx', 50); f.setAttribute('cy', 50); f.setAttribute('rx', 44); f.setAttribute('ry', 44); } else { f = document.createElementNS(ns, 'polygon'); f.setAttribute('points', Rendu.FORMES[k].map((p) => p.join(',')).join(' ')); }
    s.append(f);
    return s;
  }

  const ouvrirOnglet = (o) => { onglet = o; rendre(); };
  return { init, rendre, menuFormes, focusNote, ouvrirOnglet, champ, section, bouton, select };
})();
