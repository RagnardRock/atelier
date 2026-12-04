// Où s'ouvre chaque adresse que la page de Bifrost veut ouvrir. Fichier sans Electron, pour pouvoir
// l'essayer seul (verif/essais/bifrost-liens.test.js).
//
// Réponses possibles :
// - 'ici' : la page change dans la fenêtre (une page de Bifrost, ou la connexion Instagram/Facebook
//   qui revient ensuite sur Bifrost) ;
// - 'fenetre' : une nouvelle fenêtre de l'appli (l'éditeur d'un site, ouvert « dans un nouvel onglet »
//   depuis l'espace dev) ;
// - 'navigateur' : ton navigateur (un site client en ligne, un lien vers un autre site, un e-mail,
//   un numéro de téléphone) ;
// - 'bloquer' : rien (file:, javascript:, adresses inconnues).

// La connexion d'un compte Instagram ou Facebook (Gérer › Réseaux) se fait dans la même page, puis
// revient sur Bifrost : elle doit rester dans la fenêtre pour que Bifrost récupère la réponse.
const CONNEXIONS = ['instagram.com', 'facebook.com'];

const origine = (adresse) => {
  try {
    const u = new URL(adresse);
    return /^https?:$/.test(u.protocol) ? u.origin : null;
  } catch {
    return null;
  }
};

const estConnexion = (hote) => CONNEXIONS.some((d) => hote === d || hote.endsWith(`.${d}`));

function decider(adresse, adresseBifrost, { nouvelleFenetre = false } = {}) {
  let u;
  try {
    u = new URL(adresse);
  } catch {
    return 'bloquer';
  }
  if (u.protocol === 'mailto:' || u.protocol === 'tel:') return 'navigateur';
  if (!/^https?:$/.test(u.protocol)) return 'bloquer';
  if (u.origin === origine(adresseBifrost)) {
    if (!nouvelleFenetre) return 'ici';
    // « Voir le site en ligne » : le site du client tel que ses visiteurs le voient.
    return u.pathname.startsWith('/sites/') ? 'navigateur' : 'fenetre';
  }
  if (!nouvelleFenetre && u.protocol === 'https:' && estConnexion(u.hostname)) return 'ici';
  return 'navigateur';
}

// L'adresse tapée dans les réglages : « bifrost.ragnardrock.fr » → « https://bifrost.ragnardrock.fr ».
// null si ce n'est pas une adresse web. http:// n'est accepté que pour ce PC (essais en local).
function normaliserAdresse(texte) {
  let t = String(texte || '').trim();
  if (!t) return null;
  if (!/^[a-z]+:\/\//i.test(t)) t = `https://${t}`;
  let u;
  try {
    u = new URL(t);
  } catch {
    return null;
  }
  if (u.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(u.hostname)) return null;
  if (!/^https?:$/.test(u.protocol) || !u.hostname) return null;
  return u.origin;
}

module.exports = { decider, origine, normaliserAdresse };
