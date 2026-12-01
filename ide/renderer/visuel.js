// Mode visuel de l'aperçu, côté Rune : bouton loupe de la barre de l'aperçu.
// - Clic sur un élément de la page : son fichier s'ouvre et sa balise est sélectionnée dans le code ;
//   le panneau Bifrost montre l'élément choisi (ses flags, de quoi le rendre modifiable).
// - Curseur dans le code de la page affichée : l'élément s'éclaire dans l'aperçu.
// - Double-clic sur un texte de l'aperçu : modifié sur place, puis réécrit dans le code.
// - Image lâchée sur une image de l'aperçu : copiée à côté de l'ancienne, src changé. Avec Maj sur
//   une section : image de fond (attribut style).
// - Maj+clic : plusieurs éléments choisis. Ctrl+C / Ctrl+X / Ctrl+V : copier-coller, d'une page à l'autre aussi.
// - Poignée ▲ ▼ ⠿ ⬑ ⧉ ✕ sur l'élément choisi (ou la section survolée) : monter, descendre, glisser
//   ailleurs (dans une autre section aussi), choisir le parent, dupliquer, supprimer. Un seul Ctrl+Z annule.
// - Un bloc du panneau Bifrost glissé dans l'aperçu s'insère à l'endroit montré par la ligne violette,
//   y compris dans une section ; une image lâchée dans un vide y est ajoutée.
// - L'inspecteur (inspecteur.js) se sert d'ici pour choisir un élément et retoucher la page.
// Les positions viennent du serveur de l'aperçu (data-rune, voir visuel-page.js et visuel-texte.js) ;
// elles valent pour le texte servi, qui est celui de l'éditeur (brouillon) ou du disque.
// Si le texte a changé entre-temps, Rune le dit au lieu de retoucher au mauvais endroit.

