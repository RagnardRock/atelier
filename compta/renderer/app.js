// L'état de Fehu (les comptes ouverts, la vue, le mois, le filtre perso/pro) et ce qui le change :
// enregistrement automatique, historique (Ctrl+Z / Ctrl+Y), raccourcis, réglages.
// Chaque vue (tableau.js, operations.js, comptes.js, categories.js) se redessine après un changement.

const App = (() => {
  const api = window.fehu;
  const aujourdhui = () => new Date().toISOString().slice(0, 10);
  const etat = {
    d: null,
    vue: 'tableau',
    usage: 'tout',
    mois: aujourdhui().slice(0, 7),
  };
  const VUES = { tableau: () => Tableau, operations: () => Operations, comptes: () => Comptes, categories: () => Categories };
  let histoire = [], futur = [], derniereFusion = null;

  // --- Enregistrement automatique ---
  // Une demi-seconde après le dernier changement, fehu.json est réécrit (main.js garde une copie par jour).
  let minuterie = null, enCours = Promise.resolve();
  function planifier() {
    clearTimeout(minuterie);
    minuterie = setTimeout(enregistrer, 500);
  }
  function enregistrer() {
    clearTimeout(minuterie);
    minuterie = null;
    const texte = JSON.stringify(etat.d);
    enCours = enCours.then(() => api.ecrireDonnees(texte)).catch((err) => notify(`Impossible d'enregistrer tes comptes : ${cleanError(err)}`, 'error'));
    return enCours;
  }
  const enAttente = () => minuterie !== null;

  // Changer les données : fn(d) les modifie. fusion (une clé) regroupe les petits changements rapprochés
  // d'un même champ (on tape un nom) en une seule étape d'historique.
  function changer(fn, { fusion = null, redessiner = true } = {}) {
    const maintenant = Date.now();
    if (!(fusion && derniereFusion && derniereFusion.cle === fusion && maintenant - derniereFusion.t < 1500)) {
      histoire.push(JSON.stringify(etat.d));
      if (histoire.length > 60) histoire.shift();
      futur = [];
    }
    derniereFusion = fusion ? { cle: fusion, t: maintenant } : null;
    const r = fn(etat.d);
    planifier();
    if (redessiner) rafraichir();
    return r;
  }
  function annuler() {
    if (!histoire.length) return notify('Rien à annuler');
    futur.push(JSON.stringify(etat.d));
    etat.d = JSON.parse(histoire.pop());
    derniereFusion = null;
    planifier();
    rafraichir();
  }
  function refaire() {
    if (!futur.length) return notify('Rien à refaire');
    histoire.push(JSON.stringify(etat.d));
    etat.d = JSON.parse(futur.pop());
    planifier();
    rafraichir();
  }

  // --- Affichage ---
  function rafraichir() {
    const sansCompte = !etat.d.comptes.length;
    $('#accueil').hidden = !sansCompte;
    $('#contenu').hidden = sansCompte;
    $('#vues').hidden = sansCompte;
    $('#seg-usage').hidden = sansCompte;
    for (const b of $$('#vues button')) b.classList.toggle('on', b.dataset.vue === etat.vue);
    for (const b of $$('#seg-usage button')) b.classList.toggle('on', b.dataset.usage === etat.usage);
    for (const v of $$('.vue')) v.classList.toggle('on', v.id === `vue-${etat.vue}`);
    const aClasser = etat.d.operations.filter((o) => !o.categorie).length;
    $('#badge-a-classer').hidden = !aClasser;
    $('#badge-a-classer').textContent = aClasser > 999 ? '999+' : aClasser;
    $('#btn-annuler').disabled = !histoire.length;
    $('#btn-refaire').disabled = !futur.length;
    if (!sansCompte) VUES[etat.vue]().afficher($(`#vue-${etat.vue}`));
  }
  function aller(vue, options = {}) {
    etat.vue = vue;
    if (vue === 'operations' && options.filtres) Operations.filtrer(options.filtres);
    api.writeConfig({ vue }).catch(() => {});
    rafraichir();
    $(`#vue-${vue}`).scrollTop = 0;
  }
  function choisirUsage(u) {
    etat.usage = u;
    rafraichir();
  }
  function choisirMois(m) {
    etat.mois = m;
    rafraichir();
  }

  // --- Réglages (roue crantée, Ctrl+,) ---
  const ACCENTS = ['#f0c75e', '#3fb98f', '#5ad1e6', '#8b7cf6', '#ff7a3d', '#ff7aa8', '#f5f5f5'];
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
    const { dossier } = await api.lireDonnees().catch(() => ({ dossier: '' }));
    const pastilles = el('div', { className: 'accent-swatches' });
    const boutonsDonnees = el('div', { className: 'accent-swatches' },
      el('button', { type: 'button', className: 'button small', onclick: () => api.montrerDonnees() }, ico('folder-opened'), ' Ouvrir le dossier'),
      el('button', { type: 'button', className: 'button small', onclick: changerDossier }, ico('folder'), ' Changer de dossier…'),
      el('button', { type: 'button', className: 'button small', onclick: restaurer }, ico('history'), ' Revenir à une sauvegarde…'));
    const v = await Dialogs.form({
      title: 'Réglages de Fehu',
      okLabel: 'Enregistrer',
      width: 560,
      fields: [
        { key: 'accentColor', label: 'Couleur d\'accent', type: 'color', value: config.accentColor || ACCENTS[0] },
        { type: 'element', element: pastilles },
        { key: 'glass', label: 'Verre dépoli (glassmorphism)', type: 'checkbox', value: config.glass !== false },
        { key: 'windowBlur', label: blurOk ? 'Flou de Windows 11 derrière la fenêtre' : 'Flou de Windows 11 (non disponible ici)', type: 'checkbox', value: Boolean(config.windowBlur) },
        { type: 'info', text: `Tes comptes sont dans :\n${dossier}\\fehu.json\nUne copie est gardée chaque jour (30 jours) dans le sous-dossier « sauvegardes ».` },
        { type: 'element', element: boutonsDonnees },
        { type: 'info', text: `Fehu ${version}` },
      ],
      onInput(values, f) {
        if (!pastilles.childElementCount) for (const c of ACCENTS) pastilles.append(el('button', { type: 'button', className: 'mini-swatch', style: `background:${c}`, onclick: () => f.setValue('accentColor', c) }));
        document.documentElement.style.setProperty('--accent', values.accentColor);
        document.body.classList.toggle('glass', values.glass);
      },
    });
    const c = v ? await api.writeConfig(v) : config;
    if (await appliquerTheme(c)) notify('Le flou de Windows 11 sera actif au prochain démarrage de Fehu.', 'info', 6000);
  }
  async function changerDossier() {
    await enregistrer();
    const r = await api.changerDossier();
    if (!r) return;
    Dialogs.close?.(null);
    await charger();
    notify(r.existait ? `Fehu utilise maintenant les comptes déjà présents dans ${r.dossier}.` : `Tes comptes sont maintenant gardés dans ${r.dossier}.`, 'success', 6000);
  }
  async function restaurer() {
    const liste = await api.sauvegardes();
    if (!liste.length) return notify('Pas encore de sauvegarde : la première est faite demain, au premier changement.');
    Dialogs.close?.(null);
    const v = await Dialogs.form({
      title: 'Revenir à une sauvegarde',
      okLabel: 'Revenir à cette sauvegarde',
      fields: [
        { key: 'nom', label: 'Sauvegarde du', type: 'select', choices: liste.map((s) => [s.nom, Modele.dateCourte(s.jour)]), value: liste[0].nom },
        { type: 'info', text: 'Tes comptes reviennent à l\'état de ce jour-là. Ctrl+Z annule si tu changes d\'avis.' },
      ],
    });
    if (!v) return;
    const d = Modele.normaliser(await api.restaurer(v.nom));
    changer((donnees) => Object.assign(donnees, d));
    notify('Sauvegarde reprise.', 'success');
  }

  // --- Raccourcis ---
  function clavier(e) {
    const ctrl = e.ctrlKey || e.metaKey;
    if (Dialogs.isOpen()) return;
    const k = e.key.toLowerCase();
    const dansChamp = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    if (ctrl && k === ',') { e.preventDefault(); reglages(); return; }
    if (ctrl && k === 'i') { e.preventDefault(); Import.lancer(); return; }
    if (ctrl && ['1', '2', '3', '4'].includes(e.key) && etat.d.comptes.length) { e.preventDefault(); aller(['tableau', 'operations', 'comptes', 'categories'][+e.key - 1]); return; }
    if (ctrl && k === 'f' && etat.d.comptes.length) { e.preventDefault(); if (etat.vue !== 'operations') aller('operations'); $('#recherche-ops')?.focus(); return; }
    if (dansChamp) return;
    if (ctrl && k === 'z' && !e.shiftKey) { e.preventDefault(); annuler(); return; }
    if (ctrl && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); refaire(); }
  }

  async function charger() {
    const r = await api.lireDonnees();
    if (r.abime) notify(`Le fichier de tes comptes était abîmé. Il a été mis de côté (${r.abime}) : tu peux revenir à une sauvegarde dans les réglages.`, 'error');
    etat.d = Modele.normaliser(r.donnees || Modele.nouveau());
    histoire = [];
    futur = [];
    rafraichir();
  }

  // Avant de fermer (ou de s'installer pour une mise à jour) : écrire ce qui attend encore.
  async function avantMiseAJour() {
    if (enAttente()) await enregistrer();
    await enCours;
    return true;
  }

  async function init() {
    await appliquerTheme(await api.readConfig().catch(() => ({})));
    const config = await api.readConfig().catch(() => ({}));
    if (VUES[config.vue]) etat.vue = config.vue;
    $('#version').textContent = await api.version().catch(() => '');
    for (const b of $$('#vues button')) b.addEventListener('click', () => aller(b.dataset.vue));
    for (const b of $$('#seg-usage button')) b.addEventListener('click', () => choisirUsage(b.dataset.usage));
    $('#btn-annuler').addEventListener('click', annuler);
    $('#btn-refaire').addEventListener('click', refaire);
    $('#btn-importer').addEventListener('click', () => Import.lancer());
    $('#btn-reglages').addEventListener('click', reglages);
    $('#accueil-compte').addEventListener('click', () => Fenetres.compte());
    $('#accueil-importer').addEventListener('click', () => Import.lancer());
    document.addEventListener('keydown', clavier);
    api.onAvantFermeture(async () => { await avantMiseAJour(); api.fermer(); });
    await charger();
  }

  return {
    etat, changer, rafraichir, aller, choisirMois, choisirUsage, annuler, refaire, enregistrer, avantMiseAJour, aujourdhui,
    get d() { return etat.d; },
    _init: init,
  };
})();

App._init();
