// Völva : l'interface d'un tableau blanc, la même chez le MJ (hub) et chez les joueurs (navigateur).
// TableauVue.creer({ tableau, lecture, refEn, ouvrir, changer, actionsChoix }) →
//   { zone, barre, aide, afficher(tableau, { lecture }), occupe(), ajouterRef(cle), toutVoir() }
//   refEn(cle) → { nom, icone, couleur, ligne, image (adresse) } | null : un élément de la bibliothèque
//   changer(t) : le tableau t a changé (à enregistrer ou envoyer) ; ouvrir(cle) : double-clic sur un élément
//   actionsChoix(ids) → boutons en plus pour ce qui est choisi (« Envoyer à… »)
// Besoin de : base.js (el, ico, $$), tableau.js.

const TableauVue = (() => {
  const NS = 'http://www.w3.org/2000/svg';
  const svgEl = (tag, attrs = {}) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  const OUTILS = [
    ['main', 'move', 'Choisir et déplacer (V). Maj+clic : choisir plusieurs, Maj+glisser : un rectangle. Glisser le fond : se déplacer. Molette : zoom', 'v'],
    ['note', 'note', 'Note (N) : clique pour en poser une', 'n'],
    ['texte', 'text-size', 'Texte (T) : un titre posé sur le tableau', 't'],
    ['cadre', 'primitive-square', 'Cadre (F) : glisse pour regrouper une zone', 'f'],
    ['lien', 'arrow-right', 'Relier (L) : glisse d\'une carte à une autre', 'l'],
    ['crayon', 'edit', 'Crayon (P) : écrire ou dessiner à main levée', 'p'],
    ['surligneur', 'symbol-color', 'Surligneur (S) : un trait large et transparent', 's'],
    ['cercle', 'circle-large', 'Entourer (C) : glisse pour tracer un cercle', 'c'],
    ['gomme', 'trash', 'Gomme (E) : clique un trait, un cercle, un lien ou une carte', 'e'],
  ];
  let couleurCommune = Tableau.COULEURS[0];

  function creer(o) {
    let t = o.tableau;
    let lecture = Boolean(o.lecture);
    let outil = 'main';
    let couleur = couleurCommune;
    let choix = new Set();
    let edition = null;
    let annuler = [], refaire = [];
    let geste = null, espace = false;
    let vue = { ...t.vue };
    const changer = () => { o.changer?.(t); };

    const zone = el('div', { className: 'tableau-zone', tabIndex: 0 });
    const monde = el('div', { className: 'tableau-monde' });
    const svg = svgEl('svg', { class: 'tableau-svg', width: '1', height: '1' });
    const defs = svgEl('defs');
    svg.append(defs);
    const fond = el('div', { className: 'tableau-cartes fond' });
    const dessus = el('div', { className: 'tableau-cartes' });
    const flottant = el('div', { className: 'tb-flottant', hidden: true });
    monde.append(fond, svg, dessus);
    zone.append(monde, flottant);
    const appliquerVue = () => {
      monde.style.transform = `translate(${vue.x}px, ${vue.y}px) scale(${vue.s})`;
      zone.style.backgroundPosition = `${vue.x}px ${vue.y}px`;
      zone.style.backgroundSize = `${24 * vue.s}px ${24 * vue.s}px`;
    };
    const versMonde = (ev) => { const r = zone.getBoundingClientRect(); return [(ev.clientX - r.left - vue.x) / vue.s, (ev.clientY - r.top - vue.y) / vue.s]; };
    const element = (id) => t.elements.find((e) => e.id === id);
    const copie = () => JSON.stringify({ elements: t.elements, liens: t.liens, traits: t.traits });
    const instantane = () => { annuler.push(copie()); if (annuler.length > 100) annuler.shift(); refaire = []; };
    const restaurer = (pile, autre) => {
      if (lecture) return;
      const s = pile.pop(); if (!s) return;
      autre.push(copie());
      Object.assign(t, JSON.parse(s)); choix.clear(); edition = null; changer(); dessiner();
    };

    // --- Une carte ---
    function carte(e) {
      const n = el('div', { className: `tb-el tb-${e.sorte}${choix.has(e.id) ? ' choisi' : ''}`, dataset: { id: e.id } });
      Object.assign(n.style, { left: `${e.x}px`, top: `${e.y}px`, width: `${e.l}px`, height: `${e.h}px` });
      n.style.setProperty('--c', e.couleur);
      if (e.sorte === 'ref') {
        const r = o.refEn?.(e.ref) || null;
        if (!r) n.append(el('div', { className: 'tb-ref-tete' }, ico('lock'), el('b', {}, 'Élément du MJ')));
        else if (r.sorte === 'image' && r.image) n.append(el('img', { src: r.image, alt: '', draggable: false }), el('div', { className: 'tb-legende' }, r.nom));
        else {
          n.append(el('div', { className: 'tb-ref-tete', style: `--s:${r.couleur || '#e2e4ea'}` }, r.image ? el('img', { className: 'tb-portrait', src: r.image, alt: '', draggable: false }) : ico(r.icone || 'note'), el('b', {}, r.nom)),
            r.ligne ? el('div', { className: 'tb-ref-ligne' }, r.ligne) : '');
        }
        if (o.ouvrir && r) n.title = 'Double-clic : ouvrir';
      } else if (edition === e.id && !lecture) {
        const ta = el('textarea', { value: e.texte, spellcheck: true, placeholder: e.sorte === 'cadre' ? 'Titre du cadre' : 'Écris…', maxLength: 4000 });
        ta.addEventListener('input', () => { e.texte = ta.value; changer(); });
        ta.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' || (ev.key === 'Enter' && ev.ctrlKey)) { ev.stopPropagation(); edition = null; dessiner(); zone.focus(); } });
        ta.addEventListener('blur', () => { if (edition === e.id) { edition = null; dessiner(); } });
        ta.addEventListener('pointerdown', (ev) => ev.stopPropagation());
        n.append(ta);
        const focus = () => { if (!ta.isConnected || document.activeElement === ta) return; ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); };
        queueMicrotask(focus); setTimeout(focus);
      } else if (e.sorte === 'cadre') n.append(el('div', { className: 'tb-cadre-titre' }, e.texte || 'Cadre'));
      else n.append(el('div', { className: `tb-corps${e.texte ? '' : ' vide'}` }, e.texte || (e.sorte === 'note' ? (lecture ? '' : 'Double-clic pour écrire') : 'Texte')));
      if (!lecture) n.append(el('span', { className: 'tb-poignee', title: 'Agrandir', dataset: { poignee: '1' } }));
      return n;
    }
    function dessiner() {
      fond.replaceChildren(...t.elements.filter((e) => e.sorte === 'cadre').map(carte));
      dessus.replaceChildren(...t.elements.filter((e) => e.sorte !== 'cadre').map(carte));
      while (svg.lastChild && svg.lastChild !== defs) svg.lastChild.remove();
      defs.replaceChildren();
      for (const k of new Set(t.liens.map((l) => l.couleur))) {
        const m = svgEl('marker', { id: `fl-${k.slice(1)}`, viewBox: '0 0 10 10', refX: '9', refY: '5', markerWidth: '7', markerHeight: '7', orient: 'auto-start-reverse' });
        m.append(svgEl('path', { d: 'M0,0 L10,5 L0,10 z', fill: k }));
        defs.append(m);
      }
      for (const tr of t.traits) {
        let forme;
        if (tr.sorte === 'cercle') forme = svgEl('ellipse', { cx: tr.x + tr.l / 2, cy: tr.y + tr.h / 2, rx: tr.l / 2, ry: tr.h / 2, fill: 'none', stroke: tr.couleur, 'stroke-width': 4 });
        else forme = svgEl('polyline', { points: tr.points.map((p) => p.join(',')).join(' '), fill: 'none', stroke: tr.couleur, 'stroke-width': tr.sorte === 'surligneur' ? 22 : 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: tr.sorte === 'surligneur' ? 0.38 : 1 });
        forme.dataset.trait = tr.id;
        if (choix.has(tr.id)) forme.setAttribute('class', 'choisi');
        svg.append(forme);
      }
      for (const l of t.liens) {
        const de = element(l.de), a = element(l.a);
        if (!de || !a) continue;
        const [p, q] = Tableau.segment(de, a);
        const g = svgEl('g', { class: `tb-lien${choix.has(l.id) ? ' choisi' : ''}` });
        g.dataset.lien = l.id;
        g.append(svgEl('line', { x1: p[0], y1: p[1], x2: q[0], y2: q[1], stroke: 'transparent', 'stroke-width': 14 }),
          svgEl('line', { x1: p[0], y1: p[1], x2: q[0], y2: q[1], stroke: l.couleur, 'stroke-width': 2.5, ...(l.fleche ? { 'marker-end': `url(#fl-${l.couleur.slice(1)})` } : {}) }));
        if (l.texte) { const tx = svgEl('text', { x: (p[0] + q[0]) / 2, y: (p[1] + q[1]) / 2 - 6, fill: l.couleur, 'text-anchor': 'middle', class: 'tb-lien-texte' }); tx.textContent = l.texte; g.append(tx); }
        svg.append(g);
      }
      if (geste?.apercu) svg.append(geste.apercu);
      for (const n of $$('.tb-el.tb-texte', dessus)) { const e = element(n.dataset.id); if (e && n.offsetWidth) { e.l = n.offsetWidth; e.h = n.offsetHeight; } }
      majFlottant();
    }

    // --- Ce qui est choisi : une petite barre en bas du tableau ---
    function majFlottant() {
      const ids = [...choix].filter((id) => element(id) || t.liens.some((l) => l.id === id) || t.traits.some((x) => x.id === id));
      choix = new Set(ids);
      if (!ids.length) { flottant.hidden = true; flottant.replaceChildren(); return; }
      flottant.hidden = false;
      const boutons = [];
      const lien = ids.length === 1 ? t.liens.find((l) => l.id === ids[0]) : null;
      if (lien && !lecture) {
        const i = el('input', { type: 'text', value: lien.texte, placeholder: 'Texte du lien : frère de, ment à…', maxLength: 120 });
        i.addEventListener('input', () => { lien.texte = i.value; changer(); const tx = svg.querySelector(`g[data-lien="${lien.id}"] text`); if (tx) tx.textContent = lien.texte; });
        i.addEventListener('change', () => dessiner());
        i.addEventListener('keydown', (ev) => ev.stopPropagation());
        boutons.push(i,
          el('button', { className: 'icon-button', title: 'Inverser', onclick: () => { instantane(); [lien.de, lien.a] = [lien.a, lien.de]; changer(); dessiner(); } }, ico('arrow-swap')),
          el('button', { className: 'icon-button', title: lien.fleche ? 'Sans flèche' : 'Avec flèche', onclick: () => { instantane(); lien.fleche = !lien.fleche; changer(); dessiner(); } }, ico(lien.fleche ? 'dash' : 'arrow-right')));
      } else {
        boutons.push(el('span', { className: 'tb-compte' }, `${ids.length} choisi${ids.length > 1 ? 's' : ''}`));
        const un = ids.length === 1 ? element(ids[0]) : null;
        if (un && un.sorte === 'ref' && o.ouvrir && o.refEn?.(un.ref)) boutons.push(el('button', { className: 'button small', onclick: () => o.ouvrir(un.ref) }, ico('go-to-file'), 'Ouvrir'));
        if (!lecture && ids.some((id) => element(id))) boutons.push(el('button', { className: 'button small', title: 'Dupliquer', onclick: dupliquer }, ico('copy'), 'Dupliquer'));
      }
      for (const b of o.actionsChoix?.(ids, t) || []) boutons.push(b);
      if (!lecture) boutons.push(el('button', { className: 'icon-button', title: 'Retirer (Suppr)', onclick: supprimerChoix }, ico('trash')));
      flottant.replaceChildren(...boutons);
    }
    function dupliquer() {
      instantane();
      const map = new Map();
      for (const id of choix) { const e = element(id); if (!e) continue; const c = Tableau.normElement({ ...e, id: '', x: e.x + 24, y: e.y + 24 }); map.set(id, c.id); t.elements.push(c); }
      for (const l of t.liens) if (map.has(l.de) && map.has(l.a)) t.liens.push({ ...l, id: Tableau.id(), de: map.get(l.de), a: map.get(l.a) });
      choix = new Set(map.values()); changer(); dessiner();
    }
    function supprimerChoix() {
      if (!choix.size || lecture) return;
      instantane();
      for (const id of choix) {
        if (element(id)) Tableau.retirer(t, id);
        t.liens = t.liens.filter((l) => l.id !== id);
        t.traits = t.traits.filter((x) => x.id !== id);
      }
      choix.clear(); changer(); dessiner();
    }
    const dansCadre = (cadre) => [
      ...t.elements.filter((e) => e !== cadre && e.x >= cadre.x && e.y >= cadre.y && e.x + e.l <= cadre.x + cadre.l && e.y + e.h <= cadre.y + cadre.h),
      ...t.traits.filter((tr) => (tr.sorte === 'cercle' ? [[tr.x, tr.y], [tr.x + tr.l, tr.y + tr.h]] : tr.points).every((p) => p[0] >= cadre.x && p[1] >= cadre.y && p[0] <= cadre.x + cadre.l && p[1] <= cadre.y + cadre.h)),
    ];
    // Ce qui bouge quand on tire une carte : ce qui est choisi, et le contenu des cadres choisis.
    function bougeants(prise) {
      const ids = choix.has(prise.id) ? [...choix] : [prise.id];
      const objets = new Set();
      for (const id of ids) {
        const e = element(id);
        if (e) { objets.add(e); if (e.sorte === 'cadre') for (const x of dansCadre(e)) objets.add(x); }
        const tr = t.traits.find((x) => x.id === id);
        if (tr) objets.add(tr);
      }
      return [...objets].map((x) => ({ o: x, x: x.x, y: x.y, points: x.points?.map((p) => [...p]) }));
    }
    function dansRect(a, b) {
      const [x0, y0, x1, y1] = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
      const ids = t.elements.filter((e) => e.x >= x0 && e.y >= y0 && e.x + e.l <= x1 && e.y + e.h <= y1).map((e) => e.id);
      for (const tr of t.traits) { const pts = tr.sorte === 'cercle' ? [[tr.x, tr.y], [tr.x + tr.l, tr.y + tr.h]] : tr.points; if (pts.every((p) => p[0] >= x0 && p[1] >= y0 && p[0] <= x1 && p[1] <= y1)) ids.push(tr.id); }
      for (const l of t.liens) if (ids.includes(l.de) && ids.includes(l.a)) ids.push(l.id);
      return ids;
    }

    // --- Gestes ---
    zone.addEventListener('pointerdown', (ev) => {
      if (ev.target.closest('textarea, input, button, .tb-flottant')) return;
      edition = null;
      ev.preventDefault();
      zone.focus();
      const w = versMonde(ev);
      const eid = ev.target.closest('.tb-el')?.dataset.id;
      const lienId = ev.target.closest('g[data-lien]')?.dataset.lien;
      if (ev.button === 1 || (ev.button === 0 && espace)) { geste = { sorte: 'pan', ex: ev.clientX, ey: ev.clientY, vx: vue.x, vy: vue.y }; zone.setPointerCapture(ev.pointerId); return; }
      if (ev.button !== 0) return;
      zone.setPointerCapture(ev.pointerId);
      const outilVrai = lecture ? 'main' : outil;
      if (outilVrai === 'gomme') {
        instantane();
        if (eid) Tableau.retirer(t, eid);
        else if (lienId) t.liens = t.liens.filter((l) => l.id !== lienId);
        else { const tr = Tableau.traitA(t, ...w, 8 / vue.s); if (tr) t.traits = t.traits.filter((x) => x !== tr); else annuler.pop(); }
        choix.clear(); changer(); dessiner();
        geste = { sorte: 'gomme' };
        return;
      }
      if (outilVrai === 'note' || outilVrai === 'texte') {
        instantane();
        const [l, h] = Tableau.TAILLES[outilVrai];
        const e = Tableau.normElement({ sorte: outilVrai, x: Math.round(w[0] - l / 2), y: Math.round(w[1] - h / 2), couleur: outilVrai === 'texte' ? '#e5e7eb' : couleur });
        t.elements.push(e); choix = new Set([e.id]); edition = e.id;
        choisirOutil('main'); changer(); dessiner();
        return;
      }
      if (outilVrai === 'cadre' || outilVrai === 'cercle') { geste = { sorte: outilVrai, a: w, b: w }; return; }
      if (outilVrai === 'crayon' || outilVrai === 'surligneur') { geste = { sorte: 'trait', points: [w] }; return; }
      if (outilVrai === 'lien') { if (eid) geste = { sorte: 'lien', de: eid, b: w }; return; }
      // Main
      if (eid) {
        if (ev.shiftKey) { if (choix.has(eid)) choix.delete(eid); else choix.add(eid); dessiner(); return; }
        if (!choix.has(eid)) choix = new Set([eid]);
        if (lecture) { dessiner(); return; }
        const e = element(eid);
        if (ev.target.dataset.poignee) geste = { sorte: 'taille', e, l0: e.l, h0: e.h, a: w, avant: copie() };
        else geste = { sorte: 'deplacer', a: w, objets: bougeants(e), avant: copie() };
        dessiner();
        return;
      }
      if (lienId) { if (ev.shiftKey) choix.add(lienId); else choix = new Set([lienId]); dessiner(); return; }
      const tr = Tableau.traitA(t, ...w, 8 / vue.s);
      if (tr) {
        if (ev.shiftKey) choix.add(tr.id); else if (!choix.has(tr.id)) choix = new Set([tr.id]);
        if (!lecture) geste = { sorte: 'deplacer', a: w, objets: bougeants(tr), avant: copie() };
        dessiner(); return;
      }
      if (ev.shiftKey) { geste = { sorte: 'rect', a: w, b: w }; return; }
      choix.clear(); dessiner();
      geste = { sorte: 'pan', ex: ev.clientX, ey: ev.clientY, vx: vue.x, vy: vue.y };
    });
    zone.addEventListener('pointermove', (ev) => {
      if (!geste) return;
      const w = versMonde(ev);
      if (geste.sorte === 'pan') { vue.x = geste.vx + ev.clientX - geste.ex; vue.y = geste.vy + ev.clientY - geste.ey; appliquerVue(); return; }
      if (geste.sorte === 'deplacer') {
        const dx = Math.round(w[0] - geste.a[0]), dy = Math.round(w[1] - geste.a[1]);
        for (const d of geste.objets) { if (d.points) d.o.points = d.points.map((p) => [p[0] + dx, p[1] + dy]); else { d.o.x = d.x + dx; d.o.y = d.y + dy; } }
        geste.bouge = true; dessiner(); return;
      }
      if (geste.sorte === 'taille') { geste.e.l = Math.max(60, Math.round(geste.l0 + w[0] - geste.a[0])); geste.e.h = Math.max(36, Math.round(geste.h0 + w[1] - geste.a[1])); geste.bouge = true; dessiner(); return; }
      if (geste.sorte === 'gomme') {
        const tr = Tableau.traitA(t, ...w, 8 / vue.s);
        if (tr && !document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.tb-el')) { t.traits = t.traits.filter((x) => x !== tr); changer(); dessiner(); }
        return;
      }
      if (geste.sorte === 'trait') {
        geste.points.push(w);
        geste.apercu = svgEl('polyline', { points: geste.points.map((p) => p.join(',')).join(' '), fill: 'none', stroke: couleur, 'stroke-width': outil === 'surligneur' ? 22 : 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: outil === 'surligneur' ? 0.38 : 1 });
      } else if (geste.sorte === 'cercle' || geste.sorte === 'cadre' || geste.sorte === 'rect') {
        geste.b = w;
        const [x, y, l, h] = [Math.min(geste.a[0], w[0]), Math.min(geste.a[1], w[1]), Math.abs(w[0] - geste.a[0]), Math.abs(w[1] - geste.a[1])];
        geste.apercu = geste.sorte === 'cercle' ? svgEl('ellipse', { cx: x + l / 2, cy: y + h / 2, rx: l / 2, ry: h / 2, fill: 'none', stroke: couleur, 'stroke-width': 4 })
          : svgEl('rect', { x, y, width: l, height: h, fill: geste.sorte === 'rect' ? 'rgba(167,139,250,.08)' : 'none', stroke: geste.sorte === 'rect' ? '#a78bfa' : couleur, 'stroke-width': 2, 'stroke-dasharray': '8 6', rx: 12 });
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
      if (g.sorte === 'pan') { t.vue = { ...vue }; o.vueChangee?.(t); return; }
      if (g.sorte === 'deplacer' || g.sorte === 'taille') { if (g.bouge) { annuler.push(g.avant); refaire = []; changer(); } dessiner(); return; }
      if (g.sorte === 'rect') { choix = new Set(dansRect(g.a, g.b)); dessiner(); return; }
      if (g.sorte === 'trait' && g.points.length >= 2) { instantane(); t.traits.push(Tableau.normTrait({ sorte: outil, points: Tableau.alleger(g.points), couleur })); changer(); }
      if ((g.sorte === 'cercle' || g.sorte === 'cadre') && Math.abs(g.b[0] - g.a[0]) > 8 && Math.abs(g.b[1] - g.a[1]) > 8) {
        instantane();
        const r = { x: Math.round(Math.min(g.a[0], g.b[0])), y: Math.round(Math.min(g.a[1], g.b[1])), l: Math.round(Math.abs(g.b[0] - g.a[0])), h: Math.round(Math.abs(g.b[1] - g.a[1])) };
        if (g.sorte === 'cercle') t.traits.push(Tableau.normTrait({ sorte: 'cercle', ...r, couleur }));
        else { const e = Tableau.normElement({ sorte: 'cadre', ...r, couleur }); t.elements.push(e); choix = new Set([e.id]); edition = e.id; }
        changer();
      }
      if (g.sorte === 'lien') {
        const cible = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.tb-el');
        if (cible && cible.dataset.id !== g.de) { instantane(); const l = Tableau.relier(t, g.de, cible.dataset.id, { couleur }); if (l) choix = new Set([l.id]); else annuler.pop(); changer(); }
      }
      dessiner();
    });
    zone.addEventListener('dblclick', (ev) => {
      if (ev.target.closest('textarea, input, button, .tb-flottant')) return;
      const cible = ev.target.closest('.tb-el');
      if (!cible) {
        if (lecture || outil !== 'main') return;
        instantane();
        const w = versMonde(ev);
        const e = Tableau.normElement({ sorte: 'note', x: Math.round(w[0] - 100), y: Math.round(w[1] - 70), couleur });
        t.elements.push(e); choix = new Set([e.id]); edition = e.id; changer(); dessiner();
        return;
      }
      const e = element(cible.dataset.id);
      if (e.sorte === 'ref') { if (o.ouvrir && o.refEn?.(e.ref)) o.ouvrir(e.ref); return; }
      if (!lecture) { edition = e.id; dessiner(); }
    });
    zone.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      const r = zone.getBoundingClientRect();
      const [ex, ey] = [ev.clientX - r.left, ev.clientY - r.top];
      const [wx, wy] = [(ex - vue.x) / vue.s, (ey - vue.y) / vue.s];
      vue.s = Math.min(3, Math.max(0.15, vue.s * Math.exp(-ev.deltaY * 0.0015)));
      vue.x = ex - wx * vue.s; vue.y = ey - wy * vue.s;
      appliquerVue(); t.vue = { ...vue }; o.vueChangee?.(t);
    }, { passive: false });
    zone.addEventListener('keydown', (ev) => {
      if (ev.target.closest('textarea, input')) return;
      if (ev.code === 'Space') { espace = true; zone.classList.add('pan'); ev.preventDefault(); return; }
      if (ev.ctrlKey && ev.key.toLowerCase() === 'z') { ev.preventDefault(); ev.stopPropagation(); restaurer(annuler, refaire); return; }
      if (ev.ctrlKey && ev.key.toLowerCase() === 'y') { ev.preventDefault(); ev.stopPropagation(); restaurer(refaire, annuler); return; }
      if (ev.ctrlKey && ev.key.toLowerCase() === 'a') { ev.preventDefault(); ev.stopPropagation(); choix = new Set([...t.elements.map((e) => e.id), ...t.traits.map((x) => x.id), ...t.liens.map((l) => l.id)]); dessiner(); return; }
      if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); ev.stopPropagation(); supprimerChoix(); return; }
      if (ev.key === 'Escape') { ev.stopPropagation(); choix.clear(); choisirOutil('main'); dessiner(); return; }
      if (ev.key === 'Enter' && choix.size === 1 && !lecture) { const e = element([...choix][0]); if (e && e.sorte !== 'ref') { ev.preventDefault(); edition = e.id; dessiner(); } return; }
      if (ev.ctrlKey || ev.altKey || ev.metaKey || lecture) return;
      const x = OUTILS.find((y) => y[3] === ev.key.toLowerCase());
      if (x) { ev.stopPropagation(); choisirOutil(x[0]); }
    });
    zone.addEventListener('keyup', (ev) => { if (ev.code === 'Space') { espace = false; zone.classList.remove('pan'); } });

    // --- Barre d'outils ---
    const barre = el('div', { className: 'barre-outils tb-barre' });
    const aide = el('div', { className: 'aide-outil' });
    function choisirOutil(nom) {
      outil = nom;
      for (const b of $$('[data-outil]', barre)) b.classList.toggle('on', b.dataset.outil === outil);
      aide.textContent = lecture ? 'Lecture seule : tu peux te déplacer, zoomer et choisir.' : OUTILS.find((x) => x[0] === outil)[2];
      zone.dataset.outil = lecture ? 'main' : outil;
      zone.classList.toggle('lecture', lecture);
    }
    function construireBarre() {
      barre.replaceChildren(
        ...OUTILS.filter((x) => !lecture || x[0] === 'main').map(([id, i, titre]) => el('button', { className: 'icon-button', title: titre, dataset: { outil: id }, onclick: () => { choisirOutil(id); zone.focus(); } }, ico(i))),
        ...(lecture ? [] : [el('span', { className: 'sep' }),
          ...Tableau.COULEURS.map((k) => el('button', { className: `tb-couleur${k === couleur ? ' on' : ''}`, style: `background:${k}`, title: 'Couleur (aussi celle de ce qui est choisi)', onclick: (ev) => {
            couleur = k; couleurCommune = k;
            for (const b of $$('.tb-couleur', barre)) b.classList.toggle('on', b === ev.currentTarget);
            const objets = [...choix].map((id) => element(id) || t.liens.find((l) => l.id === id) || t.traits.find((x) => x.id === id)).filter(Boolean);
            if (objets.length) { instantane(); for (const x of objets) x.couleur = k; changer(); dessiner(); }
            zone.focus();
          } })),
          el('span', { className: 'sep' }),
          el('button', { className: 'icon-button', title: 'Annuler (Ctrl+Z)', onclick: () => restaurer(annuler, refaire) }, ico('discard')),
          el('button', { className: 'icon-button', title: 'Refaire (Ctrl+Y)', onclick: () => restaurer(refaire, annuler) }, ico('redo'))]),
        el('button', { className: 'icon-button', title: 'Tout voir', onclick: () => toutVoir() }, ico('screen-full')));
      choisirOutil(lecture ? 'main' : outil);
    }
    function toutVoir() {
      const b = Tableau.cadreTout(t);
      const r = zone.getBoundingClientRect();
      if (!r.width) return;
      if (!b) vue = { x: r.width / 2, y: r.height / 2, s: 1 };
      else { const s = Math.min(1.2, Math.max(0.15, Math.min((r.width - 80) / Math.max(1, b.l), (r.height - 80) / Math.max(1, b.h)))); vue = { s, x: r.width / 2 - (b.x + b.l / 2) * s, y: r.height / 2 - (b.y + b.h / 2) * s }; }
      t.vue = { ...vue }; appliquerVue(); o.vueChangee?.(t);
    }
    // Poser un élément de la bibliothèque (au point (x, y) de l'écran, ou au milieu de la vue).
    function ajouterRef(cle, clientX, clientY) {
      if (lecture) return;
      instantane();
      const r = zone.getBoundingClientRect();
      const [wx, wy] = clientX === undefined ? [(r.width / 2 - vue.x) / vue.s, (r.height / 2 - vue.y) / vue.s] : versMonde({ clientX, clientY });
      const image = o.refEn?.(cle)?.sorte === 'image';
      const [l, h] = image ? [220, 170] : Tableau.TAILLES.ref;
      const e = Tableau.normElement({ sorte: 'ref', ref: cle, x: Math.round(wx - l / 2), y: Math.round(wy - h / 2), l, h });
      t.elements.push(e); choix = new Set([e.id]); changer(); dessiner();
    }
    zone.addEventListener('dragover', (ev) => { if (!lecture && [...ev.dataTransfer.types].includes('text/volva-element')) { ev.preventDefault(); zone.classList.add('cible'); } });
    zone.addEventListener('dragleave', () => zone.classList.remove('cible'));
    zone.addEventListener('drop', (ev) => {
      zone.classList.remove('cible');
      const cle = ev.dataTransfer.getData('text/volva-element');
      if (!cle || lecture) return;
      ev.preventDefault();
      ajouterRef(cle, ev.clientX, ev.clientY);
    });

    construireBarre();
    appliquerVue();
    dessiner();
    if (!t.vue.x && !t.vue.y) requestAnimationFrame(() => toutVoir());

    return {
      zone, barre, aide, toutVoir, ajouterRef, dessiner,
      // Pendant un geste ou une écriture, on n'écrase pas le tableau avec ce qui arrive du réseau.
      occupe: () => Boolean(geste || edition),
      choisis: () => [...choix],
      afficher(nouveau, options = {}) {
        const autre = nouveau !== t;
        t = nouveau;
        if (autre) { annuler = []; refaire = []; choix.clear(); edition = null; vue = { ...t.vue }; appliquerVue(); }
        if ('lecture' in options && Boolean(options.lecture) !== lecture) { lecture = Boolean(options.lecture); construireBarre(); }
        dessiner();
        if (autre && !t.vue.x && !t.vue.y) requestAnimationFrame(() => toutVoir());
      },
    };
  }

  return { creer, OUTILS };
})();
