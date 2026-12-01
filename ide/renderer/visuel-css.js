// Inspecteur du mode visuel : lire et écrire les règles CSS d'un élément, par appareil.
// Fonctions pures (texte en entrée, texte en sortie), testées dans verif/essais.
//
// - Une règle par sélecteur simple (« .titre », « #contact ») et par appareil :
//   ordinateur = hors de tout @media, tablette = @media (max-width: 1024px),
//   téléphone = @media (max-width: 640px). Le bloc tablette est toujours avant le bloc téléphone,
//   et une nouvelle règle ordinateur va avant le premier @media : c'est l'ordre qui fait gagner
//   la bonne règle sur chaque largeur.
// - Seule la règle concernée change : le reste de la feuille garde son texte à l'octet près.

const VisuelCss = (() => {
  const APPAREILS = {
    ordinateur: null,
    tablette: '(max-width: 1024px)',
    telephone: '(max-width: 640px)',
  };

  // Saute un commentaire ou une chaîne qui commence en i ; renvoie la position après, ou i.
  function sauter(css, i) {
    if (css.startsWith('/*', i)) { const f = css.indexOf('*/', i + 2); return f < 0 ? css.length : f + 2; }
    const c = css[i];
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < css.length && css[j] !== c) j += css[j] === '\\' ? 2 : 1;
      return Math.min(j + 1, css.length);
    }
    return i;
  }

  // Les blocs d'un morceau de feuille, entre debut et fin :
  // [{ prelude, debut, ouvre, ferme, fin, enfants? }] (ouvre = position de « { », ferme = de « } »).
  function blocs(css, debut = 0, fin = css.length) {
    const res = [];
    let i = debut;
    let depart = debut;
    while (i < fin) {
      const j = sauter(css, i);
      if (j !== i) { if (css.startsWith('/*', i) && css.slice(depart, i).trim() === '') depart = j; i = j; continue; }
      const c = css[i];
      if (c === ';') { i++; depart = i; continue; } // @import …; @charset …;
      if (c === '}') { i++; depart = i; continue; }
      if (c !== '{') { i++; continue; }
      // trouver l'accolade fermante correspondante
      let p = 1;
      let k = i + 1;
      while (k < fin && p > 0) {
        const s = sauter(css, k);
        if (s !== k) { k = s; continue; }
        if (css[k] === '{') p++;
        else if (css[k] === '}') p--;
        if (p > 0) k++;
      }
      const prelude = css.slice(depart, i).trim();
      const debutBloc = depart + css.slice(depart, i).search(/\S/);
      const b = { prelude, debut: debutBloc, ouvre: i, ferme: k, fin: Math.min(k + 1, css.length) };
      if (/^@(media|supports|layer|container)\b/i.test(prelude)) b.enfants = blocs(css, i + 1, k);
      res.push(b);
      i = b.fin;
      depart = i;
    }
    return res;
  }

  const normaliserMedia = (m) => m.toLowerCase().replace(/^@media\s*/, '').replace(/\bonly\s+/, '').replace(/^screen\s+and\s+/, '').replace(/\s+/g, '');
  const normaliserSel = (s) => s.replace(/\s+/g, ' ').trim();

  // Le bloc @media de cet appareil (au premier niveau), ou null.
  function blocMedia(css, appareil) {
    const m = APPAREILS[appareil];
    if (!m) return null;
    return blocs(css).find((b) => b.enfants && /^@media/i.test(b.prelude) && normaliserMedia(b.prelude) === normaliserMedia(m)) || null;
  }

  // La règle de ce sélecteur pour cet appareil, ou null.
  function regle(css, selecteur, appareil = 'ordinateur') {
    const sel = normaliserSel(selecteur);
    const liste = appareil === 'ordinateur' ? blocs(css) : (blocMedia(css, appareil)?.enfants || []);
    return liste.filter((b) => !b.enfants && normaliserSel(b.prelude) === sel).pop() || null;
  }

  // Les déclarations d'une règle : [{ prop, valeur }].
  function declarations(css, r) {
    const corps = css.slice(r.ouvre + 1, r.ferme);
    const res = [];
    let morceau = '';
    let par = 0;
    for (let i = 0; i < corps.length; i++) {
      const j = sauter(corps, i);
      if (j !== i) { if (!corps.startsWith('/*', i)) morceau += corps.slice(i, j); i = j - 1; continue; }
      const c = corps[i];
      if (c === '(') par++;
      if (c === ')') par--;
      if (c === ';' && par <= 0) { res.push(morceau); morceau = ''; } else morceau += c;
    }
    res.push(morceau);
    return res.map((d) => {
      const k = d.indexOf(':');
      return k < 0 ? null : { prop: d.slice(0, k).trim().toLowerCase(), valeur: d.slice(k + 1).trim() };
    }).filter((d) => d && d.prop);
  }

  // { prop: valeur } de la règle (vide si elle n'existe pas).
  function lire(css, selecteur, appareil = 'ordinateur') {
    const r = regle(css, selecteur, appareil);
    const res = {};
    if (r) for (const d of declarations(css, r)) res[d.prop] = d.valeur;
    return res;
  }

  const debutLigne = (s, i) => s.lastIndexOf('\n', i - 1) + 1;
  const indentDe = (s, i) => /^[ \t]*/.exec(s.slice(debutLigne(s, i), i))[0];

  // Unité d'indentation de la feuille (2 espaces par défaut).
  function unite(css) {
    const m = /\{[^\S\n]*\n([ \t]+)\S/.exec(css);
    return m ? m[1].replace(/^(\t| {2,4}).*$/, '$1') : '  ';
  }

  function ecrireCorps(decls, indent, pas) {
    if (!decls.length) return null;
    return ` {\n${decls.map((d) => `${indent}${pas}${d.prop}: ${d.valeur};`).join('\n')}\n${indent}}`;
  }

  // Applique des changements { prop: valeur } à la règle (valeur vide = retirer la propriété).
  // Crée la règle (et le bloc @media) si besoin ; retire la règle si elle se retrouve vide.
  // → nouveau texte de la feuille.
  function ecrire(css, selecteur, appareil, changements) {
    const sel = normaliserSel(selecteur);
    const pas = unite(css);
    const modifs = Object.entries(changements).map(([p, v]) => [p.trim().toLowerCase(), String(v ?? '').trim().replace(/;+$/, '')]);
    const r = regle(css, sel, appareil);
    if (r) {
      const decls = declarations(css, r);
      for (const [prop, valeur] of modifs) {
        const i = decls.findIndex((d) => d.prop === prop);
        if (!valeur) { if (i >= 0) decls.splice(i, 1); } else if (i >= 0) decls[i].valeur = valeur; else decls.push({ prop, valeur });
      }
      const indent = indentDe(css, r.debut);
      const corps = ecrireCorps(decls, indent, pas);
      if (corps) return css.slice(0, r.debut) + sel + corps + css.slice(r.fin);
      // règle vide : on retire ses lignes, et le bloc @media s'il ne contient plus rien
      let a = debutLigne(css, r.debut);
      let b = r.fin;
      if (css.slice(a, r.debut).trim()) a = r.debut;
      if (css[b] === '\n') b++;
      let res = css.slice(0, a) + css.slice(b);
      const m = appareil !== 'ordinateur' ? blocMedia(res, appareil) : null;
      if (m && !m.enfants.length && !res.slice(m.ouvre + 1, m.ferme).trim()) {
        let c = debutLigne(res, m.debut);
        let d = m.fin;
        if (res[d] === '\n') d++;
        if (res.slice(c - 2, c) === '\n\n') c--;
        res = res.slice(0, c) + res.slice(d);
      }
      return res;
    }
    const decls = modifs.filter(([, v]) => v).map(([prop, valeur]) => ({ prop, valeur }));
    if (!decls.length) return css;
    const finTexte = (s) => (s && !s.endsWith('\n') ? `${s}\n` : s);
    if (appareil === 'ordinateur') {
      const texte = `${sel}${ecrireCorps(decls, '', pas)}\n`;
      const premier = blocs(css).find((b) => /^@media/i.test(b.prelude));
      if (!premier) return `${finTexte(css)}${css.trim() ? '\n' : ''}${texte}`;
      const a = debutLigne(css, premier.debut);
      return `${css.slice(0, a)}${texte}\n${css.slice(a)}`;
    }
    const m = blocMedia(css, appareil);
    if (m) {
      const indent = indentDe(css, m.debut) + pas;
      const texte = `${indent}${sel}${ecrireCorps(decls, indent, pas)}\n`;
      const a = debutLigne(css, m.ferme);
      if (a > m.ouvre && !css.slice(a, m.ferme).trim()) return css.slice(0, a) + texte + css.slice(a);
      return `${css.slice(0, m.ferme)}\n${texte}${css.slice(m.ferme)}`;
    }
    const bloc = `@media ${APPAREILS[appareil]} {\n${pas}${sel}${ecrireCorps(decls, pas, pas)}\n}\n`;
    // le bloc tablette passe avant celui du téléphone (sinon il l'emporterait sur téléphone)
    const tel = appareil === 'tablette' ? blocMedia(css, 'telephone') : null;
    if (tel) { const a = debutLigne(css, tel.debut); return `${css.slice(0, a)}${bloc}\n${css.slice(a)}`; }
    return `${finTexte(css)}${css.trim() ? '\n' : ''}${bloc}`;
  }

  // La plus petite retouche qui transforme a en b (pour l'éditeur : une seule étape de Ctrl+Z).
  function difference(a, b) {
    if (a === b) return null;
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    let j = 0;
    while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
    return { debut: i, fin: a.length - j, texte: b.slice(i, b.length - j) };
  }

  // Les feuilles de la page (liens <link rel="stylesheet"> vers des fichiers du site).
  // On écrit dans la dernière qui appartient au site (pas celles des sections Bifrost).
  function feuilles(html) {
    const res = [];
    const re = /<link\b[^>]*>/gi;
    let m;
    while ((m = re.exec(html))) {
      const t = m[0];
      if (!/\brel\s*=\s*["']?stylesheet/i.test(t)) continue;
      const h = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(t);
      const href = h && (h[1] ?? h[2] ?? h[3]);
      if (!href || /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) continue;
      res.push(href.split(/[?#]/)[0]);
    }
    return res;
  }
  const BIFROST = /(^|\/)(bifrost-blocs|bf-theme)\.css$/;
  const feuilleDuSite = (html) => feuilles(html).filter((h) => !BIFROST.test(h)).pop() || null;

  // Un nom de classe libre, d'après la balise et un texte (« titre-bienvenue »).
  function nomClasse(tag, texte, prises = new Set()) {
    const NOMS = { h1: 'titre', h2: 'titre', h3: 'sous-titre', h4: 'sous-titre', p: 'texte', a: 'lien', img: 'image', button: 'bouton', ul: 'liste', ol: 'liste', li: 'element', section: 'section', div: 'bloc', header: 'entete', footer: 'pied', nav: 'menu', form: 'formulaire', figure: 'figure', span: 'texte' };
    const base = NOMS[tag] || tag;
    const mot = String(texte || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .split(/[^a-z0-9]+/).filter((x) => x.length > 2 && !/^(les|des|une|pour|avec|dans|sur|par|est|vos|nos|votre|notre)$/.test(x))[0];
    let nom = mot ? `${base}-${mot.slice(0, 16)}` : base;
    if (!prises.has(nom)) return nom;
    let i = 2;
    while (prises.has(`${nom}-${i}`)) i++;
    nom = `${nom}-${i}`;
    return nom;
  }

  // Toutes les classes utilisées dans une page.
  function classes(html) {
    const s = new Set();
    const re = /\sclass\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
    let m;
    while ((m = re.exec(html))) for (const c of (m[1] ?? m[2]).split(/\s+/)) if (c) s.add(c);
    return s;
  }

  // Le CSS d'essai (aperçu en direct) : { [appareil]: { [selecteur]: { prop: valeur } } } → texte.
  function texteEssai(essais) {
    let res = '';
    for (const appareil of ['ordinateur', 'tablette', 'telephone']) {
      const parSel = essais[appareil] || {};
      let r = '';
      for (const [sel, props] of Object.entries(parSel)) {
        const d = Object.entries(props).filter(([, v]) => v !== '' && v !== null && v !== undefined).map(([p, v]) => `${p}: ${v};`).join(' ');
        // un style « au survol » s'essaie aussi sur l'élément choisi (la page lui met data-rune-survol)
        const cible = /:hover$/.test(sel) ? `${sel}, ${sel.replace(/:hover$/, '')}[data-rune-survol]` : sel;
        if (d) r += `${cible} { ${d} }\n`;
      }
      if (r) res += APPAREILS[appareil] ? `@media ${APPAREILS[appareil]} {\n${r}}\n` : r;
    }
    return res;
  }

  return { APPAREILS, blocs, regle, declarations, lire, ecrire, difference, feuilles, feuilleDuSite, nomClasse, classes, texteEssai };
})();

if (typeof module !== 'undefined') module.exports = { VisuelCss };
