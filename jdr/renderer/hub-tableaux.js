// Völva : la section Tableaux du hub, le tableau blanc du MJ (thinking board). On y pose des notes,
// des textes, des cadres et des éléments de la bibliothèque (glissés depuis le panneau de droite),
// on les relie par des flèches, on entoure et on surligne. Pour le MJ seul.

const VueTableaux = (() => {
  let sel = null;          // l'id du tableau ouvert
  let outil = 'main';
  let couleur = Tableau.COULEURS[0];
  let choix = null;        // { sorte: 'element' | 'lien' | 'trait', id }
  let edition = null;      // l'id de la carte dont on écrit le texte
  let recherche = '';
  let annuler = [], refaire = [];
  const NS = 'http://www.w3.org/2000/svg';
  const svgEl = (tag, attrs = {}) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };

  const OUTILS = [
    ['main', 'move', 'Choisir et déplacer (V). Glisser le fond : se déplacer. Molette : zoom', 'v'],
    ['note', 'note', 'Note (N) : clique pour en poser une', 'n'],
    ['texte', 'text-size', 'Texte (T) : un titre posé sur le tableau', 't'],
    ['cadre', 'primitive-square', 'Cadre (F) : glisse pour regrouper une zone', 'f'],
    ['lien', 'arrow-right', 'Relier (L) : glisse d\'une carte à une autre', 'l'],
    ['crayon', 'edit', 'Crayon (P) : écrire ou dessiner à main levée', 'p'],
    ['surligneur', 'symbol-color', 'Surligneur (S) : un trait large et transparent', 's'],
    ['cercle', 'circle-large', 'Entourer (C) : glisse pour tracer un cercle', 'c'],
    ['gomme', 'trash', 'Gomme (E) : clique un trait, un cercle, un lien ou une carte', 'e'],
  ];

  function rendre(v, ctx) {
    const c = ctx.etat.camp;
    const t = c.tableaux.find((x) => x.id === sel) || null;
    const sauver = () => { if (t) ctx.sauverObjet('tableaux', t); };

    // --- Liste des tableaux ---
    const nouveau = async () => {
      const o = await ctx.nouvelObjet('tableaux', Tableau.norm({ nom: `Tableau ${c.tableaux.length + 1}` }));
      sel = o.id; annuler = []; refaire = []; choix = null; ctx.rafraichir();
    };
    const liste = el('div', { className: 'liste' }, ...c.tableaux.map((x) => el('div', { className: `ligne${x.id === sel ? ' on' : ''}`, onclick: () => { sel = x.id; annuler = []; refaire = []; choix = null; ctx.rafraichir(); } },
      ico('pinned'), el('span', { className: 'ligne-nom' }, x.nom))));
    const gauche = el('aside', { className: 'panneau liste-cartes' },
      el('div', { className: 'panneau-tete' }, 'Tableaux', el('button', { className: 'icon-button', title: 'Nouveau tableau', onclick: () => nouveau().catch(ctx.erreur) }, ico('add'))),
      el('div', { className: 'defile' }, c.tableaux.length ? liste : el('p', { className: 'aide' }, 'Un tableau blanc pour réfléchir : pistes, suspects, intrigues, liens entre les PNJ. Pour toi seul.')));
    if (!t) {
      v.replaceChildren(gauche, el('div', { className: 'vide-centre' }, ico('pinned'), el('p', {}, 'Pose des notes et des éléments de ta bibliothèque, relie-les, entoure, surligne.'), el('button', { className: 'button primary', onclick: () => nouveau().catch(ctx.erreur) }, ico('add'), 'Nouveau tableau')));
      return;
    }

    // --- Annuler / refaire ---
    const instantane = () => { annuler.push(JSON.stringify({ elements: t.elements, liens: t.liens, traits: t.traits })); if (annuler.length > 100) annuler.shift(); refaire = []; };
    const restaurer = (pile, autre) => {
      const s = pile.pop(); if (!s) return;
      autre.push(JSON.stringify({ elements: t.elements, liens: t.liens, traits: t.traits }));
      Object.assign(t, JSON.parse(s)); choix = null; edition = null; sauver(); dessiner();
    };

    // --- Le tableau ---
    const zone = el('div', { className: 'tableau-zone', tabIndex: 0 });
    const monde = el('div', { className: 'tableau-monde' });
    const svg = svgEl('svg', { class: 'tableau-svg', width: '1', height: '1' });
    const defs = svgEl('defs');
    svg.append(defs);
    const fond = el('div', { className: 'tableau-cartes fond' });   // les cadres, sous tout le reste
    const dessus = el('div', { className: 'tableau-cartes' });       // les autres cartes
    monde.append(fond, svg, dessus);
    zone.append(monde);
    let vue = t.vue;
    const appliquerVue = () => {
      monde.style.transform = `translate(${vue.x}px, ${vue.y}px) scale(${vue.s})`;
      zone.style.backgroundPosition = `${vue.x}px ${vue.y}px`;
      zone.style.backgroundSize = `${24 * vue.s}px ${24 * vue.s}px`;
    };
    const versMonde = (ev) => { const r = zone.getBoundingClientRect(); return [(ev.clientX - r.left - vue.x) / vue.s, (ev.clientY - r.top - vue.y) / vue.s]; };
    const element = (eid) => t.elements.find((e) => e.id === eid);

    function refEn(e) {
      const [g, rid] = [e.ref.split(':')[0], e.ref.slice(e.ref.indexOf(':') + 1)];
      if (g === 'medias') { const m = c.medias.find((x) => x.fichier === rid); return m ? { nom: Biblio.nomMedia(m), sorte: Biblio.sorteMedia(m.fichier), image: Biblio.sorteMedia(m.fichier) === 'image' ? m.fichier : '' } : null; }
      const o = (c[g] || []).find((x) => x.id === rid);
      if (!o) return null;
      if (g === 'fiches') return { nom: o.nom, sorte: o.sorte, ligne: Biblio.ligneFiche(o), image: o.image };
      if (g === 'notes') return { nom: o.nom, sorte: 'note', ligne: o.texte.replace(/[#*>`[\]]/g, '').replace(/\s+/g, ' ').trim().slice(0, 220) };
      return { nom: o.nom, sorte: 'table', ligne: `${o.lignes.length} lignes` };
    }
    function carte(e) {
      const n = el('div', { className: `tb-el tb-${e.sorte}${choix?.id === e.id ? ' choisi' : ''}`, dataset: { id: e.id } });
      Object.assign(n.style, { left: `${e.x}px`, top: `${e.y}px`, width: `${e.l}px`, height: `${e.h}px` });
      n.style.setProperty('--c', e.couleur);
      if (e.sorte === 'ref') {
        const r = refEn(e);
        const s = Biblio.SORTES[r?.sorte] || Biblio.SORTES.note;
        if (!r) n.append(el('div', { className: 'tb-ref-tete' }, ico('warning'), el('b', {}, 'Élément supprimé')));
        else if (r.sorte === 'image' && r.image) n.append(el('img', { src: ctx.urlMedia(r.image), alt: '', draggable: false }), el('div', { className: 'tb-legende' }, r.nom));
        else {
          n.append(el('div', { className: 'tb-ref-tete', style: `--s:${s.couleur}` }, r.image ? el('img', { className: 'tb-portrait', src: ctx.urlMedia(r.image), alt: '', draggable: false }) : ico(s.icone), el('b', {}, r.nom)),
            r.ligne ? el('div', { className: 'tb-ref-ligne' }, r.ligne) : '');
        }
        n.title = 'Double-clic : ouvrir dans la bibliothèque';
      } else if (edition === e.id) {
        const ta = el('textarea', { value: e.texte, spellcheck: true, placeholder: e.sorte === 'cadre' ? 'Titre du cadre' : 'Écris…' });
        ta.addEventListener('input', () => { e.texte = ta.value; sauver(); });
        ta.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' || (ev.key === 'Enter' && ev.ctrlKey)) { ev.stopPropagation(); edition = null; dessiner(); zone.focus(); } });
        ta.addEventListener('blur', () => { if (edition === e.id) { edition = null; dessiner(); } });
        ta.addEventListener('pointerdown', (ev) => ev.stopPropagation());
        n.append(ta);
        const focus = () => { if (!ta.isConnected || document.activeElement === ta) return; ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); };
        queueMicrotask(focus); setTimeout(focus);
      } else if (e.sorte === 'cadre') n.append(el('div', { className: 'tb-cadre-titre' }, e.texte || 'Cadre'));
      else n.append(el('div', { className: `tb-corps${e.texte ? '' : ' vide'}` }, e.texte || (e.sorte === 'note' ? 'Double-clic pour écrire' : 'Texte')));
      n.append(el('span', { className: 'tb-poignee', title: 'Agrandir', dataset: { poignee: '1' } }));
      return n;
    }
    function dessiner() {
      fond.replaceChildren(...t.elements.filter((e) => e.sorte === 'cadre').map(carte));
      dessus.replaceChildren(...t.elements.filter((e) => e.sorte !== 'cadre').map(carte));
      // Liens, traits et cercles en SVG
      while (svg.lastChild && svg.lastChild !== defs) svg.lastChild.remove();
      defs.replaceChildren();
      const couleurs = new Set(t.liens.map((l) => l.couleur));
      for (const k of couleurs) {
        const m = svgEl('marker', { id: `fl-${k.slice(1)}`, viewBox: '0 0 10 10', refX: '9', refY: '5', markerWidth: '7', markerHeight: '7', orient: 'auto-start-reverse' });
        m.append(svgEl('path', { d: 'M0,0 L10,5 L0,10 z', fill: k }));
        defs.append(m);
      }
      for (const tr of t.traits) {
        const ch = choix?.id === tr.id;
        let forme;
        if (tr.sorte === 'cercle') forme = svgEl('ellipse', { cx: tr.x + tr.l / 2, cy: tr.y + tr.h / 2, rx: tr.l / 2, ry: tr.h / 2, fill: 'none', stroke: tr.couleur, 'stroke-width': 4 });
        else forme = svgEl('polyline', { points: tr.points.map((p) => p.join(',')).join(' '), fill: 'none', stroke: tr.couleur, 'stroke-width': tr.sorte === 'surligneur' ? 22 : 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: tr.sorte === 'surligneur' ? 0.38 : 1 });
        forme.dataset.trait = tr.id;
        if (ch) forme.setAttribute('class', 'choisi');
        svg.append(forme);
      }
      for (const l of t.liens) {
        const de = element(l.de), a = element(l.a);
        if (!de || !a) continue;
        const [p, q] = Tableau.segment(de, a);
        const g = svgEl('g', { class: `tb-lien${choix?.id === l.id ? ' choisi' : ''}` });
        g.dataset.lien = l.id;
        g.append(svgEl('line', { x1: p[0], y1: p[1], x2: q[0], y2: q[1], stroke: 'transparent', 'stroke-width': 14 }),
          svgEl('line', { x1: p[0], y1: p[1], x2: q[0], y2: q[1], stroke: l.couleur, 'stroke-width': 2.5, ...(l.fleche ? { 'marker-end': `url(#fl-${l.couleur.slice(1)})` } : {}) }));
        if (l.texte) {
          const tx = svgEl('text', { x: (p[0] + q[0]) / 2, y: (p[1] + q[1]) / 2 - 6, fill: l.couleur, 'text-anchor': 'middle', class: 'tb-lien-texte' });
          tx.textContent = l.texte;
          g.append(tx);
        }
        svg.append(g);
      }
      if (geste?.apercu) svg.append(geste.apercu);
      // Un texte prend la largeur de ce qu'il dit : on garde sa taille pour les liens et « Tout voir ».
      for (const n of $$('.tb-el.tb-texte', dessus)) { const e = element(n.dataset.id); if (e && n.offsetWidth) { e.l = n.offsetWidth; e.h = n.offsetHeight; } }
      majPanneauChoix();
    }

    // --- Gestes ---
    let geste = null;
    let espace = false;
    zone.addEventListener('pointerdown', (ev) => {
      if (ev.target.closest('textarea')) return;
      edition = null;
      ev.preventDefault(); // garde le clavier pour la carte qu'on va peut-être écrire
      zone.focus();
      const w = versMonde(ev);
      const cible = ev.target.closest('.tb-el');
      const eid = cible?.dataset.id;
      const lienId = ev.target.closest('[data-lien]')?.dataset.lien || ev.target.closest('g[data-lien]')?.dataset.lien;
      if (ev.button === 1 || (ev.button === 0 && espace)) { geste = { sorte: 'pan', ex: ev.clientX, ey: ev.clientY, vx: vue.x, vy: vue.y }; zone.setPointerCapture(ev.pointerId); return; }
      if (ev.button !== 0) return;
      zone.setPointerCapture(ev.pointerId);
      if (outil === 'gomme') {
        instantane();
        if (eid) Tableau.retirer(t, eid);
        else if (lienId) t.liens = t.liens.filter((l) => l.id !== lienId);
        else { const tr = Tableau.traitA(t, ...w, 8 / vue.s); if (tr) t.traits = t.traits.filter((x) => x !== tr); else annuler.pop(); }
        choix = null; sauver(); dessiner();
        geste = { sorte: 'gomme' };
        return;
      }
      if (outil === 'note' || outil === 'texte') {
        instantane();
        const [l, h] = Tableau.TAILLES[outil];
        const e = Tableau.normElement({ sorte: outil, x: Math.round(w[0] - l / 2), y: Math.round(w[1] - h / 2), couleur: outil === 'texte' ? '#e5e7eb' : couleur });
        t.elements.push(e); choix = { sorte: 'element', id: e.id }; edition = e.id;
        outil = 'main'; majOutils(); sauver(); dessiner();
        return;
      }
      if (outil === 'cadre' || outil === 'cercle') { geste = { sorte: outil, a: w, b: w, apercu: null }; return; }
      if (outil === 'crayon' || outil === 'surligneur') { geste = { sorte: 'trait', points: [w], apercu: null }; return; }
      if (outil === 'lien') { if (eid) geste = { sorte: 'lien', de: eid, b: w, apercu: null }; return; }
      // Main : prendre une carte (ou l'agrandir), choisir un lien ou un trait, sinon glisser le fond.
      if (eid) {
        const e = element(eid);
        choix = { sorte: 'element', id: eid };
        if (ev.target.dataset.poignee) geste = { sorte: 'taille', e, l0: e.l, h0: e.h, a: w, avant: null };
        else geste = { sorte: 'deplacer', e, dx: w[0] - e.x, dy: w[1] - e.y, x0: e.x, y0: e.y, avant: JSON.stringify({ elements: t.elements, liens: t.liens, traits: t.traits }), dedans: e.sorte === 'cadre' ? dansCadre(e) : [] };
        if (geste.sorte === 'taille') geste.avant = JSON.stringify({ elements: t.elements, liens: t.liens, traits: t.traits });
        dessiner();
        return;
      }
      if (lienId) { choix = { sorte: 'lien', id: lienId }; dessiner(); return; }
      const tr = Tableau.traitA(t, ...w, 8 / vue.s);
      if (tr) { choix = { sorte: 'trait', id: tr.id }; dessiner(); return; }
      choix = null; dessiner();
      geste = { sorte: 'pan', ex: ev.clientX, ey: ev.clientY, vx: vue.x, vy: vue.y };
    });
    // Ce qu'un cadre contient (bouge avec lui).
    const dansCadre = (cadre) => [
      ...t.elements.filter((e) => e !== cadre && e.x >= cadre.x && e.y >= cadre.y && e.x + e.l <= cadre.x + cadre.l && e.y + e.h <= cadre.y + cadre.h).map((e) => ({ o: e, x: e.x, y: e.y })),
      ...t.traits.filter((tr) => (tr.sorte === 'cercle' ? [[tr.x, tr.y], [tr.x + tr.l, tr.y + tr.h]] : tr.points).every((p) => p[0] >= cadre.x && p[1] >= cadre.y && p[0] <= cadre.x + cadre.l && p[1] <= cadre.y + cadre.h)).map((tr) => ({ o: tr, x: tr.x, y: tr.y, points: tr.points?.map((p) => [...p]) })),
    ];
    zone.addEventListener('pointermove', (ev) => {
      if (!geste) return;
      const w = versMonde(ev);
      if (geste.sorte === 'pan') { vue.x = geste.vx + ev.clientX - geste.ex; vue.y = geste.vy + ev.clientY - geste.ey; appliquerVue(); return; }
      if (geste.sorte === 'deplacer') {
        const e = geste.e;
        e.x = Math.round(w[0] - geste.dx); e.y = Math.round(w[1] - geste.dy);
        const dx = e.x - geste.x0, dy = e.y - geste.y0;
        for (const d of geste.dedans) {
          if (d.points) d.o.points = d.points.map((p) => [p[0] + dx, p[1] + dy]);
          else { d.o.x = d.x + dx; d.o.y = d.y + dy; }
        }
        geste.bouge = true; dessiner(); return;
      }
      if (geste.sorte === 'taille') { geste.e.l = Math.max(60, Math.round(geste.l0 + w[0] - geste.a[0])); geste.e.h = Math.max(36, Math.round(geste.h0 + w[1] - geste.a[1])); geste.bouge = true; dessiner(); return; }
      if (geste.sorte === 'gomme') {
        const cible = document.elementFromPoint(ev.clientX, ev.clientY);
        const tr = Tableau.traitA(t, ...w, 8 / vue.s);
        if (tr && !cible?.closest('.tb-el')) { t.traits = t.traits.filter((x) => x !== tr); sauver(); dessiner(); }
        return;
      }
      if (geste.sorte === 'trait') {
        geste.points.push(w);
        geste.apercu = svgEl('polyline', { points: geste.points.map((p) => p.join(',')).join(' '), fill: 'none', stroke: couleur, 'stroke-width': outil === 'surligneur' ? 22 : 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: outil === 'surligneur' ? 0.38 : 1 });
      } else if (geste.sorte === 'cercle' || geste.sorte === 'cadre') {
        geste.b = w;
        const [x, y, l, h] = [Math.min(geste.a[0], w[0]), Math.min(geste.a[1], w[1]), Math.abs(w[0] - geste.a[0]), Math.abs(w[1] - geste.a[1])];
        geste.apercu = geste.sorte === 'cercle' ? svgEl('ellipse', { cx: x + l / 2, cy: y + h / 2, rx: l / 2, ry: h / 2, fill: 'none', stroke: couleur, 'stroke-width': 4 })
          : svgEl('rect', { x, y, width: l, height: h, fill: 'none', stroke: couleur, 'stroke-width': 2, 'stroke-dasharray': '8 6', rx: 12 });
      } else if (geste.sorte === 'lien') {
        geste.b = w;
        const de = element(geste.de);
        geste.apercu = svgEl('line', { x1: de.x + de.l / 2, y1: de.y + de.h / 2, x2: w[0], y2: w[1], stroke: couleur, 'stroke-width': 2.5, 'stroke-dasharray': '6 5' });
      }
      dessiner();
    });
    zone.addEventListener('pointerup', (ev) => {
      const g = geste;
      geste = null;
      if (!g) return;
      if (g.sorte === 'pan') { t.vue = { ...vue }; sauver(); return; }
      if (g.sorte === 'deplacer' || g.sorte === 'taille') { if (g.bouge) { annuler.push(g.avant); refaire = []; sauver(); } dessiner(); return; }
      if (g.sorte === 'trait' && g.points.length >= 2) { instantane(); t.traits.push(Tableau.normTrait({ sorte: outil, points: Tableau.alleger(g.points), couleur })); sauver(); }
      if ((g.sorte === 'cercle' || g.sorte === 'cadre') && Math.abs(g.b[0] - g.a[0]) > 8 && Math.abs(g.b[1] - g.a[1]) > 8) {
        instantane();
        const r = { x: Math.round(Math.min(g.a[0], g.b[0])), y: Math.round(Math.min(g.a[1], g.b[1])), l: Math.round(Math.abs(g.b[0] - g.a[0])), h: Math.round(Math.abs(g.b[1] - g.a[1])) };
        if (g.sorte === 'cercle') t.traits.push(Tableau.normTrait({ sorte: 'cercle', ...r, couleur }));
        else { const e = Tableau.normElement({ sorte: 'cadre', ...r, couleur }); t.elements.push(e); choix = { sorte: 'element', id: e.id }; edition = e.id; }
        sauver();
      }
      if (g.sorte === 'lien') {
        const cible = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.tb-el');
        if (cible && cible.dataset.id !== g.de) { instantane(); const l = Tableau.relier(t, g.de, cible.dataset.id, { couleur }); if (l) choix = { sorte: 'lien', id: l.id }; else annuler.pop(); sauver(); }
      }
      dessiner();
    });
    zone.addEventListener('dblclick', (ev) => {
      const cible = ev.target.closest('.tb-el');
      if (!cible) { if (outil === 'main') { // un double-clic sur le fond pose une note
        instantane();
        const w = versMonde(ev);
        const e = Tableau.normElement({ sorte: 'note', x: Math.round(w[0] - 100), y: Math.round(w[1] - 70), couleur });
        t.elements.push(e); choix = { sorte: 'element', id: e.id }; edition = e.id; sauver(); dessiner();
      } return; }
      const e = element(cible.dataset.id);
      if (e.sorte === 'ref') { if (element(e.id) && e.ref) ctx.ouvrirElement(e.ref); return; }
      edition = e.id; dessiner();
    });
    zone.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      const r = zone.getBoundingClientRect();
      const [ex, ey] = [ev.clientX - r.left, ev.clientY - r.top];
      const [wx, wy] = [(ex - vue.x) / vue.s, (ey - vue.y) / vue.s];
      vue.s = Math.min(3, Math.max(0.15, vue.s * Math.exp(-ev.deltaY * 0.0015)));
      vue.x = ex - wx * vue.s; vue.y = ey - wy * vue.s;
      appliquerVue(); t.vue = { ...vue }; sauver();
    }, { passive: false });
    zone.addEventListener('keydown', (ev) => {
      if (ev.target.closest('textarea, input')) return;
      if (ev.code === 'Space') { espace = true; zone.classList.add('pan'); ev.preventDefault(); return; }
      if (ev.ctrlKey && ev.key.toLowerCase() === 'z') { ev.preventDefault(); ev.stopPropagation(); restaurer(annuler, refaire); return; }
      if (ev.ctrlKey && ev.key.toLowerCase() === 'y') { ev.preventDefault(); ev.stopPropagation(); restaurer(refaire, annuler); return; }
      if ((ev.key === 'Delete' || ev.key === 'Backspace') && choix) { ev.preventDefault(); ev.stopPropagation(); supprimerChoix(); return; }
      if (ev.key === 'Escape') { ev.stopPropagation(); choix = null; outil = 'main'; majOutils(); dessiner(); return; }
      if (ev.key === 'Enter' && choix?.sorte === 'element' && element(choix.id)?.sorte !== 'ref') { ev.preventDefault(); edition = choix.id; dessiner(); return; }
      if (ev.ctrlKey || ev.altKey || ev.metaKey) return;
      const o = OUTILS.find((x) => x[3] === ev.key.toLowerCase());
      if (o) { ev.stopPropagation(); outil = o[0]; majOutils(); }
    });
    zone.addEventListener('keyup', (ev) => { if (ev.code === 'Space') { espace = false; zone.classList.remove('pan'); } });
    function supprimerChoix() {
      if (!choix) return;
      instantane();
      if (choix.sorte === 'element') Tableau.retirer(t, choix.id);
      else if (choix.sorte === 'lien') t.liens = t.liens.filter((l) => l.id !== choix.id);
      else t.traits = t.traits.filter((x) => x.id !== choix.id);
      choix = null; sauver(); dessiner();
    }

    // Glisser un élément de la bibliothèque (panneau de droite) sur le tableau.
    zone.addEventListener('dragover', (ev) => { if ([...ev.dataTransfer.types].includes('text/volva-element')) { ev.preventDefault(); zone.classList.add('cible'); } });
    zone.addEventListener('dragleave', () => zone.classList.remove('cible'));
    zone.addEventListener('drop', (ev) => {
      zone.classList.remove('cible');
      const cle = ev.dataTransfer.getData('text/volva-element');
      if (!cle) return;
      ev.preventDefault();
      instantane();
      const w = versMonde(ev);
      const image = cle.startsWith('medias:') && Biblio.sorteMedia(cle.slice(7)) === 'image';
      const [l, h] = image ? [220, 170] : Tableau.TAILLES.ref;
      const e = Tableau.normElement({ sorte: 'ref', ref: cle, x: Math.round(w[0] - l / 2), y: Math.round(w[1] - h / 2), l, h });
      t.elements.push(e); choix = { sorte: 'element', id: e.id }; sauver(); dessiner();
    });

    // --- Barre d'outils et couleurs ---
    const barre = el('div', { className: 'barre-outils' });
    const aide = el('div', { className: 'aide-outil' });
    function majOutils() {
      for (const b of $$('[data-outil]', barre)) b.classList.toggle('on', b.dataset.outil === outil);
      aide.textContent = OUTILS.find((o) => o[0] === outil)[2];
      zone.dataset.outil = outil;
    }
    barre.append(...OUTILS.map(([o, i, titre]) => el('button', { className: 'icon-button', title: titre, dataset: { outil: o }, onclick: () => { outil = o; majOutils(); zone.focus(); } }, ico(i))),
      el('span', { className: 'sep' }),
      ...Tableau.COULEURS.map((k) => el('button', { className: `tb-couleur${k === couleur ? ' on' : ''}`, style: `background:${k}`, title: 'Couleur (aussi celle de ce qui est choisi)', onclick: (ev) => {
        couleur = k;
        for (const b of $$('.tb-couleur', barre)) b.classList.toggle('on', b === ev.currentTarget);
        const o = choix && (choix.sorte === 'element' ? element(choix.id) : choix.sorte === 'lien' ? t.liens.find((l) => l.id === choix.id) : t.traits.find((x) => x.id === choix.id));
        if (o) { instantane(); o.couleur = k; sauver(); dessiner(); }
        zone.focus();
      } })),
      el('span', { className: 'sep' }),
      el('button', { className: 'icon-button', title: 'Annuler (Ctrl+Z)', onclick: () => restaurer(annuler, refaire) }, ico('discard')),
      el('button', { className: 'icon-button', title: 'Refaire (Ctrl+Y)', onclick: () => restaurer(refaire, annuler) }, ico('redo')),
      el('button', { className: 'icon-button', title: 'Tout voir', onclick: () => toutVoir() }, ico('screen-full')));
    function toutVoir() {
      const b = Tableau.cadreTout(t);
      const r = zone.getBoundingClientRect();
      if (!b || !r.width) { vue = { x: r.width / 2, y: r.height / 2, s: 1 }; }
      else { const s = Math.min(1.2, Math.max(0.15, Math.min((r.width - 80) / Math.max(1, b.l), (r.height - 80) / Math.max(1, b.h)))); vue = { s, x: r.width / 2 - (b.x + b.l / 2) * s, y: r.height / 2 - (b.y + b.h / 2) * s }; }
      t.vue = { ...vue }; appliquerVue(); sauver();
    }

    // --- Panneau de droite : ce qui est choisi, puis la bibliothèque à glisser ---
    const zoneChoix = el('div', { className: 'tb-choix' });
    function majPanneauChoix() {
      if (!choix) { zoneChoix.replaceChildren(); return; }
      if (choix.sorte === 'lien') {
        const l = t.liens.find((x) => x.id === choix.id);
        if (!l) { zoneChoix.replaceChildren(); return; }
        const i = el('input', { type: 'text', value: l.texte, placeholder: 'Ex. : frère de, ment à, a vu…' });
        i.addEventListener('input', () => { l.texte = i.value; sauver(); const g = $(`g[data-lien="${l.id}"] text`, svg); if (g) g.textContent = l.texte; else dessiner(); });
        i.addEventListener('change', () => dessiner());
        zoneChoix.replaceChildren(el('div', { className: 'sous-titre' }, 'Lien'), ctx.champ('Texte du lien', i),
          el('div', { className: 'ligne-boutons' },
            el('button', { className: 'button small', onclick: () => { instantane(); [l.de, l.a] = [l.a, l.de]; sauver(); dessiner(); } }, ico('arrow-swap'), 'Inverser'),
            el('button', { className: 'button small', onclick: () => { instantane(); l.fleche = !l.fleche; sauver(); dessiner(); } }, ico(l.fleche ? 'dash' : 'arrow-right'), l.fleche ? 'Sans flèche' : 'Avec flèche'),
            el('button', { className: 'button small danger', onclick: supprimerChoix }, ico('trash'), 'Retirer')));
        return;
      }
      if (choix.sorte === 'trait') { zoneChoix.replaceChildren(el('div', { className: 'sous-titre' }, 'Trait'), el('p', { className: 'aide' }, 'Choisis une couleur dans la barre pour le recolorer.'), el('button', { className: 'button small danger', onclick: supprimerChoix }, ico('trash'), 'Retirer')); return; }
      const e = element(choix.id);
      if (!e) { zoneChoix.replaceChildren(); return; }
      const lies = t.liens.filter((l) => l.de === e.id || l.a === e.id).length;
      zoneChoix.replaceChildren(el('div', { className: 'sous-titre' }, { note: 'Note', texte: 'Texte', cadre: 'Cadre', ref: 'Élément de la bibliothèque' }[e.sorte]),
        el('p', { className: 'aide' }, e.sorte === 'ref' ? 'Double-clic : l\'ouvrir dans la bibliothèque.' : 'Double-clic ou Entrée : écrire. Coin en bas à droite : agrandir.'),
        lies ? el('p', { className: 'aide' }, `${lies} lien${lies > 1 ? 's' : ''}.`) : '',
        el('div', { className: 'ligne-boutons' },
          el('button', { className: 'button small', onclick: () => { instantane(); const copie = Tableau.normElement({ ...e, id: '', x: e.x + 24, y: e.y + 24 }); t.elements.push(copie); choix = { sorte: 'element', id: copie.id }; sauver(); dessiner(); } }, ico('copy'), 'Dupliquer'),
          el('button', { className: 'button small danger', onclick: supprimerChoix }, ico('trash'), 'Retirer')));
    }
    const listeBiblio = el('div', { className: 'liste' });
    const chercher = el('input', { type: 'search', placeholder: 'Chercher dans la bibliothèque', value: recherche });
    function majBiblio() {
      const q = Biblio.sansAccents(recherche).toLowerCase().split(/\s+/).filter(Boolean);
      const tous = Biblio.elements(c).filter((x) => x.sorte !== 'audio' && x.sorte !== 'musique' && x.sorte !== 'document' && x.sorte !== 'video')
        .filter((x) => q.every((m) => Biblio.sansAccents(`${x.nom} ${x.dossier} ${x.tags.join(' ')}`).toLowerCase().includes(m)));
      listeBiblio.replaceChildren(...tous.slice(0, 200).map((x) => {
        const s = Biblio.SORTES[x.sorte] || Biblio.SORTES.note;
        return el('div', { className: 'ligne', draggable: true, title: 'Glisser sur le tableau', ondragstart: (ev) => ev.dataTransfer.setData('text/volva-element', x.cle) },
          el('i', { className: `codicon codicon-${s.icone}`, style: `color:${s.couleur}` }), el('span', { className: 'ligne-nom' }, x.nom), el('small', {}, s.court || ''));
      }));
      if (!tous.length) listeBiblio.append(el('p', { className: 'aide' }, 'Rien ne correspond.'));
    }
    chercher.addEventListener('input', () => { recherche = chercher.value; majBiblio(); });
    majBiblio();

    const nom = el('input', { type: 'text', className: 'titre-section-input', value: t.nom });
    nom.addEventListener('input', () => { t.nom = nom.value; sauver(); });
    nom.addEventListener('change', () => ctx.rafraichir());
    const droit = el('aside', { className: 'panneau detail-carte' },
      el('div', { className: 'detail-tete' }, ico('pinned'), el('span', { className: 'detail-titre' }, 'Tableau'), el('span', { className: 'detail-sorte' }, 'MJ seulement')),
      el('div', { className: 'defile detail-corps' }, zoneChoix,
        el('div', { className: 'sous-titre' }, 'Glisser depuis la bibliothèque'),
        chercher, listeBiblio),
      el('div', { className: 'detail-pied' }, el('span', { className: 'spacer' }),
        el('button', { className: 'button small danger', onclick: async () => {
          if (!(await Dialogs.ask('Supprimer le tableau ?', `« ${t.nom} » ira dans la corbeille. Les éléments de la bibliothèque restent.`, [{ label: 'Annuler', value: false }, { label: 'Supprimer', value: true, primary: true, danger: true }]))) return;
          await ctx.supprimerObjet('tableaux', t); sel = null; ctx.rafraichir();
        } }, ico('trash'), 'Supprimer')));

    v.replaceChildren(gauche, el('div', { className: 'centre-plateau' },
      el('div', { className: 'tb-tete' }, nom, el('span', { className: 'spacer' }), barre), zone, aide), droit);
    majOutils();
    appliquerVue();
    dessiner();
    // Premier affichage d'un tableau vide : l'origine au milieu.
    if (!t.vue.x && !t.vue.y) requestAnimationFrame(() => toutVoir());
  }

  return { rendre, OUTILS };
})();