const visuelPanel = (() => {
  let dernier = null; // { fichier, debut, tag } : élément choisi
  let pageAffichee = null; // fichier de la page affichée dans l'aperçu (mode visuel)

  const dansLeProjet = (p) => typeof p === 'string' && !!state.root && (p.startsWith(state.root + '/') || p.startsWith(state.root + '\\'));

  // Ouvre le fichier de la page et renvoie { file, editor } quand son éditeur est prêt.
  async function ouvrir(chemin) {
    if (!dansLeProjet(chemin)) return null;
    // déjà l'onglet actif : on ne le réactive pas (ça donnerait le clavier à l'éditeur)
    if (state.activeGroup?.active?.file.path !== chemin) await openFile(chemin, baseName(chemin));
    const group = state.activeGroup;
    if (group?.active?.file.path !== chemin || !group.editor || group.editor.getModel() !== group.active.file.model) return null;
    return { file: group.active.file, editor: group.editor };
  }

  const aChange = () => notify.info("La page a changé depuis son affichage : attends qu'elle se recharge, puis recommence.");

  // Choisir un élément depuis Rune (arbre de la page, bouton Parent de l'inspecteur).
  async function choisirPosition(fichier, debut) {
    await choisir({ fichier, choix: debut, depuisRune: true });
    previewPanel.envoyer({ runeMontrer: debut });
  }

  async function choisir(m) {
    // ouvrir l'onglet peut donner le clavier à l'éditeur : il doit rester à la page (double-clic
    // pour modifier un texte, qui commence par un clic)
    const cadre = document.activeElement?.id === 'preview-frame' ? document.activeElement : null;
    const o = await ouvrir(m.fichier);
    if (cadre && document.activeElement !== cadre) cadre.focus();
    if (!o) return;
    const model = o.file.model;
    const e = VisuelTexte.trouver(model.getValue(), m.choix, m.tag);
    if (!e) return aChange();
    const debut = model.getPositionAt(e.debut);
    const fin = model.getPositionAt(e.fin);
    // sélection de la fin vers le début : le curseur est sur la balise (actions Bifrost du clic droit)
    const sel = new monaco.Selection(fin.lineNumber, fin.column, debut.lineNumber, debut.column);
    o.editor.setSelection(sel);
    o.editor.revealRangeInCenterIfOutsideViewport(sel);
    dernier = { fichier: m.fichier, debut: e.debut, tag: e.tag };
    document.dispatchEvent(new CustomEvent('visuel-choix', { detail: { fichier: m.fichier, element: e, depuisArbre: !!m.depuisRune } }));
  }

  // Où est passé un élément après des retouches (null s'il a été retiré).
  function decaler(pos, retouches) {
    let p = pos;
    for (const r of [...retouches].sort((x, y) => x.debut - y.debut)) {
      if (r.fin <= pos) p += r.texte.length - (r.fin - r.debut);
      else if (r.debut === pos && r.texte.startsWith('<')) continue; // sa balise ouvrante réécrite
      else if (r.debut < pos) return null;
    }
    return p;
  }

  // Applique des retouches { debut, fin, texte } au fichier, en une seule étape d'annulation.
  // L'élément choisi suit (l'inspecteur et le panneau Bifrost restent sur lui).
  function retoucher(o, retouches, message, nouveauChoix) {
    const model = o.file.model;
    const ops = retouches.map((r) => {
      const a = model.getPositionAt(r.debut);
      const b = model.getPositionAt(r.fin);
      return { range: new monaco.Range(a.lineNumber, a.column, b.lineNumber, b.column), text: r.texte, forceMoveMarkers: true };
    });
    o.editor.pushUndoStop();
    o.editor.executeEdits('visuel', ops);
    o.editor.pushUndoStop();
    if (dernier && dernier.fichier === o.file.path) {
      const p = nouveauChoix ?? decaler(dernier.debut, retouches);
      const e = p === null ? null : VisuelTexte.trouver(model.getValue(), p, dernier.tag);
      dernier = e ? { ...dernier, debut: e.debut } : null;
      document.dispatchEvent(new CustomEvent('visuel-choix', { detail: e ? { fichier: o.file.path, element: e, depuisArbre: true } : null }));
    }
    if (message) flash(message);
    if (state.config.previewLive === false) notify.info("Enregistre (Ctrl+S) pour voir le changement dans l'aperçu.");
  }

  async function deplacer(m) {
    const o = await ouvrir(m.fichier);
    if (!o) return;
    const texte = o.file.model.getValue();
    const { de, vers, apres, dedans } = m.deplacer;
    const des = Array.isArray(de) ? de : [de];
    if (des.some((d) => !VisuelTexte.trouver(texte, d)) || !VisuelTexte.trouver(texte, vers)) return aChange();
    const r = des.length > 1 ? VisuelTexte.deplacerPlusieurs(texte, des, vers, !!apres, !!dedans) : VisuelTexte.deplacer(texte, des[0], vers, !!apres, !!dedans);
    if (!r) return;
    if (des.length > 1) return retoucher(o, r, `${des.length} éléments déplacés (Ctrl+Z pour annuler)`);
    // le curseur (et le choix) va sur l'élément déplacé, à sa nouvelle place
    const nouveau = VisuelTexte.appliquer(texte, r);
    const inseree = r.find((x) => x.texte);
    const decalage = r.filter((x) => x.debut < inseree.debut).reduce((s, x) => s + x.texte.length - (x.fin - x.debut), 0);
    const pos = inseree.debut + decalage + inseree.texte.search(/</);
    retoucher(o, r, 'Élément déplacé (Ctrl+Z pour annuler)', dernier && dernier.debut === Number(des[0]) ? pos : undefined);
    if (pos >= 0 && pos < nouveau.length) {
      const p = o.file.model.getPositionAt(pos);
      o.editor.setPosition(p);
      o.editor.revealLineInCenterIfOutsideViewport(p.lineNumber);
    }
  }

  async function deposer(m) {
    const o = await ouvrir(m.fichier);
    if (!o) return;
    const { bloc, vers, apres, dedans } = m.deposer;
    const texte = o.file.model.getValue();
    let place = null;
    if (vers !== null && vers !== undefined) {
      if (!VisuelTexte.trouver(texte, vers)) return aChange();
      place = VisuelTexte.placeCible(texte, vers, apres, dedans);
      if (!place) return;
    }
    await bifrostPanel.insererBloc(bloc, place);
  }

  // Dupliquer ou supprimer l'élément (poignée de l'aperçu, inspecteur, Suppr / Ctrl+D dans la page).
  async function dupliquer(m) {
    const o = await ouvrir(m.fichier);
    if (!o) return;
    const t = o.file.model.getValue();
    if (Array.isArray(m.dupliquer)) {
      if (m.dupliquer.some((d) => !VisuelTexte.trouver(t, d))) return aChange();
      const r = VisuelTexte.dupliquerPlusieurs(t, m.dupliquer);
      if (r) retoucher(o, r, `${m.dupliquer.length} éléments dupliqués (Ctrl+Z pour annuler)`);
      return;
    }
    if (!VisuelTexte.trouver(t, m.dupliquer, m.tag)) return aChange();
    const r = VisuelTexte.dupliquer(t, m.dupliquer);
    if (r) retoucher(o, r, 'Élément dupliqué (Ctrl+Z pour annuler)');
  }
  async function supprimer(m) {
    const o = await ouvrir(m.fichier);
    if (!o) return;
    const t = o.file.model.getValue();
    if (Array.isArray(m.supprimer)) {
      if (m.supprimer.some((d) => !VisuelTexte.trouver(t, d))) return aChange();
      const r = VisuelTexte.supprimerPlusieurs(t, m.supprimer);
      if (r) retoucher(o, r, `${m.supprimer.length} éléments supprimés (Ctrl+Z pour annuler)`);
      return;
    }
    if (!VisuelTexte.trouver(t, m.supprimer, m.tag)) return aChange();
    const r = VisuelTexte.supprimer(t, m.supprimer);
    if (!r) return;
    retoucher(o, r, 'Élément supprimé (Ctrl+Z pour annuler)');
  }

  // --- Copier / coller des éléments, d'une page à l'autre aussi (Ctrl+C, Ctrl+X, Ctrl+V dans l'aperçu) ---
  let presse = null; // { page (depuis la racine du site), morceaux: [html], indent }
  const sepRoot = () => (state.root.includes('\\') ? '\\' : '/');
  const versSiteRoot = (p) => p.slice(state.root.length + 1).split(sepRoot()).join('/');
  async function copier(m) {
    const o = await ouvrir(m.fichier);
    if (!o) return;
    const t = o.file.model.getValue();
    const debuts = Array.isArray(m.copier) ? m.copier : [m.copier];
    const els = VisuelTexte.sommets(t, debuts).filter((e) => !/^(html|head|body)$/.test(e.tag));
    if (!els.length) return aChange();
    presse = { page: versSiteRoot(m.fichier), morceaux: els.map((e) => VisuelTexte.reindenter(t.slice(e.debut, e.finEl), VisuelTexte.indentation(t, e.debut), '')) };
    try { await navigator.clipboard.writeText(presse.morceaux.join('\n')); } catch { /* le presse-papiers de Rune suffit */ }
    if (m.couper) {
      const r = VisuelTexte.supprimerPlusieurs(t, els.map((e) => e.debut));
      if (r) retoucher(o, r, `${els.length > 1 ? `${els.length} éléments coupés` : 'Élément coupé'} : Ctrl+V pour le coller (Ctrl+Z pour annuler)`);
      return;
    }
    flash(`${els.length > 1 ? `${els.length} éléments copiés` : 'Élément copié'} : Ctrl+V dans une page pour coller (Maj : mêmes clés Bifrost, contenu partagé)`);
  }
  async function coller(m) {
    if (!presse) return notify.info('Rien à coller : choisis un élément dans l\'aperçu et fais Ctrl+C.');
    const o = await ouvrir(m.fichier);
    if (!o) return;
    const { vers, garder } = m.coller;
    const prises = new Set(garder ? [] : await window.atelier.bifrost('clesSite').catch(() => []));
    const t = o.file.model.getValue();
    for (const c of VisuelTexte.cles(t)) prises.add(c);
    let place;
    if (vers !== null && vers !== undefined) {
      const e = VisuelTexte.trouver(t, vers);
      if (!e) return aChange();
      place = /^(html|head|body|main)$/.test(e.tag) ? VisuelTexte.placeDedans(t, e) : VisuelTexte.place(t, e, true);
    } else {
      const racine = VisuelTexte.elements(t).find((x) => x.tag === 'main') || VisuelTexte.elements(t).find((x) => x.tag === 'body');
      place = racine && VisuelTexte.placeDedans(t, racine);
    }
    if (!place) return notify.info('Impossible de coller ici : choisis un élément de la page, le collage va juste après lui.');
    const enLignes = place.avant !== '' || place.apres !== '';
    let morceau = presse.morceaux.join(enLignes ? '\n' : '');
    morceau = VisuelTexte.rebaser(morceau, presse.page, versSiteRoot(m.fichier));
    // clés Bifrost : renommées si elles existent déjà dans le site (contenu à part), sauf site.* (partagées)
    if (!garder) morceau = VisuelTexte.renommerCles(morceau, prises, (c) => c.startsWith('site.'));
    const n = presse.morceaux.length;
    retoucher(o, [VisuelTexte.inserer(place, morceau, '')], `${n > 1 ? `${n} éléments collés` : 'Élément collé'}${garder ? ' avec les mêmes clés Bifrost' : ''} (Ctrl+Z pour annuler)`);
  }

  // Image lâchée avec Maj (ou sur une section qui a déjà une image de fond) : elle devient son image de fond.
  async function fond(m) {
    const o = await ouvrir(m.fichier);
    if (!o) return;
    const { debut, nom, donnees } = m.fond;
    if (!VisuelTexte.trouver(o.file.model.getValue(), debut)) return aChange();
    const sep = sepRoot();
    const page = versSiteRoot(m.fichier);
    const cible = VisuelTexte.cheminImage(page, '', String(nom || 'image.png'));
    const ecrit = await window.atelier.writeImage(state.root + sep + cible.split('/').join(sep), new Uint8Array(donnees));
    const r = VisuelTexte.imageDeFond(o.file.model.getValue(), debut, VisuelTexte.relatif(page, versSiteRoot(ecrit)));
    if (!r) return aChange();
    retoucher(o, r, `Image de fond : ${versSiteRoot(ecrit)} (Ctrl+Z pour annuler)`);
  }

  // Ctrl+Z / Ctrl+Y tapés dans l'aperçu : annuler / refaire dans le code de la page.
  async function annuler(m) {
    const o = await ouvrir(m.fichier);
    if (o) o.editor.trigger('visuel', m.annuler === 'refaire' ? 'redo' : 'undo', null);
  }

  // Retouche une page depuis Rune (inspecteur) : calcul(texte) → retouches. Renvoie true si fait.
  async function retoucherPage(fichier, calcul, message) {
    const o = await ouvrir(fichier);
    if (!o) return false;
    const r = calcul(o.file.model.getValue());
    if (!r) return false;
    retoucher(o, r, message);
    return true;
  }

  // Texte modifié sur place dans l'aperçu.
  async function texte(m) {
    const o = await ouvrir(m.fichier);
    if (!o) return;
    const t = o.file.model.getValue();
    const { debut, tag, html } = m.texte;
    if (!VisuelTexte.trouver(t, debut, tag)) return aChange();
    const r = VisuelTexte.remplacerContenu(t, debut, tag, String(html));
    if (r) retoucher(o, r, 'Texte modifié (Ctrl+Z pour annuler)');
  }

  // Image lâchée sur une image de l'aperçu : copiée dans le site, puis src changé.
  async function image(m) {
    const o = await ouvrir(m.fichier);
    if (!o) return;
    const t = o.file.model.getValue();
    const e = VisuelTexte.trouver(t, m.image.debut, 'img');
    if (!e) return aChange();
    const sep = state.root.includes('\\') ? '\\' : '/';
    const versSite = (p) => p.slice(state.root.length + 1).split(sep).join('/');
    const page = versSite(m.fichier);
    const cible = VisuelTexte.cheminImage(page, e.attrs.src || '', String(m.image.nom || 'image.png'));
    const ecrit = await window.atelier.writeImage(state.root + sep + cible.split('/').join(sep), new Uint8Array(m.image.donnees));
    // le texte a pu changer pendant l'écriture : on relit l'élément
    const r = VisuelTexte.changerSrc(o.file.model.getValue(), e.debut, VisuelTexte.relatif(page, versSite(ecrit)));
    if (!r) return aChange();
    retoucher(o, r, `Image remplacée : ${versSite(ecrit)}`);
  }

  // Image lâchée dans un vide de l'aperçu : copiée dans assets/img, puis ajoutée à cet endroit.
  async function imageNouvelle(m) {
    const o = await ouvrir(m.fichier);
    if (!o) return;
    const { vers, apres, dedans, nom, donnees } = m.imageNouvelle;
    if (!VisuelTexte.trouver(o.file.model.getValue(), vers)) return aChange();
    const sep = state.root.includes('\\') ? '\\' : '/';
    const versSite = (p) => p.slice(state.root.length + 1).split(sep).join('/');
    const page = versSite(m.fichier);
    const cible = VisuelTexte.cheminImage(page, '', String(nom || 'image.png'));
    const ecrit = await window.atelier.writeImage(state.root + sep + cible.split('/').join(sep), new Uint8Array(donnees));
    const t = o.file.model.getValue();
    const place = VisuelTexte.placeCible(t, vers, apres, dedans);
    if (!place) return aChange();
    const alt = String(nom || '').replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').replace(/[<>"&]/g, '').trim();
    const balise = `<img src="${VisuelTexte.relatif(page, versSite(ecrit)).replace(/"/g, '&quot;')}" alt="${alt}">`;
    retoucher(o, [VisuelTexte.inserer(place, balise)], `Image ajoutée : ${versSite(ecrit)}`);
  }

  window.addEventListener('message', (e) => {
    const m = e.data?.runeVisuel;
    if (!m || !previewPanel.vientDeLaPage(e) || !previewPanel.visuel) return;
    if (m.pret) {
      pageAffichee = m.fichier;
      // la page s'est rechargée : l'élément choisi reste choisi s'il est toujours au même endroit
      const f = dernier && dernier.fichier === m.fichier ? state.files.get(m.fichier) : null;
      if (f && VisuelTexte.trouver(f.model.getValue(), dernier.debut, dernier.tag)) previewPanel.envoyer({ runeMontrer: dernier.debut });
      document.dispatchEvent(new CustomEvent('visuel-pret', { detail: m.fichier }));
      return;
    }
    if (m.refus) return notify.info(String(m.refus));
    if (m.styles) { document.dispatchEvent(new CustomEvent('visuel-styles', { detail: { fichier: m.fichier, ...m.styles } })); return; }
    if (m.multi) { document.dispatchEvent(new CustomEvent('visuel-multi', { detail: { fichier: m.fichier, debuts: m.multi } })); return; }
    const faire = m.choix !== undefined ? choisir : m.deplacer ? deplacer : m.deposer ? deposer : m.texte ? texte : m.image ? image
      : m.imageNouvelle ? imageNouvelle : m.fond ? fond : m.copier !== undefined ? copier : m.coller ? coller : m.dupliquer !== undefined ? dupliquer : m.supprimer !== undefined ? supprimer : m.annuler ? annuler : null;
    faire?.(m).catch((err) => notify.error(cleanError(err)));
  });

  // Bloc du panneau Bifrost, ou image de l'Explorateur, glissé vers l'aperçu.
  // Le glisser natif d'une fenêtre vers le cadre de l'aperçu (autre origine, autre processus) n'est
  // pas fiable : pendant le glisser, un calque transparent couvre l'aperçu et reçoit le glisser ici ;
  // la page reçoit juste la position de la souris (runeViser) et calcule elle-même où ça tombe.
  const scene = $('#preview-stage');
  const cadre = $('#preview-frame');
  const calque = document.createElement('div');
  calque.id = 'preview-depot';
  calque.hidden = true;
  scene.appendChild(calque);
  let glisse = null; // { bloc } ou { fichier: true }
  const actif = () => previewPanel.visuel && previewPanel.ouvert;
  const BLOC = 'application/x-rune-bloc';
  function point(e) {
    const r = cadre.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    return x >= 0 && y >= 0 && x <= r.width && y <= r.height ? { x, y } : null;
  }
  function finir() {
    glisse = null;
    calque.hidden = true;
    if (previewPanel.ouvert) previewPanel.envoyer({ runeViser: null, runeApercuBloc: null });
  }
  document.addEventListener('dragstart', (e) => {
    const b = e.target.closest?.('.bf-bloc[data-bloc]');
    if (!b) return;
    // pas de text/plain : lâché dans le code, il s'écrirait tel quel (« bifrost-bloc:entete »)
    e.dataTransfer.setData(BLOC, b.dataset.bloc);
    e.dataTransfer.effectAllowed = 'copy';
    if (previewPanel.ouvert && !previewPanel.visuel) notify.info('Allume la loupe de l\'aperçu (mode visuel) pour déposer le bloc dans la page.');
    if (!actif()) return;
    const g = { bloc: b.dataset.bloc };
    glisse = g;
    calque.hidden = false;
    // le vrai bloc, transparent, à l'endroit où il tomberait (la page le place à chaque runeViser)
    bifrostPanel.apercuBloc(g.bloc).then((a) => { if (glisse === g) previewPanel.envoyer({ runeApercuBloc: { html: a.html, css: a.css } }); }).catch(() => {});
  });
  document.addEventListener('dragend', (e) => { if (e.target.closest?.('.bf-bloc[data-bloc]')) finir(); });
  // une image venue de l'Explorateur : le calque apparaît dès qu'elle entre dans la fenêtre
  window.addEventListener('dragenter', (e) => {
    if (glisse || !actif() || ![...(e.dataTransfer?.types || [])].includes('Files')) return;
    glisse = { fichier: true };
    calque.hidden = false;
  });
  window.addEventListener('dragleave', (e) => { if (glisse?.fichier && !e.relatedTarget) finir(); });
  window.addEventListener('drop', () => { if (glisse?.fichier) setTimeout(finir, 0); });
  // Bloc lâché dans le code : il s'insère sous la ligne visée (le curseur suit la souris pendant le glisser).
  const enCode = (e) => {
    if (![...(e.dataTransfer?.types || [])].includes(BLOC)) return null;
    const zone = e.target.closest?.('.editor-area');
    const group = zone && state.groups.find((g) => g.el.contains(zone));
    if (!group?.editor || !group.active || !/\.html?$/i.test(group.active.file.path)) return null;
    const cible = group.editor.getTargetAtClientPoint(e.clientX, e.clientY);
    return cible?.position ? { group, ligne: cible.position.lineNumber } : null;
  };
  document.addEventListener('dragover', (e) => {
    const c = enCode(e);
    if (!c) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    const ed = c.group.editor;
    ed.setPosition({ lineNumber: c.ligne, column: ed.getModel().getLineMaxColumn(c.ligne) });
  }, true);
  document.addEventListener('drop', (e) => {
    const c = enCode(e);
    if (!c) return;
    e.preventDefault();
    e.stopPropagation();
    const id = e.dataTransfer.getData(BLOC);
    const ed = c.group.editor;
    ed.setPosition({ lineNumber: c.ligne, column: ed.getModel().getLineMaxColumn(c.ligne) });
    ed.focus(); // cette colonne devient la colonne active : le bloc va dans son fichier
    if (id) bifrostPanel.insererBloc(id).catch((err) => notify.error(cleanError(err)));
  }, true);

  calque.addEventListener('dragover', (e) => {
    if (!glisse) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const p = point(e);
    previewPanel.envoyer({ runeViser: p ? { ...p, quoi: glisse.bloc ? 'bloc' : 'fichier', fond: e.shiftKey } : null });
  });
  calque.addEventListener('dragleave', (e) => { if (e.relatedTarget && !calque.contains(e.relatedTarget)) previewPanel.envoyer({ runeViser: null }); });
  calque.addEventListener('drop', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const g = glisse;
    const p = point(e);
    finir();
    if (!g || !p) return;
    if (g.bloc) return previewPanel.envoyer({ runeDeposer: { ...p, bloc: g.bloc } });
    const f = e.dataTransfer.files[0];
    if (!f) return;
    if (!/^image\//.test(f.type) || f.size > 20 * 1024 * 1024) return notify.info('Lâche une image (20 Mo au plus).');
    previewPanel.envoyer({ runeImage: { ...p, nom: f.name, donnees: await f.arrayBuffer(), fond: e.shiftKey } });
  });

  // Curseur dans le code de la page affichée → l'élément s'éclaire dans l'aperçu.
  // Seulement si l'aperçu montre bien ce texte (enregistré, ou brouillon envoyé pendant la frappe).
  let minuteur = null;
  function suivreCurseur(ed) {
    ed.onDidChangeCursorPosition(() => {
      if (!previewPanel.visuel || !previewPanel.ouvert || !pageAffichee) return;
      clearTimeout(minuteur);
      minuteur = setTimeout(() => {
        const file = state.files.get(pageAffichee);
        const model = ed.getModel();
        if (!file || model !== file.model || !ed.hasTextFocus()) return;
        if (isDirty(file) && state.config.previewLive === false) return;
        const b = BifrostFlags.baliseA(model.getValue(), model.getOffsetAt(ed.getPosition()));
        if (b) previewPanel.envoyer({ runeMontrer: b.debut });
      }, 200);
    });
  }
  const suivis = new WeakSet();
  const equiper = (ed) => { if (ed?.onDidChangeCursorPosition && !suivis.has(ed)) { suivis.add(ed); suivreCurseur(ed); } };
  const demarrer = () => { monaco.editor.getEditors?.().forEach(equiper); monaco.editor.onDidCreateEditor((ed) => setTimeout(() => equiper(ed), 0)); };
  if (window.monaco?.editor) demarrer();
  else pageReady.then(() => { const attendre = () => (window.monaco?.editor ? demarrer() : setTimeout(attendre, 100)); attendre(); });
  document.addEventListener('visuel-bascule', () => { pageAffichee = null; });

  return {
    choisirPosition, retoucherPage, dupliquer: (fichier, debut, tag) => dupliquer({ fichier, dupliquer: debut, tag }),
    supprimer: (fichier, debut, tag) => supprimer({ fichier, supprimer: debut, tag }),
    get dernier() { return dernier; }, get pageAffichee() { return pageAffichee; },
  };
})();
