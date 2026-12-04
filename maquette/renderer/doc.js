// Le document de Drög (une maquette) et ce qu'on peut lui faire, sans rien dessiner.
//
// Une maquette = { version, nom, largeur, couleurs, polices, images, pages }.
// - largeur : la largeur de dessin de la vue ordinateur (1280 px).
// - couleurs : les variables de couleur du site [{ id, nom, valeur }] ; un élément y renvoie par « var:id ».
//   Elles deviennent --c-<id> dans assets/bf-theme.css à l'export.
// - polices : { titres, texte } (familles CSS) → --police-titres et --police-texte.
// - images : { id: { nom, data } } (data: une adresse data:), rangées à part pour que l'historique reste léger.
// - pages : [{ id, nom, fichier, racine, notes }] ; racine est le cadre de la page (une colonne de sections),
//   notes les pastilles d'annotation pour le client [{ id, x, y, texte }].
// - bifrost : { css, attente } la feuille des blocs Bifrost (assets/bifrost-blocs.css) et son image d'attente,
//   remplies quand on insère un bloc de la bibliothèque.
//
// Un élément (nœud) : { id, type, nom, bf, ...ses réglages, enfants (pour un cadre) }.
// type : cadre, texte, image, forme, bouton, menu, formulaire, bloc.
// - formulaire : un formulaire de contact branché sur Bifrost (data-bf-formulaire="cle"), champs [{ libelle, type, requis }].
// - bloc : un bloc de la bibliothèque Bifrost, gardé tel quel (html) ; sa feuille est dans doc.bifrost.css.
// Sa place dépend de la disposition de son cadre parent :
// - parent « libre » : x et l en % de la largeur du parent, y et h en px (h vide = hauteur automatique) ;
// - parent en colonne, ligne ou grille : largeur (auto, remplir, fixe → lpx), hauteur (auto, fixe → hpx),
//   et span (colonnes occupées dans une grille).
// bf : { cle, type } pour Bifrost (texte, riche, image, lien, liste), ou null.

