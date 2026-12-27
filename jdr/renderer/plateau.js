// Völva : le plateau (la carte dessinée dans un <canvas>), partagé par l'appli du MJ (préparation et
// séance) et la page des joueurs. Il dessine ce qu'on lui donne et signale les gestes ; il ne décide
// de rien (le MJ, ou l'hôte pour un joueur, valide chaque geste).
//
// Plateau.creer(conteneur, { mj, urlMedia, rappels }) → { afficher(donnees), outil(nom, options), centrer(), … }
// donnees : { carte, pions, brouillard: { zones } | null, pieces, revelees, selection, actif, pings, gabarits, regles }
// rappels : choisir(id|null, ev), deplacer(id, x, y), menu(id|null, ev, x, y), double(id), ping(x, y),
//           regle(a, b, fini), gabarit(g), trace(outil, points), gomme(x, y), deplacerDecor(id, x, y), survol(x, y)

const Plateau = (() => {
  const C = typeof Carte !== 'undefined' ? Carte : null;

  function creer(conteneur, { mj = false, urlMedia = (f) => f, rappels = {} } = {}) {
    const canvas = document.createElement('canvas');
    canvas.className = 'plateau-canvas';
    canvas.tabIndex = 0;
    conteneur.append(canvas);
    const g = canvas.getContext('2d');
    const brume = document.createElement('canvas');
    const gb = brume.getContext('2d');
    let d = { carte: null, pions: [], brouillard: null, pieces: [], revelees: [], selection: [], actif: '', pings: [], gabarits: [], regles: [], murs: true };
    let vue = { s: 1, x: 0, y: 0 }; // écran = monde * s + (x, y)
    let outilCourant = 'main', optionsOutil = {};
    let geste = null; // le geste en cours (déplacer, panoramique, tracer…)
    let trace = []; // les points d'un tracé en cours (mur, porte, pièce)
    let souris = null; // la position de la souris (monde)
    const medias = new Map(); // url → <img> | <video>
    let anime = false, demande = false, centre = false;

    // --- Médias ---
    function media(fichier) {
      if (!fichier) return null;
      const url = urlMedia(fichier);
      if (medias.has(url)) return medias.get(url);
      const video = /\.(mp4|webm|mov|mkv)$/i.test(fichier);
      const m = video ? Object.assign(document.createElement('video'), { muted: true, loop: true, autoplay: true, playsInline: true }) : new Image();
      if (video) { m.addEventListener('loadeddata', dessiner); m.src = url; m.play?.().catch(() => {}); } else { m.onload = dessiner; m.src = url; }
      medias.set(url, m);
      return m;
    }
    const pret = (m) => m && (m.tagName === 'VIDEO' ? m.readyState >= 2 : m.complete && m.naturalWidth > 0);

    let survole = ''; // le pion sous la souris (son nom s'affiche)
    // --- Coordonnées ---
    const versMonde = (ex, ey) => [(ex - vue.x) / vue.s, (ey - vue.y) / vue.s];
    const pos = (ev) => { const r = canvas.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
    const taille = () => d.carte?.grille.taille || 70;
    const rayon = (p) => (p.taille * taille()) / 2;
    function pionA(x, y) {
      for (let i = d.pions.length - 1; i >= 0; i--) { const p = d.pions[i]; if (Math.hypot(p.x - x, p.y - y) <= rayon(p)) return p; }
      return null;
    }
    // Völva 0.13 : les calques que le MJ a masqués pour lui seul (sa vue, pas celle des joueurs).
    const masqueMoi = (k) => mj && (d.masques || []).includes(k.id);
    function decorA(x, y) {
      // Le décor du dessus d'abord ; un calque verrouillé ou masqué ne se prend pas.
      if (!d.carte) return null;
      const r = Carte.decorsRanges(d.carte);
      const liste = [...r.dessous, ...r.dessus].filter(({ k }) => !k.verrou && k.visible && !masqueMoi(k));
      for (let i = liste.length - 1; i >= 0; i--) { const { o } = liste[i]; if (x >= o.x && x <= o.x + o.l && y >= o.y && y <= o.y + o.h) return o; }
      return null;
    }
    function centrer() {
      if (!d.carte) return;
      const W = canvas.clientWidth, H = canvas.clientHeight;
      if (!W || !H) return;
      vue.s = Math.min(W / d.carte.largeur, H / d.carte.hauteur) * 0.95;
      vue.x = (W - d.carte.largeur * vue.s) / 2;
      vue.y = (H - d.carte.hauteur * vue.s) / 2;
      centre = true;
      dessiner();
    }
    function centrerSur(x, y) {
      vue.x = canvas.clientWidth / 2 - x * vue.s;
      vue.y = canvas.clientHeight / 2 - y * vue.s;
      dessiner();
    }

    // --- Dessin ---
    function dessiner() {
      if (demande) return;
      demande = true;
      requestAnimationFrame(peindre);
    }
    function peindre() {
      demande = false;
      const dpr = window.devicePixelRatio || 1;
      const W = canvas.clientWidth, H = canvas.clientHeight;
      if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      const c = d.carte;
      if (!c) return;
      if (!centre) { centrer(); return; }
      anime = false;
      g.save();
      g.translate(vue.x, vue.y);
      g.scale(vue.s, vue.s);
      // Fond
      g.fillStyle = 'rgba(14, 14, 20, 0.92)';
      g.fillRect(0, 0, c.largeur, c.hauteur);
      const fond = media(c.image);
      if (pret(fond)) g.drawImage(fond, 0, 0, c.largeur, c.hauteur);
      // Décors (images et vidéos animées) : les calques sous les pions
      const decors = Carte.decorsRanges(c, !mj);
      dessinerDecors(decors.dessous);
      // Grille
      if (c.type === 'battlemap' && c.grille.visible) {
        const gr = c.grille;
        g.strokeStyle = gr.couleur; g.globalAlpha = gr.opacite; g.lineWidth = 1 / vue.s;
        g.beginPath();
        for (let x = gr.x % gr.taille; x <= c.largeur; x += gr.taille) { g.moveTo(x, 0); g.lineTo(x, c.hauteur); }
        for (let y = gr.y % gr.taille; y <= c.hauteur; y += gr.taille) { g.moveTo(0, y); g.lineTo(c.largeur, y); }
        g.stroke();
        g.globalAlpha = 1;
      }
      // Pièces (MJ) : contour, et teinte si révélée
      if (mj && d.pieces) {
        const rev = new Set(d.revelees || []);
        for (const p of d.pieces) {
          poly(p.points);
          if (rev.has(p.id)) { g.fillStyle = 'rgba(250, 204, 21, 0.06)'; g.fill(); }
          g.strokeStyle = rev.has(p.id) ? 'rgba(250, 204, 21, 0.55)' : 'rgba(167, 139, 250, 0.55)';
          g.lineWidth = 1.5 / vue.s; g.setLineDash([8 / vue.s, 6 / vue.s]); g.stroke(); g.setLineDash([]);
          if (d.montrerNoms !== false) etiquette(p.nom, ...centrePoly(p.points), 'rgba(167,139,250,.9)');
        }
      }
      // Auras
      for (const p of d.pions) if (p.aura) {
        const r = (p.aura.rayon / c.grille.metres) * c.grille.taille + rayon(p);
        g.beginPath(); g.arc(p.x, p.y, r, 0, Math.PI * 2);
        g.fillStyle = hexa(p.aura.couleur, 0.14); g.fill();
        g.strokeStyle = hexa(p.aura.couleur, 0.5); g.lineWidth = 1.5 / vue.s; g.stroke();
      }
      // Gabarits (sorts de zone)
      for (const ga of d.gabarits || []) gabarit(ga);
      if (geste?.type === 'gabarit') gabarit(geste.g);
      // Pions
      for (const p of d.pions) pion(p);
      // Les calques au-dessus des pions (toits, feuillage…)
      dessinerDecors(decors.dessus);
      // Murs et portes (MJ)
      if (mj && d.murs !== false) {
        for (const m of c.murs || []) {
          g.beginPath(); g.moveTo(...m.a); g.lineTo(...m.b);
          g.lineCap = 'round';
          if (m.porte) { g.strokeStyle = m.ouverte ? 'rgba(74, 222, 128, .9)' : m.secrete ? 'rgba(244, 114, 182, .95)' : 'rgba(251, 146, 60, .95)'; g.lineWidth = 6 / vue.s; if (m.ouverte) g.setLineDash([6 / vue.s, 6 / vue.s]); }
          else { g.strokeStyle = 'rgba(96, 165, 250, .85)'; g.lineWidth = 4 / vue.s; }
          g.stroke(); g.setLineDash([]);
        }
      }
      g.restore();
      // Brouillard : noir pour un joueur, voilé pour le MJ
      if (d.brouillard && canvas.width > 0 && canvas.height > 0) {
        if (brume.width !== canvas.width || brume.height !== canvas.height) { brume.width = canvas.width; brume.height = canvas.height; }
        gb.setTransform(1, 0, 0, 1, 0, 0);
        gb.globalCompositeOperation = 'source-over';
        gb.clearRect(0, 0, brume.width, brume.height);
        gb.fillStyle = mj ? 'rgba(8, 6, 20, 0.55)' : '#050508';
        gb.fillRect(0, 0, brume.width, brume.height);
        // Völva 0.13 : un brouillard moins dense laisse voir la carte, en gris, sans ses décors ni ses pions.
        const k = d.brouillard.intensite ?? 1;
        if (!mj && k < 1 && pret(fond)) {
          gb.setTransform(dpr * vue.s, 0, 0, dpr * vue.s, dpr * vue.x, dpr * vue.y);
          gb.filter = 'grayscale(1)';
          gb.drawImage(fond, 0, 0, c.largeur, c.hauteur);
          gb.filter = 'none';
          gb.setTransform(1, 0, 0, 1, 0, 0);
          gb.fillStyle = `rgba(5, 5, 8, ${k})`;
          gb.fillRect(0, 0, brume.width, brume.height);
        }
        gb.setTransform(dpr * vue.s, 0, 0, dpr * vue.s, dpr * vue.x, dpr * vue.y);
        gb.globalCompositeOperation = 'destination-out';
        gb.fillStyle = '#000';
        for (const z of d.brouillard.zones || []) { if (z.length < 3) continue; gb.beginPath(); gb.moveTo(...z[0]); for (const q of z.slice(1)) gb.lineTo(...q); gb.closePath(); gb.fill(); }
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.drawImage(brume, 0, 0);
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      // Par-dessus le brouillard : la règle, les pings, le tracé en cours
      g.save();
      g.translate(vue.x, vue.y);
      g.scale(vue.s, vue.s);
      // Un joueur voit toujours ses propres pions, même dans le noir.
      if (!mj && d.brouillard) for (const p of d.pions) if (p.moi) pion(p);
      for (const r of d.regles || []) regle(r.a, r.b, r.couleur);
      if (geste?.type === 'regle') regle(geste.a, geste.b, accent());
      if (geste?.type === 'rect') { const [a, b] = [geste.a, geste.b]; g.fillStyle = geste.outil === 'cacher' ? 'rgba(0,0,0,.35)' : 'rgba(250,204,21,.18)'; g.strokeStyle = geste.outil === 'cacher' ? 'rgba(255,255,255,.6)' : 'rgba(250,204,21,.9)'; g.lineWidth = 2 / vue.s; g.fillRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])); g.strokeRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])); }
      if (trace.length) {
        g.beginPath(); g.moveTo(...trace[0]); for (const q of trace.slice(1)) g.lineTo(...q); if (souris) g.lineTo(...aimanter(souris));
        g.strokeStyle = outilCourant === 'porte' ? 'rgba(251,146,60,.95)' : outilCourant === 'piece' ? 'rgba(167,139,250,.95)' : 'rgba(96,165,250,.95)';
        g.lineWidth = 3 / vue.s; g.setLineDash([8 / vue.s, 5 / vue.s]); g.stroke(); g.setLineDash([]);
        for (const q of trace) { g.beginPath(); g.arc(q[0], q[1], 4 / vue.s, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill(); }
      }
      const t = performance.now();
      for (const p of d.pings || []) {
        const age = (t - p.t) / 1600;
        if (age > 1) continue;
        anime = true;
        for (const k of [0, 0.3]) { const a = age - k; if (a < 0) continue; g.beginPath(); g.arc(p.x, p.y, (12 + a * 70) / vue.s, 0, Math.PI * 2); g.strokeStyle = hexa(p.couleur || '#facc15', 1 - a); g.lineWidth = 3 / vue.s; g.stroke(); }
      }
      g.restore();
      if (anime) dessiner();
    }
    function dessinerDecors(liste) {
      for (const { o, k } of liste) {
        if (masqueMoi(k)) continue;
        const m = media(o.media);
        if (m?.tagName === 'VIDEO') anime = true;
        // Chez le MJ : un calque MJ en demi-teinte, un calque masqué à peine visible.
        g.globalAlpha = o.opacite * (mj && !k.visible ? 0.22 : mj && k.mj ? 0.6 : 1);
        if (pret(m)) g.drawImage(m, o.x, o.y, o.l, o.h);
        g.globalAlpha = 1;
        if (mj && (optionsOutil.decors || d.selection.includes(o.id)) && !k.verrou) { g.strokeStyle = d.selection.includes(o.id) ? accent() : 'rgba(255,255,255,.35)'; g.lineWidth = 2 / vue.s; g.setLineDash([6 / vue.s, 4 / vue.s]); g.strokeRect(o.x, o.y, o.l, o.h); g.setLineDash([]); }
      }
    }
    function poly(points) { g.beginPath(); g.moveTo(...points[0]); for (const q of points.slice(1)) g.lineTo(...q); g.closePath(); }
    const centrePoly = (pts) => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
    function etiquette(texte, x, y, fond = 'rgba(10,10,16,.82)', couleur = '#fff') {
      const fs = Math.max(10, 12 / Math.max(vue.s, 0.35)) * Math.min(1, Math.max(vue.s, 0.6));
      g.font = `600 ${fs / vue.s * Math.min(vue.s, 1)}px "Segoe UI", system-ui, sans-serif`;
      const l = g.measureText(texte).width;
      const h = fs / vue.s * Math.min(vue.s, 1) * 1.45;
      g.fillStyle = fond;
      g.beginPath(); g.roundRect?.(x - l / 2 - h * 0.35, y - h / 2, l + h * 0.7, h, h / 3); if (!g.roundRect) g.rect(x - l / 2 - h * 0.35, y - h / 2, l + h * 0.7, h); g.fill();
      g.fillStyle = couleur; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(texte, x, y + h * 0.04);
    }
    function pion(p) {
      const r = rayon(p);
      const choisi = d.selection.includes(p.id);
      g.save();
      if (p.cache || (C && C.pionCache(p, d.carte))) g.globalAlpha = 0.5;
      if (p.id === d.actif) { g.shadowColor = accent(); g.shadowBlur = 22; }
      g.beginPath(); g.arc(p.x, p.y, r, 0, Math.PI * 2);
      g.fillStyle = p.couleur; g.fill();
      g.shadowBlur = 0;
      const img = media(p.image);
      if (pret(img)) {
        g.save(); g.beginPath(); g.arc(p.x, p.y, r * 0.9, 0, Math.PI * 2); g.clip();
        const iw = img.videoWidth || img.naturalWidth, ih = img.videoHeight || img.naturalHeight;
        const k = Math.max((2 * r) / iw, (2 * r) / ih);
        g.drawImage(img, p.x - (iw * k) / 2, p.y - (ih * k) / 2, iw * k, ih * k);
        g.restore();
      } else {
        g.fillStyle = 'rgba(0,0,0,.35)';
        g.beginPath(); g.arc(p.x, p.y, r * 0.9, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#fff'; g.font = `700 ${r * 0.8}px "Segoe UI", system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(initiales(p.nom), p.x, p.y + r * 0.04);
      }
      g.lineWidth = (choisi ? 4 : 2.5) / vue.s;
      g.strokeStyle = choisi ? accent() : p.moi ? '#facc15' : 'rgba(255,255,255,.85)';
      if (p.cache || (C && C.pionCache(p, d.carte))) g.setLineDash([5 / vue.s, 4 / vue.s]);
      g.beginPath(); g.arc(p.x, p.y, r, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
      g.restore();
      // États : de petites pastilles en haut à droite
      (p.etats || []).slice(0, 6).forEach((e, i) => {
        const a = -Math.PI / 4 + i * 0.42;
        g.beginPath(); g.arc(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, Math.max(4, r * 0.17), 0, Math.PI * 2);
        g.fillStyle = typeof e === 'string' ? '#a78bfa' : e.couleur; g.fill(); g.strokeStyle = '#111'; g.lineWidth = 1.5 / vue.s; g.stroke();
      });
      // PV : une barre sous le pion (le MJ voit tout, un joueur ses pions)
      if (p.pv !== null && p.pv !== undefined && p.pv_max) {
        const l = r * 1.7, h = Math.max(3, r * 0.14), x = p.x - l / 2, y = p.y + r + h * 0.6;
        const k = Math.max(0, Math.min(1, p.pv / p.pv_max));
        g.fillStyle = 'rgba(0,0,0,.7)'; g.fillRect(x, y, l, h);
        g.fillStyle = k > 0.5 ? '#22c55e' : k > 0.25 ? '#facc15' : '#ef4444'; g.fillRect(x, y, l * k, h);
      }
      // Le nom : pion choisi, survolé, le sien, ou assez grand à l'écran pour ne pas se chevaucher.
      if (d.noms !== false && (choisi || p.id === survole || p.moi || 2 * r * vue.s >= 56)) etiquette(p.nom + (p.sante ? ` · ${p.sante}` : '') + (p.cache && mj ? ' (caché)' : ''), p.x, p.y + r + Math.max(14, r * 0.5));
    }
    function regle(a, b, couleur) {
      g.beginPath(); g.moveTo(...a); g.lineTo(...b);
      g.strokeStyle = couleur; g.lineWidth = 3 / vue.s; g.setLineDash([10 / vue.s, 6 / vue.s]); g.stroke(); g.setLineDash([]);
      for (const q of [a, b]) { g.beginPath(); g.arc(q[0], q[1], 5 / vue.s, 0, Math.PI * 2); g.fillStyle = couleur; g.fill(); }
      if (d.carte && C) { const dist = C.distance(a, b, d.carte); etiquette(`${String(dist.metres).replace('.', ',')} m${dist.cases !== null ? ` · ${dist.cases} case${dist.cases > 1 ? 's' : ''}` : ''}`, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 16 / vue.s); }
    }
    function gabarit(ga) {
      const c = d.carte;
      const couleur = ga.couleur || '#f97316';
      const [a, b] = [ga.a, ga.b];
      const lg = Math.hypot(b[0] - a[0], b[1] - a[1]);
      g.beginPath();
      if (ga.forme === 'cercle') g.arc(a[0], a[1], lg, 0, Math.PI * 2);
      else if (ga.forme === 'carre') g.rect(a[0] - lg, a[1] - lg, lg * 2, lg * 2);
      else if (ga.forme === 'ligne') { const ang = Math.atan2(b[1] - a[1], b[0] - a[0]); const w = (c ? c.grille.taille : 70) / 2; const nx = -Math.sin(ang) * w, ny = Math.cos(ang) * w; g.moveTo(a[0] + nx, a[1] + ny); g.lineTo(b[0] + nx, b[1] + ny); g.lineTo(b[0] - nx, b[1] - ny); g.lineTo(a[0] - nx, a[1] - ny); g.closePath(); }
      else { const ang = Math.atan2(b[1] - a[1], b[0] - a[0]); const dem = Math.atan(0.5); g.moveTo(a[0], a[1]); g.arc(a[0], a[1], lg, ang - dem, ang + dem); g.closePath(); }
      g.fillStyle = hexa(couleur, 0.22); g.fill();
      g.strokeStyle = hexa(couleur, 0.85); g.lineWidth = 2 / vue.s; g.stroke();
      if (c && C) etiquette(`${String(C.distance(a, b, c).metres).replace('.', ',')} m`, b[0], b[1] - 14 / vue.s);
    }
    const initiales = (n) => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((m) => m[0]).join('').toUpperCase();
    const accent = () => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#a78bfa';
    function hexa(h, a) { const n = parseInt(String(h).slice(1), 16); return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`; }

    // --- Aimanter un tracé (mur, pièce) aux coins de la grille et aux bouts des murs ---
    function aimanter(p) {
      const c = d.carte;
      if (!c || optionsOutil.libre) return p;
      let best = null, bd = 12 / vue.s;
      for (const m of c.murs || []) for (const q of [m.a, m.b]) { const dd = Math.hypot(q[0] - p[0], q[1] - p[1]); if (dd < bd) { bd = dd; best = q; } }
      if (best) return [...best];
      if (c.type === 'battlemap') {
        const gr = c.grille;
        const q = [gr.x + Math.round((p[0] - gr.x) / gr.taille) * gr.taille, gr.y + Math.round((p[1] - gr.y) / gr.taille) * gr.taille];
        if (Math.hypot(q[0] - p[0], q[1] - p[1]) < gr.taille * 0.3) return q;
      }
      return p;
    }

    // --- Souris ---
    canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
    // Völva 0.8 : au doigt, deux doigts zooment et déplacent la carte (un téléphone, une tablette).
    const doigts = new Map(); // pointerId → [ex, ey]
    const pince = () => {
      const [a, b] = [...doigts.values()];
      return { d: Math.max(10, Math.hypot(b[0] - a[0], b[1] - a[1])), c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
    };
    const leverDoigt = (ev) => { doigts.delete(ev.pointerId); if (geste?.type === 'pince' && doigts.size < 2) geste = { type: 'fini' }; };
    canvas.addEventListener('pointercancel', leverDoigt);
    canvas.addEventListener('pointerdown', (ev) => {
      canvas.focus();
      const [ex, ey] = pos(ev);
      const w = versMonde(ex, ey);
      canvas.setPointerCapture(ev.pointerId);
      if (ev.pointerType === 'touch') {
        doigts.set(ev.pointerId, [ex, ey]);
        if (doigts.size >= 2) {
          // Le premier doigt avait pris un pion : il revient à sa place.
          if (geste?.type === 'pion') { geste.p.x = geste.x0; geste.p.y = geste.y0; }
          const p = pince();
          geste = { type: 'pince', d: p.d, s: vue.s, wc: versMonde(...p.c) };
          return;
        }
      }
      // Bouton du milieu, ou Espace : se déplacer sur la carte
      if (ev.button === 1 || (ev.button === 0 && espace)) { geste = { type: 'pan', ex, ey, vx: vue.x, vy: vue.y }; return; }
      if (ev.button === 2) {
        if (trace.length) { finirTrace(); return; }
        const p = pionA(...w);
        rappels.menu?.(p ? p.id : null, ev, ...w);
        return;
      }
      if (ev.altKey || outilCourant === 'ping') { rappels.ping?.(...w); return; }
      if (outilCourant === 'regle') { geste = { type: 'regle', a: C && d.carte && optionsOutil.aligner !== false ? C.aligner(...w, d.carte, 1) : w, b: w }; return; }
      if (outilCourant === 'gabarit') { const a = C && d.carte ? C.aligner(...w, d.carte, optionsOutil.forme === 'cercle' || optionsOutil.forme === 'carre' ? 2 : 1) : w; geste = { type: 'gabarit', g: { forme: optionsOutil.forme || 'cercle', couleur: optionsOutil.couleur, a, b: a } }; return; }
      if (outilCourant === 'reveler' || outilCourant === 'cacher') { geste = { type: 'rect', outil: outilCourant, a: w, b: w }; return; }
      if (outilCourant === 'mur' || outilCourant === 'porte' || outilCourant === 'piece') {
        const q = aimanter(w);
        if (outilCourant === 'piece' && trace.length >= 3 && Math.hypot(q[0] - trace[0][0], q[1] - trace[0][1]) < 14 / vue.s) { finirTrace(); return; }
        if (outilCourant === 'porte' && trace.length === 1) { trace.push(q); finirTrace(); return; }
        trace.push(q); dessiner(); return;
      }
      if (outilCourant === 'gomme') { rappels.gomme?.(...w); return; }
      if (outilCourant === 'decor') {
        const o = decorA(...w);
        if (o) { rappels.choisir?.(o.id, ev); geste = { type: 'decor', o, dx: w[0] - o.x, dy: w[1] - o.y, x0: o.x, y0: o.y }; return; }
        rappels.choisir?.(null, ev);
        geste = { type: 'pan', ex, ey, vx: vue.x, vy: vue.y };
        return;
      }
      // Main : prendre un pion, sinon faire glisser la carte
      const p = pionA(...w);
      if (p) {
        rappels.choisir?.(p.id, ev);
        if (mj || p.moi) geste = { type: 'pion', p, dx: w[0] - p.x, dy: w[1] - p.y, x0: p.x, y0: p.y, bouge: false };
        return;
      }
      rappels.choisir?.(null, ev);
      geste = { type: 'pan', ex, ey, vx: vue.x, vy: vue.y };
    });
    canvas.addEventListener('pointermove', (ev) => {
      const [ex, ey] = pos(ev);
      if (doigts.has(ev.pointerId)) doigts.set(ev.pointerId, [ex, ey]);
      if (geste?.type === 'pince') {
        if (doigts.size < 2) return;
        const p = pince();
        const s = Math.min(8, Math.max(0.05, geste.s * p.d / geste.d));
        vue.s = s; vue.x = p.c[0] - geste.wc[0] * s; vue.y = p.c[1] - geste.wc[1] * s;
        dessiner();
        return;
      }
      if (geste?.type === 'fini') return;
      const w = versMonde(ex, ey);
      souris = w;
      rappels.survol?.(...w);
      const sous = geste ? survole : pionA(...w)?.id || '';
      if (sous !== survole) { survole = sous; if (!trace.length) dessiner(); }
      if (trace.length) dessiner();
      if (!geste) { canvas.style.cursor = outilCourant === 'main' ? (pionA(...w) ? 'grab' : 'default') : outilCourant === 'decor' ? (decorA(...w) ? 'move' : 'default') : 'crosshair'; return; }
      if (geste.type === 'pan') { vue.x = geste.vx + ex - geste.ex; vue.y = geste.vy + ey - geste.ey; dessiner(); }
      else if (geste.type === 'pion') { geste.bouge = true; geste.p.x = w[0] - geste.dx; geste.p.y = w[1] - geste.dy; canvas.style.cursor = 'grabbing'; dessiner(); }
      else if (geste.type === 'decor') { geste.o.x = w[0] - geste.dx; geste.o.y = w[1] - geste.dy; dessiner(); }
      else if (geste.type === 'regle') { geste.b = C && d.carte && optionsOutil.aligner !== false ? C.aligner(...w, d.carte, 1) : w; rappels.regle?.(geste.a, geste.b, false); dessiner(); }
      else if (geste.type === 'gabarit') { geste.g.b = w; dessiner(); }
      else if (geste.type === 'rect') { geste.b = w; dessiner(); }
    });
    canvas.addEventListener('pointerup', (ev) => {
      leverDoigt(ev);
      if (geste?.type === 'fini' && doigts.size) return;
      const ge = geste;
      geste = null;
      if (!ge) return;
      if (ge.type === 'pion') {
        if (!ge.bouge) return;
        const [x, y] = C && d.carte ? C.aligner(ge.p.x, ge.p.y, d.carte, ge.p.taille) : [ge.p.x, ge.p.y];
        ge.p.x = x; ge.p.y = y;
        rappels.deplacer?.(ge.p.id, x, y, ge.x0, ge.y0);
        dessiner();
      } else if (ge.type === 'decor') {
        if (ge.o.x !== ge.x0 || ge.o.y !== ge.y0) rappels.deplacerDecor?.(ge.o.id, ge.o.x, ge.o.y);
      } else if (ge.type === 'regle') { rappels.regle?.(ge.a, ge.b, true); dessiner(); }
      else if (ge.type === 'gabarit') { if (Math.hypot(ge.g.b[0] - ge.g.a[0], ge.g.b[1] - ge.g.a[1]) > 4) rappels.gabarit?.(ge.g); dessiner(); }
      else if (ge.type === 'rect') {
        const [a, b] = [ge.a, ge.b];
        if (Math.abs(b[0] - a[0]) > 4 && Math.abs(b[1] - a[1]) > 4) rappels.trace?.(ge.outil, [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]]);
        dessiner();
      }
    });
    canvas.addEventListener('dblclick', (ev) => {
      if (trace.length) { finirTrace(); return; }
      const p = pionA(...versMonde(...pos(ev)));
      if (p) rappels.double?.(p.id);
    });
    canvas.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      const [ex, ey] = pos(ev);
      const [wx, wy] = versMonde(ex, ey);
      const s = Math.min(8, Math.max(0.05, vue.s * Math.exp(-ev.deltaY * 0.0015)));
      vue.x = ex - wx * s; vue.y = ey - wy * s; vue.s = s;
      dessiner();
    }, { passive: false });
    let espace = false;
    canvas.addEventListener('keydown', (ev) => {
      if (ev.code === 'Space') { espace = true; canvas.style.cursor = 'grab'; ev.preventDefault(); }
      if (ev.key === 'Escape' && trace.length) { ev.stopPropagation(); trace = []; dessiner(); }
      if (ev.key === 'Enter' && trace.length) finirTrace();
    });
    canvas.addEventListener('keyup', (ev) => { if (ev.code === 'Space') espace = false; });
    function finirTrace() {
      const t = trace;
      trace = [];
      if (t.length >= 2) rappels.trace?.(outilCourant, t);
      dessiner();
    }
    // Le cadre change de taille (un panneau replié, un tiroir de téléphone) : le milieu de la vue reste au milieu.
    let cadre = null;
    new ResizeObserver(() => {
      const r = conteneur.getBoundingClientRect();
      if (cadre && centre) { vue.x += (r.width - cadre[0]) / 2; vue.y += (r.height - cadre[1]) / 2; }
      cadre = [r.width, r.height];
      if (!centre) centrer(); else dessiner();
    }).observe(conteneur);

    const api = {
      canvas,
      afficher(donnees) {
        const ancienne = d.carte;
        d = { ...d, ...donnees };
        if (!ancienne || !d.carte || ancienne.image !== d.carte.image || ancienne.largeur !== d.carte.largeur || ancienne.hauteur !== d.carte.hauteur) { centre = false; }
        dessiner();
      },
      ping(x, y, couleur) { d.pings = [...(d.pings || []).filter((p) => performance.now() - p.t < 1600), { x, y, couleur, t: performance.now() }]; dessiner(); },
      outil(nom, options = {}) { outilCourant = nom; optionsOutil = options; trace = []; canvas.style.cursor = nom === 'main' ? 'default' : 'crosshair'; dessiner(); },
      get outilCourant() { return outilCourant; },
      centrer, centrerSur, dessiner,
      get vue() { return { ...vue }; },
      versMonde, souris: () => souris,
      // Un point de l'écran (glisser-déposer depuis la bibliothèque) en coordonnées de la carte.
      depuisEcran(clientX, clientY) { const r = canvas.getBoundingClientRect(); return versMonde(clientX - r.left, clientY - r.top); },
      zoomer(k) { const W = canvas.clientWidth / 2, H = canvas.clientHeight / 2; const [wx, wy] = versMonde(W, H); vue.s = Math.min(8, Math.max(0.05, vue.s * k)); vue.x = W - wx * vue.s; vue.y = H - wy * vue.s; dessiner(); },
      // Un point de la carte en coordonnées de l'écran (essais automatiques).
      versEcran(x, y) { const r = canvas.getBoundingClientRect(); return [r.left + vue.x + x * vue.s, r.top + vue.y + y * vue.s]; },
    };
    canvas.plateau = api;
    return api;
  }

  return { creer };
})();
