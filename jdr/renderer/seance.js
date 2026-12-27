// Völva : la séance, côté MJ. C'est elle qui fait autorité : elle garde l'état de la scène, valide
// chaque geste des joueurs, et envoie à chacun (par serveur.js) seulement ce qu'il a le droit de voir.
//
// Elle tourne aussi sans séance lancée : « l'accueil des joueurs » (section Joueurs) laisse les joueurs
// se connecter avant, voir leur fiche, ou créer leur personnage pour que le MJ le valide.

const Seance = (() => {
  let ctx = null;
  // Les onglets du panneau de la séance : [id, icône, titre].
  const ONGLETS = [['chat', 'comment-discussion', 'Chat et jets'], ['initiative', 'list-ordered', 'Initiative'], ['fiche', 'person', 'Fiche'], ['calques', 'layers', 'Calques'], ['musique', 'music', 'Musique'], ['biblio', 'library', 'Bibliothèque'], ['joueurs', 'organization', 'Joueurs'], ['journal', 'history', 'Journal']];
  const S = {
    ouvert: false, reseau: null, // l'état du serveur (liens, joueurs, demandes)
    seance: null, scene: null, // la séance et la scène jouées (null hors séance)
    sceneDe: {}, // clientId → sceneId : un joueur envoyé ailleurs que le groupe
    chat: [], musique: { fichier: '', joue: false, position: 0, depuis: 0, volume: 0.8, boucle: true },
    document: null, gabarits: [], regles: {}, // regles : de → { a, b, couleur }
    annuler: [], refaire: [],
    selection: [], outil: 'main', optionsOutil: {}, onglet: 'chat', cacheJets: false,
    questions: new Map(), // qid → { resoudre, client }
    recherche: '',
    coffre: null, // Völva 0.8 : { id, boites: { joueur: { boite, cle } } } quand le lien passe par le relais
  };
  const api = window.volva;
  let plateau = null, zonePlateau = null, audio = null;
  const camp = () => ctx.etat.camp;
  // Völva 0.13 : les calques que le MJ masque pour lui seul, par carte (gardé sur ce PC, pas dans la campagne).
  const masquesMoi = (carte) => (carte && Panneaux.lire(`calques-moi:${carte.id}`)) || [];
  const carteDe = (scene) => (scene ? camp().cartes.find((c) => c.id === scene.carte) || null : null);
  const clientsListe = () => (S.reseau?.clients || []);
  const client = (id) => clientsListe().find((c) => c.id === id) || null;
  const ficheDe = (id) => camp().fiches.find((f) => f.id === id) || null;
  const nomCourt = (t, n = 60) => String(t || '').slice(0, n);

  // =========================================================================
  // Le serveur
  // =========================================================================
  // Völva 0.9.2 : l'accueil des joueurs (et son lien sur le relais) appartient à UNE campagne. Ouvert pour une
  // autre campagne, il se rouvre pour celle-ci (sinon les joueurs arrivaient dans l'ancienne salle du relais).
  async function ouvrirServeur() {
    const id = camp()?.meta?.id || '';
    if (!S.ouvert || (S.pour && S.pour !== id)) { S.reseau = await api.seanceOuvrir(); S.ouvert = true; }
    S.pour = id;
    return S.reseau;
  }
  // Le MJ ouvre une autre campagne (pas la bibliothèque du MJ) hors séance : l'accueil de l'ancienne se ferme.
  async function campagneOuverte(meta) {
    if (!S.ouvert || S.seance || meta?.bibliotheque || !S.pour || S.pour === meta?.id) return;
    await fermerServeur();
  }
  async function fermerServeur() {
    await api.seanceFermer().catch(() => {});
    S.ouvert = false;
    S.reseau = null;
  }
  async function ouvrirRelais() {
    await ouvrirServeur();
    const r = await api.seanceRelais();
    notify(r.fixe ? 'Lien de la campagne ouvert sur le relais (le même à chaque séance).' : 'Lien ouvert sur le relais.', 'success');
    S.reseau = await api.seanceEtat();
    if (r.fixe) {
      await assurerCoffre().catch(() => {});
      releverHors().catch((err) => notify(`Changements hors séance non relevés : ${err.message}`, 'warning', 8000));
    }
    majVues();
    return r;
  }

  // =========================================================================
  // Völva 0.8 : entre deux séances (le coffre de la campagne sur le relais)
  // =========================================================================
  // Chaque joueur de l'équipe a sa boîte et sa clé ; sa page les garde pour relire sa copie hors séance.
  async function assurerCoffre() {
    const joueurs = [...new Set([...equipe().map((x) => x.joueur), ...clientsListe().map((c) => c.joueur)].filter(Boolean))];
    S.coffre = await api.coffreBoites(joueurs);
    for (const c of clientsListe()) if (c.connecte) api.seanceEnvoyer(c.id, 'etat_jeu', etatJeu(c));
  }
  // La copie d'un joueur : ce qu'il voit en séance, figé (sans la carte ni les médias, qui restent chez le MJ).
  function copiePour(x) {
    const c = { id: '', joueur: x.joueur, nom: x.nom, fiche: x.fiche || '' };
    const fiche = ficheVue(ficheDe(c.fiche));
    if (fiche) fiche.image = '';
    const tb = tableauxPour(c);
    for (const r of Object.values(tb.refs)) r.image = '';
    return {
      v: 1, t: Date.now(), campagne: camp().meta.nom, seance: camp().seances.filter((z) => z.etat === 'terminee').at(-1)?.nom || '',
      nom: x.nom, fiche, tableaux: tb, suivi: Suivi.pourJoueur(camp().suivi), succes: Succes.pourJoueur(camp().stats, x.joueur),
      // Les documents écrits (notes, fiches, tables) ; les images et PDF ne passent pas par le coffre.
      documents: documentsPour(c).filter((d) => !d.fichier).map((d) => ({ ...d, image: '' })),
      chat: S.chat.filter((e) => e.pour === 'tous').slice(-60),
    };
  }
  async function deposerCopies({ silence = false } = {}) {
    if (!S.coffre) { if (!silence) notify('Ouvre d\'abord le lien Internet (relais) de la campagne.', 'warning'); return null; }
    await assurerCoffre();
    const copies = equipe().filter((x) => x.joueur).map((x) => ({ joueur: x.joueur, nom: x.nom, json: JSON.stringify(copiePour(x)) }));
    if (!copies.length) return null;
    const r = await api.coffreDeposer(copies);
    if (r.erreurs.length) notify(`Copies hors séance : ${r.erreurs.map((e) => `${e.nom} (${e.erreur})`).join(', ')}`, 'warning', 9000);
    else if (!silence || r.deposes.length) notify(`Copies hors séance déposées pour ${r.deposes.join(', ')}.`, 'success', 4000);
    camp().meta.coffreDepot = Date.now();
    api.ecrireMeta(camp().meta).catch(() => {});
    return r;
  }
  // Ce que les joueurs ont changé hors séance : rejoué comme en direct (mêmes vérifications), sans jets.
  const PERMIS_HORS = new Set(['fiche', 'equiper', 'capacite', 'fiche_style', 'fiche_modifier', 'macro_joueur', 'macro_joueur_suppr', 'tableau_maj', 'tableau_partage']);
  async function releverHors() {
    const liste = await api.coffreRelever();
    const bilan = [];
    for (const p of liste) {
      const x = equipe().find((y) => y.joueur === p.joueur);
      if (!x) continue;
      const enLigne = clientsListe().find((c) => c.joueur === p.joueur && c.connecte);
      const c = { id: enLigne?.id || `hors:${p.joueur}`, joueur: p.joueur, nom: x.nom, fiche: enLigne?.fiche || x.fiche || '' };
      let n = 0;
      for (const a of p.actions) {
        if (!PERMIS_HORS.has(a.type)) continue;
        await action({ ...a, lancer: false }, c).catch(() => {});
        n += 1;
      }
      if (n) bilan.push(`${x.nom} (${n})`);
    }
    if (bilan.length) {
      notify(`Changements faits hors séance, appliqués : ${bilan.join(', ')}.`, 'info', 8000);
      if (S.seance) journal('info', '', `Changements faits hors séance : ${bilan.join(', ')}.`);
      envoyerTableaux();
      if (!S.seance) ctx.rafraichir();
    }
    return bilan;
  }
  function brancher() {
    api.onSeance((type, data) => {
      try {
        if (type === 'etat') {
          const avant = new Set((S.reseau?.attente || []).map((a) => a.id));
          S.reseau = data;
          S.ouvert = data.ouvert;
          noterEquipe(data);
          if (S.coffre && data.clients.some((c) => c.joueur && !S.coffre.boites[c.joueur])) assurerCoffre().catch(() => {});
          // Völva 0.13 : invité par son compte, ou déjà de l'équipe avec ce compte : il entre sans attendre.
          for (const a of data.attente) if (!avant.has(a.id) && a.compte && equipe().some((x) => x.compte === a.compte)) { accepter(a).catch(() => {}); avant.add(a.id); notify(`${a.nom} (@${a.compte}) rejoint la partie.`, 'info', 5000); }
          for (const a of data.attente) if (!avant.has(a.id)) notify(`${a.nom} demande à rejoindre la partie.`, 'info', 8000, [{ label: 'Voir', run: () => { if (S.seance) S.onglet = 'joueurs'; else ctx.aller('joueurs'); majVues(); } }]);
          // Un joueur connu sans fiche : la fiche PJ qui porte son nom de joueur lui revient.
          for (const c of data.clients) if (!c.fiche) {
            const f = camp()?.fiches.find((x) => x.sorte === 'pj' && x.joueur && x.joueur.toLowerCase() === c.nom.toLowerCase() && !data.clients.some((o) => o.fiche === x.id));
            if (f) api.seanceAttribuer(c.id, f.id).catch(() => {});
          }
          majVues();
          envoyerTout();
        } else if (type === 'arrivee') {
          journal('info', '', `${data.nom} rejoint la partie.`);
          setTimeout(() => envoyerA(data.id, true), 50);
        } else if (type === 'depart') {
          const c = client(data.id);
          if (c && S.seance) journal('info', '', `${c.nom} a perdu la connexion.`);
        } else if (type === 'action') action(data).catch((err) => console.error(err));
        else if (type === 'relais' && data.perdu) notify('Le relais ne répond plus : Völva essaie de revenir.', 'warning', 8000);
      } catch (err) { console.error(err); }
    });
  }

  // =========================================================================
  // Ce que chaque joueur reçoit
  // =========================================================================
  function sceneDuClient(id) {
    const autre = S.sceneDe[id] && camp().scenes.find((s) => s.id === S.sceneDe[id]);
    return autre || S.scene;
  }
  // La vue partagée : la vision vient des pions des PJ (le groupe voit ce que voit chacun de ses membres).
  function pionsQuiVoient(scene) {
    const carte = carteDe(scene);
    return scene.pions.filter((p) => !Carte.pionCache(p, carte) && ficheDe(p.fiche)?.sorte === 'pj');
  }
  function vuePour(c) {
    const scene = sceneDuClient(c.id);
    const carte = carteDe(scene);
    if (!scene || !carte) return null;
    const v = Carte.vueJoueur(scene, carte, c.fiche ? [c.fiche] : [], { pionsQuiVoient: pionsQuiVoient(scene), etats: camp().regles.etats });
    v.gabarits = scene === S.scene ? S.gabarits : [];
    v.regles = scene === S.scene ? Object.values(S.regles) : [];
    return v;
  }
  const fichePour = (c) => ficheVue(ficheDe(c.fiche));
  // Une fiche telle que son joueur la voit (aussi pour l'aperçu de la mise en page dans le hub).
  function ficheVue(f) {
    if (!f) return null;
    const regles = camp().regles, modeles = camp().modeles;
    const ctxv = Regles.contexte(f, regles, modeles, { nom: f.nom });
    const val = (k) => { try { return ctxv.variable(k); } catch { return null; } };
    const champs = Regles.champsPour(modeles, f.sorte).filter((x) => x.visible !== 'mj').map((x) => ({ cle: x.cle, nom: x.nom, type: x.type, modif: x.modif, bloc: x.bloc, valeur: val(x.cle), max: x.type === 'jauge' ? val(`${x.cle}_max`) : null }));
    return {
      id: f.id, nom: f.nom, sorte: f.sorte, classe: f.classe || '', niveau: f.niveau || 1, image: f.image || '', resume: f.resume || '', notes: f.notes || '',
      pv: f.pv, pv_max: f.pv_max, ca: f.ca, vitesse: f.vitesse,
      caracs: regles.caracs.map((x) => ({ cle: x.cle, court: x.court, nom: x.nom, valeur: f.carac?.[x.cle] ?? 10, mod: val(`mod_${x.cle}`) })),
      champs,
      calculees: Regles.calculees(f, regles, modeles).filter((x) => !x.erreur).map((x) => ({ cle: x.cle, nom: x.nom, valeur: x.valeur })),
      macros: camp().macros.filter((m) => m.joueurs && (!m.fiche || m.fiche === f.id)).map((m) => ({ id: m.id, nom: m.nom, icone: m.icone, perso: Boolean(m.fiche), ...(m.fiche === f.id && modeles.mise?.macrosJoueurs !== false ? { blocs: m.blocs, auteur: m.auteur || '' } : {}) })),
      jets: regles.jets.map((j) => ({ nom: j.nom, formule: j.formule })),
      etats: (S.scene?.pions.find((p) => p.fiche === f.id)?.etats) || [],
      // L'inventaire (avec le jet de l'objet relié) et les capacités ; un objet relié que le joueur ne voit
      // pas garde seulement le nom écrit sur la fiche.
      inventaire: (f.inventaire || []).map((x, i) => { const o = x.ref ? Biblio.resoudre(Biblio.elements(camp()), x.ref) : null; return { i, nom: x.nom || o?.nom || x.ref, quantite: x.quantite, equipe: x.equipe, notes: x.notes || '', relie: Boolean(x.ref), jet: o?.sorte === 'objet' ? o.ref.jet || '' : '', resume: o?.sorte === 'objet' && o.ref.visible === 'tous' ? o.ref.resume || '' : '' }; }),
      or: f.or || 0,
      capacites: (f.capacites || []).map((x, i) => ({ i, nom: x.nom || x.ref, sorte: x.sorte, jet: x.jet, max: x.max, restant: x.restant, notes: x.notes || '' })),
      mise: { html: modeles.mise?.html || '', css: modeles.mise?.css || '', stylesJoueurs: modeles.mise?.stylesJoueurs !== false, cssJoueur: f.styleJoueur || '' },
      // Völva 0.10 : ce que le joueur peut modifier lui-même, et de quoi écrire ses macros.
      edition: {
        libre: modeles.mise?.ficheJoueurs !== 'verrou',
        macros: modeles.mise?.macrosJoueurs !== false,
        variables: Regles.nomsVariables(regles, modeles, f.sorte).filter((x) => !Regles.champsPour(modeles, f.sorte).some((y) => y.visible === 'mj' && (x.cle === y.cle || x.cle === `${y.cle}_max`))),
        champsFiche: [['pv', 'PV'], ...(modeles.mise?.ficheJoueurs !== 'verrou' ? [['pv_max', 'PV max'], ['ca', 'CA']] : []), ...champs.filter((x) => x.modif === 'joueur' && x.type !== 'calcul' && x.type !== 'texte').map((x) => [x.cle, x.nom])],
        tables: camp().tables.filter((x) => x.visible === 'tous').map((x) => x.nom),
      },
    };
  }
  const chatPour = (c) => S.chat.filter((e) => e.pour === 'tous' || e.pour === c.id || (e.client === c.id && !e.secret));
  // L'image de couverture de la campagne (accueil de Völva) : la page « Mes parties » du joueur la montre.
  const couverture = () => { const f = camp().meta.couverture; return f && camp().medias.some((m) => m.fichier === f) ? f : ''; };
  function etatJeu(c) {
    const props = (camp().meta.propositions || []).filter((p) => p.client === c.id || p.nom.toLowerCase() === c.nom.toLowerCase());
    return {
      campagne: camp().meta.nom, couverture: couverture(), enSeance: Boolean(S.seance), seance: S.seance?.nom || '', scene: sceneDuClient(c.id)?.nom || '',
      creation: !c.fiche ? { caracs: camp().regles.caracs, proposition: props.length > 0 } : null,
      tour: S.scene?.initiative.actif ? actifInitiative()?.fiche === c.fiche && Boolean(c.fiche) : false,
      // Sa boîte au coffre de la campagne : sa page la garde pour relire sa copie entre deux séances.
      hors: S.coffre && c.joueur && S.coffre.boites[c.joueur] ? { id: S.coffre.id, ...S.coffre.boites[c.joueur] } : null,
    };
  }
  function permissions(c, vue) {
    const f = [...(vue ? Carte.mediasDeVue(vue) : [])];
    if (S.musique.fichier) f.push(S.musique.fichier);
    if (S.document) f.push(S.document.fichier);
    const fiche = ficheDe(c.fiche);
    if (fiche?.image) f.push(fiche.image);
    if (couverture()) f.push(couverture());
    for (const r of Object.values(refsPour(c))) if (r.image) f.push(r.image);
    for (const d of documentsPour(c)) { if (d.fichier) f.push(d.fichier); if (d.image) f.push(d.image); }
    api.seancePermettre(c.id, f);
  }
  // Envoyer à un joueur tout ce qu'il doit avoir (à l'arrivée), ou seulement la vue.
  function envoyerA(id, tout = false) {
    const c = client(id);
    if (!c || !camp()) return;
    const vue = vuePour(c);
    permissions(c, vue);
    api.seanceEnvoyer(id, 'etat_jeu', etatJeu(c));
    api.seanceEnvoyer(id, 'vue', vue);
    api.seanceEnvoyer(id, 'fiche', fichePour(c));
    if (tout) {
      api.seanceEnvoyer(id, 'tableaux', tableauxPour(c));
      api.seanceEnvoyer(id, 'documents', documentsPour(c));
      api.seanceEnvoyer(id, 'chat', { entrees: chatPour(c).slice(-150) });
      api.seanceEnvoyer(id, 'musique', S.musique);
      api.seanceEnvoyer(id, 'document', S.document);
      api.seanceEnvoyer(id, 'suivi', Suivi.pourJoueur(camp().suivi));
      api.seanceEnvoyer(id, 'succes', Succes.pourJoueur(camp().stats, c.joueur));
    }
  }
  // Völva 0.8 : le suivi (quêtes, factions, date du monde) a changé : chacun reçoit ce qu'il en voit.
  let minuterieSuivi = null;
  function suiviChange() {
    clearTimeout(minuterieSuivi);
    minuterieSuivi = setTimeout(() => { if (camp()) api.seanceEnvoyer('*', 'suivi', Suivi.pourJoueur(camp().suivi)); }, 300);
  }
  function dateChange(avant, apres) {
    if (S.seance && avant !== apres) journal('info', '', `Le temps passe : nous sommes le ${apres}.`);
  }
  let minuterieEnvoi = null;
  // Toute la table change : chacun reçoit sa vue (groupé : au plus toutes les 60 ms).
  function envoyerTout() {
    if (minuterieEnvoi) return;
    minuterieEnvoi = setTimeout(() => { minuterieEnvoi = null; for (const c of clientsListe()) if (c.connecte) envoyerA(c.id); }, 60);
  }

  // =========================================================================
  // Chat, jets, journal
  // =========================================================================
  function journal(sorte, de, texte, detail = '') {
    if (!S.seance) return;
    S.seance.journal.push({ t: Date.now(), sorte, de, texte: nomCourt(texte, 2000), detail: nomCourt(detail, 600), pour: '' });
    if (S.seance.journal.length > 3000) S.seance.journal.splice(0, S.seance.journal.length - 3000);
    ctx.sauverObjet('seances', S.seance);
    majPanneau('journal');
  }
  function dire(entree) {
    const e = { id: Carte.id(), t: Date.now(), pour: 'tous', ...entree };
    S.chat.push(e);
    if (S.chat.length > 500) S.chat.shift();
    for (const c of clientsListe()) if (c.connecte && (e.pour === 'tous' || e.pour === c.id || (e.client === c.id && !e.secret))) api.seanceEnvoyer(c.id, 'chat+', e);
    if (e.rappel) return; // le mot au lanceur d'un jet secret : rien d'autre à faire
    if (S.seance && e.pour !== 'mj') journal(e.sorte === 'jet' ? 'jet' : 'chat', e.de, e.sorte === 'jet' ? `${e.texte} : ${Formules.joli(e.total)}` : e.texte, e.detail || '');
    else if (S.seance) journal(e.sorte === 'jet' ? 'jet' : 'chat', e.de, `(caché) ${e.sorte === 'jet' ? `${e.texte} : ${Formules.joli(e.total)}` : e.texte}`, e.detail || '');
    if (S.onglet === 'chat' || detachesOnglets().includes('chat')) majPanneau('chat');
    else if (S.seance) $('#seance-onglets [data-onglet=chat]')?.classList.add('nouveau');
    if (e.sorte === 'jet' && S.seance) {
      piste().montrer(e);
      const joueur = joueurDuClient(e.client);
      ctx.noterStats?.((st) => Stats.jet(st, { seance: S.seance.id, joueur, des: e.des, critique: e.critique }));
      // Un jet caché ne débloque rien à voix haute : ce serait trahir son résultat.
      if (e.pour === 'tous') verifierSucces(joueur);
    }
  }
  // Völva 0.12 : à qui compter un jet (le joueur derrière un client).
  const joueurDuClient = (id) => (id && clientsListe().find((k) => k.id === id)?.joueur) || 'mj';
  // Völva 0.12 : les PV d'un personnage joueur qui baissent, en séance.
  function noterDegats(fiche, avant, apres) {
    const joueur = fiche?.sorte === 'pj' && equipe().find((x) => x.fiche === fiche.id)?.joueur;
    if (!S.seance || !joueur || !(avant > apres)) return;
    ctx.noterStats?.((st) => {
      Stats.degats(st, { seance: S.seance.id, joueur, n: avant - apres });
      if (avant > 0 && apres <= 0) Stats.ko(st, { seance: S.seance.id, joueur });
    });
    verifierSucces(joueur);
  }
  // Völva 0.12 : les succès. Ceux qui viennent d'être débloqués sont annoncés dans le chat et au joueur.
  const presences = (joueur) => {
    const x = equipe().find((m) => m.joueur === joueur);
    const finies = new Set(camp().seances.filter((z) => z.etat === 'terminee').map((z) => z.id));
    return x ? x.seances.filter((id) => finies.has(id)).length : 0;
  };
  function verifierSucces(joueur, annoncer = true) {
    if (!joueur || joueur === 'mj' || !camp()?.stats) return [];
    let ids = [];
    ctx.noterStats?.((st) => { ids = Succes.nouveaux(st, joueur, presences(joueur)); });
    if (!ids.length) return ids;
    const nom = equipe().find((m) => m.joueur === joueur)?.nom || '?';
    const liste = Succes.pourJoueur(camp().stats, joueur);
    for (const c of clientsListe()) {
      if (c.joueur !== joueur || !c.connecte) continue;
      api.seanceEnvoyer(c.id, 'succes', liste);
      if (annoncer) for (const id of ids) api.seanceEnvoyer(c.id, 'succes+', Succes.parId(id));
    }
    if (annoncer) for (const id of ids) dire({ sorte: 'info', de: '', texte: `${nom} débloque le succès « ${Succes.parId(id).nom} ».` });
    return ids;
  }
  function contexteFiche(f, extra = {}) {
    return Regles.contexte(f || {}, camp().regles, camp().modeles, { nom: f?.nom || '', ...extra });
  }
  // Un jet : « /r 1d20+3 », une formule de la fiche, ou un jet des règles.
  // Qui voit un résultat. resultat : '' (tout le monde), 'lanceur' (le lanceur et le MJ), 'mj' (le MJ seul, même pas le lanceur).
  // auMj : le joueur a coché « Au MJ ». Le MJ, lui, suit sa case « Jets et messages cachés ».
  function vue(resultat, cl, auMj = false) {
    if (!cl) return { pour: S.cacheJets || resultat ? 'mj' : 'tous' };
    if (resultat === 'mj') return { pour: 'mj', secret: true };
    return { pour: resultat === 'lanceur' || auMj ? 'mj' : 'tous' };
  }
  // Le lanceur d'un jet secret sait que le MJ l'a reçu, sans le résultat.
  const prevenirSecret = (cl, de, texte) => dire({ sorte: 'info', de, texte: `${texte} : résultat pour le MJ`, pour: cl, rappel: true });
  function lancer(formule, { nom = '', fiche = null, de = 'MJ', client: cl = '', pour = 'tous', secret = false } = {}) {
    try {
      const v = contexteFiche(fiche);
      const r = Formules.evaluer(formule, { variable: (n) => v.variable(n) });
      // Les dés eux-mêmes (pour qu'ils roulent à l'écran, chez le MJ et chez les joueurs).
      const des = r.des.slice(0, 12).map((x) => ({ faces: x.faces, valeurs: x.valeurs.slice(0, 40), gardes: x.gardes.slice(0, 40) }));
      dire({ sorte: 'jet', de, client: cl, texte: nom || formule, total: r.total, detail: r.detail, critique: Formules.naturel(r), pour, des, ...(secret ? { secret: true } : {}) });
      if (secret && cl) prevenirSecret(cl, de, nom || 'Jet');
      return r;
    } catch (err) {
      if (cl) api.seanceEnvoyer(cl, 'erreur', { texte: `${nom || formule} : ${err.message}` });
      else notify(`${nom || formule} : ${err.message}`, 'error');
      return null;
    }
  }
  function texteChat(texte, { de, fiche, client: cl = '', pourMj = false }) {
    const t = String(texte || '').trim().slice(0, 1000);
    if (!t) return;
    const m = /^\/(r|roll|j|jet)\s+(.+)$/i.exec(t);
    if (m) { lancer(m[2], { fiche, de, client: cl, pour: pourMj ? 'mj' : 'tous' }); return; }
    const mj = /^\/(mj|gm)\s+(.+)$/i.exec(t);
    if (mj) { dire({ sorte: 'chat', de, client: cl, texte: mj[2], pour: 'mj' }); return; }
    dire({ sorte: 'chat', de, client: cl, texte: t, pour: pourMj ? 'mj' : 'tous' });
  }
  // Une macro, lancée par le MJ (sur le pion choisi) ou par un joueur (sur sa fiche).
  async function macro(m, { fiche, pion = null, de, client: cl = '', auMj = false }) {
    const demander = (q) => new Promise((resoudre) => {
      const qid = Carte.id();
      const temps = setTimeout(() => { S.questions.delete(qid); resoudre(null); }, 120e3);
      S.questions.set(qid, { client: cl, resoudre: (v) => { clearTimeout(temps); S.questions.delete(qid); resoudre(v); } });
      api.seanceEnvoyer(cl, 'question', { qid, titre: m.nom, ...q });
    });
    try {
      const limite = m.auteur === 'joueur' && fiche ? limitesJoueur(fiche) : null;
      const r = await ctx.executerMacro(m, fiche, {
        appliquer: true,
        limites: limite,
        ...(cl ? { demanderChoix: (question, options) => demander({ question, options }), demanderNombre: (question, defaut) => demander({ question, nombre: defaut }) } : {}),
        modifierFiche: async (champ, operation, valeur) => {
          if (limite && !limite.champ(champ)) throw new Error(`${champ} : le joueur ne peut pas changer cette valeur`);
          instantane();
          const cible = pion && (!fiche || ficheDe(fiche.id)?.sorte !== 'pj') ? pion : null;
          if (cible && (champ === 'pv' || champ === 'pv_max')) {
            const avant = Number(cible[champ]) || 0;
            cible[champ] = operation === 'fixer' ? valeur : avant + valeur;
          } else if (fiche) {
            changerFiche(fiche, champ, operation === 'fixer' ? valeur : (Number(champ in fiche ? fiche[champ] : fiche.valeurs?.[champ]) || 0) + valeur);
          }
          changeScene();
        },
      });
      const v = vue(m.resultat, cl, auMj);
      for (const x of r.sorties) {
        if (x.sorte === 'jet') dire({ sorte: 'jet', de, client: cl, texte: `${m.nom} · ${x.texte}`, total: x.total, detail: x.detail, critique: x.critique, des: x.des, ...v });
        else dire({ sorte: x.sorte === 'fiche' ? 'info' : 'chat', de, client: cl, texte: x.texte, ...v });
      }
      if (v.secret && r.sorties.length) prevenirSecret(cl, de, m.nom);
    } catch (err) {
      if (cl) api.seanceEnvoyer(cl, 'erreur', { texte: `${m.nom} : ${err.message}` }); else notify(`${m.nom} : ${err.message}`, 'error');
    }
  }
  // =========================================================================
  // Völva 0.10 : le joueur modifie sa fiche et écrit ses macros (en séance comme entre deux séances)
  // =========================================================================
  const miseJoueurs = () => camp().modeles.mise || {};
  const ficheLibre = () => miseJoueurs().ficheJoueurs !== 'verrou';
  const macrosLibres = () => miseJoueurs().macrosJoueurs !== false;
  // Ce qu'une macro écrite par le joueur peut lire, tirer et changer.
  function limitesJoueur(fiche) {
    const champs = Regles.champsPour(camp().modeles, fiche.sorte);
    const caches = new Set(champs.filter((x) => x.visible === 'mj').flatMap((x) => [x.cle, `${x.cle}_max`]));
    return {
      variable: (n) => !caches.has(n),
      table: (t) => t.visible === 'tous',
      champ: (k) => k === 'pv' || (ficheLibre() && ['pv_max', 'ca', 'niveau'].includes(k)) || champs.some((x) => x.cle === k && x.modif === 'joueur' && x.type !== 'calcul' && x.visible !== 'mj'),
    };
  }
  const nombreEntre = (v, min, max, defaut) => { const n = Number(v); return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : defaut; };
  // Le brouillon envoyé par le joueur : chaque valeur est revue ici, ce qu'il n'a pas le droit de toucher est ignoré.
  function modifierFicheJoueur(fiche, d) {
    const champs = Regles.champsPour(camp().modeles, fiche.sorte);
    const libre = ficheLibre();
    const faits = [];
    const noter = (nom, avant, apres) => { if (String(avant ?? '') !== String(apres ?? '')) faits.push(`${nom} ${avant ?? '—'} → ${apres ?? '—'}`); };
    if ('pv' in d) { const v = nombreEntre(d.pv, -999, 9999, fiche.pv); noter('PV', fiche.pv, v); noterDegats(fiche, Number(fiche.pv) || 0, v); fiche.pv = v; }
    for (const x of champs) {
      if (!d.valeurs || !(x.cle in d.valeurs) || x.modif !== 'joueur' || x.type === 'calcul' || x.visible === 'mj') continue;
      const avant = fiche.valeurs?.[x.cle];
      const v = x.type === 'texte' ? nomCourt(d.valeurs[x.cle], 2000) : x.type === 'case' ? (d.valeurs[x.cle] ? 1 : 0) : nombreEntre(d.valeurs[x.cle], -99999, 99999, avant);
      noter(x.nom, avant, v);
      fiche.valeurs = { ...fiche.valeurs, [x.cle]: v };
    }
    if (libre) {
      for (const [k, nom, min, max] of [['pv_max', 'PV max', 0, 9999], ['ca', 'CA', 0, 99], ['niveau', 'Niveau', 1, 30], ['or', 'Or', 0, 9999999]]) {
        if (!(k in d)) continue;
        const v = nombreEntre(d[k], min, max, fiche[k]); noter(nom, fiche[k], v); fiche[k] = v;
      }
      if ('classe' in d) { const v = nomCourt(d.classe, 60); noter('Classe', fiche.classe, v); fiche.classe = v; }
      if ('resume' in d) { const v = nomCourt(d.resume, 600); if (v !== (fiche.resume || '')) faits.push('Résumé'); fiche.resume = v; }
      if ('notes' in d) { const v = String(d.notes ?? '').slice(0, 20000); if (v !== (fiche.notes || '')) faits.push('Notes'); fiche.notes = v; }
      if (d.carac && typeof d.carac === 'object') {
        for (const x of camp().regles.caracs) {
          if (!(x.cle in d.carac)) continue;
          const v = nombreEntre(d.carac[x.cle], 0, 99, fiche.carac?.[x.cle] ?? 10);
          noter(x.court || x.nom, fiche.carac?.[x.cle], v);
          fiche.carac = { ...fiche.carac, [x.cle]: v };
        }
      }
      // L'inventaire et les capacités : une ligne déjà là garde son lien à la bibliothèque (i = sa place).
      if (Array.isArray(d.inventaire)) {
        const avant = fiche.inventaire || [];
        fiche.inventaire = d.inventaire.slice(0, 200).map((x) => {
          const vieux = Number.isInteger(x?.i) ? avant[x.i] : null;
          return { ref: vieux?.ref || '', nom: nomCourt(x?.nom, 80) || vieux?.nom || '', quantite: nombreEntre(x?.quantite, 0, 99999, 1), equipe: Boolean(x?.equipe), notes: nomCourt(x?.notes ?? vieux?.notes, 300) };
        }).filter((x) => x.nom || x.ref);
        if (JSON.stringify(avant) !== JSON.stringify(fiche.inventaire)) faits.push('Inventaire');
      }
      if (Array.isArray(d.capacites)) {
        const avant = fiche.capacites || [];
        const sortes = ['sort', 'aptitude', 'pouvoir', 'autre'];
        fiche.capacites = d.capacites.slice(0, 200).map((x) => {
          const vieux = Number.isInteger(x?.i) ? avant[x.i] : null;
          const max = nombreEntre(x?.max, 0, 99, vieux?.max || 0);
          return { ref: vieux?.ref || '', nom: nomCourt(x?.nom, 80) || vieux?.nom || '', sorte: sortes.includes(x?.sorte) ? x.sorte : vieux?.sorte || 'aptitude', jet: nomCourt(x?.jet, 200), max, restant: Math.min(max, vieux ? vieux.restant : max), recharge: vieux?.recharge || 'long', notes: nomCourt(x?.notes ?? vieux?.notes, 300) };
        }).filter((x) => x.nom || x.ref);
        if (JSON.stringify(avant) !== JSON.stringify(fiche.capacites)) faits.push('Capacités');
      }
    }
    return faits;
  }
  // Une macro du joueur : il ne touche qu'aux macros de sa fiche. Retouchée par lui, elle passe en « écrite par le joueur ».
  function macroJoueur(fiche, d) {
    if (!d || typeof d !== 'object') return null;
    const k = camp();
    const n = Macros.norm({ ...d, fiche: fiche.id, joueurs: true, auteur: 'joueur' });
    const vieille = d.id ? k.macros.find((m) => m.id === d.id) : null;
    if (vieille) {
      if (vieille.fiche !== fiche.id) return null;
      Object.assign(vieille, { nom: n.nom, icone: n.icone, blocs: n.blocs, joueurs: true, auteur: 'joueur' });
      return vieille;
    }
    if (k.macros.filter((m) => m.fiche === fiche.id).length >= 60) return null;
    // Une nouvelle macro arrive avec l'id choisi par la page (hors séance, on la retouche avant que le MJ l'ait reçue).
    if (!n.id) n.id = Biblio.uid(n.nom || 'macro', new Set(k.macros.map((m) => m.id)));
    k.macros.push(n);
    return n;
  }
  // Changer une valeur d'une fiche (PV…) : la fiche est enregistrée, ses pions suivent, son joueur la reçoit.
  function changerFiche(fiche, champ, valeur) {
    if (champ === 'pv') noterDegats(fiche, Number(fiche.pv) || 0, Number(valeur) || 0);
    const base = ['pv', 'pv_max', 'ca', 'vitesse', 'niveau'].includes(champ);
    if (base) fiche[champ] = Number(valeur) || 0;
    else fiche.valeurs = { ...fiche.valeurs, [champ]: valeur };
    ctx.sauverFiche(fiche);
    if (fiche.sorte === 'pj' && (champ === 'pv' || champ === 'pv_max')) for (const s of camp().scenes) for (const p of s.pions) if (p.fiche === fiche.id) { p[champ] = fiche[champ]; }
    for (const c of clientsListe()) if (c.fiche === fiche.id && c.connecte) api.seanceEnvoyer(c.id, 'fiche', fichePour(c));
  }

  // =========================================================================
  // Les actions des joueurs (tout est vérifié ici)
  // =========================================================================
  async function action(a, hors = null) {
    const c = hors || client(a.client);
    if (!c || !camp()) return;
    const fiche = ficheDe(c.fiche);
    const de = fiche ? `${fiche.nom}` : c.nom;
    const scene = sceneDuClient(c.id);
    switch (a.type) {
      case 'chat': texteChat(a.texte, { de, fiche, client: c.id, pourMj: Boolean(a.mj) }); break;
      case 'jet': {
        if (typeof a.formule !== 'string') break;
        const formule = a.formule.slice(0, 200);
        // Un jet des règles garde sa visibilité, même lancé depuis la fiche.
        const regle = camp().regles.jets.find((j) => j.nom === a.nom && j.formule === formule);
        lancer(formule, { nom: nomCourt(a.nom, 80), fiche, de, client: c.id, ...vue(regle?.resultat, c.id, Boolean(a.mj)) });
        break;
      }
      case 'macro': {
        const m = camp().macros.find((x) => x.id === a.id && x.joueurs && (!x.fiche || x.fiche === c.fiche));
        if (m) await macro(m, { fiche, de, client: c.id, auMj: Boolean(a.mj) });
        break;
      }
      case 'reponse': { const q = S.questions.get(String(a.qid)); if (q && q.client === c.id) q.resoudre(a.valeur === null ? null : Number(a.valeur)); break; }
      case 'deplacer': {
        const p = scene?.pions.find((x) => x.id === a.pion);
        const carte = carteDe(scene);
        if (!p || !carte || !c.fiche || p.fiche !== c.fiche || p.cache) { envoyerA(c.id); break; }
        const x = Number(a.x), y = Number(a.y);
        if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > carte.largeur || y > carte.hauteur || Carte.traverseMur([p.x, p.y], [x, y], carte)) { envoyerA(c.id); break; }
        p.x = x; p.y = y;
        ctx.sauverObjet('scenes', scene);
        if (scene === S.scene) dessiner();
        envoyerTout();
        break;
      }
      case 'ping': if (Number.isFinite(Number(a.x)) && Number.isFinite(Number(a.y))) ping(Number(a.x), Number(a.y), '#38bdf8', c.id); break;
      case 'regle': {
        if (a.fin) delete S.regles[c.id];
        else if (Array.isArray(a.a) && Array.isArray(a.b)) S.regles[c.id] = { a: a.a.slice(0, 2).map(Number), b: a.b.slice(0, 2).map(Number), couleur: '#38bdf8' };
        dessiner(); envoyerReglesBientot();
        break;
      }
      case 'fiche': {
        if (!fiche) break;
        const ch = Regles.champsPour(camp().modeles, fiche.sorte).find((x) => x.cle === a.champ);
        if (a.champ === 'pv' || (ch && ch.modif === 'joueur' && ch.type !== 'calcul')) {
          const v = ch?.type === 'texte' ? String(a.valeur ?? '').slice(0, 200) : Number(a.valeur);
          if (ch?.type !== 'texte' && !Number.isFinite(v)) break;
          changerFiche(fiche, a.champ, v);
          if (S.scene) { dessiner(); envoyerTout(); }
          majPanneau();
        }
        break;
      }
      case 'capacite': {
        // Le joueur lance une capacité (le jet part dans le chat) ou en dépense une utilisation.
        const x = fiche?.capacites?.[Number(a.i)];
        if (!x) break;
        if (a.lancer && x.jet) lancer(x.jet, { nom: nomCourt(x.nom, 80), fiche, de, client: c.id });
        if (x.max && x.restant > 0) x.restant -= 1;
        ctx.sauverFiche(fiche);
        api.seanceEnvoyer(c.id, 'fiche', fichePour(c));
        majPanneau();
        break;
      }
      case 'equiper': {
        const x = fiche?.inventaire?.[Number(a.i)];
        if (!x) break;
        x.equipe = Boolean(a.oui);
        ctx.sauverFiche(fiche);
        api.seanceEnvoyer(c.id, 'fiche', fichePour(c));
        break;
      }
      case 'fiche_style': {
        const f = ficheDe(c.fiche);
        if (!f || camp().modeles.mise?.stylesJoueurs === false || typeof a.css !== 'string' || a.css.length > 40000) break;
        f.styleJoueur = a.css;
        ctx.sauverObjet('fiches', f);
        api.seanceEnvoyer(c.id, 'fiche', fichePour(c));
        break;
      }
      case 'fiche_modifier': {
        if (!fiche || !a.fiche || typeof a.fiche !== 'object') break;
        const faits = modifierFicheJoueur(fiche, a.fiche);
        if (!faits.length) { api.seanceEnvoyer(c.id, 'fiche', fichePour(c)); break; }
        ctx.sauverFiche(fiche);
        if (fiche.sorte === 'pj') for (const s of camp().scenes) for (const p of s.pions) if (p.fiche === fiche.id) { p.pv = fiche.pv; p.pv_max = fiche.pv_max; }
        for (const x of clientsListe()) if (x.fiche === fiche.id && x.connecte) api.seanceEnvoyer(x.id, 'fiche', fichePour(x));
        journal('info', de, `${c.nom} modifie sa fiche${hors ? ' (hors séance)' : ''} : ${faits.join(', ')}.`);
        if (S.scene) { dessiner(); envoyerTout(); }
        majPanneau();
        break;
      }
      case 'macro_joueur': case 'macro_joueur_suppr': {
        if (!fiche || !macrosLibres()) break;
        let texte = '';
        if (a.type === 'macro_joueur') {
          const m = macroJoueur(fiche, a.macro);
          if (!m) break;
          texte = `${c.nom} enregistre sa macro « ${m.nom} »`;
        } else {
          const i = camp().macros.findIndex((m) => m.id === a.id && m.fiche === fiche.id);
          if (i < 0) break;
          texte = `${c.nom} supprime sa macro « ${camp().macros[i].nom} »`;
          camp().macros.splice(i, 1);
        }
        ctx.sauverFichier('macros');
        for (const x of clientsListe()) if (x.fiche === fiche.id && x.connecte) api.seanceEnvoyer(x.id, 'fiche', fichePour(x));
        journal('info', de, `${texte}${hors ? ' (hors séance)' : ''}.`);
        if (!S.seance && ctx.etat.vue === 'macros') ctx.rafraichir();
        break;
      }
      case 'tableau_nouveau': case 'tableau_maj': case 'tableau_supprimer': case 'tableau_partage': case 'tableau_envoyer':
        await actionTableau(c, a);
        break;
      case 'creer_fiche': {
        if (c.fiche) break;
        const d = a.fiche && typeof a.fiche === 'object' ? a.fiche : {};
        const props = camp().meta.propositions || (camp().meta.propositions = []);
        if (props.filter((p) => p.client === c.id).length >= 3) break;
        const carac = {};
        for (const x of camp().regles.caracs) carac[x.cle] = Math.max(0, Math.min(99, Number(d.carac?.[x.cle]) || 10));
        props.push({ id: Carte.id(), client: c.id, nom: c.nom, t: Date.now(), fiche: { sorte: 'pj', nom: nomCourt(d.nom, 60) || `Personnage de ${c.nom}`, classe: nomCourt(d.classe, 60), niveau: Math.max(1, Math.min(30, Number(d.niveau) || 1)), carac, pv: Number(d.pv_max) || 10, pv_max: Number(d.pv_max) || 10, ca: Number(d.ca) || 10, notes: nomCourt(d.notes, 4000), joueur: c.nom } });
        await api.ecrireMeta(camp().meta);
        notify(`${c.nom} propose son personnage : à valider dans Joueurs.`, 'info', 8000);
        envoyerA(c.id);
        majVues();
        break;
      }
      default: break;
    }
  }
  // =========================================================================
  // Les tableaux blancs : ceux du MJ, ceux des joueurs, ce qu'ils se partagent
  // =========================================================================
  // Ce qu'un joueur peut poser sur ses tableaux : ce que le MJ a rendu visible, et sa propre fiche.
  function refsPour(c) {
    const out = {};
    const k = camp();
    if (!k) return out;
    const S_ = Biblio.SORTES;
    for (const x of k.fiches) if (x.visible === 'tous' || x.id === c.fiche) out[`fiches:${x.id}`] = { nom: x.nom, sorte: x.sorte, icone: S_[x.sorte]?.icone, couleur: S_[x.sorte]?.couleur, ligne: Biblio.ligneFiche(x), image: x.image || '' };
    for (const x of k.notes) if (x.visible === 'tous') out[`notes:${x.id}`] = { nom: x.nom, sorte: 'note', icone: 'note', couleur: S_.note.couleur, ligne: x.texte.replace(/[#*>`[\]]/g, '').replace(/\s+/g, ' ').trim().slice(0, 220) };
    for (const x of k.tables) if (x.visible === 'tous') out[`tables:${x.id}`] = { nom: x.nom, sorte: 'table', icone: S_.table.icone, couleur: S_.table.couleur, ligne: `${x.lignes.length} lignes` };
    for (const m of k.medias) if (m.visible === 'tous' && Biblio.sorteMedia(m.fichier) === 'image') out[`medias:${m.fichier}`] = { nom: Biblio.nomMedia(m), sorte: 'image', icone: S_.image.icone, couleur: S_.image.couleur, image: m.fichier };
    return out;
  }
  // Völva 0.10 : les documents que le MJ partage (tout ce qui est « visible de tous »), pour l'onglet Docs du joueur.
  // Rangés par sorte ; maj sert à la pastille « nouveau ». Les liens [[…]] vers ce qui reste caché ne montrent rien.
  function documentsPour(c) {
    const k = camp();
    if (!k) return [];
    const els = Biblio.elements(k);
    const visible = (e) => e && (e.ref.visible === 'tous' || (e.sorte === 'pj' && e.ref.id === c.fiche));
    const lien = (ref, texte) => { const e = Biblio.resoudre(els, ref); return visible(e) ? `<a data-doc="${Biblio.echapper(e.cle)}">${texte || Biblio.echapper(e.nom)}</a>` : texte || '…'; }; // texte : déjà échappé
    const md = (texte) => Biblio.markdown(String(texte || '').slice(0, 60000), lien);
    const out = [];
    for (const f of k.fiches) {
      if (f.visible !== 'tous' || f.id === c.fiche) continue;
      const details = f.sorte === 'objet' ? [['Prix', f.prix], ['Poids', f.poids], ['Jet', f.jet]].filter(([, v]) => v) : f.sorte === 'monstre' ? [['FP', f.fp]].filter(([, v]) => v) : f.sorte === 'pnj' ? [['Rôle', f.role]].filter(([, v]) => v) : [['Classe', f.classe], ['Niveau', f.niveau]].filter(([, v]) => v);
      out.push({ cle: `fiches:${f.id}`, sorte: f.sorte, nom: f.nom, maj: f.maj || 0, image: f.image || '', ligne: nomCourt(f.resume, 160), html: md(f.resume), details });
    }
    for (const n of k.notes) if (n.visible === 'tous') out.push({ cle: `notes:${n.id}`, sorte: 'note', nom: n.nom, maj: n.maj || 0, ligne: n.texte.replace(/[#*>`[\]]/g, '').replace(/\s+/g, ' ').trim().slice(0, 160), html: md(n.texte) });
    for (const x of k.tables) if (x.visible === 'tous') out.push({ cle: `tables:${x.id}`, sorte: 'table', nom: x.nom, maj: x.maj || 0, ligne: `${x.lignes.length} lignes`, lignes: x.lignes.slice(0, 300).map((l) => nomCourt(l.texte, 300)) });
    for (const m of k.medias) {
      const sorte = Biblio.sorteMedia(m.fichier);
      if (m.visible !== 'tous' || !['image', 'video', 'document'].includes(sorte)) continue;
      out.push({ cle: `medias:${m.fichier}`, sorte, nom: Biblio.nomMedia(m), maj: m.maj || m.ajout || 0, fichier: m.fichier });
    }
    return out;
  }
  let minuterieDocs = null;
  function documentsChange() {
    clearTimeout(minuterieDocs);
    minuterieDocs = setTimeout(() => { if (!camp()) return; for (const c of clientsListe()) if (c.connecte) { permissions(c, vuePour(c)); api.seanceEnvoyer(c.id, 'documents', documentsPour(c)); } }, 400);
  }
  const equipe = () => camp()?.meta.equipe || [];
  const nomJoueur = (j) => (j === 'mj' || !j ? 'MJ' : equipe().find((x) => x.joueur === j)?.nom || 'Un joueur');
  function tableauxPour(c) {
    const k = camp();
    if (!k || !c.joueur) return { tableaux: [], refs: {}, joueurs: [] };
    const liste = k.tableaux.filter((t) => Tableau.peutVoir(t, c.joueur));
    return {
      moi: c.joueur,
      tableaux: liste.map((t) => ({ id: t.id, nom: t.nom, proprietaire: t.proprietaire, de: nomJoueur(t.proprietaire), mien: t.proprietaire === c.joueur, modifiable: Tableau.peutModifier(t, c.joueur), partage: t.partage, elements: t.elements, liens: t.liens, traits: t.traits, maj: t.maj })),
      refs: refsPour(c),
      joueurs: equipe().filter((x) => x.joueur !== c.joueur).map((x) => ({ joueur: x.joueur, nom: x.nom })),
    };
  }
  let minuterieTableaux = null;
  function envoyerTableaux() {
    clearTimeout(minuterieTableaux);
    minuterieTableaux = setTimeout(() => { for (const c of clientsListe()) if (c.connecte) { permissions(c, vuePour(c)); api.seanceEnvoyer(c.id, 'tableaux', tableauxPour(c)); } }, 120);
  }
  // Une copie de quelques cartes d'un tableau vers le tableau « Reçu de … » de quelqu'un.
  async function envoyerMorceau(source, ids, deNom, a) {
    const k = camp();
    const proprietaire = a === 'mj' ? '' : a;
    if (proprietaire && !equipe().some((x) => x.joueur === proprietaire)) return null;
    const nom = `Reçu de ${deNom}`.slice(0, 80);
    let cible = k.tableaux.find((t) => t.proprietaire === proprietaire && t.nom === nom);
    if (!cible) cible = await ctx.nouvelObjet('tableaux', Tableau.norm({ nom, proprietaire }));
    const m = Tableau.morceau(source, ids, cible);
    cible.elements.push(...m.elements); cible.liens.push(...m.liens); cible.traits.push(...m.traits);
    ctx.sauverObjet('tableaux', cible);
    envoyerTableaux();
    if (ctx.etat.vue === 'tableaux' && !S.seance) ctx.rafraichir();
    return cible;
  }
  async function actionTableau(c, a) {
    const k = camp();
    if (!c.joueur) return;
    const t = k.tableaux.find((x) => x.id === String(a.id || ''));
    if (a.type === 'tableau_nouveau') {
      if (k.tableaux.filter((x) => x.proprietaire === c.joueur).length >= 30) return;
      const o = await ctx.nouvelObjet('tableaux', Tableau.norm({ nom: nomCourt(a.nom, 80) || 'Mon tableau', proprietaire: c.joueur }));
      api.seanceEnvoyer(c.id, 'tableau_cree', { id: o.id });
    } else if (!t) return;
    else if (a.type === 'tableau_maj') {
      if (!Tableau.peutModifier(t, c.joueur) || JSON.stringify(a).length > 600000) return;
      const n = Tableau.norm({ ...t, nom: t.proprietaire === c.joueur && a.nom !== undefined ? a.nom : t.nom, elements: a.elements, liens: a.liens, traits: a.traits });
      Object.assign(t, { nom: n.nom, elements: n.elements, liens: n.liens, traits: n.traits });
      ctx.sauverObjet('tableaux', t);
      VueTableaux.distant?.(t);
    } else if (a.type === 'tableau_supprimer') {
      if (t.proprietaire !== c.joueur) return;
      await ctx.supprimerObjet('tableaux', t);
      VueTableaux.distant?.(null);
    } else if (a.type === 'tableau_partage') {
      if (t.proprietaire !== c.joueur) return;
      t.partage = Tableau.norm({ partage: { avec: a.avec, modifier: a.modifier } }).partage;
      ctx.sauverObjet('tableaux', t);
      VueTableaux.distant?.(t);
    } else if (a.type === 'tableau_envoyer') {
      if (!Tableau.peutVoir(t, c.joueur) || !Array.isArray(a.ids)) return;
      const r = await envoyerMorceau(t, a.ids.map(String).slice(0, 500), c.nom, String(a.a || ''));
      if (r && String(a.a) === 'mj') notify(`${c.nom} t'a envoyé un morceau de tableau (« ${r.nom} »).`, 'info', 6000);
    }
    envoyerTableaux();
  }
  // L'équipe de la campagne : chaque joueur venu, ses personnages, ses séances.
  function noterEquipe(r) {
    const m = camp()?.meta;
    if (!m || !r) return;
    const eq = m.equipe || (m.equipe = []);
    let change = false;
    for (const c of r.clients || []) {
      if (!c.joueur) continue;
      let x = eq.find((y) => y.joueur === c.joueur);
      // Une invitation à ce prénom : c'est lui.
      // Völva 0.13 : invité par son compte « Mes parties » (prioritaire sur le prénom).
      if (!x && c.compte) { x = eq.find((y) => !y.joueur && y.compte === c.compte); if (x) { x.joueur = c.joueur; x.invite = false; change = true; } }
      if (!x) { x = eq.find((y) => !y.joueur && !y.compte && y.nom.toLowerCase() === c.nom.toLowerCase()); if (x) { x.joueur = c.joueur; x.invite = false; change = true; } }
      if (!x) { x = { joueur: c.joueur, nom: c.nom, fiches: [], seances: [], depuis: Date.now(), vu: 0, note: '' }; eq.push(x); change = true; }
      if (c.compte && (x.compte !== c.compte || x.avatar !== c.avatar)) { x.compte = c.compte; x.avatar = c.avatar || ''; change = true; }
      // Un personnage donné d'avance par le MJ : il le reçoit en arrivant.
      if (!c.fiche && x.fiche && camp().fiches.some((f) => f.id === x.fiche) && !r.clients.some((o) => o.fiche === x.fiche)) api.seanceAttribuer(c.id, x.fiche).catch(() => {});
      if (x.nom !== c.nom) { x.nom = c.nom; change = true; }
      if (c.fiche && x.fiche !== c.fiche) { x.fiche = c.fiche; if (!x.fiches.includes(c.fiche)) x.fiches.push(c.fiche); change = true; }
      if (c.connecte && Date.now() - (x.vu || 0) > 60000) { x.vu = Date.now(); change = true; }
      if (c.connecte && S.seance && !x.seances.includes(S.seance.id)) { x.seances.push(S.seance.id); change = true; }
    }
    if (change) { api.ecrireMeta(m).catch(() => {}); if (!S.seance && ctx?.etat.vue === 'joueurs') ctx.rafraichir(); }
  }

  let minuterieRegles = null;
  function envoyerReglesBientot() { if (!minuterieRegles) minuterieRegles = setTimeout(() => { minuterieRegles = null; envoyerTout(); }, 80); }
  function ping(x, y, couleur = '#facc15', sauf = '') {
    plateau?.ping(x, y, couleur);
    for (const c of clientsListe()) if (c.connecte && c.id !== sauf && sceneDuClient(c.id) === S.scene) api.seanceEnvoyer(c.id, 'ping', { x, y, couleur });
    if (sauf) api.seanceEnvoyer(sauf, 'ping', { x, y, couleur });
  }

  // Valider une proposition de personnage : une vraie fiche, donnée au joueur.
  async function validerProposition(p, oui) {
    const props = camp().meta.propositions || [];
    props.splice(props.indexOf(p), 1);
    if (oui) {
      const cle = await ctx.ajouterFiche({ ...p.fiche, dossier: 'Personnages joueurs', visible: 'tous' });
      const id = cle.split(':')[1];
      const c = clientsListe().find((x) => x.id === p.client || x.nom.toLowerCase() === p.nom.toLowerCase());
      if (c) await api.seanceAttribuer(c.id, id);
      notify(`${p.fiche.nom} rejoint la bibliothèque (Personnages joueurs).`, 'success');
    }
    await api.ecrireMeta(camp().meta);
    majVues();
  }

  // =========================================================================
  // Annuler (Ctrl+Z) : l'état de la scène avant chaque geste du MJ
  // =========================================================================
  function instantane() {
    if (!S.scene) return;
    const carte = carteDe(S.scene);
    S.annuler.push(JSON.stringify({ scene: S.scene.id, pions: S.scene.pions, brouillard: S.scene.brouillard, initiative: S.scene.initiative, portes: carte ? carte.murs.filter((m) => m.porte).map((m) => [m.id, m.ouverte]) : [] }));
    if (S.annuler.length > 100) S.annuler.shift();
    S.refaire = [];
  }
  function restaurer(json) {
    const e = JSON.parse(json);
    const scene = camp().scenes.find((s) => s.id === e.scene);
    if (!scene) return;
    Object.assign(scene, { pions: e.pions, brouillard: e.brouillard, initiative: e.initiative });
    const carte = carteDe(scene);
    if (carte) { for (const [id, o] of e.portes) { const m = carte.murs.find((x) => x.id === id); if (m) m.ouverte = o; } ctx.sauverObjet('cartes', carte); }
    ctx.sauverObjet('scenes', scene);
    if (scene !== S.scene) changerScene(scene, false);
  }
  function annuler() {
    const e = S.annuler.pop();
    if (!e) { notify('Rien à annuler.', 'info', 1500); return; }
    const carte = carteDe(S.scene);
    S.refaire.push(JSON.stringify({ scene: S.scene.id, pions: S.scene.pions, brouillard: S.scene.brouillard, initiative: S.scene.initiative, portes: carte ? carte.murs.filter((m) => m.porte).map((m) => [m.id, m.ouverte]) : [] }));
    restaurer(e);
    S.selection = S.selection.filter((id) => S.scene.pions.some((p) => p.id === id));
    changeScene();
  }
  function refaire() {
    const e = S.refaire.pop();
    if (!e) return;
    const carte = carteDe(S.scene);
    S.annuler.push(JSON.stringify({ scene: S.scene.id, pions: S.scene.pions, brouillard: S.scene.brouillard, initiative: S.scene.initiative, portes: carte ? carte.murs.filter((m) => m.porte).map((m) => [m.id, m.ouverte]) : [] }));
    restaurer(e);
    changeScene();
  }
  // Après un geste du MJ : enregistrer, redessiner, envoyer.
  function changeScene() {
    if (!S.scene) return;
    ctx.sauverObjet('scenes', S.scene);
    dessiner();
    majPanneau();
    envoyerTout();
  }

  // =========================================================================
  // Lancer, changer de scène, terminer
  // =========================================================================
  // Völva 0.12 : le temps de jeu, compté tant que la séance est ouverte.
  let chrono = 0;
  function compterTemps() {
    const t = Date.now();
    if (S.seance && chrono && t - chrono <= 5 * 60e3) { const d = t - chrono; ctx?.noterStats?.((st) => Stats.temps(st, 'joue', d, { seance: S.seance.id })); }
    chrono = S.seance ? t : 0;
  }
  setInterval(compterTemps, 30e3);
  async function lancer_(seance, c) {
    ctx = c;
    if (!camp()) return;
    if (S.seance === seance) { afficherVue(true); construire(); return; }
    if (S.seance) { notify(`« ${S.seance.nom} » est en cours : termine-la d'abord.`, 'warning'); afficherVue(true); construire(); return; }
    await ouvrirServeur();
    S.seance = seance;
    chrono = Date.now();
    if (seance.etat !== 'en_cours') { seance.etat = 'en_cours'; journal('info', '', 'La séance commence.'); }
    ctx.sauverObjet('seances', seance);
    const scenes = seance.scenes.map((id) => camp().scenes.find((s) => s.id === id)).filter(Boolean);
    const scene = scenes.find((s) => s.id === seance.courante) || scenes.find((s) => !seance.jouees.includes(s.id)) || scenes[0] || null;
    S.annuler = []; S.refaire = []; S.sceneDe = {}; S.gabarits = []; S.regles = {};
    afficherVue(true);
    if (scene) changerScene(scene, true); else { construire(); envoyerTout(); }
  }
  function changerScene(scene, avecMusique = true) {
    S.scene = scene;
    S.selection = []; S.gabarits = []; S.regles = {};
    if (S.seance) {
      S.seance.courante = scene.id;
      if (!S.seance.jouees.includes(scene.id)) S.seance.jouees.push(scene.id);
      ctx.sauverObjet('seances', S.seance);
      journal('scene', '', `Scène : ${scene.nom}`);
    }
    for (const id of Object.keys(S.sceneDe)) if (S.sceneDe[id] === scene.id) delete S.sceneDe[id];
    if (avecMusique && scene.musique) jouerMusique(scene.musique);
    zonePlateau = null;
    construire();
    envoyerTout();
  }
  async function terminer() {
    if (!S.seance) return;
    const ok = await Dialogs.ask('Terminer la séance ?', 'Les joueurs voient la fin de la séance. Les scènes non jouées passent à la séance suivante (créée si besoin). Le journal reste dans la séance.', [{ label: 'Continuer à jouer', value: false }, { label: 'Terminer', value: true, primary: true }]);
    if (!ok) return;
    const seance = S.seance;
    compterTemps();
    journal('info', '', 'Fin de la séance.');
    seance.etat = 'terminee';
    const restes = seance.scenes.filter((s) => !seance.jouees.includes(s));
    if (restes.length) {
      let suivante = camp().seances.find((s) => s !== seance && s.etat === 'prevue');
      if (!suivante) suivante = await ctx.nouvelObjet('seances', Carte.normSeance({ nom: `Séance ${camp().seances.length + 1}` }));
      const r = Carte.reporter(seance, suivante);
      Object.assign(seance, r.seance); Object.assign(suivante, r.suivante);
      ctx.sauverObjet('seances', suivante, true);
      notify(`${restes.length} scène(s) non jouée(s) passent à « ${suivante.nom} ».`, 'info', 6000);
    }
    ctx.sauverObjet('seances', seance, true);
    arreterMusique();
    pisteDes?.vider();
    S.document = null;
    S.seance = null; S.scene = null;
    api.seanceEnvoyer('*', 'document', null);
    for (const c of clientsListe()) if (c.connecte) envoyerA(c.id);
    afficherVue(false);
    ctx.aller('seances');
    envoyerRecap(seance);
    // Une sauvegarde de la campagne telle qu'elle est à la fin de la séance ; et la copie de chaque joueur
    // pour l'entre-deux (si le lien passe par le relais).
    setTimeout(() => api.sauvegarder().catch(() => {}), 800);
    if (S.coffre) deposerCopies({ silence: true }).catch((err) => notify(`Copies hors séance non déposées : ${err.message}`, 'warning', 8000));
  }

  // Völva 0.12 : le récap de fin de séance, chez le MJ et chez chaque joueur connecté.
  function envoyerRecap(seance) {
    ctx.ecrireStats?.();
    const r = recapDe(seance);
    // Les distinctions comptent pour les succès ; puis chacun voit ceux qu'il vient de débloquer dans son récap.
    if (r) ctx.noterStats?.((st) => Stats.titres(st, seance.id, r));
    const nouveaux = {};
    for (const x of equipe()) if (x.joueur) nouveaux[x.joueur] = verifierSucces(x.joueur, false).map((id) => Succes.parId(id));
    ctx.ecrireStats?.();
    ctx.envoyerStatsRelais?.(true);
    ctx.synchroAgenda?.();
    if (!r) return;
    for (const c of clientsListe()) if (c.connecte) api.seanceEnvoyer(c.id, 'recap', { ...r.x, moi: r.joueurs[c.joueur] || null, succes: nouveaux[c.joueur] || [] });
    const tous = Object.entries(nouveaux).flatMap(([j, l]) => l.map((s) => ({ ...s, qui: equipe().find((m) => m.joueur === j)?.nom || '?' })));
    montrerRecap({ ...r.x, succes: tous });
  }
  function recapDe(seance) {
    const r = camp()?.stats && Stats.recap(camp().stats, seance.id);
    if (!r || (!r.jets && !r.degats)) return null;
    return { ...r, x: Stats.resume(r, (j) => equipe().find((m) => m.joueur === j)?.nom || '?', seance.nom) };
  }
  function montrerRecap(x) {
    const fermer = () => fond.remove();
    const fond = el('div', { className: 'modal-overlay', onclick: (ev) => { if (ev.target === fond) fermer(); } },
      el('div', { className: 'modal modal-recap' },
        el('header', {}, el('span', { className: 'modal-title' }, 'Fin de séance')),
        el('div', { className: 'modal-body' }, Stats.carte(x)),
        el('footer', {}, el('button', { className: 'button primary', onclick: fermer }, 'Fermer'))));
    document.body.append(fond);
  }

  // =========================================================================
  // Musique (synchronisée chez tout le monde), documents montrés
  // =========================================================================
  function jouerMusique(fichier) {
    S.musique = { ...S.musique, fichier, joue: true, position: 0, depuis: Date.now() };
    syncMusique();
    journal('musique', '', `Musique : ${Biblio.nomMedia({ fichier })}`);
  }
  function arreterMusique() { S.musique = { ...S.musique, joue: false, position: positionMusique(), depuis: Date.now() }; syncMusique(); }
  const positionMusique = () => (S.musique.joue ? S.musique.position + (Date.now() - S.musique.depuis) / 1000 : S.musique.position);
  function syncMusique() {
    if (!audio) { audio = new Audio(); audio.addEventListener('ended', () => { if (!S.musique.boucle) { S.musique.joue = false; majPanneau(); } }); }
    const m = S.musique;
    const url = m.fichier ? ctx.urlMedia(m.fichier) : '';
    if (audio.dataset.f !== m.fichier) { audio.dataset.f = m.fichier; audio.src = url; }
    audio.loop = m.boucle;
    audio.volume = Math.max(0, Math.min(1, m.volume));
    if (m.joue && url) {
      const voulu = positionMusique();
      const aller = () => { try { if (audio.duration && Math.abs(audio.currentTime - (voulu % audio.duration)) > 1.5) audio.currentTime = voulu % audio.duration; } catch { /* pas encore chargée */ } audio.play().catch(() => {}); };
      if (audio.readyState >= 1) aller(); else audio.addEventListener('loadedmetadata', aller, { once: true });
    } else audio.pause();
    for (const c of clientsListe()) if (c.connecte) { permissions(c, vuePour(c)); api.seanceEnvoyer(c.id, 'musique', { ...m, position: positionMusique(), depuis: Date.now() }); }
    majPanneau('musique');
  }
  function montrer(fichier) {
    const m = camp().medias.find((x) => x.fichier === fichier);
    S.document = fichier ? { fichier, nom: Biblio.nomMedia(m || { fichier }), sorte: Biblio.sorteMedia(fichier) } : null;
    for (const c of clientsListe()) if (c.connecte) { permissions(c, vuePour(c)); api.seanceEnvoyer(c.id, 'document', S.document); }
    if (S.document) { journal('document', '', `Document montré : ${S.document.nom}`); notify(`« ${S.document.nom} » est montré aux joueurs.`, 'info', 3000, [{ label: 'Retirer', run: () => montrer('') }]); }
  }

  // =========================================================================
  // Initiative
  // =========================================================================
  const actifInitiative = () => { const i = S.scene?.initiative; if (!i?.actif || !i.liste.length) return null; return S.scene.pions.find((p) => p.id === i.liste[i.tour % i.liste.length]?.pion) || null; };
  function lancerInitiative(pions) {
    if (!S.scene) return;
    instantane();
    const i = S.scene.initiative;
    const deja = new Set(i.liste.map((x) => x.pion));
    for (const p of pions) {
      if (deja.has(p.id)) continue;
      const f = ficheDe(p.fiche);
      let valeur = 0;
      try { valeur = Formules.evaluer(camp().regles.initiative || '1d20', { variable: (n) => contexteFiche(f).variable(n) }).total; } catch { valeur = Formules.evaluer('1d20').total; }
      i.liste.push({ pion: p.id, valeur });
      dire({ sorte: 'jet', de: p.nom, texte: 'Initiative', total: valeur, detail: '', pour: Carte.pionCache(p, carteDe(S.scene)) ? 'mj' : 'tous' });
    }
    i.liste.sort((a, b) => b.valeur - a.valeur);
    if (!i.actif) { i.actif = true; i.tour = 0; i.round = 1; }
    journal('initiative', '', `Initiative : ${i.liste.map((x) => `${S.scene.pions.find((p) => p.id === x.pion)?.nom || '?'} ${x.valeur}`).join(', ')}`);
    changeScene();
  }
  function tourSuivant(sens = 1) {
    const i = S.scene?.initiative;
    if (!i?.actif || !i.liste.length) return;
    instantane();
    i.tour += sens;
    if (i.tour >= i.liste.length) { i.tour = 0; i.round += 1; }
    if (i.tour < 0) { i.tour = i.liste.length - 1; i.round = Math.max(1, i.round - 1); }
    const p = actifInitiative();
    if (p) { dire({ sorte: 'info', de: '', texte: `Round ${i.round} · au tour de ${p.cache ? 'quelqu\'un' : p.nom}`, pour: 'tous' }); if (!p.cache) plateau?.ping(p.x, p.y, '#a78bfa'); }
    changeScene();
  }
  function finirCombat() {
    if (!S.scene) return;
    instantane();
    S.scene.initiative = { liste: [], tour: 0, round: 1, actif: false };
    dire({ sorte: 'info', de: '', texte: 'Fin du combat.', pour: 'tous' });
    changeScene();
  }

  // =========================================================================
  // L'écran de la séance
  // =========================================================================
  function afficherVue(oui) {
    $('#seance-vue').hidden = !oui;
    $('#hub').hidden = oui;
    document.body.classList.toggle('en-seance', oui);
    // Dans le hub pendant une séance, le bouton du haut ramène à la table.
    const b = $('#btn-seance');
    b.hidden = oui;
    b.replaceChildren(ico(S.seance ? 'debug-start' : 'play'), S.seance ? 'Retour à la table' : 'Lancer la séance');
    if (!oui) { plateau = null; zonePlateau = null; }
  }
  function construire() {
    const v = $('#seance-vue');
    if (!S.seance) return;
    const scene = S.scene;
    const carte = carteDe(scene);
    // --- En-tête ---
    const scenes = S.seance.scenes.map((id) => camp().scenes.find((s) => s.id === id)).filter(Boolean);
    const tete = el('div', { className: 'seance-tete' },
      el('span', { className: 'seance-nom' }, ico('debug-start'), S.seance.nom),
      el('span', { id: 'seance-joueurs', className: 'joueurs-puces' }),
      el('span', { className: 'spacer' }),
      el('button', { className: 'button small', title: 'Revenir au hub pendant la séance (les joueurs restent connectés)', onclick: () => { afficherVue(false); ctx.rafraichir(); } }, ico('home'), 'Hub'),
      el('button', { className: 'button small', title: 'Copier le lien des joueurs', onclick: (ev) => menuLiens(ev.currentTarget) }, ico('link'), 'Lien des joueurs'),
      el('button', { className: 'button small', onclick: () => terminer().catch(ctx.erreur) }, ico('debug-stop'), 'Terminer'));
    // --- Gauche : les scènes ---
    const liste = el('div', { className: 'liste' });
    for (const s of scenes) {
      liste.append(el('div', { className: `ligne${s === scene ? ' on' : ''}`, onclick: () => { if (s !== S.scene) changerScene(s); } },
        ico(s === scene ? 'play' : S.seance.jouees.includes(s.id) ? 'pass' : 'circle-large-outline'), el('span', { className: 'ligne-nom' }, s.nom)));
    }
    const autres = camp().scenes.filter((s) => !S.seance.scenes.includes(s.id));
    const gauche = el('aside', { className: 'panneau seance-scenes' },
      el('div', { className: 'panneau-tete' }, 'Scènes', autres.length ? el('button', { className: 'icon-button', title: 'Ajouter une scène à la séance', onclick: (ev) => ouvrirMenu(ev.currentTarget, autres.map((s) => ({ icone: 'play-circle', libelle: s.nom, faire: () => { S.seance.scenes.push(s.id); ctx.sauverObjet('seances', S.seance); construire(); } }))) }, ico('add')) : ''),
      el('div', { className: 'defile' }, liste),
      scene ? el('div', { className: 'seance-resume' }, scene.resume ? el('p', {}, scene.resume) : '', ...scene.notes.map((id) => camp().notes.find((n) => n.id === id)).filter(Boolean).map((n) => el('button', { className: 'button small', onclick: () => lireNote(n) }, ico('note'), n.nom)),
        ...scene.documents.map((f) => el('button', { className: 'button small', title: 'Montrer aux joueurs', onclick: () => montrer(f) }, ico('eye'), Biblio.nomMedia(camp().medias.find((m) => m.fichier === f) || { fichier: f })))) : '',
      el('div', { className: 'seance-suivante' }, (() => {
        const i = scenes.indexOf(scene);
        const suiv = i >= 0 ? scenes[i + 1] : scenes[0];
        return suiv ? el('button', { className: 'button primary', onclick: () => changerScene(suiv) }, ico('arrow-right'), `Scène suivante : ${suiv.nom}`) : '';
      })()));
    // --- Centre : le plateau ---
    if (!zonePlateau) {
      zonePlateau = el('div', { className: 'zone-plateau' });
      plateau = carte ? Plateau.creer(zonePlateau, { mj: true, urlMedia: ctx.urlMedia, rappels: rappelsPlateau() }) : null;
      if (plateau) brancherDepot();
    }
    const outils = [
      ['main', 'move', 'Pions et vue (V)'], ['regle', 'arrow-both', 'Règle (R)'], ['ping', 'location', 'Signaler un endroit (P, ou Alt+clic)'],
      ['gabarit', 'circle-large-outline', 'Gabarit de sort (G)'], ['reveler', 'eye', 'Révéler une zone (F)'], ['cacher', 'eye-closed', 'Recacher une zone'],
    ];
    const barre = el('div', { className: 'barre-outils flottante' },
      ...outils.map(([id, i, t]) => el('button', { className: `icon-button${S.outil === id ? ' on' : ''}`, title: t, onclick: (ev) => choisirOutil(id, ev.currentTarget) }, ico(i))),
      el('span', { className: 'sep' }),
      el('button', { className: `icon-button${scene?.brouillard.actif ? ' on' : ''}`, title: 'Brouillard (clic droit : intensité)', oncontextmenu: (ev) => { ev.preventDefault(); if (scene) menuIntensite(ev.currentTarget); }, onclick: () => { if (!scene) return; instantane(); scene.brouillard.actif = !scene.brouillard.actif; changeScene(); construire(); } }, ico('cloud')),
      el('button', { className: `icon-button${scene?.brouillard.vision ? ' on' : ''}`, title: 'Vision des pions (arrêtée par les murs)', onclick: () => { if (!scene) return; instantane(); scene.brouillard.vision = !scene.brouillard.vision; changeScene(); construire(); } }, ico('eye-watch')),
      el('button', { className: 'icon-button', title: 'Révéler une pièce…', onclick: (ev) => menuPieces(ev.currentTarget) }, ico('primitive-square')),
      // Völva 0.13 : les calques ont leur onglet (montrés aux joueurs, et la vue du MJ).
      carte ? el('button', { className: `icon-button${S.onglet === 'calques' ? ' on' : ''}`, title: 'Calques de la carte', onclick: () => { if (detachesOnglets().includes('calques')) $('.flottant[data-fenetre="seance-calques"]')?.devant?.(); else { S.onglet = 'calques'; construire(); } } }, ico('layers')) : '',
      el('span', { className: 'sep' }),
      el('button', { className: 'icon-button', title: 'Annuler (Ctrl+Z)', onclick: annuler }, ico('discard')),
      el('button', { className: 'icon-button', title: 'Tout voir', onclick: () => plateau?.centrer() }, ico('screen-full')));
    const centre = el('div', { className: 'centre-plateau seance-centre' }, carte ? zonePlateau : el('div', { className: 'vide-centre' }, ico('map'), el('p', {}, scene ? 'Cette scène n\'a pas de carte.' : 'Ajoute une scène à la séance (à gauche).')), carte ? barre : '');
    // --- Droite : onglets ---
    // Völva 0.9 : un onglet se détache en fenêtre flottante ; le panneau passe à gauche ou à droite.
    const detaches = detachesOnglets();
    if (detaches.includes(S.onglet)) S.onglet = ONGLETS.map(([id]) => id).find((id) => !detaches.includes(id)) || S.onglet;
    const tousDetaches = ONGLETS.every(([id]) => detaches.includes(id));
    const ongletsAGauche = Panneaux.lire('seance-onglets-gauche') === true;
    const droite = el('aside', { className: 'panneau seance-droite', hidden: tousDetaches },
      el('div', { id: 'seance-onglets', className: 'onglets' },
        ...ONGLETS.map(([id, i, t]) => {
          const d = detaches.includes(id);
          return el('button', { className: `${S.onglet === id && !d ? 'on' : ''}${d ? ' detache' : ''}`, title: d ? `${t} (dans sa fenêtre)` : t, dataset: { onglet: id },
            onclick: (ev) => { if (d) { $(`.flottant[data-fenetre="seance-${id}"]`)?.devant(); return; } S.onglet = id; ev.currentTarget.classList.remove('nouveau'); construire(); },
            oncontextmenu: (ev) => { ev.preventDefault(); if (!d) detacherOnglet(id); } }, ico(i));
        }),
        el('button', { className: 'outil-onglets', title: 'Disposition du panneau', onclick: (ev) => ouvrirMenu(ev.currentTarget, [
          { icone: 'link-external', libelle: `Détacher « ${ONGLETS.find(([id]) => id === S.onglet)?.[2]} » dans une fenêtre`, faire: () => detacherOnglet(S.onglet) },
          { icone: 'arrow-swap', libelle: ongletsAGauche ? 'Mettre le panneau à droite' : 'Mettre le panneau à gauche', faire: () => { Panneaux.ecrire('seance-onglets-gauche', !ongletsAGauche || null); construire(); } },
          { icone: 'discard', libelle: 'Disposition d\'origine', faire: () => { for (const c of ['largeur:seance-scenes', 'largeur:seance-droite', 'seance-onglets-gauche', 'seance-detaches']) Panneaux.ecrire(c, null); construire(); } },
        ]) }, ico('layout'))),
      el('div', { id: 'seance-panneau', className: 'seance-panneau' }));
    const sepGauche = Panneaux.separateur(gauche, { cle: 'seance-scenes', sens: ongletsAGauche ? -1 : 1, min: 150, max: 420 });
    const sepDroite = tousDetaches ? '' : Panneaux.separateur(droite, { cle: 'seance-droite', sens: ongletsAGauche ? 1 : -1, min: 260, max: 760 });
    const flottants = detaches.map((id, n) => {
      const [, i, titre] = ONGLETS.find(([x]) => x === id);
      const f = Panneaux.flottant({ cle: `seance-${id}`, titre, icone: i, defaut: { x: window.innerWidth - 440 - 40 * n, y: 120 + 40 * n, w: 380, h: 460 },
        raccrocher: () => { Panneaux.ecrire('seance-detaches', detachesOnglets().filter((x) => x !== id)); S.onglet = id; construire(); } });
      f.corps().classList.add('seance-panneau');
      return f;
    });
    if (desDetaches()) flottants.push(fenetreDes());
    v.replaceChildren(tete, el('div', { className: 'seance-corps' }, ...(ongletsAGauche ? [droite, sepDroite, centre, sepGauche, gauche] : [gauche, sepGauche, centre, sepDroite, droite])), ...flottants);
    plateau?.outil(S.outil, S.optionsOutil);
    dessiner();
    majPanneau();
    majJoueurs();
  }
  function choisirOutil(id, bouton) {
    if (id === 'gabarit' && bouton) {
      ouvrirMenu(bouton, [['cercle', 'Cercle (rayon)'], ['cone', 'Cône'], ['ligne', 'Ligne'], ['carre', 'Cube']].map(([f, l]) => ({ icone: 'circle-large-outline', libelle: l, faire: () => { S.outil = 'gabarit'; S.optionsOutil = { forme: f }; plateau?.outil('gabarit', S.optionsOutil); construire(); } })));
      return;
    }
    S.outil = id; S.optionsOutil = {};
    plateau?.outil(id, {});
    construire();
  }
  function menuPieces(bouton) {
    const carte = carteDe(S.scene);
    if (!carte?.pieces.length) { notify('Cette carte n\'a pas de pièce (trace-les dans Cartes).', 'info', 4000); return; }
    const rev = new Set(S.scene.brouillard.revele);
    ouvrirMenu(bouton, carte.pieces.map((p) => ({ icone: rev.has(p.id) ? 'eye' : 'eye-closed', coche: rev.has(p.id), libelle: p.nom, faire: () => basculerPiece(p) })));
  }
  function basculerPiece(p) {
    instantane();
    const b = S.scene.brouillard;
    if (b.revele.includes(p.id)) b.revele = b.revele.filter((x) => x !== p.id);
    else { b.revele.push(p.id); journal('revele', '', `Révélé : ${p.nom}`); }
    changeScene();
  }
  function rappelsPlateau() {
    return {
      choisir: (id, ev) => { S.selection = id ? (ev?.shiftKey ? [...new Set([...S.selection, id])] : [id]) : []; if (id && S.onglet !== 'chat' && S.onglet !== 'initiative') S.onglet = 'fiche'; dessiner(); majPanneau(); },
      deplacer: (id, x, y, x0, y0) => {
        const p = S.scene.pions.find((q) => q.id === id);
        if (!p) return;
        p.x = x0; p.y = y0; instantane(); p.x = x; p.y = y;
        changeScene();
      },
      double: (id) => { S.selection = [id]; S.onglet = 'fiche'; construire(); },
      menu: (id, ev, x, y) => menuPlateau(id, ev, x, y),
      ping: (x, y) => ping(x, y),
      regle: (a, b, fini) => { if (fini) delete S.regles.mj; else S.regles.mj = { a, b, couleur: '#facc15' }; envoyerReglesBientot(); },
      gabarit: (g) => { S.gabarits.push({ ...g, id: Carte.id() }); if (S.gabarits.length > 12) S.gabarits.shift(); dessiner(); envoyerTout(); },
      trace: (t, points) => {
        instantane();
        const b = S.scene.brouillard;
        if (t === 'reveler') { b.zones.push({ id: Carte.id(), points: points.map((q) => q.map(Math.round)) }); journal('revele', '', 'Une zone est révélée.'); }
        else if (t === 'cacher') { const [a, , c] = points; b.zones = b.zones.filter((z) => !z.points.every(([x, y]) => x >= Math.min(a[0], c[0]) && x <= Math.max(a[0], c[0]) && y >= Math.min(a[1], c[1]) && y <= Math.max(a[1], c[1]))); }
        changeScene();
      },
    };
  }
  function dessiner() {
    if (!plateau || !S.scene) return;
    const carte = carteDe(S.scene);
    if (!carte) return;
    const zones = Carte.zonesVisibles(S.scene, carte, pionsQuiVoient(S.scene));
    const masques = masquesMoi(carte);
    plateau.afficher({ carte, masques, pions: S.scene.pions.filter((p) => !masques.includes(p.calque)).map((p) => ({ ...p, etats: p.etats.map((e) => ({ nom: e, couleur: camp().regles.etats.find((x) => x.nom === e)?.couleur || '#a78bfa' })) })),
      brouillard: zones === null ? null : { zones }, pieces: carte.pieces, revelees: S.scene.brouillard.revele, selection: S.selection, actif: actifInitiative()?.id || '', gabarits: S.gabarits, regles: Object.entries(S.regles).filter(([k]) => k !== 'mj').map(([, r]) => r) });
  }
  // Clic droit : un pion (cacher, PV, états…), ou une porte, ou la carte.
  function menuPlateau(id, ev, x, y) {
    const carte = carteDe(S.scene);
    const pos = { x: ev.clientX, y: ev.clientY };
    if (!id) {
      const porte = carte?.murs.filter((m) => m.porte).map((m) => [m, Carte.distanceSegment([x, y], m.a, m.b)]).filter(([, d]) => d < 16 / (plateau?.vue.s || 1)).sort((a, b) => a[1] - b[1])[0]?.[0];
      const items = [];
      if (porte) items.push({ icone: porte.ouverte ? 'lock' : 'unlock', libelle: porte.ouverte ? 'Fermer la porte' : 'Ouvrir la porte', faire: () => { instantane(); porte.ouverte = !porte.ouverte; ctx.sauverObjet('cartes', carte); changeScene(); } });
      const piece = carte?.pieces.find((p) => Carte.dansPolygone(p.points, x, y));
      if (piece) items.push({ icone: S.scene.brouillard.revele.includes(piece.id) ? 'eye-closed' : 'eye', libelle: `${S.scene.brouillard.revele.includes(piece.id) ? 'Recacher' : 'Révéler'} : ${piece.nom}`, faire: () => basculerPiece(piece) });
      items.push({ icone: 'location', libelle: 'Signaler ici', faire: () => ping(x, y) });
      if (S.gabarits.length) items.push({ icone: 'clear-all', libelle: 'Effacer les gabarits', faire: () => { S.gabarits = []; dessiner(); envoyerTout(); } });
      ouvrirMenu(pos, items);
      return;
    }
    const p = S.scene.pions.find((q) => q.id === id);
    if (!p) return;
    if (!S.selection.includes(id)) { S.selection = [id]; dessiner(); majPanneau(); }
    const cibles = S.scene.pions.filter((q) => S.selection.includes(q.id));
    const tous = (fn) => { instantane(); for (const q of cibles) fn(q); changeScene(); };
    const dansInit = S.scene.initiative.liste.some((x) => x.pion === p.id);
    ouvrirMenu(pos, [
      { icone: p.cache ? 'eye' : 'eye-closed', libelle: p.cache ? 'Montrer aux joueurs' : 'Cacher aux joueurs', raccourci: 'H', faire: () => tous((q) => { q.cache = !p.cache; }) },
      { icone: 'heart', libelle: 'Dégâts ou soins…', faire: () => dialoguePV(cibles) },
      { icone: 'tag', libelle: 'États…', faire: () => menuEtats(pos, cibles) },
      { icone: 'circle-large-outline', libelle: p.aura ? 'Retirer l\'aura' : 'Aura…', faire: () => (p.aura ? tous((q) => { q.aura = null; }) : dialogueAura(cibles)) },
      { icone: 'list-ordered', libelle: dansInit ? 'Retirer de l\'initiative' : 'Ajouter à l\'initiative', faire: () => { if (dansInit) { instantane(); S.scene.initiative.liste = S.scene.initiative.liste.filter((x) => !S.selection.includes(x.pion)); changeScene(); } else lancerInitiative(cibles); } },
      { icone: 'layers', libelle: 'Calque…', faire: () => ouvrirMenu(pos, Carte.menuCalque(carte, p.calque, (k) => tous((q) => { q.calque = k; }))) },
      p.fiche ? { icone: 'person', libelle: 'Fiche', faire: () => { S.onglet = 'fiche'; construire(); } } : null,
      '-',
      { icone: 'trash', libelle: 'Retirer de la scène', raccourci: 'Suppr', danger: true, faire: () => supprimerSelection() },
    ]);
  }
  function menuEtats(pos, cibles) {
    const p = cibles[0];
    ouvrirMenu(pos, [...camp().regles.etats.map((e) => ({ couleur: e.couleur, libelle: `${p.etats.includes(e.nom) ? '✓ ' : ''}${e.nom}`, faire: () => {
      instantane();
      const mettre = !p.etats.includes(e.nom);
      for (const q of cibles) q.etats = mettre ? [...new Set([...q.etats, e.nom])] : q.etats.filter((x) => x !== e.nom);
      if (mettre) journal('etat', '', `${cibles.map((q) => q.nom).join(', ')} : ${e.nom}`);
      changeScene();
    } })), '-', { icone: 'clear-all', libelle: 'Retirer tous les états', faire: () => { instantane(); for (const q of cibles) q.etats = []; changeScene(); } }]);
  }
  async function dialoguePV(cibles) {
    const v = await Dialogs.form({ title: cibles.length > 1 ? `PV de ${cibles.length} pions` : `PV de ${cibles[0].nom}`, okLabel: 'Appliquer', fields: [
      { key: 'n', label: 'Dégâts (positif) ou soins (négatif), ou une formule (2d6+3)', type: 'text', value: '' },
      { type: 'info', text: 'Exemples : 7 · 2d6+3 · -5 pour soigner 5' },
    ] });
    if (!v || !String(v.n).trim()) return;
    let n;
    try { n = Formules.evaluer(String(v.n)).total; } catch (err) { notify(err.message, 'error'); return; }
    instantane();
    for (const p of cibles) {
      const f = ficheDe(p.fiche);
      if (f?.sorte === 'pj') changerFiche(f, 'pv', Math.min(f.pv_max || Infinity, (Number(f.pv) || 0) - n));
      else if (p.pv !== null) p.pv = Math.min(p.pv_max ?? Infinity, p.pv - n);
      dire({ sorte: 'info', de: '', texte: `${p.nom} : ${n >= 0 ? `${n} dégâts` : `${-n} PV rendus`}`, pour: Carte.pionCache(p, carteDe(S.scene)) ? 'mj' : 'tous' });
    }
    changeScene();
  }
  async function dialogueAura(cibles) {
    const v = await Dialogs.form({ title: 'Aura', okLabel: 'Poser', fields: [{ key: 'rayon', label: 'Rayon (mètres)', type: 'number', value: 3 }, { key: 'couleur', label: 'Couleur', type: 'color', value: '#facc15' }] });
    if (!v || !(Number(v.rayon) > 0)) return;
    instantane();
    for (const p of cibles) p.aura = { rayon: Number(v.rayon), couleur: v.couleur };
    changeScene();
  }
  function supprimerSelection() {
    if (!S.selection.length) return;
    instantane();
    S.scene.pions = S.scene.pions.filter((p) => !S.selection.includes(p.id));
    S.scene.initiative.liste = S.scene.initiative.liste.filter((x) => !S.selection.includes(x.pion));
    S.selection = [];
    changeScene();
  }
  function menuLiens(bouton) {
    const r = S.reseau || {};
    const items = [];
    if (r.relais) items.push({ icone: 'globe', libelle: `Sur Internet : ${r.relais}`, faire: () => copier(r.relais) });
    for (const l of r.liens || []) items.push({ icone: 'home', libelle: `À la maison : ${l}`, faire: () => copier(l) });
    if (!r.relais) items.push('-', { icone: 'globe', libelle: 'Ouvrir le lien Internet (relais)', faire: () => ouvrirRelais().catch(ctx.erreur) });
    ouvrirMenu(bouton, items);
  }
  async function copier(t) { await api.copier(t); notify('Lien copié : envoie-le à tes joueurs (Discord…).', 'success', 3000); }
  function lireNote(n) {
    const corps = el('div', { className: 'markdown note-lue' });
    corps.innerHTML = Biblio.markdown(n.texte, Biblio.lienVers(Biblio.elements(camp())));
    // Un lien vers une autre note l'ouvre à son tour.
    corps.addEventListener('click', (ev) => {
      const cle = ev.target.closest('.lien-interne[data-cle]')?.dataset.cle || '';
      const autre = cle.startsWith('notes:') && camp().notes.find((x) => `notes:${x.id}` === cle);
      if (autre) lireNote(autre);
    });
    Dialogs.form({ title: n.nom, okLabel: 'Fermer', width: 620, fields: [{ type: 'element', element: corps }] });
  }

  // Glisser depuis l'onglet Bibliothèque : une fiche devient un pion, une image ou une vidéo un décor,
  // une musique se lance, un document se montre.
  function brancherDepot() {
    zonePlateau.addEventListener('dragover', (ev) => { if ([...ev.dataTransfer.types].includes('text/volva-element')) { ev.preventDefault(); zonePlateau.classList.add('cible'); } });
    zonePlateau.addEventListener('dragleave', () => zonePlateau.classList.remove('cible'));
    zonePlateau.addEventListener('drop', async (ev) => {
      zonePlateau.classList.remove('cible');
      const cle = ev.dataTransfer.getData('text/volva-element');
      if (!cle || !plateau || !S.scene) return;
      ev.preventDefault();
      const [x, y] = plateau.depuisEcran(ev.clientX, ev.clientY);
      const g = cle.split(':')[0], id = cle.slice(cle.indexOf(':') + 1);
      const carte = carteDe(S.scene);
      if (g === 'fiches') {
        const f = ficheDe(id);
        if (!f) return;
        instantane();
        const poses = VueSeances.poserFiche(S.scene, carte, f, x, y);
        S.selection = poses.map((p) => p.id);
        changeScene();
      } else if (g === 'medias') {
        const sorte = Biblio.sorteMedia(id);
        if (sorte === 'musique') jouerMusique(id);
        else if (sorte === 'document') montrer(id);
        else {
          const [l0, h0] = sorte === 'video' ? [carte.grille.taille * 3, carte.grille.taille * 2] : await VueCartes.tailleImage(ctx.urlMedia(id));
          const k = Math.min(1, (carte.grille.taille * 3) / Math.max(l0, h0));
          carte.decors.push({ id: Carte.id(), media: id, x: Math.round(x - (l0 * k) / 2), y: Math.round(y - (h0 * k) / 2), l: Math.round(l0 * k), h: Math.round(h0 * k), calque: 'decor', opacite: 1 });
          ctx.sauverObjet('cartes', carte);
          changeScene();
        }
      }
    });
  }

  // --- Les puces des joueurs (en-tête) ---
  function majJoueurs() {
    const z = $('#seance-joueurs');
    if (!z) return;
    const r = S.reseau || { clients: [], attente: [] };
    z.replaceChildren(
      ...r.clients.map((c) => el('button', { className: `puce-joueur${c.connecte ? ' en-ligne' : ''}`, title: c.connecte ? 'Connecté' : 'Déconnecté', onclick: (ev) => menuJoueur(ev.currentTarget, c) }, el('span', { className: 'point' }), c.nom, c.fiche ? el('small', {}, ficheDe(c.fiche)?.nom || '') : el('small', {}, 'sans fiche'))),
      ...r.attente.map((a) => el('span', { className: 'puce-joueur attente' }, ico('bell'), a.nom,
        el('button', { className: 'icon-button', title: 'Accepter', onclick: () => accepter(a) }, ico('check')),
        el('button', { className: 'icon-button', title: 'Refuser', onclick: () => api.seanceAccepter(a.id, false).catch(ctx.erreur) }, ico('close')))),
      !r.clients.length && !r.attente.length ? el('small', { className: 'aide' }, 'Personne pour l\'instant : partage le lien des joueurs.') : '');
  }
  async function accepter(a) {
    // Une fiche PJ libre qui porte son nom de joueur lui revient tout de suite.
    const f = camp().fiches.find((x) => x.sorte === 'pj' && x.joueur && x.joueur.toLowerCase() === a.nom.toLowerCase());
    await api.seanceAccepter(a.id, true, f ? f.id : '');
  }
  function menuJoueur(bouton, c) {
    const pjs = camp().fiches.filter((f) => f.sorte === 'pj');
    ouvrirMenu(bouton, [
      { titre: `${c.nom} joue…` },
      ...pjs.map((f) => ({ icone: 'person', coche: c.fiche === f.id, libelle: f.nom, faire: () => api.seanceAttribuer(c.id, f.id).catch(ctx.erreur) })),
      { icone: 'circle-slash', libelle: 'Aucune fiche', faire: () => api.seanceAttribuer(c.id, '').catch(ctx.erreur) },
      ...(S.seance ? ['-', { titre: 'Envoyer sur une autre scène' },
        ...camp().scenes.filter((s) => s !== S.scene).slice(0, 15).map((s) => ({ icone: 'play-circle', coche: S.sceneDe[c.id] === s.id, libelle: s.nom, faire: () => { S.sceneDe[c.id] = s.id; envoyerA(c.id); notify(`${c.nom} est sur « ${s.nom} ».`, 'info', 3000); } })),
        S.sceneDe[c.id] ? { icone: 'arrow-left', libelle: 'Ramener avec le groupe', faire: () => { delete S.sceneDe[c.id]; envoyerA(c.id); } } : null] : []),
    ]);
  }

  // =========================================================================
  // Le panneau de droite (onglets)
  // =========================================================================
  function detachesOnglets() {
    const d = Panneaux.lire('seance-detaches');
    return Array.isArray(d) ? d.filter((x) => ONGLETS.some(([id]) => id === x)) : [];
  }
  function detacherOnglet(id) {
    Panneaux.ecrire('seance-detaches', [...new Set([...detachesOnglets(), id])]);
    construire();
  }
  // Le contenu d'un onglet, dans le panneau ou dans sa fenêtre. quoi : ne refaire que cet onglet.
  function majPanneau(quoi = null) {
    if (!S.seance) return;
    const places = [];
    const z = $('#seance-panneau');
    if (z && !detachesOnglets().includes(S.onglet)) places.push([S.onglet, z]);
    for (const id of detachesOnglets()) { const f = $(`.flottant[data-fenetre="seance-${id}"] .flottant-corps`); if (f) places.push([id, f]); }
    for (const [o, zone] of places) if (!quoi || quoi === o) remplirOnglet(o, zone);
  }
  function remplirOnglet(o, z) {
    let contenu;
    if (o === 'chat') contenu = panneauChat();
    else if (o === 'initiative') contenu = panneauInitiative();
    else if (o === 'fiche') contenu = panneauFiche();
    else if (o === 'musique') contenu = panneauMusique();
    else if (o === 'calques') contenu = panneauCalques();
    else if (o === 'biblio') contenu = panneauBiblio();
    else if (o === 'joueurs') contenu = VueJoueurs.contenu(ctx);
    else contenu = el('div', { className: 'defile journal' }, ...(S.seance.journal.slice(-300).map(VueSeances.ligneJournal)));
    z.replaceChildren(contenu);
    if (o === 'chat' || o === 'journal') { const d = $('.defile', z) || z.firstChild; if (d) d.scrollTop = d.scrollHeight; }
  }
  function entreeChat(e) {
    const h = new Date(e.t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    const cache = e.pour === 'mj' ? el('span', { className: 'cache' }, ico('eye-closed'), e.secret ? 'MJ seul' : 'MJ') : e.pour !== 'tous' ? el('span', { className: 'cache' }, ico('mail'), client(e.pour)?.nom || 'privé') : '';
    if (e.sorte === 'jet') return el('div', { className: `msg jet${e.critique ? ` ${e.critique}` : ''}` }, el('div', { className: 'msg-tete' }, el('b', {}, e.de), cache, el('small', {}, h)), el('div', { className: 'jet-ligne' }, el('span', {}, e.texte), el('strong', {}, Formules.joli(e.total))), e.detail ? el('small', { className: 'detail' }, e.detail) : '');
    if (e.sorte === 'info') return el('div', { className: 'msg info' }, el('span', {}, e.texte), cache);
    return el('div', { className: 'msg' }, el('div', { className: 'msg-tete' }, el('b', {}, e.de || 'MJ'), cache, el('small', {}, h)), el('div', {}, e.texte));
  }
  // Völva 0.8 : les dés qui roulent à l'écran (les dés de Saga), et le lanceur de dés.
  let pisteDes = null;
  function piste() {
    if (!pisteDes) { pisteDes = PisteDes.creer({ accent: '#a78bfa' }); pisteDes.actif = localStorage.getItem('volva-des-animes') !== '0'; }
    return pisteDes;
  }
  // Völva 0.9.1 : un seul lanceur de dés, gardé d'un rafraîchissement à l'autre (les dés choisis ne se perdent
  // pas quand un message arrive), dans le chat ou dans sa fenêtre à part.
  let composeur = null;
  const desDetaches = () => Panneaux.lire('des-detache') === true;
  function composeurMJ() {
    if (!composeur) composeur = ComposeurDes.creer({ cle: 'volva-des-mj', piste: piste(), lancer: (f) => lancer(f, { pour: S.cacheJets ? 'mj' : 'tous' }),
      detacher: () => { Panneaux.ecrire('des-detache', true); construire(); } });
    composeur.classList.toggle('dans-fenetre', desDetaches());
    return composeur;
  }
  function fenetreDes() {
    return Panneaux.flottant({ cle: 'seance-des', titre: 'Dés', icone: 'symbol-event', corps: composeurMJ(), defaut: { x: Math.round(window.innerWidth / 2 - 180), y: window.innerHeight - 200, w: 380, h: 118 }, minH: 110,
      raccrocher: () => { Panneaux.ecrire('des-detache', null); S.onglet = detachesOnglets().includes('chat') ? S.onglet : 'chat'; construire(); } });
  }
  function panneauChat() {
    const liste = el('div', { className: 'defile chat' }, ...S.chat.filter((e) => !e.rappel).slice(-200).map(entreeChat));
    const champ = el('input', { type: 'text', placeholder: 'Message, ou /r 1d20+5', 'aria-label': 'Message' });
    const cache = el('input', { type: 'checkbox', checked: S.cacheJets });
    cache.addEventListener('change', () => { S.cacheJets = cache.checked; });
    const envoyer = () => { const t = champ.value; champ.value = ''; const f = ficheDe(S.scene?.pions.find((p) => p.id === S.selection[0])?.fiche); texteChat(t, { de: 'MJ', fiche: f, pourMj: S.cacheJets }); champ.focus(); };
    champ.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') envoyer(); });
    return el('div', { className: 'panneau-chat' }, liste,
      desDetaches() ? '' : composeurMJ(),
      el('div', { className: 'saisie' }, champ, el('button', { className: 'icon-button', title: 'Envoyer', onclick: envoyer }, ico('send'))),
      el('div', { className: 'rangee-cases' },
        el('label', { className: 'champ case petit' }, cache, el('span', {}, 'Jets et messages cachés (MJ seulement)'))));
  }
  function panneauInitiative() {
    const scene = S.scene;
    if (!scene) return el('p', { className: 'aide' }, 'Pas de scène.');
    const i = scene.initiative;
    const liste = el('div', { className: 'liste initiative' });
    i.liste.forEach((x, n) => {
      const p = scene.pions.find((q) => q.id === x.pion);
      if (!p) return;
      const val = el('input', { type: 'number', value: x.valeur, className: 'valeur-init' });
      val.addEventListener('change', () => { instantane(); x.valeur = Number(val.value) || 0; changeScene(); });
      liste.append(el('div', { className: `ligne${i.actif && n === i.tour ? ' on' : ''}${p.cache ? ' cache' : ''}`, onclick: () => { S.selection = [p.id]; dessiner(); } },
        el('span', { className: 'pastille', style: `background:${p.couleur}` }), el('span', { className: 'ligne-nom' }, p.nom), p.cache ? ico('eye-closed') : '', val,
        el('button', { className: 'icon-button', title: 'Monter', onclick: (ev) => { ev.stopPropagation(); if (n > 0) { instantane(); i.liste.splice(n - 1, 0, ...i.liste.splice(n, 1)); changeScene(); } } }, ico('arrow-up')),
        el('button', { className: 'icon-button', title: 'Retirer', onclick: (ev) => { ev.stopPropagation(); instantane(); i.liste.splice(n, 1); if (i.tour >= i.liste.length) i.tour = 0; changeScene(); } }, ico('close'))));
    });
    const visibles = scene.pions.filter((p) => !i.liste.some((x) => x.pion === p.id));
    return el('div', { className: 'defile panneau-initiative' },
      i.actif ? el('div', { className: 'round' }, `Round ${i.round}`, el('span', {}, actifInitiative() ? ` · ${actifInitiative().nom}` : '')) : el('p', { className: 'aide' }, 'Lance l\'initiative pour commencer un combat. La formule vient des Règles.'),
      i.liste.length ? liste : '',
      el('div', { className: 'ajouts' },
        el('button', { className: 'button small primary', disabled: !scene.pions.length, onclick: () => lancerInitiative(S.selection.length ? scene.pions.filter((p) => S.selection.includes(p.id)) : visibles) }, ico('symbol-event'), S.selection.length ? 'Initiative des pions choisis' : 'Lancer l\'initiative'),
        i.actif ? el('button', { className: 'button small', onclick: () => tourSuivant(1) }, ico('arrow-right'), 'Tour suivant (N)') : '',
        i.actif ? el('button', { className: 'button small', onclick: () => tourSuivant(-1) }, ico('arrow-left')) : '',
        i.actif || i.liste.length ? el('button', { className: 'button small', onclick: finirCombat }, ico('debug-stop'), 'Fin du combat') : ''));
  }
  function panneauFiche() {
    const p = S.scene?.pions.find((q) => q.id === S.selection[0]);
    if (!p) return el('p', { className: 'aide' }, 'Choisis un pion sur la carte pour voir sa fiche, ses PV, ses états et ses macros.');
    const f = ficheDe(p.fiche);
    const pv = f?.sorte === 'pj' ? f.pv : p.pv;
    const pvMax = f?.sorte === 'pj' ? f.pv_max : p.pv_max;
    const v = f ? contexteFiche(f) : null;
    const val = (k) => { try { return v.variable(k); } catch { return null; } };
    const macros = f ? camp().macros.filter((m) => !m.fiche || m.fiche === f.id) : [];
    return el('div', { className: 'defile panneau-fiche' },
      el('div', { className: 'fiche-tete' }, f?.image ? el('img', { src: ctx.urlMedia(f.image), alt: '' }) : el('span', { className: 'pastille grande', style: `background:${p.couleur}` }), el('div', {}, el('b', {}, p.nom), el('small', {}, f ? `${Biblio.SORTES[f.sorte].libelle}${f.classe ? ` · ${f.classe} ${f.niveau || ''}` : ''}${f.fp ? ` · FP ${f.fp}` : ''}` : 'Pion sans fiche'))),
      pv !== null && pv !== undefined ? el('div', { className: 'pv' }, el('span', {}, 'PV'), el('b', {}, `${pv} / ${pvMax ?? '?'}`),
        el('button', { className: 'button small', onclick: () => dialoguePV(S.scene.pions.filter((q) => S.selection.includes(q.id))) }, ico('heart'), 'Dégâts / soins')) : '',
      f ? el('div', { className: 'caracs petites' }, ...camp().regles.caracs.map((c) => el('div', { className: 'carac' }, el('span', {}, c.court), el('b', {}, String(f.carac?.[c.cle] ?? '')), el('small', {}, val(`mod_${c.cle}`) === null || val(`mod_${c.cle}`) === undefined ? '' : Biblio.signe(val(`mod_${c.cle}`)))))) : '',
      f ? el('div', { className: 'mini-valeurs' }, el('span', {}, `CA ${f.ca}`), el('span', {}, `Vitesse ${f.vitesse} m`)) : '',
      p.etats.length ? el('div', { className: 'puces' }, ...p.etats.map((e) => el('span', { className: 'puce on' }, e))) : '',
      f ? el('div', { className: 'sous-titre' }, 'Jets et macros') : '',
      f ? el('div', { className: 'boutons-macros' },
        ...macros.map((m) => el('button', { className: `button small${m.fiche ? ' primary' : ''}`, onclick: () => macro(m, { fiche: f, pion: p, de: p.nom }) }, ico(m.icone), m.nom)),
        ...camp().regles.jets.map((j) => el('button', { className: 'button small', onclick: () => lancer(j.formule, { nom: j.nom, fiche: f, de: p.nom, pour: S.cacheJets || p.cache || j.resultat ? 'mj' : 'tous' }) }, ico('symbol-event'), j.nom))) : '',
      f?.notes ? el('div', { className: 'notes-fiche' }, f.notes) : '',
      f ? el('button', { className: 'button small', onclick: () => { afficherVue(false); ctx.ouvrirElement(`fiches:${f.id}`); notify('Fiche ouverte dans la bibliothèque. « Retour à la table » en haut pour revenir.', 'info', 5000); } }, ico('edit'), 'Modifier la fiche') : '');
  }
  // Völva 0.13 : les calques de la carte, du haut vers le bas. Joueurs = ce qu'ils voient (enregistré, noté au journal) ;
  // Moi = la vue du MJ seul (sur ce PC). Un calque « MJ seulement » n'est jamais montré aux joueurs.
  function menuIntensite(ancre) {
    const b = S.scene.brouillard;
    ouvrirMenu(ancre, [{ titre: 'Intensité (côté joueurs)' }, ...[100, 85, 70, 55, 40].map((n) => ({ icone: Math.round(b.intensite * 100) === n ? 'check' : 'blank', libelle: n === 100 ? '100 % (noir)' : `${n} % (carte en gris)`,
      faire: () => { instantane(); b.intensite = n / 100; changeScene(); } }))]);
  }
  function panneauCalques() {
    const carte = carteDe(S.scene);
    if (!carte) return el('p', { className: 'aide' }, 'Pas de carte dans cette scène.');
    if (!carte.calques?.length) carte.calques = Carte.normCalques();
    const moi = masquesMoi(carte);
    const basculerJoueurs = (k) => {
      k.visible = !k.visible;
      ctx.sauverObjet('cartes', carte);
      journal('info', '', `Calque « ${k.nom} » ${k.visible ? 'montré' : 'caché'}.`);
      changeScene();
      majPanneau('calques');
    };
    const basculerMoi = (k) => {
      const m = masquesMoi(carte);
      const n = m.includes(k.id) ? m.filter((x) => x !== k.id) : [...m, k.id];
      Panneaux.ecrire(`calques-moi:${carte.id}`, n.length ? n : null);
      // Un pion masqué pour soi ne reste pas choisi (on ne le voit plus).
      S.selection = S.selection.filter((id) => !n.includes(S.scene.pions.find((p) => p.id === id)?.calque));
      dessiner();
      majPanneau('calques');
    };
    const lignes = [...carte.calques].reverse().map((k) => {
      const decors = carte.decors.filter((o) => o.calque === k.id).length;
      const pions = S.scene.pions.filter((p) => p.calque === k.id).length;
      const cache = moi.includes(k.id);
      return el('div', { className: `ligne-calque-seance${k.visible && !k.mj ? '' : ' cache-joueurs'}` },
        el('span', { className: 'nom-calque' }, k.nom, k.place === 'dessus' ? el('small', {}, 'au-dessus') : ''),
        el('small', { className: 'compte-calque', title: 'Décors · pions' }, `${decors} · ${pions}`),
        k.mj ? el('span', { className: 'icon-button inerte', title: 'MJ seulement : jamais montré aux joueurs' }, ico('shield'))
          : el('button', { className: `icon-button${k.visible ? ' on' : ''}`, title: k.visible ? 'Montré aux joueurs (clic : cacher)' : 'Caché aux joueurs (clic : montrer)', onclick: () => basculerJoueurs(k) }, ico(k.visible ? 'organization' : 'eye-closed')),
        el('button', { className: `icon-button${cache ? '' : ' on'}`, title: cache ? 'Masqué pour toi (clic : voir)' : 'Tu le vois (clic : masquer pour toi seul)', onclick: () => basculerMoi(k) }, ico(cache ? 'eye-closed' : 'eye')));
    });
    return el('div', { className: 'defile calques-seance' },
      el('div', { className: 'ligne-calque-seance tete' }, el('span', {}, 'Calque'), el('span', {}, ''), el('span', {}, 'Joueurs'), el('span', {}, 'Moi')),
      ...lignes);
  }
  function panneauMusique() {
    const m = S.musique;
    const musiques = camp().medias.filter((x) => Biblio.sorteMedia(x.fichier) === 'musique');
    const vol = el('input', { type: 'range', min: 0, max: 1, step: 0.01, value: m.volume, title: `${Math.round(m.volume * 100)} %` });
    vol.addEventListener('input', () => { S.musique.volume = Number(vol.value); vol.title = `${Math.round(S.musique.volume * 100)} %`; if (audio) audio.volume = S.musique.volume; });
    vol.addEventListener('change', syncMusique);
    const boucle = el('input', { type: 'checkbox', checked: m.boucle });
    boucle.addEventListener('change', () => { S.musique.boucle = boucle.checked; syncMusique(); });
    return el('div', { className: 'defile panneau-musique' },
      el('div', { className: 'lecteur' }, el('b', {}, m.fichier ? Biblio.nomMedia({ fichier: m.fichier }) : 'Pas de musique'),
        el('div', { className: 'ajouts' },
          el('button', { className: 'button small', disabled: !m.fichier, onclick: () => (m.joue ? arreterMusique() : (S.musique = { ...m, joue: true, depuis: Date.now() }, syncMusique())) }, ico(m.joue ? 'debug-pause' : 'play'), m.joue ? 'Pause' : 'Lecture'),
          el('button', { className: 'button small', disabled: !m.fichier, onclick: () => { S.musique = { ...m, position: 0, depuis: Date.now() }; syncMusique(); } }, ico('debug-restart'))),
        ctx.champ('Volume (chez tout le monde)', vol),
        el('label', { className: 'champ case petit' }, boucle, el('span', {}, 'En boucle'))),
      el('div', { className: 'sous-titre' }, 'Musiques de la bibliothèque'),
      musiques.length ? el('div', { className: 'liste' }, ...musiques.map((x) => el('div', { className: `ligne${x.fichier === m.fichier ? ' on' : ''}`, onclick: () => jouerMusique(x.fichier) }, ico(x.fichier === m.fichier && m.joue ? 'unmute' : 'music'), el('span', { className: 'ligne-nom' }, Biblio.nomMedia(x))))) : el('p', { className: 'aide' }, 'Ajoute des musiques à la bibliothèque.'));
  }
  function panneauBiblio() {
    const recherche = el('input', { type: 'search', placeholder: 'Chercher…', value: S.recherche });
    const liste = el('div', { className: 'liste' });
    const remplir = () => {
      const elements = Biblio.filtrer(Biblio.elements(camp()), { recherche: S.recherche }).filter((e) => e.sorte !== 'note' || true).slice(0, 80);
      liste.replaceChildren(...elements.map((e) => {
        const s = Biblio.SORTES[e.sorte];
        const g = e.cle.split(':')[0];
        const actions = [];
        if (g === 'medias' && ['image', 'video', 'document'].includes(e.sorte)) actions.push(el('button', { className: 'icon-button', title: 'Montrer aux joueurs', onclick: () => montrer(e.ref.fichier) }, ico('eye')));
        if (e.sorte === 'musique') actions.push(el('button', { className: 'icon-button', title: 'Jouer pour tout le monde', onclick: () => jouerMusique(e.ref.fichier) }, ico('play')));
        if (e.sorte === 'table') actions.push(el('button', { className: 'icon-button', title: 'Tirer (dans le chat)', onclick: () => { const r = Biblio.tirer(e.ref, camp().tables); dire({ sorte: 'chat', de: 'MJ', texte: `${e.ref.nom} : ${r.texte}`, pour: S.cacheJets ? 'mj' : 'tous' }); } }, ico('zap')));
        if (e.sorte === 'note') actions.push(el('button', { className: 'icon-button', title: 'Lire', onclick: () => lireNote(e.ref) }, ico('book')));
        return el('div', { className: 'ligne', draggable: g === 'fiches' || g === 'medias', ondragstart: (ev) => ev.dataTransfer.setData('text/volva-element', e.cle), title: g === 'fiches' ? 'Glisser sur la carte' : '' },
          el('i', { className: `codicon codicon-${s.icone}`, style: `color:${s.couleur}` }), el('span', { className: 'ligne-nom' }, e.nom), el('span', { className: 'ligne-boutons' }, ...actions));
      }));
    };
    recherche.addEventListener('input', () => { S.recherche = recherche.value; remplir(); });
    remplir();
    return el('div', { className: 'panneau-biblio' }, recherche, el('p', { className: 'aide' }, 'Glisse une fiche sur la carte pour poser un pion ; une image ou une vidéo pour un décor ; une musique pour la lancer.'), el('div', { className: 'defile' }, liste),
      S.document ? el('div', { className: 'document-montre' }, ico('eye'), `Montré : ${S.document.nom}`, el('button', { className: 'icon-button', title: 'Ne plus montrer', onclick: () => montrer('') }, ico('close'))) : '');
  }

  function majVues() {
    if (S.seance) { majJoueurs(); majPanneau('joueurs'); }
    else if (ctx?.etat.vue === 'joueurs') ctx.rafraichir();
  }

  // --- Raccourcis de la séance ---
  function clavier(ev) {
    if (!S.seance || Dialogs.isOpen()) return false;
    const saisie = ev.target.closest('input, textarea, select, [contenteditable]');
    const ctrl = ev.ctrlKey || ev.metaKey;
    if (ctrl && ev.key.toLowerCase() === 'z' && !saisie) { ev.preventDefault(); if (ev.shiftKey) refaire(); else annuler(); return true; }
    if (ctrl && ev.key.toLowerCase() === 'y' && !saisie) { ev.preventDefault(); refaire(); return true; }
    if (saisie || ctrl || ev.altKey) return false;
    const k = ev.key.toLowerCase();
    const sel = S.scene?.pions.filter((p) => S.selection.includes(p.id)) || [];
    if (k === 'h' && sel.length) { instantane(); const c = !sel[0].cache; for (const p of sel) p.cache = c; changeScene(); return true; }
    if ((ev.key === 'Delete' || ev.key === 'Backspace') && sel.length) { supprimerSelection(); return true; }
    if (k === 'n') { tourSuivant(1); return true; }
    if (k === 'v') { choisirOutil('main'); return true; }
    if (k === 'r') { choisirOutil('regle'); return true; }
    if (k === 'p') { choisirOutil('ping'); return true; }
    if (k === 'f') { choisirOutil('reveler'); return true; }
    if (k === 'g') { choisirOutil('gabarit', $('#seance-vue .barre-outils [title^="Gabarit"]')); return true; }
    if (ev.key === 'Escape') { if (S.selection.length) { S.selection = []; dessiner(); majPanneau(); } else if (S.outil !== 'main') choisirOutil('main'); return true; }
    return false;
  }

  return {
    init(c) { ctx = c; brancher(); },
    lancer: (seance, c) => lancer_(seance, c),
    reprendre: () => { if (S.seance) { afficherVue(true); construire(); } },
    clavier, terminer, ficheVue, envoyerTableaux, envoyerMorceau, nomJoueur, equipe,
    ouvrirServeur, fermerServeur, ouvrirRelais, campagneOuverte, validerProposition, accepter, deposerCopies, releverHors, suiviChange, documentsChange, dateChange,
    revoirRecap: (seance) => { const r = recapDe(seance); if (r) montrerRecap(r.x); return Boolean(r); },
    aRecap: (seance) => Boolean(recapDe(seance)),
    get S() { return S; },
    get enCours() { return Boolean(S.seance); },
  };
})();
