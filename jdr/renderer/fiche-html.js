// Völva : la fiche des joueurs en HTML. Le MJ écrit la mise en page (HTML + CSS) dans le modèle de fiche,
// chaque joueur peut ajouter son propre CSS. Tout passe par un nettoyage : pas de script, pas d'adresse
// extérieure, pas d'attribut inconnu. La fiche est montée dans un shadow DOM : son CSS ne déborde pas.
//
// Dans le HTML :
//   {{nom}}, {{classe}}, {{niveau}}, {{pv}}, {{pv_max}}, {{ca}}, {{vitesse}}, {{for}}, {{mod_for}}… et tout champ du modèle ({{cle}})
//   <div data-bloc="pv|caracs|macros|jets|champs|calculees|etats|notes|portrait"></div> : les blocs tout faits de Völva
//   <button data-jet="1d20 + @mod_dex">Discrétion</button> : un jet (le texte du bouton lui donne son nom)
//   <button data-macro="Attaque">…</button> : une action du joueur, par son nom
//   <input data-champ="or"> : un champ du modèle, modifiable si le joueur en a le droit
//   <img src="media:portrait.png"> : une image de la bibliothèque (que le joueur a le droit de voir)
// Besoin de : base.js (el, ico), formules.js (Formules.joli).

const FicheHtml = (() => {
  const BALISES = new Set(['div', 'span', 'p', 'b', 'i', 'u', 's', 'strong', 'em', 'small', 'mark', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption', 'section', 'header', 'footer', 'article', 'aside', 'main', 'nav',
    'figure', 'figcaption', 'blockquote', 'details', 'summary', 'label', 'button', 'input', 'img', 'progress', 'meter', 'abbr', 'sub', 'sup', 'code', 'pre', 'kbd']);
  const ATTRIBUTS = new Set(['class', 'title', 'colspan', 'rowspan', 'data-bloc', 'data-jet', 'data-macro', 'data-champ', 'placeholder', 'open', 'alt', 'value', 'max', 'min', 'low', 'high', 'optimum', 'style', 'src', 'type']);
  const TYPES_INPUT = new Set(['text', 'number', 'checkbox']);
  const BLOCS = ['portrait', 'pv', 'caracs', 'etats', 'macros', 'jets', 'champs', 'calculees', 'inventaire', 'capacites', 'notes'];

  // --- Le CSS : rien qui aille chercher dehors ---
  function nettoyerCss(css) {
    return String(css || '').slice(0, 40000)
      .replace(/<\/?\s*style/gi, '')
      .replace(/@import[^;]*;?/gi, '')
      .replace(/@font-face\s*{[^}]*}/gi, '')
      .replace(/\b(url|image-set|src)\s*\(/gi, 'x-bloque(')
      .replace(/expression\s*\(|javascript\s*:|-moz-binding|behavior\s*:/gi, 'x-bloque');
  }

  // --- Le HTML : reconstruit balise par balise, seulement ce qui est permis ---
  function nettoyerHtml(html, urlMedia = null) {
    const doc = new DOMParser().parseFromString(`<body>${String(html || '').slice(0, 80000)}</body>`, 'text/html');
    const sortie = document.createDocumentFragment();
    const copier = (src, dest) => {
      for (const n of src.childNodes) {
        if (n.nodeType === 3) { dest.append(document.createTextNode(n.textContent)); continue; }
        if (n.nodeType !== 1) continue;
        const tag = n.tagName.toLowerCase();
        if (!BALISES.has(tag)) { if (!['script', 'style', 'iframe', 'object', 'embed', 'template', 'svg', 'math', 'link', 'meta', 'base', 'form', 'frame', 'frameset', 'noscript'].includes(tag)) copier(n, dest); continue; }
        const e = document.createElement(tag);
        for (const a of n.attributes) {
          const nom = a.name.toLowerCase();
          if (!ATTRIBUTS.has(nom)) continue;
          let v = a.value.slice(0, 2000);
          if (nom === 'src') {
            if (tag !== 'img' || !urlMedia || !/^media:/.test(v)) continue;
            v = urlMedia(v.slice(6));
          } else if (nom === 'style') v = nettoyerCss(v).replace(/[{}]/g, '');
          else if (nom === 'type') { if (tag !== 'input' || !TYPES_INPUT.has(v.toLowerCase())) continue; }
          e.setAttribute(nom, v);
        }
        if (tag === 'button') e.setAttribute('type', 'button');
        copier(n, e);
        dest.append(e);
      }
    };
    copier(doc.body, sortie);
    return sortie;
  }

  // --- Les valeurs à mettre dans {{…}} ---
  function valeurs(f) {
    const v = { nom: f.nom, classe: f.classe, niveau: f.niveau, pv: f.pv, pv_max: f.pv_max, ca: f.ca, vitesse: f.vitesse, resume: f.resume || '' };
    for (const c of f.calculees || []) v[c.cle] = c.valeur;
    for (const c of f.caracs || []) { v[c.cle] = c.valeur; v[`mod_${c.cle}`] = c.mod === null || c.mod === undefined ? '' : (c.mod >= 0 ? `+${c.mod}` : String(c.mod)); }
    for (const c of f.champs || []) { v[c.cle] = c.type === 'case' ? (Number(c.valeur) ? 'oui' : 'non') : c.valeur; if (c.max !== null && c.max !== undefined) v[`${c.cle}_max`] = c.max; }
    return v;
  }
  const remplir = (texte, v) => texte.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (m, k) => (v[k] === undefined || v[k] === null ? '' : String(v[k])));

  // Les blocs tout faits de Völva (le look de la page des joueurs), que la mise en page du MJ place où elle veut.
  // agir : { jet(nom, formule), macro(nomOuId), champ(cle, valeur) }
  function blocs(f, agir, urlMedia) {
    const champs = () => {
      const l = f.champs.map((c) => {
        let ctrl;
        if (c.type === 'calcul' || c.modif !== 'joueur') ctrl = el('b', {}, c.type === 'case' ? (Number(c.valeur) ? 'oui' : 'non') : `${Formules.joli(Number(c.valeur) || 0)}${c.max !== null ? ` / ${c.max}` : ''}`);
        else if (c.type === 'case') { ctrl = el('input', { type: 'checkbox', checked: Number(c.valeur) === 1 }); ctrl.addEventListener('change', () => agir.champ(c.cle, ctrl.checked ? 1 : 0)); }
        else if (c.type === 'texte') { ctrl = el('input', { type: 'text', value: c.valeur ?? '' }); ctrl.addEventListener('change', () => agir.champ(c.cle, ctrl.value)); }
        else { ctrl = el('input', { type: 'number', value: Number(c.valeur) || 0 }); ctrl.addEventListener('change', () => agir.champ(c.cle, Number(ctrl.value))); if (c.max !== null) ctrl = el('span', { className: 'jauge' }, ctrl, el('span', {}, `/ ${c.max}`)); }
        return el('label', { className: `champ${c.type === 'case' && c.modif === 'joueur' ? ' case' : ''}` }, el('span', { className: 'champ-nom' }, c.nom), ctrl);
      });
      return l.length ? el('div', {}, el('div', { className: 'sous-titre' }, 'Ma fiche'), ...l) : null;
    };
    return {
      portrait: () => (f.image ? el('img', { className: 'portrait', src: urlMedia(f.image), alt: '' }) : el('span', { className: 'pastille grande' }, (f.nom || '?')[0])),
      pv: () => el('div', { className: 'pv-joueur' },
        el('button', { className: 'icon-button', title: '−1 PV', onclick: () => agir.champ('pv', (f.pv || 0) - 1) }, ico('remove')),
        el('div', {}, el('small', {}, 'PV'), el('b', {}, `${f.pv} / ${f.pv_max}`)),
        el('button', { className: 'icon-button', title: '+1 PV', onclick: () => agir.champ('pv', Math.min(f.pv_max, (f.pv || 0) + 1)) }, ico('add'))),
      etats: () => (f.etats.length ? el('div', { className: 'puces' }, ...f.etats.map((e) => el('span', { className: 'puce on' }, e))) : null),
      caracs: () => el('div', { className: 'caracs' }, ...f.caracs.map((c) => el('button', { className: 'carac', title: `Test de ${c.nom}`, onclick: () => agir.jet(`Test de ${c.nom}`, `1d20 + @mod_${c.cle}`) }, el('span', {}, c.court), el('b', {}, String(c.valeur)), el('small', {}, c.mod === null || c.mod === undefined ? '' : (c.mod >= 0 ? `+${c.mod}` : String(c.mod)))))),
      macros: () => (f.macros.length ? el('div', { className: 'boutons-macros' }, ...f.macros.map((m) => el('button', { className: `button${m.perso ? ' primary' : ''}`, onclick: () => agir.macro(m.id) }, ico(m.icone), m.nom))) : null),
      jets: () => (f.jets.length ? el('div', { className: 'boutons-macros' }, ...f.jets.map((j) => el('button', { className: 'button small', onclick: () => agir.jet(j.nom, j.formule) }, ico('symbol-event'), j.nom))) : null),
      champs,
      calculees: () => (f.calculees.length ? el('details', { className: 'replie' }, el('summary', {}, 'Valeurs calculées'), el('div', { className: 'calculees' }, ...f.calculees.map((c) => el('div', { className: 'valeur' }, el('span', {}, c.nom), el('b', {}, Formules.joli(c.valeur)))))) : null),
      notes: () => (f.notes ? el('div', { className: 'notes-fiche' }, f.notes) : null),
      inventaire: () => {
        const l = f.inventaire || [];
        if (!l.length && !f.or) return null;
        return el('div', { className: 'inventaire' },
          ...l.map((x) => {
            const eq = el('input', { type: 'checkbox', checked: x.equipe, title: 'Équipé' });
            eq.addEventListener('change', () => agir.equiper?.(x.i, eq.checked));
            return el('div', { className: `ligne-inv${x.equipe ? ' equipe' : ''}`, title: x.resume || '' }, eq, el('span', { className: 'nom' }, x.nom),
              x.quantite !== 1 ? el('small', {}, `×${x.quantite}`) : '',
              x.jet ? el('button', { className: 'icon-button', title: `Lancer ${x.jet}`, onclick: () => agir.jet(x.nom, x.jet) }, ico('symbol-event')) : '');
          }),
          f.or ? el('div', { className: 'or' }, `${f.or} po`) : '');
      },
      capacites: () => {
        const l = f.capacites || [];
        if (!l.length) return null;
        return el('div', { className: 'capacites' }, ...l.map((x) => el('div', { className: 'ligne-cap' },
          el('span', { className: 'nom' }, x.nom),
          x.max ? el('small', { className: x.restant ? '' : 'epuise' }, `${x.restant}/${x.max}`) : '',
          x.jet ? el('button', { className: 'button small', disabled: Boolean(x.max && !x.restant), title: x.jet, onclick: () => agir.capacite?.(x.i, true) }, ico('symbol-event'), 'Lancer')
            : x.max ? el('button', { className: 'button small', disabled: !x.restant, onclick: () => agir.capacite?.(x.i, false) }, 'Utiliser') : '')));
      },
    };
  }

  // monter(hote, { html, css, cssJoueur, fiche, blocs: { nom: () => Node }, agir: { jet, macro, champ }, urlMedia, feuilles })
  function monter(hote, o) {
    const racine = hote.shadowRoot || hote.attachShadow({ mode: 'open' });
    const v = valeurs(o.fiche);
    const page = el('div', { className: 'fiche-perso' });
    page.append(nettoyerHtml(o.html || HTML_DEFAUT, o.urlMedia));
    // Le texte : {{…}}
    const marche = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
    for (let n = marche.nextNode(); n; n = marche.nextNode()) if (n.textContent.includes('{{')) n.textContent = remplir(n.textContent, v);
    for (const e of page.querySelectorAll('[title], [alt], [value], [placeholder]')) for (const a of ['title', 'alt', 'value', 'placeholder']) if (e.hasAttribute(a)) e.setAttribute(a, remplir(e.getAttribute(a), v));
    // Les blocs de Völva
    for (const e of page.querySelectorAll('[data-bloc]')) {
      const b = o.blocs?.[e.dataset.bloc]?.();
      e.replaceChildren(...(b ? [b] : []));
      e.classList.add(`bloc-${e.dataset.bloc}`);
      if (!b) e.classList.add('vide');
    }
    for (const e of page.querySelectorAll('[data-jet]')) e.addEventListener('click', () => o.agir?.jet?.(e.title || e.textContent.trim() || 'Jet', e.dataset.jet));
    for (const e of page.querySelectorAll('[data-macro]')) e.addEventListener('click', () => o.agir?.macro?.(e.dataset.macro));
    for (const e of page.querySelectorAll('input[data-champ]')) {
      const c = (o.fiche.champs || []).find((x) => x.cle === e.dataset.champ);
      if (!c) { e.disabled = true; continue; }
      if (c.type === 'case') { e.type = 'checkbox'; e.checked = Number(c.valeur) === 1; } else { e.type = c.type === 'texte' ? 'text' : 'number'; e.value = c.valeur ?? ''; }
      if (c.modif !== 'joueur' || c.type === 'calcul') { e.disabled = true; continue; }
      e.addEventListener('change', () => o.agir?.champ?.(c.cle, c.type === 'case' ? (e.checked ? 1 : 0) : c.type === 'texte' ? e.value : Number(e.value)));
    }
    // Les feuilles de style de la page d'abord (le look de Völva), puis celle du MJ, puis celle du joueur.
    // Völva 0.9.2 : les feuilles déjà chargées ne sont jamais retirées du document (un <link> retiré puis remis
    // se recharge, et la fiche clignote sans style) : seuls le style du MJ, celui du joueur et la fiche changent.
    const deja = [...racine.children].filter((n) => n.tagName === 'LINK');
    const memes = deja.length === (o.feuilles || []).length && deja.every((l, i) => l.getAttribute('href') === o.feuilles[i]);
    const styles = [el('style', {}, `:host { display: block; } ${nettoyerCss(o.css ?? CSS_DEFAUT)}`), el('style', {}, nettoyerCss(o.cssJoueur || '')), page];
    if (memes) {
      for (const n of [...racine.childNodes]) if (!deja.includes(n)) n.remove();
      racine.append(...styles);
    } else racine.replaceChildren(...(o.feuilles || []).map((href) => el('link', { rel: 'stylesheet', href })), ...styles);
    return page;
  }

  const HTML_DEFAUT = `<header class="tete">
  <div data-bloc="portrait"></div>
  <div class="identite"><h2>{{nom}}</h2><small>{{classe}} · niveau {{niveau}}</small></div>
</header>
<div data-bloc="pv"></div>
<div class="valeurs"><span>CA <b>{{ca}}</b></span><span>Vitesse <b>{{vitesse}} m</b></span></div>
<div data-bloc="etats"></div>
<div data-bloc="caracs"></div>
<h4>Mes actions</h4>
<div data-bloc="macros"></div>
<h4>Jets</h4>
<div data-bloc="jets"></div>
<div data-bloc="champs"></div>
<h4>Sorts et aptitudes</h4>
<div data-bloc="capacites"></div>
<h4>Inventaire</h4>
<div data-bloc="inventaire"></div>
<div data-bloc="calculees"></div>
<div data-bloc="notes"></div>`;

  const CSS_DEFAUT = `/* La fiche des joueurs. Les couleurs de Völva sont dans les variables --accent, --text, --muted, --plate. */
.fiche-perso { display: flex; flex-direction: column; gap: 8px; padding: 10px; font-size: 13px; }
.tete { display: flex; align-items: center; gap: 10px; }
.portrait { width: 52px; height: 52px; border-radius: 12px; object-fit: cover; display: block; }
.identite h2 { margin: 0; font-size: 17px; color: var(--text-strong); }
.identite small { color: var(--muted); }
.valeurs { display: flex; gap: 6px; }
.valeurs span { padding: 3px 8px; border-radius: 6px; background: rgba(255,255,255,.06); }
.ligne-inv, .ligne-cap { display: flex; align-items: center; gap: 6px; padding: 3px 6px; border-radius: 6px; background: rgba(255,255,255,.04); margin-bottom: 3px; }
.ligne-inv.equipe { box-shadow: inset 2px 0 0 var(--accent); }
.ligne-inv .nom, .ligne-cap .nom { flex: 1; min-width: 0; }
.ligne-inv input { width: auto; margin: 0; }
.ligne-cap small.epuise { color: var(--muted); text-decoration: line-through; }
.inventaire .or { color: var(--muted); font-size: 12px; padding: 2px 6px; }
h4 { margin: 6px 0 0; color: var(--muted); font-size: 11px; letter-spacing: .06em; text-transform: uppercase; }
h4:has(+ .vide) { display: none; }
`;

  return { nettoyerHtml, nettoyerCss, valeurs, remplir, monter, blocs, BLOCS, HTML_DEFAUT, CSS_DEFAUT };
})();
if (typeof module !== 'undefined') module.exports = FicheHtml;
