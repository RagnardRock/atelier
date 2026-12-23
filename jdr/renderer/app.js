// L'interface de Völva : la liste des campagnes, puis le hub d'une campagne (Accueil, Bibliothèque).
// Les données vivent dans le dossier de la campagne (voir main.js) ; ici on les garde en mémoire,
// on les affiche, et chaque changement est écrit sur le disque un instant plus tard.

const App = (() => {
  const api = window.volva;
  const B = Biblio;
  const etat = {
    camp: null, // { dossier, meta, fiches, notes, tables, medias }
    vue: 'accueil',
    filtre: 'tout',
    dans: '', // le dossier choisi dans l'arbre ('' = tout)
    recherche: '',
    sel: null, // la clé de l'élément ouvert à droite
    tirages: [], // les derniers tirages de tables
  };
  const ecrire = plusTard(400);
  const erreur = (err) => notify(cleanError(err), 'error');
  const urlMedia = (fichier) => `volva-media://campagne/${encodeURIComponent(fichier)}`;

  // --- Ce que les sections (hub-*.js) utilisent ---
  // Les fichiers seuls (regles.json, modeles.json, macros.json), écrits un instant après le dernier changement.
  function sauverFichier(nom) {
    ecrire(`fichier:${nom}`, () => {
      const camp = etat.camp;
      if (!camp) return;
      const valeur = nom === 'macros' ? { macros: camp.macros } : camp[nom];
      if (nom === 'medias') Seance.documentsChange?.();
      api.ecrireFichier(nom, JSON.stringify(valeur, null, 2)).catch(erreur);
    });
  }
  // Völva 0.12 : les chiffres de la campagne (stats.json), écrits au plus toutes les 30 s.
  let statsChangees = false;
  let derniereActivite = 0;
  function noterStats(fn) {
    const st = etat.camp?.stats;
    if (!st || etat.camp.meta.bibliotheque) return;
    fn(st);
    statsChangees = true;
  }
  function ecrireStats() {
    if (!statsChangees || !etat.camp) return;
    statsChangees = false;
    api.ecrireFichier('stats', JSON.stringify(etat.camp.stats)).catch(erreur);
    envoyerStatsRelais();
  }
  // Völva 0.12.6 : les chiffres suivent le MJ sur son compte du relais (toutes les 10 min au plus, et en fin de
  // séance). Sans compte MJ dans les Réglages, rien ne part.
  let dernierEnvoi = 0;
  function envoyerStatsRelais(maintenant = false) {
    const c = etat.camp;
    if (!c?.stats || c.meta.bibliotheque || !c.meta.id) return;
    if (!maintenant && Date.now() - dernierEnvoi < 10 * 60e3) return;
    dernierEnvoi = Date.now();
    api.relaisStats({ campagne: c.meta.id, nom: c.meta.nom || '', ...Stats.pourRelais(c.stats) }).catch(() => {});
  }
  // Völva 0.12.7 : la prochaine séance (date, heure) et le sondage de dates vont au relais : les joueurs les
  // voient dans Mes parties (compte à rebours, leurs disponibilités), et le relais leur écrit la veille.
  const instantSeance = (s) => (s?.date ? new Date(`${s.date}T${s.heure || '12:00'}`).getTime() : 0);
  function prochaineDatee() {
    const c = etat.camp;
    return c ? c.seances.filter((s) => s.etat !== 'terminee' && s.date && instantSeance(s) > Date.now() - 6 * 3600e3).sort((a, b) => instantSeance(a) - instantSeance(b))[0] || null : null;
  }
  let minuteurAgenda = 0;
  function synchroAgenda(maintenant = false) {
    const c = etat.camp;
    clearTimeout(minuteurAgenda);
    if (!c || c.meta.bibliotheque || !c.meta.id) return Promise.resolve(null);
    const envoyer = async () => {
      if (!String((await api.readConfig()).relaisAdresse || '').trim()) return null;
      const s = prochaineDatee();
      return api.agendaRelais({ prochaine: instantSeance(s), heure: Boolean(s?.heure), titre: s?.nom || '', dates: (c.meta.agenda?.dates || []).filter((t) => t > Date.now()) });
    };
    if (maintenant) return envoyer();
    minuteurAgenda = setTimeout(() => envoyer().catch(() => {}), 1500);
    return Promise.resolve(null);
  }
  const dateHeure = (t, avecHeure = true) => new Date(t).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', ...(avecHeure ? { hour: '2-digit', minute: '2-digit' } : {}) });
  // La fenêtre « Date et sondage » : fixer la date de la séance, ou proposer des dates aux joueurs.
  async function fenetreAgenda(s) {
    const c = etat.camp;
    let dates = [...(c.meta.agenda?.dates || [])].filter((t) => t > Date.now());
    let reponses = [], souci = '';
    try { reponses = (await synchroAgenda(true) || {}).reponses || []; } catch (err) { souci = err.message; }
    const date = el('input', { type: 'date', value: s.date || '' });
    const heure = el('input', { type: 'time', value: s.heure || '' });
    const nouvelle = el('input', { type: 'datetime-local' });
    const liste = el('div', { className: 'sondage-dates' });
    const appliquer = async (t) => {
      const d = new Date(t);
      const p2 = (n) => String(n).padStart(2, '0');
      s.date = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
      s.heure = `${p2(d.getHours())}:${p2(d.getMinutes())}`;
      c.meta.agenda = { dates: [] };
      await sauverObjet('seances', s, true);
      await api.ecrireMeta(c.meta);
      Dialogs.close(null);
      await synchroAgenda(true).catch(erreur);
      notify(`${s.nom} : ${dateHeure(t)}`, 'success');
      rafraichir();
    };
    const dessiner = () => liste.replaceChildren(...dates.map((t) => {
      const oui = reponses.filter((r) => r.oui.includes(t));
      return el('div', { className: 'sondage-ligne' },
        el('span', { className: 'ligne-nom' }, dateHeure(t)),
        el('span', { className: 'sondage-oui', title: oui.map((r) => r.compte).join(', ') }, ...oui.slice(0, 6).map((r) => (r.avatar ? el('img', { src: r.avatar, alt: '' }) : el('span', { className: 'pastille' }, r.compte[0].toUpperCase()))), el('b', {}, `${oui.length}/${reponses.length}`)),
        el('button', { className: 'button small primary', type: 'button', onclick: () => appliquer(t).catch(erreur) }, 'Fixer'),
        el('button', { className: 'icon-button', type: 'button', title: 'Retirer', onclick: () => { dates = dates.filter((x) => x !== t); dessiner(); } }, ico('close')));
    }));
    dessiner();
    const ajouter = el('button', { className: 'button small', type: 'button', onclick: () => {
      const t = new Date(nouvelle.value).getTime();
      if (!t || t < Date.now() || dates.includes(t) || dates.length >= 12) return;
      dates = [...dates, t].sort((a, b) => a - b); nouvelle.value = ''; dessiner();
    } }, ico('add'), 'Proposer');
    const v = await Dialogs.form({ title: `${s.nom} : date`, okLabel: 'Enregistrer', width: 520, fields: [
      { key: 'quand', type: 'element', element: el('div', { className: 'rangee deux' }, champ('Date', date), champ('Heure', heure)) },
      { key: 'sondage', type: 'element', element: el('div', { className: 'sondage' }, el('div', { className: 'liste-titre' }, 'Sondage'), liste, el('div', { className: 'rangee' }, nouvelle, ajouter), souci ? el('p', { className: 'aide' }, souci) : '') },
    ] });
    if (!v) return;
    s.date = date.value; s.heure = heure.value;
    c.meta.agenda = { dates };
    await sauverObjet('seances', s, true);
    await api.ecrireMeta(c.meta);
    await synchroAgenda(true).catch(erreur);
    rafraichir();
  }
  setInterval(ecrireStats, 30e3);
  window.addEventListener('beforeunload', ecrireStats);
  // Le temps de préparation : le MJ travaille dans le hub, hors séance (une pause de plus de 5 min ne compte pas).
  function activite() {
    const t = Date.now();
    const d = t - derniereActivite;
    derniereActivite = t;
    if (etat.camp && !Seance.S.seance && d <= 5 * 60e3) noterStats((st) => Stats.temps(st, 'prep', d));
  }
  for (const ev of ['pointerdown', 'keydown', 'wheel']) window.addEventListener(ev, activite, { capture: true, passive: true });
  // Les cartes, scènes et séances : un fichier .json chacune.
  function sauverObjet(sorte, objet, tout = false) {
    objet.maj = Date.now();
    const action = () => { const { id, ...d } = objet; api.ecrireElement(sorte, id, JSON.stringify(d, null, 2)).catch(erreur); };
    if (tout) action(); else ecrire(`${sorte}:${objet.id}`, action);
  }
  async function nouvelObjet(sorte, objet) {
    const id = B.uid(objet.nom || sorte, new Set(etat.camp[sorte].map((x) => x.id)));
    const o = { ...objet, id, maj: Date.now() };
    etat.camp[sorte].push(o);
    const { id: _, ...d } = o;
    await api.ecrireElement(sorte, id, JSON.stringify(d, null, 2));
    return o;
  }
  async function supprimerObjet(sorte, objet) {
    const liste = etat.camp[sorte];
    const i = liste.indexOf(objet);
    if (i >= 0) liste.splice(i, 1);
    await api.supprimerElement(sorte, objet.id);
  }
  const trouverTable = (nom) => etat.camp.tables.find((t) => B.sansAccents(t.nom).toLowerCase() === B.sansAccents(String(nom)).toLowerCase()) || null;
  // Lancer une macro dans le hub (essai) : les questions passent par des fenêtres ; la fiche n'est
  // changée que si appliquer est vrai (en séance).
  async function executerMacro(macro, fiche, { appliquer = false, demanderChoix, demanderNombre, modifierFiche, limites = null } = {}) {
    const camp = etat.camp;
    const copie = fiche ? structuredClone(fiche) : { nom: 'Sans fiche', sorte: 'pj' };
    const vars = () => Regles.contexte(copie, camp.regles, camp.modeles, { nom: copie.nom });
    return Macros.executer(macro, {
      // limites : une macro écrite par un joueur ne lit pas ce que le MJ cache, ne tire pas ses tables cachées.
      variable: (n) => { if (limites && !limites.variable(n)) throw new Error(`@${n} n'est pas visible du joueur`); return vars().variable(n); },
      demanderChoix: demanderChoix || (async (question, libelles) => {
        const r = await Dialogs.ask(macro.nom, question, [...libelles.map((l, i) => ({ label: l, value: i, primary: i === 0 })), { label: 'Arrêter', value: -1 }]);
        return r === undefined || r === null ? -1 : Number(r);
      }),
      demanderNombre: demanderNombre || (async (question, defaut) => {
        const v = await Dialogs.form({ title: macro.nom, okLabel: 'Continuer', fields: [{ key: 'n', label: question, type: 'number', value: defaut }] });
        return v ? Number(v.n) : null;
      }),
      tirerTable: (nom) => { const t = trouverTable(nom); if (t && limites && !limites.table(t)) return null; return t ? B.tirer(t, camp.tables).texte : null; },
      modifierFiche: async (champ, operation, valeur) => {
        const ecrireDans = (f) => {
          const base = ['pv', 'pv_max', 'ca', 'vitesse', 'niveau'].includes(champ);
          const avant = base ? Number(f[champ]) || 0 : Number(f.valeurs?.[champ]) || 0;
          const apres = operation === 'fixer' ? valeur : avant + valeur;
          if (base) f[champ] = apres; else f.valeurs = { ...f.valeurs, [champ]: apres };
        };
        ecrireDans(copie);
        if (modifierFiche) await modifierFiche(champ, operation, valeur);
        else if (appliquer && fiche) { ecrireDans(fiche); const e = trouver(`fiches:${fiche.id}`); if (e) sauver(e); }
      },
    });
  }
  // Lancer une formule pour une fiche (bouton d'un jet).
  function lancerFormule(nom, formule, fiche) {
    try {
      const camp = etat.camp;
      const r = Formules.evaluer(formule, { variable: (n) => Regles.contexte(fiche || {}, camp.regles, camp.modeles, { nom: fiche?.nom || '' }).variable(n) });
      notify(`${fiche ? `${fiche.nom} · ` : ''}${nom} : ${Formules.joli(r.total)}  (${r.detail})`, 'info', 6000);
      return r;
    } catch (err) { notify(`${nom} : ${err.message}`, 'error'); return null; }
  }
  const ctx = {
    etat, api, erreur, urlMedia,
    get rafraichir() { return rafraichir; },
    get champ() { return champ; },
    sauverFichier, sauverObjet, nouvelObjet, noterStats, ecrireStats, envoyerStatsRelais, synchroAgenda, supprimerObjet, executerMacro, lancerFormule, trouverTable,
    ouvrirElement: (cle) => { etat.vue = 'biblio'; etat.sel = cle; rafraichir(); },
    importerFaits: (r) => importer(Promise.resolve(r)),
    sauverRangement: () => sauverRangement(),
    sauverFiche: (f) => { const e = trouver(`fiches:${f.id}`); if (e) sauver(e); },
    ajouterFiche: (objet) => ajouter('fiches', objet, false),
    nouvelleScene: (carte, seance) => VueSeances.nouvelleScene(ctx, carte, seance),
    lancerSeance: (seance) => Seance.lancer(seance, ctx),
    aller: (vue) => { etat.vue = vue; rafraichir(); },
  };

  // =========================================================================
  // Campagnes
  // =========================================================================
  async function listeCampagnes() {
    const { dossier, campagnes } = await api.campagnes();
    $('#dossier-campagnes').textContent = dossier;
    const liste = $('#campagnes');
    liste.replaceChildren();
    $('#campagnes-titre').hidden = !campagnes.length;
    for (const c of campagnes) {
      liste.append(el('button', { className: 'campagne', title: c.dossier, onclick: () => ouvrir(c.dossier).catch(erreur) },
        el('img', { src: 'volva.svg', alt: '' }),
        el('span', { className: 'campagne-texte' }, el('b', {}, c.nom), el('small', {}, c.description || c.dossier)),
        el('small', { className: 'campagne-date' }, dateCourte(c.maj))));
    }
  }

  async function nouvelleCampagne(exemple = false) {
    const v = await Dialogs.form({
      title: exemple ? 'Campagne d\'exemple' : 'Nouvelle campagne',
      okLabel: 'Créer',
      fields: [
        { key: 'nom', label: 'Nom', type: 'text', value: exemple ? 'La crypte de Brumeval' : '' },
        { key: 'description', label: 'Description', type: 'textarea', value: exemple ? 'Un village, une prêtresse qui ment, une crypte sous la chapelle.' : '' },
        { type: 'info', text: 'Règles de départ : D&D 5e (SRD), à changer comme tu veux dans la section Règles.' },
      ],
    });
    if (!v || !v.nom.trim()) return;
    const dossier = await api.creerCampagne({ nom: v.nom.trim(), description: v.description });
    await ouvrir(dossier);
    if (exemple) await remplirExemple();
  }

  async function remplirExemple() {
    const { fiches, notes, tables, macros, seances, suivi } = Exemple.contenu();
    for (const f of fiches) await ajouter('fiches', f, false);
    for (const n of notes) await ajouter('notes', n, false);
    for (const t of tables) await ajouter('tables', t, false);
    const ids = new Set();
    etat.camp.macros = macros.map((m) => { const id = B.uid(m.nom, ids); ids.add(id); return { ...Macros.norm(m), id }; });
    sauverFichier('macros');
    etat.camp.suivi = Suivi.norm(suivi);
    sauverFichier('suivi');
    for (const s of seances) await nouvelObjet('seances', Carte.normSeance(s));
    etat.camp.meta.dossiers = ['Brumeval', 'La crypte', 'Personnages joueurs', 'Ambiances'];
    await api.ecrireMeta(etat.camp.meta);
    rafraichir();
  }

  async function ouvrir(dossier) {
    ecrire.maintenant();
    ecrireStats();
    const avant = etat.camp && !etat.camp.meta.bibliotheque ? { dossier: etat.camp.dossier, nom: etat.camp.meta.nom } : null;
    const c = await api.ouvrirCampagne(dossier);
    await Seance.campagneOuverte(c.meta).catch(() => {});
    // Völva 0.8 : depuis une campagne, la bibliothèque du MJ garde un bouton pour y revenir.
    etat.retour = c.meta?.bibliotheque ? (avant || etat.retour || null) : null;
    for (const t of histoire.minuteries.values()) clearTimeout(t);
    Object.assign(histoire, { annuler: [], refaire: [], photos: new Map(), minuteries: new Map() });
    etat.camp = {
      dossier: c.dossier,
      meta: { dossiers: [], ...c.meta },
      fiches: c.fiches.map((f) => ({ ...B.normFiche(f), id: f.id })),
      notes: c.notes.map((n) => B.lireNote(n.id, n.texteBrut)),
      tables: c.tables.map((t) => ({ ...B.normTable(t), id: t.id })),
      medias: c.medias.map((m) => ({ ...m, dossier: B.dossier(m.dossier), tags: B.tags(m.tags), visible: m.visible === 'tous' ? 'tous' : 'mj' })),
    };
    const camp = etat.camp;
    camp.regles = Regles.norm(c.regles || Regles.modele5e());
    camp.modeles = Regles.normModeles(c.modeles || Regles.modeleFichesVide(), camp.regles);
    const idsMacros = new Set();
    camp.macros = (Array.isArray(c.macros?.macros) ? c.macros.macros : []).map((m) => {
      const n = Macros.norm(m);
      const id = n.id && !idsMacros.has(n.id) ? n.id : B.uid(m.nom || 'macro', idsMacros);
      idsMacros.add(id);
      return { ...n, id };
    });
    camp.cartes = (c.cartes || []).map((x) => ({ ...Carte.normCarte(x), id: x.id }));
    camp.scenes = (c.scenes || []).map((x) => ({ ...Carte.normScene(x), id: x.id }));
    camp.seances = (c.seances || []).map((x) => ({ ...Carte.normSeance(x), id: x.id }));
    camp.tableaux = (c.tableaux || []).map((x) => ({ ...Tableau.norm(x), id: x.id }));
    camp.suivi = Suivi.norm(c.suivi || {});
    camp.stats = Stats.norm(c.stats || {});
    const bibliotheque = Boolean(camp.meta.bibliotheque);
    Object.assign(etat, { vue: bibliotheque ? 'biblio' : 'accueil', filtre: 'tout', dans: '', recherche: '', sel: null, tirages: [] });
    document.body.classList.toggle('biblio-mj', bibliotheque);
    BiblioMj.oublier();
    if (!bibliotheque) BiblioMj.lire().then(() => { if (etat.vue === 'biblio' && etat.sel) rafraichir(); }).catch(() => {});
    $('#recherche').value = '';
    $('#accueil').hidden = true;
    $('#hub').hidden = false;
    $('#camp-titre').hidden = false;
    $('#recherche-cadre').hidden = false;
    $('#btn-seance').hidden = bibliotheque;
    $('#btn-retour').hidden = !(bibliotheque && etat.retour);
    if (etat.retour) $('#btn-retour').title = `Revenir à ${etat.retour.nom}`;
    rafraichir();
  }

  async function fermer() {
    ecrire.maintenant();
    ecrireStats();
    etat.camp = null;
    document.body.classList.remove('biblio-mj');
    $('#hub').hidden = true;
    $('#accueil').hidden = false;
    $('#camp-titre').hidden = true;
    $('#recherche-cadre').hidden = true;
    $('#btn-seance').hidden = true;
    await listeCampagnes().catch(erreur);
  }

  // =========================================================================
  // Les éléments : trouver, écrire, ajouter, supprimer
  // =========================================================================
  const tous = () => B.elements(etat.camp);
  const trouver = (cle) => tous().find((e) => e.cle === cle) || null;
  const groupe = (cle) => cle.split(':')[0];

  // --- Annuler / refaire dans la bibliothèque (Ctrl+Z, Ctrl+Y) ---
  // Fiches, notes et tables : on garde l'état d'avant chaque série de changements (les frappes d'une
  // même seconde et demie n'en font qu'une), une création, une suppression. Les médias n'y sont pas.
  const histoire = { annuler: [], refaire: [], photos: new Map(), minuteries: new Map(), max: 100 };
  const cloner = (o) => JSON.parse(JSON.stringify(o));
  const objetDe = (g, id) => etat.camp?.[g]?.find((x) => x.id === id) || null;
  function noterAvant(g, id, avant, libelle) {
    histoire.annuler.push({ g, id, avant: avant ? cloner(avant) : null, libelle });
    if (histoire.annuler.length > histoire.max) histoire.annuler.shift();
    histoire.refaire.length = 0;
  }
  function photographier(e) {
    const g = groupe(e.cle);
    if (!['fiches', 'notes', 'tables'].includes(g) || histoire.photos.has(e.cle)) return;
    histoire.photos.set(e.cle, cloner(e.ref));
  }
  function noterChangement(e) {
    const g = groupe(e.cle);
    if (!['fiches', 'notes', 'tables'].includes(g)) return;
    if (!histoire.minuteries.has(e.cle)) noterAvant(g, e.ref.id, histoire.photos.get(e.cle) || null, e.nom);
    clearTimeout(histoire.minuteries.get(e.cle));
    histoire.minuteries.set(e.cle, setTimeout(() => {
      histoire.minuteries.delete(e.cle);
      const o = objetDe(g, e.ref.id);
      if (o) histoire.photos.set(e.cle, cloner(o));
    }, 1500));
  }
  async function revenir(depuis, vers) {
    const x = depuis.pop();
    if (!x) { notify(depuis === histoire.annuler ? 'Rien à annuler.' : 'Rien à refaire.', 'info', 1500); return; }
    const cle = `${x.g}:${x.id}`;
    const actuel = objetDe(x.g, x.id);
    vers.push({ g: x.g, id: x.id, avant: actuel ? cloner(actuel) : null, libelle: x.libelle });
    if (!x.avant) {
      if (actuel) { await api.supprimerElement(x.g, x.id); etat.camp[x.g] = etat.camp[x.g].filter((o) => o !== actuel); }
      if (etat.sel === cle) etat.sel = null;
    } else {
      const remis = cloner(x.avant);
      if (actuel) etat.camp[x.g][etat.camp[x.g].indexOf(actuel)] = remis; else etat.camp[x.g].push(remis);
      await api.ecrireElement(x.g, x.id, contenu(x.g, remis));
      etat.sel = cle;
      etat.vue = 'biblio';
    }
    histoire.photos.delete(cle);
    clearTimeout(histoire.minuteries.get(cle)); histoire.minuteries.delete(cle);
    notify(`${depuis === histoire.annuler ? 'Annulé' : 'Refait'} : ${x.libelle || x.id}`, 'info', 1800);
    rafraichir();
  }
  const annuler = () => revenir(histoire.annuler, histoire.refaire).catch(erreur);
  const refaire = () => revenir(histoire.refaire, histoire.annuler).catch(erreur);

  function sauver(e) {
    const ref = e.ref;
    noterChangement(e);
    Seance.documentsChange?.();
    ref.maj = Date.now();
    const g = groupe(e.cle);
    ecrire(e.cle, () => {
      let promesse;
      if (g === 'fiches' || g === 'tables') {
        const { id, ...donnees } = ref;
        promesse = api.ecrireElement(g, id, JSON.stringify(donnees, null, 2));
      } else if (g === 'notes') {
        promesse = api.ecrireElement('notes', ref.id, B.ecrireNote(ref));
      } else {
        promesse = sauverRangement();
      }
      promesse.catch(erreur);
    });
  }
  function sauverRangement() {
    const r = {};
    for (const m of etat.camp.medias) {
      const { fichier, taille, maj, ...reste } = m;
      r[fichier] = reste;
    }
    return api.ecrireRangementMedias(r);
  }

  const idsExistants = (g) => new Set(etat.camp[g].map((x) => x.id));
  // Le contenu d'un élément tel qu'il s'écrit dans son fichier.
  function contenu(g, ref) {
    if (g === 'notes') return B.ecrireNote(ref);
    const { id: _, ...donnees } = ref;
    return JSON.stringify(donnees, null, 2);
  }
  // Ce qui désigne une fiche, une note… par son identifiant ailleurs que dans un texte : une macro,
  // une scène (pions, notes), l'équipe, un tableau. Ceux-là ne suivraient pas un changement d'identifiant.
  function utiliseAilleurs(cle) {
    const id = cle.slice(cle.indexOf(':') + 1);
    const c = etat.camp;
    const motif = new RegExp(`"(?:${groupe(cle)}:)?${id.replace(/[-]/g, '\\-')}"`);
    return [c.macros, c.scenes, c.seances, c.tableaux, c.meta.equipe || []].some((x) => motif.test(JSON.stringify(x)));
  }
  // Changer l'identifiant (ce qu'on écrit dans [[…]]) : les liens des textes suivent.
  async function changerId(e, voulu, { silencieux = false } = {}) {
    const g = groupe(e.cle);
    if (g === 'medias') return false;
    const ancien = e.ref.id;
    const nouveau = B.slug(voulu);
    if (!voulu.trim() || nouveau === ancien) return false;
    const dire = (m) => { if (!silencieux) notify(m, 'warning', 5000); return false; };
    if (idsExistants(g).has(nouveau)) return dire(`L'identifiant « ${nouveau} » est déjà pris.`);
    if (/^(con|prn|aux|nul|com\d|lpt\d)$/.test(nouveau)) return dire(`Windows refuse « ${nouveau} » comme nom de fichier.`);
    if (utiliseAilleurs(e.cle)) return dire('Une macro, une scène, l\'équipe ou un tableau utilise déjà cet élément : son identifiant ne change plus.');
    const liste = tous();
    const citants = B.citePar(liste, e);
    e.ref.id = nouveau;
    await api.renommerElement(g, ancien, nouveau, contenu(g, e.ref));
    for (const x of [...histoire.annuler, ...histoire.refaire]) if (x.g === g && x.id === ancien) x.id = nouveau;
    histoire.photos.delete(`${g}:${ancien}`);
    // Les liens [[ancien]] ou [[ancien|texte]] des autres éléments.
    const motif = new RegExp(`\\[\\[\\s*(?:${g}:)?${ancien.replace(/[-]/g, '\\-')}\\s*(\\||\\]\\])`, 'gi');
    for (const c of citants) {
      const r = c.ref;
      const changer = (t) => String(t || '').replace(motif, `[[${nouveau}$1`);
      if (r.texte !== undefined) r.texte = changer(r.texte);
      if (r.notes !== undefined) r.notes = changer(r.notes);
      if (Array.isArray(r.lignes)) for (const l of r.lignes) l.texte = changer(l.texte);
      sauver(c);
    }
    if (etat.sel === `${g}:${ancien}`) etat.sel = `${g}:${nouveau}`;
    rafraichir();
    return true;
  }
  // Un élément tout neuf garde le nom par défaut (« nouvelle-note », « pnj-2 ») comme identifiant :
  // quand on lui donne un vrai nom, son identifiant le suit, tant que rien ne l'utilise.
  function idParDefaut(e) {
    const g = groupe(e.cle);
    const defauts = g === 'fiches' ? Object.values(B.SORTES).filter((s) => s.groupe === 'fiches').map((s) => s.libelle) : g === 'notes' ? ['Nouvelle note'] : g === 'tables' ? ['Nouvelle table'] : [];
    return defauts.some((d) => new RegExp(`^${B.slug(d)}(-\\d+)?$`).test(e.ref.id));
  }
  async function ajouter(g, objet, choisir = true) {
    const id = B.uid(objet.nom, idsExistants(g));
    let ref;
    if (g === 'fiches') ref = { ...B.normFiche(objet), id };
    else if (g === 'tables') ref = { ...B.normTable(objet), id };
    else ref = { ...B.lireNote(id, ''), ...objet, id, dossier: B.dossier(objet.dossier), tags: B.tags(objet.tags) };
    ref.maj = Date.now();
    etat.camp[g].push(ref);
    const cle = `${g}:${id}`;
    noterAvant(g, id, null, ref.nom);
    const { id: _, ...donnees } = ref;
    await api.ecrireElement(g, id, g === 'notes' ? B.ecrireNote(ref) : JSON.stringify(donnees, null, 2));
    if (choisir) {
      etat.sel = cle;
      etat.vue = 'biblio';
      rafraichir();
      setTimeout(() => { const n = $('#detail [data-champ=nom]'); if (n) { n.focus(); n.select(); } }, 30);
    }
    return cle;
  }

  async function creer(sorte) {
    const dans = etat.dans;
    if (B.SORTES[sorte].groupe === 'fiches') return ajouter('fiches', B.ficheVide(sorte, `${B.SORTES[sorte].libelle}`, dans));
    if (sorte === 'note') return ajouter('notes', { nom: 'Nouvelle note', dossier: dans, texte: '' });
    if (sorte === 'table') return ajouter('tables', { nom: 'Nouvelle table', dossier: dans, lignes: [{ texte: '', poids: 1 }] });
  }

  async function dupliquer(e) {
    const g = groupe(e.cle);
    if (g === 'medias') return;
    const { id, ...copie } = structuredClone(e.ref);
    copie.nom = `${copie.nom} (copie)`;
    await ajouter(g, copie);
  }

  async function supprimer(e) {
    const choix = await Dialogs.ask(`Supprimer « ${e.nom} » ?`, 'Le fichier part dans la corbeille de Windows : tu pourras l\'en sortir si besoin.',
      [{ label: 'Annuler', value: false }, { label: 'Supprimer', value: true, primary: true }]);
    if (!choix) return;
    const g = groupe(e.cle);
    if (g === 'medias') {
      await api.supprimerMedia(e.ref.fichier);
      etat.camp.medias = etat.camp.medias.filter((m) => m !== e.ref);
      await sauverRangement();
    } else {
      noterAvant(g, e.ref.id, e.ref, e.nom);
      await api.supprimerElement(g, e.ref.id);
      etat.camp[g] = etat.camp[g].filter((x) => x !== e.ref);
      const entree = histoire.annuler[histoire.annuler.length - 1];
      notify(`« ${e.nom} » supprimé.`, 'info', 6000, [{ label: 'Annuler (Ctrl+Z)', run: () => { if (histoire.annuler[histoire.annuler.length - 1] === entree) annuler(); } }]);
    }
    if (etat.sel === e.cle) etat.sel = null;
    rafraichir();
  }

  // --- Médias ---
  async function importer(resultat) {
    const { faits, refuses } = await resultat;
    for (const m of faits) etat.camp.medias.push({ ...m, dossier: etat.dans, tags: [], visible: 'mj' });
    if (faits.length) await sauverRangement();
    if (refuses.length) notify(`Pas importé (ni image, ni musique, ni vidéo, ni PDF) : ${refuses.join(', ')}`, 'warning', 6000);
    if (faits.length) {
      notify(faits.length === 1 ? `« ${faits[0].fichier} » ajouté à la bibliothèque` : `${faits.length} médias ajoutés à la bibliothèque`, 'success');
      etat.sel = `medias:${faits[faits.length - 1].fichier}`;
    }
    rafraichir();
  }

  // --- Dossiers ---
  async function nouveauDossier(parent = etat.dans) {
    const v = await Dialogs.form({
      title: 'Nouveau dossier', okLabel: 'Créer',
      fields: [{ key: 'nom', label: 'Nom', type: 'text', value: '' }, ...(parent ? [{ type: 'info', text: `Dans « ${parent} »` }] : [])],
    });
    const nom = v && v.nom.replace(/\//g, '-').trim();
    if (!nom) return;
    const chemin = B.dossier(parent ? `${parent}/${nom}` : nom);
    etat.camp.meta.dossiers = [...new Set([...(etat.camp.meta.dossiers || []), chemin])];
    await api.ecrireMeta(etat.camp.meta);
    etat.dans = chemin;
    rafraichir();
  }
  async function renommerDossier(chemin) {
    const parent = chemin.split('/').slice(0, -1).join('/');
    const v = await Dialogs.form({ title: 'Renommer le dossier', okLabel: 'Renommer', fields: [{ key: 'nom', label: 'Nom', type: 'text', value: chemin.split('/').pop() }] });
    const nom = v && v.nom.replace(/\//g, '-').trim();
    if (!nom) return;
    const vers = B.dossier(parent ? `${parent}/${nom}` : nom);
    deplacerDossier(chemin, vers);
  }
  function deplacerDossier(de, vers) {
    if (de === vers || vers.startsWith(`${de}/`)) return;
    for (const e of tous()) {
      const d = B.deplacerChemin(e.dossier, de, vers);
      if (d !== e.dossier) { e.ref.dossier = d; sauver(e); }
    }
    etat.camp.meta.dossiers = (etat.camp.meta.dossiers || []).map((d) => B.deplacerChemin(d, de, vers));
    api.ecrireMeta(etat.camp.meta).catch(erreur);
    if (etat.dans === de || etat.dans.startsWith(`${de}/`)) etat.dans = B.deplacerChemin(etat.dans, de, vers);
    rafraichir();
  }
  async function supprimerDossier(chemin) {
    const dedans = tous().filter((e) => e.dossier === chemin || e.dossier.startsWith(`${chemin}/`));
    const parent = chemin.split('/').slice(0, -1).join('/');
    if (dedans.length) {
      const ok = await Dialogs.ask(`Supprimer le dossier « ${chemin.split('/').pop()} » ?`, `Ses ${dedans.length} élément(s) ne sont pas supprimés : ils remontent ${parent ? `dans « ${parent} »` : 'à la racine'}.`,
        [{ label: 'Annuler', value: false }, { label: 'Supprimer le dossier', value: true, primary: true }]);
      if (!ok) return;
    }
    for (const e of dedans) { e.ref.dossier = B.deplacerChemin(e.dossier, chemin, parent); sauver(e); }
    etat.camp.meta.dossiers = (etat.camp.meta.dossiers || []).filter((d) => d !== chemin && !d.startsWith(`${chemin}/`));
    await api.ecrireMeta(etat.camp.meta);
    if (etat.dans === chemin || etat.dans.startsWith(`${chemin}/`)) etat.dans = parent;
    rafraichir();
  }
  function ranger(cle, dossier) {
    const e = trouver(cle);
    if (!e || e.dossier === dossier) return;
    e.ref.dossier = dossier;
    sauver(e);
    notify(`« ${e.nom} » rangé dans ${dossier ? `« ${dossier} »` : 'la racine'}`, 'info', 2200);
    rafraichir();
  }

  // =========================================================================
  // Affichage
  // =========================================================================
  function rafraichir() {
    if (!etat.camp) return;
    $('#camp-titre').textContent = etat.camp.meta.nom;
    for (const b of $$('#sections [data-vue]')) b.classList.toggle('on', b.dataset.vue === etat.vue);
    for (const v of $$('#hub > .vue')) v.hidden = v.id !== `vue-${etat.vue}`;
    if (etat.vue === 'accueil') vueAccueil();
    else if (etat.vue === 'biblio') vueBiblio();
    else if (SECTIONS[etat.vue]) SECTIONS[etat.vue].rendre($(`#vue-${etat.vue}`), ctx);
  }

  // Les sections dans leurs propres fichiers (hub-*.js).
  const SECTIONS = { regles: VueRegles, macros: VueMacros, cartes: VueCartes, seances: VueSeances, tableaux: VueTableaux, joueurs: VueJoueurs, suivi: VueSuivi };

  // --- Accueil de la campagne : le tableau de bord ---
  function vueAccueil() {
    const c = etat.camp;
    const liste = tous();
    const n = B.compter(liste);
    const v = $('#vue-accueil');
    const nom = el('input', { className: 'titre-campagne', value: c.meta.nom, 'aria-label': 'Nom de la campagne' });
    nom.addEventListener('change', () => { c.meta.nom = nom.value.trim() || c.meta.nom; api.ecrireMeta(c.meta).catch(erreur); $('#camp-titre').textContent = c.meta.nom; });
    const desc = el('textarea', { className: 'description-campagne', value: c.meta.description || '', placeholder: 'Une phrase pour situer la campagne…', rows: 2 });
    desc.addEventListener('change', () => { c.meta.description = desc.value; api.ecrireMeta(c.meta).catch(erreur); });
    const aller = (vue, plus = {}) => { Object.assign(etat, { vue, ...plus }); rafraichir(); };

    // La couverture : une image de la bibliothèque.
    const images = c.medias.filter((m) => B.sorteMedia(m.fichier) === 'image');
    const couverture = c.meta.couverture && c.medias.some((m) => m.fichier === c.meta.couverture) ? c.meta.couverture : '';
    const choisirCouverture = (ev) => ouvrirMenu(ev.currentTarget, images.length
      ? [{ titre: 'Image de couverture' }, ...images.slice(0, 40).map((m) => ({ libelle: B.nomMedia(m), icone: 'file-media', coche: m.fichier === couverture, faire: () => { c.meta.couverture = m.fichier; api.ecrireMeta(c.meta).catch(erreur); rafraichir(); } })), couverture ? '-' : null, couverture ? { libelle: 'Sans couverture', icone: 'close', faire: () => { c.meta.couverture = ''; api.ecrireMeta(c.meta).catch(erreur); rafraichir(); } } : null]
      : [{ libelle: 'Ajoute d\'abord des images à la bibliothèque', icone: 'info', inactif: true, faire: () => {} }]);
    const tete = el('div', { className: `tete-campagne${couverture ? ' avec-image' : ''}` },
      couverture ? el('div', { className: 'couverture', style: `background-image:url("${urlMedia(couverture)}")` }) : '',
      el('div', { className: 'tete-texte' }, nom, desc),
      el('button', { className: 'icon-button bouton-couverture', title: 'Image de couverture', onclick: choisirCouverture }, ico('file-media')));

    // Les séances : la prochaine, la dernière.
    const seances = [...c.seances].sort((a, b) => String(a.date || '9999').localeCompare(String(b.date || '9999')) || a.maj - b.maj);
    const prochaine = seances.find((s) => s.etat === 'en_cours') || seances.find((s) => s.etat === 'prevue');
    const derniere = [...seances].reverse().find((s) => s.etat === 'terminee');
    const jours = (d) => { if (!d) return ''; const j = Math.round((new Date(`${d}T12:00`) - new Date(new Date().toDateString())) / 864e5); return j === 0 ? 'aujourd\'hui' : j === 1 ? 'demain' : j > 1 ? `dans ${j} jours` : j === -1 ? 'hier' : `il y a ${-j} jours`; };
    const dateLongue = (d) => (d ? new Date(`${d}T12:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) : '');
    const ouvrirSeance = (s) => { VueSeances.selSeance = s.id; VueSeances.selScene = null; aller('seances'); };
    const carteProchaine = el('section', { className: 'panneau carte-accueil carte-seance' },
      el('div', { className: 'panneau-tete' }, prochaine?.etat === 'en_cours' ? 'Séance en cours' : 'Prochaine séance'),
      prochaine
        ? el('div', { className: 'bloc-corps' },
          el('b', { className: 'grand' }, prochaine.nom),
          el('p', { className: 'aide' }, prochaine.date ? `${dateLongue(prochaine.date)}${prochaine.heure ? `, ${prochaine.heure.replace(':', ' h ')}` : ''} · ${jours(prochaine.date)}` : 'Pas encore de date'),
          (c.meta.agenda?.dates || []).some((t) => t > Date.now()) ? el('p', { className: 'aide' }, ico('calendar'), ` Sondage : ${c.meta.agenda.dates.filter((t) => t > Date.now()).length} dates proposées`) : '',
          el('div', { className: 'mini-valeurs' }, el('span', {}, `${prochaine.scenes.length} scène${prochaine.scenes.length > 1 ? 's' : ''}`), prochaine.jouees.length ? el('span', {}, `${prochaine.jouees.length} jouée${prochaine.jouees.length > 1 ? 's' : ''}`) : ''),
          el('div', { className: 'ajouts' },
            el('button', { className: 'button small primary', onclick: () => boutonSeance().catch(erreur) }, ico('play'), prochaine.etat === 'en_cours' ? 'Reprendre' : 'Lancer'),
            el('button', { className: 'button small', onclick: () => ouvrirSeance(prochaine) }, ico('edit'), 'Préparer'),
            prochaine.etat === 'prevue' ? el('button', { className: 'button small', onclick: () => fenetreAgenda(prochaine).catch(erreur) }, ico('calendar'), 'Date') : ''))
        : el('div', { className: 'bloc-corps' }, el('p', { className: 'aide' }, 'Aucune séance prévue.'),
          el('button', { className: 'button small primary', onclick: () => boutonSeance().catch(erreur) }, ico('add'), 'Planifier une séance')));
    const resume = derniere ? (derniere.notes || '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 3).join(' ') : '';
    const jets = derniere ? derniere.journal.filter((j) => j.sorte === 'jet').length : 0;
    const carteDerniere = el('section', { className: 'panneau carte-accueil carte-seance' },
      el('div', { className: 'panneau-tete' }, 'Dernière séance'),
      derniere
        ? el('div', { className: 'bloc-corps' },
          el('b', { className: 'grand' }, derniere.nom),
          el('p', { className: 'aide' }, derniere.date ? `${dateLongue(derniere.date)} · ${jours(derniere.date)}` : ''),
          resume ? el('p', { className: 'resume-seance' }, resume.slice(0, 280)) : '',
          el('div', { className: 'mini-valeurs' }, el('span', {}, `${derniere.jouees.length} scène${derniere.jouees.length > 1 ? 's' : ''} jouée${derniere.jouees.length > 1 ? 's' : ''}`), el('span', {}, `${jets} jet${jets > 1 ? 's' : ''}`), el('span', {}, `${derniere.journal.length} lignes au journal`)),
          el('div', { className: 'ajouts' }, el('button', { className: 'button small', onclick: () => ouvrirSeance(derniere) }, ico('history'), 'Revoir'),
            Seance.aRecap(derniere) ? el('button', { className: 'button small', onclick: () => Seance.revoirRecap(derniere) }, ico('graph'), 'Récap') : ''))
        : el('div', { className: 'bloc-corps' }, el('p', { className: 'aide' }, 'Pas encore de séance jouée.')));

    // L'équipe : qui joue qui, et qui est là.
    const eq = c.meta.equipe || [];
    const enLigne = new Set((Seance.S.reseau?.clients || []).filter((k) => k.connecte).map((k) => k.joueur));
    const terminees = seances.filter((s) => s.etat !== 'prevue');
    const carteEquipe = el('section', { className: 'panneau carte-accueil' },
      el('div', { className: 'panneau-tete' }, 'L\'équipe', el('span', { className: 'spacer' }), el('button', { className: 'button small', onclick: () => aller('joueurs') }, 'Gérer')),
      eq.length
        ? el('div', { className: 'bloc-corps equipe-mini' }, ...eq.map((x) => {
          const f = c.fiches.find((y) => y.id === x.fiche);
          const venu = terminees.filter((s) => x.seances.includes(s.id)).length;
          return el('div', { className: 'membre' },
            f?.image ? el('img', { src: urlMedia(f.image), alt: '' }) : el('span', { className: 'pastille' }, (x.nom || '?')[0].toUpperCase()),
            el('div', {}, el('b', {}, x.nom, enLigne.has(x.joueur) ? el('span', { className: 'point en-ligne', title: 'En ligne' }) : ''), el('small', {}, f ? f.nom : x.invite && !x.joueur ? 'invité' : 'sans personnage')),
            terminees.length ? el('small', { className: 'presence' }, `${venu}/${terminees.length}`) : '');
        }))
        : el('div', { className: 'bloc-corps' }, el('p', { className: 'aide' }, 'Personne encore. Invite tes joueurs depuis la section Joueurs.'),
          el('button', { className: 'button small', onclick: () => aller('joueurs') }, ico('person-add'), 'Inviter')));

    // Völva 0.12 : les chiffres de la campagne.
    const st = c.stats;
    const jouees = seances.filter((s) => s.etat === 'terminee').length;
    const chiffre = (v, l) => el('div', { className: 'recap-chiffre' }, el('b', {}, String(v)), el('span', {}, l));
    const pl = (v, mot) => `${mot}${v > 1 ? 's' : ''}`;
    const lignesJoueurs = eq.filter((x) => st.joueurs[x.joueur]).map((x) => {
      const j = st.joueurs[x.joueur];
      const m = Stats.moyenne(j);
      return el('tr', {}, el('td', {}, x.nom), el('td', {}, String(j.des)), el('td', {}, String(j.critiques)), el('td', {}, String(j.echecs)), el('td', {}, m === null ? '·' : (Math.round(m * 10) / 10).toLocaleString('fr-FR')), el('td', {}, String(j.degats)), el('td', {}, `${Succes.nombre(st, x.joueur)}/${Succes.LISTE.length}`));
    });
    const carteChiffres = st && (st.prep || st.joue || st.jets) ? el('section', { className: 'panneau carte-accueil carte-chiffres' },
      el('div', { className: 'panneau-tete' }, 'Statistiques'),
      el('div', { className: 'bloc-corps' },
        el('div', { className: 'recap-chiffres' },
          chiffre(Stats.duree(st.prep), 'de préparation'),
          chiffre(Stats.duree(st.joue), 'de jeu'),
          chiffre(jouees, pl(jouees, 'séance')),
          chiffre(st.des, pl(st.des, 'dé')),
          chiffre(st.critiques, pl(st.critiques, 'critique')),
          chiffre(st.echecs, pl(st.echecs, 'échec')),
          st.degats ? chiffre(st.degats, `${pl(st.degats, 'dégât')} ${pl(st.degats, 'reçu')}`) : ''),
        lignesJoueurs.length ? el('table', { className: 'table-chiffres' },
          el('thead', {}, el('tr', {}, ...['', 'Dés', 'Critiques', 'Échecs', 'Moy. d20', 'Dégâts reçus', 'Succès'].map((t) => el('th', {}, t)))),
          el('tbody', {}, ...lignesJoueurs)) : '')) : '';

    // Les tableaux blancs : les derniers touchés (les tiens et ceux que les joueurs partagent).
    const tableaux = [...c.tableaux].sort((a, b) => (b.maj || 0) - (a.maj || 0)).slice(0, 5);
    const carteTableaux = el('section', { className: 'panneau carte-accueil' },
      el('div', { className: 'panneau-tete' }, 'Tableaux blancs'),
      tableaux.length
        ? el('div', { className: 'liste' }, ...tableaux.map((t) => el('button', { className: 'ligne-element', onclick: () => { VueTableaux.ouvrir(t.id); aller('tableaux'); } },
          ico('pinned'), el('span', { className: 'ligne-nom' }, t.nom), el('small', {}, t.proprietaire ? Seance.nomJoueur(t.proprietaire) : `${t.elements.length} carte${t.elements.length > 1 ? 's' : ''}`))))
        : el('p', { className: 'aide' }, 'Pour réfléchir : pistes, intrigues, liens entre les PNJ.'));

    // Le suivi : la date du monde, les quêtes en cours.
    const sv = c.suivi;
    const enCours = sv.quetes.filter((q) => q.etat === 'cours' || q.etat === 'piste').slice(0, 5);
    const prochainEv = sv.calendrier.evenements.find((e) => Suivi.comparer(e, sv.calendrier.date) >= 0);
    const carteSuivi = el('section', { className: 'panneau carte-accueil' },
      el('div', { className: 'panneau-tete' }, 'Suivi', el('span', { className: 'spacer' }), el('small', { className: 'date-mini' }, Suivi.dateTexte(sv.calendrier.date, sv.calendrier))),
      enCours.length || prochainEv
        ? el('div', { className: 'liste' }, ...enCours.map((q) => el('button', { className: 'ligne-element', onclick: () => aller('suivi') },
          el('i', { className: `codicon codicon-${q.etat === 'piste' ? 'search' : 'circle-large'}`, style: `color:${q.etat === 'piste' ? '#fbbf24' : '#a78bfa'}` }), el('span', { className: 'ligne-nom' }, q.nom),
          el('small', {}, q.objectifs.length ? `${q.objectifs.filter((o) => o.fait).length}/${q.objectifs.length}` : Suivi.ETIQUETTE[q.etat]))),
        prochainEv ? el('button', { className: 'ligne-element', onclick: () => aller('suivi') }, ico('calendar'), el('span', { className: 'ligne-nom' }, prochainEv.texte), el('small', {}, Suivi.dateTexte(prochainEv, sv.calendrier))) : '')
        : el('p', { className: 'aide' }, 'Les quêtes, les factions, la date du monde.', el('br'), el('button', { className: 'button small', onclick: () => aller('suivi') }, ico('checklist'), 'Ouvrir le suivi')));
    const tuiles = el('div', { className: 'tuiles' });
    for (const [id, libelle] of B.FILTRES.slice(1)) {
      tuiles.append(el('button', { className: 'tuile', onclick: () => aller('biblio', { filtre: id, dans: '' }) },
        el('b', {}, String(n[id])), el('span', {}, libelle)));
    }
    const recents = [...liste].sort((a, b) => b.maj - a.maj).slice(0, 8);
    const listeRecents = el('div', { className: 'liste' });
    for (const e of recents) listeRecents.append(ligneElement(e, () => aller('biblio', { sel: e.cle })));
    v.replaceChildren(el('div', { className: 'accueil-campagne' },
      tete,
      el('div', { className: 'colonnes trois' }, carteProchaine, carteDerniere, carteEquipe),
      carteChiffres,
      tuiles,
      el('div', { className: 'colonnes trois' },
        carteSuivi,
        el('section', { className: 'panneau carte-accueil' },
          el('div', { className: 'panneau-tete' }, 'Modifiés récemment'),
          recents.length ? listeRecents : el('p', { className: 'aide' }, 'Rien encore. Ouvre la Bibliothèque et ajoute une fiche, une note ou dépose des images.')),
        carteTableaux,
        el('section', { className: 'panneau carte-accueil' },
          el('div', { className: 'panneau-tete' }, 'Ajouter'),
          el('div', { className: 'ajouts' },
            ...['pj', 'pnj', 'monstre', 'objet', 'note', 'table'].map((s) => el('button', { className: 'button small', onclick: () => creer(s).catch(erreur) }, ico(B.SORTES[s].icone), B.SORTES[s].libelle)),
            el('button', { className: 'button small', onclick: () => importer(api.choisirMedias()).catch(erreur) }, ico('file-media'), 'Médias…'))),
      )));
  }

  function ligneElement(e, onclick) {
    const s = B.SORTES[e.sorte];
    return el('button', { className: 'ligne-element', onclick },
      el('i', { className: `codicon codicon-${s.icone}`, style: `color:${s.couleur}` }),
      el('span', { className: 'ligne-nom' }, e.nom),
      el('small', {}, e.dossier || s.court));
  }

  // --- Bibliothèque ---
  function vueBiblio() {
    const liste = tous();
    // Le dossier choisi a pu disparaître (renommé, supprimé).
    const dossiers = B.tousDossiers(liste, etat.camp.meta.dossiers || []);
    if (etat.dans && !dossiers.includes(etat.dans)) etat.dans = '';
    arbre(liste, dossiers);
    filtres(B.filtrer(liste, { dans: etat.dans, recherche: etat.recherche }));
    grille(B.filtrer(liste, etat));
    detail();
  }

  function arbre(liste, dossiers) {
    const a = $('#arbre');
    a.replaceChildren();
    const ligne = (chemin, nom, niveau) => {
      const n = liste.filter((e) => e.dossier === chemin || (chemin && e.dossier.startsWith(`${chemin}/`))).length;
      const r = el('div', { className: `ligne dossier${etat.dans === chemin ? ' on' : ''}`, style: `padding-left:${6 + niveau * 14}px`, title: chemin || 'Toute la bibliothèque', onclick: () => { etat.dans = chemin; rafraichir(); } },
        ico(chemin ? (etat.dans === chemin ? 'folder-opened' : 'folder') : 'library'),
        el('span', { className: 'ligne-nom' }, nom),
        el('small', {}, String(chemin ? n : liste.length)));
      if (chemin) {
        r.append(el('span', { className: 'ligne-actions' },
          el('button', { className: 'icon-button', title: 'Nouveau sous-dossier', onclick: (ev) => { ev.stopPropagation(); nouveauDossier(chemin).catch(erreur); } }, ico('new-folder')),
          el('button', { className: 'icon-button', title: 'Renommer', onclick: (ev) => { ev.stopPropagation(); renommerDossier(chemin).catch(erreur); } }, ico('edit')),
          el('button', { className: 'icon-button', title: 'Supprimer le dossier', onclick: (ev) => { ev.stopPropagation(); supprimerDossier(chemin).catch(erreur); } }, ico('trash'))));
      }
      // Glisser une carte (ou un dossier) ici pour la ranger.
      r.addEventListener('dragover', (ev) => { if (ev.dataTransfer.types.includes('text/volva') || ev.dataTransfer.types.includes('text/volva-dossier')) { ev.preventDefault(); r.classList.add('cible'); } });
      r.addEventListener('dragleave', () => r.classList.remove('cible'));
      r.addEventListener('drop', (ev) => {
        r.classList.remove('cible');
        const cle = ev.dataTransfer.getData('text/volva');
        const dos = ev.dataTransfer.getData('text/volva-dossier');
        if (cle) { ev.preventDefault(); ranger(cle, chemin); }
        if (dos) { ev.preventDefault(); deplacerDossier(dos, B.dossier(`${chemin}/${dos.split('/').pop()}`)); }
      });
      if (chemin) {
        r.draggable = true;
        r.addEventListener('dragstart', (ev) => ev.dataTransfer.setData('text/volva-dossier', chemin));
      }
      a.append(r);
    };
    ligne('', 'Toute la bibliothèque', 0);
    for (const d of dossiers) ligne(d, d.split('/').pop(), d.split('/').length);
  }

  function filtres(visibles) {
    const n = B.compter(visibles);
    $('#filtres').replaceChildren(...B.FILTRES.map(([id, libelle]) => el('button', {
      className: `puce${etat.filtre === id ? ' on' : ''}`,
      onclick: () => { etat.filtre = id; rafraichir(); },
    }, libelle, el('small', {}, ` ${n[id]}`))));
  }

  function vignette(e) {
    const image = e.sorte === 'image' ? e.ref.fichier : e.ref.image;
    if (image) return el('div', { className: 'vignette', style: `background-image:url("${urlMedia(image)}")` });
    const s = B.SORTES[e.sorte];
    return el('div', { className: 'vignette vide', style: `--c:${s.couleur}` }, ico(s.icone));
  }

  function grille(liste) {
    const g = $('#grille');
    g.replaceChildren();
    const parNom = (a, b) => a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base', numeric: true });
    const tri = [...liste].sort(etat.recherche.trim() ? (a, b) => (b.score || 0) - (a.score || 0) || parNom(a, b) : parNom);
    if (!tri.length) {
      const vide = !tous().length;
      g.append(el('div', { className: 'grille-vide' },
        ico(vide ? 'library' : 'search'),
        el('p', {}, vide ? 'La bibliothèque est vide.' : 'Rien ne correspond.'),
        el('p', { className: 'aide' }, vide ? 'Ajoute une fiche, une note ou une table, ou dépose ici des images, musiques, vidéos et PDF.' : 'Essaie un autre filtre, un autre dossier, ou une autre recherche.')));
      return;
    }
    const cartes = el('div', { className: 'cartes' });
    for (const e of tri) {
      const s = B.SORTES[e.sorte];
      const c = el('button', { className: `carte${etat.sel === e.cle ? ' on' : ''}`, draggable: true, onclick: () => { etat.sel = e.cle; rafraichir(); } },
        vignette(e),
        el('span', { className: 'carte-sorte', style: `color:${s.couleur}` }, s.court, e.ref.visible === 'tous' ? el('i', { className: 'codicon codicon-eye', title: 'Visible par tout le monde' }) : ''),
        el('span', { className: 'carte-nom' }, e.nom),
        e.ligne ? el('span', { className: 'carte-ligne' }, e.ligne) : '',
        extraitCarte(e),
        e.tags.length ? el('span', { className: 'carte-tags' }, ...e.tags.slice(0, 4).map((t) => el('span', { className: 'tag' }, t))) : '');
      c.addEventListener('dragstart', (ev) => { ev.dataTransfer.setData('text/volva', e.cle); ev.dataTransfer.effectAllowed = 'move'; });
      cartes.append(c);
    }
    g.append(cartes);
  }

  // Quand la recherche a trouvé le mot dans le texte (notes, lignes d'une table…), un bout autour.
  function extraitCarte(e) {
    if (!etat.recherche.trim()) return '';
    const x = B.extrait(e, etat.recherche);
    return x ? el('span', { className: 'carte-extrait' }, x[0], el('mark', {}, x[1]), x[2]) : '';
  }

  // =========================================================================
  // Le panneau de droite : l'élément choisi
  // =========================================================================
  function champ(nom, controle, aide) {
    return el('label', { className: 'champ' }, el('span', { className: 'champ-nom' }, nom), controle, aide ? el('span', { className: 'champ-aide' }, aide) : '');
  }
  function entree(e, cle, props = {}) {
    const i = el('input', { type: 'text', value: e.ref[cle] ?? '', ...props });
    i.dataset.champ = cle;
    if (cle === 'nom') {
      i.addEventListener('change', () => {
        const frais = trouver(e.cle);
        if (frais && idParDefaut(frais) && !B.citePar(tous(), frais).length) changerId(frais, frais.nom, { silencieux: true }).catch(erreur);
      });
    }
    i.addEventListener('input', () => {
      e.ref[cle] = props.type === 'number' ? (i.value === '' ? '' : Number(i.value)) : i.value;
      if (cle === 'nom') e.nom = i.value;
      sauver(e);
      rafraichirLeger(e);
    });
    return i;
  }
  function choix(e, cle, options, apres) {
    const s = el('select', {}, ...options.map(([v, l]) => el('option', { value: v, textContent: l, selected: String(e.ref[cle] ?? '') === String(v) })));
    s.addEventListener('change', () => { e.ref[cle] = s.value; sauver(e); if (apres) apres(); else rafraichir(); });
    return s;
  }
  // Après une frappe : la carte de la grille et le titre se mettent à jour sans tout redessiner.
  function rafraichirLeger(e) {
    const frais = trouver(e.cle);
    if (!frais) return;
    const carte = $$('#grille .carte.on')[0];
    if (carte) {
      $('.carte-nom', carte).textContent = frais.nom;
      const l = $('.carte-ligne', carte);
      if (l) l.textContent = frais.ligne;
    }
    const t = $('#detail .detail-titre');
    if (t) t.textContent = frais.nom;
  }
  function champsCommuns(e) {
    const dossiers = B.tousDossiers(tous(), etat.camp.meta.dossiers || []);
    const tags = el('input', { type: 'text', value: e.ref.tags.join(', '), placeholder: 'secret, taverne…' });
    tags.addEventListener('change', () => { e.ref.tags = B.tags(tags.value); sauver(e); rafraichir(); });
    return el('div', { className: 'rangee deux' },
      champ('Dossier', choix(e, 'dossier', [['', '(racine)'], ...dossiers.map((d) => [d, d])])),
      champ('Visible par', choix(e, 'visible', B.VISIBILITES)),
      champ('Tags', tags, 'séparés par des virgules'));
  }

  function detail() {
    const d = $('#detail');
    const e = etat.sel ? trouver(etat.sel) : null;
    d.hidden = !e;
    if (!e) { d.replaceChildren(); return; }
    photographier(e);
    const s = B.SORTES[e.sorte];
    const g = groupe(e.cle);
    const tete = el('div', { className: 'detail-tete' },
      el('i', { className: `codicon codicon-${s.icone}`, style: `color:${s.couleur}` }),
      el('span', { className: 'detail-titre' }, e.nom),
      el('span', { className: 'detail-sorte' }, s.libelle),
      el('button', { className: 'icon-button', title: 'Fermer (Échap)', onclick: () => { etat.sel = null; rafraichir(); } }, ico('close')));
    const corps = el('div', { className: 'defile detail-corps' });
    if (g === 'fiches') editeurFiche(e, corps);
    else if (g === 'notes') editeurNote(e, corps);
    else if (g === 'tables') editeurTable(e, corps);
    else editeurMedia(e, corps);
    corps.append(sectionLiens(e));
    const mj = BiblioMj.boutons(e);
    if (mj.length > 1) corps.prepend(mj.shift());
    const pied = el('div', { className: 'detail-pied' },
      ...mj,
      g !== 'medias' ? el('button', { className: 'button small', onclick: () => dupliquer(e).catch(erreur) }, ico('copy'), 'Dupliquer') : el('button', { className: 'button small', onclick: () => api.montrerDossier(e.ref.fichier).catch(erreur) }, ico('folder-opened'), 'Montrer le fichier'),
      el('span', { className: 'spacer' }),
      el('button', { className: 'button small danger', onclick: () => supprimer(e).catch(erreur) }, ico('trash'), 'Supprimer'));
    d.replaceChildren(tete, corps, pied);
  }

  // Aller à un élément depuis un lien : une table se tire, le reste s'ouvre dans ce panneau.
  function suivreLien(cle, tirer = true) {
    const c = trouver(cle);
    if (!c) return;
    if (tirer && c.sorte === 'table') { tirage(c.ref); return; }
    Object.assign(etat, { vue: 'biblio', sel: cle });
    rafraichir();
  }
  const pastilleLien = (c) => el('button', { className: 'puce lien-puce', title: `Ouvrir : ${c.nom}`, onclick: () => suivreLien(c.cle, false) },
    el('i', { className: `codicon codicon-${B.SORTES[c.sorte].icone}`, style: `color:${B.SORTES[c.sorte].couleur}` }), c.nom);
  // Son identifiant (pour écrire [[identifiant]] ailleurs), ce vers quoi il mène et ce qui le cite.
  function sectionLiens(e) {
    const liste = tous();
    const id = B.idDe(e);
    const vers = B.liensDe(liste, e), par = B.citePar(liste, e);
    const copier = el('button', { className: 'icon-button', title: 'Copier le lien à coller dans une note ou une fiche', onclick: () => {
      api.copier(`[[${e.ref.id ?? id}]]`).then(() => notify(`Lien copié : [[${e.ref.id ?? id}]]`, 'success', 2500)).catch(erreur);
    } }, ico('link'));
    let idZone;
    if (groupe(e.cle) === 'medias') idZone = el('code', { title: 'À écrire dans une note, une fiche ou une table' }, `[[${id}]]`);
    else {
      const champId = el('input', { type: 'text', value: id, spellcheck: false, title: 'L\'identifiant : ce qu\'on écrit dans [[…]]. Le changer met à jour les liens des textes.' });
      champId.addEventListener('change', () => changerId(e, champId.value).then((ok) => { if (!ok) champId.value = e.ref.id; }).catch(erreur));
      champId.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') champId.blur(); });
      idZone = el('span', { className: 'liens-crochets' }, '[[', champId, ']]');
    }
    return el('div', { className: 'liens-element' },
      el('div', { className: 'liens-id' }, el('span', { className: 'champ-nom' }, 'Lien'), idZone, copier),
      vers.length ? el('div', { className: 'liens-ligne' }, el('span', { className: 'champ-nom' }, 'Mène à'), ...vers.map(pastilleLien)) : '',
      par.length ? el('div', { className: 'liens-ligne' }, el('span', { className: 'champ-nom' }, 'Cité dans'), ...par.map(pastilleLien)) : '');
  }
  // Taper [[ dans un texte propose les éléments de la bibliothèque ; Entrée, Tab ou un clic écrit le lien.
  function completerLiens(zone) {
    const menu = el('div', { className: 'completion-liens', hidden: true });
    let choix = [], i = 0;
    const debut = () => /\[\[([^\]\n|]{0,40})$/.exec(zone.value.slice(0, zone.selectionStart));
    const fermer = () => { menu.hidden = true; choix = []; };
    const dessiner = () => {
      menu.replaceChildren(...choix.map((c, k) => el('div', { className: `ligne${k === i ? ' on' : ''}`, onmousedown: (ev) => { ev.preventDefault(); i = k; inserer(); } },
        el('i', { className: `codicon codicon-${B.SORTES[c.sorte].icone}`, style: `color:${B.SORTES[c.sorte].couleur}` }), el('span', { className: 'ligne-nom' }, c.nom), el('small', {}, B.idDe(c)))));
      menu.hidden = !choix.length;
    };
    const inserer = () => {
      const m = debut(), c = choix[i];
      if (!m || !c) return fermer();
      const avant = zone.value.slice(0, zone.selectionStart - m[1].length);
      const apres = zone.value.slice(zone.selectionStart).replace(/^[^\]\n]*\]\]/, '');
      const lien = `${B.idDe(c)}]]`;
      zone.value = avant + lien + apres;
      zone.selectionStart = zone.selectionEnd = avant.length + lien.length;
      fermer();
      zone.dispatchEvent(new Event('input'));
    };
    zone.addEventListener('input', () => {
      const m = debut();
      if (!m) return fermer();
      choix = B.filtrer(tous(), { recherche: m[1] }).sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 8);
      i = 0; dessiner();
    });
    zone.addEventListener('keydown', (ev) => {
      if (menu.hidden) return;
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); i = (i + (ev.key === 'ArrowDown' ? 1 : choix.length - 1)) % choix.length; dessiner(); }
      else if (ev.key === 'Enter' || ev.key === 'Tab') { ev.preventDefault(); inserer(); }
      else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); fermer(); }
    });
    zone.addEventListener('blur', () => setTimeout(fermer, 100));
    return el('div', { className: 'avec-completion' }, zone, menu);
  }

  // --- Inventaire, capacités, niveaux ---
  // Un élément relié (ref) : l'objet ou la note de la bibliothèque, sinon null.
  const relie = (ref) => (ref ? B.resoudre(tous(), ref) : null);
  const jetDe = (ligne) => { const o = relie(ligne.ref); return o && o.sorte === 'objet' ? o.ref.jet : ''; };
  // Choisir un élément de la bibliothèque (ou écrire un nom libre) : une petite liste qui se filtre.
  function choisirElement(ancre, { titre, filtre, ajouter }) {
    const champRecherche = el('input', { type: 'search', placeholder: `${titre} : chercher, ou un nom libre puis Entrée` });
    const liste = el('div', { className: 'choix-liste' });
    const boite = el('div', { className: 'choix-element' }, champRecherche, liste);
    const fermer = () => { boite.remove(); document.removeEventListener('mousedown', dehors, true); };
    const dehors = (ev) => { if (!boite.contains(ev.target)) fermer(); };
    const maj = () => {
      const vus = B.filtrer(tous().filter(filtre), { recherche: champRecherche.value }).sort((a, b) => (b.score || 0) - (a.score || 0) || a.nom.localeCompare(b.nom, 'fr')).slice(0, 12);
      liste.replaceChildren(...vus.map((c) => el('div', { className: 'ligne', onmousedown: (ev) => { ev.preventDefault(); ajouter({ ref: B.idDe(c), nom: c.nom }); fermer(); } },
        el('i', { className: `codicon codicon-${B.SORTES[c.sorte].icone}`, style: `color:${B.SORTES[c.sorte].couleur}` }), el('span', { className: 'ligne-nom' }, c.nom), el('small', {}, c.ligne || ''))));
    };
    champRecherche.addEventListener('input', maj);
    champRecherche.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') { ev.stopPropagation(); fermer(); }
      if (ev.key === 'Enter' && champRecherche.value.trim()) { ajouter({ ref: '', nom: champRecherche.value.trim() }); fermer(); }
    });
    ancre.after(boite);
    maj();
    setTimeout(() => { champRecherche.focus(); document.addEventListener('mousedown', dehors, true); });
  }
  const nomLigne = (x) => { const o = relie(x.ref); return o ? el('a', { className: 'lien-interne', title: `Ouvrir : ${o.nom}`, onclick: () => suivreLien(o.cle, false) }, x.nom || o.nom) : el('span', {}, x.nom || x.ref || '?'); };
  function sectionInventaire(e, corps) {
    const f = e.ref;
    const lignes = el('div', { className: 'lignes-fiche' });
    const dessiner = () => lignes.replaceChildren(...f.inventaire.map((x, i) => {
      const q = el('input', { type: 'number', min: 0, value: x.quantite, title: 'Quantité' });
      q.addEventListener('change', () => { x.quantite = Math.max(0, Number(q.value) || 0); sauver(e); });
      const eq = el('input', { type: 'checkbox', checked: x.equipe, title: 'Équipé (porté, en main)' });
      eq.addEventListener('change', () => { x.equipe = eq.checked; sauver(e); });
      const jet = jetDe(x);
      return el('div', { className: `ligne-fiche${x.equipe ? ' equipe' : ''}` }, eq, nomLigne(x), q,
        jet ? el('button', { className: 'icon-button', title: `Lancer ${jet}`, onclick: () => lancerFormule(x.nom || 'Jet', jet, f) }, ico('symbol-event')) : el('span', { className: 'vide-icone' }),
        el('button', { className: 'icon-button', title: 'Retirer', onclick: () => { f.inventaire.splice(i, 1); sauver(e); dessiner(); } }, ico('close')));
    }));
    dessiner();
    const or = el('input', { type: 'number', value: f.or, min: 0, title: 'Pièces d\'or' });
    or.addEventListener('change', () => { f.or = Number(or.value) || 0; sauver(e); });
    const plus = el('button', { className: 'button small', onclick: () => choisirElement(plus, {
      titre: 'Un objet', filtre: (x) => x.sorte === 'objet',
      ajouter: (x) => { const deja = f.inventaire.find((y) => y.ref && y.ref === x.ref); if (deja) deja.quantite += 1; else f.inventaire.push({ ...x, quantite: 1, equipe: false, notes: '' }); sauver(e); dessiner(); },
    }) }, ico('add'), 'Objet');
    corps.append(el('div', { className: 'sous-titre' }, 'Inventaire'), lignes,
      el('div', { className: 'rangee pied-section' }, plus, el('span', { className: 'spacer' }), el('label', { className: 'or' }, 'Or', or)));
  }
  function sectionCapacites(e, corps) {
    const f = e.ref;
    const lignes = el('div', { className: 'lignes-fiche' });
    const dessiner = () => lignes.replaceChildren(...f.capacites.map((x, i) => {
      const sorte = el('select', { title: 'Sorte' }, ...B.CAPACITES.map(([k, l]) => el('option', { value: k, textContent: l, selected: x.sorte === k })));
      sorte.addEventListener('change', () => { x.sorte = sorte.value; sauver(e); });
      const jet = el('input', { type: 'text', value: x.jet, placeholder: 'Jet (2d6 + @mod_sag)', title: 'Le jet de la capacité' });
      jet.addEventListener('change', () => { x.jet = jet.value.trim(); sauver(e); });
      const max = el('input', { type: 'number', min: 0, value: x.max, title: 'Utilisations (0 = sans limite)' });
      max.addEventListener('change', () => { x.max = Math.max(0, Number(max.value) || 0); x.restant = Math.min(x.restant, x.max) || x.max; sauver(e); dessiner(); });
      const recharge = el('select', { title: 'Se recharge' }, ...[['court', 'repos court'], ['long', 'repos long'], ['', 'jamais']].map(([k, l]) => el('option', { value: k, textContent: l, selected: x.recharge === k })));
      recharge.addEventListener('change', () => { x.recharge = recharge.value; sauver(e); });
      const usages = x.max ? el('span', { className: 'usages' },
        el('button', { className: 'icon-button', title: 'Utiliser', onclick: () => { x.restant = Math.max(0, x.restant - 1); sauver(e); dessiner(); } }, ico('remove')),
        el('b', {}, `${x.restant}/${x.max}`)) : el('span', { className: 'usages' }, el('small', {}, '∞'));
      return el('div', { className: 'ligne-fiche capacite' },
        el('div', { className: 'cap-haut' }, nomLigne(x), usages,
          x.jet ? el('button', { className: 'icon-button', title: `Lancer ${x.jet}`, onclick: () => { lancerFormule(x.nom, x.jet, f); if (x.max && x.restant > 0) { x.restant -= 1; sauver(e); dessiner(); } } }, ico('symbol-event')) : el('span', { className: 'vide-icone' }),
          el('button', { className: 'icon-button', title: 'Retirer', onclick: () => { f.capacites.splice(i, 1); sauver(e); dessiner(); } }, ico('close'))),
        el('div', { className: 'cap-bas' }, sorte, jet, el('label', { title: 'Utilisations (0 = sans limite)' }, '×', max), recharge));
    }));
    dessiner();
    const repos = (sorte) => { for (const x of f.capacites) if (x.max && (x.recharge === 'court' ? true : x.recharge === 'long' && sorte === 'long')) x.restant = x.max; sauver(e); dessiner(); notify(sorte === 'long' ? 'Repos long : tout est rechargé.' : 'Repos court : ce qui se recharge au repos court est rechargé.', 'info', 2500); };
    const plus = el('button', { className: 'button small', onclick: () => choisirElement(plus, {
      titre: 'Un sort, une aptitude', filtre: (x) => ['note', 'objet'].includes(x.sorte),
      ajouter: (x) => { f.capacites.push({ ...x, sorte: /sort/i.test(relie(x.ref)?.tags?.join(' ') || '') ? 'sort' : 'aptitude', jet: '', max: 0, restant: 0, recharge: 'long', notes: '' }); sauver(e); dessiner(); },
    }) }, ico('add'), 'Capacité');
    corps.append(el('div', { className: 'sous-titre' }, 'Sorts et aptitudes'), lignes,
      el('div', { className: 'rangee pied-section' }, plus, el('span', { className: 'spacer' }),
        el('button', { className: 'button small', onclick: () => repos('court') }, ico('coffee'), 'Repos court'),
        el('button', { className: 'button small', onclick: () => repos('long') }, ico('refresh'), 'Repos long')));
  }
  async function monterNiveau(e) {
    const f = e.ref;
    const v = await Dialogs.form({
      title: `${f.nom} passe au niveau ${(f.niveau || 1) + 1}`, okLabel: 'Monter de niveau',
      fields: [
        { key: 'pv', label: 'PV gagnés : un nombre ou un jet', type: 'text', value: f.derniereFormulePv || '1d8 + @mod_con' },
        { key: 'note', label: 'Ce qu\'il gagne (aptitudes, sorts…)', type: 'text', value: '' },
      ],
    });
    if (!v) return;
    const r = lancerFormule('PV gagnés', v.pv || '0', f);
    if (!r) return;
    const gain = Math.max(1, Math.round(r.total));
    f.niveau = (f.niveau || 1) + 1;
    f.pv_max = (f.pv_max || 0) + gain;
    f.pv = (f.pv || 0) + gain;
    f.derniereFormulePv = v.pv;
    f.progression.push({ niveau: f.niveau, date: new Date().toISOString().slice(0, 10), pv: gain, note: v.note || '' });
    sauver(e);
    notify(`${f.nom} est niveau ${f.niveau} (+${gain} PV).`, 'success', 4000);
    rafraichir();
  }

  function editeurFiche(e, corps) {
    const f = e.ref;
    const sortes = Object.entries(B.SORTES).filter(([, s]) => s.groupe === 'fiches').map(([id, s]) => [id, s.libelle]);
    corps.append(champ('Nom', entree(e, 'nom')));
    corps.append(el('div', { className: 'rangee' },
      champ('Sorte', choix(e, 'sorte', sortes, () => { Object.assign(f, { ...B.normFiche({ ...B.ficheVide(f.sorte), ...f }) }); rafraichir(); })),
      ...(f.sorte === 'pj' ? [champ('Joueur', entree(e, 'joueur'))] : f.sorte === 'pnj' ? [champ('Rôle', entree(e, 'role'))] : f.sorte === 'monstre' ? [champ('FP', entree(e, 'fp')), champ('Nombre', entree(e, 'nombre', { type: 'number', min: 1 }))] : [])));
    if (f.sorte === 'pj') {
      corps.append(el('div', { className: 'rangee' }, champ('Classe', entree(e, 'classe')), champ('Niveau', entree(e, 'niveau', { type: 'number', min: 1, max: 20 })),
        el('button', { className: 'button small monter-niveau', title: 'Monter d\'un niveau : PV gagnés, note', onclick: () => monterNiveau(e).catch(erreur) }, ico('arrow-up'), 'Niveau +1')));
    }
    corps.append(champ('En une ligne', entree(e, 'resume', { placeholder: 'Ce qu\'on retient en le voyant' })));
    // Portrait : une image de la bibliothèque.
    const images = etat.camp.medias.filter((m) => B.sorteMedia(m.fichier) === 'image');
    const portrait = el('div', { className: 'portrait' });
    const dessinerPortrait = () => portrait.replaceChildren(f.image ? el('img', { src: urlMedia(f.image), alt: '' }) : el('span', { className: 'aide' }, images.length ? 'Pas d\'image' : 'Ajoute des images à la bibliothèque pour en choisir une'));
    dessinerPortrait();
    corps.append(el('div', { className: 'rangee portrait-rangee' }, portrait,
      champ('Image', choix(e, 'image', [['', '(aucune)'], ...images.map((m) => [m.fichier, B.nomMedia(m)])], () => { dessinerPortrait(); rafraichir(); }))));
    if (f.carac) {
      // Les caractéristiques viennent des règles de la campagne (FOR, DEX… ou les tiennes).
      const regles = etat.camp.regles;
      const caracs = el('div', { className: 'caracs' });
      const mods = [];
      const majMods = () => { const v = Regles.contexte(f, regles, etat.camp.modeles); for (const [k, m] of mods) { try { const x = v.variable(`mod_${k}`); m.textContent = x === undefined ? '' : B.signe(x); } catch { m.textContent = ''; } } };
      for (const c of regles.caracs) {
        if (!(c.cle in f.carac)) f.carac[c.cle] = 10;
        const m = el('small', {});
        mods.push([c.cle, m]);
        const i = el('input', { type: 'number', value: f.carac[c.cle], min: 0, max: 99, 'aria-label': c.nom, title: `${c.nom} (@${c.cle})` });
        i.addEventListener('input', () => { f.carac[c.cle] = Number(i.value) || 0; majMods(); sauver(e); majCalculees(); });
        caracs.append(el('label', { className: 'carac' }, el('span', {}, c.court), i, m));
      }
      caracs.style.gridTemplateColumns = `repeat(${Math.min(6, Math.max(1, regles.caracs.length))}, minmax(0, 1fr))`;
      majMods();
      if (regles.caracs.length) corps.append(el('div', { className: 'sous-titre' }, 'Caractéristiques'), caracs);
      corps.append(el('div', { className: 'rangee quatre' },
        champ('PV', entree(e, 'pv', { type: 'number' })), champ('PV max', entree(e, 'pv_max', { type: 'number' })),
        champ('CA', entree(e, 'ca', { type: 'number' })), champ('Vitesse (m)', entree(e, 'vitesse', { type: 'number' }))));
      // Les champs du modèle de fiche (Santé mentale, Destin…), rangés par bloc.
      const champsModele = Regles.champsPour(etat.camp.modeles, f.sorte);
      const blocs = new Map();
      for (const c of champsModele) { const k = c.bloc || 'Champs de la campagne'; if (!blocs.has(k)) blocs.set(k, []); blocs.get(k).push(c); }
      for (const [titre, liste] of blocs) {
        const grille = el('div', { className: 'champs-fiche' });
        for (const c of liste) {
          const val = f.valeurs[c.cle] ?? c.defaut;
          let ctrl;
          if (c.type === 'calcul') { ctrl = el('output', { className: 'valeur-calculee' }); ctrl.dataset.calcul = c.cle; }
          else if (c.type === 'case') { ctrl = el('input', { type: 'checkbox', checked: Number(val) === 1 }); ctrl.addEventListener('change', () => { f.valeurs[c.cle] = ctrl.checked ? 1 : 0; sauver(e); majCalculees(); }); }
          else if (c.type === 'texte') { ctrl = el('input', { type: 'text', value: val }); ctrl.addEventListener('input', () => { f.valeurs[c.cle] = ctrl.value; sauver(e); }); }
          else {
            ctrl = el('input', { type: 'number', value: Number(val) || 0 });
            ctrl.addEventListener('input', () => { f.valeurs[c.cle] = Number(ctrl.value) || 0; sauver(e); majCalculees(); });
            if (c.type === 'jauge') {
              const max = el('output', { className: 'valeur-calculee' }); max.dataset.calcul = `${c.cle}_max`;
              ctrl = el('span', { className: 'jauge' }, ctrl, el('span', {}, '/'), max);
            }
          }
          grille.append(champ(c.nom, ctrl, c.visible === 'mj' ? 'MJ seulement' : ''));
        }
        corps.append(el('div', { className: 'sous-titre' }, titre), grille);
      }
      // Les variables calculées des règles (repliées).
      const calc = el('div', { className: 'calculees' });
      corps.append(el('details', { className: 'replie' }, el('summary', {}, 'Valeurs calculées'), calc));
      function majCalculees() {
        const v = Regles.contexte(f, regles, etat.camp.modeles);
        for (const o of $$('[data-calcul]', corps)) { try { o.textContent = Formules.joli(v.variable(o.dataset.calcul)); } catch (err) { o.textContent = '⚠'; o.title = err.message; } }
        calc.replaceChildren(...Regles.calculees(f, regles, etat.camp.modeles).map((l) => el('div', { className: 'valeur' }, el('span', {}, l.nom), el('code', {}, `@${l.cle}`), el('b', { title: l.erreur || '' }, l.erreur ? '⚠' : Formules.joli(l.valeur)))));
      }
      // Les macros de la fiche et de la campagne, et les jets des règles.
      const macros = etat.camp.macros.filter((m) => m.fiche === f.id || !m.fiche);
      corps.append(el('div', { className: 'sous-titre' }, 'Macros et jets'), el('div', { className: 'boutons-macros' },
        ...macros.map((m) => el('button', { className: `button small${m.fiche ? ' primary' : ''}`, title: m.fiche ? 'Macro de cette fiche' : 'Macro de la campagne', onclick: async () => {
          try {
            const r = await executerMacro(m, f);
            for (const x of r.sorties) notify(x.sorte === 'jet' ? `${m.nom} · ${x.texte} : ${Formules.joli(x.total)}  (${x.detail})` : `${m.nom} · ${x.texte}`, 'info', 6000);
          } catch (err) { notify(`${m.nom} : ${err.message}`, 'error'); }
        } }, ico(m.icone), m.nom)),
        ...regles.jets.slice(0, 3).map((j) => el('button', { className: 'button small', onclick: () => lancerFormule(j.nom, j.formule, f) }, ico('symbol-event'), j.nom)),
        el('button', { className: 'button small', title: 'Créer une macro pour cette fiche', onclick: () => {
          const m = { ...Macros.norm(Macros.simple(`Attaque de ${f.nom}`, '1d20 + @mod_for + @maitrise')), id: B.uid('macro', new Set(etat.camp.macros.map((x) => x.id))), fiche: f.id };
          etat.camp.macros.push(m); sauverFichier('macros'); VueMacros.sel = m.id; etat.vue = 'macros'; rafraichir();
        } }, ico('add'), 'Macro')));
      majCalculees();
    }
    if (f.sorte === 'objet') {
      corps.append(el('div', { className: 'rangee trois' },
        champ('Prix', entree(e, 'prix', { placeholder: '15 po' })), champ('Poids', entree(e, 'poids', { placeholder: '1,5 kg' })),
        champ('Jet', entree(e, 'jet', { placeholder: '1d8 + @mod_for' }), 'Lancé depuis l\'inventaire')));
    } else {
      sectionInventaire(e, corps);
      sectionCapacites(e, corps);
    }
    const notes = el('textarea', { value: f.notes || '', rows: 7, placeholder: f.sorte === 'monstre' ? 'Attaques, capacités, tactique…' : 'Ce qu\'il faut savoir…' });
    notes.addEventListener('input', () => { f.notes = notes.value; sauver(e); });
    corps.append(champ('Notes', completerLiens(notes), 'Tape [[ pour un lien vers un autre élément'));
    corps.append(champsCommuns(e));
  }

  function editeurNote(e, corps) {
    const n = e.ref;
    corps.append(champ('Nom', entree(e, 'nom')));
    const lire = el('div', { className: 'markdown' });
    const ecrireZone = el('textarea', { className: 'zone-note', value: n.texte, rows: 16, placeholder: '# Titre\n\n- une liste\n**gras**, *italique*\n[[epee-longue]] : un lien vers une fiche, une note, une table…' });
    ecrireZone.addEventListener('input', () => { n.texte = ecrireZone.value; sauver(e); });
    const zoneEtListe = completerLiens(ecrireZone);
    const bascule = el('div', { className: 'seg' });
    const montrer = (mode) => {
      etat.modeNote = mode;
      for (const b of bascule.children) b.classList.toggle('on', b.dataset.mode === mode);
      if (mode === 'lire') lire.innerHTML = B.markdown(n.texte, B.lienVers(tous())) || '<p class="aide">Note vide.</p>';
      lire.hidden = mode !== 'lire';
      zoneEtListe.hidden = mode === 'lire';
    };
    for (const [mode, libelle] of [['ecrire', 'Écrire'], ['lire', 'Lire']]) bascule.append(el('button', { textContent: libelle, onclick: () => montrer(mode) }));
    for (const b of bascule.children) b.dataset.mode = b.textContent === 'Écrire' ? 'ecrire' : 'lire';
    corps.append(el('div', { className: 'rangee note-barre' }, bascule, el('span', { className: 'champ-aide' }, 'Markdown : # titre, - liste, **gras**, [[lien]]')), zoneEtListe, lire);
    // Un lien dans une note lue : une table se tire, une fiche ou une note s'ouvre.
    lire.addEventListener('click', (ev) => {
      const l = ev.target.closest('.lien-interne[data-cle]');
      if (l) suivreLien(l.dataset.cle);
    });
    montrer(etat.modeNote || (n.texte ? 'lire' : 'ecrire'));
    corps.append(champsCommuns(e));
  }

  function tirage(t) {
    const r = B.tirer(t, etat.camp.tables);
    etat.tirages = [{ table: t.nom, ...r }, ...etat.tirages].slice(0, 6);
    // Le panneau de la table montre déjà le tirage ; ailleurs (lien dans une note), une notification.
    if (etat.sel === `tables:${t.id}`) detail();
    else notify(`${t.nom} : ${r.texte}`, 'info', 5000);
    return r;
  }

  function editeurTable(e, corps) {
    const t = e.ref;
    corps.append(champ('Nom', entree(e, 'nom')));
    const resultat = el('div', { className: 'tirage' });
    const derniers = etat.tirages.filter((x) => x.table === t.nom);
    if (derniers.length) {
      resultat.append(el('div', { className: 'tirage-principal' }, el('small', {}, derniers[0].jet ? `Jet : ${derniers[0].jet}` : ''), el('b', {}, derniers[0].texte)));
      for (const x of derniers.slice(1, 4)) resultat.append(el('div', { className: 'tirage-ancien' }, x.texte));
    }
    corps.append(el('div', { className: 'rangee' },
      el('button', { className: 'button primary', onclick: () => tirage(t) }, ico('symbol-event'), `Tirer${B.deTable(t) ? ` (${B.deTable(t)})` : ''}`),
      el('span', { className: 'spacer' }),
      el('button', { className: 'button small', title: 'Une ligne par résultat', onclick: () => collerListe(e).catch(erreur) }, ico('list-unordered'), 'Coller une liste')), resultat);
    const lignes = el('div', { className: 'lignes-table' });
    const dessiner = () => {
      const plages = B.plages(t);
      lignes.replaceChildren(el('div', { className: 'ligne-table tete' }, el('span', {}, 'Dé'), el('span', {}, 'Résultat'), el('span', { title: 'Poids : 2 = deux fois plus de chances' }, 'Poids'), el('span', {})));
      t.lignes.forEach((l, i) => {
        const texte = el('input', { type: 'text', value: l.texte, placeholder: 'ex. {1d4} gobelins, ou [[Butin]]' });
        texte.addEventListener('input', () => { l.texte = texte.value; sauver(e); });
        const poids = el('input', { type: 'number', value: l.poids, min: 1, max: 100 });
        poids.addEventListener('change', () => { l.poids = Math.max(1, Math.round(Number(poids.value) || 1)); sauver(e); dessiner(); rafraichirLeger(e); });
        lignes.append(el('div', { className: 'ligne-table' }, el('span', { className: 'plage' }, plages[i]), texte, poids,
          el('button', { className: 'icon-button', title: 'Enlever la ligne', onclick: () => { t.lignes.splice(i, 1); sauver(e); dessiner(); rafraichirLeger(e); } }, ico('close'))));
      });
      lignes.append(el('button', { className: 'button small ajout-ligne', onclick: () => { t.lignes.push({ texte: '', poids: 1 }); sauver(e); dessiner(); rafraichirLeger(e); $$('.ligne-table input[type=text]', lignes).pop()?.focus(); } }, ico('add'), 'Ajouter une ligne'));
    };
    dessiner();
    corps.append(el('div', { className: 'sous-titre' }, 'Lignes'), lignes,
      el('p', { className: 'aide' }, 'Dés entre accolades : {2d6}. Le nom d\'une autre table entre doubles crochets la tire aussi : [[Butin]].'));
    corps.append(champsCommuns(e));
  }

  async function collerListe(e) {
    const v = await Dialogs.form({ title: 'Coller une liste', okLabel: 'Remplacer les lignes', width: 480,
      fields: [{ key: 'texte', label: 'Une ligne par résultat', type: 'textarea', value: e.ref.lignes.map((l) => l.texte).join('\n') }] });
    if (!v) return;
    e.ref.lignes = v.texte.split('\n').map((l) => l.replace(/^\s*(\d+(-\d+)?|[-*•])[.):]?\s+/, '').trim()).filter(Boolean).map((texte) => ({ texte, poids: 1 }));
    sauver(e);
    rafraichir();
  }

  function editeurMedia(e, corps) {
    const m = e.ref;
    const url = urlMedia(m.fichier);
    const apercu = el('div', { className: 'apercu-media' });
    if (e.sorte === 'image') apercu.append(el('img', { src: url, alt: '' }));
    else if (e.sorte === 'musique') apercu.append(el('div', { className: 'icone-media' }, ico('unmute')), el('audio', { src: url, controls: true, preload: 'metadata' }));
    else if (e.sorte === 'video') apercu.append(el('video', { src: url, controls: true, preload: 'metadata' }));
    else apercu.append(el('div', { className: 'icone-media' }, ico('file-pdf')), el('p', { className: 'aide' }, 'Un PDF : « Montrer le fichier » l\'ouvre dans l\'explorateur.'));
    if (m.nom === undefined) m.nom = B.nomMedia(m);
    corps.append(apercu, champ('Nom', entree(e, 'nom')), el('p', { className: 'aide' }, `${m.fichier} · ${B.taille(m.taille || 0)}`));
    corps.append(champsCommuns(e));
  }

  // =========================================================================
  // Menus, raccourcis, réglages
  // =========================================================================
  function menuAjouter(bouton) {
    const r = bouton.getBoundingClientRect();
    const menu = el('div', { className: 'menu', style: `top:${r.bottom + 4}px; right:${window.innerWidth - r.right}px` });
    const fermerMenu = () => { menu.remove(); document.removeEventListener('mousedown', dehors, true); };
    const dehors = (ev) => { if (!menu.contains(ev.target)) fermerMenu(); };
    const item = (icone, libelle, faire) => menu.append(el('button', { className: 'menu-item', onclick: () => { fermerMenu(); faire().catch(erreur); } }, ico(icone), libelle));
    for (const s of ['pj', 'pnj', 'monstre', 'objet']) item(B.SORTES[s].icone, B.SORTES[s].libelle, () => creer(s));
    menu.append(el('div', { className: 'menu-sep' }));
    item('note', 'Note', () => creer('note'));
    item('symbol-event', 'Table aléatoire', () => creer('table'));
    menu.append(el('div', { className: 'menu-sep' }));
    item('file-media', 'Images, musiques, vidéos, PDF…', () => importer(api.choisirMedias()));
    item('new-folder', 'Dossier', () => nouveauDossier());
    menu.append(el('div', { className: 'menu-sep' }));
    item('cloud-download', 'Importer depuis Tafl / Saga…', () => ImportTafl.ouvrir());
    document.body.append(menu);
    setTimeout(() => document.addEventListener('mousedown', dehors, true));
  }

  // Déposer des fichiers depuis l'explorateur sur la bibliothèque.
  function brancherDepot() {
    const centre = $('#centre');
    const depot = $('#depot');
    let compte = 0;
    const fichiers = (ev) => ev.dataTransfer && [...ev.dataTransfer.types].includes('Files');
    centre.addEventListener('dragenter', (ev) => { if (fichiers(ev)) { compte++; depot.hidden = false; } });
    centre.addEventListener('dragleave', (ev) => { if (fichiers(ev) && --compte <= 0) { compte = 0; depot.hidden = true; } });
    centre.addEventListener('dragover', (ev) => { if (fichiers(ev)) ev.preventDefault(); });
    centre.addEventListener('drop', (ev) => {
      if (!fichiers(ev)) return;
      ev.preventDefault();
      compte = 0;
      depot.hidden = true;
      const chemins = [...ev.dataTransfer.files].map((f) => api.cheminFichier(f)).filter(Boolean);
      if (chemins.length) importer(api.importerMedias(chemins)).catch(erreur);
    });
  }

  function clavier(ev) {
    if (Dialogs.isOpen()) return;
    if (Aide.clavier(ev)) return; // F1, et tout le clavier tant que l'aide est ouverte
    if (Seance.enCours && !$('#seance-vue').hidden) { Seance.clavier(ev); return; }
    const ctrl = ev.ctrlKey || ev.metaKey;
    const saisie = ev.target.closest('input, textarea, select, [contenteditable]');
    if (ctrl && ev.key === ',') { ev.preventDefault(); reglages(); return; }
    if (!etat.camp) return;
    if (ctrl && ['k', 'f'].includes(ev.key.toLowerCase())) { ev.preventDefault(); etat.vue = 'biblio'; rafraichir(); $('#recherche').focus(); $('#recherche').select(); return; }
    if (ev.key === 'Escape') {
      if (saisie === $('#recherche') && etat.recherche) { $('#recherche').value = ''; etat.recherche = ''; rafraichir(); return; }
      if (etat.sel && !saisie) { etat.sel = null; rafraichir(); }
      return;
    }
    if (saisie) return;
    if (ctrl && ev.key.toLowerCase() === 'z' && ['biblio', 'accueil'].includes(etat.vue)) { ev.preventDefault(); if (ev.shiftKey) refaire(); else annuler(); return; }
    if (ctrl && ev.key.toLowerCase() === 'y' && ['biblio', 'accueil'].includes(etat.vue)) { ev.preventDefault(); refaire(); return; }
    if (ev.key === 'Delete' && etat.sel && etat.vue === 'biblio') { const e = trouver(etat.sel); if (e) supprimer(e).catch(erreur); }
  }

  // --- Les sauvegardes automatiques ---
  async function fenetreSauvegardes() {
    const liste = el('div', { className: 'liste liste-mj' });
    const voile = el('div', { className: 'modal-overlay' });
    const fermer = () => voile.remove();
    const dateDe = (t) => new Date(t).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const remplir = async () => {
      const s = await api.sauvegardes();
      liste.replaceChildren(...s.map((x) => el('div', { className: 'ligne' }, ico('history'), el('span', { className: 'ligne-nom' }, dateDe(x.date)), el('small', {}, B.taille(x.taille)),
        el('button', { className: 'button small', title: 'Ouvre une copie de la campagne telle qu\'elle était (ta campagne d\'aujourd\'hui ne change pas)', onclick: async () => {
          try { fermer(); ecrire.maintenant(); const d = await api.restaurerSauvegarde(x.fichier); await ouvrir(d); notify('Copie ouverte. Ta campagne d\'aujourd\'hui est intacte, dans la liste des campagnes.', 'success', 6000); } catch (err) { erreur(err); }
        } }, ico('discard'), 'Ouvrir une copie'))));
      if (!s.length) liste.append(el('p', { className: 'aide' }, 'Pas encore de sauvegarde.'));
    };
    await remplir();
    voile.append(el('div', { className: 'modal fenetre-mj' },
      el('header', {}, el('span', { className: 'modal-title' }, 'Sauvegardes de la campagne'), el('button', { className: 'icon-button', title: 'Fermer', onclick: fermer }, ico('close'))),
      el('div', { className: 'corps-mj' },
        el('p', { className: 'aide' }, 'Völva sauvegarde la campagne à l\'ouverture (au plus toutes les 6 heures) et à la fin de chaque séance, et garde les 20 dernières. Les fichiers des médias n\'y sont pas : ils sont repris de la campagne.'),
        liste),
      el('footer', {},
        el('button', { className: 'button', onclick: () => api.montrerSauvegardes().catch(erreur) }, ico('folder-opened'), 'Montrer le dossier'),
        el('button', { className: 'button primary pousse-droite', onclick: async () => { try { ecrire.maintenant(); await new Promise((ok) => setTimeout(ok, 300)); await api.sauvegarder(); await remplir(); notify('Sauvegarde faite.', 'success', 2000); } catch (err) { erreur(err); } } }, ico('save'), 'Sauvegarder maintenant'))));
    voile.addEventListener('mousedown', (ev) => { if (ev.target === voile) fermer(); });
    $('#modal-root').append(voile);
  }

  const ACCENTS = ['#a78bfa', '#5ad1e6', '#ff7a3d', '#e0a526', '#ff7aa8', '#4ade80', '#f5f5f5'];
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
    const pastilles = el('div', { className: 'accent-swatches' });
    const familles = ((await window.claude?.autorisations?.().catch(() => [])) || []).filter((f) => f.gardable);
    let valeurs = {};
    const compteMj = blocCompteMj(() => valeurs.relaisAdresse ?? config.relaisAdresse);
    const v = await Dialogs.form({
      title: 'Réglages de Völva',
      okLabel: 'Enregistrer',
      width: 520,
      fields: [
        { key: 'accentColor', label: 'Couleur d\'accent', type: 'color', value: config.accentColor || ACCENTS[0] },
        { type: 'element', element: pastilles },
        { key: 'glass', label: 'Verre dépoli (glassmorphism)', type: 'checkbox', value: config.glass !== false },
        { key: 'windowBlur', label: blurOk ? 'Flou de Windows 11 derrière la fenêtre' : 'Flou de Windows 11 (non disponible ici)', type: 'checkbox', value: Boolean(config.windowBlur) },
        { key: 'dossierCampagnes', label: 'Dossier des campagnes', type: 'text', value: config.dossierCampagnes },
        { type: 'info', text: 'Les nouvelles campagnes y sont créées, et Völva y cherche les campagnes existantes.' },
        { key: 'relaisAdresse', label: 'Relais des séances en ligne (adresse)', type: 'text', value: config.relaisAdresse || '' },
        { type: 'element', element: compteMj },
        { key: 'relaisCle', label: 'Clé du relais (sans compte MJ)', type: 'text', value: config.relaisCle || '' },
        { type: 'info', text: 'Le relais (relais/ dans l\'Atelier, posé sur ton serveur) donne à chaque campagne un lien fixe pour les joueurs, sans ouvrir de port chez toi. Sans relais, les joueurs du même réseau passent par le lien « maison ».' },
        { key: 'claudeModel', label: 'Modèle de Loki (propulsé par Claude)', type: 'select', value: config.claudeModel || '', choices: [['', 'Par défaut (celui de Claude Code)'], ['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']] },
        { key: 'claudeCommand', label: 'Commande Claude Code', type: 'text', value: config.claudeCommand || 'claude' },
        { key: 'claudeCommandes', label: 'Loki peut lancer des commandes (PowerShell, Python…) : plus lent, rarement utile', type: 'checkbox', value: Boolean(config.claudeCommandes) },
        ...(familles.length ? [
          { type: 'info', text: 'Loki fait sans me demander la permission, pour de bon :' },
          ...familles.map((f) => ({ key: `sansDemander-${f.id}`, label: f.libelle, type: 'checkbox', value: f.toujours })),
        ] : []),
        { type: 'info', text: `Völva ${version}.` },
      ],
      onInput(values, f) {
        valeurs = values;
        if (!pastilles.childElementCount) for (const c of ACCENTS) pastilles.append(el('button', { type: 'button', className: 'mini-swatch', style: `background:${c}`, onclick: () => f.setValue('accentColor', c) }));
        document.documentElement.style.setProperty('--accent', values.accentColor);
        document.body.classList.toggle('glass', values.glass);
      },
    });
    if (v && familles.length) {
      v.claudeSansDemander = {};
      for (const f of familles) { if (v[`sansDemander-${f.id}`]) v.claudeSansDemander[f.id] = true; delete v[`sansDemander-${f.id}`]; }
    }
    const c = v ? await api.writeConfig({ ...v, dossierCampagnes: v.dossierCampagnes.trim() || config.dossierCampagnes, relaisAdresse: v.relaisAdresse.trim(), relaisCle: v.relaisCle.trim() }) : config;
    if (await appliquerTheme(c)) notify('Le flou de Windows 11 sera actif au prochain démarrage de Völva.', 'info', 6000);
    if (!etat.camp) listeCampagnes().catch(erreur);
  }

  // Völva 0.12.5 : le compte MJ sur le relais (celui de Mes parties, fait MJ par l'administrateur du relais).
  function blocCompteMj(adresse) {
    const zone = el('div', { className: 'compte-mj' });
    const erreurMj = el('small', { className: 'erreur-mj' });
    function connecte(c) {
      zone.replaceChildren(el('span', { className: 'field-label' }, 'Compte MJ'),
        el('div', { className: 'compte-mj-etat' },
          el('b', {}, `@${c.id}`),
          c.hors ? el('small', {}, c.hors) : el('small', { className: c.mj ? 'ok' : 'erreur-mj' }, c.admin ? 'administrateur' : c.mj ? 'MJ' : 'pas MJ sur ce relais'),
          el('span', { className: 'spacer' }),
          el('button', { type: 'button', className: 'button small', onclick: async () => { await api.relaisDeconnexion().catch(erreur); deconnecte(); } }, 'Se déconnecter')));
    }
    function deconnecte() {
      const id = el('input', { type: 'text', placeholder: 'identifiant', autocomplete: 'username' });
      const mdp = el('input', { type: 'password', placeholder: 'mot de passe', autocomplete: 'current-password' });
      const aller = async () => {
        erreurMj.textContent = '';
        try {
          await api.writeConfig({ relaisAdresse: String(adresse() || '').trim() });
          connecte(await api.relaisConnexion(id.value.trim(), mdp.value));
        } catch (err) { erreurMj.textContent = cleanError(err); }
      };
      for (const i of [id, mdp]) i.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); aller(); } });
      zone.replaceChildren(el('span', { className: 'field-label' }, 'Compte MJ'),
        el('div', { className: 'compte-mj-form' }, id, mdp, el('button', { type: 'button', className: 'button small primary', onclick: aller }, 'Se connecter'), erreurMj));
    }
    zone.replaceChildren(el('span', { className: 'field-label' }, 'Compte MJ'), el('small', {}, '…'));
    api.relaisCompte().then((c) => (c ? connecte(c) : deconnecte())).catch(() => deconnecte());
    return zone;
  }

  // « Lancer la séance » : reprendre celle en cours, sinon la prochaine séance prévue (ou en choisir une).
  async function boutonSeance() {
    if (!etat.camp) return;
    if (Seance.enCours) { Seance.reprendre(); return; }
    const prevues = etat.camp.seances.filter((s) => s.etat !== 'terminee').sort((a, b) => String(a.date || '9').localeCompare(String(b.date || '9')));
    if (!prevues.length) {
      const s = await nouvelObjet('seances', Carte.normSeance({ nom: `Séance ${etat.camp.seances.length + 1}` }));
      VueSeances.selSeance = s.id; VueSeances.selScene = null;
      etat.vue = 'seances'; rafraichir();
      notify('Une séance est créée : ajoute-lui des scènes, puis « Lancer ».', 'info', 6000);
      return;
    }
    const enCours = prevues.find((s) => s.etat === 'en_cours');
    await Seance.lancer(enCours || prevues[0], ctx);
  }

  async function init() {
    await appliquerTheme(await api.readConfig().catch(() => ({})));
    $('#version').textContent = await api.version().catch(() => '');
    $('#btn-reglages').addEventListener('click', reglages);
    $('#accueil-nouvelle').addEventListener('click', () => nouvelleCampagne().catch(erreur));
    $('#accueil-exemple').addEventListener('click', () => nouvelleCampagne(true).catch(erreur));
    $('#accueil-ouvrir').addEventListener('click', async () => { try { const d = await api.choisirCampagne(); if (d) await ouvrir(d); } catch (err) { erreur(err); } });
    $('#changer-dossier').addEventListener('click', async () => {
      try {
        const d = await api.choisirDossierCampagnes();
        if (d) { await api.writeConfig({ dossierCampagnes: d }); await listeCampagnes(); }
      } catch (err) { erreur(err); }
    });
    for (const b of $$('#sections [data-vue]')) b.addEventListener('click', () => { etat.vue = b.dataset.vue; rafraichir(); });
    $('#btn-fermer').addEventListener('click', () => fermer());
    // Völva 0.9 : les bords des colonnes de la bibliothèque se tirent.
    $('#dossiers').after(Object.assign(Panneaux.separateur($('#dossiers'), { cle: 'hub-dossiers', sens: 1, min: 150, max: 420 }), { id: 'sep-dossiers' }));
    $('#detail').before(Object.assign(Panneaux.separateur($('#detail'), { cle: 'hub-detail', sens: -1, min: 280, max: 760 }), { id: 'sep-detail' }));
    $('#btn-retour').addEventListener('click', () => { if (etat.retour) ouvrir(etat.retour.dossier).catch(erreur); });
    $('#btn-dossier').addEventListener('click', () => api.montrerDossier().catch(erreur));
    $('#btn-sauvegardes').addEventListener('click', () => fenetreSauvegardes().catch(erreur));
    $('#btn-exporter').addEventListener('click', async () => {
      try {
        ecrire.maintenant();
        await new Promise((ok) => setTimeout(ok, 300)); // laisser finir les dernières écritures
        const r = await api.exporterCampagne();
        if (r) notify(`Campagne exportée (${r.nombre} fichiers, ${B.taille(r.taille)}) : ${r.fichier}`, 'success', 7000);
      } catch (err) { erreur(err); }
    });
    $('#accueil-importer').addEventListener('click', async () => {
      try { const d = await api.importerCampagne(); if (d) { await ouvrir(d); notify('Campagne importée.', 'success'); } } catch (err) { erreur(err); }
    });
    $('#btn-nouveau-dossier').addEventListener('click', () => nouveauDossier().catch(erreur));
    $('#btn-ajouter').addEventListener('click', (ev) => menuAjouter(ev.currentTarget));
    $('#btn-mj').addEventListener('click', () => BiblioMj.choisir().catch(erreur));
    $('#accueil-mj').addEventListener('click', () => BiblioMj.ouvrirBibliotheque().catch(erreur));
    $('#recherche').addEventListener('input', () => {
      // La recherche de la barre de titre porte sur toute la bibliothèque.
      if (!etat.recherche) Object.assign(etat, { dans: '', filtre: 'tout' });
      etat.recherche = $('#recherche').value;
      if (etat.vue !== 'biblio') etat.vue = 'biblio';
      rafraichir();
    });
    $('#btn-seance').addEventListener('click', () => boutonSeance().catch(erreur));
    Seance.init(ctx);
    document.addEventListener('keydown', clavier);
    $('#btn-aide').addEventListener('click', () => Aide.ouvrir());
    window.addEventListener('beforeunload', () => ecrire.maintenant());
    brancherDepot();
    await listeCampagnes();
  }
  init().catch(erreur);

  return { etat, ctx, ajouter, sauver, trouver: (cle) => trouver(cle), ouvrir, fermer, creer, tirage, avantMiseAJour: () => { ecrire.maintenant(); return true; } };
})();
