// Völva : cartes, scènes et séances (sans interface) : formats, géométrie du brouillard et de la
// vision, et ce qu'un joueur a le droit de recevoir. Tout le filtrage se fait chez le MJ : ce
// qu'un joueur ne doit pas voir ne quitte jamais son ordinateur.
//
// Carte  : { nom, image, largeur, hauteur, type ('battlemap'|'libre'),
//            grille: { taille, metres, x, y, visible, couleur, opacite },
//            murs: [{ id, a: [x, y], b: [x, y], porte, ouverte, secrete }],
//            pieces: [{ id, nom, points: [[x, y]…] }],
//            calques: [{ id, nom, place ('dessous'|'dessus' les pions), visible, mj, verrou }] (du bas vers le haut),
//            decors: [{ id, media, x, y, l, h, calque (id d'un calque), opacite }] }
// Scène  : { nom, carte, pions: [{ id, nom, fiche, image, couleur, x, y, taille, cache, calque, pv, pv_max, etats, aura }],
//            brouillard: { actif, vision, intensite (0,3 à 1), revele: [idPiece], zones: [{ id, points }] },
//            musique, notes: [id], documents: [fichier], initiative: { liste: [{ pion, valeur }], tour, actif } }
// Séance : { nom, date, scenes: [id], courante, etat ('prevue'|'en_cours'|'terminee'), jouees: [id], journal: [...] }

