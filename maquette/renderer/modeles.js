// Les points de départ d'une nouvelle maquette : une page vide, ou un site vitrine déjà esquissé
// (entête avec menu, grande accroche, trois cartes de services en liste Bifrost, pied de page).

const Modeles = (() => {
  const N = Doc.noeud;
  const texte = (nom, t, reglages = {}) => N('texte', { nom, texte: t, h: null, ...reglages });

  function entete() {
    const s = Doc.section({ nom: 'Entête', balise: 'header', disposition: 'ligne', hauteur: 'auto', marge: 20, contenu: 'centre', aligner: 'centre', justifier: 'entre', fond: 'var:principale', telephone: 'garder' });
    s.enfants.push(
      texte('Nom du site', 'Mon site', { niveau: 'p', taille: 22, graisse: 700, couleur: '#ffffff', police: 'titres', bf: { cle: 'site.nom', type: 'texte' } }),
      N('menu', { nom: 'Menu', couleur: '#ffffff' }),
      N('bouton', { nom: 'Bouton contact', texte: 'Nous contacter', bf: { cle: 'entete.bouton', type: 'lien' } }),
    );
    return s;
  }
  function pied() {
    const s = Doc.section({ nom: 'Pied de page', balise: 'footer', disposition: 'ligne', hauteur: 'auto', marge: 28, contenu: 'centre', aligner: 'centre', justifier: 'entre', fond: 'var:principale' });
    s.enfants.push(
      texte('Coordonnées', '12 rue des Lilas, 63000 Clermont\n06 55 50 12 34', { taille: 14, couleur: '#dfe8ee', bf: { cle: 'pied.coordonnees', type: 'texte' } }),
      texte('Mentions', 'Mentions légales', { taille: 14, couleur: '#dfe8ee' }),
    );
    return s;
  }

  function vitrine(nom) {
    const d = Doc.nouveau(nom);
    const p = d.pages[0];
    const heros = Doc.section({ nom: 'Accroche', hpx: 520, marge: 40, contenu: 'centre', fond: 'var:doux' });
    heros.enfants.push(
      texte('Titre', 'Une phrase qui dit ce que vous faites', { x: 2, y: 90, l: 48, niveau: 'h1', taille: 52, graisse: 700, interligne: 1.1, police: 'titres', couleur: 'var:principale', bf: { cle: 'accueil.titre', type: 'texte' } }),
      texte('Chapeau', 'Deux lignes pour rassurer : où, pour qui, et pourquoi vous plutôt qu\'un autre.', { x: 2, y: 260, l: 42, taille: 19, bf: { cle: 'accueil.chapo', type: 'texte' } }),
      N('bouton', { nom: 'Bouton devis', texte: 'Demander un devis', x: 2, y: 360, l: 20, h: 52, bf: { cle: 'accueil.bouton', type: 'lien' } }),
      N('image', { nom: 'Photo', x: 56, y: 40, l: 42, h: 380, rayon: 16, bf: { cle: 'accueil.photo', type: 'image' } }),
    );
    const services = Doc.section({ nom: 'Services', disposition: 'colonne', hauteur: 'auto', marge: 56, contenu: 'centre', ecart: 28, aligner: 'etirer' });
    services.enfants.push(texte('Titre des services', 'Nos services', { niveau: 'h2', taille: 34, graisse: 700, police: 'titres', alignement: 'centre', largeur: 'remplir', bf: { cle: 'services.titre', type: 'texte' } }));
    const grille = N('cadre', { nom: 'Liste des services', disposition: 'grille', colonnes: 3, ecart: 24, marge: 0, largeur: 'remplir', aligner: 'etirer', bf: { cle: 'services', type: 'liste' } });
    for (const [t, x] of [['Dépannage', 'Une fuite, une panne : on intervient vite.'], ['Rénovation', 'De l\'idée aux finitions, un seul interlocuteur.'], ['Entretien', 'Un contrat simple pour être tranquille.']]) {
      const carte = N('cadre', { nom: 'Carte', disposition: 'colonne', ecart: 10, marge: 16, fond: 'var:doux', rayon: 12, ombre: 'douce', aligner: 'etirer' });
      carte.enfants.push(
        N('image', { nom: 'Image', largeur: 'remplir', hauteur: 'fixe', hpx: 170, bf: { cle: 'image', type: 'image' } }),
        texte('Titre', t, { niveau: 'h3', taille: 20, graisse: 700, police: 'titres', largeur: 'remplir', bf: { cle: 'titre', type: 'texte' } }),
        texte('Texte', x, { taille: 16, largeur: 'remplir', bf: { cle: 'texte', type: 'texte' } }),
      );
      grille.enfants.push(carte);
    }
    services.enfants.push(grille);
    p.racine.enfants.push(entete(), heros, services, pied());
    const contact = Doc.page('Contact', 'contact.html');
    const sc = Doc.section({ nom: 'Contact', disposition: 'colonne', hauteur: 'auto', marge: 56, contenu: 'centre', ecart: 16 });
    sc.enfants.push(
      texte('Titre', 'Nous contacter', { niveau: 'h1', taille: 40, graisse: 700, police: 'titres', bf: { cle: 'contact.titre', type: 'texte' } }),
      texte('Texte', 'Appelez-nous ou passez à l\'atelier, du lundi au vendredi.', { taille: 18, bf: { cle: 'contact.texte', type: 'texte' } }),
    );
    contact.racine.enfants.push(entete(), sc, pied());
    d.pages.push(contact);
    // Le bouton de l'entête mène à la page Contact.
    for (const pg of d.pages) for (const { n } of Doc.parcourir(pg.racine)) if (n.type === 'bouton') n.lien = `page:${contact.id}`;
    const photo = heros.enfants.find((n) => n.nom === 'Photo');
    p.notes.push({ id: Doc.nouvelId('t'), x: 77, y: 140, cible: photo.id, cx: 50, cy: 26, texte: 'Ici, une photo de vous ou de votre équipe au travail.' });
    return d;
  }

  function vide(nom) {
    const d = Doc.nouveau(nom);
    d.pages[0].racine.enfants.push(Doc.section({ nom: 'Section', hpx: 600 }));
    return d;
  }

  return { vitrine, vide };
})();
