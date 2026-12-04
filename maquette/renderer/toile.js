// La toile : la page dessinée en vrai HTML (renderer/rendu.js) dans une « planche » isolée
// (shadow DOM, pour que le style de Drög ne se mélange pas à celui du site), et tout ce qu'on y fait
// à la souris : choisir, déplacer, redimensionner, dessiner un nouvel élément, écrire un texte,
// poser une annotation, déposer une image.
//
// Unités : la planche fait la largeur de l'écran choisi (1280, 820 ou 390 px CSS) ; le zoom (CSS zoom)
// ne change que l'affichage. Les écarts de souris (px d'écran) sont donc divisés par le zoom.

const Toile = (() => {
  let toile, scene, planche, ombre, pageEl, styleEl, survol, cadreSel, trace, insertion, infobulle;
  let geste = null; // le geste de souris en cours
  let espace = false;
  let edition = null; // { id, el } : le texte en cours d'écriture
  const E = () => App.etat;
  const z = () => E().zoom;

  function init() {
    toile = $('#toile');
    scene = $('#scene');
    planche = $('#planche');
    ombre = planche.attachShadow({ mode: 'open' });
    styleEl = document.createElement('style');
    pageEl = document.createElement('div');
    pageEl.className = 'drog-page';
    ombre.append(styleEl, pageEl);
    survol = $('#survol');
    cadreSel = $('#selection');
    trace = $('#trace');
    insertion = $('#insertion');
    infobulle = $('#infobulle');
    toile.addEventListener('pointerdown', appui);
    toile.addEventListener('pointermove', (e) => { if (!geste) survoler(e); });
    window.addEventListener('pointermove', bouger);
    window.addEventListener('pointerup', lacher);
    toile.addEventListener('pointerleave', () => { if (!geste) survol.hidden = true; });
    toile.addEventListener('dblclick', doubleClic);
    toile.addEventListener('wheel', molette, { passive: false });
    toile.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
    toile.addEventListener('drop', deposerFichiers);
    // Un lien dans la planche ne mène nulle part pendant l'édition.
    ombre.addEventListener('click', (e) => e.preventDefault());
    $('#ajouter-section').addEventListener('click', () => App.changer(() => {
      const s = Doc.section();
      App.page().racine.enfants.push(s);
      E().sel = s.id;
    }));
    new ResizeObserver(() => dessinerSelection()).observe(toile);
    toile.addEventListener('scroll', () => dessinerSelection());
  }

  // --- Dessin ---
  function rendre() {
    if (edition) return; // on ne casse pas un texte en cours d'écriture
    const d = E().doc, p = App.page();
    const r = Rendu.page(d, p, { mode: 'editeur', notes: E().notes });
    styleEl.textContent = Rendu.feuilleEditeur(d, r, E().rendu);
    pageEl.innerHTML = r.html;
    planche.style.width = `${App.largeurEcran()}px`;
    planche.style.zoom = z();
    Rendu.placerNotes(pageEl);
    $('#planche-etiquette').textContent = `${p.nom} · ${{ ordinateur: 'ordinateur', tablette: 'tablette', telephone: 'téléphone' }[E().ecran]} ${App.largeurEcran()} px`;
    curseur();
    requestAnimationFrame(dessinerSelection);
  }
  const elementDe = (id) => (id ? pageEl.querySelector(`[data-id="${CSS.escape(id)}"]`) : null);
  const noteDe = (id) => pageEl.querySelector(`[data-note="${CSS.escape(id)}"]`);

  // Un rectangle de l'écran → coordonnées dans la scène (où vivent les cadres de sélection).
  function dansScene(r) {
    const s = scene.getBoundingClientRect();
    return { x: r.left - s.left, y: r.top - s.top, l: r.width, h: r.height };
  }
  function poser(boite, r) {
    const q = dansScene(r);
    Object.assign(boite.style, { left: `${q.x}px`, top: `${q.y}px`, width: `${q.l}px`, height: `${q.h}px` });
    boite.hidden = false;
  }

  function dessinerSelection() {
    const id = E().sel;
    if (!id || !E().doc) { cadreSel.hidden = true; return; }
    const note = String(id).startsWith('note:');
    const cible = note ? noteDe(id.slice(5)) : elementDe(id);
    if (!cible) { cadreSel.hidden = true; return; }
    poser(cadreSel, cible.getBoundingClientRect());
    const s = note ? null : App.selection();
    cadreSel.dataset.nom = note ? 'Annotation' : `${s.n.nom}${s.n.bf && s.n.bf.cle ? `  ·  ${s.n.bf.cle}` : ''}`;
    cadreSel.classList.toggle('flague', Boolean(s && s.n.bf && s.n.bf.cle));
    // Poignées : partout dans un cadre libre, côtés utiles ailleurs.
    let poignees = [];
    if (s && s.parent) {
      if (s.parent.disposition === 'libre') poignees = ['texte', 'formulaire', 'bloc'].includes(s.n.type) && !s.n.h ? ['e', 'w'] : ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
      else if (s.parent === App.page().racine) poignees = s.n.type === 'bloc' ? [] : ['s'];
      else poignees = ['e', 's', 'se'];
    }
    for (const h of $$('.poignee', cadreSel)) h.hidden = !poignees.includes(h.dataset.p);
  }

  function survoler(e) {
    if (E().outil === 'main' || espace) { survol.hidden = true; return; }
    const t = cibleSous(e.clientX, e.clientY);
    if (!t || t.dataset.id === E().sel) { survol.hidden = true; return; }
    poser(survol, t.getBoundingClientRect());
    const n = Doc.trouver(App.page().racine, t.dataset.id);
    survol.dataset.nom = n ? n.n.nom : '';
  }

  function curseur() {
    const o = E().outil;
    toile.dataset.outil = espace ? 'main' : o;
  }

  // Une annotation s'accroche à l'élément sous elle, pour le suivre sur tablette et téléphone.
  function ancrer(note, x, y) {
    const t = cibleSous(x, y, null, (c) => Boolean(c.dataset.id));
    const r = t && t.getBoundingClientRect();
    if (!r || !r.width || !r.height) { delete note.cible; delete note.cx; delete note.cy; return; }
    note.cible = t.dataset.id;
    note.cx = arrondi(borne(((x - r.left) / r.width) * 100, 0, 100));
    note.cy = arrondi(borne(((y - r.top) / r.height) * 100, 0, 100));
  }

  // L'élément de la planche sous la souris (le plus profond), en sautant ceux qu'on demande d'ignorer.
  function cibleSous(x, y, ignorer = null, filtre = null) {
    for (const node of ombre.elementsFromPoint(x, y)) {
      const t = node.closest && node.closest('[data-id], [data-note]');
      if (!t || !pageEl.contains(t)) continue;
      if (ignorer && (ignorer === t || ignorer.contains(t))) continue;
      if (filtre && !filtre(t)) {
        const p = t.parentElement && t.parentElement.closest('[data-id]');
        if (p && (!ignorer || !(ignorer === p || ignorer.contains(p))) && filtre(p)) return p;
        continue;
      }
      return t;
    }
    return null;
  }
  // Le cadre qui recevra un élément déposé ou dessiné à ce point (la page elle-même si aucun).
  function cadreSous(x, y, ignorer = null) {
    for (const node of ombre.elementsFromPoint(x, y)) {
      let t = node.closest && node.closest('[data-t=cadre]');
      while (t && ignorer && (ignorer === t || ignorer.contains(t))) t = t.parentElement && t.parentElement.closest('[data-t=cadre]');
      if (t && pageEl.contains(t)) return t;
    }
    return null;
  }
  const dansPlanche = (x, y) => {
    const r = planche.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  };
  // Largeur intérieure d'un cadre (px CSS), pour convertir un déplacement en %.
  function largeurInterieure(id) {
    const c = elementDe(id);
    return c ? c.getBoundingClientRect().width / z() : null;
  }

  // --- Souris ---
  function appui(e) {
    if (e.button === 2) return;
    if (edition && !(e.composedPath()[0] === edition.el || edition.el.contains(e.composedPath()[0]))) finirEdition();
    if (edition) return;
    const poignee = e.target.closest && e.target.closest('.poignee');
    if (e.button === 1 || espace || E().outil === 'main') {
      e.preventDefault();
      geste = { type: 'pan', x: e.clientX, y: e.clientY, sl: toile.scrollLeft, st: toile.scrollTop };
      return;
    }
    if (poignee) { e.preventDefault(); return debutRedim(e, poignee.dataset.p); }
    if (!dansPlanche(e.clientX, e.clientY)) {
      if (e.target === toile || e.target === scene) App.selectionner(null);
      return;
    }
    e.preventDefault();
    const outil = E().outil;
    if (outil === 'selection') {
      const t = cibleSous(e.clientX, e.clientY);
      if (!t) { App.selectionner(null); return; }
      if (t.dataset.note) {
        App.selectionner(`note:${t.dataset.note}`);
        geste = { type: 'note', id: t.dataset.note, x: e.clientX, y: e.clientY, bouge: false };
        return;
      }
      // On garde la sélection actuelle si on appuie dedans (pour pouvoir la déplacer), sinon on prend le plus profond.
      const actuel = elementDe(E().sel);
      const garde = actuel && actuel !== t && actuel.contains(t) && E().sel !== App.page().racine.id;
      geste = { type: 'deplacer', id: garde ? E().sel : t.dataset.id, plusProfond: t.dataset.id, x: e.clientX, y: e.clientY, bouge: false };
      if (!garde) App.selectionner(t.dataset.id);
      return;
    }
    if (outil === 'note') {
      const r = pageEl.getBoundingClientRect();
      const note = { id: Doc.nouvelId('t'), x: arrondi(((e.clientX - r.left) / r.width) * 100), y: Math.round((e.clientY - r.top) / z()), texte: '' };
      ancrer(note, e.clientX, e.clientY);
      App.changer(() => { App.page().notes.push(note); E().notes = true; E().sel = `note:${note.id}`; });
      App.choisirOutil('selection');
      Panneaux.focusNote();
      return;
    }
    // Outils de dessin : cadre, forme, texte, image, bouton, menu.
    const cadre = cadreSous(e.clientX, e.clientY);
    geste = { type: 'dessiner', outil, cadreId: cadre ? cadre.dataset.id : null, x: e.clientX, y: e.clientY, x2: e.clientX, y2: e.clientY };
  }

  function bouger(e) {
    if (!geste) return;
    if (geste.type === 'pan') {
      toile.scrollLeft = geste.sl - (e.clientX - geste.x);
      toile.scrollTop = geste.st - (e.clientY - geste.y);
      return;
    }
    const dx = e.clientX - geste.x, dy = e.clientY - geste.y;
    if (!geste.bouge && Math.hypot(dx, dy) < 4) return;
    if (geste.type === 'note') {
      geste.bouge = true;
      const r = pageEl.getBoundingClientRect();
      const n = noteDe(geste.id);
      geste.nx = borne(((e.clientX - r.left) / r.width) * 100, 0, 100);
      geste.ny = Math.max(0, (e.clientY - r.top) / z());
      n.style.left = `${geste.nx}%`;
      n.style.top = `${geste.ny}px`;
      dessinerSelection();
      return;
    }
    if (geste.type === 'dessiner') {
      geste.x2 = e.clientX; geste.y2 = e.clientY;
      poser(trace, rect(geste.x, geste.y, geste.x2, geste.y2));
      return;
    }
    if (geste.type === 'redim') return redim(e);
    if (geste.type === 'deplacer') return deplacer(e, dx, dy);
  }

  const rect = (x1, y1, x2, y2) => ({ left: Math.min(x1, x2), top: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) });

  // --- Déplacer ---
  function deplacer(e, dx, dy) {
    const g = geste;
    const t = Doc.trouver(App.page().racine, g.id);
    if (!t || !t.parent) { geste = null; return; }
    const elt = elementDe(g.id);
    if (!g.bouge) {
      g.bouge = true;
      g.elt = elt;
      g.r0 = elt.getBoundingClientRect();
      g.libre = t.parent.disposition === 'libre';
      g.x0 = t.n.x; g.y0 = t.n.y;
      g.parentId = t.parent.id;
      elt.style.pointerEvents = 'none';
      elt.style.opacity = g.libre ? '' : '0.45';
      survol.hidden = true;
    }
    // Le cadre sous la souris (hors de l'élément déplacé) : là où il irait si on lâche maintenant.
    const c = cadreSous(e.clientX, e.clientY, elt);
    const cibleId = c ? c.dataset.id : App.page().racine.id;
    g.cibleId = t.n.type === 'cadre' && t.parent === App.page().racine ? App.page().racine.id : cibleId;
    const cible = Doc.trouver(App.page().racine, g.cibleId).n;
    if (g.libre && g.cibleId === g.parentId) {
      const lp = largeurInterieure(g.parentId) || 1;
      g.nx = arrondi(g.x0 + (dx / z() / lp) * 100);
      g.ny = Math.round(g.y0 + dy / z());
      // Aimant : les bords et le centre du cadre parent.
      const lpct = t.n.l;
      for (const [v, cible2] of [[g.nx, 0], [g.nx + lpct / 2, 50], [g.nx + lpct, 100]]) if (Math.abs(v - cible2) < 0.8) { g.nx = arrondi(g.nx + cible2 - v); break; }
      elt.style.left = `${g.nx}%`;
      elt.style.top = `${g.ny}px`;
      insertion.hidden = true;
      bulle(e, `x ${g.nx} %  ·  y ${g.ny} px`);
      dessinerSelection();
    } else if (cible.disposition === 'libre' || g.cibleId === App.page().racine.id && !(t.n.type === 'cadre' && t.parent === App.page().racine)) {
      if (g.libre) { elt.style.left = `${g.x0}%`; elt.style.top = `${g.y0}px`; }
      insertion.hidden = true;
      const ce = elementDe(g.cibleId);
      if (ce) poser(trace, ce.getBoundingClientRect());
      bulle(e, `Dans « ${cible.nom} »`);
    } else {
      if (g.libre) { elt.style.left = `${g.x0}%`; elt.style.top = `${g.y0}px`; }
      trace.hidden = true;
      g.index = indexInsertion(cible, e.clientX, e.clientY, elt);
      bulle(e, cible.id === g.parentId ? 'Changer de place' : `Dans « ${cible.nom} »`);
    }
  }

  // Où insérer dans un cadre en colonne, ligne ou grille : avant le premier enfant « après » la souris.
  function indexInsertion(cible, x, y, ignorer) {
    const horizontal = cible.disposition === 'ligne';
    const enfants = cible.enfants.map((n) => ({ n, el: elementDe(n.id) })).filter((c) => c.el && c.el !== ignorer);
    let index = enfants.length, repere = null;
    for (let i = 0; i < enfants.length; i++) {
      const r = enfants[i].el.getBoundingClientRect();
      const avant = cible.disposition === 'grille'
        ? (y < r.top) || (y <= r.bottom && x < r.left + r.width / 2)
        : horizontal ? x < r.left + r.width / 2 : y < r.top + r.height / 2;
      if (avant) { index = cible.enfants.indexOf(enfants[i].n); repere = r; break; }
    }
    const ce = elementDe(cible.id);
    const rc = ce ? ce.getBoundingClientRect() : planche.getBoundingClientRect();
    let ligne;
    if (repere) ligne = horizontal || cible.disposition === 'grille' ? { left: repere.left - 3, top: repere.top, width: 3, height: repere.height } : { left: rc.left + 4, top: repere.top - 3, width: rc.width - 8, height: 3 };
    else if (enfants.length) {
      const r = enfants[enfants.length - 1].el.getBoundingClientRect();
      ligne = horizontal || cible.disposition === 'grille' ? { left: r.right + 1, top: r.top, width: 3, height: r.height } : { left: rc.left + 4, top: r.bottom + 1, width: rc.width - 8, height: 3 };
    } else ligne = { left: rc.left + 4, top: rc.top + 4, width: rc.width - 8, height: 3 };
    poser(insertion, ligne);
    return index;
  }

  function bulle(e, texte) {
    const s = scene.getBoundingClientRect();
    infobulle.textContent = texte;
    infobulle.style.left = `${e.clientX - s.left + 14}px`;
    infobulle.style.top = `${e.clientY - s.top + 16}px`;
    infobulle.hidden = false;
  }

  // Placer un nœud dans un cadre cible : convertit sa taille et sa position selon la disposition.
  function placer(n, cible, rEcran, index = null) {
    const ce = elementDe(cible.id);
    const rc = ce ? ce.getBoundingClientRect() : pageEl.getBoundingClientRect();
    if (cible.disposition === 'libre') {
      n.x = arrondi(borne(((rEcran.left - rc.left) / rc.width) * 100, -50, 100));
      n.y = Math.round(Math.max(0, (rEcran.top - rc.top) / z()));
      n.l = arrondi(borne((rEcran.width / rc.width) * 100, 1, 100));
      n.h = ['texte', 'menu', 'formulaire', 'bloc'].includes(n.type) ? null : Math.max(8, Math.round(rEcran.height / z()));
      cible.enfants.push(n);
    } else {
      const souple = ['texte', 'menu', 'bouton', 'formulaire', 'bloc'].includes(n.type);
      if (souple) n.largeur = n.largeur === 'fixe' ? 'fixe' : ['texte', 'formulaire', 'bloc'].includes(n.type) ? 'remplir' : 'auto';
      else { n.largeur = cible === App.page().racine ? 'remplir' : 'fixe'; n.lpx = Math.round(rEcran.width / z()); }
      if (!souple) { n.hauteur = 'fixe'; n.hpx = Math.max(8, Math.round(rEcran.height / z())); }
      cible.enfants.splice(index == null ? cible.enfants.length : index, 0, n);
    }
  }

  function lacherDeplacer(e) {
    const g = geste;
    infobulle.hidden = true;
    insertion.hidden = true;
    trace.hidden = true;
    if (!g.bouge) {
      // Un simple clic dans la sélection : on choisit le plus profond.
      if (g.plusProfond && g.plusProfond !== E().sel) App.selectionner(g.plusProfond);
      return;
    }
    const racine = App.page().racine;
    const t = Doc.trouver(racine, g.id);
    const rEl = g.elt.getBoundingClientRect();
    g.elt.style.pointerEvents = '';
    g.elt.style.opacity = '';
    if (g.libre && g.cibleId === g.parentId) {
      App.changer(() => { t.n.x = g.nx; t.n.y = g.ny; });
      return;
    }
    const cible = Doc.trouver(racine, g.cibleId);
    if (!cible || Doc.contient(t.n, g.cibleId)) { App.rafraichir(); return; }
    const c = cible.n;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    const rArrivee = g.libre ? { left: g.r0.left + dx, top: g.r0.top + dy, width: rEl.width, height: rEl.height } : { left: e.clientX - rEl.width / 2, top: e.clientY - 10, width: rEl.width, height: rEl.height };
    App.changer(() => {
      let index = g.index;
      if (c.id === t.parent.id && index != null && t.parent.enfants.indexOf(t.n) < index) index--;
      Doc.retirer(racine, t.n.id);
      if (c === racine && t.n.type !== 'cadre') {
        // Lâché hors de toute section : on lui en crée une.
        const s = Doc.section();
        racine.enfants.push(s);
        placer(t.n, s, rArrivee);
      } else placer(t.n, c, rArrivee, index);
    });
  }

  // --- Redimensionner ---
  function debutRedim(e, p) {
    const s = App.selection();
    if (!s || !s.parent) return;
    const elt = elementDe(s.n.id);
    geste = { type: 'redim', p, id: s.n.id, x: e.clientX, y: e.clientY, r0: elt.getBoundingClientRect(), elt, libre: s.parent.disposition === 'libre', bouge: true, n0: { ...s.n } };
    const pe = elementDe(s.parent.id);
    geste.rp = pe ? pe.getBoundingClientRect() : pageEl.getBoundingClientRect();
  }
  function redim(e) {
    const g = geste;
    const dx = (e.clientX - g.x), dy = (e.clientY - g.y);
    let { left, top, width, height } = g.r0;
    if (g.p.includes('e')) width = Math.max(8, width + dx);
    if (g.p.includes('w')) { width = Math.max(8, width - dx); left = g.r0.right - width; }
    if (g.p.includes('s')) height = Math.max(8, height + dy);
    if (g.p.includes('n')) { height = Math.max(8, height - dy); top = g.r0.bottom - height; }
    // Maj : garder les proportions.
    if (e.shiftKey && g.p.length === 2) height = width * (g.r0.height / g.r0.width);
    const s = g.elt.style;
    if (g.libre) {
      g.v = { x: arrondi(((left - g.rp.left) / g.rp.width) * 100), y: Math.round((top - g.rp.top) / z()), l: arrondi((width / g.rp.width) * 100), h: Math.round(height / z()) };
      s.left = `${g.v.x}%`; s.width = `${g.v.l}%`;
      if (g.p !== 'e' && g.p !== 'w') { s.top = `${g.v.y}px`; s.height = `${g.v.h}px`; }
      bulle(e, `${Math.round(width / z())} × ${Math.round(height / z())} px`);
    } else {
      g.v = { lpx: Math.round(width / z()), hpx: Math.round(height / z()) };
      if (g.p.includes('e')) { s.width = `${g.v.lpx}px`; s.flex = 'none'; }
      if (g.p.includes('s')) s[g.n0.type === 'cadre' ? 'minHeight' : 'height'] = `${g.v.hpx}px`;
      bulle(e, `${g.p.includes('e') ? `${g.v.lpx}` : 'auto'} × ${g.p.includes('s') ? `${g.v.hpx}` : 'auto'} px`);
    }
    dessinerSelection();
  }
  function lacherRedim() {
    const g = geste;
    infobulle.hidden = true;
    if (!g.v) return;
    const t = Doc.trouver(App.page().racine, g.id);
    App.changer(() => {
      if (g.libre) {
        t.n.x = g.v.x; t.n.l = g.v.l;
        if (g.p !== 'e' && g.p !== 'w') { t.n.y = g.v.y; t.n.h = g.v.h; }
      } else {
        if (g.p.includes('e')) { t.n.largeur = 'fixe'; t.n.lpx = g.v.lpx; }
        if (g.p.includes('s')) { t.n.hauteur = 'fixe'; t.n.hpx = g.v.hpx; }
      }
    });
  }

  // --- Dessiner un nouvel élément ---
  const TAILLES = { cadre: [320, 200], forme: [140, 140], texte: [360, 40], image: [360, 240], bouton: [200, 52], menu: [420, 30], formulaire: [440, 320] };
  async function lacherDessiner() {
    const g = geste;
    trace.hidden = true;
    const racine = App.page().racine;
    let r = rect(g.x, g.y, g.x2, g.y2);
    const [l0, h0] = TAILLES[g.outil];
    const clic = r.width < 6 && r.height < 6;
    if (clic) r = { left: g.x, top: g.y, width: l0 * z(), height: h0 * z() };
    const reglages = {
      cadre: { disposition: 'colonne', marge: 16, fond: 'var:doux', rayon: 8 },
      forme: { forme: E().forme },
      texte: { texte: 'Votre texte', taille: 18 },
      image: {},
      bouton: { texte: 'Bouton' },
      menu: {},
      formulaire: {},
    }[g.outil];
    const n = Doc.noeud(g.outil, reglages);
    if (g.outil === 'forme') n.nom = Rendu.LIBELLES_FORMES[E().forme] || 'Forme';
    // Un clic sur un cadre en colonne/ligne : on insère là où est la souris.
    let cible = g.cadreId ? Doc.trouver(racine, g.cadreId).n : racine;
    App.changer(() => {
      if (cible === racine) {
        if (g.outil === 'cadre' && !clic) {
          // Un cadre dessiné hors des sections devient une nouvelle section.
          const s = Doc.section({ hpx: Math.max(120, Math.round(r.height / z())) });
          racine.enfants.push(s);
          E().sel = s.id;
          return;
        }
        const s = Doc.section();
        racine.enfants.push(s);
        cible = s;
        const rs = pageEl.getBoundingClientRect();
        r = { ...r, top: rs.bottom + 40 * z() };
        // La nouvelle section n'est pas encore dessinée : on place l'élément en haut à gauche.
        n.x = arrondi(borne(((r.left - rs.left) / rs.width) * 100, 0, 90)); n.y = 40;
        n.l = arrondi((r.width / rs.width) * 100); n.h = g.outil === 'texte' || g.outil === 'menu' ? null : Math.round(r.height / z());
        s.enfants.push(n);
      } else {
        const index = cible.disposition === 'libre' ? null : indexInsertion(cible, g.x, g.y, null);
        insertion.hidden = true;
        placer(n, cible, r, index);
      }
      E().sel = n.id;
    });
    App.choisirOutil('selection');
    if (g.outil === 'texte' || g.outil === 'bouton') requestAnimationFrame(() => editerTexte(n.id));
    if (g.outil === 'image') {
      const f = await choisirFichierImage();
      if (f) await mettreImage(n.id, f);
    }
  }

  function lacher(e) {
    if (!geste) return;
    const g = geste;
    try {
      if (g.type === 'deplacer') lacherDeplacer(e);
      else if (g.type === 'redim') lacherRedim();
      else if (g.type === 'dessiner') lacherDessiner();
      else if (g.type === 'note' && g.bouge) {
        const note = App.page().notes.find((n) => n.id === g.id);
        App.changer(() => { note.x = arrondi(g.nx); note.y = Math.round(g.ny); ancrer(note, e.clientX, e.clientY); });
      }
    } finally {
      geste = null;
      trace.hidden = true;
      insertion.hidden = true;
      infobulle.hidden = true;
    }
  }

  // --- Texte ---
  function doubleClic(e) {
    if (E().outil !== 'selection') return;
    const t = cibleSous(e.clientX, e.clientY);
    if (!t || !t.dataset.id) return;
    const n = Doc.trouver(App.page().racine, t.dataset.id);
    if (n && (n.n.type === 'texte' || n.n.type === 'bouton')) editerTexte(n.n.id);
    else if (n && n.n.type === 'image') choisirFichierImage().then((f) => f && mettreImage(n.n.id, f));
    else if (n && n.n.type === 'cadre' && n.n.enfants.length) {
      // Double-clic sur un cadre : on descend vers l'élément sous la souris.
      const p = cibleSous(e.clientX, e.clientY, null);
      if (p) App.selectionner(p.dataset.id);
    }
  }
  function editerTexte(id) {
    const t = id && Doc.trouver(App.page().racine, id);
    if (!t || !['texte', 'bouton'].includes(t.n.type)) return;
    const elt = elementDe(id);
    if (!elt) return;
    App.selectionner(id);
    edition = { id, el: elt };
    elt.contentEditable = 'plaintext-only';
    elt.focus();
    const sel = ombre.getSelection ? ombre.getSelection() : window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(elt);
    sel.removeAllRanges();
    sel.addRange(range);
    elt.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' || (e.key === 'Enter' && (t.n.type === 'bouton' || e.ctrlKey))) { e.preventDefault(); finirEdition(); }
      e.stopPropagation();
    });
    elt.addEventListener('blur', () => finirEdition(), { once: true });
    elt.addEventListener('input', () => dessinerSelection());
  }
  function finirEdition() {
    if (!edition) return;
    const { id, el: elt } = edition;
    edition = null;
    const texte = elt.innerText.replace(/\n$/, '');
    elt.contentEditable = 'false';
    const t = Doc.trouver(App.page().racine, id);
    if (t && t.n.texte !== texte) App.changer(() => { t.n.texte = texte; });
    else App.rafraichir();
  }

  // --- Images ---
  async function mettreImage(id, fichier) {
    try {
      const img = await lireImage(fichier);
      const cle = Doc.nouvelId('i');
      E().doc.images[cle] = { nom: img.nom, data: img.data };
      const t = Doc.trouver(App.page().racine, id);
      App.changer(() => {
        t.n.image = cle;
        if (!t.n.alt) t.n.alt = img.nom.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ');
      });
    } catch (err) {
      notify(err.message, 'error');
    }
  }
  async function deposerFichiers(e) {
    const fichiers = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'));
    if (!fichiers.length || !E().doc) return;
    e.preventDefault();
    const sous = cibleSous(e.clientX, e.clientY);
    const t = sous && Doc.trouver(App.page().racine, sous.dataset.id);
    if (t && t.n.type === 'image') return mettreImage(t.n.id, fichiers[0]);
    let cadre = cadreSous(e.clientX, e.clientY);
    const racine = App.page().racine;
    for (const f of fichiers) {
      const img = await lireImage(f).catch((err) => { notify(err.message, 'error'); return null; });
      if (!img) continue;
      const cle = Doc.nouvelId('i');
      E().doc.images[cle] = { nom: img.nom, data: img.data };
      const n = Doc.noeud('image', { nom: img.nom.replace(/\.[a-z0-9]+$/i, ''), image: cle, alt: img.nom.replace(/\.[a-z0-9]+$/i, '') });
      const l = Math.min(480, img.l), h = Math.round(l * (img.h / img.l));
      App.changer(() => {
        let c = cadre ? Doc.trouver(racine, cadre.dataset.id).n : null;
        if (!c) { c = Doc.section({ hpx: h + 80 }); racine.enfants.push(c); n.x = 5; n.y = 40; n.l = arrondi((l / App.largeurEcran()) * 100); n.h = h; c.enfants.push(n); } else placer(n, c, { left: e.clientX - (l * z()) / 2, top: e.clientY - (h * z()) / 2, width: l * z(), height: h * z() }, c.disposition === 'libre' ? null : indexInsertion(c, e.clientX, e.clientY, null));
        E().sel = n.id;
      });
      cadre = null;
    }
    insertion.hidden = true;
  }

  // --- Zoom ---
  function zoomer(v, x = null, y = null) {
    const avant = z();
    const nz = borne(arrondi(v, 3), 0.1, 4);
    const r = toile.getBoundingClientRect();
    const px = x == null ? r.width / 2 : x - r.left, py = y == null ? r.height / 2 : y - r.top;
    const cx = toile.scrollLeft + px, cy = toile.scrollTop + py;
    E().zoom = nz;
    planche.style.zoom = nz;
    $('#zoom').textContent = `${Math.round(nz * 100)} %`;
    toile.scrollLeft = (cx * nz) / avant - px;
    toile.scrollTop = (cy * nz) / avant - py;
    dessinerSelection();
  }
  function ajuster() {
    const dispo = toile.clientWidth - 120;
    zoomer(Math.min(1, dispo / App.largeurEcran()));
    toile.scrollLeft = (scene.scrollWidth - toile.clientWidth) / 2;
  }
  function molette(e) {
    if (!e.ctrlKey) return;
    e.preventDefault();
    zoomer(z() * (e.deltaY < 0 ? 1.1 : 1 / 1.1), e.clientX, e.clientY);
  }

  return {
    init, rendre, dessinerSelection, curseur, ajuster, zoomer, editerTexte, finirEdition, mettreImage, largeurInterieure,
    enEdition: () => Boolean(edition),
    espace: (v) => { espace = v; curseur(); },
  };
})();
