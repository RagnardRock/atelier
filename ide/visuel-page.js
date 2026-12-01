// Mode visuel de l'aperçu, côté page : ce script est ajouté par le serveur de l'aperçu (preview.js)
// aux pages servies dans le panneau Aperçu quand le mode visuel est allumé. Il n'existe que dans la
// réponse du serveur, jamais dans ton fichier.
//
// - Survol : un cadre montre l'élément sous la souris, avec son nom (balise, data-bf…).
// - Clic : l'élément est choisi ; Rune sélectionne son code et montre ses flags (panneau Bifrost).
//   Les liens et boutons ne réagissent pas pendant ce mode (le couper pour naviguer).
// - Poignée ▲ ▼ ⠿ ↥ ⧉ ✕ sur l'élément choisi (sinon sur la section survolée) : monter, descendre,
//   glisser, choisir le parent, dupliquer (Ctrl+D), supprimer (Suppr). Ctrl+Z / Ctrl+Y : Rune annule
//   ou refait dans le code.
// - Glisser : une section (enfant de <main>) ou un élément de liste Bifrost reste parmi ses voisins ;
//   tout autre élément va n'importe où (avant, après, ou dans un conteneur vide), la ligne violette
//   (verticale dans une ligne flex ou une grille) montre où.
// - Un bloc glissé depuis le panneau Bifrost se dépose de la même façon, dans une section aussi ;
//   pendant le glisser, le vrai bloc apparaît en transparence à l'endroit où il tomberait.
// - L'inspecteur de Rune reçoit les styles calculés de l'élément choisi, et envoie du CSS d'essai.
// - Double-clic sur un texte : il se modifie sur place (Entrée ou clic ailleurs pour valider,
//   Échap pour annuler) ; Rune réécrit le contenu de la balise dans le code.
// - Une image lâchée (depuis l'Explorateur) sur une image de la page la remplace : Rune copie le
//   fichier à côté de l'ancienne image et change son src. Lâchée ailleurs, elle est ajoutée là.
// - Maj+clic : sélection multiple ; la poignée déplace, duplique ou supprime tous les éléments choisis.
// - Ctrl+C / Ctrl+X / Ctrl+V : copier, couper, coller (après l'élément choisi), d'une page à l'autre aussi.
// - Image lâchée avec Maj sur une section : elle devient son image de fond (sans Maj aussi sur une
//   section qui en a déjà une).
// - Le curseur placé dans le code éclaire l'élément correspondant dans la page.
// Rien n'est modifié ici : la page envoie à Rune ce qu'il faut faire, Rune retouche le code (Ctrl+Z
// pour annuler) et l'aperçu se recharge.

