// Panneau « Inspecteur » (icône pinceau de la barre de gauche) : régler l'élément choisi dans
// l'aperçu (mode visuel, loupe) sans écrire le code à la main.
// - Élément : balise, chemin des parents (clic = choisir), Parent, Dupliquer, Supprimer.
// - Propriétés : id, classes, title ; lien (href, nouvel onglet) ; image (texte alternatif).
// - Style : marges, espacements, taille, texte, couleurs, coins, affichage, pour un appareil
//   (ordinateur, tablette, téléphone). Chaque changement s'essaie tout de suite dans l'aperçu ;
//   « Enregistrer » écrit une règle par classe dans la feuille du site (visuel-css.js), jamais de
//   style="" dans la page. Sans classe, Rune en ajoute une (nom proposé).
// - Au survol : le même style pour la règle .classe:hover (essayé sur l'élément choisi dans l'aperçu).
// - Enregistrer comme bloc : l'élément rejoint « Mes blocs » de Bifrost. Plusieurs éléments choisis
//   (Maj+clic) : dupliquer ou supprimer d'un coup.
// - Structure : l'arbre de la page ; clic = choisir, glisser = déplacer (avant, après, dedans).
// Tout passe par le code : Ctrl+Z annule (dans l'onglet de la page ou de la feuille).

