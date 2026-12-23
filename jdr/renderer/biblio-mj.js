// Völva : la bibliothèque du MJ, commune à toutes ses campagnes (un dossier « Bibliothèque du MJ » à
// côté des campagnes). On y range ce qui sert partout (PNJ récurrents, monstres, tables, musiques…),
// on en copie dans une campagne, et une copie se met à jour quand le modèle change.
// Besoin de : base.js, biblio.js, dialogues, et App (app.js).

const BiblioMj = (() => {
  let cache = null; // { fiches, notes, tables, medias } de la bibliothèque du MJ, lus une fois par campagne

  function normaliser(c) {
    return {
      dossier: c.dossier,
      meta: { dossiers: [], ...c.meta },
      fiches: c.fiches.map((f) => ({ ...Biblio.normFiche(f), id: f.id })),
      notes: c.notes.map((n) => Biblio.lireNote(n.id, n.texteBrut)),
      tables: c.tables.map((t) => ({ ...Biblio.normTable(t), id: t.id })),
      medias: c.medias.map((m) => ({ ...m, dossier: Biblio.dossier(m.dossier), tags: Biblio.tags(m.tags), visible: m.visible === 'tous' ? 'tous' : 'mj' })),
    };
  }
  async function lire(forcer = false) {
    if (cache && !forcer) return cache;
    const c = await window.volva.lireBiblioMj();
    cache = c ? normaliser(c) : null;
    return cache;
  }
  const oublier = () => { cache = null; };
  const dansLaBibliotheque = () => Boolean(App.etat.camp?.meta.bibliotheque);

  // Le modèle d'une copie, s'il est plus récent qu'elle (« Mettre à jour »).
  function modelePlusRecent(e) {
    if (!cache || !e.ref.origine?.id) return null;
    const g = e.cle.split(':')[0];
    const m = (cache[g] || []).find((x) => x.id === e.ref.origine.id);
    return m && (m.maj || 0) > (e.ref.origine.maj || 0) + 1000 ? m : null;
  }

  async function copier(vers, elements) {
    const r = await window.volva.copierBiblioMj(vers, elements);
    return r.faits;
  }

  // Après une copie vers la campagne : relire la campagne (le plus simple et le plus sûr).
  async function recharger() {
    const { vue, sel } = App.etat;
    await App.ouvrir(App.etat.camp.dossier);
    Object.assign(App.etat, { vue, sel });
    App.ctx.rafraichir();
  }

  // --- La fenêtre « Prendre dans ma bibliothèque du MJ » ---
  async function choisir() {
    const mj = await lire(true);
    if (!mj) return;
    const elements = Biblio.elements(mj);
    if (!elements.length) {
      const ok = await Dialogs.ask('Ta bibliothèque du MJ est vide', 'Mets-y des éléments depuis une campagne (bouton « Dans ma bibliothèque du MJ » sur un élément), ou ouvre-la pour en créer.',
        [{ label: 'Fermer', value: false }, { label: 'Ouvrir ma bibliothèque', value: true, primary: true }]);
      if (ok) ouvrirBibliotheque().catch(App.ctx.erreur);
      return;
    }
    const choisis = new Set();
    let recherche = '', filtre = 'tout';
    const liste = el('div', { className: 'liste liste-mj' });
    const compte = el('span', { className: 'aide' });
    const ok = el('button', { className: 'button primary', disabled: true }, ico('cloud-download'), 'Copier dans la campagne');
    const filtres = el('div', { className: 'puces' });
    const champ = el('input', { type: 'search', placeholder: 'Chercher dans ta bibliothèque du MJ' });
    const maj = () => {
      const vus = Biblio.filtrer(elements, { filtre, recherche, dans: '' });
      filtres.replaceChildren(...Biblio.FILTRES.map(([id, libelle]) => el('button', { className: `puce${filtre === id ? ' on' : ''}`, onclick: () => { filtre = id; maj(); } }, libelle)));
      liste.replaceChildren(...vus.slice(0, 300).map((e) => {
        const s = Biblio.SORTES[e.sorte];
        const b = el('input', { type: 'checkbox', checked: choisis.has(e.cle) });
        b.addEventListener('change', () => { if (b.checked) choisis.add(e.cle); else choisis.delete(e.cle); majCompte(); });
        return el('label', { className: 'ligne' }, b, el('i', { className: `codicon codicon-${s.icone}`, style: `color:${s.couleur}` }), el('span', { className: 'ligne-nom' }, e.nom), el('small', {}, e.dossier || s.court));
      }));
      if (!vus.length) liste.append(el('p', { className: 'aide' }, 'Rien ne correspond.'));
    };
    const majCompte = () => { compte.textContent = choisis.size ? `${choisis.size} choisi${choisis.size > 1 ? 's' : ''}` : ''; ok.disabled = !choisis.size; };
    champ.addEventListener('input', () => { recherche = champ.value; maj(); });
    maj(); majCompte();
    const voile = el('div', { className: 'modal-overlay' });
    const fermer = () => voile.remove();
    ok.addEventListener('click', async () => {
      ok.disabled = true;
      try {
        const faits = await copier('campagne', [...choisis].map((cle) => { const [g, ...r] = cle.split(':'); return { groupe: g, id: r.join(':') }; }));
        fermer();
        await recharger();
        notify(`${faits.filter((f) => f.groupe !== 'medias' || choisis.has(`medias:${f.id}`)).length} élément(s) copié(s) dans la campagne.`, 'success');
      } catch (err) { ok.disabled = false; App.ctx.erreur(err); }
    });
    voile.append(el('div', { className: 'modal fenetre-mj' },
      el('header', {}, el('span', { className: 'modal-title' }, 'Ma bibliothèque du MJ'), el('button', { className: 'icon-button', title: 'Fermer', onclick: () => fermer() }, ico('close'))),
      el('div', { className: 'corps-mj' },
        el('p', { className: 'aide' }, 'Coche ce que tu veux copier dans cette campagne. La copie se souvient de son modèle : si tu le changes dans ta bibliothèque, Völva te proposera de mettre la copie à jour.'),
        champ, filtres, liste),
      el('footer', {}, compte,
        el('button', { className: 'button pousse-droite', onclick: () => { fermer(); ouvrirBibliotheque().catch(App.ctx.erreur); } }, ico('go-to-file'), 'Ouvrir ma bibliothèque'),
        el('button', { className: 'button', onclick: fermer }, 'Annuler'), ok)));
    voile.addEventListener('mousedown', (ev) => { if (ev.target === voile) fermer(); });
    $('#modal-root').append(voile);
    setTimeout(() => champ.focus(), 30);
  }

  // --- Un élément de la campagne : le mettre dans la bibliothèque du MJ, ou le mettre à jour depuis elle ---
  function boutons(e) {
    if (dansLaBibliotheque()) return [];
    const g = e.cle.split(':')[0];
    const id = g === 'medias' ? e.ref.fichier : e.ref.id;
    const out = [];
    const modele = modelePlusRecent(e);
    if (modele) {
      out.push(el('div', { className: 'alerte mj-maj' }, ico('cloud-download'), el('div', {}, 'Ta bibliothèque du MJ a une version plus récente.',
        el('button', { className: 'button small', onclick: async () => {
          await copier('campagne', [{ groupe: g, id: modele.id, remplacer: id }]);
          await recharger();
          notify('Mis à jour depuis ta bibliothèque du MJ.', 'success');
        } }, 'Mettre à jour'))));
    }
    out.push(el('button', { className: 'button small', title: e.ref.origine?.id ? 'Remplace le modèle dans ta bibliothèque du MJ par cette version' : 'Copie cet élément dans ta bibliothèque du MJ, pour tes autres campagnes', onclick: async () => {
      const remplacer = e.ref.origine?.id && (await lire())?.[g]?.some((x) => x.id === e.ref.origine.id) ? e.ref.origine.id : undefined;
      await copier('mj', [{ groupe: g, id, remplacer }]);
      oublier(); await lire();
      notify(remplacer ? 'Ta bibliothèque du MJ a cette version.' : `« ${e.nom} » est dans ta bibliothèque du MJ.`, 'success');
    } }, ico('library'), e.ref.origine?.id ? 'Mettre à jour ma bibliothèque du MJ' : 'Dans ma bibliothèque du MJ'));
    return out;
  }

  async function ouvrirBibliotheque() {
    const d = await window.volva.dossierBiblioMj();
    await App.ouvrir(d);
    App.etat.vue = 'biblio';
    App.ctx.rafraichir();
  }

  return { lire, oublier, choisir, boutons, ouvrirBibliotheque, dansLaBibliotheque, modelePlusRecent };
})();