const Carte = (() => {
  const nb = (v, d = 0) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Number(v) : d);
  const txt = (v, n = 120) => String(v ?? '').slice(0, n);
  const point = (p) => [nb(p?.[0]), nb(p?.[1])];
  const id = () => Math.random().toString(36).slice(2, 10);
  const couleur = (c, d) => (/^#[0-9a-f]{6}$/i.test(String(c)) ? c : d);

  // Völva 0.10.1 : les calques de la carte. « Décor » et « MJ seulement » existent toujours ; le MJ en ajoute.
  // place : sous les pions (sol, objets) ou au-dessus (toits, feuillage) ; mj : jamais envoyé aux joueurs ;
  // visible : décoché, personne ne le voit en séance (le MJ le voit en transparence) ; verrou : on ne le déplace plus.
  const CALQUES_BASE = [{ id: 'decor', nom: 'Décor', place: 'dessous', visible: true, mj: false, verrou: false }, { id: 'mj', nom: 'MJ seulement', place: 'dessous', visible: true, mj: true, verrou: false }];
  function normCalques(liste) {
    const vus = new Set();
    const out = (Array.isArray(liste) ? liste : []).slice(0, 30).map((k) => ({
      id: /^[a-z0-9-]{1,20}$/.test(String(k?.id)) ? String(k.id) : id(), nom: txt(k?.nom || 'Calque', 40),
      place: k?.place === 'dessus' ? 'dessus' : 'dessous', visible: k?.visible !== false, mj: Boolean(k?.mj), verrou: Boolean(k?.verrou),
    })).filter((k) => !vus.has(k.id) && vus.add(k.id));
    for (const b of CALQUES_BASE) if (!vus.has(b.id)) out[b.id === 'decor' ? 'unshift' : 'push']({ ...b });
    const m = out.find((k) => k.id === 'mj'); if (m) m.mj = true;
    return out;
  }
  // Völva 0.13 : un pion peut aller sur un calque de la carte (« pions » = aucun). Il suit le calque :
  // caché aux joueurs si le calque est « MJ seulement » ou masqué. Un calque disparu ne cache plus rien.
  function calqueDuPion(p, carte) {
    if (!p?.calque || p.calque === 'pions') return null;
    return (carte?.calques?.length ? carte.calques : CALQUES_BASE).find((k) => k.id === p.calque) || null;
  }
  function pionCache(p, carte) {
    if (p.cache) return true;
    const k = calqueDuPion(p, carte);
    return Boolean(k && (k.mj || !k.visible));
  }
  // Le menu « Calque » d'un pion (clic droit) : aucun, ou un calque de la carte (du haut vers le bas).
  function menuCalque(carte, actuel, choisir) {
    const calques = carte?.calques?.length ? carte.calques : CALQUES_BASE;
    const ligne = (id, libelle) => ({ icone: (actuel || 'pions') === id ? 'check' : 'blank', libelle, faire: () => choisir(id) });
    return [{ titre: 'Calque' }, ligne('pions', 'Aucun calque'), ...[...calques].reverse().map((k) => ligne(k.id, `${k.nom}${k.visible ? '' : ' (masqué)'}`))];
  }
  // Les décors dans l'ordre où on les dessine : sous les pions, puis au-dessus ; dans un calque, l'ordre de la liste.
  // pourJoueur : seulement ce qu'un joueur voit (calque visible et pas MJ).
  function decorsRanges(carte, pourJoueur = false) {
    const calques = carte.calques?.length ? carte.calques : CALQUES_BASE;
    const out = { dessous: [], dessus: [] };
    for (const k of calques) {
      if (pourJoueur && (k.mj || !k.visible)) continue;
      for (const o of carte.decors || []) if ((o.calque || 'decor') === k.id || (!calques.some((x) => x.id === o.calque) && k.id === 'decor')) out[k.place === 'dessus' ? 'dessus' : 'dessous'].push({ o, k });
    }
    return out;
  }
  function normCarte(c) {
    const d = c && typeof c === 'object' ? c : {};
    const g = d.grille || {};
    const calques = normCalques(d.calques);
    return {
      nom: txt(d.nom || 'Carte', 80),
      image: txt(d.image, 200),
      largeur: Math.max(1, nb(d.largeur, 1400)), hauteur: Math.max(1, nb(d.hauteur, 1000)),
      type: d.type === 'libre' ? 'libre' : 'battlemap',
      grille: { taille: Math.min(400, Math.max(8, nb(g.taille, 70))), metres: Math.max(0.1, nb(g.metres, 1.5)), x: nb(g.x), y: nb(g.y), visible: g.visible !== false, couleur: couleur(g.couleur, '#ffffff'), opacite: Math.min(1, Math.max(0, nb(g.opacite, 0.18))) },
      murs: (Array.isArray(d.murs) ? d.murs : []).slice(0, 5000).map((m) => ({ id: txt(m.id || id(), 20), a: point(m.a), b: point(m.b), porte: Boolean(m.porte), ouverte: Boolean(m.ouverte), secrete: Boolean(m.secrete) })),
      pieces: (Array.isArray(d.pieces) ? d.pieces : []).slice(0, 500).map((p) => ({ id: txt(p.id || id(), 20), nom: txt(p.nom || 'Pièce', 60), points: (Array.isArray(p.points) ? p.points : []).slice(0, 200).map(point) })).filter((p) => p.points.length >= 3),
      calques,
      decors: (Array.isArray(d.decors) ? d.decors : []).slice(0, 300).map((x) => ({ id: txt(x.id || id(), 20), media: txt(x.media, 200), x: nb(x.x), y: nb(x.y), l: Math.max(4, nb(x.l, 200)), h: Math.max(4, nb(x.h, 200)), calque: calques.some((k) => k.id === x.calque) ? x.calque : 'decor', opacite: Math.min(1, Math.max(0.05, nb(x.opacite, 1))) })),
      maj: nb(d.maj),
    };
  }
  // Völva 0.10.1 : changer la taille d'une carte. Tout suit : grille, murs, portes, pièces, décors, et dans
  // les scènes de cette carte les pions et le brouillard. Les pions gardent leur taille en cases.
  function redimensionner(carte, largeur, hauteur, scenes = []) {
    const l = Math.max(1, Math.round(nb(largeur, carte.largeur))), h = Math.max(1, Math.round(nb(hauteur, carte.hauteur)));
    const kx = l / carte.largeur, ky = h / carte.hauteur;
    if (kx === 1 && ky === 1) return false;
    const pt = (q) => [Math.round(q[0] * kx * 10) / 10, Math.round(q[1] * ky * 10) / 10];
    carte.largeur = l; carte.hauteur = h;
    const g = carte.grille;
    g.taille = Math.min(400, Math.max(8, Math.round(g.taille * Math.sqrt(kx * ky) * 100) / 100));
    g.x = Math.round(g.x * kx * 10) / 10; g.y = Math.round(g.y * ky * 10) / 10;
    for (const m of carte.murs) { m.a = pt(m.a); m.b = pt(m.b); }
    for (const p of carte.pieces) p.points = p.points.map(pt);
    for (const o of carte.decors) { o.x = Math.round(o.x * kx); o.y = Math.round(o.y * ky); o.l = Math.max(4, Math.round(o.l * kx)); o.h = Math.max(4, Math.round(o.h * ky)); }
    for (const s of scenes) {
      for (const p of s.pions) { p.x = Math.round(p.x * kx * 10) / 10; p.y = Math.round(p.y * ky * 10) / 10; }
      for (const z of s.brouillard?.zones || []) z.points = z.points.map(pt);
    }
    return true;
  }
  function normPion(p) {
    return {
      id: txt(p.id || id(), 20), nom: txt(p.nom || 'Pion', 60), fiche: txt(p.fiche, 90), image: txt(p.image, 200),
      couleur: couleur(p.couleur, '#a78bfa'), x: nb(p.x), y: nb(p.y), taille: Math.min(8, Math.max(0.5, nb(p.taille, 1))),
      cache: Boolean(p.cache), calque: /^[a-z0-9-]{1,20}$/.test(String(p.calque || '')) ? String(p.calque) : 'pions',
      pv: p.pv === null || p.pv === undefined || p.pv === '' ? null : nb(p.pv), pv_max: p.pv_max === null || p.pv_max === undefined || p.pv_max === '' ? null : nb(p.pv_max),
      etats: (Array.isArray(p.etats) ? p.etats : []).map((e) => txt(e, 40)).slice(0, 20),
      aura: p.aura && nb(p.aura.rayon) > 0 ? { rayon: nb(p.aura.rayon), couleur: couleur(p.aura.couleur, '#facc15') } : null,
    };
  }
  function normScene(s) {
    const d = s && typeof s === 'object' ? s : {};
    const b = d.brouillard || {};
    const i = d.initiative || {};
    return {
      nom: txt(d.nom || 'Scène', 80), carte: txt(d.carte, 90), resume: txt(d.resume, 400),
      pions: (Array.isArray(d.pions) ? d.pions : []).slice(0, 400).map(normPion),
      brouillard: {
        actif: b.actif !== false, vision: Boolean(b.vision),
        // Völva 0.13 : 1 = noir ; moins, les joueurs voient la carte en gris dans le brouillard (sans décors ni pions).
        intensite: Math.min(1, Math.max(0.3, Number(b.intensite) || 1)),
        revele: (Array.isArray(b.revele) ? b.revele : []).map((x) => txt(x, 20)),
        zones: (Array.isArray(b.zones) ? b.zones : []).slice(0, 500).map((z) => ({ id: txt(z.id || id(), 20), points: (Array.isArray(z.points) ? z.points : []).slice(0, 200).map(point) })).filter((z) => z.points.length >= 3),
      },
      musique: txt(d.musique, 200),
      notes: (Array.isArray(d.notes) ? d.notes : []).map((x) => txt(x, 90)).slice(0, 50),
      documents: (Array.isArray(d.documents) ? d.documents : []).map((x) => txt(x, 200)).slice(0, 50),
      initiative: { liste: (Array.isArray(i.liste) ? i.liste : []).map((x) => ({ pion: txt(x.pion, 20), valeur: nb(x.valeur) })), tour: Math.max(0, Math.floor(nb(i.tour))), round: Math.max(1, Math.floor(nb(i.round, 1))), actif: Boolean(i.actif) },
      maj: nb(d.maj),
    };
  }
  function normSeance(s) {
    const d = s && typeof s === 'object' ? s : {};
    return {
      nom: txt(d.nom || 'Séance', 80), date: /^\d{4}-\d{2}-\d{2}$/.test(String(d.date || '')) ? d.date : '', heure: /^\d{2}:\d{2}$/.test(String(d.heure || '')) ? d.heure : '',
      scenes: (Array.isArray(d.scenes) ? d.scenes : []).map((x) => txt(x, 90)),
      jouees: (Array.isArray(d.jouees) ? d.jouees : []).map((x) => txt(x, 90)),
      courante: txt(d.courante, 90),
      etat: ['prevue', 'en_cours', 'terminee'].includes(d.etat) ? d.etat : 'prevue',
      journal: (Array.isArray(d.journal) ? d.journal : []).slice(-3000).map((j) => ({ t: nb(j.t), sorte: txt(j.sorte, 20), de: txt(j.de, 60), texte: txt(j.texte, 2000), detail: txt(j.detail, 600), pour: txt(j.pour, 60) })),
      notes: txt(d.notes, 20000),
      maj: nb(d.maj),
    };
  }

  // --- Géométrie ---
  function dansPolygone(pts, x, y) {
    let dedans = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dedans = !dedans;
    }
    return dedans;
  }
  // Intersection d'un rayon (o, direction d) avec un segment [a, b] : la distance t, ou null.
  function rayonSegment(ox, oy, dx, dy, a, b) {
    const sx = b[0] - a[0], sy = b[1] - a[1];
    const den = dx * sy - dy * sx;
    if (Math.abs(den) < 1e-9) return null;
    const t = ((a[0] - ox) * sy - (a[1] - oy) * sx) / den;
    const u = ((a[0] - ox) * dy - (a[1] - oy) * dx) / den;
    return t >= 0 && u >= -1e-9 && u <= 1 + 1e-9 ? t : null;
  }
  // Les murs qui bloquent la vue : murs, et portes fermées.
  const bloquants = (carte) => carte.murs.filter((m) => !m.porte || !m.ouverte);
  // Le polygone de ce qu'on voit depuis (x, y), arrêté par les murs et les bords de la carte.
  function polygoneVision(x, y, carte) {
    const W = carte.largeur, H = carte.hauteur;
    const segs = [...bloquants(carte).map((m) => [m.a, m.b]), [[0, 0], [W, 0]], [[W, 0], [W, H]], [[W, H], [0, H]], [[0, H], [0, 0]]];
    const angles = [];
    for (const [a, b] of segs) for (const p of [a, b]) { const ang = Math.atan2(p[1] - y, p[0] - x); angles.push(ang - 1e-4, ang, ang + 1e-4); }
    const pts = [];
    for (const ang of angles.sort((u, v) => u - v)) {
      const dx = Math.cos(ang), dy = Math.sin(ang);
      let best = Infinity;
      for (const [a, b] of segs) { const t = rayonSegment(x, y, dx, dy, a, b); if (t !== null && t < best) best = t; }
      if (best < Infinity) pts.push([x + dx * best, y + dy * best]);
    }
    return pts;
  }
  // Le trajet a → b traverse-t-il un mur ou une porte fermée ? (un joueur ne passe pas à travers)
  function traverseMur(a, b, carte) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    if (!dx && !dy) return false;
    return bloquants(carte).some((m) => { const t = rayonSegment(a[0], a[1], dx, dy, m.a, m.b); return t !== null && t > 1e-6 && t < 1 - 1e-6; });
  }
  // Les zones qu'un joueur voit (polygones), ou null si la scène n'a pas de brouillard.
  function zonesVisibles(scene, carte, pionsQuiVoient = []) {
    if (!scene.brouillard.actif) return null;
    const zones = [];
    const revele = new Set(scene.brouillard.revele);
    for (const p of carte.pieces) if (revele.has(p.id)) zones.push(p.points);
    for (const z of scene.brouillard.zones) zones.push(z.points);
    if (scene.brouillard.vision) for (const p of pionsQuiVoient) zones.push(polygoneVision(p.x, p.y, carte));
    return zones;
  }
  const visibleDans = (zones, x, y) => zones === null || zones.some((z) => dansPolygone(z, x, y));

  // Santé vue par les autres : un mot plutôt que des PV.
  function sante(p) {
    if (p.pv === null || !p.pv_max) return '';
    const r = p.pv / p.pv_max;
    return r <= 0 ? 'À terre' : r < 0.25 ? 'En sang' : r < 0.6 ? 'Blessé' : r < 1 ? 'Égratigné' : 'Indemne';
  }

  // Ce qu'un joueur reçoit de la scène. fichesJoueur : les fiches qu'il contrôle (ids).
  // pionsQuiVoient : les pions dont la vue éclaire le brouillard (ceux des PJ, en vision dynamique).
  function vueJoueur(scene, carte, fichesJoueur = [], { pionsQuiVoient = null, etats = [] } = {}) {
    const miens = new Set(fichesJoueur);
    const voient = pionsQuiVoient || scene.pions.filter((p) => !pionCache(p, carte) && miens.has(p.fiche));
    const zones = zonesVisibles(scene, carte, voient);
    const couleurs = Object.fromEntries(etats.map((e) => [e.nom, e.couleur]));
    const pions = scene.pions
      .filter((p) => miens.has(p.fiche) || (!pionCache(p, carte) && visibleDans(zones, p.x, p.y)))
      .map((p) => {
        const moi = miens.has(p.fiche);
        return { id: p.id, nom: p.nom, image: p.image, couleur: p.couleur, x: p.x, y: p.y, taille: p.taille, etats: p.etats.map((e) => ({ nom: e, couleur: couleurs[e] || '#a78bfa' })), aura: p.aura, moi, ...(moi ? { pv: p.pv, pv_max: p.pv_max } : { sante: sante(p) }) };
      });
    const visibles = new Set(pions.map((p) => p.id));
    const ini = scene.initiative;
    return {
      nom: scene.nom,
      carte: { image: carte.image, largeur: carte.largeur, hauteur: carte.hauteur, type: carte.type, grille: carte.grille, decors: (() => { const r = decorsRanges(carte, true); const ok = new Set([...r.dessous, ...r.dessus].map(({ o }) => o)); return carte.decors.filter((o) => ok.has(o)); })(),
        calques: (carte.calques || []).filter((k) => !k.mj && k.visible).map((k) => ({ id: k.id, place: k.place, visible: true, mj: false })) },
      pions,
      brouillard: zones === null ? null : { zones, intensite: scene.brouillard?.intensite ?? 1 },
      initiative: ini.actif ? { actif: true, tour: ini.tour, round: ini.round, liste: ini.liste.map((x) => { const p = scene.pions.find((q) => q.id === x.pion); return p && visibles.has(p.id) ? { pion: p.id, nom: p.nom, valeur: x.valeur } : { pion: '', nom: '?', valeur: null }; }) } : null,
    };
  }
  // Les médias qu'un joueur a le droit de charger pour cette vue.
  const mediasDeVue = (v) => [v.carte.image, ...v.carte.decors.map((d) => d.media), ...v.pions.map((p) => p.image)].filter(Boolean);

  // --- Grille ---
  // Le centre d'un pion aligné sur la grille (taille impaire : centre d'une case ; paire : un coin).
  function aligner(x, y, carte, taille = 1) {
    if (carte.type !== 'battlemap') return [x, y];
    const g = carte.grille;
    const decal = (Math.round(taille) % 2 === 1 || taille < 1) ? 0.5 : 0;
    return [g.x + (Math.round((x - g.x) / g.taille - decal) + decal) * g.taille, g.y + (Math.round((y - g.y) / g.taille - decal) + decal) * g.taille];
  }
  // Distance en mètres (battlemap : en cases, une diagonale compte une case comme en 5e).
  function distance(a, b, carte) {
    const g = carte.grille;
    if (carte.type === 'battlemap') {
      const cases = Math.max(Math.round(Math.abs(b[0] - a[0]) / g.taille), Math.round(Math.abs(b[1] - a[1]) / g.taille));
      return { metres: Math.round(cases * g.metres * 10) / 10, cases };
    }
    return { metres: Math.round((Math.hypot(b[0] - a[0], b[1] - a[1]) / g.taille) * g.metres * 10) / 10, cases: null };
  }
  // Distance d'un point à un segment (pour cliquer sur un mur).
  function distanceSegment(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
  }

  // --- Séances : les scènes non jouées passent à la séance suivante ---
  function reporter(seance, suivante) {
    const restes = seance.scenes.filter((s) => !seance.jouees.includes(s));
    return { seance: { ...seance, scenes: seance.scenes.filter((s) => seance.jouees.includes(s)) }, suivante: { ...suivante, scenes: [...restes, ...suivante.scenes.filter((s) => !restes.includes(s))] } };
  }

  return { normCarte, normCalques, redimensionner, decorsRanges, CALQUES_BASE, calqueDuPion, pionCache, menuCalque, normScene, normPion, normSeance, dansPolygone, polygoneVision, traverseMur, zonesVisibles, visibleDans, sante, vueJoueur, mediasDeVue, aligner, distance, distanceSegment, reporter, id };
})();

if (typeof module !== 'undefined') module.exports = Carte;