const inspecteurPanel = (() => {
  const view = $('#inspecteur');
  const body = $('#inspecteur-body');
  const bouton = document.querySelector('#activitybar [data-view="inspecteur"]');
  const esc = (s) => escapeHtml(String(s ?? ''));
  // petites icônes d'alignement (les codicons n'en ont pas) : quatre lignes de texte
  const LIGNES = { left: [[2, 14], [2, 10], [2, 14], [2, 8]], center: [[3, 13], [5, 11], [3, 13], [6, 10]], right: [[2, 14], [6, 14], [2, 14], [8, 14]], justify: [[2, 14], [2, 14], [2, 14], [2, 14]] };
  const iconeAlign = (v) => `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">${LIGNES[v].map(([a, b], i) => `<line x1="${a}" x2="${b}" y1="${3 + i * 3.4}" y2="${3 + i * 3.4}" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>`).join('')}</svg>`;

  let choisi = null;      // { fichier, debut, tag }
  let styles = null;      // dernier état envoyé par la page : { debut, calcul, variables, largeur }
  let appareil = 'ordinateur';
  let appareilAuto = true; // suit les boutons tablette / téléphone de l'aperçu tant qu'on ne choisit pas soi-même
  let selecteur = null;   // « .titre », « #contact »
  let etatStyle = 'normal'; // « normal » ou « survol » (règle .titre:hover)
  let multi = null;       // sélection multiple de l'aperçu : { fichier, debuts } (2 éléments ou plus)
  let formBloc = false;   // le petit formulaire « Enregistrer comme bloc » est ouvert
  let essais = {};        // { appareil: { selecteur: { prop: valeur } } } pas encore enregistrés
  let feuille = null;     // { chemin, href, texte } : la feuille du site où écrire
  let annulation = null;  // { chemin, avant } : dernier enregistrement d'une feuille fermée
  let ouvertParVisuel = false;
  let glisseArbre = null; // position de l'élément glissé dans l'arbre
  const ouverts = new Set(JSON.parse(localStorage.getItem('rune.inspecteur.sections') || '["element","proprietes","style","structure"]'));
  const deplies = new Set(); // nœuds de l'arbre ouverts ou fermés à la main (« tag@chemin »)
  const replies = new Set();

  const APPAREILS = [['ordinateur', 'Ordinateur', 'device-desktop'], ['tablette', 'Tablette', 'browser'], ['telephone', 'Téléphone', 'device-mobile']];
  // l'aperçu est souvent étroit à côté du code : c'est le bouton tablette / téléphone qui compte, pas sa largeur
  const appareilDeLApercu = () => { const p = $('#preview-panel').classList; return p.contains('mobile') ? 'telephone' : p.contains('tablette') ? 'tablette' : 'ordinateur'; };

  // --- Où on en est ---

  const sep = () => (state.root && state.root.includes('\\') ? '\\' : '/');
  const versSite = (p) => p.slice(state.root.length + 1).split(sep()).join('/');
  const depuisSite = (p) => state.root + sep() + p.split('/').join(sep());
  const pageActive = () => {
    const f = state.activeGroup?.active?.file;
    if (f && /\.html?$/i.test(f.path) && !f.kind) return f;
    const p = visuelPanel.pageAffichee;
    return p ? state.files.get(p) || null : null;
  };
  function element() {
    if (!choisi) return null;
    const file = state.files.get(choisi.fichier);
    if (!file || file.kind || file.model.isDisposed()) return null;
    const texte = file.model.getValue();
    const e = VisuelTexte.trouver(texte, choisi.debut, choisi.tag);
    return e ? { file, e, texte } : null;
  }

  // La feuille du site liée à la page (la dernière qui n'est pas celle des sections Bifrost).
  async function lireFeuille(texte, page) {
    const href = VisuelCss.feuilleDuSite(texte);
    if (!href) return { chemin: null, href: null, texte: '' };
    const site = href.startsWith('/') ? VisuelTexte.normaliser(href) : VisuelTexte.normaliser(`${VisuelTexte.dossierDe(versSite(page))}/${href}`);
    if (site === null) return { chemin: null, href: null, texte: '' };
    const chemin = depuisSite(site);
    const ouvert = state.files.get(chemin);
    if (ouvert && !ouvert.kind) return { chemin, href, texte: ouvert.model.getValue() };
    try { return { chemin, href, texte: await window.atelier.readFile(chemin) }; } catch { return { chemin, href, texte: '', absente: true }; }
  }

  const nbEssais = () => Object.values(essais).reduce((n, s) => n + Object.values(s).reduce((m, p) => m + Object.keys(p).length, 0), 0);
  const envoyerEssais = () => previewPanel.envoyer({ runeEssai: VisuelCss.texteEssai(essais) });

  // --- Affichage ---

  function section(id, titre, contenu, compte) {
    const ouvert = ouverts.has(id);
    return `<div class="bf-section${ouvert ? ' ouverte' : ''}" data-in-section="${id}">
      <button class="bf-entete"><i class="codicon codicon-chevron-${ouvert ? 'down' : 'right'}"></i>${titre}${compte ? `<span class="count">${compte}</span>` : ''}</button>
      ${ouvert ? `<div class="bf-contenu">${contenu()}</div>` : ''}</div>`;
  }

  const libelle = (e) => {
    let t = e.tag;
    if (e.attrs.id) t += `#${e.attrs.id}`;
    else if (e.attrs.class) t += `.${String(e.attrs.class).split(/\s+/).filter(Boolean).slice(0, 2).join('.')}`;
    return t;
  };

  function sectionMulti() {
    return `<p class="in-multi"><i class="codicon codicon-layers"></i><strong>${multi.debuts.length} éléments choisis</strong> (Maj+clic dans l'aperçu pour en ajouter ou en retirer)</p>
      <div class="bf-actions-choix"><button class="secondary-button" data-action="dupliquer-tous"><i class="codicon codicon-copy"></i>Dupliquer</button>
      <button class="secondary-button" data-action="supprimer-tous"><i class="codicon codicon-trash"></i>Supprimer</button></div>
      <p class="hint">La poignée ⠿ les déplace ensemble ; Ctrl+C / Ctrl+X dans l'aperçu les copie ou les coupe.</p>`;
  }

  function sectionElement(c) {
    const { e, texte } = c;
    const parents = VisuelTexte.ancetres(texte, e.debut).filter((x) => x.tag !== 'html').slice(0, 4).reverse();
    let h = '<div class="in-chemin">';
    h += parents.map((p) => `<button class="in-miette" data-choisir="${p.debut}" title="Choisir cet élément">${esc(libelle(p))}</button><i class="codicon codicon-chevron-right"></i>`).join('');
    h += `<span class="in-miette actif" data-reveler title="Voir dans le code">${esc(libelle(e))}</span></div>`;
    const flags = Object.entries(e.attrs).filter(([n]) => n.startsWith('data-bf'));
    if (flags.length) h += `<div class="bf-ligne bf-sous"><i class="codicon codicon-tag"></i><span>${flags.map(([n, v]) => esc(v === '' || v === true ? n : `${n}=${v}`)).join(' · ')}</span><button class="icon-button" data-bifrost title="Flags dans le panneau Bifrost"><i class="codicon codicon-globe"></i></button></div>`;
    const racine = /^(html|head|body)$/.test(e.tag);
    h += `<div class="bf-actions-choix">
      ${parents.length ? `<button class="secondary-button" data-action="parent"><i class="codicon codicon-arrow-up"></i>Parent</button>` : ''}
      ${racine ? '' : `<button class="secondary-button" data-action="dupliquer" title="Ctrl+D dans la page"><i class="codicon codicon-copy"></i>Dupliquer</button>
      <button class="secondary-button" data-action="supprimer" title="Suppr dans la page"><i class="codicon codicon-trash"></i>Supprimer</button>`}</div>`;
    // « Mes blocs » de Bifrost : la section devient un bloc réutilisable sur tous les sites
    if (!racine && e.fermante !== null && bifrostPanel.connecte) {
      h += formBloc
        ? `<div class="in-form-bloc"><input class="bf-saisie" id="in-bloc-nom" placeholder="Nom du bloc (ex. Bandeau photo)" maxlength="60" spellcheck="false">
          <input class="bf-saisie" id="in-bloc-desc" placeholder="Description (facultatif)" maxlength="160" spellcheck="false">
          <select class="bf-saisie" id="in-bloc-cat" title="Catégorie dans la bibliothèque">${bifrostPanel.categories.map(([id, l]) => `<option value="${id}"${id === (/^(header)$/.test(e.tag) ? 'entete' : e.tag === 'footer' ? 'pied' : 'contenu') ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>
          <div class="bf-boutons"><button class="secondary-button" data-action="bloc-annuler">Annuler</button><button class="primary-button" data-action="bloc-ok"><i class="codicon codicon-star-empty"></i>Enregistrer</button></div></div>`
        : `<div class="bf-boutons in-large"><button class="secondary-button" data-action="bloc-form" title="Ajoute cet élément à « Mes blocs » (panneau Bifrost), pour le réutiliser sur tous tes sites"><i class="codicon codicon-star-empty"></i>Enregistrer comme bloc</button></div>`;
    }
    return h;
  }

  const champ = (attr, label, valeur, aide = '') => `<label class="in-champ"><span>${label}</span><input class="bf-saisie" data-attr="${attr}" value="${esc(valeur ?? '')}" spellcheck="false"${aide ? ` placeholder="${esc(aide)}"` : ''}></label>`;

  function sectionProprietes(c) {
    const { e } = c;
    const a = e.attrs;
    const v = (n) => (typeof a[n] === 'string' ? a[n] : '');
    let h = '<div class="in-grille">';
    if (e.tag === 'a') {
      h += champ('href', 'Lien', v('href'), 'page.html, https://…, #section');
      h += `<label class="in-case"><input type="checkbox" data-nouvel-onglet${a.target === '_blank' ? ' checked' : ''}>Ouvrir dans un nouvel onglet</label>`;
    }
    if (e.tag === 'img') {
      h += champ('alt', 'Texte alternatif', v('alt'), 'Ce que montre l\'image (lu aux malvoyants, Google)');
      h += `<p class="hint">Image : ${esc(v('src') || '(sans src)')}. Lâche une image de l'Explorateur dessus dans l'aperçu pour la remplacer.</p>`;
    }
    h += champ('id', 'Identifiant (id)', v('id'), 'pour un lien #ancre');
    h += champ('class', 'Classes', v('class'), 'séparées par des espaces');
    h += champ('title', 'Info-bulle (title)', v('title'));
    return `${h}</div><p class="hint">Entrée pour valider. Ctrl+Z dans la page annule.</p>`;
  }

  // Les réglages de style : [groupe, [[propriété, libellé, type, options]]]
  const GRAISSES = [['', '—'], ['300', 'Fin'], ['400', 'Normal'], ['500', 'Moyen'], ['600', 'Demi-gras'], ['700', 'Gras'], ['800', 'Très gras']];
  const AFFICHAGES = [['', '—'], ['block', 'Bloc'], ['flex', 'Ligne (flex)'], ['grid', 'Grille'], ['inline-block', 'En ligne'], ['none', 'Masqué']];
  const COTES = [['top', 'haut'], ['right', 'droite'], ['bottom', 'bas'], ['left', 'gauche']];

  function valeur(css, prop) {
    const essai = essais[appareil]?.[sel()]?.[prop];
    if (essai !== undefined) return essai;
    return css[prop] ?? '';
  }
  const calcule = (prop) => (styles && choisi && styles.debut === choisi.debut ? styles.calcul?.[prop] || '' : '');
  const modifie = (prop) => essais[appareil]?.[sel()]?.[prop] !== undefined;
  // le sélecteur où s'écrit le style : la classe choisie, avec :hover pour « Au survol »
  function sel() { return selecteur && etatStyle === 'survol' ? `${selecteur}:hover` : selecteur; }

  function saisie(css, prop, label, attrs = '') {
    return `<label class="in-champ${modifie(prop) ? ' modifie' : ''}"><span>${label}</span><input class="bf-saisie" data-prop="${prop}" value="${esc(valeur(css, prop))}" placeholder="${esc(calcule(prop))}" spellcheck="false" ${attrs}></label>`;
  }
  function choix(css, prop, label, options) {
    const v = valeur(css, prop);
    const autre = v && !options.some(([x]) => x === v) ? `<option value="${esc(v)}" selected>${esc(v)}</option>` : '';
    return `<label class="in-champ${modifie(prop) ? ' modifie' : ''}"><span>${label}</span><select class="bf-saisie${v ? '' : ' in-vide'}" data-prop="${prop}">${options.map(([x, l]) => `<option value="${x}"${x === v ? ' selected' : ''}>${!x ? esc(options.find(([y]) => y && y === calcule(prop))?.[1] || calcule(prop) || l) : l}</option>`).join('')}${autre}</select></label>`;
  }
  // rgb(…) calculé → #rrggbb pour le sélecteur de couleur
  function hex(c) {
    const m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(c || '');
    if (m) return `#${[m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('')}`;
    return /^#[0-9a-f]{6}$/i.test(c || '') ? c : '#000000';
  }
  function couleur(css, prop, label) {
    const v = valeur(css, prop);
    const ref = /^#[0-9a-f]{6}$/i.test(v) ? v : hex(calcule(prop));
    return `<label class="in-champ in-couleur${modifie(prop) ? ' modifie' : ''}"><span>${label}</span><span class="in-ligne"><input type="color" data-couleur="${prop}" value="${ref}" title="Choisir une couleur"><input class="bf-saisie" data-prop="${prop}" value="${esc(v)}" placeholder="${esc(calcule(prop))}" list="in-variables" spellcheck="false"></span></label>`;
  }
  function cotes(css, base, label) {
    return `<div class="in-cotes"><span>${label}</span>${COTES.map(([c, l]) => `<input class="bf-saisie${modifie(`${base}-${c}`) ? ' modifie' : ''}" data-prop="${base}-${c}" value="${esc(valeur(css, `${base}-${c}`))}" placeholder="${esc(calcule(`${base}-${c}`))}" title="${label} en ${l}" spellcheck="false">`).join('')}</div>`;
  }

  function selecteursDe(e) {
    const res = String(e.attrs.class || '').split(/\s+/).filter(Boolean).map((x) => `.${x}`);
    if (e.attrs.id) res.push(`#${e.attrs.id}`);
    return res;
  }

  function sectionStyle(c) {
    const { e } = c;
    const sels = selecteursDe(e);
    if (!selecteur || !sels.includes(selecteur)) selecteur = sels.find((s) => s.startsWith('.') && !/^\.bf-/.test(s)) || sels[0] || null;
    let h = `<div class="in-appareils">${APPAREILS.map(([id, l, i]) => `<button class="${id === appareil ? 'active' : ''}" data-appareil="${id}" title="${l}${id === 'tablette' ? ' (1024 px et moins)' : id === 'telephone' ? ' (640 px et moins)' : ''}"><i class="codicon codicon-${i}"></i><span>${l}</span></button>`).join('')}</div>`;
    if (!selecteur) {
      return `${h}<p class="hint">Cet élément n'a pas de classe : Rune en ajoute une pour lui donner son style (aucun style="" dans la page).</p>
        <div class="bf-boutons in-large"><button class="secondary-button" data-action="classe"><i class="codicon codicon-add"></i>Ajouter la classe « ${esc(VisuelCss.nomClasse(e.tag, VisuelTexte.extrait(c.texte, e), VisuelCss.classes(c.texte)))} »</button></div>`;
    }
    h += `<div class="in-etats">${[['normal', 'Normal'], ['survol', 'Au survol']].map(([id, l]) => `<button class="${id === etatStyle ? 'active' : ''}" data-etat-style="${id}" title="${id === 'survol' ? 'Style quand la souris passe dessus (:hover) ; l\'aperçu le montre sur l\'élément choisi' : 'Style normal'}">${l}</button>`).join('')}</div>`;
    const css = feuille ? VisuelCss.lire(feuille.texte, sel(), appareil) : {};
    const options = sels.map((s) => `<option${s === selecteur ? ' selected' : ''}>${esc(s)}</option>`).join('');
    h += `<div class="in-cible"><select class="bf-saisie" data-selecteur>${options}<option value="+">Nouvelle classe…</option></select><em>${esc(feuille?.href || 'css/style.css (créée)')}</em></div>`;
    if (/^\.bf-/.test(selecteur)) h += '<p class="hint">Classe des sections Bifrost : le style change pour toutes les sections de ce type.</p>';
    h += '<div class="bf-titre">Espacements</div>';
    h += cotes(css, 'margin', 'Marge') + cotes(css, 'padding', 'Intérieur');
    h += '<div class="bf-titre">Taille</div><div class="in-grille in-3">';
    h += saisie(css, 'width', 'Largeur') + saisie(css, 'max-width', 'Largeur max') + saisie(css, 'height', 'Hauteur');
    h += '</div><div class="bf-titre">Texte</div><div class="in-grille in-3">';
    h += saisie(css, 'font-size', 'Taille') + choix(css, 'font-weight', 'Graisse', GRAISSES) + saisie(css, 'line-height', 'Interligne');
    h += '</div>';
    const align = valeur(css, 'text-align');
    h += `<div class="in-alignement${modifie('text-align') ? ' modifie' : ''}">${[['left', 'left'], ['center', 'center'], ['right', 'right'], ['justify', 'justify']].map(([v, i]) => `<button class="${align === v ? 'active' : ''}" data-aligner="${v}" title="${{ left: 'À gauche', center: 'Centré', right: 'À droite', justify: 'Justifié' }[i]}">${iconeAlign(i)}</button>`).join('')}</div>`;
    h += '<div class="in-grille">' + couleur(css, 'color', 'Couleur du texte') + couleur(css, 'background-color', 'Couleur de fond') + '</div>';
    h += '<div class="bf-titre">Forme et disposition</div><div class="in-grille in-3">';
    h += saisie(css, 'border-radius', 'Arrondi') + choix(css, 'display', 'Affichage', AFFICHAGES) + saisie(css, 'gap', 'Écart');
    h += '</div>';
    const vars = (styles?.variables || []).map((v) => `<option value="var(${esc(v.nom)})">${esc(v.valeur)}</option>`).join('');
    h += `<datalist id="in-variables">${vars}</datalist>`;
    const n = nbEssais();
    h += `<div class="bf-boutons">${n ? '<button class="secondary-button" data-action="annuler-essais">Annuler</button>' : ''}<button class="primary-button" data-action="enregistrer"${n ? '' : ' disabled'}><i class="codicon codicon-save"></i>Enregistrer${n ? ` (${n})` : ''}</button></div>`;
    if (annulation && !n) h += `<div class="bf-boutons"><button class="secondary-button" data-action="defaire"><i class="codicon codicon-discard"></i>Défaire le dernier enregistrement</button></div>`;
    h += `<p class="hint">Les changements s'essaient dans l'aperçu. En gris : la valeur actuelle (calculée par le navigateur à cette largeur). Unités libres : 16px, 1.2rem, 50%, var(--couleur)…${appareil !== 'ordinateur' ? ` Règle réservée à la largeur ${appareil === 'tablette' ? 'tablette (1024 px et moins)' : 'téléphone (640 px et moins)'} : mets l'aperçu à cette largeur pour la voir.` : ''}</p>`;
    return h;
  }

  // --- Arbre de la page ---

  const PEU = /^(br|wbr)$/;
  function sectionStructure() {
    const f = pageActive();
    if (!f) return '<p class="hint">Ouvre une page HTML pour voir sa structure.</p>';
    const texte = f.model.getValue();
    const racines = VisuelTexte.arbre(texte);
    if (!racines.length) return '<p class="hint">Page vide.</p>';
    const actif = choisi && choisi.fichier === f.path ? choisi.debut : null;
    const surChemin = new Set(actif === null ? [] : VisuelTexte.ancetres(texte, actif).map((x) => x.debut));
    let h = `<div class="in-arbre" data-fichier="${esc(f.path)}">`;
    let compte = 0;
    const noeud = (n, prof, cle) => {
      if (PEU.test(n.e.tag) || compte > 1500) return;
      compte++;
      const enfants = n.enfants.filter((x) => !PEU.test(x.e.tag));
      const ouvert = enfants.length && !replies.has(cle) && (deplies.has(cle) || prof < 2 || surChemin.has(n.e.debut));
      const flags = Object.keys(n.e.attrs).some((a) => a.startsWith('data-bf'));
      const t = VisuelTexte.extrait(texte, n.e, 28);
      h += `<div class="in-noeud${n.e.debut === actif ? ' actif' : ''}" draggable="true" data-debut="${n.e.debut}" data-tag="${n.e.tag}" data-cle="${esc(cle)}" style="padding-left:${6 + prof * 12}px">`
        + `<i class="codicon codicon-chevron-${ouvert ? 'down' : 'right'}${enfants.length ? '' : ' vide'}" data-plier></i>`
        + `<span class="in-tag">${esc(libelle(n.e))}</span>${flags ? '<i class="codicon codicon-tag in-flag" title="Flags Bifrost"></i>' : ''}`
        + `${t && !enfants.length ? `<em>${esc(t)}</em>` : ''}</div>`;
      if (ouvert) enfants.forEach((x, i) => noeud(x, prof + 1, `${cle}.${i}`));
    };
    racines.forEach((n, i) => noeud(n, 0, `${n.e.tag}${i}`));
    return `${h}</div><p class="hint">Clic : choisir. Glisser une ligne : la déplacer (haut ou bas d'une ligne = avant ou après, milieu = dedans).</p>`;
  }

  function render() {
    if (view.hidden) return;
    const c = element();
    let h = '';
    if (!c) {
      h += `<p class="hint">${previewPanel.visuel ? 'Clique un élément de la page dans l\'aperçu, ou une ligne de la structure ci-dessous.' : 'Allume le mode visuel (loupe de l\'aperçu), puis clique un élément de la page. Tu peux aussi choisir une ligne de la structure ci-dessous.'}</p>`;
    } else {
      if (multi && multi.fichier === c.file.path && multi.debuts.length > 1) h += section('element', 'Éléments choisis', sectionMulti, multi.debuts.length);
      else h += section('element', 'Élément choisi', () => sectionElement(c));
      h += section('proprietes', 'Propriétés', () => sectionProprietes(c));
      h += section('style', 'Style', () => sectionStyle(c), nbEssais() || '');
    }
    h += section('structure', 'Structure de la page', sectionStructure);
    const haut = enHaut ? 0 : body.scrollTop;
    enHaut = false;
    body.innerHTML = h;
    body.scrollTop = haut;
  }
  let enHaut = false; // un nouvel élément choisi : le panneau repart du haut

  // Relit la feuille du site puis réaffiche (quand l'élément ou la page change).
  let lecture = 0;
  async function actualiser() {
    const c = element();
    const n = ++lecture;
    if (c) {
      const f = await lireFeuille(c.texte, c.file.path);
      if (n !== lecture) return;
      feuille = f.chemin ? f : null;
    }
    render();
  }
  // Pendant la frappe dans un champ du panneau, on ne refait pas tout (le curseur sauterait).
  const enSaisie = () => body.contains(document.activeElement) && /^(INPUT|SELECT)$/.test(document.activeElement.tagName);

  // --- Actions ---

  async function changerAttribut(nom, val) {
    const c = element();
    if (!c) return;
    const v = val === '' ? null : val;
    await visuelPanel.retoucherPage(c.file.path, (t) => VisuelTexte.attribut(t, c.e.debut, nom, v), `${nom} modifié (Ctrl+Z pour annuler)`);
    // changer l'id ou les classes change aussi les sélecteurs possibles
    if (nom === 'class' || nom === 'id') selecteur = null;
    actualiser();
  }

  async function nouvelOnglet(oui) {
    const c = element();
    if (!c) return;
    await visuelPanel.retoucherPage(c.file.path, (t) => {
      let r = VisuelTexte.attribut(t, c.e.debut, 'target', oui ? '_blank' : null);
      let t2 = r ? VisuelTexte.appliquer(t, r) : t;
      const rel = oui ? 'noopener' : null;
      const r2 = VisuelTexte.attribut(t2, c.e.debut, 'rel', rel);
      if (r2) t2 = VisuelTexte.appliquer(t2, r2);
      r = VisuelCss.difference(t, t2);
      return r ? [r] : null;
    }, oui ? 'Le lien s\'ouvrira dans un nouvel onglet' : 'Le lien s\'ouvrira dans le même onglet');
    actualiser();
  }

  async function ajouterClasse(nomVoulu) {
    const c = element();
    if (!c) return;
    const nom = nomVoulu || VisuelCss.nomClasse(c.e.tag, VisuelTexte.extrait(c.texte, c.e), VisuelCss.classes(c.texte));
    if (!/^-?[_a-zA-Z][\w-]*$/.test(nom)) return notify.info('Nom de classe : lettres, chiffres, - et _ (sans espace, pas de chiffre au début).');
    const ok = await visuelPanel.retoucherPage(c.file.path, (t) => VisuelTexte.ajouterClasse(t, c.e.debut, nom), `Classe « ${nom} » ajoutée (Ctrl+Z pour annuler)`);
    if (ok) selecteur = `.${nom}`;
    actualiser();
  }

  function essayer(prop, val) {
    if (!selecteur) return;
    const s2 = sel();
    essais[appareil] ||= {};
    essais[appareil][s2] ||= {};
    const fichier = feuille ? VisuelCss.lire(feuille.texte, s2, appareil)[prop] ?? '' : '';
    if (val === fichier) delete essais[appareil][s2][prop];
    else essais[appareil][s2][prop] = val;
    if (!Object.keys(essais[appareil][s2]).length) delete essais[appareil][s2];
    envoyerEssais();
    // compteur et boutons sans tout refaire (le champ garde le clavier)
    const n = nbEssais();
    const b = body.querySelector('[data-action="enregistrer"]');
    if (b) { b.disabled = !n; b.innerHTML = `<i class="codicon codicon-save"></i>Enregistrer${n ? ` (${n})` : ''}`; }
    body.querySelectorAll(`[data-prop="${prop}"]`).forEach((x) => (x.closest('.in-champ') || x).classList.toggle('modifie', modifie(prop)));
    if (!b?.previousElementSibling && n) b?.insertAdjacentHTML('beforebegin', '<button class="secondary-button" data-action="annuler-essais">Annuler</button>');
  }

  // Écrit le nouveau texte d'une feuille : par l'éditeur si elle est ouverte (Ctrl+Z), sinon sur le disque.
  async function ecrireFeuille(chemin, nouveau) {
    const ouvert = state.files.get(chemin);
    if (ouvert && !ouvert.kind) {
      const m = ouvert.model;
      const d = VisuelCss.difference(m.getValue(), nouveau);
      if (!d) return;
      const propre = !isDirty(ouvert);
      const a = m.getPositionAt(d.debut);
      const b = m.getPositionAt(d.fin);
      m.pushStackElement();
      m.pushEditOperations([], [{ range: new monaco.Range(a.lineNumber, a.column, b.lineNumber, b.column), text: d.texte }], () => null);
      m.pushStackElement();
      if (!propre) return notify.info(`${ouvert.name} avait des changements pas encore enregistrés : enregistre-la (Ctrl+S) pour garder le style.`);
      await window.atelier.writeFile(chemin, m.getValue());
      ouvert.savedVersion = m.getAlternativeVersionId();
      ouvert.savedAt = Date.now();
      for (const t of tabsOf(ouvert)) refreshTab(t);
      document.dispatchEvent(new CustomEvent('file-saved', { detail: ouvert }));
      annulation = null;
      return;
    }
    let avant = '';
    try { avant = await window.atelier.readFile(chemin); } catch { /* nouvelle feuille */ }
    const dossier = chemin.slice(0, chemin.lastIndexOf(sep()));
    await window.atelier.createFolder(dossier).catch(() => {});
    await window.atelier.writeFile(chemin, nouveau);
    annulation = { chemin, avant };
  }

  async function enregistrer() {
    const c = element();
    if (!c || !nbEssais()) return;
    let f = feuille;
    if (!f) {
      // pas de feuille du site : css/style.css, liée dans la page
      const page = versSite(c.file.path);
      const href = VisuelTexte.relatif(page, 'css/style.css');
      const place = BifrostFlags.placeFeuille(c.texte, href);
      if (!place) return notify.info('Cette page n\'a pas de <head> : ajoute une feuille de style à la main.');
      await visuelPanel.retoucherPage(c.file.path, () => [{ debut: place.offset, fin: place.offset, texte: place.texte }], 'Feuille css/style.css liée à la page');
      const chemin = depuisSite('css/style.css');
      let texte = '';
      try { texte = await window.atelier.readFile(chemin); } catch { /* elle sera créée */ }
      f = { chemin, href, texte };
    }
    let css = f.texte;
    for (const [app, parSel] of Object.entries(essais)) for (const [sel, props] of Object.entries(parSel)) css = VisuelCss.ecrire(css, sel, app, props);
    try {
      await ecrireFeuille(f.chemin, css);
    } catch (err) {
      return notify.error(`Impossible d'écrire ${f.href} : ${cleanError(err)}`);
    }
    essais = {};
    envoyerEssais();
    flash(`Style enregistré dans ${f.href}`);
    actualiser();
  }

  async function enregistrerBloc() {
    const c = element();
    const nom = body.querySelector('#in-bloc-nom')?.value.trim();
    const description = body.querySelector('#in-bloc-desc')?.value.trim();
    const categorie = body.querySelector('#in-bloc-cat')?.value || 'autres';
    if (!c) return;
    if (!nom) { body.querySelector('#in-bloc-nom')?.focus(); return notify.info('Donne un nom au bloc.'); }
    const html = VisuelTexte.reindenter(c.texte.slice(c.e.debut, c.e.finEl), VisuelTexte.indentation(c.texte, c.e.debut), '');
    try {
      const b = await bifrostPanel.enregistrerBloc({ nom, description, categorie, html, page: c.file.path });
      formBloc = false;
      flash(`« ${b.nom} » ajouté à Mes blocs (panneau Bifrost)`);
      render();
    } catch (err) {
      notify.error(cleanError(err));
    }
  }

  async function defaire() {
    if (!annulation) return;
    const { chemin, avant } = annulation;
    annulation = null;
    await window.atelier.writeFile(chemin, avant).catch((err) => notify.error(cleanError(err)));
    flash('Dernier enregistrement du style défait');
    actualiser();
  }

  function revelerCode() {
    const c = element();
    if (!c) return;
    openFile(c.file.path, baseName(c.file.path)).then(() => {
      const ed = state.activeGroup?.editor;
      if (!ed || ed.getModel() !== c.file.model) return;
      const a = c.file.model.getPositionAt(c.e.debut);
      ed.setPosition(a);
      ed.revealLineInCenterIfOutsideViewport(a.lineNumber);
      ed.focus();
    });
  }

  // --- Événements ---

  body.addEventListener('click', (ev) => {
    const t = ev.target;
    const entete = t.closest('.bf-entete');
    if (entete) {
      const id = entete.closest('[data-in-section]').dataset.inSection;
      if (ouverts.has(id)) ouverts.delete(id); else ouverts.add(id);
      localStorage.setItem('rune.inspecteur.sections', JSON.stringify([...ouverts]));
      return render();
    }
    const plier = t.closest('[data-plier]');
    if (plier && !plier.classList.contains('vide')) {
      const n = plier.closest('.in-noeud');
      const cle = n.dataset.cle;
      if (plier.classList.contains('codicon-chevron-down')) { replies.add(cle); deplies.delete(cle); } else { deplies.add(cle); replies.delete(cle); }
      return render();
    }
    const noeud = t.closest('.in-noeud');
    if (noeud) return visuelPanel.choisirPosition(noeud.closest('.in-arbre').dataset.fichier, Number(noeud.dataset.debut)).catch((err) => notify.error(cleanError(err)));
    const miette = t.closest('[data-choisir]');
    if (miette && choisi) return visuelPanel.choisirPosition(choisi.fichier, Number(miette.dataset.choisir));
    if (t.closest('[data-reveler]')) return revelerCode();
    if (t.closest('[data-bifrost]')) return document.querySelector('#activitybar [data-view="bifrost"]').click();
    const app = t.closest('[data-appareil]');
    if (app) { appareil = app.dataset.appareil; appareilAuto = false; return render(); }
    const et = t.closest('[data-etat-style]');
    if (et) { etatStyle = et.dataset.etatStyle; previewPanel.envoyer({ runeSurvolForce: etatStyle === 'survol' }); return render(); }
    const al = t.closest('[data-aligner]');
    if (al) {
      const v = al.classList.contains('active') ? '' : al.dataset.aligner;
      essayer('text-align', v);
      return render();
    }
    const a = t.closest('[data-action]');
    if (!a) return;
    const c = element();
    switch (a.dataset.action) {
      case 'parent': { const p = c && VisuelTexte.ancetres(c.texte, c.e.debut).find((x) => x.tag !== 'html'); if (p) visuelPanel.choisirPosition(c.file.path, p.debut); return; }
      case 'dupliquer': return c && visuelPanel.dupliquer(c.file.path, c.e.debut, c.e.tag);
      case 'supprimer': return c && visuelPanel.supprimer(c.file.path, c.e.debut, c.e.tag);
      case 'classe': return ajouterClasse();
      case 'enregistrer': return enregistrer();
      case 'annuler-essais': essais = {}; envoyerEssais(); return render();
      case 'defaire': return defaire();
      case 'dupliquer-tous': return multi && visuelPanel.dupliquer(multi.fichier, multi.debuts);
      case 'supprimer-tous': return multi && visuelPanel.supprimer(multi.fichier, multi.debuts);
      case 'bloc-form': formBloc = true; render(); body.querySelector('#in-bloc-nom')?.focus(); return;
      case 'bloc-annuler': formBloc = false; return render();
      case 'bloc-ok': return enregistrerBloc();
      default:
    }
  });

  body.addEventListener('input', (ev) => {
    const t = ev.target;
    if (t.dataset.prop) return essayer(t.dataset.prop, t.value.trim());
    if (t.dataset.couleur) {
      const champTexte = t.parentElement.querySelector(`[data-prop="${t.dataset.couleur}"]`);
      if (champTexte) champTexte.value = t.value;
      essayer(t.dataset.couleur, t.value);
    }
  });
  body.addEventListener('change', (ev) => {
    const t = ev.target;
    if (t.dataset.attr) return changerAttribut(t.dataset.attr, t.value.trim());
    if ('nouvelOnglet' in t.dataset) return nouvelOnglet(t.checked);
    if ('selecteur' in t.dataset) {
      if (t.value === '+') {
        const c = element();
        const propose = c ? VisuelCss.nomClasse(c.e.tag, VisuelTexte.extrait(c.texte, c.e), VisuelCss.classes(c.texte)) : 'classe';
        return demanderNom(propose).then((nom) => (nom ? ajouterClasse(nom) : render()));
      }
      selecteur = t.value;
      return render();
    }
    if (t.tagName === 'SELECT' && t.dataset.prop) render();
  });
  body.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && /^in-bloc-/.test(ev.target.id || '')) { ev.preventDefault(); enregistrerBloc(); return; }
    if (ev.key === 'Escape' && /^in-bloc-/.test(ev.target.id || '')) { formBloc = false; render(); return; }
    if (ev.key === 'Enter' && ev.target.dataset.attr) ev.target.blur();
    if (ev.key === 'Enter' && ev.target.dataset.prop) { ev.preventDefault(); enregistrer(); }
  });

  // Nom de la nouvelle classe : un petit champ à la place du sélecteur (pas de fenêtre du navigateur).
  function demanderNom(propose) {
    return new Promise((fin) => {
      const cible = body.querySelector('.in-cible');
      if (!cible) return fin(null);
      cible.innerHTML = `<input class="bf-saisie" id="in-nom-classe" value="${esc(propose)}" spellcheck="false"><button class="icon-button" id="in-nom-ok" title="Ajouter"><i class="codicon codicon-check"></i></button>`;
      const champ = cible.querySelector('input');
      champ.focus();
      champ.select();
      let fait = false;
      const finir = (v) => { if (!fait) { fait = true; fin(v); } };
      champ.addEventListener('keydown', (e) => { if (e.key === 'Enter') finir(champ.value.trim()); if (e.key === 'Escape') finir(null); });
      cible.querySelector('#in-nom-ok').addEventListener('mousedown', (e) => { e.preventDefault(); finir(champ.value.trim()); });
      champ.addEventListener('blur', () => finir(null));
    });
  }

  // Survol d'une ligne de l'arbre : l'élément s'éclaire dans l'aperçu.
  body.addEventListener('mouseover', (ev) => {
    const n = ev.target.closest('.in-noeud');
    if (previewPanel.visuel && previewPanel.ouvert) previewPanel.envoyer({ runeSurvol: n ? Number(n.dataset.debut) : null });
  });
  body.addEventListener('mouseleave', () => { if (previewPanel.visuel && previewPanel.ouvert) previewPanel.envoyer({ runeSurvol: null }); });

  // Glisser dans l'arbre : haut / bas d'une ligne = avant / après, milieu = dedans (conteneurs).
  const zone = (n, y) => {
    const r = n.getBoundingClientRect();
    const k = (y - r.top) / r.height;
    if (VisuelTexte.conteneur(n.dataset.tag) && k > 0.3 && k < 0.7) return 'dedans';
    return k < 0.5 ? 'avant' : 'apres';
  };
  const effacerZones = () => body.querySelectorAll('.in-avant, .in-apres, .in-dedans').forEach((x) => x.classList.remove('in-avant', 'in-apres', 'in-dedans'));
  body.addEventListener('dragstart', (ev) => {
    const n = ev.target.closest?.('.in-noeud');
    if (!n) return;
    glisseArbre = Number(n.dataset.debut);
    ev.dataTransfer.effectAllowed = 'move';
    ev.dataTransfer.setData('text/plain', 'rune-arbre');
  });
  body.addEventListener('dragover', (ev) => {
    const n = ev.target.closest?.('.in-noeud');
    if (glisseArbre === null || !n) return;
    ev.preventDefault();
    effacerZones();
    if (Number(n.dataset.debut) !== glisseArbre) n.classList.add(`in-${zone(n, ev.clientY)}`);
  });
  body.addEventListener('dragleave', (ev) => { if (!body.contains(ev.relatedTarget)) effacerZones(); });
  body.addEventListener('drop', (ev) => {
    const n = ev.target.closest?.('.in-noeud');
    const de = glisseArbre;
    glisseArbre = null;
    effacerZones();
    if (de === null || !n) return;
    ev.preventDefault();
    const vers = Number(n.dataset.debut);
    if (vers === de) return;
    const z = zone(n, ev.clientY);
    const fichier = n.closest('.in-arbre').dataset.fichier;
    visuelPanel.retoucherPage(fichier, (t) => VisuelTexte.deplacer(t, de, vers, z === 'apres', z === 'dedans'), 'Élément déplacé (Ctrl+Z pour annuler)')
      .then((ok) => { if (!ok) notify.info('Impossible de le mettre là (dans lui-même, ou déjà à cette place).'); });
  });
  body.addEventListener('dragend', () => { glisseArbre = null; effacerZones(); });

  // --- Ce qui fait changer le panneau ---

  document.addEventListener('visuel-choix', (e) => {
    if (!e.detail) { choisi = null; render(); return; }
    const nouveau = { fichier: e.detail.fichier, debut: e.detail.element.debut, tag: e.detail.element.tag };
    if (!choisi || choisi.fichier !== nouveau.fichier || choisi.debut !== nouveau.debut) { selecteur = null; formBloc = false; }
    if (!e.detail.depuisArbre && (!choisi || choisi.debut !== nouveau.debut)) enHaut = true;
    choisi = nouveau;
    // la première fois, le panneau s'ouvre tout seul (sauf si tu regardes le panneau Bifrost)
    if (view.hidden && !ouvertParVisuel && $('#bifrost').hidden) { ouvertParVisuel = true; bouton.click(); return; }
    actualiser();
  });
  document.addEventListener('visuel-styles', (e) => {
    styles = e.detail;
    if (appareilAuto) appareil = appareilDeLApercu();
    if (view.hidden) return;
    if (enSaisie()) {
      // seulement les valeurs grises (calculées), pas de nouveau rendu
      body.querySelectorAll('[data-prop]').forEach((x) => { if (x.tagName === 'INPUT') x.placeholder = calcule(x.dataset.prop); });
      return;
    }
    render();
  });
  document.addEventListener('visuel-pret', () => { multi = null; if (nbEssais()) envoyerEssais(); if (etatStyle === 'survol') previewPanel.envoyer({ runeSurvolForce: true }); });
  document.addEventListener('visuel-multi', (e) => { multi = e.detail.debuts.length > 1 ? e.detail : null; render(); });
  document.addEventListener('visuel-bascule', (e) => { if (!e.detail) { essais = {}; ouvertParVisuel = false; } render(); });
  let minuteur = null;
  const bientot = () => { clearTimeout(minuteur); minuteur = setTimeout(() => { if (!view.hidden && !enSaisie()) actualiser(); }, 250); };
  document.addEventListener('tab-activated', bientot);
  document.addEventListener('file-edited', bientot);
  document.addEventListener('file-saved', bientot);
  document.addEventListener('files-changed', bientot);
  // Ouvrir l'inspecteur allume l'aperçu et son mode visuel : c'est en cliquant dans la page qu'on choisit.
  bouton.addEventListener('click', () => setTimeout(async () => {
    if (state.root && !previewPanel.ouvert) await previewPanel.toggle(true);
    if (previewPanel.ouvert && !previewPanel.visuel) await previewPanel.basculerVisuel(true);
    actualiser();
  }, 0));

  return {
    refresh: actualiser,
    // Pour Loki : l'élément choisi et la feuille où son style s'écrit.
    get etat() { const c = element(); return c ? { fichier: c.file.path, ligne: c.e.ligne, tag: c.e.tag, selecteur, appareil, feuille: feuille?.href || null, essais: nbEssais() } : null; },
  };
})();