const Doc = (() => {
  let compteur = 0;
  const nouvelId = (prefixe = 'n') => `${prefixe}${Date.now().toString(36)}${(compteur++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

  // Un nom de fichier, de clé ou de classe : minuscules sans accents, tirets.
  function slug(texte, repli = 'element') {
    const s = String(texte || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return s || repli;
  }

  const DEFAUTS = {
    commun: { nom: '', bf: null, masqueTel: false, x: 5, y: 40, l: 30, h: 120, largeur: 'auto', lpx: 240, hauteur: 'auto', hpx: 120, span: 1, opacite: 100 },
    cadre: { disposition: 'libre', ecart: 16, marge: 24, colonnes: 3, aligner: 'debut', justifier: 'debut', contenu: 'pleine', telephone: 'empiler', decoupe: 'aucune', balise: 'div', fond: '', bordure: 0, bordureCouleur: '#d0d0d0', rayon: 0, ombre: 'aucune', enfants: [] },
    texte: { texte: 'Texte', niveau: 'p', taille: 17, graisse: 400, couleur: '', alignement: 'gauche', interligne: 1.5, police: 'texte' },
    image: { image: '', ajustement: 'couvrir', zoom: 100, px: 50, py: 50, rotation: 0, rayon: 0, bordure: 0, bordureCouleur: '#d0d0d0', alt: '' },
    forme: { forme: 'rect', fond: 'var:accent', bordure: 0, bordureCouleur: '#333333', rayon: 0 },
    bouton: { texte: 'Bouton', lien: '', taille: 16, graisse: 600, fond: 'var:accent', couleur: '#ffffff', rayon: 8, bordure: 0, bordureCouleur: '#333333', survol: 'eclaircir' },
    menu: { taille: 15, graisse: 500, couleur: '', ecart: 22, burger: true },
    formulaire: {
      cle: 'contact', envoyer: 'Envoyer', merci: '', taille: 16, ecart: 14, rayon: 8, fond: 'var:accent', couleur: '#ffffff',
      champs: [{ libelle: 'Nom', type: 'texte', requis: true }, { libelle: 'E-mail', type: 'email', requis: true }, { libelle: 'Message', type: 'message', requis: true }],
    },
    bloc: { html: '', source: '' },
  };

  const NOMS = { cadre: 'Cadre', texte: 'Texte', image: 'Image', forme: 'Forme', bouton: 'Bouton', menu: 'Menu', formulaire: 'Formulaire', bloc: 'Bloc Bifrost' };

  function noeud(type, reglages = {}) {
    const n = { id: nouvelId(), type, ...structuredClone(DEFAUTS.commun), ...structuredClone(DEFAUTS[type] || {}), ...reglages };
    if (!n.nom) n.nom = NOMS[type] || type;
    if (type === 'cadre' && !Array.isArray(n.enfants)) n.enfants = [];
    return n;
  }

  // Une section de page : un cadre libre de toute la largeur.
  function section(reglages = {}) {
    return noeud('cadre', { nom: 'Section', balise: 'section', disposition: 'libre', largeur: 'remplir', hauteur: 'fixe', hpx: 480, marge: 40, fond: '', ...reglages });
  }

  function page(nom = 'Accueil', fichier = 'index.html') {
    const racine = noeud('cadre', { nom: 'Page', disposition: 'colonne', ecart: 0, marge: 0, largeur: 'remplir' });
    return { id: nouvelId('p'), nom, fichier, racine, notes: [] };
  }

  function nouveau(nom = 'Nouvelle maquette') {
    const d = {
      version: 1,
      nom,
      largeur: 1280,
      couleurs: [
        { id: 'principale', nom: 'Principale', valeur: '#1f3b4d' },
        { id: 'accent', nom: 'Accent', valeur: '#e8913a' },
        { id: 'fond', nom: 'Fond', valeur: '#ffffff' },
        { id: 'doux', nom: 'Fond doux', valeur: '#f4f1ec' },
        { id: 'encre', nom: 'Texte', valeur: '#1f2a33' },
      ],
      polices: { titres: '"Segoe UI", system-ui, sans-serif', texte: '"Segoe UI", system-ui, sans-serif' },
      images: {},
      bifrost: { css: '', attente: '' },
      pages: [page()],
    };
    return d;
  }

  // Remet d'aplomb un document lu dans un fichier (réglages manquants, ancienne version).
  function normaliser(d) {
    const base = nouveau(d.nom || 'Maquette');
    const out = { ...base, ...d };
    out.couleurs = Array.isArray(d.couleurs) ? d.couleurs : base.couleurs;
    out.polices = { ...base.polices, ...(d.polices || {}) };
    out.images = d.images || {};
    out.bifrost = { ...base.bifrost, ...(d.bifrost || {}) };
    const reparer = (n) => {
      const r = { ...structuredClone(DEFAUTS.commun), ...structuredClone(DEFAUTS[n.type] || {}), ...n };
      if (r.type === 'cadre') r.enfants = (n.enfants || []).map(reparer);
      return r;
    };
    out.pages = (d.pages || []).map((p) => ({ notes: [], ...p, racine: reparer(p.racine || page().racine) }));
    if (!out.pages.length) out.pages = [page()];
    return out;
  }

  // --- Parcours de l'arbre ---
  function* parcourir(n, parent = null, profondeur = 0) {
    yield { n, parent, profondeur };
    if (n.enfants) for (const e of n.enfants) yield* parcourir(e, n, profondeur + 1);
  }
  function trouver(racine, id) {
    for (const { n, parent } of parcourir(racine)) if (n.id === id) return { n, parent };
    return null;
  }
  function contient(n, id) {
    for (const x of parcourir(n)) if (x.n.id === id) return true;
    return false;
  }
  function retirer(racine, id) {
    const t = trouver(racine, id);
    if (!t || !t.parent) return null;
    t.parent.enfants.splice(t.parent.enfants.indexOf(t.n), 1);
    return t.n;
  }
  // Copie avec de nouveaux identifiants (dupliquer, coller).
  function copier(n) {
    const c = structuredClone(n);
    for (const { n: x } of parcourir(c)) x.id = nouvelId();
    return c;
  }

  // Résoudre une couleur : '#hex', 'var:id' → la valeur de la variable, '' → null.
  function couleur(d, valeur) {
    if (!valeur) return null;
    if (String(valeur).startsWith('var:')) {
      const v = d.couleurs.find((c) => c.id === valeur.slice(4));
      return v ? v.valeur : null;
    }
    return valeur;
  }

  // Les clés Bifrost en double dans une page (hors des éléments de liste, qui se répètent exprès).
  function verifier(d) {
    const alertes = [];
    for (const p of d.pages) {
      const vues = new Map();
      const visiter = (n, dansListe) => {
        if (n.bf && n.bf.cle && !dansListe) {
          if (vues.has(n.bf.cle)) alertes.push({ page: p.id, id: n.id, texte: `${p.nom} : la clé « ${n.bf.cle} » est déjà utilisée par « ${vues.get(n.bf.cle)} »` });
          else vues.set(n.bf.cle, n.nom);
        }
        if (n.type === 'formulaire' && !/^[a-z0-9][a-z0-9_-]{0,39}$/i.test(n.cle || '')) alertes.push({ page: p.id, id: n.id, texte: `${p.nom} : le formulaire « ${n.nom} » a un nom invalide (lettres, chiffres, - et _)` });
        if (n.bf && n.bf.type === 'liste' && !(n.enfants || []).length) alertes.push({ page: p.id, id: n.id, texte: `${p.nom} : la liste « ${n.nom} » n'a aucun élément` });
        for (const e of n.enfants || []) visiter(e, dansListe || (n.bf && n.bf.type === 'liste'));
      };
      visiter(p.racine, false);
    }
    return alertes;
  }

  // Les préfixes de clés Bifrost déjà pris dans la maquette (pour renommer ceux d'un bloc qu'on insère).
  function clesPrises(d) {
    const pris = new Set();
    for (const p of d.pages) {
      for (const { n } of parcourir(p.racine)) {
        if (n.bf && n.bf.cle) pris.add(n.bf.cle.split('.')[0]);
        if (n.type === 'bloc') for (const m of String(n.html).matchAll(/data-bf(?:-liste)?="([^".]+)/g)) pris.add(m[1]);
      }
      pris.add(p.fichier === 'index.html' ? 'accueil' : slug(p.nom));
    }
    return [...pris];
  }

  return { clesPrises, nouvelId, slug, DEFAUTS, NOMS, noeud, section, page, nouveau, normaliser, parcourir, trouver, contient, retirer, copier, couleur, verifier };
})();
