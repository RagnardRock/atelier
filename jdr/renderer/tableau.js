// Völva : un tableau blanc du MJ (thinking board). Des cartes posées (notes libres, textes, cadres,
// fiches / notes / tables / images de la bibliothèque), des liens entre elles, et des traits à main
// levée (crayon, surligneur) ou des cercles pour entourer. Ici : les données, sans interface.

const Tableau = (() => {
  const nb = (v, d = 0) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Number(v) : d);
  const txt = (v, n = 200) => String(v ?? '').slice(0, n);
  const id = () => Math.random().toString(36).slice(2, 10);
  const COULEURS = ['#facc15', '#f472b6', '#60a5fa', '#4ade80', '#fb923c', '#a78bfa', '#f87171', '#e5e7eb'];
  const couleur = (c, d = COULEURS[0]) => (/^#[0-9a-f]{6}$/i.test(String(c)) ? c : d);
  const SORTES = ['note', 'texte', 'cadre', 'ref'];
  const TAILLES = { note: [200, 140], texte: [260, 50], cadre: [420, 300], ref: [220, 90] };

  function normElement(e) {
    const sorte = SORTES.includes(e?.sorte) ? e.sorte : 'note';
    const [l, h] = TAILLES[sorte];
    return {
      id: txt(e.id || id(), 20), sorte,
      x: nb(e.x), y: nb(e.y), l: Math.min(4000, Math.max(40, nb(e.l, l))), h: Math.min(4000, Math.max(30, nb(e.h, h))),
      texte: txt(e.texte, 4000), couleur: couleur(e.couleur, sorte === 'cadre' ? '#a78bfa' : COULEURS[0]),
      ref: sorte === 'ref' ? txt(e.ref, 220) : '',
    };
  }
  function normTrait(t) {
    if (t?.sorte === 'cercle') return { id: txt(t.id || id(), 20), sorte: 'cercle', x: nb(t.x), y: nb(t.y), l: Math.max(4, nb(t.l, 100)), h: Math.max(4, nb(t.h, 60)), couleur: couleur(t.couleur, '#f87171') };
    const points = (Array.isArray(t?.points) ? t.points : []).slice(0, 2000).map((p) => [Math.round(nb(p?.[0])), Math.round(nb(p?.[1]))]);
    return { id: txt(t?.id || id(), 20), sorte: t?.sorte === 'surligneur' ? 'surligneur' : 'crayon', points, couleur: couleur(t?.couleur, '#e5e7eb') };
  }
  function norm(d) {
    const t = d && typeof d === 'object' ? d : {};
    const elements = (Array.isArray(t.elements) ? t.elements : []).slice(0, 1000).map(normElement);
    const ids = new Set(elements.map((e) => e.id));
    const avec = t.partage?.avec === 'tous' ? 'tous' : (Array.isArray(t.partage?.avec) ? t.partage.avec : []).map((x) => txt(x, 20)).filter((x) => /^(p[0-9a-f]{12}|mj)$/.test(x)).slice(0, 20);
    return {
      nom: txt(t.nom || 'Tableau', 80),
      // '' : le MJ ; sinon l'identifiant stable d'un joueur. partage.avec : 'tous', ou des joueurs ('mj' compris).
      proprietaire: /^p[0-9a-f]{12}$/.test(String(t.proprietaire || '')) ? t.proprietaire : '',
      partage: { avec, modifier: Boolean(t.partage?.modifier) },
      elements,
      liens: (Array.isArray(t.liens) ? t.liens : []).slice(0, 2000).map((l) => ({ id: txt(l.id || id(), 20), de: txt(l.de, 20), a: txt(l.a, 20), texte: txt(l.texte, 120), couleur: couleur(l.couleur, '#e5e7eb'), fleche: l.fleche !== false }))
        .filter((l) => ids.has(l.de) && ids.has(l.a) && l.de !== l.a),
      traits: (Array.isArray(t.traits) ? t.traits : []).slice(0, 2000).map(normTrait).filter((x) => x.sorte === 'cercle' || x.points.length >= 2),
      vue: { x: nb(t.vue?.x), y: nb(t.vue?.y), s: Math.min(3, Math.max(0.15, nb(t.vue?.s, 1))) },
      maj: nb(t.maj),
    };
  }

  // Le point du bord d'une carte vers lequel part un lien (depuis son centre, en direction de (dx, dy)).
  function bord(e, dx, dy) {
    const cx = e.x + e.l / 2, cy = e.y + e.h / 2;
    if (!dx && !dy) return [cx, cy];
    const k = Math.min(dx ? (e.l / 2) / Math.abs(dx) : Infinity, dy ? (e.h / 2) / Math.abs(dy) : Infinity);
    return [cx + dx * k, cy + dy * k];
  }
  // Le segment d'un lien, du bord de « de » au bord de « a ».
  function segment(de, a) {
    const dx = (a.x + a.l / 2) - (de.x + de.l / 2), dy = (a.y + a.h / 2) - (de.y + de.h / 2);
    return [bord(de, dx, dy), bord(a, -dx, -dy)];
  }
  // Un trait lissé et allégé (on garde un point tous les 3 px environ).
  function alleger(points, pas = 3) {
    const out = [];
    for (const p of points) { const d = out[out.length - 1]; if (!d || Math.hypot(p[0] - d[0], p[1] - d[1]) >= pas) out.push([Math.round(p[0]), Math.round(p[1])]); }
    const fin = points[points.length - 1];
    if (fin && out.length && (out[out.length - 1][0] !== Math.round(fin[0]) || out[out.length - 1][1] !== Math.round(fin[1]))) out.push([Math.round(fin[0]), Math.round(fin[1])]);
    return out;
  }
  const distanceSegment = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
  };
  // Le trait (ou cercle) touché en (x, y), pour la gomme et la sélection.
  function traitA(tableau, x, y, marge = 8) {
    for (let i = tableau.traits.length - 1; i >= 0; i--) {
      const t = tableau.traits[i];
      if (t.sorte === 'cercle') {
        const rx = t.l / 2, ry = t.h / 2, cx = t.x + rx, cy = t.y + ry;
        const r = Math.hypot((x - cx) / rx, (y - cy) / ry);
        if (Math.abs(r - 1) * Math.min(rx, ry) < marge) return t;
        continue;
      }
      const m = t.sorte === 'surligneur' ? marge + 8 : marge;
      for (let k = 1; k < t.points.length; k++) if (distanceSegment([x, y], t.points[k - 1], t.points[k]) < m) return t;
    }
    return null;
  }
  // Retirer une carte retire aussi ses liens.
  function retirer(tableau, idElement) {
    tableau.elements = tableau.elements.filter((e) => e.id !== idElement);
    tableau.liens = tableau.liens.filter((l) => l.de !== idElement && l.a !== idElement);
  }
  // Relier deux cartes (une seule fois dans un sens ou dans l'autre).
  function relier(tableau, de, a, plus = {}) {
    if (de === a || tableau.liens.some((l) => (l.de === de && l.a === a) || (l.de === a && l.a === de))) return null;
    const l = { id: id(), de, a, texte: '', couleur: '#e5e7eb', fleche: true, ...plus };
    tableau.liens.push(l);
    return l;
  }
  // Ce que contient le tableau, pour l'ajuster à l'écran.
  function cadreTout(tableau) {
    const xs = [], ys = [];
    for (const e of tableau.elements) { xs.push(e.x, e.x + e.l); ys.push(e.y, e.y + e.h); }
    for (const t of tableau.traits) {
      if (t.sorte === 'cercle') { xs.push(t.x, t.x + t.l); ys.push(t.y, t.y + t.h); } else for (const p of t.points) { xs.push(p[0]); ys.push(p[1]); }
    }
    if (!xs.length) return null;
    return { x: Math.min(...xs), y: Math.min(...ys), l: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }

  // --- Qui voit et qui modifie ---
  // joueur : l'identifiant d'un joueur, ou 'mj'. Le MJ voit tout, ne modifie que les siens et ceux qu'on lui ouvre.
  const partageAvec = (t, joueur) => t.partage.avec === 'tous' || t.partage.avec.includes(joueur);
  const peutVoir = (t, joueur) => joueur === 'mj' || t.proprietaire === joueur || partageAvec(t, joueur);
  const peutModifier = (t, joueur) => (joueur === 'mj' ? t.proprietaire === '' || (t.partage.modifier && partageAvec(t, 'mj')) : t.proprietaire === joueur || (t.partage.modifier && partageAvec(t, joueur)));
  // Un morceau de tableau (des cartes, leurs liens, les traits choisis), décalé pour ne pas recouvrir ce qui est déjà là.
  function morceau(t, ids, cible = null) {
    const garder = new Set(ids);
    const elements = t.elements.filter((e) => garder.has(e.id));
    const traits = t.traits.filter((x) => garder.has(x.id));
    const liens = t.liens.filter((l) => garder.has(l.de) && garder.has(l.a));
    const nouveaux = new Map(elements.map((e) => [e.id, id()]));
    let dx = 0, dy = 0;
    const b = cible && cadreTout(cible), m = cadreTout({ elements, traits });
    if (b && m) { dx = Math.round(b.x - m.x); dy = Math.round(b.y + b.h + 80 - m.y); }
    return {
      elements: elements.map((e) => ({ ...e, id: nouveaux.get(e.id), x: e.x + dx, y: e.y + dy })),
      liens: liens.map((l) => ({ ...l, id: id(), de: nouveaux.get(l.de), a: nouveaux.get(l.a) })),
      traits: traits.map((x) => (x.sorte === 'cercle' ? { ...x, id: id(), x: x.x + dx, y: x.y + dy } : { ...x, id: id(), points: x.points.map((p) => [p[0] + dx, p[1] + dy]) })),
    };
  }

  return { COULEURS, TAILLES, norm, peutVoir, peutModifier, morceau, normElement, normTrait, segment, alleger, traitA, retirer, relier, cadreTout, id };
})();

if (typeof module !== 'undefined') module.exports = Tableau;
