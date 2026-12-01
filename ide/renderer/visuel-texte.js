// Mode visuel de l'aperçu : retrouver dans le texte d'une page l'élément cliqué dans l'aperçu, et
// calculer les retouches (déplacer une section, insérer un bloc à un endroit précis).
// Fonctions pures (texte en entrée, retouches en sortie), testées dans verif/essais.
//
// Le serveur de l'aperçu (../preview.js) marque chaque balise de la page servie avec data-rune="N",
// N étant la position de la balise dans le texte (fichier enregistré ou brouillon en cours de
// frappe). Le fichier lui-même n'est jamais modifié par ces marques.

const VisuelTexte = (() => {
  // dans l'interface, BifrostFlags est chargé juste avant ; côté Node (serveur de l'aperçu), on le demande
  const BF = typeof BifrostFlags !== 'undefined' ? BifrostFlags : require('./bifrost-flags').BifrostFlags;

  // Toutes les balises, avec la fin de l'élément entier (après sa balise fermante).
  function elements(html) {
    return BF.balises(html).map((b) => {
      let finEl = b.fin;
      // une balise fermante juste après l'ouvrante (« <div></div> ») : élément vide, mais fermé
      const aFermante = b.ferme !== undefined && b.ferme >= b.fin && html.slice(b.ferme, b.ferme + 2 + b.tag.length).toLowerCase() === `</${b.tag}`;
      if (aFermante) finEl = html.indexOf('>', b.ferme) + 1 || html.length;
      else if (b.ferme !== undefined && b.ferme > b.fin) finEl = b.ferme;
      // fermante : début de la balise fermante (fin du contenu), si l'élément en a une
      const fermante = aFermante ? b.ferme : null;
      return { tag: b.tag, attrs: b.attrs, debut: b.debut, fin: b.fin, finEl, fermante, ligne: b.ligne, col: b.col };
    });
  }

  // La page servie dans l'aperçu : chaque balise reçoit data-rune="<position dans le texte>".
  function annoter(html) {
    let res = '';
    let pos = 0;
    for (const b of BF.balises(html)) {
      const i = b.debut + 1 + b.tag.length;
      res += `${html.slice(pos, i)} data-rune="${b.debut}"`;
      pos = i;
    }
    return res + html.slice(pos);
  }

  // L'élément qui commence à cette position, s'il a bien ce nom de balise (sinon le texte a changé).
  function trouver(html, debut, tag) {
    const e = elements(html).find((x) => x.debut === Number(debut));
    return e && (!tag || e.tag === String(tag).toLowerCase()) ? e : null;
  }

  const debutLigne = (html, i) => html.lastIndexOf('\n', i - 1) + 1;
  const finLigne = (html, i) => { const n = html.indexOf('\n', i); return n < 0 ? html.length : n; };
  const blanc = (s) => /^[ \t]*$/.test(s);

  // Indentation de la ligne où commence la position.
  function indentation(html, i) {
    return /^[ \t]*/.exec(html.slice(debutLigne(html, i), i))[0];
  }

  // L'élément occupe-t-il ses lignes à lui seul (rien d'autre avant ni après sur ces lignes) ?
  function seul(html, e) {
    return blanc(html.slice(debutLigne(html, e.debut), e.debut)) && blanc(html.slice(e.finEl, finLigne(html, e.finEl)));
  }

  // Ce qu'il faut retirer pour enlever l'élément : ses lignes entières s'il est seul dessus.
  function plage(html, e) {
    if (!seul(html, e)) return { debut: e.debut, fin: e.finEl };
    const f = finLigne(html, e.finEl);
    return { debut: debutLigne(html, e.debut), fin: f < html.length ? f + 1 : f };
  }

  // Ré-indente un morceau écrit avec l'indentation « de » pour qu'il ait l'indentation « vers ».
  function reindenter(texte, de, vers) {
    return texte.split('\n').map((l, i) => (i === 0 ? l : l.startsWith(de) ? vers + l.slice(de.length) : l)).join('\n');
  }

  // Où et comment insérer un morceau avant / après l'élément e.
  // → { offset, avant, apres, indent } : on insère avant + morceau (indenté) + apres à offset.
  function place(html, e, apres) {
    const indent = indentation(html, e.debut);
    if (!seul(html, e)) return { offset: apres ? e.finEl : e.debut, avant: '', apres: '', indent };
    if (apres) return { offset: finLigne(html, e.finEl), avant: `\n${indent}`, apres: '', indent };
    return { offset: debutLigne(html, e.debut), avant: indent, apres: '\n', indent };
  }

  // Unité d'indentation du fichier : une tabulation, ou 2 / 4 espaces (2 si on ne sait pas).
  function unite(html) {
    const tailles = [];
    for (const l of html.split('\n')) {
      if (l.startsWith('\t')) return '\t';
      const n = /^ */.exec(l)[0].length;
      if (n && n < l.length) tailles.push(n);
    }
    if (!tailles.length) return '  ';
    return tailles.every((n) => n % 4 === 0) ? '    ' : '  ';
  }

  // Balises qui peuvent recevoir d'autres éléments quand on dépose « dedans ».
  const CONTENEURS = /^(div|section|main|article|header|footer|nav|aside|ul|ol|li|form|figure|fieldset|td|th|body|blockquote|details|dl|dd)$/;
  const conteneur = (tag) => CONTENEURS.test(String(tag).toLowerCase());

  // Où insérer un morceau à la fin du contenu de l'élément e (dernier enfant). null si impossible.
  function placeDedans(html, e) {
    if (e.fermante === null || !conteneur(e.tag)) return null;
    const indent = indentation(html, e.debut);
    const enfants = elements(html).filter((x) => x.debut >= e.fin && x.finEl <= e.fermante);
    const premier = enfants.find((x) => seul(html, x));
    const pas = premier ? indentation(html, premier.debut) : indent + unite(html);
    const ligneFermante = debutLigne(html, e.fermante);
    if (ligneFermante > e.debut && blanc(html.slice(ligneFermante, e.fermante))) {
      return { offset: ligneFermante, avant: pas, apres: '\n', indent: pas };
    }
    if (blanc(html.slice(e.fin, e.fermante))) {
      return { offset: e.fin, avant: `\n${pas}`, apres: `\n${indent}`, indent: pas, remplace: e.fermante };
    }
    return { offset: e.fermante, avant: '', apres: '', indent: pas };
  }

  // La place pour une cible { vers, apres, dedans } envoyée par la page de l'aperçu.
  function placeCible(html, vers, apres, dedans) {
    const e = elements(html).find((x) => x.debut === Number(vers));
    if (!e) return null;
    return dedans ? placeDedans(html, e) : place(html, e, !!apres);
  }

  // Retouche qui insère un morceau de HTML à une place (indenté comme elle).
  function inserer(place, morceau, indentMorceau = '') {
    const texte = place.avant + reindenter(morceau, indentMorceau, place.indent) + place.apres;
    return { debut: place.offset, fin: place.remplace ?? place.offset, texte };
  }

  // Les éléments qui contiennent e, du plus proche au plus lointain.
  function ancetres(html, debut) {
    const els = elements(html);
    const e = els.find((x) => x.debut === Number(debut));
    if (!e) return [];
    return els.filter((x) => x.debut < e.debut && x.finEl >= e.finEl && x.fermante !== null).reverse();
  }

  // Déplace l'élément qui commence à « de » avant (ou après) celui qui commence à « vers »,
  // ou à la fin de son contenu si « dedans ».
  // → liste de retouches { debut, fin, texte } (sans chevauchement), ou null si rien à faire / impossible.
  function deplacer(html, de, vers, apres, dedans = false) {
    const els = elements(html);
    const a = els.find((x) => x.debut === Number(de));
    const b = els.find((x) => x.debut === Number(vers));
    if (!a || !b || a === b) return null;
    if (b.debut >= a.debut && b.debut < a.finEl) return null; // dans lui-même
    const p = dedans ? placeDedans(html, b) : place(html, b, apres);
    if (!p) return null;
    const r = plage(html, a);
    if (p.offset >= r.debut && p.offset <= r.fin) return null; // il est déjà là
    if (p.remplace !== undefined && r.debut < p.remplace && r.fin > p.offset) return null;
    const morceau = reindenter(html.slice(a.debut, a.finEl), indentation(html, a.debut), p.indent);
    const retouches = [
      { debut: r.debut, fin: r.fin, texte: '' },
      { debut: p.offset, fin: p.remplace ?? p.offset, texte: p.avant + morceau + p.apres },
    ].sort((x, y) => x.debut - y.debut);
    return appliquer(html, retouches) === html ? null : retouches;
  }

  // Retire l'élément (ses lignes entières s'il est seul dessus).
  function supprimer(html, debut) {
    const e = trouver(html, debut);
    if (!e || /^(html|head|body)$/.test(e.tag)) return null;
    const r = plage(html, e);
    return [{ debut: r.debut, fin: r.fin, texte: '' }];
  }

  // Les clés Bifrost déjà utilisées dans la page.
  const ATTRS_CLES = ['data-bf', 'data-bf-liste', 'data-bf-formulaire'];
  function cles(html) {
    const s = new Set();
    for (const e of elements(html)) for (const n of ATTRS_CLES) if (typeof e.attrs[n] === 'string' && e.attrs[n]) s.add(e.attrs[n]);
    return s;
  }

  // Renomme les clés Bifrost d'un morceau de HTML déjà prises (« titre » → « titre-2 ») ; prises est
  // complété au passage. garder(cle) : clé à laisser telle quelle (contenu partagé).
  function renommerCles(morceau, prises, garder = () => false) {
    const renomme = new Map();
    return morceau.replace(/(\sdata-bf(?:-liste|-formulaire)?\s*=\s*)(["'])([^"']*)\2/g, (t, debutAttr, q, cle) => {
      if (!cle || garder(cle) || (!prises.has(cle) && !renomme.has(cle))) return t;
      if (!renomme.has(cle)) {
        const base = cle.replace(/-\d+$/, '');
        let i = 2;
        while (prises.has(`${base}-${i}`)) i++;
        prises.add(`${base}-${i}`);
        renomme.set(cle, `${base}-${i}`);
      }
      return `${debutAttr}${q}${renomme.get(cle)}${q}`;
    });
  }

  // Copie de l'élément, juste après lui. Ses clés Bifrost sont renommées (« titre » → « titre-2 »)
  // pour que le client ait deux contenus distincts, sauf dans une liste, où chaque élément a les mêmes.
  function dupliquer(html, debut, prises = cles(html)) {
    const e = trouver(html, debut);
    if (!e || /^(html|head|body|main)$/.test(e.tag)) return null;
    let copie = html.slice(e.debut, e.finEl);
    const dansListe = 'data-bf-element' in e.attrs || ancetres(html, e.debut).some((x) => 'data-bf-element' in x.attrs);
    if (!dansListe) copie = renommerCles(copie, prises);
    const p = place(html, e, true);
    return [inserer(p, copie, indentation(html, e.debut))];
  }

  // --- Plusieurs éléments à la fois (sélection multiple de l'aperçu) ---
  // Les éléments choisis, dans l'ordre du texte, sans ceux qui sont déjà dans un autre choisi.
  function sommets(html, debuts) {
    const els = elements(html);
    const choisis = [...new Set(debuts.map(Number))].map((d) => els.find((x) => x.debut === d)).filter(Boolean).sort((a, b) => a.debut - b.debut);
    return choisis.filter((e) => !choisis.some((x) => x !== e && x.debut < e.debut && x.finEl >= e.finEl));
  }
  // Retouches sans chevauchement (deux plages voisines qui se touchent restent séparées).
  const sansChevauchement = (r) => r.every((x, i) => i === 0 || r[i - 1].fin <= x.debut);

  function supprimerPlusieurs(html, debuts) {
    const els = sommets(html, debuts).filter((e) => !/^(html|head|body)$/.test(e.tag));
    if (!els.length) return null;
    const r = els.map((e) => plage(html, e)).map((x) => ({ debut: x.debut, fin: x.fin, texte: '' }));
    return sansChevauchement(r) ? r : null;
  }

  function dupliquerPlusieurs(html, debuts) {
    const prises = cles(html);
    const r = [];
    for (const e of sommets(html, debuts)) { const x = dupliquer(html, e.debut, prises); if (x) r.push(...x); }
    r.sort((a, b) => a.debut - b.debut);
    return r.length && sansChevauchement(r) ? r : null;
  }

  // Déplace les éléments (dans l'ordre du texte, les uns sous les autres) avant / après « vers », ou dedans.
  function deplacerPlusieurs(html, debuts, vers, apres, dedans = false) {
    const els = sommets(html, debuts);
    if (els.length === 1) return deplacer(html, els[0].debut, vers, apres, dedans);
    const b = elements(html).find((x) => x.debut === Number(vers));
    if (!els.length || !b || els.some((e) => e.debut !== b.debut && b.debut >= e.debut && b.debut < e.finEl)) return null;
    const p = dedans ? placeDedans(html, b) : place(html, b, apres);
    if (!p) return null;
    const plages = els.map((e) => plage(html, e));
    if (plages.some((r) => p.offset > r.debut && p.offset < r.fin)) return null;
    if (p.remplace !== undefined && plages.some((r) => r.debut < p.remplace && r.fin > p.offset)) return null;
    const enLignes = p.avant !== '' || p.apres !== '';
    const morceau = els.map((e) => reindenter(html.slice(e.debut, e.finEl), indentation(html, e.debut), p.indent)).join(enLignes ? `\n${p.indent}` : '');
    const retouches = plages.map((r) => ({ debut: r.debut, fin: r.fin, texte: '' }));
    retouches.push({ debut: p.offset, fin: p.remplace ?? p.offset, texte: p.avant + morceau + p.apres });
    retouches.sort((x, y) => x.debut - y.debut || (x.texte ? -1 : 1));
    return sansChevauchement(retouches) && appliquer(html, retouches) !== html ? retouches : null;
  }

  const ATTR = (nom) => new RegExp(`(\\s)${nom}(?:\\s*=\\s*("[^"]*"|'[^']*'|[^\\s"'=<>\x60]+))?(?=[\\s/>])`, 'i');
  const echapper = (v) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;');

  // Change (ou ajoute) un attribut de la balise ouvrante ; valeur null = le retirer,
  // valeur true = attribut sans valeur (« hidden »). → retouches, ou null si rien ne change.
  function attribut(html, debut, nom, valeur) {
    const e = trouver(html, debut);
    if (!e || !/^[a-z][\w:-]*$/i.test(nom)) return null;
    const ouvrante = html.slice(e.debut, e.fin);
    const re = ATTR(nom.replace(/[-:]/g, '\\$&'));
    const a = valeur === true ? nom : `${nom}="${echapper(valeur)}"`;
    let nouvelle;
    if (re.test(ouvrante)) nouvelle = valeur === null ? ouvrante.replace(new RegExp(`\\s+${re.source.slice(4)}`, 'i'), '') : ouvrante.replace(re, (_t, esp) => `${esp}${a}`);
    else if (valeur === null) return null;
    else nouvelle = ouvrante.replace(/\s*(\/?>)$/, (_t, fin) => ` ${a}${fin}`);
    return nouvelle === ouvrante ? null : [{ debut: e.debut, fin: e.fin, texte: nouvelle }];
  }

  // Ajoute une classe à l'élément (rien si elle y est déjà).
  function ajouterClasse(html, debut, classe) {
    const e = trouver(html, debut);
    if (!e) return null;
    const actuelles = String(e.attrs.class || '').split(/\s+/).filter(Boolean);
    if (actuelles.includes(classe)) return null;
    return attribut(html, debut, 'class', [...actuelles, classe].join(' '));
  }

  // L'arbre de la page (contenu de <body>, sans scripts ni styles) : [{ e, enfants }].
  const CACHES = /^(script|style|link|meta|template|noscript|base|title|head)$/;
  function arbre(html) {
    const els = elements(html);
    const body = els.find((x) => x.tag === 'body');
    const racine = { e: body || { debut: -1, finEl: Infinity, fermante: Infinity }, enfants: [] };
    const pile = [racine];
    for (const e of els) {
      if (body ? e.debut <= body.debut || e.finEl > body.finEl : false) continue;
      if (CACHES.test(e.tag)) continue;
      while (pile.length > 1 && !(e.debut >= pile[pile.length - 1].e.fin && e.finEl <= pile[pile.length - 1].e.finEl)) pile.pop();
      const n = { e, enfants: [] };
      pile[pile.length - 1].enfants.push(n);
      if (e.fermante !== null) pile.push(n);
    }
    return racine.enfants;
  }

  // Un petit extrait du texte d'un élément (pour l'arbre de la page).
  function extrait(html, e, n = 32) {
    if (e.fermante === null) return '';
    const t = html.slice(e.fin, e.fermante).replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
    return t.length > n ? `${t.slice(0, n - 1)}…` : t;
  }

  // Nouveau contenu d'un élément (texte modifié dans l'aperçu) → retouche, ou null.
  function remplacerContenu(html, debut, tag, contenu) {
    const e = trouver(html, debut, tag);
    if (!e || e.fermante === null || html.slice(e.fin, e.fermante) === contenu) return null;
    return [{ debut: e.fin, fin: e.fermante, texte: contenu }];
  }

  // Nouvelle valeur de src d'une image (srcset retiré : il passerait devant le nouveau src).
  function changerSrc(html, debut, src) {
    const e = trouver(html, debut, 'img');
    if (!e) return null;
    const ouvrante = html.slice(e.debut, e.fin);
    const valeur = src.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const ATTR = (nom) => new RegExp(`(\\s)${nom}\\s*=\\s*("[^"]*"|'[^']*'|[^\\s"'=<>\x60]+)`, 'i');
    let nouvelle = ATTR('src').test(ouvrante) ? ouvrante.replace(ATTR('src'), (_t, esp) => `${esp}src="${valeur}"`) : ouvrante.replace(/^<img/i, (t) => `${t} src="${valeur}"`);
    nouvelle = nouvelle.replace(new RegExp(`\\s+srcset\\s*=\\s*("[^"]*"|'[^']*'|[^\\s"'=<>\x60]+)`, 'i'), '');
    return [{ debut: e.debut, fin: e.fin, texte: nouvelle }];
  }

  // --- Chemins (style web, « / ») pour une image lâchée dans l'aperçu ---
  function normaliser(p) {
    const res = [];
    for (const x of p.split('/')) {
      if (!x || x === '.') continue;
      if (x === '..') { if (!res.length) return null; res.pop(); } else res.push(x);
    }
    return res.join('/');
  }
  const dossierDe = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

  // Où copier l'image lâchée : à côté de l'ancienne image si son src est un chemin du site, sinon
  // dans assets/img. → chemin depuis la racine du site (« assets/img/ma-photo.jpg »).
  function cheminImage(page, src, nomFichier) {
    const point = nomFichier.lastIndexOf('.');
    const ext = point > 0 ? nomFichier.slice(point).toLowerCase() : '.png';
    const base = (point > 0 ? nomFichier.slice(0, point) : nomFichier).normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'image';
    let dossier = 'assets/img';
    if (src && !/^([a-z][a-z0-9+.-]*:|\/|#)/i.test(src)) {
      const d = normaliser(`${dossierDe(page)}/${dossierDe(src.split(/[?#]/)[0])}`);
      if (d !== null) dossier = d;
    }
    return `${dossier ? `${dossier}/` : ''}${base}${ext}`;
  }

  // Chemin relatif de la page vers un fichier (les deux depuis la racine du site).
  function relatif(page, cible) {
    const de = dossierDe(page).split('/').filter(Boolean);
    const vers = cible.split('/');
    let i = 0;
    while (i < de.length && i < vers.length - 1 && de[i] === vers[i]) i++;
    return `${'../'.repeat(de.length - i)}${vers.slice(i).join('/')}`;
  }

  // Chemins relatifs (src, href, url(…)) d'un morceau écrit pour la page « de », réécrits pour la
  // page « vers » (chemins depuis la racine du site). Vers « index.html » : depuis la racine.
  function rebaser(morceau, de, vers) {
    if (dossierDe(de) === dossierDe(vers)) return morceau;
    const changer = (url) => {
      if (!url || /^([a-z][a-z0-9+.-]*:|\/\/|#|\/)/i.test(url)) return url;
      const i = url.search(/[?#]/);
      const chemin = i < 0 ? url : url.slice(0, i);
      const abs = normaliser(`${dossierDe(de)}/${chemin}`);
      return abs === null ? url : relatif(vers, abs) + (i < 0 ? '' : url.slice(i));
    };
    return morceau
      .replace(/(\s(?:src|href|poster)\s*=\s*)(["'])([^"']*)\2/gi, (_t, a, q, url) => `${a}${q}${changer(url)}${q}`)
      .replace(/url\(\s*(&quot;|["']?)([^"')&]+)\1\s*\)/gi, (_t, q, url) => `url(${q}${changer(url)}${q})`);
  }

  // Image de fond d'un élément, dans son attribut style (gardé pour le reste) : background-image,
  // couvrant, centrée. → retouches, ou null.
  function imageDeFond(html, debut, url) {
    const e = trouver(html, debut);
    if (!e || /^(html|head)$/.test(e.tag)) return null;
    const avant = typeof e.attrs.style === 'string' ? e.attrs.style : '';
    const reste = avant.split(';').map((x) => x.trim()).filter((x) => x && !/^background(-image|-size|-position|-repeat)?\s*:/i.test(x));
    const val = [...reste, `background-image: url('${String(url).replace(/'/g, '%27')}')`, 'background-size: cover', 'background-position: center'].join('; ');
    return attribut(html, debut, 'style', val);
  }

  // Applique des retouches (pour les essais ; l'éditeur les applique lui-même, avec Ctrl+Z).
  function appliquer(html, retouches) {
    let res = html;
    for (const r of [...retouches].sort((x, y) => y.debut - x.debut || (y.fin - y.debut) - (x.fin - x.debut))) res = res.slice(0, r.debut) + r.texte + res.slice(r.fin);
    return res;
  }

  return {
    elements, annoter, trouver, remplacerContenu, changerSrc, cheminImage, relatif, normaliser, dossierDe, indentation, seul, plage, place, deplacer, appliquer, reindenter,
    unite, conteneur, placeDedans, placeCible, inserer, ancetres, supprimer, dupliquer, cles, attribut, ajouterClasse, arbre, extrait,
    renommerCles, sommets, supprimerPlusieurs, dupliquerPlusieurs, deplacerPlusieurs, rebaser, imageDeFond,
  };
})();

if (typeof module !== 'undefined') module.exports = { VisuelTexte };
