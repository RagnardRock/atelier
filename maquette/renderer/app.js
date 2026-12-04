// L'état de Drög (la maquette ouverte, la page, la sélection, l'outil) et ce qui le change :
// historique (Ctrl+Z / Ctrl+Y), fichiers (nouveau, ouvrir, enregistrer), raccourcis clavier.
// La toile (toile.js) et les panneaux (panneaux.js) se redessinent après chaque changement.

const App = (() => {
  const api = window.drog;
  const ECRANS = { ordinateur: 1280, tablette: 820, telephone: 390 };
  const etat = {
    doc: null,
    pageId: null,
    sel: null, // id d'un élément, ou 'note:<id>'
    outil: 'selection',
    forme: 'rect',
    rendu: 'final',
    ecran: 'ordinateur',
    zoom: 1,
    notes: true,
    chemin: null,
    modifie: false,
  };
  let histoire = [], futur = [], derniereFusion = null;

  const page = () => etat.doc.pages.find((p) => p.id === etat.pageId) || etat.doc.pages[0];
  const largeurEcran = () => (etat.ecran === 'ordinateur' ? etat.doc.largeur || 1280 : ECRANS[etat.ecran]);
  const selection = () => {
    if (!etat.sel || String(etat.sel).startsWith('note:')) return null;
    return Doc.trouver(page().racine, etat.sel);
  };
  const noteChoisie = () => (String(etat.sel || '').startsWith('note:') ? page().notes.find((n) => `note:${n.id}` === etat.sel) : null);

  // L'historique garde tout sauf les images (lourdes, et jamais modifiées en place).
  const instantane = () => JSON.stringify({ ...etat.doc, images: undefined, pageId: etat.pageId });
  function restaurer(texte) {
    const d = JSON.parse(texte);
    etat.pageId = d.pageId;
    delete d.pageId;
    etat.doc = { ...d, images: etat.doc.images };
    if (!page() || !Doc.trouver(page().racine, etat.sel)) etat.sel = null;
    marquerModifie();
    rafraichir();
  }

  // Changer la maquette : fn(doc) la modifie ; fusion (une clé) regroupe les petits changements
  // rapprochés d'un même réglage (un curseur qu'on fait glisser) en une seule étape d'historique.
  function changer(fn, { fusion = null, redessiner = true } = {}) {
    const maintenant = Date.now();
    if (!(fusion && derniereFusion && derniereFusion.cle === fusion && maintenant - derniereFusion.t < 900)) {
      histoire.push(instantane());
      if (histoire.length > 150) histoire.shift();
      futur = [];
    }
    derniereFusion = fusion ? { cle: fusion, t: maintenant } : null;
    fn(etat.doc);
    marquerModifie();
    if (redessiner) rafraichir();
  }
  function annuler() {
    if (!histoire.length) return notify('Rien à annuler');
    futur.push(instantane());
    restaurer(histoire.pop());
  }
  function refaire() {
    if (!futur.length) return notify('Rien à refaire');
    histoire.push(instantane());
    restaurer(futur.pop());
  }

  function marquerModifie(v = true) {
    etat.modifie = v;
    api.signalerModifie(v);
    titre();
  }
  function titre() {
    const nom = etat.doc ? etat.doc.nom : '';
    $('#doc-nom').textContent = nom;
    $('#doc-modifie').hidden = !etat.modifie;
    document.title = `${etat.modifie ? '• ' : ''}${nom} – Drög`;
  }

  function rafraichir() {
    if (!etat.doc) return;
    Toile.rendre();
    Panneaux.rendre();
    for (const b of $$('#outils [data-outil]')) b.classList.toggle('on', b.dataset.outil === etat.outil);
    for (const b of $$('#seg-rendu button')) b.classList.toggle('on', b.dataset.rendu === etat.rendu);
    for (const b of $$('#seg-ecran button')) b.classList.toggle('on', b.dataset.ecran === etat.ecran);
    $('#btn-notes').classList.toggle('on', etat.notes);
    $('#zoom').textContent = `${Math.round(etat.zoom * 100)} %`;
  }
  // Ne redessiner que les panneaux (pendant qu'on tape dans l'inspecteur).
  function selectionner(id) {
    etat.sel = id;
    Toile.dessinerSelection();
    Panneaux.rendre();
  }
  function choisirOutil(outil) {
    etat.outil = outil;
    for (const b of $$('#outils [data-outil]')) b.classList.toggle('on', b.dataset.outil === outil);
    Toile.curseur();
  }
  function allerPage(id) {
    etat.pageId = id;
    etat.sel = null;
    rafraichir();
    $('#toile').scrollTop = 0;
  }

  // --- Fichiers ---
  function charger(doc, chemin) {
    etat.doc = Doc.normaliser(doc);
    etat.pageId = etat.doc.pages[0].id;
    etat.sel = null;
    etat.chemin = chemin || null;
    histoire = [];
    futur = [];
    $('#accueil').hidden = true;
    $('#espace').hidden = false;
    marquerModifie(false);
    rafraichir();
    Toile.ajuster();
  }
  async function nouveau() {
    if (!(await confirmerPerte())) return;
    const r = await Dialogs.form({
      title: 'Nouvelle maquette',
      fields: [
        { key: 'nom', label: 'Nom du site', type: 'text', value: 'Nouveau site' },
        { key: 'depart', label: 'Pour commencer', type: 'select', value: 'vitrine', choices: [['vitrine', 'Un site vitrine esquissé (entête, accroche, services, contact)'], ['vide', 'Une page vide']] },
      ],
      okLabel: 'Créer',
    });
    if (!r) return;
    charger(Modeles[r.depart === 'vide' ? 'vide' : 'vitrine'](r.nom.trim() || 'Nouveau site'));
  }
  async function ouvrir(chemin) {
    if (!(await confirmerPerte())) return;
    try {
      const r = chemin ? await api.lire(chemin) : await api.ouvrir();
      if (r) charger(r.doc, r.chemin);
    } catch (err) {
      notify(err.message, 'error');
    }
  }
  async function enregistrer(sous = false) {
    if (!etat.doc) return false;
    Toile.finirEdition();
    try {
      const chemin = await api.enregistrer(sous ? null : etat.chemin, JSON.stringify(etat.doc), etat.doc.nom);
      if (!chemin) return false;
      etat.chemin = chemin;
      marquerModifie(false);
      notify('Maquette enregistrée', 'success', 1800);
      return true;
    } catch (err) {
      notify(`Enregistrement impossible : ${err.message}`, 'error');
      return false;
    }
  }
  async function confirmerPerte() {
    if (!etat.doc || !etat.modifie) return true;
    const c = await Dialogs.ask('Maquette non enregistrée', 'Enregistrer les changements avant de continuer ?', [
      { label: 'Annuler', value: 'annuler' }, { label: 'Ne pas enregistrer', value: 'non' }, { label: 'Enregistrer', value: 'oui', primary: true },
    ]);
    if (c === 'oui') return enregistrer();
    return c === 'non';
  }

  async function accueil() {
    const recents = await api.recents().catch(() => []);
    const liste = $('#accueil-recents');
    liste.replaceChildren(...recents.map((c) => el('button', { className: 'recent', title: c, onclick: () => ouvrir(c) }, ico('file'), el('span', { textContent: c.split(/[\\/]/).pop().replace(/\.drog$/i, '') }), el('small', { textContent: c }))));
    $('#accueil-recents-titre').hidden = !recents.length;
  }

  // --- Presse-papiers interne (copier / coller des éléments, même entre pages) ---
  let pressePapiers = null;
  function copier() {
    const s = selection();
    if (s && s.parent) pressePapiers = structuredClone(s.n);
  }
  function coller() {
    if (!pressePapiers) return;
    const s = selection();
    changer(() => {
      const c = Doc.copier(pressePapiers);
      let cible = page().racine;
      if (s && s.n.type === 'cadre') cible = s.n;
      else if (s && s.parent) cible = s.parent;
      if (cible === page().racine && c.type !== 'cadre') {
        const sec = Doc.section();
        page().racine.enfants.push(sec);
        cible = sec;
      }
      if (cible.disposition === 'libre') { c.x = borne(c.x + 2, 0, 95); c.y += 20; }
      cible.enfants.push(c);
      etat.sel = c.id;
    });
  }
  function dupliquer() {
    const s = selection();
    if (!s || !s.parent) return;
    changer(() => {
      const c = Doc.copier(s.n);
      if (s.parent.disposition === 'libre') { c.x = borne(c.x + 2, 0, 95); c.y += 20; }
      s.parent.enfants.splice(s.parent.enfants.indexOf(s.n) + 1, 0, c);
      etat.sel = c.id;
    });
  }
  function supprimer() {
    const note = noteChoisie();
    if (note) return changer(() => { page().notes = page().notes.filter((n) => n !== note); etat.sel = null; });
    const s = selection();
    if (!s || !s.parent) return;
    changer(() => {
      s.parent.enfants.splice(s.parent.enfants.indexOf(s.n), 1);
      etat.sel = s.parent === page().racine ? null : s.parent.id;
    });
  }
  function deplacerOrdre(sens) {
    const s = selection();
    if (!s || !s.parent) return;
    const l = s.parent.enfants, i = l.indexOf(s.n), j = i + sens;
    if (j < 0 || j >= l.length) return;
    changer(() => { l.splice(i, 1); l.splice(j, 0, s.n); });
  }
  // Flèches : déplacer d'1 px (10 avec Maj) un élément placé librement.
  function pousser(dx, dy) {
    const s = selection();
    if (!s || !s.parent || s.parent.disposition !== 'libre') return;
    const lp = Toile.largeurInterieure(s.parent.id) || 1000;
    changer(() => { s.n.x = arrondi(s.n.x + (dx / lp) * 100); s.n.y = Math.max(0, s.n.y + dy); }, { fusion: `pousser-${s.n.id}` });
  }

  // --- Raccourcis ---
  const OUTILS_TOUCHES = { v: 'selection', h: 'main', f: 'cadre', u: 'forme', t: 'texte', k: 'image', b: 'bouton', m: 'menu', g: 'formulaire', p: 'note' };
  function clavier(e) {
    if (!etat.doc || Dialogs.isOpen() || !$('#presentation').hidden) return;
    const saisie = e.target.closest('input, textarea, select, [contenteditable]') || Toile.enEdition();
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (ctrl && k === 's') { e.preventDefault(); enregistrer(e.shiftKey); return; }
    if (ctrl && k === 'o') { e.preventDefault(); ouvrir(); return; }
    if (ctrl && k === 'n') { e.preventDefault(); nouveau(); return; }
    if (e.key === 'F5') { e.preventDefault(); Exports.presenter(); return; }
    if (ctrl && e.key === ',') { e.preventDefault(); reglages(); return; }
    if (saisie) return;
    if (ctrl && k === 'z') { e.preventDefault(); e.shiftKey ? refaire() : annuler(); return; }
    if (ctrl && k === 'y') { e.preventDefault(); refaire(); return; }
    if (ctrl && k === 'd') { e.preventDefault(); dupliquer(); return; }
    if (ctrl && k === 'c') { copier(); return; }
    if (ctrl && k === 'v') { e.preventDefault(); coller(); return; }
    if (ctrl && k === '0') { e.preventDefault(); Toile.ajuster(); return; }
    if (ctrl && (k === '+' || k === '=')) { e.preventDefault(); Toile.zoomer(etat.zoom * 1.2); return; }
    if (ctrl && (k === '-' || k === '6')) { e.preventDefault(); Toile.zoomer(etat.zoom / 1.2); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); supprimer(); return; }
    if (e.key === 'Escape') {
      const s = selection();
      if (etat.outil !== 'selection') choisirOutil('selection');
      else selectionner(s && s.parent && s.parent !== page().racine ? s.parent.id : null);
      return;
    }
    if (e.key === 'Enter') { Toile.editerTexte(etat.sel); return; }
    const fl = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (fl) { e.preventDefault(); const m = e.shiftKey ? 10 : 1; pousser(fl[0] * m, fl[1] * m); return; }
    if (!ctrl && !e.altKey && OUTILS_TOUCHES[k]) { choisirOutil(OUTILS_TOUCHES[k]); return; }
    if (e.key === ' ') { e.preventDefault(); Toile.espace(true); }
  }

  // --- Réglages (roue crantée, Ctrl+,) : les mêmes que les autres outils ---
  const ACCENTS = ['#5ad1e6', '#8b7cf6', '#ff7a3d', '#e0a526', '#ff7aa8', '#4ade80', '#f5f5f5'];
  async function appliquerTheme(c) {
    if (c.accentColor) document.documentElement.style.setProperty('--accent', c.accentColor);
    document.body.classList.toggle('glass', c.glass !== false);
    const r = await api.setWindowTheme({ glass: c.glass !== false, blur: Boolean(c.windowBlur) }).catch(() => null);
    document.body.classList.toggle('window-blur', Boolean(r && r.blur));
    return Boolean(r && r.needsRestart);
  }
  async function reglages() {
    if (Dialogs.isOpen()) return;
    const config = await api.readConfig();
    const blurOk = await api.blurSupported().catch(() => false);
    const version = await api.version().catch(() => '');
    const bf = await api.bifrostEtat().catch(() => null);
    const pastilles = el('div', { className: 'accent-swatches' });
    const v = await Dialogs.form({
      title: 'Réglages de Drög',
      okLabel: 'Enregistrer',
      width: 480,
      fields: [
        { key: 'accentColor', label: 'Couleur d\'accent', type: 'color', value: config.accentColor || ACCENTS[0] },
        { type: 'element', element: pastilles },
        { key: 'glass', label: 'Verre dépoli (glassmorphism)', type: 'checkbox', value: config.glass !== false },
        { key: 'windowBlur', label: blurOk ? 'Flou de Windows 11 derrière la fenêtre' : 'Flou de Windows 11 (non disponible ici)', type: 'checkbox', value: Boolean(config.windowBlur) },
        { type: 'info', text: `Bifrost : ${bf && bf.connecte ? `connecté à ${bf.serveur}${bf.source === 'rune' ? ' (compte de Rune)' : ''}` : 'pas connecté (onglet Blocs, à gauche)'}.\n\nDrög ${version}.` },
      ],
      onInput(values, f) {
        if (!pastilles.childElementCount) for (const c of ACCENTS) pastilles.append(el('button', { type: 'button', className: 'mini-swatch', style: `background:${c}`, onclick: () => f.setValue('accentColor', c) }));
        document.documentElement.style.setProperty('--accent', values.accentColor);
        document.body.classList.toggle('glass', values.glass);
      },
    });
    const c = v ? await api.writeConfig(v) : config;
    if (await appliquerTheme(c)) notify('Le flou de Windows 11 sera actif au prochain démarrage de Drög.', 'info', 6000);
  }

  async function init() {
    // Thème (accent, verre, flou de Windows 11) comme les autres outils.
    await appliquerTheme(await api.readConfig().catch(() => ({})));
    $('#btn-reglages').addEventListener('click', reglages);
    $('#version').textContent = await api.version().catch(() => '');
    Toile.init();
    Panneaux.init();
    Exports.init();
    // Barre d'outils
    for (const b of $$('#outils [data-outil]')) b.addEventListener('click', () => (b.dataset.outil === 'forme' && etat.outil === 'forme' ? Panneaux.menuFormes(b) : choisirOutil(b.dataset.outil)));
    $('#outils [data-outil=forme]').addEventListener('contextmenu', (e) => { e.preventDefault(); Panneaux.menuFormes(e.currentTarget); });
    for (const b of $$('#seg-rendu button')) b.addEventListener('click', () => { etat.rendu = b.dataset.rendu; rafraichir(); });
    for (const b of $$('#seg-ecran button')) b.addEventListener('click', () => { etat.ecran = b.dataset.ecran; rafraichir(); Toile.ajuster(); $('#toile').scrollTop = 0; });
    $('#btn-notes').addEventListener('click', () => { etat.notes = !etat.notes; rafraichir(); });
    $('#btn-nouveau').addEventListener('click', nouveau);
    $('#btn-ouvrir').addEventListener('click', () => ouvrir());
    $('#btn-enregistrer').addEventListener('click', () => enregistrer());
    $('#btn-annuler').addEventListener('click', annuler);
    $('#btn-refaire').addEventListener('click', refaire);
    $('#accueil-nouveau').addEventListener('click', nouveau);
    $('#accueil-ouvrir').addEventListener('click', () => ouvrir());
    $('#zoom').addEventListener('click', () => Toile.ajuster());
    document.addEventListener('keydown', clavier);
    document.addEventListener('keyup', (e) => { if (e.key === ' ') Toile.espace(false); });
    api.onFichierExterne((c) => ouvrir(c));
    // Une photo retouchée dans Skald (enregistrée là-bas) remplace celle de la maquette.
    api.onImageRetouchee((id, data) => {
      if (!etat.doc || !etat.doc.images[id]) return;
      etat.doc.images[id] = { ...etat.doc.images[id], data };
      marquerModifie();
      rafraichir();
      notify('Photo mise à jour depuis Skald', 'success', 1600);
    });
    api.onEnregistrerPuisFermer(async () => { if (await enregistrer()) api.fermer(); });
    const demarrage = await api.demarrage().catch(() => null);
    if (demarrage) await ouvrir(demarrage);
    else await accueil();
  }

  return {
    etat, ECRANS, page, largeurEcran, selection, noteChoisie, changer, annuler, refaire, rafraichir, selectionner, choisirOutil,
    allerPage, nouveau, ouvrir, enregistrer, dupliquer, supprimer, deplacerOrdre, copier, coller, init, titre, marquerModifie,
  };
})();

window.addEventListener('DOMContentLoaded', () => App.init());
