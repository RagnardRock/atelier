// Ce qui sort de Drög :
// - des images PNG des pages (pleine hauteur), à la largeur d'un ordinateur, d'une tablette ou d'un téléphone ;
// - un PDF pour le client : toutes les pages, avec les annotations numérotées et leur texte ;
// - une présentation dans la fenêtre (les boutons et le menu mènent aux autres pages) ;
// - le site pour Rune : HTML, CSS, thème et images, déjà flaggés pour Bifrost.

const Exports = (() => {
  const api = window.drog;
  const E = () => App.etat;
  const RENDUS = [['final', 'Final'], ['maquette', 'Maquette (gris)'], ['croquis', 'Croquis']];

  function init() {
    $('#btn-exporter').addEventListener('click', (e) => menu(e.currentTarget));
    $('#btn-presenter').addEventListener('click', presenter);
  }

  function menu(ancre) {
    const r = ancre.getBoundingClientRect();
    const items = [
      ['file-media', 'Images PNG des pages', png],
      ['file-pdf', 'PDF pour le client', pdf],
      ['play', 'Présenter (F5)', presenter],
      null,
      ['symbol-namespace', 'Site pour Rune (flaggé Bifrost)', site],
    ];
    const m = el('div', { className: 'menu', style: `right:${Math.max(8, window.innerWidth - r.right)}px;top:${r.bottom + 6}px` },
      ...items.map((it) => (it ? el('button', { className: 'menu-item', onclick: () => { m.remove(); it[2](); } }, ico(it[0]), el('span', { textContent: it[1] })) : el('div', { className: 'menu-sep' }))));
    document.body.append(m);
    setTimeout(() => document.addEventListener('pointerdown', (e) => { if (!m.contains(e.target)) m.remove(); }, { once: true }), 0);
  }

  const nomFichier = (t) => Doc.slug(t, 'maquette');

  async function png() {
    const d = E().doc;
    const r = await Dialogs.form({
      title: 'Images PNG des pages',
      fields: [
        { key: 'pages', label: 'Pages', type: 'select', value: 'toutes', choices: [['toutes', 'Toutes les pages'], ['actuelle', `Seulement « ${App.page().nom} »`]] },
        { key: 'ecran', label: 'Largeur', type: 'select', value: E().ecran, choices: [['ordinateur', `Ordinateur (${d.largeur} px)`], ['tablette', 'Tablette (820 px)'], ['telephone', 'Téléphone (390 px)'], ['tous', 'Les trois']] },
        { key: 'rendu', label: 'Rendu', type: 'select', value: E().rendu, choices: RENDUS },
        { key: 'notes', label: 'Montrer les annotations', type: 'checkbox', value: false },
      ],
      okLabel: 'Choisir le dossier…',
    });
    if (!r) return;
    const dossier = await api.choisirDossier('Dossier où enregistrer les images');
    if (!dossier) return;
    const pages = r.pages === 'toutes' ? d.pages : [App.page()];
    const ecrans = r.ecran === 'tous' ? ['ordinateur', 'tablette', 'telephone'] : [r.ecran];
    const sep = api.platform === 'win32' ? '\\' : '/';
    let n = 0;
    try {
      for (const p of pages) {
        for (const ec of ecrans) {
          const largeur = ec === 'ordinateur' ? d.largeur : App.ECRANS[ec];
          const chemin = `${dossier}${sep}${nomFichier(d.nom)}-${nomFichier(p.nom)}${ecrans.length > 1 || ec !== 'ordinateur' ? `-${ec}` : ''}.png`;
          notify(`Image ${++n} sur ${pages.length * ecrans.length} : ${p.nom}…`, 'info', 1500);
          await api.exporterPng(chemin, Rendu.document(d, p, { rendu: r.rendu, notes: r.notes }), largeur);
        }
      }
      notify(`${n} image${n > 1 ? 's' : ''} enregistrée${n > 1 ? 's' : ''}`, 'success', 6000, [{ label: 'Ouvrir le dossier', run: () => api.montrer(dossier) }]);
    } catch (err) {
      notify(`Export des images impossible : ${err.message}`, 'error');
    }
  }

  async function pdf() {
    const d = E().doc;
    const r = await Dialogs.form({
      title: 'PDF pour le client',
      fields: [
        { key: 'rendu', label: 'Rendu', type: 'select', value: E().rendu, choices: RENDUS },
        { key: 'info', type: 'info', text: 'Toutes les pages, avec les annotations numérotées et leur texte sous chaque page.' },
      ],
      okLabel: 'Enregistrer…',
    });
    if (!r) return;
    const chemin = await api.choisirPdf(nomFichier(d.nom));
    if (!chemin) return;
    try {
      notify('Fabrication du PDF…', 'info', 1500);
      await api.exporterPdf(chemin, Rendu.pdf(d, { rendu: r.rendu }), d.largeur);
      notify('PDF enregistré', 'success', 6000, [{ label: 'Voir le fichier', run: () => api.montrer(chemin) }]);
    } catch (err) {
      notify(`Export du PDF impossible : ${err.message}`, 'error');
    }
  }

  async function site() {
    const d = E().doc;
    const alertes = Doc.verifier(d);
    if (alertes.length) {
      const c = await Dialogs.ask('Clés Bifrost à vérifier', `${alertes.map((a) => a.texte).join('\n')}\n\nExporter quand même ?`, [{ label: 'Corriger d\'abord', value: false }, { label: 'Exporter', value: true, primary: true }]);
      if (!c) return;
    }
    const dossier = await api.choisirDossier('Dossier du site (un dossier vide, ou celui d\'un export précédent)');
    if (!dossier) return;
    if (await api.dossierNonVide(dossier)) {
      const c = await Dialogs.ask('Dossier pas vide', 'Les pages, assets/style.css, assets/bf-theme.css et les images de la maquette remplaceront ceux du même nom. Les autres fichiers restent.', [{ label: 'Annuler', value: false }, { label: 'Remplacer', value: true, primary: true }]);
      if (!c) return;
    }
    try {
      const fichiers = Rendu.site(structuredClone(d));
      await api.exporterSite(dossier, fichiers);
      const ouvrir = await Dialogs.ask('Site exporté', `${d.pages.length} page${d.pages.length > 1 ? 's' : ''}, le style et le thème Bifrost sont prêts. Ouvrir le dossier dans Rune ?`, [{ label: 'Plus tard', value: 'non' }, { label: 'Voir le dossier', value: 'dossier' }, { label: 'Ouvrir dans Rune', value: 'rune', primary: true }]);
      if (ouvrir === 'dossier') api.montrer(dossier);
      if (ouvrir === 'rune') {
        const r = await api.ouvrirDansRune(dossier);
        if (!r.ouvert) notify('Rune n\'est pas installé sur ce PC (installe-le depuis Atelier).', 'warning', 8000, [{ label: 'Voir le dossier', run: () => api.montrer(dossier) }]);
      }
    } catch (err) {
      notify(`Export du site impossible : ${err.message}`, 'error');
    }
  }

  // --- Présentation ---
  let pres = null;
  function presenter() {
    if (!E().doc) return;
    const zone = $('#presentation');
    if (!pres) {
      const hote = $('#pres-page');
      const ombre = hote.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      const page = document.createElement('div');
      page.className = 'drog-page';
      ombre.append(style, page);
      // Seuls les liens sont interceptés : le menu ☰ et les champs d'un formulaire restent utilisables.
      ombre.addEventListener('click', (e) => {
        const chemin = e.composedPath();
        if (!chemin.some((x) => x.tagName === 'A')) return;
        e.preventDefault();
        const a = chemin.find((x) => x.dataset && x.dataset.page);
        if (a) montrer(a.dataset.page);
      });
      ombre.addEventListener('submit', (e) => { e.preventDefault(); notify('Dans le vrai site, ce message arrivera dans Bifrost.', 'info', 2500); });
      pres = { hote, style, page, pageId: null };
      $('#pres-fermer').addEventListener('click', fermer);
      $('#pres-avant').addEventListener('click', () => suivante(-1));
      $('#pres-apres').addEventListener('click', () => suivante(1));
      $('#pres-notes').addEventListener('click', () => { E().notes = !E().notes; montrer(pres.pageId); });
      for (const b of $$('#pres-ecran button')) b.addEventListener('click', () => { pres.ecran = b.dataset.ecran; montrer(pres.pageId); });
      document.addEventListener('keydown', (e) => {
        if (zone.hidden) return;
        if (e.key === 'Escape') fermer();
        else if (e.key === 'ArrowRight' || e.key === 'PageDown') suivante(1);
        else if (e.key === 'ArrowLeft' || e.key === 'PageUp') suivante(-1);
      });
    }
    pres.ecran = 'ordinateur';
    zone.hidden = false;
    montrer(App.page().id);
  }
  function montrer(id) {
    const d = E().doc;
    const p = d.pages.find((x) => x.id === id) || d.pages[0];
    pres.pageId = p.id;
    const r = Rendu.page(d, p, { mode: 'editeur', notes: E().notes });
    pres.style.textContent = `${Rendu.feuilleEditeur(d, r, E().rendu)}\n.drog-page [data-t=cadre]:empty { outline: none; }\n.drog-page a, .drog-page [data-page] { cursor: pointer; }`;
    pres.page.innerHTML = r.html;
    pres.hote.style.width = pres.ecran === 'ordinateur' ? '100%' : `${App.ECRANS[pres.ecran]}px`;
    $('#pres-titre').textContent = `${p.nom}  ·  ${d.pages.indexOf(p) + 1} / ${d.pages.length}`;
    $('#pres-notes').classList.toggle('on', E().notes);
    for (const b of $$('#pres-ecran button')) b.classList.toggle('on', b.dataset.ecran === pres.ecran);
    $('#pres-cadre').scrollTop = 0;
    Rendu.placerNotes(pres.page);
    const notes = p.notes.filter((n) => n.texte);
    $('#pres-liste-notes').hidden = !E().notes || !notes.length;
    $('#pres-liste-notes').replaceChildren(...p.notes.map((n, i) => (n.texte ? el('li', { value: i + 1, textContent: n.texte }) : null)).filter(Boolean));
  }
  function suivante(sens) {
    const l = E().doc.pages;
    const i = l.findIndex((p) => p.id === pres.pageId);
    montrer(l[(i + sens + l.length) % l.length].id);
  }
  function fermer() {
    $('#presentation').hidden = true;
    App.rafraichir();
  }

  return { init, presenter, png, pdf, site };
})();