/* La fonction ci-dessous tourne dans la page de l'aperçu, pas dans Node. */
function pageVisuelle(fichier) {
  if (window.__runeVisuel) return;
  window.__runeVisuel = true;
  const css = `
.rune-v-ui{position:fixed;pointer-events:none;z-index:2147483646;box-sizing:border-box;font:12px/1.3 system-ui,sans-serif}
.rune-v-survol{outline:1px dashed #8b5cf6;outline-offset:-1px;background:rgba(139,92,246,.06)}
.rune-v-choix{outline:2px solid #8b5cf6;outline-offset:-2px}
.rune-v-nom{background:#8b5cf6;color:#fff;padding:2px 6px;border-radius:4px 4px 0 0;white-space:nowrap;max-width:60vw;overflow:hidden;text-overflow:ellipsis}
.rune-v-ligne{background:#8b5cf6;border-radius:2px;box-shadow:0 0 0 2px rgba(139,92,246,.25)}
.rune-v-poignee{pointer-events:auto;display:flex;gap:2px;background:rgba(24,24,32,.88);backdrop-filter:blur(6px);border:1px solid rgba(255,255,255,.15);border-radius:6px;padding:2px}
.rune-v-poignee button{all:unset;cursor:pointer;color:#eee;width:22px;height:22px;display:grid;place-items:center;border-radius:4px;font-size:13px}
.rune-v-poignee button:hover{background:rgba(139,92,246,.6)}
.rune-v-poignee [data-a="glisser"]{cursor:grab}
html.rune-v-glisse *{cursor:copy!important}
html.rune-v-souris,html.rune-v-souris *{cursor:grabbing!important}
html.rune-v-souris .rune-v-poignee{display:none!important}
html.rune-v-actif,html.rune-v-actif *{-webkit-user-select:none;user-select:none}
html.rune-v-actif [contenteditable],html.rune-v-actif [contenteditable] *{-webkit-user-select:text;user-select:text}
.rune-v-fantome{background:rgba(24,24,32,.88);color:#fff;padding:4px 8px;border-radius:6px;border:1px solid rgba(139,92,246,.8);opacity:.9;white-space:nowrap}
.rune-v-dedans{outline:2px dashed #8b5cf6;outline-offset:-2px;background:rgba(139,92,246,.12)}
.rune-v-multi{outline:2px solid #8b5cf6;outline-offset:-2px;background:rgba(139,92,246,.08)}
.rune-v-bloc{opacity:.55;pointer-events:none!important;outline:2px dashed #8b5cf6;outline-offset:-2px}
.rune-v-bloc *{pointer-events:none!important}`;
  const style = document.createElement('style');
  style.textContent = css;
  const ui = document.createElement('div');
  ui.setAttribute('data-rune-ui', '');
  const boite = (classe) => { const d = document.createElement('div'); d.className = `rune-v-ui ${classe}`; d.hidden = true; ui.appendChild(d); return d; };
  const survol = boite('rune-v-survol');
  const choix = boite('rune-v-choix');
  const nom = boite('rune-v-nom');
  const ligne = boite('rune-v-ligne');
  const dedans = boite('rune-v-dedans');
  const poignee = boite('rune-v-poignee');
  poignee.innerHTML = '<button data-a="monter" title="Monter">▲</button><button data-a="descendre" title="Descendre">▼</button>'
    + '<button data-a="glisser" title="Glisser pour déplacer (dans une autre section aussi)">⠿</button>'
    + '<button data-a="parent" title="Choisir l\'élément qui le contient">↥</button>'
    + '<button data-a="dupliquer" title="Dupliquer (Ctrl+D)">⧉</button><button data-a="supprimer" title="Supprimer (Suppr)">✕</button>';
  const fantome = boite('rune-v-fantome');
  // pas de sélection de texte pendant le mode visuel (elle gênait le glisser) ; sauf dans un texte en cours de modification
  const monter = () => { document.documentElement.appendChild(style); document.documentElement.appendChild(ui); document.documentElement.classList.add('rune-v-actif'); };
  if (document.body) monter(); else addEventListener('DOMContentLoaded', monter);

  const envoyer = (m, transfert) => parent.postMessage({ runeVisuel: { fichier, ...m } }, '*', transfert || []);
  const position = (el) => Number(el.getAttribute('data-rune'));
  const elDe = (n) => {
    if (!n || n.nodeType !== 1 || ui.contains(n)) return null;
    const el = n.closest('[data-rune]');
    return el && el !== document.documentElement ? el : null;
  };
  const conteneur = () => document.querySelector('main[data-rune]') || document.body;
  const bougeable = (el) => el && el.hasAttribute('data-rune') && (el.parentElement === conteneur() || el.hasAttribute('data-bf-element'))
    && !/^(script|style|link|template)$/i.test(el.tagName);
  const blocDe = (el) => { while (el && el !== document.body) { if (bougeable(el)) return el; el = el.parentElement; } return null; };
  const CACHE = /^(script|style|link|template|meta|base|noscript)$/i;
  const visible = (x) => x.getClientRects().length > 0;
  const enfants = (el, sauf) => [...el.children].filter((x) => x.hasAttribute('data-rune') && x !== sauf && !CACHE.test(x.tagName) && visible(x));
  const freres = (el) => enfants(el.parentElement);
  const libelle = (el) => {
    let t = el.tagName.toLowerCase();
    if (el.id) t += `#${el.id}`;
    const bf = el.getAttribute('data-bf') || el.getAttribute('data-bf-liste') || el.getAttribute('data-bf-formulaire');
    if (bf) t += ` · ${bf}`;
    else if (el.classList.length) t += `.${[...el.classList].slice(0, 2).join('.')}`;
    return t;
  };
  const placer = (d, el) => {
    const r = el.getBoundingClientRect();
    Object.assign(d.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    d.hidden = false;
    return r;
  };


  let choisi = null;
  let multi = [];         // sélection multiple (Maj+clic) : les éléments choisis, choisi compris
  const multiBoites = [];
  let bloc = null;        // élément de la poignée : l'élément choisi, sinon la section sous la souris
  let glisse = null;      // { de: élément, libre } pendant un glisser, { bloc: id } pour un bloc du panneau
  let cible = null;       // { el, apres, dedans } : où le glisser déposerait

  function montrer(el) {
    if (!el) { survol.hidden = nom.hidden = true; return; }
    const r = placer(survol, el);
    nom.textContent = libelle(el);
    Object.assign(nom.style, { left: `${Math.max(r.left, 0)}px`, top: `${Math.max(r.top - 19, 0)}px`, width: '', height: '' });
    nom.hidden = false;
  }
  function montrerPoignee(el) {
    bloc = el;
    if (!el) { poignee.hidden = true; return; }
    const r = el.getBoundingClientRect();
    const f = el.parentElement ? freres(el) : [el];
    const racine = el === document.body || el === conteneur();
    const montre = (a, oui) => { poignee.querySelector(`[data-a="${a}"]`).style.display = oui ? '' : 'none'; };
    const plusieurs = el === choisi && multi.length > 1;
    montre('monter', !racine && !plusieurs && f[0] !== el);
    montre('descendre', !racine && !plusieurs && f[f.length - 1] !== el);
    montre('glisser', !racine);
    montre('dupliquer', !racine);
    montre('supprimer', !racine);
    montre('parent', el === choisi && !!el.parentElement?.closest('[data-rune]') && el.parentElement !== document.documentElement);
    poignee.hidden = false;
    const l = poignee.offsetWidth || 150;
    // un petit élément : la poignée au-dessus de lui ; une section : dans son coin
    const dessus = r.height < 80 && r.top > 30;
    Object.assign(poignee.style, { left: `${Math.max(Math.min(r.right, innerWidth) - l - 4, 4)}px`, top: `${dessus ? r.top - 30 : Math.max(r.top, 0) + 4}px` });
  }
  const choisiVisible = () => (choisi && choisi.isConnected && visible(choisi) ? choisi : null);
  function suivre() {
    if (choisiVisible()) placer(choix, choisi); else choix.hidden = true;
    montrerMulti();
    if (bloc && bloc.isConnected) montrerPoignee(bloc);
    survol.hidden = nom.hidden = true;
  }

  // Ce que l'inspecteur de Rune montre : styles calculés et variables du thème (couleurs).
  const PROPS = ['margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'width', 'max-width', 'height', 'display', 'gap', 'font-size', 'font-weight', 'line-height', 'text-align', 'color', 'background-color', 'border-radius', 'font-family'];
  let variables = null;
  function lireVariables() {
    if (variables) return variables;
    const vu = new Map();
    const parcourir = (regles) => {
      for (const r of regles) {
        try {
          if (r.cssRules) parcourir(r.cssRules);
          if (r.style && /(^|,)\s*(:root|html)\s*(,|$)/.test(r.selectorText || '')) for (const n of r.style) if (n.startsWith('--')) vu.set(n, r.style.getPropertyValue(n).trim());
        } catch { /* feuille d'un autre site */ }
      }
    };
    for (const f of document.styleSheets) { try { parcourir(f.cssRules); } catch { /* feuille d'un autre site */ } }
    variables = [...vu].map(([n, v]) => ({ nom: n, valeur: v }));
    return variables;
  }
  function decrire(el) {
    const c = getComputedStyle(el);
    const calcul = {};
    for (const p of PROPS) calcul[p] = c.getPropertyValue(p);
    envoyer({ styles: { debut: position(el), tag: el.tagName.toLowerCase(), calcul, variables: lireVariables(), largeur: innerWidth } });
  }
  // Boîtes de la sélection multiple, et ce que Rune doit en savoir.
  function montrerMulti() {
    const autres = multi.length > 1 ? multi.filter((x) => x !== choisi && x.isConnected && visible(x)) : [];
    while (multiBoites.length < autres.length) multiBoites.push(boite('rune-v-multi'));
    multiBoites.forEach((b, i) => { if (autres[i]) placer(b, autres[i]); else b.hidden = true; });
  }
  const choisis = () => (multi.length > 1 ? multi.filter((x) => x.isConnected) : choisiVisible() ? [choisi] : []);
  function basculerMulti(el) {
    if (!choisi) { choisirEl(el); return; }
    if (!multi.length) multi = [choisi];
    if (multi.includes(el)) multi = multi.filter((x) => x !== el); else multi.push(el);
    if (!multi.length) { choisirEl(null); return; }
    if (!multi.includes(choisi)) { choisi = multi[multi.length - 1]; placer(choix, choisi); }
    montrerMulti();
    montrerPoignee(choisi);
    envoyer({ multi: multi.map(position) });
  }
  // Inspecteur sur « Au survol » : l'élément choisi montre ses styles d'essai au survol
  let survolForce = false;
  function marquerSurvol() {
    document.querySelectorAll('[data-rune-survol]').forEach((x) => x.removeAttribute('data-rune-survol'));
    if (survolForce && choisi) choisi.setAttribute('data-rune-survol', '');
  }
  function choisirEl(el, dire = true) {
    choisi = el;
    if (multi.length) { multi = []; montrerMulti(); if (dire) envoyer({ multi: [] }); }
    marquerSurvol();
    if (!el) { choix.hidden = true; montrerPoignee(null); return; }
    placer(choix, el);
    montrerPoignee(el);
    if (dire) envoyer({ choix: position(el), tag: el.tagName.toLowerCase() });
    decrire(el);
  }

  addEventListener('mousemove', (e) => {
    if (glisse) return;
    if (poignee.contains(e.target)) return;
    const el = elDe(e.target);
    montrer(el);
    montrerPoignee(choisiVisible() || blocDe(el));
  }, true);
  document.addEventListener('mouseleave', () => { montrer(null); });
  addEventListener('scroll', suivre, true);
  addEventListener('resize', () => { variables = null; suivre(); if (choisiVisible()) decrire(choisi); });

  function agir(a, el) {
    if (!el) return;
    if (a === 'parent') { const p = el.parentElement && el.parentElement.closest('[data-rune]'); if (p && p !== document.documentElement) choisirEl(p); return; }
    const tous = el === choisi && multi.length > 1 ? choisis() : null;
    if (a === 'dupliquer') return envoyer(tous ? { dupliquer: tous.map(position) } : { dupliquer: position(el), tag: el.tagName.toLowerCase() });
    if (a === 'supprimer') return envoyer(tous ? { supprimer: tous.map(position) } : { supprimer: position(el), tag: el.tagName.toLowerCase() });
    const f = freres(el);
    const i = f.indexOf(el);
    if (a === 'monter' && i > 0) envoyer({ deplacer: { de: position(el), vers: position(f[i - 1]), apres: false } });
    if (a === 'descendre' && i >= 0 && i < f.length - 1) envoyer({ deplacer: { de: position(el), vers: position(f[i + 1]), apres: true } });
  }

  // Pendant le mode visuel, un clic choisit : les liens, boutons et formulaires ne réagissent pas.
  const bloquer = (e) => { if (!ui.contains(e.target)) { e.preventDefault(); e.stopPropagation(); } };
  addEventListener('click', (e) => {
    if (ignorerClic) { ignorerClic = false; e.preventDefault(); e.stopPropagation(); return; }
    const b = e.target.closest && e.target.closest('[data-rune-ui] button');
    if (b) {
      e.preventDefault();
      e.stopPropagation();
      agir(b.dataset.a, bloc);
      return;
    }
    if (edition && edition.el.contains(e.target)) return; // placer le curseur dans le texte
    bloquer(e);
    const el = elDe(e.target);
    if (el && e.shiftKey && el !== document.body) basculerMulti(el);
    else if (el) choisirEl(el);
  }, true);
  for (const t of ['submit', 'auxclick']) addEventListener(t, bloquer, true);
  addEventListener('keydown', (e) => {
    if (edition) return;
    if (e.key === 'Escape') { choisirEl(null); return; }
    // Ctrl+Z / Ctrl+Y : annuler / refaire dans le code de la page (Rune)
    if ((e.ctrlKey || e.metaKey) && /^[zy]$/i.test(e.key)) { e.preventDefault(); envoyer({ annuler: e.key.toLowerCase() === 'y' || e.shiftKey ? 'refaire' : 'annuler' }); return; }
    const mod = e.ctrlKey || e.metaKey;
    // Ctrl+V : colle après l'élément choisi (sinon à la fin de la page) ; Maj : mêmes clés Bifrost
    if (mod && e.key.toLowerCase() === 'v') { e.preventDefault(); envoyer({ coller: { vers: choisiVisible() ? position(choisi) : null, garder: e.shiftKey } }); return; }
    const el = choisiVisible();
    if (!el || el === document.body) return;
    if (mod && /^[cx]$/i.test(e.key)) { e.preventDefault(); envoyer({ copier: choisis().map(position), couper: e.key.toLowerCase() === 'x' }); return; }
    if (e.key === 'Delete') { e.preventDefault(); agir('supprimer', el); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); agir('dupliquer', el); }
  });

  // --- Double-clic : modifier un texte sur place ---
  const EN_LIGNE = /^(B|I|EM|STRONG|BR|SPAN|A|SMALL|SUP|SUB|U|S|MARK|ABBR|CODE|Q|TIME)$/;
  const modifiable = (el) => !/^(HTML|BODY|HEAD|MAIN|SCRIPT|STYLE|IMG|INPUT|SELECT|TEXTAREA|VIDEO|AUDIO|IFRAME|SVG|PICTURE)$/.test(el.tagName)
    && el.textContent.trim() !== '' && [...el.querySelectorAll('*')].every((x) => EN_LIGNE.test(x.tagName));
  let edition = null; // { el, avant }
  function finEdition(garder) {
    if (!edition) return;
    const { el, avant } = edition;
    edition = null;
    el.removeAttribute('contenteditable');
    if (!garder) { el.innerHTML = avant; return; }
    const apres = el.innerHTML;
    if (apres !== avant) envoyer({ texte: { debut: position(el), tag: el.tagName.toLowerCase(), html: apres.replace(/ data-rune="\d+"/g, '') } });
  }
  addEventListener('dblclick', (e) => {
    if (ui.contains(e.target) || (edition && edition.el.contains(e.target))) return;
    e.preventDefault();
    e.stopPropagation();
    const el = elDe(e.target);
    if (!el || !modifiable(el)) return;
    finEdition(true);
    edition = { el, avant: el.innerHTML };
    el.setAttribute('contenteditable', el.children.length ? 'true' : 'plaintext-only');
    el.focus();
    const r = document.createRange();
    r.selectNodeContents(el);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
    choisi = el;
    placer(choix, el);
    montrerPoignee(el);
  }, true);
  addEventListener('keydown', (e) => {
    if (!edition) return;
    if (e.key === 'Escape') { e.preventDefault(); finEdition(false); }
    else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finEdition(true); }
  }, true);
  // clic ailleurs dans la page : on valide ; la fenêtre de Rune qui prend le clavier : on attend
  addEventListener('focusout', (e) => { if (edition && e.target === edition.el && document.hasFocus()) finEdition(true); }, true);


  // --- Glisser : un élément de la page, ou un bloc venu du panneau Bifrost ---
  // Sections (enfants de <main>) et éléments de liste Bifrost restent parmi leurs voisins ;
  // tout autre élément (et les blocs) peut aller n'importe où : avant, après, ou dans un conteneur vide.
  // Glisser à la souris (pas le glisser natif du navigateur, qui emportait la sélection de texte) :
  // appuyer sur ⠿, déplacer, relâcher. Échap annule.
  let depart = null;
  let ignorerClic = false;
  poignee.querySelector('[data-a="glisser"]').addEventListener('mousedown', (e) => {
    if (e.button !== 0 || !bloc) return;
    e.preventDefault();
    e.stopPropagation();
    getSelection().removeAllRanges();
    const tous = bloc === choisi && multi.length > 1 ? choisis() : null;
    glisse = { de: bloc, tous, libre: !!tous || !bougeable(bloc), souris: true };
    depart = { x: e.clientX, y: e.clientY, bouge: false };
    fantome.textContent = tous ? `${tous.length} éléments` : libelle(bloc);
    document.documentElement.classList.add('rune-v-souris');
  }, true);
  addEventListener('mousemove', (e) => {
    if (!glisse || !glisse.souris) return;
    e.preventDefault();
    if (!depart.bouge && Math.hypot(e.clientX - depart.x, e.clientY - depart.y) < 4) return;
    depart.bouge = true;
    poignee.hidden = survol.hidden = nom.hidden = true;
    Object.assign(fantome.style, { left: `${e.clientX + 12}px`, top: `${e.clientY + 12}px`, width: '', height: '' });
    fantome.hidden = false;
    cible = viser(e.clientX, e.clientY);
    montrerCible(cible);
  }, true);
  addEventListener('mouseup', (e) => {
    if (!glisse || !glisse.souris) return;
    e.preventDefault();
    e.stopPropagation();
    // après un glisser, le navigateur envoie un clic au parent commun : il ne doit rien choisir
    if (depart.bouge) { ignorerClic = true; setTimeout(() => { ignorerClic = false; }, 0); }
    const c = depart.bouge ? viser(e.clientX, e.clientY) : null;
    const de = glisse.de;
    const tous = glisse.tous;
    finGlisse();
    if (c && tous) envoyer({ deplacer: { de: tous.map(position), ...versCible(c) } });
    else if (c && c.el !== de) envoyer({ deplacer: { de: position(de), ...versCible(c) } });
  }, true);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && glisse && glisse.souris) { e.stopPropagation(); finGlisse(); } }, true);
  // rien d'autre ne se glisse nativement dans la page (texte, liens, images) pendant le mode visuel
  addEventListener('dragstart', (e) => { if (!ui.contains(e.target)) e.preventDefault(); }, true);
  const CONTIENT = /^(DIV|SECTION|MAIN|ARTICLE|HEADER|FOOTER|NAV|ASIDE|UL|OL|LI|FORM|FIGURE|FIELDSET|TD|TH|BODY|BLOCKQUOTE|DETAILS|DL|DD)$/;
  const enLigne = (p) => { const c = getComputedStyle(p); return (/flex/.test(c.display) && !/column/.test(c.flexDirection)) || /grid/.test(c.display); };
  function autour(el, x, y) {
    const r = el.getBoundingClientRect();
    const p = el.parentElement;
    const h = !!p && p !== document.documentElement && enLigne(p) && r.width < p.getBoundingClientRect().width * 0.9;
    return { el, apres: h ? x > r.left + r.width / 2 : y > r.top + r.height / 2, h };
  }
  const distance = (r, x, y) => Math.hypot(x < r.left ? r.left - x : x > r.right ? x - r.right : 0, y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0);
  function plusProche(liste, x, y) {
    let m = null;
    for (const el of liste) { const d = distance(el.getBoundingClientRect(), x, y); if (!m || d < m.d) m = { el, d }; }
    return m && m.el;
  }
  // Parmi les voisins seulement (sections, éléments de liste).
  function viserVoisins(x, y) {
    const c = glisse && glisse.de ? freres(glisse.de) : enfants(conteneur());
    const el = plusProche(c, x, y);
    return el ? autour(el, x, y) : null;
  }
  // N'importe où : l'élément sous la souris, ou l'enfant le plus proche du conteneur visé.
  function viserLibre(x, y) {
    const de = glisse && glisse.de;
    const exclus = glisse && glisse.tous ? glisse.tous : de ? [de] : [];
    let t = document.elementsFromPoint(x, y).find((n) => n.nodeType === 1 && n.hasAttribute('data-rune') && !ui.contains(n)
      && n !== document.documentElement && !exclus.some((x2) => n === x2 || x2.contains(n)));
    if (!t || t === document.body) t = conteneur();
    // un mot en gras dans un paragraphe : on vise le paragraphe
    while (t !== conteneur() && !CONTIENT.test(t.tagName) && t.parentElement && t.parentElement.hasAttribute('data-rune')
      && !CONTIENT.test(t.parentElement.tagName) && getComputedStyle(t).display.startsWith('inline')) t = t.parentElement;
    if (CONTIENT.test(t.tagName)) {
      const r = t.getBoundingClientRect();
      const bord = Math.min(10, r.height / 4);
      // tout près du bord haut ou bas d'un conteneur : avant ou après lui
      if (t !== conteneur() && t !== document.body && t.parentElement?.hasAttribute('data-rune') && (y - r.top < bord || r.bottom - y < bord)) return autour(t, x, y);
      const k = enfants(t, de).filter((x2) => !exclus.includes(x2));
      if (!k.length) return { el: t, dedans: true };
      return autour(plusProche(k, x, y), x, y);
    }
    return autour(t, x, y);
  }
  function montrerCible(c) {
    if (!c) { ligne.hidden = dedans.hidden = true; return; }
    if (c.dedans) { ligne.hidden = true; placer(dedans, c.el); return; }
    dedans.hidden = true;
    const r = c.el.getBoundingClientRect();
    if (c.h) Object.assign(ligne.style, { left: `${(c.apres ? r.right : r.left) - 1}px`, top: `${r.top}px`, width: '3px', height: `${r.height}px` });
    else Object.assign(ligne.style, { left: `${r.left}px`, width: `${r.width}px`, top: `${(c.apres ? r.bottom : r.top) - 1}px`, height: '3px' });
    ligne.hidden = false;
  }
  const viser = (x, y) => (glisse && glisse.de && !glisse.libre ? viserVoisins(x, y) : viserLibre(x, y));
  const versCible = (c) => ({ vers: position(c.el), apres: !!c.apres, dedans: !!c.dedans });
  const finGlisse = () => {
    glisse = null; cible = null; depart = null;
    ligne.hidden = dedans.hidden = fantome.hidden = true;
    document.documentElement.classList.remove('rune-v-glisse', 'rune-v-souris');
    if (choisiVisible()) montrerPoignee(choisi);
  };

  // --- Image lâchée depuis l'Explorateur : remplace l'image visée, ou s'ajoute à l'endroit montré ---
  const avecFichier = (e) => !glisse && e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  // l'image sous la souris, même si un texte est posé dessus (photo de fond d'un bandeau)
  const imageA = (x, y) => document.elementsFromPoint(x, y).find((n) => n.tagName === 'IMG' && n.hasAttribute('data-rune') && !ui.contains(n)) || null;
  // Image de fond : avec Maj, la section (ou le bloc) sous la souris ; sans Maj, seulement une section
  // qui a déjà une image de fond (bandeau photo), qu'elle remplace.
  const FOND = /^(SECTION|HEADER|FOOTER|DIV|ARTICLE|ASIDE|NAV|FIGURE|MAIN|BODY)$/;
  function fondA(x, y, force) {
    const liste = document.elementsFromPoint(x, y).filter((n) => n.nodeType === 1 && n.hasAttribute('data-rune') && !ui.contains(n) && FOND.test(n.tagName));
    if (force) return liste[0] || null;
    return liste.find((n) => !/^(MAIN|BODY)$/.test(n.tagName) && getComputedStyle(n).backgroundImage !== 'none') || null;
  }
  // Ce que ferait une image lâchée ici : { img } remplacer, { fond } image de fond, ou { cible } ajouter.
  function viserImage(x, y, force) {
    const f = force ? fondA(x, y, true) : null;
    if (f) return { fond: f };
    const img = imageA(x, y);
    if (img) return { img };
    const g = fondA(x, y, false);
    return g ? { fond: g } : { cible: viserLibre(x, y) };
  }
  function montrerImage(v) {
    if (v.img) { montrerCible(null); montrer(v.img); nom.textContent = 'Remplacer cette image'; return; }
    if (v.fond) { montrerCible(null); montrer(v.fond); nom.textContent = 'Image de fond'; return; }
    montrer(null);
    montrerCible(v.cible);
  }
  function lacherImage(v, nomFichier, donnees, transfert) {
    if (v.img) envoyer({ image: { debut: position(v.img), nom: nomFichier, donnees } }, transfert);
    else if (v.fond) envoyer({ fond: { debut: position(v.fond), nom: nomFichier, donnees } }, transfert);
    else if (v.cible) envoyer({ imageNouvelle: { ...versCible(v.cible), nom: nomFichier, donnees } }, transfert);
  }
  addEventListener('dragover', (e) => {
    if (!avecFichier(e)) return;
    e.preventDefault(); // sinon le cadre ouvrirait le fichier à la place de la page
    e.dataTransfer.dropEffect = 'copy';
    montrerImage(viserImage(e.clientX, e.clientY, e.shiftKey));
  }, true);
  addEventListener('drop', async (e) => {
    if (!avecFichier(e)) return;
    e.preventDefault();
    e.stopPropagation();
    montrer(null);
    montrerCible(null);
    const v = viserImage(e.clientX, e.clientY, e.shiftKey);
    const f = e.dataTransfer.files[0];
    if (!f) return;
    if (!/^image\//.test(f.type) || f.size > 20 * 1024 * 1024) return envoyer({ refus: 'Lâche une image (20 Mo au plus).' });
    const donnees = await f.arrayBuffer();
    lacherImage(v, f.name, donnees, [donnees]);
  }, true);

  addEventListener('dragover', (e) => {
    if (!glisse) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = glisse.de ? 'move' : 'copy';
    cible = viser(e.clientX, e.clientY);
    montrerCible(cible);
  }, true);
  addEventListener('dragenter', (e) => { if (glisse) e.preventDefault(); }, true);
  addEventListener('drop', (e) => {
    if (!glisse) return;
    e.preventDefault();
    e.stopPropagation();
    const c = cible || viser(e.clientX, e.clientY);
    if (c && glisse.de && c.el !== glisse.de) envoyer({ deplacer: { de: position(glisse.de), ...versCible(c) } });
    else if (c && glisse.bloc) envoyer({ deposer: { bloc: glisse.bloc, ...versCible(c) } });
    else if (!c && glisse.bloc) envoyer({ deposer: { bloc: glisse.bloc, vers: null, apres: true } });
    finGlisse();
  }, true);
  addEventListener('dragend', finGlisse, true);

  // Aperçu du bloc glissé depuis Rune : le vrai bloc, transparent, posé à l'endroit visé.
  // Il est retiré avant chaque calcul de la cible, pour que la page ne vise jamais d'après lui.
  let apercu = null; // { el, feuille }
  function retirerApercu() { if (apercu && apercu.el.parentNode) apercu.el.remove(); }
  function finApercu() { retirerApercu(); if (apercu && apercu.feuille) apercu.feuille.remove(); apercu = null; }
  function poserApercu(c) {
    retirerApercu();
    if (!apercu || !c) return;
    if (c.dedans) c.el.appendChild(apercu.el);
    else c.el.parentNode.insertBefore(apercu.el, c.apres ? c.el.nextSibling : c.el);
  }
  function preparerApercu(a) {
    finApercu();
    if (!a || !a.html) return;
    const el = document.createElement('div');
    el.className = 'rune-v-bloc';
    el.setAttribute('data-rune-ui', '');
    el.innerHTML = String(a.html);
    // la feuille des blocs, si la page ne l'a pas encore
    let feuille = null;
    if (a.css && !document.querySelector('link[href*="bifrost-blocs.css"]')) {
      feuille = document.createElement('style');
      feuille.setAttribute('data-rune-ui', '');
      feuille.textContent = String(a.css);
      document.head.appendChild(feuille);
    }
    apercu = { el, feuille };
  }

  // CSS essayé depuis l'inspecteur de Rune (rien n'est écrit tant qu'on n'enregistre pas)
  const essai = document.createElement('style');
  essai.setAttribute('data-rune-ui', '');
  const poserEssai = (t) => { essai.textContent = t; if (t && !essai.isConnected) document.documentElement.appendChild(essai); if (choisiVisible()) { suivre(); decrire(choisi); } };

  envoyer({ pret: true });
  addEventListener('message', (e) => {
    if (e.source !== parent || !e.data || typeof e.data !== 'object') return;
    if ('runeApercuBloc' in e.data) preparerApercu(e.data.runeApercuBloc);
    if ('runeSurvolForce' in e.data) { survolForce = !!e.data.runeSurvolForce; marquerSurvol(); if (choisiVisible()) decrire(choisi); }
    if ('runeEssai' in e.data) poserEssai(String(e.data.runeEssai || ''));
    // glisser venu de Rune (bloc du panneau Bifrost, image de l'Explorateur) : Rune donne la
    // position de la souris, la page montre où ça tombe, puis dit à Rune quoi faire au lâcher
    if ('runeViser' in e.data) {
      const v = e.data.runeViser;
      retirerApercu();
      if (!v) { montrer(null); montrerCible(null); return; }
      if (v.quoi === 'fichier') { montrerImage(viserImage(v.x, v.y, !!v.fond)); return; }
      montrer(null);
      const c = viserLibre(v.x, v.y);
      if (apercu) { montrerCible(null); poserApercu(c); } else montrerCible(c);
    }
    if (e.data.runeDeposer) {
      const d = e.data.runeDeposer;
      finApercu();
      montrerCible(null);
      const c = viserLibre(d.x, d.y);
      envoyer({ deposer: c ? { bloc: String(d.bloc), ...versCible(c) } : { bloc: String(d.bloc), vers: null, apres: true } });
    }
    if (e.data.runeImage) {
      const d = e.data.runeImage;
      montrer(null);
      montrerCible(null);
      lacherImage(viserImage(d.x, d.y, !!d.fond), d.nom, d.donnees);
    }
    // survol d'une ligne de l'arbre de la page, dans l'inspecteur
    if ('runeSurvol' in e.data) {
      const el = e.data.runeSurvol === null ? null : document.querySelector(`[data-rune="${Number(e.data.runeSurvol)}"]`);
      montrer(el && visible(el) ? el : null);
    }
    // Rune a sélectionné un autre élément (code, arbre, inspecteur) : on le montre dans la page
    if ('runeMontrer' in e.data && !edition) {
      const el = document.querySelector(`[data-rune="${Number(e.data.runeMontrer)}"]`);
      if (el === choisi && !choix.hidden) return;
      if (el && visible(el)) { choisirEl(el, false); el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } else choisirEl(null);
    }
  });
}

// Le script à ajouter à une page servie : la fonction ci-dessus, lancée avec le chemin du fichier.
function scriptVisuel(fichier) {
  const arg = JSON.stringify(fichier).replace(/</g, '\\u003c');
  return `<script>/* Rune : mode visuel de l'aperçu (ajouté par l'aperçu, absent de ton fichier) */\n(${pageVisuelle.toString()})(${arg});</script>`;
}

module.exports = { scriptVisuel };
