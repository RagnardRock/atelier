// L'interface de l'appli Bifrost : la barre du haut qui pilote la page de Bifrost (<webview id="page">).
// Tout ce que fait la page (connexion, éditeur, espace dev…) vient du serveur de Bifrost : l'appli
// n'y touche pas. Voir ../main.js pour ce que la page a le droit d'ouvrir.

const api = window.bifrost;
const App = (() => {
  const vue = $('#page');
  let adresse = '';   // ton Bifrost, https://bifrost.ragnardrock.fr par défaut (Réglages)
  let prete = false;  // la <webview> est attachée : ses fonctions (goBack…) sont utilisables
  let enPanne = false;

  // --- Barre du haut ---
  function majBarre() {
    if (!prete) return;
    $('#btn-precedent').disabled = !vue.canGoBack();
    $('#btn-suivant').disabled = !vue.canGoForward();
    let u;
    try { u = new URL(vue.getURL()); } catch { return; }
    $('#adresse-hote').textContent = u.host;
    $('#adresse-chemin').textContent = u.pathname === '/' ? '' : `${u.pathname}${u.search}`;
    $('#adresse').title = `${u.href}\nClic : copier l'adresse`;
    api.pageVue(u.href);
  }

  const pageActuelle = () => (prete ? vue.getURL() : adresse);
  const accueil = () => { masquerPanne(); vue.loadURL(adresse); };
  const recharger = () => { masquerPanne(); prete && vue.reload(); };

  // --- Bifrost ne répond pas ---
  function montrerPanne(texte) {
    enPanne = true;
    $('#hors-ligne-texte').textContent = texte;
    $('#hors-ligne').hidden = false;
  }
  function masquerPanne() {
    enPanne = false;
    $('#hors-ligne').hidden = true;
  }

  // --- Réglages ---
  const ACCENTS = ['#a78bfa', '#e07a4a', '#5ad1e6', '#e0a526', '#ff7aa8', '#4ade80', '#f5f5f5'];
  async function appliquerTheme(c) {
    if (c.accentColor) document.documentElement.style.setProperty('--accent', c.accentColor);
    document.body.classList.toggle('glass', c.glass !== false);
    const r = await api.setWindowTheme({ glass: c.glass !== false, blur: Boolean(c.windowBlur) }).catch(() => null);
    document.body.classList.toggle('window-blur', Boolean(r && r.blur));
    return Boolean(r && r.needsRestart);
  }
  async function reglages() {
    if (Dialogs.isOpen && Dialogs.isOpen()) return;
    const { config } = await api.readConfig();
    const version = await api.version();
    const blurOk = await api.blurSupported().catch(() => false);
    const pastilles = el('div', { className: 'accent-swatches' });
    const r = await Dialogs.form({
      title: 'Réglages de l\'appli Bifrost',
      width: 480,
      okLabel: 'Enregistrer',
      fields: [
        { key: 'adresse', label: 'Adresse de Bifrost', type: 'text', value: config.adresse },
        { key: 'rouvrir', label: 'Rouvrir la dernière page vue au démarrage', type: 'checkbox', value: config.rouvrir },
        { key: 'accentColor', label: 'Couleur d\'accent', type: 'color', value: config.accentColor || ACCENTS[0] },
        { type: 'element', element: pastilles },
        { key: 'glass', label: 'Verre dépoli (glassmorphism)', type: 'checkbox', value: config.glass !== false },
        { key: 'windowBlur', label: blurOk ? 'Flou de Windows 11 derrière la barre' : 'Flou de Windows 11 (non disponible ici)', type: 'checkbox', value: Boolean(config.windowBlur) },
        { type: 'info', text: `Ta connexion à Bifrost est gardée sur ce PC (Déconnexion, dans Bifrost, pour la quitter).\nZoom : Ctrl+molette, Ctrl+plus / moins, Ctrl+0.\nAppli Bifrost ${version}. Bifrost lui-même se met à jour tout seul sur le serveur.` },
      ],
      onInput(values, f) {
        if (!pastilles.childElementCount) for (const c of ACCENTS) pastilles.append(el('button', { type: 'button', className: 'mini-swatch', style: `background:${c}`, onclick: () => f.setValue('accentColor', c) }));
        document.documentElement.style.setProperty('--accent', values.accentColor);
      },
    });
    if (!r) { appliquerTheme(config); return; }
    try {
      const avant = config.adresse;
      const c = await api.writeConfig({ adresse: r.adresse, rouvrir: r.rouvrir, accentColor: r.accentColor, glass: r.glass, windowBlur: r.windowBlur });
      if (await appliquerTheme(c)) notify('Le flou de Windows 11 sera actif au prochain démarrage de l\'appli.', 'info', 6000);
      if (c.adresse !== avant) {
        adresse = c.adresse;
        notify(`Adresse enregistrée : ${adresse}`, 'success');
        accueil();
      }
    } catch (err) {
      notify(cleanError(err), 'error');
    }
  }

  // --- Démarrage ---
  async function demarrer() {
    api.onError((message) => notify(message, 'error'));
    api.readConfig().then(({ config }) => appliquerTheme(config)).catch(() => {});
    const d = await api.demarrage();
    adresse = d.adresse;
    $('#adresse-hote').textContent = new URL(adresse).host;

    vue.addEventListener('dom-ready', () => {
      if (!prete) vue.setZoomLevel(d.zoom || 0);
      prete = true;
      majBarre();
    });
    // Un chargement raté affiche quand même une page d'erreur (vide), puis « did-finish-load » :
    // echec retient que ce chargement-là a raté, pour ne pas cacher l'écran « ne répond pas ».
    let echec = false;
    vue.addEventListener('did-start-loading', () => { echec = false; document.body.classList.add('charge'); });
    vue.addEventListener('did-stop-loading', () => { document.body.classList.remove('charge'); majBarre(); });
    vue.addEventListener('did-navigate', majBarre);
    // Bifrost est une appli Vue : la plupart des changements de page se font sans recharger.
    vue.addEventListener('did-navigate-in-page', (e) => { if (e.isMainFrame) majBarre(); });
    vue.addEventListener('page-title-updated', (e) => { document.title = e.title ? `${e.title} · Bifrost` : 'Bifrost'; });
    vue.addEventListener('did-fail-load', (e) => {
      // -3 = chargement interrompu (un clic sur un autre lien) : ce n'est pas une panne.
      if (!e.isMainFrame || e.errorCode === -3) return;
      echec = true;
      montrerPanne(`${new URL(e.validatedURL || adresse).host} : ${e.errorDescription || `erreur ${e.errorCode}`}`);
    });
    vue.addEventListener('did-finish-load', () => { if (enPanne && !echec) masquerPanne(); });
    // Si la page de Bifrost plante (rare), on la recharge au lieu de laisser un écran vide.
    vue.addEventListener('render-process-gone', (e) => {
      if (e.details?.reason === 'clean-exit') return;
      notify('La page de Bifrost s\'est arrêtée : rechargement.', 'warning');
      setTimeout(recharger, 500);
    });
    vue.src = d.page;

    $('#btn-precedent').onclick = () => prete && vue.goBack();
    $('#btn-suivant').onclick = () => prete && vue.goForward();
    $('#btn-recharger').onclick = recharger;
    $('#btn-accueil').onclick = accueil;
    $('#btn-reessayer').onclick = recharger;
    $('#btn-hors-ligne-reglages').onclick = reglages;
    $('#btn-reglages').onclick = reglages;
    $('#btn-navigateur').onclick = () => api.ouvrirNavigateur(pageActuelle()).catch((err) => notify(cleanError(err), 'error'));
    $('#btn-fenetre').onclick = () => api.nouvelleFenetre(pageActuelle()).catch((err) => notify(cleanError(err), 'error'));
    $('#adresse').onclick = async () => {
      await api.copierTexte(pageActuelle());
      notify('Adresse de la page copiée.', 'success', 2500);
    };
    api.onRaccourci((quoi) => { if (quoi === 'reglages') reglages(); });
    api.onTelechargement(({ nom }) => notify(`${nom} est enregistré.`, 'success', 6000));

    // Les mêmes raccourcis quand c'est la barre du haut qui a le focus (dans la page, voir main.js).
    document.addEventListener('keydown', (e) => {
      if (Dialogs.isOpen()) return;
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.key === ',') reglages();
      else if (e.key === 'F5' || (ctrl && e.key.toLowerCase() === 'r')) recharger();
      else if (e.altKey && e.key === 'ArrowLeft') $('#btn-precedent').click();
      else if (e.altKey && e.key === 'ArrowRight') $('#btn-suivant').click();
      else if (e.altKey && e.key === 'Home') accueil();
      else return;
      e.preventDefault();
    });
  }

  demarrer().catch((err) => notify(`Démarrage impossible : ${cleanError(err)}`, 'error'));
  return { accueil, recharger, reglages };
})();
