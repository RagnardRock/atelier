// Transformer une maquette en vrai HTML + CSS. C'est le même code pour :
// - la toile de l'éditeur (mode 'editeur' : data-id sur chaque élément, @container pour que la planche
//   réagisse à SA largeur et pas à celle de la fenêtre) ;
// - les exports (mode 'export' : @media, classes lisibles, flags Bifrost, images en fichiers).
// Ce que tu vois dans Drög est donc exactement ce qui part dans Rune.
//
// Les largeurs d'écran : ordinateur (largeur du document, 1280), tablette ≤ 1024, téléphone ≤ 640.
// Sur téléphone, un cadre « libre » ou en ligne réglé sur « empiler » range ses éléments en colonne
// (dans l'ordre de haut en bas), sinon des éléments placés au pixel se chevaucheraient.

const Rendu = (() => {
  const TAB = 1024, TEL = 640;
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const n2 = (v) => Math.round(Number(v) * 100) / 100;

  // Les formes, en points (en %) sur un carré de 100 : servent au SVG d'une forme et au clip-path d'un cadre découpé.
  function etoile(branches = 5, creux = 0.42) {
    const pts = [];
    for (let i = 0; i < branches * 2; i++) {
      const r = i % 2 ? 50 * creux : 50;
      const a = -Math.PI / 2 + (i * Math.PI) / branches;
      pts.push([n2(50 + r * Math.cos(a)), n2(50 + r * Math.sin(a) * 1.05 + 2.5)]);
    }
    return pts;
  }
  const FORMES = {
    rect: null,
    ellipse: null,
    etoile: etoile(),
    triangle: [[50, 0], [100, 100], [0, 100]],
    losange: [[50, 0], [100, 50], [50, 100], [0, 50]],
    hexagone: [[25, 0], [75, 0], [100, 50], [75, 100], [25, 100], [0, 50]],
    fleche: [[0, 30], [60, 30], [60, 5], [100, 50], [60, 95], [60, 70], [0, 70]],
    bulle: [[0, 0], [100, 0], [100, 75], [35, 75], [15, 100], [18, 75], [0, 75]],
  };
  const LIBELLES_FORMES = { rect: 'Rectangle', ellipse: 'Ellipse', etoile: 'Étoile', triangle: 'Triangle', losange: 'Losange', hexagone: 'Hexagone', fleche: 'Flèche', bulle: 'Bulle' };
  function clipPath(forme) {
    if (forme === 'ellipse') return 'ellipse(50% 50% at 50% 50%)';
    const p = FORMES[forme];
    return p ? `polygon(${p.map(([x, y]) => `${x}% ${y}%`).join(', ')})` : null;
  }

  const OMBRES = { aucune: 'none', douce: '0 6px 24px rgba(0,0,0,.10)', forte: '0 14px 40px rgba(0,0,0,.25)' };
  const ALIGN = { debut: 'flex-start', centre: 'center', fin: 'flex-end', etirer: 'stretch', entre: 'space-between' };
  const TEXTE_ALIGN = { gauche: 'left', centre: 'center', droite: 'right', justifie: 'justify' };

  // La largeur de dessin de chaque élément (vue ordinateur), pour garder les proportions des images sur téléphone.
  function mesurer(racine, W) {
    const largeurs = new Map();
    const visiter = (n, largeur) => {
      largeurs.set(n.id, largeur);
      if (!n.enfants) return;
      const interieur = Math.max(40, (n.contenu === 'centre' ? Math.min(largeur, 1140) : largeur) - 2 * (n.marge || 0));
      for (const e of n.enfants) {
        let l;
        if (n.disposition === 'libre') l = interieur * (e.l || 0) / 100;
        else if (n.disposition === 'grille') l = (interieur - (n.colonnes - 1) * n.ecart) / Math.max(1, n.colonnes) * (e.span || 1);
        else if (e.largeur === 'fixe') l = Math.min(e.lpx, interieur);
        else if (n.disposition === 'colonne' && (e.largeur === 'remplir' || e.type === 'cadre')) l = interieur;
        else l = Math.min(interieur, e.lpx || interieur / 2);
        visiter(e, l);
      }
    };
    visiter(racine, W);
    return largeurs;
  }

  function preparer(d, page, opts) {
    const o = { mode: 'editeur', rendu: 'final', images: 'data', notes: false, classes: null, ...opts };
    o.coul = (v) => {
      if (!v) return null;
      if (String(v).startsWith('var:')) {
        const id = v.slice(4);
        if (!o.repli) return `var(--c-${id})`;
        const c = d.couleurs.find((x) => x.id === id);
        return c ? `var(--c-${id}, ${c.valeur})` : `var(--c-${id})`;
      }
      return v;
    };
    o.largeurs = mesurer(page.racine, d.largeur || 1280);
    // Noms de classe lisibles à l'export (« accueil-titre »), uniques dans tout le site.
    o.classes = o.classes || new Map();
    o.utilisees = o.utilisees || new Set();
    // Dans une liste Bifrost, les éléments se ressemblent : ils partagent leurs classes (celles du premier),
    // pour qu'un élément ajouté par le client ait le même style.
    o.partage = new Map();
    o.classe = (n) => {
      if (o.mode === 'editeur') return `n-${n.id}`;
      const cle = o.partage.get(n.id);
      if (cle && o.classes.has(cle)) return o.classes.get(cle);
      if (!o.classes.has(n.id)) {
        const base = (o.prefixe || '') + Doc.slug(n.nom, n.type);
        let c = base, i = 2;
        while (o.utilisees.has(c)) c = `${base}-${i++}`;
        o.utilisees.add(c);
        o.classes.set(n.id, c);
      }
      return o.classes.get(n.id);
    };
    o.requete = (max) => (o.mode === 'editeur' ? `@container drog (max-width: ${max}px)` : `@media (max-width: ${max}px)`);
    return o;
  }

  // --- CSS d'un élément : { base, tab, tel } (listes de déclarations) ---
  function css(n, parent, o, d) {
    const base = [], tab = [], tel = [];
    const empile = parent && parent.telephone !== 'garder';
    // Sa place dans le parent
    if (parent) {
      if (parent.disposition === 'libre') {
        base.push('position: absolute', `left: ${n2(n.x)}%`, `top: ${Math.round(n.y)}px`, `width: ${n2(n.l)}%`);
        if (n.h) base.push(`height: ${Math.round(n.h)}px`);
        if (empile) {
          tel.push('position: relative', 'left: auto', 'top: auto', 'width: 100%');
          const lpx = o.largeurs.get(n.id) || 0;
          if ((n.type === 'image' || n.type === 'forme' || (n.type === 'cadre' && n.decoupe && n.decoupe !== 'aucune')) && n.h && lpx) tel.push('height: auto', `aspect-ratio: ${Math.round(lpx)} / ${Math.round(n.h)}`);
          else if (n.type === 'bouton') tel.push('width: auto', 'align-self: flex-start');
          else if (n.type !== 'cadre') tel.push('height: auto');
        }
      } else {
        base.push('position: relative');
        if (n.largeur === 'fixe') base.push(`width: ${Math.round(n.lpx)}px`, 'max-width: 100%');
        else if (n.largeur === 'remplir') base.push(parent.disposition === 'ligne' ? 'flex: 1 1 0' : 'width: 100%', parent.disposition === 'ligne' ? 'min-width: 0' : 'align-self: stretch');
        else if (n.type === 'image' || n.type === 'forme') base.push(`width: ${Math.round(n.lpx || 240)}px`, 'max-width: 100%');
        if (n.hauteur === 'fixe') base.push(`${n.type === 'cadre' ? 'min-height' : 'height'}: ${Math.round(n.hpx)}px`);
        else if (n.type === 'image' || n.type === 'forme') base.push(`height: ${Math.round(n.hpx || 160)}px`);
        if (parent.disposition === 'grille' && n.span > 1) {
          base.push(`grid-column: span ${Math.min(n.span, parent.colonnes)}`);
          tab.push(`grid-column: span ${Math.min(n.span, 2)}`);
          if (empile) tel.push('grid-column: auto');
        }
        if (parent.disposition === 'ligne' && empile && n.largeur !== 'fixe') tel.push('width: 100%', 'flex: none');
      }
    }
    if (n.masqueTel) tel.push('display: none');
    if (n.opacite != null && n.opacite < 100) base.push(`opacity: ${n.opacite / 100}`);

    const fond = o.coul(n.fond);
    const bordure = n.bordure > 0 ? `${n.bordure}px solid ${o.coul(n.bordureCouleur) || '#999'}` : null;
    if (n.type === 'cadre') {
      if (!parent) base.push('position: relative', 'width: 100%');
      if (n.disposition === 'libre') {
        if (parent && parent.disposition === 'libre') { /* hauteur déjà posée */ } else if (n.hauteur !== 'fixe') base.push(`min-height: ${Math.round(n.hpx || 200)}px`);
        if (empile || !parent) tel.push('display: flex', 'flex-direction: column', `gap: ${n.ecart || 16}px`, 'min-height: 0', 'height: auto');
      } else if (n.disposition === 'grille') {
        base.push('display: grid', `grid-template-columns: repeat(${Math.max(1, n.colonnes)}, minmax(0, 1fr))`, `gap: ${n.ecart}px`, `align-items: ${ALIGN[n.aligner] || 'start'}`);
        if (n.colonnes > 2) tab.push('grid-template-columns: repeat(2, minmax(0, 1fr))');
        if (n.telephone !== 'garder') tel.push('grid-template-columns: minmax(0, 1fr)');
      } else {
        base.push('display: flex', `flex-direction: ${n.disposition === 'ligne' ? 'row' : 'column'}`, `gap: ${n.ecart}px`,
          `align-items: ${ALIGN[n.aligner] || 'flex-start'}`, `justify-content: ${ALIGN[n.justifier] || 'flex-start'}`);
        if (n.disposition === 'ligne' && n.telephone !== 'garder') tel.push('flex-direction: column', 'align-items: stretch');
      }
      const m = Math.round(n.marge || 0);
      if (n.contenu === 'centre') base.push(`padding: ${m}px max(${m}px, calc((100% - 1140px) / 2))`);
      else if (m) base.push(`padding: ${m}px`);
      if (m > 24) tel.push(`padding: ${Math.round(m * 0.6)}px ${Math.min(m, 20)}px`);
      if (fond) base.push(`background: ${fond}`);
      if (bordure) base.push(`border: ${bordure}`);
      if (n.rayon) base.push(`border-radius: ${n.rayon}px`);
      if (n.ombre && n.ombre !== 'aucune') base.push(`box-shadow: ${OMBRES[n.ombre]}`);
      const clip = clipPath(n.decoupe);
      if (clip) base.push(`clip-path: ${clip}`);
      if (clip || n.rayon) base.push('overflow: hidden');
    } else if (n.type === 'texte') {
      base.push('margin: 0', `font-family: var(--police-${n.police === 'titres' ? 'titres' : 'texte'})`, `font-size: ${n.taille}px`, `font-weight: ${n.graisse}`,
        `line-height: ${n.interligne}`, `text-align: ${TEXTE_ALIGN[n.alignement] || 'left'}`, 'overflow-wrap: anywhere');
      const c = o.coul(n.couleur);
      if (c) base.push(`color: ${c}`);
      if (fond) base.push(`background: ${fond}`);
      if (n.taille > 40) tab.push(`font-size: ${Math.round(n.taille * 0.85)}px`);
      if (n.taille > 26) tel.push(`font-size: ${Math.max(24, Math.round(n.taille * 0.68))}px`);
    } else if (n.type === 'image') {
      base.push('overflow: hidden');
      if (n.rayon) base.push(`border-radius: ${n.rayon}px`);
      if (bordure) base.push(`border: ${bordure}`);
    } else if (n.type === 'forme') {
      if (n.forme === 'rect' && n.rayon) base.push(`border-radius: ${n.rayon}px`);
    } else if (n.type === 'bouton') {
      base.push('display: inline-flex', 'align-items: center', 'justify-content: center', 'text-align: center', 'padding: .75em 1.4em',
        `font-family: var(--police-texte)`, `font-size: ${n.taille}px`, `font-weight: ${n.graisse}`, 'text-decoration: none', 'line-height: 1.2', 'cursor: pointer');
      if (fond) base.push(`background: ${fond}`);
      const c = o.coul(n.couleur);
      if (c) base.push(`color: ${c}`);
      if (n.rayon) base.push(`border-radius: ${n.rayon}px`);
      base.push(bordure ? `border: ${bordure}` : 'border: 0');
      if (n.survol && n.survol !== 'aucun') base.push('transition: filter .15s, transform .15s, box-shadow .15s, background .15s, color .15s');
    } else if (n.type === 'formulaire') {
      base.push('display: flex', 'flex-direction: column', `gap: ${n.ecart}px`, 'font-family: var(--police-texte)', `font-size: ${n.taille}px`, 'margin: 0');
    } else if (n.type === 'menu') {
      base.push(`font-family: var(--police-texte)`, `font-size: ${n.taille}px`, `font-weight: ${n.graisse}`);
      const c = o.coul(n.couleur);
      if (c) base.push(`color: ${c}`);
    }
    return { base, tab, tel };
  }

  // Règles supplémentaires (enfants internes : img, svg, liens du menu).
  function cssInterne(n, o) {
    const c = `.${o.classe(n)}`;
    if (n.type === 'image') {
      const z = (n.zoom || 100) / 100, r = n.rotation || 0;
      const t = z !== 1 || r ? `; transform: ${r ? `rotate(${r}deg) ` : ''}${z !== 1 ? `scale(${z})` : ''}`.replace(/ $/, '') : '';
      return [`${c} img { display: block; width: 100%; height: 100%; object-fit: ${n.ajustement === 'contenir' ? 'contain' : 'cover'}; object-position: ${n.px}% ${n.py}%${t}; }`];
    }
    if (n.type === 'forme') {
      const fond = o.coul(n.fond) || 'transparent';
      const trait = n.bordure > 0 ? `; stroke: ${o.coul(n.bordureCouleur) || '#333'}; stroke-width: ${n.bordure}px; vector-effect: non-scaling-stroke` : '';
      return [`${c} svg { display: block; width: 100%; height: 100%; overflow: visible; }`, `${c} svg > * { fill: ${fond}${trait}; }`];
    }
    if (n.type === 'menu') {
      const r = [`${c} ul { display: flex; flex-wrap: wrap; gap: 8px ${n.ecart}px; margin: 0; padding: 0; list-style: none; }`, `${c} a { color: inherit; text-decoration: none; }`, `${c} a[aria-current] { text-decoration: underline; text-underline-offset: 4px; }`];
      if (n.burger) r.push(`${c} > input, ${c} > label { display: none; }`, `${c} > label { cursor: pointer; font-size: 1.7em; line-height: 1; user-select: none; }`);
      return r;
    }
    if (n.type === 'bouton' && n.survol && n.survol !== 'aucun') {
      const fond = o.coul(n.fond) || 'transparent', coul = o.coul(n.couleur) || 'inherit';
      const effet = {
        eclaircir: 'filter: brightness(1.1)',
        assombrir: 'filter: brightness(.88)',
        soulever: 'transform: translateY(-2px); box-shadow: 0 8px 20px rgba(0,0,0,.18)',
        inverser: `background: ${coul === 'inherit' ? 'transparent' : coul}; color: ${fond}; box-shadow: inset 0 0 0 2px ${fond}`,
      }[n.survol];
      return effet ? [`${c}:hover { ${effet}; }`] : [];
    }
    if (n.type === 'formulaire') {
      const fond = o.coul(n.fond) || '#333', coul = o.coul(n.couleur) || '#fff';
      return [
        `${c} label { display: flex; flex-direction: column; gap: 6px; font-weight: 600; }`,
        `${c} input, ${c} textarea { font: inherit; font-weight: 400; padding: .7em .85em; border: 1px solid #c8ccd2; border-radius: ${n.rayon}px; background: #fff; color: #222; width: 100%; box-sizing: border-box; }`,
        `${c} textarea { min-height: 7em; resize: vertical; }`,
        `${c} button { align-self: flex-start; font: inherit; font-weight: 700; padding: .75em 1.5em; border: 0; border-radius: ${n.rayon}px; background: ${fond}; color: ${coul}; cursor: pointer; }`,
        `${c} button:hover { filter: brightness(1.1); }`,
      ];
    }
    return [];
  }

  // --- HTML d'un élément ---
  function attributs(n, o, extra = '') {
    let a = ` class="${o.classe(n)}"`;
    if (o.mode === 'editeur') a += ` data-id="${n.id}"`;
    if (o.mode === 'editeur' || o.rendu !== 'final') a += ` data-t="${n.type}"`;
    if (o.mode === 'export' && n.bf && n.bf.cle && n.bf.type !== 'liste') {
      a += ` data-bf="${esc(n.bf.cle)}"`;
      if (n.bf.type === 'riche') a += ' data-bf-type="riche"';
    }
    if (o.mode === 'export' && n.bf && n.bf.type === 'liste' && n.bf.cle) a += ` data-bf-liste="${esc(n.bf.cle)}"`;
    if (o.mode === 'export' && o.elementDeListe) a += ' data-bf-element';
    if (o.mode === 'export' && o.ancres && o.ancres.has(n.id)) a += ` data-ancre="${n.id}"`;
    if (o.mode === 'export' && n.type === 'formulaire' && n.cle) a += ` data-bf-formulaire="${esc(n.cle)}"${n.merci ? ` data-bf-merci="${esc(n.merci)}"` : ''}`;
    return a + extra;
  }

  function srcImage(d, n, o) {
    const img = d.images[n.image];
    if (!img) return null;
    if (o.images === 'fichiers') return `assets/images/${esc(img.fichier || img.nom)}`;
    return img.data;
  }

  function lienPage(d, n, o) {
    if (!n.lien) return null;
    if (String(n.lien).startsWith('page:')) {
      const p = d.pages.find((x) => x.id === n.lien.slice(5));
      return p ? { href: p.fichier, page: p.id } : null;
    }
    return { href: n.lien };
  }

  function html(d, page, n, parent, o, regles, ind) {
    const { base, tab, tel } = css(n, parent, o, d);
    const sel = `.${o.classe(n)}`;
    if (base.length) regles.base.push(`${sel} { ${base.join('; ')}; }`);
    if (tab.length) regles.tab.push(`${sel} { ${tab.join('; ')}; }`);
    if (tel.length) regles.tel.push(`${sel} { ${tel.join('; ')}; }`);
    regles.base.push(...cssInterne(n, o));
    // Sur téléphone, un cadre libre empilé range ses éléments de haut en bas.
    if (n.type === 'cadre' && n.disposition === 'libre' && n.telephone !== 'garder' && n.enfants.length > 1) {
      [...n.enfants].sort((a, b) => a.y - b.y || a.x - b.x).forEach((e, i) => regles.tel.push(`.${o.classe(e)} { order: ${i}; }`));
    }
    const pad = '  '.repeat(ind);
    const dansListe = o.elementDeListe;
    o.elementDeListe = false;
    let out;
    if (n.type === 'cadre') {
      const balise = parent ? (['section', 'header', 'footer', 'nav', 'article', 'aside', 'div'].includes(n.balise) ? n.balise : 'div') : 'div';
      const estListe = n.bf && n.bf.type === 'liste';
      if (estListe && o.mode !== 'editeur') {
        // Chaque élément (et ce qu'il contient, par position) prend la classe de son équivalent dans le premier élément.
        const modele = n.enfants[0];
        const lier = (a, b) => {
          if (!a || !b || a.type !== b.type) return;
          if (a !== b) o.partage.set(b.id, a.id);
          (b.enfants || []).forEach((e, i) => lier((a.enfants || [])[i], e));
        };
        for (const e of n.enfants) lier(modele, e);
      }
      const enfants = n.enfants.map((e) => { o.elementDeListe = estListe; return html(d, page, e, n, o, regles, ind + 1); }).join('\n');
      o.elementDeListe = dansListe;
      out = `${pad}<${balise}${attributs(n, o)}>${enfants ? `\n${enfants}\n${pad}` : ''}</${balise}>`;
    } else if (n.type === 'texte') {
      const b = ['h1', 'h2', 'h3', 'h4', 'p'].includes(n.niveau) ? n.niveau : 'p';
      out = `${pad}<${b}${attributs(n, o)}>${esc(n.texte).replace(/\n/g, '<br>')}</${b}>`;
    } else if (n.type === 'image') {
      const src = srcImage(d, n, o);
      const imgBf = o.mode === 'export' && n.bf && n.bf.cle ? ` data-bf="${esc(n.bf.cle)}"` : '';
      const enveloppe = attributs({ ...n, bf: null }, o);
      const s = src || (o.mode === 'export' ? (o.images === 'fichiers' ? 'assets/images/attente.svg' : ATTENTE) : '');
      out = s ? `${pad}<div${enveloppe}><img src="${s}" alt="${esc(n.alt)}"${imgBf}></div>` : `${pad}<div${enveloppe} data-vide=""></div>`;
    } else if (n.type === 'forme') {
      const f = n.forme === 'ellipse' ? '<ellipse cx="50" cy="50" rx="50" ry="50"/>'
        : FORMES[n.forme] ? `<polygon points="${FORMES[n.forme].map((p) => p.join(',')).join(' ')}"/>`
          : `<rect x="0" y="0" width="100" height="100"/>`;
      out = `${pad}<div${attributs(n, o)}><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${f}</svg></div>`;
    } else if (n.type === 'bouton') {
      const l = lienPage(d, n, o);
      const href = l ? ` href="${esc(l.href)}"` : ' href="#"';
      const nav = l && l.page && o.mode !== 'export' ? ` data-page="${l.page}"` : '';
      out = `${pad}<a${attributs(n, o, href + nav)}>${esc(n.texte)}</a>`;
    } else if (n.type === 'menu') {
      const liens = d.pages.map((p) => {
        const courant = p.id === page.id ? ' aria-current="page"' : '';
        const bf = o.mode === 'export' ? ` data-bf="menu.${Doc.slug(p.nom)}"` : '';
        const nav = o.mode !== 'export' ? ` data-page="${p.id}"` : '';
        return `${pad}    <li><a href="${esc(p.fichier)}"${bf}${courant}${nav}>${esc(p.nom)}</a></li>`;
      }).join('\n');
      let burger = '';
      if (n.burger) {
        // Sur téléphone, les liens se replient derrière ☰ (sans script : une case à cocher et son libellé).
        const c = `.${o.classe(n)}`, id = `${o.classe(n)}-ouvrir`;
        burger = `${pad}  <input type="checkbox" id="${id}" aria-hidden="true">\n${pad}  <label for="${id}" aria-label="Ouvrir le menu">☰</label>\n`;
        // Le menu ouvert se déroule sous la section qui le contient, de toute sa largeur.
        regles.tel.push(`${c} { position: static !important; }`, `${c} > label { display: block; }`, `${c} > ul { display: none; position: absolute; z-index: 30; top: calc(100% - 6px); left: 12px; right: 12px; flex-direction: column; gap: 14px; padding: 16px 20px; background: #fff; color: #1f2a33; border-radius: 10px; box-shadow: 0 12px 32px rgba(0,0,0,.22); }`, `${c} > input:checked ~ ul { display: flex; }`);
      }
      out = `${pad}<nav${attributs({ ...n, bf: null }, o, ' aria-label="Menu principal"')}>\n${burger}${pad}  <ul>\n${liens}\n${pad}  </ul>\n${pad}</nav>`;
    } else if (n.type === 'formulaire') {
      const noms = new Set();
      const champs = (n.champs || []).map((ch) => {
        const type = ch.type === 'email' ? 'email' : ch.type === 'tel' ? 'tel' : 'text';
        let nom = ch.type === 'email' ? 'email' : ch.type === 'tel' ? 'telephone' : Doc.slug(ch.libelle, 'champ').replace(/-/g, '_'), k = 2;
        while (noms.has(nom)) nom = `${nom}_${k++}`;
        noms.add(nom);
        const req = ch.requis ? ' required' : '';
        const off = o.mode === 'editeur' ? ' tabindex="-1"' : '';
        const champ = ch.type === 'message' ? `<textarea name="${nom}" rows="5"${req}${off}></textarea>` : `<input type="${type}" name="${nom}"${req}${off}>`;
        return `${pad}  <label>${esc(ch.libelle)} ${champ}</label>`;
      }).join('\n');
      out = `${pad}<form${attributs(n, o)}>\n${champs}\n${pad}  <button type="submit"${o.mode === 'editeur' ? ' tabindex="-1"' : ''}>${esc(n.envoyer)}</button>\n${pad}</form>`;
    } else if (n.type === 'bloc') {
      let h = String(n.html || '');
      if (o.images !== 'fichiers') h = h.split('assets/bifrost-attente.svg').join(attenteBloc(d));
      if (o.mode === 'editeur') h = h.replace(/<(input|textarea|button|select|a)\b/g, '<$1 tabindex="-1"');
      out = `${pad}<div${attributs(n, o)}>\n${h.split('\n').map((l) => pad + '  ' + l.trim()).join('\n')}\n${pad}</div>`;
    } else out = '';
    return out;
  }

  // L'image d'attente des blocs Bifrost (la leur si on l'a reçue, sinon la nôtre).
  const attenteBloc = (d) => (d.bifrost && d.bifrost.attente ? `data:image/svg+xml,${encodeURIComponent(d.bifrost.attente)}` : ATTENTE);
  const aDesBlocs = (d) => d.pages.some((p) => [...Doc.parcourir(p.racine)].some((x) => x.n.type === 'bloc'));
  // La feuille des blocs Bifrost, pour une page seule (ou la planche de l'éditeur : @media devient @container).
  const feuilleBlocs = (d, editeur = false) => {
    if (!d.bifrost || !d.bifrost.css || !aDesBlocs(d)) return '';
    const css = d.bifrost.css.split('bifrost-attente.svg').join('');
    return editeur ? css.replace(/@media\s*([^{]*\(\s*(?:min|max)-width[^{]*)\{/g, '@container drog $1{') : css;
  };

  const ATTENTE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" preserveAspectRatio="none"><rect width="400" height="300" fill="#dcdfe3"/><path d="M0 0L400 300M400 0L0 300" stroke="#b9bec5" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>')}`;

  // Les styles des rendus Croquis et Maquette, posés par-dessus le rendu final.
  function cssRendu(rendu, racine) {
    const r = racine;
    if (rendu === 'maquette') return [
      `${r} { --police-titres: "Segoe UI", system-ui, sans-serif; --police-texte: "Segoe UI", system-ui, sans-serif; background: #fff; }`,
      `${r} [data-t=cadre] { background: transparent !important; border-color: #c9c9c9 !important; box-shadow: none !important; }`,
      `${r} > [data-t=cadre]:nth-child(even) { background: #f2f2f2 !important; }`,
      `${r} [data-t=cadre] [data-t=cadre] { background: #ececec !important; }`,
      `${r} [data-t=texte], ${r} [data-t=menu] { color: #3d3d3d !important; background: transparent !important; }`,
      `${r} [data-t=bouton] { background: #8d8d8d !important; color: #fff !important; border-color: #8d8d8d !important; }`,
      `${r} [data-t=image] img { opacity: 0; }`,
      `${r} [data-t=image] { background: linear-gradient(to top right, transparent calc(50% - 1px), #a9a9a9 50%, transparent calc(50% + 1px)), linear-gradient(to bottom right, transparent calc(50% - 1px), #a9a9a9 50%, transparent calc(50% + 1px)) #d5d5d5 !important; }`,
      `${r} [data-t=forme] svg > * { fill: #cfcfcf !important; stroke: #9a9a9a !important; }`,
    ].join('\n');
    if (rendu === 'croquis') return [
      `${r} { --police-titres: "Segoe Print", "Comic Sans MS", "Comic Neue", cursive; --police-texte: "Segoe Print", "Comic Sans MS", "Comic Neue", cursive; background: #fdfcf6; }`,
      `${r} [data-t=cadre] { background: transparent !important; box-shadow: none !important; }`,
      `${r} [data-t=cadre] [data-t=cadre] { border: 2px solid #3a3a3a !important; border-radius: 14px 6px 16px 5px / 6px 15px 6px 14px; }`,
      `${r} > [data-t=cadre] { border-bottom: 2px dashed #9a9a9a !important; }`,
      `${r} [data-t=texte], ${r} [data-t=menu] { color: #2b2b2b !important; background: transparent !important; }`,
      `${r} [data-t=bouton] { background: transparent !important; color: #2b2b2b !important; border: 2px solid #2b2b2b !important; border-radius: 18px 8px 16px 7px / 8px 16px 9px 18px !important; }`,
      `${r} [data-t=image] img { opacity: 0; }`,
      `${r} [data-t=image] { border: 2px solid #3a3a3a !important; background: repeating-linear-gradient(45deg, #d2d2d2 0 2px, transparent 2px 9px) !important; }`,
      `${r} [data-t=forme] svg > * { fill: transparent !important; stroke: #2b2b2b !important; stroke-width: 2px !important; vector-effect: non-scaling-stroke; }`,
    ].join('\n');
    return '';
  }

  const RESET = (r) => [
    `${r}, ${r} * { box-sizing: border-box; }`,
    `${r} { position: relative; width: 100%; margin: 0; overflow-x: clip; font-family: var(--police-texte); color: var(--c-encre, #1f2a33); background: var(--c-fond, #fff); }`,
    // :where() : sans poids, pour que la feuille des blocs Bifrost (.bfb h2…) garde la main.
    `${r} :where(h1, h2, h3, h4, p) { margin: 0; }`,
    `${r} :where(img) { display: block; max-width: none; }`,
  ].join('\n');

  function variables(d) {
    const lignes = d.couleurs.map((c) => `  --c-${c.id}: ${c.valeur};`);
    lignes.push(`  --police-titres: ${d.polices.titres};`, `  --police-texte: ${d.polices.texte};`);
    // Les blocs fournis par Bifrost prennent l'accent du site.
    if (d.couleurs.some((c) => c.id === 'accent')) lignes.push('  --bf-accent: var(--c-accent);');
    return lignes.join('\n');
  }

  // Une page : { html, css }. racine : le sélecteur de la page (« .page » à l'export).
  function page(d, p, opts = {}) {
    const o = preparer(d, p, opts);
    // Les éléments auxquels une annotation est accrochée (pour la replacer à toutes les largeurs).
    if (o.notes) o.ancres = new Set(p.notes.map((nt) => nt.cible).filter(Boolean));
    const regles = { base: [], tab: [], tel: [] };
    const corps = p.racine.enfants.map((e) => html(d, p, e, p.racine, o, regles, opts.indent ?? 0)).join('\n');
    const r = o.mode === 'editeur' ? '.drog-page' : '.page';
    // La racine elle-même : une colonne de sections.
    regles.base.unshift(`${r} { display: flex; flex-direction: column; }`);
    const unique = (l) => [...new Set(l)];
    regles.base = unique(regles.base); regles.tab = unique(regles.tab); regles.tel = unique(regles.tel);
    const bloc = (max, l) => (l.length ? `${o.requete(max)} {\n${l.map((x) => `  ${x}`).join('\n')}\n}` : '');
    const cssTexte = [regles.base.join('\n'), bloc(TAB, regles.tab), bloc(TEL, regles.tel)].filter(Boolean).join('\n\n');
    let notes = '';
    if (o.notes && p.notes.length) {
      notes = p.notes.map((nt, i) => {
        const ancre = nt.cible ? ` data-cible="${esc(nt.cible)}" data-cx="${n2(nt.cx)}" data-cy="${n2(nt.cy)}"` : '';
        return `<div class="drog-note" style="left:${n2(nt.x)}%;top:${Math.round(nt.y)}px"${o.mode === 'editeur' ? ` data-note="${nt.id}"` : ''}${ancre} title="${esc(nt.texte)}">${i + 1}</div>`;
      }).join('');
    }
    return { html: corps + notes, css: cssTexte, classes: o.classes, utilisees: o.utilisees };
  }

  // Une annotation suit l'élément sur lequel elle a été posée (cx, cy : sa place dans l'élément, en %) :
  // sur tablette ou téléphone, la mise en page change et une place fixe tomberait à côté.
  // racine : l'élément de la page (.drog-page ou .page). Sert à la toile, à la présentation et aux exports.
  function placerNotes(racine) {
    const pr = racine.getBoundingClientRect();
    if (!pr.width || !pr.height) return;
    for (const nt of racine.querySelectorAll('.drog-note[data-cible]')) {
      const id = nt.getAttribute('data-cible');
      const cible = racine.querySelector(`[data-id="${id}"], [data-ancre="${id}"]`);
      const r = cible && cible.getBoundingClientRect();
      if (!r || !r.width) { nt.style.display = cible ? 'none' : ''; continue; }
      nt.style.display = '';
      const x = r.left - pr.left + (Number(nt.getAttribute('data-cx')) / 100) * r.width;
      const y = r.top - pr.top + (Number(nt.getAttribute('data-cy')) / 100) * r.height;
      nt.style.left = `${Math.min(100, Math.max(0, (x / pr.width) * 100))}%`;
      nt.style.top = `${Math.max(0, (y / pr.height) * 100)}%`;
    }
  }
  const SCRIPT_NOTES = (sel) => `<script>(${placerNotes.toString()})(document.querySelector(${JSON.stringify(sel)}))</script>`;

  const CSS_NOTES = (r) => `${r} .drog-note { position: absolute; z-index: 50; width: 26px; height: 26px; margin: -13px 0 0 -13px; border-radius: 50%; background: #e8455d; color: #fff; font: 700 13px/26px "Segoe UI", system-ui, sans-serif; text-align: center; box-shadow: 0 2px 8px rgba(0,0,0,.35); border: 2px solid #fff; }`;

  // Une page seule dans un document HTML complet (PNG, présentation).
  function document(d, p, opts = {}) {
    const r = page(d, p, { ...opts, mode: 'export', images: 'data' });
    return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(p.nom)}</title><style>
:root {\n${variables(d)}\n}
html, body { margin: 0; }
${feuilleBlocs(d)}
${RESET('.page')}
${r.css}
${cssRendu(opts.rendu, '.page')}
${CSS_NOTES('.page')}
</style></head><body><div class="page">${r.html}</div>${opts.notes ? SCRIPT_NOTES('.page') : ''}</body></html>`;
  }

  // Toutes les pages pour le PDF du client : un titre, la page, puis la liste des annotations.
  function pdf(d, opts = {}) {
    const morceaux = [];
    const styles = [];
    const classes = new Map(), utilisees = new Set();
    d.pages.forEach((p, i) => {
      const r = page(d, p, { ...opts, mode: 'export', images: 'data', notes: true, classes, utilisees });
      styles.push(r.css);
      const notes = p.notes.length ? `<ol class="pdf-notes">${p.notes.map((nt) => `<li>${esc(nt.texte || '(sans texte)')}</li>`).join('')}</ol>` : '';
      morceaux.push(`<section class="pdf-feuille"${i ? ' style="break-before: page"' : ''}><header class="pdf-titre"><b>${esc(d.nom)}</b><span>${esc(p.nom)} · page ${i + 1} sur ${d.pages.length}</span></header><div class="page">${r.html}</div>${notes}</section>`);
    });
    return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(d.nom)}</title><style>
:root {\n${variables(d)}\n}
html, body { margin: 0; background: #fff; }
${feuilleBlocs(d)}
${RESET('.page')}
${styles.join('\n')}
${cssRendu(opts.rendu, '.page')}
${CSS_NOTES('.page')}
.pdf-titre { display: flex; justify-content: space-between; padding: 18px 28px; font: 15px "Segoe UI", system-ui, sans-serif; color: #444; border-bottom: 1px solid #ddd; }
.pdf-notes { margin: 0; padding: 22px 28px 28px 56px; font: 16px/1.5 "Segoe UI", system-ui, sans-serif; color: #222; border-top: 1px solid #ddd; }
.pdf-notes li::marker { color: #e8455d; font-weight: 700; }
</style></head><body>${morceaux.join('\n')}<script>document.querySelectorAll('.page').forEach(${placerNotes.toString()})</script></body></html>`;
  }

  // Le site pour Rune : une page HTML par page, assets/style.css, assets/bf-theme.css, les images.
  function site(d) {
    const fichiers = [];
    const classes = new Map(), utilisees = new Set();
    const styles = [];
    // Noms des fichiers d'image : d'après leur nom, uniques.
    const noms = new Set();
    for (const [id, img] of Object.entries(d.images)) {
      const m = /^data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,/.exec(img.data || '');
      if (!m) continue;
      const ext = m[1] === 'svg+xml' ? 'svg' : m[1] === 'jpeg' ? 'jpg' : m[1];
      const base = Doc.slug(String(img.nom || id).replace(/\.[a-z0-9]+$/i, ''), 'image');
      let nom = `${base}.${ext}`, i = 2;
      while (noms.has(nom)) nom = `${base}-${i++}.${ext}`;
      noms.add(nom);
      img.fichier = nom;
      fichiers.push({ rel: `assets/images/${nom}`, base64: img.data.slice(m[0].length) });
    }
    fichiers.push({ rel: 'assets/images/attente.svg', texte: decodeURIComponent(ATTENTE.slice('data:image/svg+xml,'.length)) });
    const blocs = aDesBlocs(d) && d.bifrost && d.bifrost.css;
    if (blocs) {
      fichiers.push({ rel: 'assets/bifrost-blocs.css', texte: d.bifrost.css });
      fichiers.push({ rel: 'assets/bifrost-attente.svg', texte: d.bifrost.attente || decodeURIComponent(ATTENTE.slice('data:image/svg+xml,'.length)) });
    }
    for (const p of d.pages) {
      const r = page(d, p, { mode: 'export', images: 'fichiers', classes, utilisees, indent: 2 });
      styles.push(`/* ${p.nom} (${p.fichier}) */\n${r.css}`);
      fichiers.push({
        rel: p.fichier,
        texte: `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(p.nom)} | ${esc(d.nom)}</title>
  <link rel="stylesheet" href="assets/bf-theme.css">
${blocs ? '  <link rel="stylesheet" href="assets/bifrost-blocs.css">\n' : ''}  <link rel="stylesheet" href="assets/style.css">
</head>
<body>
  <div class="page">
${r.html}
  </div>
</body>
</html>
`,
      });
    }
    for (const img of Object.values(d.images)) delete img.fichier;
    fichiers.push({ rel: 'assets/bf-theme.css', texte: `/* Thème du site (couleurs et polices), modifiable dans le panneau Bifrost de Rune › Thème. Fait avec Drög. */\n:root {\n${variables(d)}\n}\n` });
    fichiers.push({ rel: 'assets/style.css', texte: `/* Styles du site, faits avec Drög. Ordinateur d'abord, puis tablette (≤ ${TAB} px) et téléphone (≤ ${TEL} px). */\n\nbody { margin: 0; }\n${RESET('.page')}\n\n${styles.join('\n\n')}\n` });
    return fichiers;
  }

  // Un élément de la maquette en bloc pour la bibliothèque Bifrost (« Mes blocs ») : son HTML flaggé, avec
  // sa feuille dans un <style> (classes préfixées pour ne gêner personne, couleurs du thème avec repli),
  // les photos remplacées par l'image d'attente, et data-drog (l'élément lui-même) pour que Drög le
  // retrouve modifiable quand on l'insère dans une autre maquette.
  // parentLibre : il était placé librement (x, y, l, h) ; il prend alors sa hauteur dessinée.
  function bloc(d, n, nom, parentLibre = false) {
    const c = structuredClone(n);
    for (const { n: x } of Doc.parcourir(c)) if (x.type === 'image') x.image = '';
    const enSection = c.type === 'cadre';
    if (parentLibre && c.h) { c.hpx = c.h; c.hauteur = 'fixe'; }
    c.largeur = 'remplir';
    if (enSection && c.balise === 'div') c.balise = 'section';
    const racine = { ...Doc.noeud('cadre', { disposition: 'colonne', ecart: 0, marge: 0 }), enfants: [c] };
    const p = { id: 'bloc', nom, fichier: 'bloc.html', racine, notes: [] };
    const prefixe = `drog-${Doc.slug(nom, 'bloc').slice(0, 24)}-`;
    const r = page(d, p, { mode: 'export', images: 'fichiers', repli: true, prefixe });
    const racineCss = `.${r.classes.get(c.id)}`;
    const cssBloc = [
      `${racineCss}, ${racineCss} * { box-sizing: border-box; }`,
      `${racineCss} :where(h1, h2, h3, h4, p) { margin: 0; }`,
      r.css.replace(/^\.page \{[^}]*\}\n?/, '').replace(/var\(--police-(titres|texte)\)/g, 'var(--police-$1, inherit)'),
    ].join('\n');
    const utilisees = new Set(d.couleurs.filter((x) => JSON.stringify(c).includes(`"var:${x.id}"`)).map((x) => x.id));
    const donnees = { drog: 1, noeud: c, couleurs: d.couleurs.filter((x) => utilisees.has(x.id)) };
    let html = r.html.replace(/assets\/images\/attente\.svg/g, 'assets/bifrost-attente.svg').trim();
    html = html.replace(/^<([a-z0-9]+)([^>]*)>/i, (m, b, attrs) => `<${b}${attrs} data-drog="${esc(JSON.stringify(donnees))}">\n<style>\n${cssBloc}\n</style>`);
    return html;
  }

  // Pour l'éditeur : la feuille complète de la planche (variables + page + rendu + annotations).
  function feuilleEditeur(d, r, rendu) {
    return `:host { all: initial; display: block; }
.drog-page { container: drog / inline-size; ${variables(d).replace(/\n/g, ' ')} }
${feuilleBlocs(d, true)}
${RESET('.drog-page')}
.drog-page { min-height: 100%; }
${r.css}
${cssRendu(rendu, '.drog-page')}
${CSS_NOTES('.drog-page')}
.drog-page [data-vide] { background: linear-gradient(to top right, transparent calc(50% - 1px), #b9bec5 50%, transparent calc(50% + 1px)), linear-gradient(to bottom right, transparent calc(50% - 1px), #b9bec5 50%, transparent calc(50% + 1px)) #dcdfe3; }
.drog-page [data-t=cadre]:empty { outline: 1px dashed rgba(120,130,150,.45); outline-offset: -1px; }
.drog-page [contenteditable] { outline: 2px solid #5ad1e6; cursor: text; }
.drog-page a { cursor: default; }`;
  }

  return { placerNotes, bloc, TAB, TEL, FORMES, LIBELLES_FORMES, clipPath, page, document, pdf, site, feuilleEditeur, variables, mesurer, ATTENTE };
})();
