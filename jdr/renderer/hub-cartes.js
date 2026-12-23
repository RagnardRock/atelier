// Völva : la section Cartes du hub. Une carte = une image de la bibliothèque (ou un fond vierge), sa
// grille (battlemap) ou pas (carte libre), ses murs, portes, pièces (pour révéler le brouillard d'un
// clic) et ses décors (images ou vidéos animées : torches, eau, brume).

const VueCartes = (() => {
  let sel = null;   // l'id de la carte ouverte
  let outil = 'main';
  let decorSel = null;
  let plateau = null, zone = null;

  const OUTILS = [
    ['main', 'move', 'Déplacer la vue (molette : zoom)'],
    ['mur', 'remove', 'Murs : clique point par point, clic droit ou Entrée pour finir'],
    ['porte', 'debug-disconnect', 'Portes : deux clics'],
    ['piece', 'primitive-square', 'Pièces : clique les coins, puis le premier point pour fermer'],
    ['decor', 'symbol-color', 'Décors : déplacer, choisir'],
    ['gomme', 'trash', 'Gomme : clique un mur, une porte, une pièce ou un décor'],
  ];

  function rendre(v, ctx) {
    const c = ctx.etat.camp;
    const carte = c.cartes.find((x) => x.id === sel) || null;
    const images = c.medias.filter((m) => Biblio.sorteMedia(m.fichier) === 'image');
    const animes = c.medias.filter((m) => ['image', 'video'].includes(Biblio.sorteMedia(m.fichier)));

    // --- La liste des cartes ---
    const liste = el('div', { className: 'liste' });
    for (const x of c.cartes) {
      liste.append(el('div', { className: `ligne carte-ligne-liste${x.id === sel ? ' on' : ''}`, onclick: () => { sel = x.id; decorSel = null; ctx.rafraichir(); } },
        x.image ? el('img', { className: 'mini-carte', src: ctx.urlMedia(x.image), alt: '' }) : ico('map'),
        el('span', { className: 'ligne-nom' }, x.nom), el('small', {}, x.type === 'battlemap' ? 'grille' : 'libre')));
    }
    const nouvelle = async (image) => {
      let largeur = 1400, hauteur = 1000;
      if (image) [largeur, hauteur] = await tailleImage(ctx.urlMedia(image));
      const nom = image ? Biblio.nomMedia(c.medias.find((m) => m.fichier === image) || { fichier: image }) : 'Carte vierge';
      // Une grille de départ : environ 20 cases dans la largeur, arrondie.
      const taille = Math.max(24, Math.round(largeur / 20));
      const o = await ctx.nouvelObjet('cartes', Carte.normCarte({ nom, image, largeur, hauteur, grille: { taille } }));
      sel = o.id; ctx.rafraichir();
    };
    const menuNouvelle = (ev) => ouvrirMenu(ev.currentTarget, [
      ...(images.length ? [{ titre: 'À partir d\'une image de la bibliothèque' }, ...images.slice(0, 30).map((m) => ({ icone: 'file-media', libelle: Biblio.nomMedia(m), faire: () => nouvelle(m.fichier).catch(ctx.erreur) })), '-'] : []),
      { icone: 'cloud-upload', libelle: 'Importer une image…', faire: async () => {
        try { const r = await ctx.api.choisirMedias(); if (!r.faits.length) return; await ctx.importerFaits(r); await nouvelle(r.faits[0].fichier); } catch (err) { ctx.erreur(err); }
      } },
      { icone: 'primitive-square', libelle: 'Carte vierge (sans image)', faire: () => nouvelle('').catch(ctx.erreur) },
      { icone: 'cloud-download', libelle: 'Importer depuis Tafl / Saga…', faire: () => ImportTafl.ouvrir().catch(ctx.erreur) },
    ]);
    const gauche = el('aside', { className: 'panneau liste-cartes' },
      el('div', { className: 'panneau-tete' }, 'Cartes', el('button', { className: 'icon-button', title: 'Nouvelle carte', onclick: menuNouvelle }, ico('add'))),
      el('div', { className: 'defile' }, c.cartes.length ? liste : el('p', { className: 'aide' }, 'Aucune carte. Ajoute une image à la bibliothèque (plan de donjon, ville, battlemap), puis crée une carte avec +.')));

    if (!carte) {
      plateau = null; zone = null;
      v.replaceChildren(gauche, el('div', { className: 'vide-centre' }, ico('map'), el('p', {}, 'Choisis une carte ou crées-en une.'), el('button', { className: 'button primary', onclick: menuNouvelle }, ico('add'), 'Nouvelle carte')));
      return;
    }

    const sauver = () => ctx.sauverObjet('cartes', carte);
    // --- Le plateau (gardé d'un rafraîchissement à l'autre) ---
    if (!zone || zone.dataset.carte !== carte.id) {
      zone = el('div', { className: 'zone-plateau' });
      zone.dataset.carte = carte.id;
      plateau = Plateau.creer(zone, {
        mj: true, urlMedia: ctx.urlMedia,
        rappels: {
          choisir: (id) => { if (outil === 'decor') { decorSel = id; panneauDroit(); afficher(); } },
          deplacerDecor: (id, x, y) => { const o = carte.decors.find((q) => q.id === id); if (o) { o.x = Math.round(x); o.y = Math.round(y); sauver(); panneauDroit(); } },
          trace: async (t, points) => {
            if (t === 'mur' || t === 'porte') {
              for (let i = 0; i + 1 < points.length; i++) carte.murs.push({ id: Carte.id(), a: points[i].map(Math.round), b: points[i + 1].map(Math.round), porte: t === 'porte', ouverte: false, secrete: false });
            } else if (t === 'piece') {
              const vals = await Dialogs.form({ title: 'Nouvelle pièce', okLabel: 'Ajouter', fields: [{ key: 'nom', label: 'Nom de la pièce', type: 'text', value: `Pièce ${carte.pieces.length + 1}` }, { type: 'info', text: 'En séance, un clic sur « Révéler » montre toute la pièce aux joueurs.' }] });
              if (!vals) { afficher(); return; }
              carte.pieces.push({ id: Carte.id(), nom: vals.nom.trim() || 'Pièce', points: points.map((p) => p.map(Math.round)) });
            }
            sauver(); afficher(); panneauDroit();
          },
          gomme: (x, y) => {
            const seuil = 10 / plateau.vue.s;
            const m = carte.murs.map((w) => [w, Carte.distanceSegment([x, y], w.a, w.b)]).filter(([, dd]) => dd < seuil).sort((a, b) => a[1] - b[1])[0];
            if (m) carte.murs.splice(carte.murs.indexOf(m[0]), 1);
            else {
              const o = [...carte.decors].reverse().find((q) => x >= q.x && x <= q.x + q.l && y >= q.y && y <= q.y + q.h);
              if (o) carte.decors.splice(carte.decors.indexOf(o), 1);
              else { const p = carte.pieces.find((q) => Carte.dansPolygone(q.points, x, y)); if (p) carte.pieces.splice(carte.pieces.indexOf(p), 1); else return; }
            }
            sauver(); afficher(); panneauDroit();
          },
          ping: (x, y) => plateau.ping(x, y),
        },
      });
    }
    function afficher() {
      plateau.afficher({ carte, pions: [], brouillard: null, pieces: carte.pieces, revelees: [], selection: decorSel ? [decorSel] : [] });
    }
    plateau.outil(outil, { decors: true });
    afficher();

    // --- Barre d'outils ---
    const barre = el('div', { className: 'barre-outils' },
      ...OUTILS.map(([id, icone, titre]) => el('button', { className: `icon-button${outil === id ? ' on' : ''}`, title: titre, onclick: () => { outil = id; decorSel = null; ctx.rafraichir(); } }, ico(icone))),
      el('span', { className: 'sep' }),
      el('button', { className: 'icon-button', title: 'Tout voir', onclick: () => plateau.centrer() }, ico('screen-full')));
    const aideOutil = el('div', { className: 'aide-outil' }, OUTILS.find(([id]) => id === outil)[2]);

    // --- Panneau de droite : réglages de la carte, ou du décor choisi ---
    const droit = el('aside', { className: 'panneau detail-carte' });
    function panneauDroit() {
      const corps = el('div', { className: 'defile detail-corps' });
      const nombre = (objet, cle, props = {}, apres = () => {}) => { const i = el('input', { type: 'number', value: objet[cle], ...props }); i.addEventListener('input', () => { if (i.value === '') return; objet[cle] = Number(i.value); sauver(); afficher(); apres(); }); return i; };
      const o = decorSel ? carte.decors.find((q) => q.id === decorSel) : null;
      if (o) {
        const calque = el('select', {}, el('option', { value: 'decor', textContent: 'Décor (tout le monde)', selected: o.calque === 'decor' }), el('option', { value: 'mj', textContent: 'MJ seulement', selected: o.calque === 'mj' }));
        calque.addEventListener('change', () => { o.calque = calque.value; sauver(); afficher(); });
        corps.append(el('div', { className: 'sous-titre' }, 'Décor'), el('p', { className: 'aide' }, o.media),
          el('div', { className: 'rangee quatre' }, ctx.champ('X', nombre(o, 'x')), ctx.champ('Y', nombre(o, 'y')), ctx.champ('Largeur', nombre(o, 'l', { min: 4 })), ctx.champ('Hauteur', nombre(o, 'h', { min: 4 }))),
          el('div', { className: 'rangee deux' }, ctx.champ('Calque', calque), ctx.champ('Opacité', nombre(o, 'opacite', { min: 0.05, max: 1, step: 0.05 }))),
          el('div', { className: 'ajouts' },
            el('button', { className: 'button small', onclick: () => { carte.decors.push(carte.decors.splice(carte.decors.indexOf(o), 1)[0]); sauver(); afficher(); } }, ico('arrow-up'), 'Devant'),
            el('button', { className: 'button small', onclick: () => { carte.decors.unshift(carte.decors.splice(carte.decors.indexOf(o), 1)[0]); sauver(); afficher(); } }, ico('arrow-down'), 'Derrière'),
            el('button', { className: 'button small danger', onclick: () => { carte.decors.splice(carte.decors.indexOf(o), 1); decorSel = null; sauver(); afficher(); panneauDroit(); } }, ico('trash'), 'Retirer')));
      } else {
        const nom = el('input', { type: 'text', value: carte.nom });
        nom.addEventListener('input', () => { carte.nom = nom.value; sauver(); });
        nom.addEventListener('change', () => ctx.rafraichir());
        const type = el('div', { className: 'seg' }, ...[['battlemap', 'Battlemap (grille)'], ['libre', 'Carte libre']].map(([t, l]) => el('button', { className: carte.type === t ? 'on' : '', onclick: () => { carte.type = t; sauver(); ctx.rafraichir(); } }, l)));
        const fond = el('select', {}, el('option', { value: '', textContent: '(vierge)' }), ...images.map((m) => el('option', { value: m.fichier, textContent: Biblio.nomMedia(m), selected: m.fichier === carte.image })));
        fond.addEventListener('change', async () => { carte.image = fond.value; if (carte.image) [carte.largeur, carte.hauteur] = await tailleImage(ctx.urlMedia(carte.image)); sauver(); ctx.rafraichir(); });
        const gr = carte.grille;
        const casesL = el('input', { type: 'number', min: 1, max: 400, value: Math.round(carte.largeur / gr.taille) });
        casesL.addEventListener('change', () => { const n = Number(casesL.value); if (n > 0) { gr.taille = Math.round((carte.largeur / n) * 100) / 100; sauver(); ctx.rafraichir(); } });
        const vis = el('input', { type: 'checkbox', checked: gr.visible });
        vis.addEventListener('change', () => { gr.visible = vis.checked; sauver(); afficher(); });
        const coul = el('input', { type: 'color', value: gr.couleur });
        coul.addEventListener('input', () => { gr.couleur = coul.value; sauver(); afficher(); });
        corps.append(
          ctx.champ('Nom', nom),
          ctx.champ('Type', type),
          ctx.champ('Image de fond', fond),
          carte.image ? '' : el('div', { className: 'rangee deux' }, ctx.champ('Largeur (px)', nombre(carte, 'largeur', { min: 100 })), ctx.champ('Hauteur (px)', nombre(carte, 'hauteur', { min: 100 }))),
          el('div', { className: 'sous-titre' }, carte.type === 'battlemap' ? 'Grille' : 'Échelle'),
          carte.type === 'battlemap' ? el('div', { className: 'rangee deux' }, ctx.champ('Cases en largeur', casesL), ctx.champ('Taille d\'une case (px)', nombre(gr, 'taille', { min: 8, step: 0.5 }, () => { casesL.value = Math.round(carte.largeur / gr.taille); }))) : ctx.champ('Pixels pour une unité', nombre(gr, 'taille', { min: 8 }), 'sert à la règle et à la taille des pions'),
          el('div', { className: 'rangee deux' }, ctx.champ('Mètres par case', nombre(gr, 'metres', { min: 0.1, step: 0.5 })), carte.type === 'battlemap' ? ctx.champ('Décalage X / Y', el('span', { className: 'rangee' }, nombre(gr, 'x', { step: 1 }), nombre(gr, 'y', { step: 1 }))) : ''),
          carte.type === 'battlemap' ? el('div', { className: 'rangee deux' }, el('label', { className: 'champ case' }, vis, el('span', {}, 'Grille visible')), ctx.champ('Couleur', coul), ctx.champ('Opacité', nombre(gr, 'opacite', { min: 0, max: 1, step: 0.05 }))) : '',
          el('div', { className: 'sous-titre' }, 'Préparé sur la carte'),
          el('div', { className: 'compteurs' },
            el('span', {}, ico('remove'), `${carte.murs.filter((m) => !m.porte).length} murs`),
            el('span', {}, ico('debug-disconnect'), `${carte.murs.filter((m) => m.porte).length} portes`),
            el('span', {}, ico('primitive-square'), `${carte.pieces.length} pièces`),
            el('span', {}, ico('symbol-color'), `${carte.decors.length} décors`)),
          carte.pieces.length ? el('div', { className: 'liste' }, ...carte.pieces.map((p) => {
            const n = el('input', { type: 'text', value: p.nom });
            n.addEventListener('input', () => { p.nom = n.value; sauver(); afficher(); });
            return el('div', { className: 'ligne' }, ico('primitive-square'), n, el('button', { className: 'icon-button', title: 'Retirer', onclick: () => { carte.pieces.splice(carte.pieces.indexOf(p), 1); sauver(); afficher(); panneauDroit(); } }, ico('close')));
          })) : '',
          el('button', { className: 'button small', onclick: (ev) => ouvrirMenu(ev.currentTarget, animes.length ? animes.map((m) => ({ icone: Biblio.sorteMedia(m.fichier) === 'video' ? 'device-camera-video' : 'file-media', libelle: Biblio.nomMedia(m), faire: () => ajouterDecor(m.fichier).catch(ctx.erreur) })) : [{ icone: 'info', libelle: 'Ajoute d\'abord des images ou des vidéos à la bibliothèque', inactif: true, faire: () => {} }]) }, ico('add'), 'Ajouter un décor (image ou vidéo)'),
          el('p', { className: 'aide' }, 'Portes : clic droit en séance pour ouvrir ou fermer. Les murs et portes fermées arrêtent la vue des pions quand la vision est active.'));
      }
      const pied = el('div', { className: 'detail-pied' },
        el('button', { className: 'button small primary', onclick: () => ctx.nouvelleScene(carte).catch(ctx.erreur) }, ico('play'), 'Créer une scène'),
        el('span', { className: 'spacer' }),
        el('button', { className: 'button small danger', onclick: async () => {
          const scenes = c.scenes.filter((s) => s.carte === carte.id);
          if (!(await Dialogs.ask('Supprimer la carte ?', `« ${carte.nom} » ira dans la corbeille.${scenes.length ? ` ${scenes.length} scène(s) l'utilisent et n'auront plus de carte.` : ''} L'image reste dans la bibliothèque.`, [{ label: 'Annuler', value: false }, { label: 'Supprimer', value: true, primary: true, danger: true }]))) return;
          await ctx.supprimerObjet('cartes', carte); sel = null; ctx.rafraichir();
        } }, ico('trash'), 'Supprimer'));
      droit.replaceChildren(el('div', { className: 'detail-tete' }, ico('map'), el('span', { className: 'detail-titre' }, carte.nom), el('span', { className: 'detail-sorte' }, 'Carte')), corps, pied);
    }
    async function ajouterDecor(fichier) {
      const video = Biblio.sorteMedia(fichier) === 'video';
      let [l, h] = video ? await tailleVideo(ctx.urlMedia(fichier)) : await tailleImage(ctx.urlMedia(fichier));
      const k = Math.min(1, (carte.grille.taille * 3) / Math.max(l, h));
      l = Math.round(l * k); h = Math.round(h * k);
      const o = { id: Carte.id(), media: fichier, x: Math.round(carte.largeur / 2 - l / 2), y: Math.round(carte.hauteur / 2 - h / 2), l, h, calque: 'decor', opacite: 1 };
      carte.decors.push(o);
      decorSel = o.id; outil = 'decor';
      sauver(); ctx.rafraichir();
    }
    panneauDroit();
    v.replaceChildren(gauche, el('div', { className: 'centre-plateau' }, barre, zone, aideOutil), droit);
  }

  function tailleImage(url) {
    return new Promise((ok) => { const i = new Image(); i.onload = () => ok([i.naturalWidth || 1400, i.naturalHeight || 1000]); i.onerror = () => ok([1400, 1000]); i.src = url; });
  }
  function tailleVideo(url) {
    return new Promise((ok) => { const v = document.createElement('video'); v.onloadedmetadata = () => ok([v.videoWidth || 400, v.videoHeight || 300]); v.onerror = () => ok([400, 300]); v.src = url; });
  }

  return { rendre, tailleImage, set sel(v) { sel = v; } };
})();
