// Völva : la page d'un joueur (dans son navigateur, rien à installer). Elle affiche ce que le MJ lui
// envoie (sa vue de la carte, sa fiche, le chat), et envoie ses gestes au MJ, qui décide.
// Une coupure (Wi-Fi, page rechargée) : elle revient toute seule à sa place, avec son jeton.

(() => {
  const CLE = `volva-jeton:${location.pathname}`;
  const etat = { jeton: localStorage.getItem(CLE) || '', id: '', nom: localStorage.getItem('volva-nom') || '', vue: null, fiche: null, jeu: null, chat: [], musique: null, onglet: 'fiche', outil: 'main', volume: Number(localStorage.getItem('volva-volume') ?? 0.8), muet: localStorage.getItem('volva-muet') === '1' };
  let flux = null, plateau = null, essaiRetour = 0;
  const audio = $('#musique');
  const urlMedia = (f) => `media?j=${encodeURIComponent(etat.jeton)}&f=${encodeURIComponent(f)}`;

  // --- Petits messages ---
  function message(texte, sorte = 'info') {
    const n = el('div', { className: `notification ${sorte}` }, ico(sorte === 'error' ? 'error' : 'info'), el('div', { className: 'message' }, texte));
    $('#notifs').append(n);
    setTimeout(() => n.remove(), sorte === 'error' ? 7000 : 3500);
  }
  function statut(texte, ok) {
    $('#statut-texte').textContent = texte;
    $('#statut').classList.toggle('ok', Boolean(ok));
  }
  function ecran(nom) {
    $('#ecran-rejoindre').hidden = nom !== 'rejoindre';
    $('#ecran-attente').hidden = nom !== 'attente';
    $('#table').hidden = nom !== 'table';
  }

  // --- Rejoindre ---
  async function rejoindre(nom) {
    // Völva 0.13 : connecté à « Mes parties », il rejoint avec son compte (le relais le dit au MJ).
    const session = lireJson('volva-compte')?.session;
    const r = await fetch('rejoindre', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: `Bearer ${session}` } : {}) }, body: JSON.stringify({ nom, jeton: etat.jeton }) }).catch(() => null);
    // Le MJ n'est pas là (le relais répond à sa place) ou pas de réseau : l'entre-deux, si on l'a déjà connu.
    if (!r || r.status >= 500 || r.status === 404) {
      clearTimeout(hors.retour);
      hors.retour = setTimeout(() => rejoindre(etat.nom), 20000);
      if (await entrerHors()) return 'hors';
      statut('Hors ligne');
      if (!flux) { ecran('rejoindre'); $('#msg-rejoindre').textContent = 'La séance n\'est pas ouverte : reviens quand ton MJ la lance (le lien reste le même).'; }
      return 'reseau';
    }
    clearTimeout(hors.retour);
    const d = await r.json().catch(() => ({}));
    if (d.jeton) { etat.jeton = d.jeton; localStorage.setItem(CLE, d.jeton); }
    if (r.status === 200) { etat.id = d.id; etat.nom = d.nom; localStorage.setItem('volva-nom', d.nom); ecouter(); return 'ok'; }
    if (r.status === 202) { ecran('attente'); statut('En attente du MJ'); setTimeout(() => rejoindre(nom), 2000); return 'attente'; }
    if (d.refuse) { localStorage.removeItem(CLE); etat.jeton = ''; }
    ecran('rejoindre');
    $('#msg-rejoindre').textContent = d.erreur || `Erreur ${r.status}`;
    return 'refus';
  }
  $('#form-rejoindre').addEventListener('submit', (ev) => {
    ev.preventDefault();
    $('#msg-rejoindre').textContent = '';
    debloquerSon();
    rejoindre($('#nom').value.trim());
  });
  $('#nom').value = etat.nom;

  // --- Le flux du MJ ---
  function ecouter() {
    flux?.close();
    flux = new EventSource(`flux?j=${encodeURIComponent(etat.jeton)}`);
    flux.addEventListener('open', () => { statut('Connecté', true); essaiRetour = 0; });
    flux.addEventListener('error', () => {
      statut('Reconnexion…');
      // Le navigateur réessaie seul ; si le serveur ne nous connaît plus (séance relancée), on redemande.
      if (flux.readyState === EventSource.CLOSED) {
        flux = null;
        setTimeout(() => rejoindre(etat.nom), Math.min(10000, 1000 * 2 ** essaiRetour++));
      }
    });
    const on = (sorte, fn) => flux.addEventListener(sorte, (ev) => { try { fn(JSON.parse(ev.data)); } catch (err) { console.error(err); } });
    on('bienvenue', () => { ecran('table'); statut('Connecté', true); if (hors.actif || lireJson(CLE_ENVOI)?.length) sortirHors(); });
    on('etat_jeu', (d) => { etat.jeu = d; garderHors(d.hors); majJeu(); noterPartie(); });
    on('vue', (v) => { etat.vue = v; majCarte(); majInitiative(); });
    on('fiche', (f) => { etat.fiche = f; majFiche(); noterPartie(); });
    on('chat', (d) => { etat.chat = d.entrees || []; majChat(); });
    on('chat+', (e) => { if (e.sorte === 'jet') piste.montrer(e); etat.chat.push(e); if (etat.chat.length > 300) etat.chat.shift(); ajouterChat(e); if (etat.onglet !== 'chat') $('[data-onglet=chat]').classList.add('nouveau'); });
    on('musique', (m) => { etat.musique = m; majMusique(); });
    on('document', (d) => montrerDocument(d));
    on('question', (q) => poser(q));
    on('ping', (p) => plateau?.ping(p.x, p.y, p.couleur));
    on('tableaux', (d) => recevoirTableaux(d));
    on('suivi', (d) => { const nouveau = etat.suivi && JSON.stringify(d.quetes) !== JSON.stringify(etat.suivi.quetes); etat.suivi = d; majCampagne(); if (nouveau && etat.onglet !== 'campagne') $('[data-onglet=campagne]').classList.add('nouveau'); });
    on('documents', (d) => recevoirDocuments(d));
    on('tableau_cree', (d) => { tb.sel = d.id; localStorage.setItem('volva-tableau', d.id); });
    on('erreur', (e) => message(e.texte, 'error'));
    on('recap', (r) => { piste.vider(); montrerRecap(r); });
    on('succes', (l) => { etat.succes = l; majCampagne(); noterPartie(); });
    on('succes+', (x) => annoncerSucces(x));
    on('fin', (d) => {
      flux?.close(); flux = null;
      if (d.raison === 'oublie') { localStorage.removeItem(CLE); etat.jeton = ''; ecran('rejoindre'); $('#msg-rejoindre').textContent = 'Le MJ t\'a retiré de la campagne.'; }
      else { statut('Séance fermée'); $('#sans-scene').hidden = false; $('#sans-scene-titre').textContent = 'Le MJ a fermé la table'; $('#sans-scene-texte').textContent = 'Reviens par le même lien à la prochaine séance.'; $('#outils').hidden = true; setTimeout(() => rejoindre(etat.nom), 15000); }
    });
  }
  // Völva 0.12 : un succès débloqué, annoncé en haut de l'écran.
  function annoncerSucces(x) {
    if (!x) return;
    const a = el('div', { className: 'annonce-succes' }, ico(x.icone), el('div', {}, el('small', {}, 'Succès débloqué'), el('b', {}, x.nom), el('span', {}, x.texte)));
    document.body.append(a);
    setTimeout(() => a.remove(), 4600);
    if (etat.onglet !== 'campagne') $('[data-onglet=campagne]')?.classList.add('nouveau');
  }
  // Völva 0.12 : le récap de fin de séance.
  function montrerRecap(r) {
    $('.modal-overlay.recap')?.remove();
    const fond = el('div', { className: 'modal-overlay recap', onclick: (ev) => { if (ev.target === fond) fond.remove(); } },
      el('div', { className: 'modal modal-recap' },
        el('header', {}, el('span', { className: 'modal-title' }, 'Fin de séance')),
        el('div', { className: 'modal-body' }, Stats.carte(r, r.moi)),
        el('footer', {}, el('button', { className: 'button primary', onclick: () => fond.remove() }, 'Fermer'))));
    document.body.append(fond);
  }
  async function envoyer(a) {
    if (hors.actif) { proposer(a); return; }
    const r = await fetch(`action?j=${encodeURIComponent(etat.jeton)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(a) }).catch(() => null);
    if (!r) message('Pas de connexion : réessaie dans un instant.', 'error');
    else if (r.status === 401) rejoindre(etat.nom);
  }

  // --- La carte ---
  let reglePrete = 0;
  function majCarte() {
    const v = etat.vue;
    document.body.classList.toggle('sans-carte', !v);
    $('#sans-scene').hidden = Boolean(v);
    $('#outils').hidden = !v;
    if (!v) { if (plateau) plateau.afficher({ carte: null, pions: [] }); return; }
    if (!plateau) {
      plateau = Plateau.creer($('#zone-carte'), {
        mj: false, urlMedia,
        rappels: {
          deplacer: (id, x, y) => envoyer({ type: 'deplacer', pion: id, x, y }),
          ping: (x, y) => envoyer({ type: 'ping', x, y }),
          regle: (a, b, fini) => {
            const t = Date.now();
            if (fini) envoyer({ type: 'regle', fin: true });
            else if (t - reglePrete > 90) { reglePrete = t; envoyer({ type: 'regle', a, b }); }
          },
        },
      });
      $('#zone-carte').prepend(plateau.canvas);
    }
    plateau.afficher({ carte: v.carte, pions: v.pions, brouillard: v.brouillard, gabarits: v.gabarits || [], regles: v.regles || [], actif: v.initiative?.actif ? v.initiative.liste[v.initiative.tour]?.pion || '' : '' });
  }
  for (const b of $$('#outils [data-outil]')) {
    b.addEventListener('click', () => {
      etat.outil = b.dataset.outil;
      for (const x of $$('#outils [data-outil]')) x.classList.toggle('on', x === b);
      plateau?.outil(etat.outil);
    });
  }
  $('#btn-centrer').addEventListener('click', () => plateau?.centrer());
  $('#btn-moi').addEventListener('click', () => { const p = etat.vue?.pions.find((x) => x.moi); if (p) { plateau?.centrerSur(p.x, p.y); plateau?.ping(p.x, p.y, '#facc15'); } });

  function majJeu() {
    const j = etat.jeu || {};
    $('#scene-nom').textContent = j.enSeance ? `${j.seance}${j.scene ? ` · ${j.scene}` : ''}` : '';
    $('#sans-scene-titre').textContent = j.enSeance ? 'Le MJ prépare la scène…' : 'Pas de séance en cours';
    $('#sans-scene-texte').textContent = j.creation ? (j.creation.proposition ? 'Ton personnage attend la validation du MJ.' : 'Tu peux créer ton personnage (onglet Fiche).') : 'Tu peux déjà regarder ta fiche.';
    $('#tour').hidden = !j.tour;
    majFiche();
  }

  // --- Ma fiche ---
  // Völva 0.9.1 : la fiche n'est redessinée que si elle a changé (un pion qui bouge ne la touche plus),
  // et dans la même boîte, pour garder ses feuilles de style et la position du défilement.
  let ficheDessinee = '';
  const hote = el('div', { className: 'fiche-hote' });
  function majFiche() {
    const z = $('#onglet-fiche');
    const f = etat.fiche;
    const cle = JSON.stringify([f, f ? null : etat.jeu?.creation, styleEssai]);
    if (cle === ficheDessinee && z.firstChild) return;
    ficheDessinee = cle;
    if (!f) { z.replaceChildren(etat.jeu?.creation ? creation(etat.jeu.creation) : el('p', { className: 'aide' }, 'Le MJ ne t\'a pas encore donné de fiche.')); return; }
    const mise = f.mise || {};
    const agir = {
      jet: (nom, formule) => envoyer({ type: 'jet', nom: nom.slice(0, 80), formule: formule.slice(0, 200), mj: $('#au-mj').checked }),
      macro: (nom) => { const m = f.macros.find((x) => x.nom.toLowerCase() === nom.toLowerCase() || x.id === nom); if (m) envoyer({ type: 'macro', id: m.id, mj: $('#au-mj').checked }); else message(`Pas d'action « ${nom} » sur ta fiche.`, 'error'); },
      champ: (cle, valeur) => envoyer({ type: 'fiche', champ: cle, valeur }),
      capacite: (i, lancer) => envoyer({ type: 'capacite', i, lancer }),
      equiper: (i, oui) => envoyer({ type: 'equiper', i, oui }),
    };
    FicheHtml.monter(hote, {
      html: mise.html, css: mise.css || undefined, cssJoueur: styleEssai ?? mise.cssJoueur, fiche: f, urlMedia, agir,
      blocs: FicheHtml.blocs(f, agir, urlMedia),
      feuilles: $$('link[rel=stylesheet]').map((l) => l.href),
    });
    // La boîte de la fiche reste dans la page (la retirer puis la remettre recharge ses feuilles de style).
    const ed = f.edition || {};
    const pied = el('div', { className: 'pied-fiche' },
      el('button', { className: 'button small', onclick: modifierFiche }, ico('edit'), 'Modifier'),
      ed.macros ? el('button', { className: 'button small', onclick: () => mesMacros() }, ico('symbol-event'), 'Mes macros') : '',
      mise.stylesJoueurs === false ? '' : el('button', { className: 'button small', onclick: monStyle }, ico('paintcan'), 'Mon style'));
    if (z.firstChild === hote) { while (hote.nextSibling) hote.nextSibling.remove(); if (pied) z.append(pied); } else z.replaceChildren(hote, pied);
  }
  // Le joueur habille sa fiche : son CSS s'ajoute à celui du MJ (rien qui sorte de la fiche).
  let styleEssai = null;
  function monStyle() {
    const mise = etat.fiche?.mise || {};
    const zone = el('textarea', { className: 'code-style', spellcheck: false, value: mise.cssJoueur || '/* Ton style, par-dessus celui du MJ. Exemples : */\n.fiche-perso { --accent: #f59e0b; }\n.identite h2 { font-family: Georgia, serif; font-size: 22px; }\n.caracs b { color: #fcd34d; }\n' });
    const voile = el('div', { className: 'voile' });
    const fermer = () => { styleEssai = null; voile.remove(); majFiche(); };
    voile.append(el('div', { className: 'cadre-question large' }, el('b', {}, 'Le style de ma fiche'),
      el('p', { className: 'aide' }, 'Du CSS. Seule ta fiche change, et seulement chez toi. Les images et polices extérieures ne passent pas.'),
      zone,
      el('div', { className: 'ajouts' },
        el('button', { className: 'button', onclick: () => { styleEssai = zone.value; majFiche(); } }, ico('eye'), 'Essayer'),
        el('button', { className: 'button primary', onclick: () => { envoyer({ type: 'fiche_style', css: zone.value }); fermer(); } }, 'Enregistrer'),
        el('button', { className: 'button', onclick: () => { envoyer({ type: 'fiche_style', css: '' }); fermer(); } }, 'Style du MJ'),
        el('button', { className: 'button', onclick: fermer }, 'Annuler'))));
    document.body.append(voile);
  }
  // --- Völva 0.10 : le joueur modifie sa fiche (le MJ revérifie tout, et le journal le note) ---
  const champ = (nom, controle, aide) => el('label', { className: 'champ' }, el('span', { className: 'champ-nom' }, nom), controle, aide ? el('span', { className: 'champ-aide' }, aide) : '');
  const saisie = (valeur, props = {}) => el('input', { type: 'text', value: valeur ?? '', ...props });
  const nombre = (valeur, props = {}) => el('input', { type: 'number', value: valeur ?? 0, ...props });
  function fenetre(titre, aide, ...corps) {
    const voile = el('div', { className: 'voile' });
    const cadre = el('div', { className: 'cadre-question large edition' }, el('b', {}, titre), aide ? el('p', { className: 'aide' }, aide) : '', ...corps);
    voile.append(cadre);
    voile.addEventListener('pointerdown', (ev) => { if (ev.target === voile) voile.remove(); });
    document.body.append(voile);
    return { voile, cadre, fermer: () => voile.remove() };
  }
  function modifierFiche() {
    const f = etat.fiche;
    if (!f) return;
    const libre = f.edition?.libre !== false;
    const lire = [];
    const garder = (cle, controle, conv = Number) => { lire.push((d) => { d[cle] = conv(controle.value); }); return controle; };
    const corps = el('div', { className: 'edition-corps' });
    corps.append(el('div', { className: 'rangee' },
      champ('PV', garder('pv', nombre(f.pv))),
      ...(libre ? [champ('PV max', garder('pv_max', nombre(f.pv_max, { min: 0 }))), champ('CA', garder('ca', nombre(f.ca, { min: 0 }))), champ('Niveau', garder('niveau', nombre(f.niveau, { min: 1, max: 30 })))] : [])));
    if (libre) {
      corps.append(el('div', { className: 'rangee' }, champ('Classe', garder('classe', saisie(f.classe, { maxLength: 60 }), String)), champ('Or', garder('or', nombre(f.or, { min: 0 })))));
      if (f.caracs?.length) {
        const carac = {};
        lire.push((d) => { d.carac = Object.fromEntries(Object.entries(carac).map(([k, i]) => [k, Number(i.value)])); });
        corps.append(el('div', { className: 'sous-titre' }, 'Caractéristiques'),
          el('div', { className: 'caracs' }, ...f.caracs.map((x) => { const i = nombre(x.valeur, { min: 0, max: 99 }); carac[x.cle] = i; return el('label', { className: 'carac', title: x.nom }, el('span', {}, x.court || x.nom), i); })));
      }
    }
    // Les champs du modèle que le MJ laisse au joueur.
    const champsLibres = (f.champs || []).filter((x) => x.modif === 'joueur' && x.type !== 'calcul');
    if (champsLibres.length) {
      const valeurs = {};
      lire.push((d) => { d.valeurs = Object.fromEntries(Object.entries(valeurs).map(([k, [i, type]]) => [k, type === 'case' ? (i.checked ? 1 : 0) : type === 'texte' ? i.value : Number(i.value)])); });
      corps.append(el('div', { className: 'sous-titre' }, 'Champs de la fiche'), el('div', { className: 'grille-champs' }, ...champsLibres.map((x) => {
        const i = x.type === 'case' ? el('input', { type: 'checkbox', checked: Boolean(x.valeur) }) : x.type === 'texte' ? saisie(x.valeur) : nombre(x.valeur);
        valeurs[x.cle] = [i, x.type];
        return x.type === 'case' ? el('label', { className: 'champ case' }, i, el('span', {}, x.nom)) : champ(x.nom, i);
      })));
    }
    if (libre) {
      // Inventaire et capacités : des lignes qu'on ajoute, change ou retire.
      const liste = (titre, lignes, colonnes, vide) => {
        const zone = el('div', { className: 'lignes-edition' });
        const ajouter = (x) => {
          const champs = colonnes.map(([cle, , fab]) => [cle, fab(x[cle])]);
          const ligne = el('div', { className: 'ligne-edition' }, ...champs.map(([, c], k) => el('label', { className: 'champ' }, el('span', { className: 'champ-nom' }, colonnes[k][1]), c)),
            el('button', { className: 'icon-button', type: 'button', title: 'Retirer', onclick: () => ligne.remove() }, ico('close')));
          ligne.lire = () => ({ ...(Number.isInteger(x.i) ? { i: x.i } : {}), ...(x.equipe !== undefined ? { equipe: x.equipe } : {}), ...Object.fromEntries(champs.map(([cle, c]) => [cle, c.type === 'number' ? Number(c.value) : c.value])) });
          zone.append(ligne);
        };
        lignes.forEach(ajouter);
        corps.append(el('div', { className: 'sous-titre' }, titre), zone, el('button', { className: 'button small', type: 'button', onclick: () => ajouter({ ...vide }) }, ico('add'), 'Ajouter'));
        return () => [...zone.children].map((l) => l.lire());
      };
      const inv = liste('Inventaire', f.inventaire || [], [['nom', 'Objet', (v) => saisie(v, { maxLength: 80 })], ['quantite', 'Qté', (v) => nombre(v ?? 1, { min: 0, className: 'court' })], ['notes', 'Notes', (v) => saisie(v, { maxLength: 300 })]], { nom: '', quantite: 1, notes: '' });
      const sortes = [['aptitude', 'Aptitude'], ['sort', 'Sort'], ['pouvoir', 'Pouvoir'], ['autre', 'Autre']];
      const choixSorte = (v) => el('select', {}, ...sortes.map(([k, l]) => el('option', { value: k, textContent: l, selected: k === (v || 'aptitude') })));
      const cap = liste('Capacités', f.capacites || [], [['nom', 'Nom', (v) => saisie(v, { maxLength: 80 })], ['sorte', 'Sorte', choixSorte], ['jet', 'Jet', (v) => saisie(v, { maxLength: 200, placeholder: '1d20 + @mod_sag', className: 'formule' })], ['max', 'Util.', (v) => nombre(v ?? 0, { min: 0, max: 99, className: 'court', title: 'Utilisations (0 = illimité)' })]], { nom: '', sorte: 'aptitude', jet: '', max: 0 });
      lire.push((d) => { d.inventaire = inv(); d.capacites = cap(); });
      const notes = el('textarea', { rows: 5, value: f.notes || '' });
      lire.push((d) => { d.notes = notes.value; });
      corps.append(champ('Notes', notes));
    }
    const w = fenetre('Modifier ma fiche', libre ? 'Ton MJ voit chaque changement dans son journal.' : 'Ton MJ a verrouillé la fiche : seuls les PV et les champs qu\'il te laisse se changent ici.',
      el('div', { className: 'defile' }, corps),
      el('div', { className: 'ajouts' },
        el('button', { className: 'button primary', onclick: () => { const d = {}; for (const l of lire) l(d); envoyer({ type: 'fiche_modifier', fiche: d }); w.fermer(); if (!hors.actif) message('Fiche envoyée.'); } }, ico('check'), 'Enregistrer'),
        el('button', { className: 'button', onclick: () => w.fermer() }, 'Annuler')));
  }
  // --- Völva 0.10 : les macros du joueur (le même éditeur en blocs que celui du MJ) ---
  const ICONES_MACRO = ['symbol-event', 'flame', 'heart', 'shield', 'zap', 'eye', 'wand', 'star-full', 'target', 'compass', 'beaker', 'flash', 'person', 'book'];
  function mesMacros(ouvrir = null) {
    const f = etat.fiche;
    if (!f?.edition?.macros) return;
    const ed = f.edition;
    const miennes = f.macros.filter((m) => m.blocs);
    const w = fenetre('Mes macros', null);
    const montrer = (m) => {
      const copie = structuredClone(m);
      const nom = saisie(copie.nom, { maxLength: 60, className: 'titre-macro' });
      nom.addEventListener('input', () => { copie.nom = nom.value; });
      const icone = el('button', { className: 'button small', type: 'button', title: 'Icône', onclick: (ev) => ouvrirMenu(ev.currentTarget, ICONES_MACRO.map((i) => ({ icone: i, libelle: i, faire: () => { copie.icone = i; icone.firstChild.replaceWith(ico(i)); } }))) }, ico(copie.icone || 'symbol-event'));
      const erreurs = el('div', {});
      const verifier = () => { const e = Macros.verifier(copie); erreurs.replaceChildren(e.length ? el('div', { className: 'alerte' }, ico('warning'), el('ul', {}, ...e.map((x) => el('li', {}, x)))) : ''); };
      const blocs = EditeurMacros.blocs(copie.blocs, { change: verifier, variables: ed.variables || [], champsFiche: ed.champsFiche || [['pv', 'PV']], tables: ed.tables || [] });
      verifier();
      w.cadre.replaceChildren(
        el('div', { className: 'rangee tete-macro' }, el('button', { className: 'icon-button', title: 'Mes macros', onclick: () => liste() }, ico('arrow-left')), icone, nom),
        copie.auteur === '' && m.id ? el('p', { className: 'aide' }, 'Écrite par ton MJ : si tu la changes, elle ne lira plus que ce que tu vois.') : '',
        el('div', { className: 'defile blocs-racine' }, blocs),
        erreurs,
        el('div', { className: 'ajouts' },
          el('button', { className: 'button primary', onclick: () => {
            if (Macros.verifier(copie).length && !confirm('La macro a des erreurs. L\'enregistrer quand même ?')) return;
            envoyer({ type: 'macro_joueur', macro: { id: copie.id, nom: copie.nom || 'Macro', icone: copie.icone, blocs: copie.blocs } });
            w.fermer();
          } }, ico('check'), 'Enregistrer'),
          m.id && !m.nouvelle ? el('button', { className: 'button danger', onclick: () => { if (!confirm(`Supprimer « ${copie.nom} » ?`)) return; envoyer({ type: 'macro_joueur_suppr', id: m.id }); w.fermer(); } }, ico('trash'), 'Supprimer') : '',
          el('button', { className: 'button', onclick: () => w.fermer() }, 'Fermer')));
    };
    const liste = () => {
      const nouvelle = () => montrer({ id: `${(etat.fiche.nom || 'perso').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'perso'}-${Math.random().toString(36).slice(2, 8)}`, nouvelle: true, nom: 'Ma macro', icone: 'symbol-event', auteur: 'joueur', blocs: [{ type: 'jet', libelle: 'Jet', formule: '1d20', variable: 'resultat' }] });
      w.cadre.replaceChildren(el('b', {}, 'Mes macros'),
        el('p', { className: 'aide' }, 'Les macros de ton personnage. Ton MJ les voit, et peut les changer aussi.'),
        el('div', { className: 'liste-mes-macros' }, ...(miennes.length ? miennes.map((m) => el('button', { className: 'ligne-macro', onclick: () => montrer(m) }, ico(m.icone || 'symbol-event'), el('span', {}, m.nom), m.auteur === 'joueur' ? '' : el('small', {}, 'du MJ'), ico('edit'))) : [el('p', { className: 'aide' }, 'Aucune pour l\'instant.')])),
        el('div', { className: 'ajouts' }, el('button', { className: 'button primary', onclick: nouvelle }, ico('add'), 'Nouvelle macro'), el('button', { className: 'button', onclick: () => w.fermer() }, 'Fermer')));
    };
    if (ouvrir) montrer(ouvrir); else liste();
  }
  // Créer son personnage (le MJ le valide).
  function creation(c) {
    if (c.proposition) return el('div', { className: 'ecran-centre petit' }, ico('pass'), el('p', {}, 'Ton personnage est envoyé : ton MJ va le valider.'));
    const champs = {};
    const t = (cle, nom, props = {}) => { const i = el('input', { type: 'text', ...props }); champs[cle] = i; return el('label', { className: 'champ' }, el('span', { className: 'champ-nom' }, nom), i); };
    const caracs = el('div', { className: 'caracs' }, ...c.caracs.map((x) => { const i = el('input', { type: 'number', value: 10, min: 1, max: 30 }); champs[`c:${x.cle}`] = i; return el('label', { className: 'carac' }, el('span', {}, x.court), i); }));
    const tirer = el('button', { className: 'button small', type: 'button', onclick: () => { for (const x of c.caracs) champs[`c:${x.cle}`].value = Formules.evaluer('4d6kh3').total; } }, ico('symbol-event'), 'Tirer (4d6, on garde les 3 meilleurs)');
    return el('form', { className: 'creation', onsubmit: (ev) => {
      ev.preventDefault();
      const carac = {};
      for (const x of c.caracs) carac[x.cle] = Number(champs[`c:${x.cle}`].value) || 10;
      envoyer({ type: 'creer_fiche', fiche: { nom: champs.nom.value, classe: champs.classe.value, niveau: Number(champs.niveau.value) || 1, pv_max: Number(champs.pv.value) || 10, ca: Number(champs.ca.value) || 10, notes: champs.notes.value, carac } });
      message('Personnage envoyé au MJ.');
    } },
    el('h3', {}, 'Créer mon personnage'),
    el('p', { className: 'aide' }, 'Ton MJ le reçoit et le valide avant la séance.'),
    t('nom', 'Nom', { required: true, maxLength: 60 }),
    el('div', { className: 'rangee' }, t('classe', 'Classe', { maxLength: 60 }), t('niveau', 'Niveau', { type: 'number', value: 1, min: 1, max: 20 })),
    c.caracs.length ? el('div', { className: 'sous-titre' }, 'Caractéristiques') : '', caracs, c.caracs.length ? tirer : '',
    el('div', { className: 'rangee' }, t('pv', 'PV max', { type: 'number', value: 10, min: 1 }), t('ca', 'CA', { type: 'number', value: 10, min: 0 })),
    (() => { const n = el('textarea', { rows: 4, placeholder: 'Son histoire, son caractère…', maxLength: 4000 }); champs.notes = n; return el('label', { className: 'champ' }, el('span', { className: 'champ-nom' }, 'Notes'), n); })(),
    el('button', { className: 'button primary', type: 'submit' }, ico('send'), 'Envoyer au MJ'));
  }

  // --- Chat ---
  function ligneChat(e) {
    const h = new Date(e.t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    const prive = e.pour !== 'tous' ? el('span', { className: 'cache' }, ico('eye-closed'), 'MJ') : '';
    if (e.sorte === 'jet') return el('div', { className: `msg jet${e.critique ? ` ${e.critique}` : ''}` }, el('div', { className: 'msg-tete' }, el('b', {}, e.de), prive, el('small', {}, h)), el('div', { className: 'jet-ligne' }, el('span', {}, e.texte), el('strong', {}, Formules.joli(e.total))), e.detail ? el('small', { className: 'detail' }, e.detail) : '');
    if (e.sorte === 'info') return el('div', { className: 'msg info' }, e.texte);
    return el('div', { className: 'msg' }, el('div', { className: 'msg-tete' }, el('b', {}, e.de || 'MJ'), prive, el('small', {}, h)), el('div', {}, e.texte));
  }
  function majChat() { $('#chat').replaceChildren(...etat.chat.map(ligneChat)); $('#chat').scrollTop = 1e9; }
  function ajouterChat(e) { $('#chat').append(ligneChat(e)); $('#chat').scrollTop = 1e9; }
  function envoyerMessage() {
    const t = $('#message').value.trim();
    if (!t) return;
    $('#message').value = '';
    envoyer({ type: 'chat', texte: t, mj: $('#au-mj').checked });
  }
  $('#envoyer').addEventListener('click', envoyerMessage);
  $('#message').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') envoyerMessage(); });
  // Völva 0.8 : le lanceur de dés (plusieurs dés, bonus, avantage), et les dés qui roulent à l'écran.
  const piste = PisteDes.creer({ accent: '#a78bfa' });
  piste.actif = localStorage.getItem('volva-des-animes') !== '0';
  // Völva 0.9.1 : le lanceur est dans le chat, ou dans sa fenêtre à part, déplaçable (choix gardé).
  const composeur = ComposeurDes.creer({ cle: `volva-des:${location.pathname}`, piste, lancer: (f) => envoyer({ type: 'jet', nom: f, formule: f, mj: $('#au-mj').checked }),
    detacher: () => { Panneaux.ecrire('joueur-des-detache', true); placerDes(); } });
  $('#des').replaceWith(composeur);
  function placerDes() {
    const dehors = Panneaux.lire('joueur-des-detache') === true && !telephone.matches;
    $('.flottant[data-fenetre="joueur-des"]')?.remove();
    composeur.classList.toggle('dans-fenetre', dehors);
    if (!dehors) { $('#chat').after(composeur); return; }
    document.body.append(Panneaux.flottant({ cle: 'joueur-des', titre: 'Dés', icone: 'symbol-event', corps: composeur,
      defaut: { x: Math.round(window.innerWidth / 2 - 190), y: window.innerHeight - 190, w: 380, h: 118 }, minH: 110,
      raccrocher: () => { Panneaux.ecrire('joueur-des-detache', null); placerDes(); } }));
  }

  // --- Initiative ---
  function majInitiative() {
    const i = etat.vue?.initiative;
    const z = $('#onglet-initiative');
    if (!i) { z.replaceChildren(el('p', { className: 'aide' }, 'Pas de combat en cours.')); return; }
    z.replaceChildren(el('div', { className: 'round' }, `Round ${i.round}`), el('div', { className: 'liste initiative' }, ...i.liste.map((x, n) => el('div', { className: `ligne${n === i.tour ? ' on' : ''}` }, el('span', { className: 'ligne-nom' }, x.nom), x.valeur !== null ? el('small', {}, String(x.valeur)) : ''))));
  }

  // --- La campagne (Völva 0.8) : la date du monde, les quêtes, les factions que le MJ montre ---
  function majCampagne() {
    const s = etat.suivi;
    const z = $('#onglet-campagne');
    const l = etat.succes || [];
    const succes = l.length ? [el('div', { className: 'sous-titre' }, `Succès · ${l.filter((x) => x.obtenu).length}/${l.length}`), Succes.grille(l)] : [];
    if (!s) { z.replaceChildren(...(succes.length ? succes : [el('p', { className: 'aide' }, 'Rien pour l\'instant.')])); return; }
    const aVenir = s.evenements.filter((e) => !e.passe);
    const quand = (n) => (n === 0 ? 'aujourd\'hui' : n === 1 ? 'demain' : `dans ${n} jours`);
    z.replaceChildren(
      s.date ? el('div', { className: 'date-monde-joueur' }, ico('calendar'), el('b', {}, s.date)) : '',
      el('div', { className: 'sous-titre' }, 'Quêtes'),
      s.quetes.length ? el('div', { className: 'quetes-joueur' }, ...s.quetes.map((q) => el('details', { className: `quete-joueur etat-${q.etat}`, open: q.etat === 'cours' },
        el('summary', {}, el('span', { className: 'pastille-etat' }), el('b', {}, q.nom), el('small', {}, q.etiquette)),
        q.objectifs.length ? el('div', { className: 'objectifs-joueur' }, ...q.objectifs.map((o) => el('div', { className: `objectif${o.fait ? ' fait' : ''}` }, ico(o.fait ? 'pass-filled' : 'circle-large'), el('span', {}, o.texte)))) : '',
        q.texte ? el('p', { className: 'aide' }, q.texte.replace(/\[\[([^\]|]+)\|?([^\]]*)\]\]/g, (_, id, t) => t || id)) : '')))
        : el('p', { className: 'aide' }, 'Pas encore de quête.'),
      s.factions.length ? el('div', { className: 'sous-titre' }, 'Factions') : '',
      ...s.factions.map((f) => el('div', { className: `faction-joueur att${f.attitude}` }, el('b', {}, f.nom), el('small', {}, f.etiquette), f.texte ? el('p', { className: 'aide' }, f.texte) : '')),
      aVenir.length ? el('div', { className: 'sous-titre' }, 'À venir') : '',
      ...aVenir.map((e) => el('div', { className: 'evenement-joueur' }, el('small', {}, `${e.date} · ${quand(e.dans)}`), el('span', {}, e.texte))),
      ...succes);
  }

  // --- Sur téléphone (Völva 0.8) : la carte en grand, le panneau en tiroir (replié, moitié, plein) ---
  const telephone = window.matchMedia('(max-width: 760px)');
  const TIROIRS = ['replie', 'moitie', 'plein'];
  const tiroir = (t) => { document.body.dataset.tiroir = t; };
  tiroir('moitie');
  const poignee = el('button', { className: 'poignee', title: 'Agrandir ou réduire', 'aria-label': 'Agrandir ou réduire le panneau' });
  $('#panneau').prepend(poignee);
  let glisse = null;
  poignee.addEventListener('pointerdown', (ev) => { glisse = ev.clientY; poignee.setPointerCapture(ev.pointerId); });
  poignee.addEventListener('pointerup', (ev) => {
    const dy = glisse === null ? 0 : ev.clientY - glisse;
    glisse = null;
    const i = TIROIRS.indexOf(document.body.dataset.tiroir);
    // Glisser vers le haut agrandit, vers le bas réduit ; toucher passe à l'état suivant.
    if (dy < -25) tiroir(TIROIRS[Math.min(2, i + 1)]);
    else if (dy > 25) tiroir(TIROIRS[Math.max(0, i - 1)]);
    else tiroir(i === 2 ? 'replie' : TIROIRS[i + 1]);
  });

  // --- Völva 0.9 : le panneau se tire par son bord, et passe à gauche ou à droite ---
  let sepPanneau = null;
  function placerPanneau() {
    const gauche = Panneaux.lire('joueur-panneau-gauche') === true;
    document.body.classList.toggle('panneau-gauche', gauche);
    const s = Panneaux.separateur($('#panneau'), { cle: 'joueur-panneau', sens: gauche ? 1 : -1, min: 280, max: 720 });
    if (sepPanneau) sepPanneau.replaceWith(s); else $('#panneau').before(s);
    sepPanneau = s;
    window.dispatchEvent(new Event('resize'));
  }
  placerPanneau();
  placerDes();

  // --- Völva 0.12.14 : chaque onglet se détache dans sa fenêtre, comme chez le MJ (pas sur téléphone) ---
  const ONGLETS = ['fiche', 'chat', 'initiative', 'campagne', 'docs'];
  const boutonOnglet = (o) => $(`.onglets [data-onglet="${o}"]`);
  const nomOnglet = (o) => boutonOnglet(o).querySelector('span').textContent;
  const detaches = () => (telephone.matches ? [] : (Panneaux.lire('joueur-detaches') || []).filter((o) => ONGLETS.includes(o)));
  function choisirOnglet(o) {
    etat.onglet = o;
    boutonOnglet(o)?.classList.remove('nouveau');
    for (const x of $$('.onglets [data-onglet]')) x.classList.toggle('on', x.dataset.onglet === o);
    const dehors = detaches();
    for (const x of ONGLETS) $(`#onglet-${x}`).hidden = x !== o && !dehors.includes(x);
    if (o === 'chat') $('#chat').scrollTop = 1e9;
  }
  function placerOnglets() {
    const dehors = detaches();
    for (const o of ONGLETS) {
      const fenetre = $(`.flottant[data-fenetre="joueur-onglet-${o}"]`);
      if (!dehors.includes(o)) {
        boutonOnglet(o).hidden = false;
        $('#panneau').append($(`#onglet-${o}`));
        fenetre?.remove();
        continue;
      }
      boutonOnglet(o).hidden = true;
      if (fenetre) continue;
      const n = dehors.indexOf(o);
      document.body.append(Panneaux.flottant({ cle: `joueur-onglet-${o}`, titre: nomOnglet(o), icone: boutonOnglet(o).querySelector('.codicon').className.replace(/.*codicon-/, ''), corps: $(`#onglet-${o}`),
        defaut: { x: window.innerWidth - 420 - 40 * n, y: 90 + 40 * n, w: 380, h: 460 },
        raccrocher: () => { Panneaux.ecrire('joueur-detaches', detaches().filter((x) => x !== o)); placerOnglets(); choisirOnglet(o); } }));
    }
    // Tout est détaché : plus de panneau, la carte prend la place.
    const vide = ONGLETS.every((o) => dehors.includes(o));
    document.body.classList.toggle('panneau-vide', vide);
    choisirOnglet(!vide && dehors.includes(etat.onglet) ? ONGLETS.find((o) => !dehors.includes(o)) : etat.onglet || 'fiche');
    window.dispatchEvent(new Event('resize'));
  }
  const detacherOnglet = (o) => { Panneaux.ecrire('joueur-detaches', [...new Set([...detaches(), o])]); placerOnglets(); };
  for (const o of ONGLETS) {
    boutonOnglet(o).addEventListener('contextmenu', (ev) => {
      if (telephone.matches) return;
      ev.preventDefault();
      ouvrirMenu(ev.currentTarget, [{ icone: 'link-external', libelle: 'Détacher dans une fenêtre', faire: () => detacherOnglet(o) }]);
    });
  }
  telephone.addEventListener('change', placerOnglets);
  $('.onglets').append(el('button', { className: 'outil-onglets', title: 'Disposition du panneau', onclick: (ev) => ouvrirMenu(ev.currentTarget, [
    ...(telephone.matches ? [] : ONGLETS.filter((o) => !detaches().includes(o)).map((o) => ({ icone: 'link-external', libelle: `Détacher ${nomOnglet(o)}`, faire: () => detacherOnglet(o) }))),
    { icone: 'arrow-swap', libelle: document.body.classList.contains('panneau-gauche') ? 'Mettre le panneau à droite' : 'Mettre le panneau à gauche', faire: () => { Panneaux.ecrire('joueur-panneau-gauche', !document.body.classList.contains('panneau-gauche') || null); placerPanneau(); } },
    { icone: 'discard', libelle: 'Disposition d\'origine', faire: () => { for (const c of ['largeur:joueur-panneau', 'joueur-detaches']) Panneaux.ecrire(c, null); $('#panneau').style.width = ''; placerOnglets(); } },
  ]) }, ico('layout')));
  placerOnglets();

  // --- Onglets ---
  for (const b of $$('.onglets [data-onglet]')) {
    b.addEventListener('click', () => {
      // Sur téléphone : toucher l'onglet ouvert replie le tiroir ; un autre onglet le rouvre.
      if (telephone.matches && tb.mode === 'tableaux') basculer('carte');
      else if (telephone.matches && !document.body.classList.contains('sans-carte')) {
        if (b.classList.contains('on') && document.body.dataset.tiroir !== 'replie') { tiroir('replie'); return; }
        if (document.body.dataset.tiroir === 'replie') tiroir('moitie');
      }
      choisirOnglet(b.dataset.onglet);
    });
  }

  // --- Musique (jouée en même temps que chez le MJ) ---
  function debloquerSon() { audio.play().then(() => { if (!etat.musique?.joue) audio.pause(); }).catch(() => {}); }
  function majMusique() {
    const m = etat.musique;
    if (!m || !m.fichier) { audio.pause(); return; }
    const url = urlMedia(m.fichier);
    if (audio.dataset.f !== m.fichier) { audio.dataset.f = m.fichier; audio.src = url; }
    audio.loop = m.boucle;
    audio.volume = etat.muet ? 0 : Math.max(0, Math.min(1, m.volume * etat.volume));
    if (m.joue) {
      const pos = m.position + (Date.now() - m.depuis) / 1000;
      const aller = () => { try { if (audio.duration && Math.abs(audio.currentTime - (pos % audio.duration)) > 1.5) audio.currentTime = pos % audio.duration; } catch { /* pas encore chargée */ } audio.play().catch(() => message('Touche la page pour entendre la musique.')); };
      if (audio.readyState >= 1) aller(); else audio.addEventListener('loadedmetadata', aller, { once: true });
    } else audio.pause();
  }
  // Le son : un curseur continu (Völva 0.10, plus de paliers fixes) et un bouton pour couper.
  function majBoutonSon() { $('#btn-son').firstElementChild.className = `codicon codicon-${etat.muet || etat.volume === 0 ? 'mute' : 'unmute'}`; }
  $('#btn-son').addEventListener('click', (ev) => {
    const ancien = $('.reglage-son');
    if (ancien) { ancien.remove(); return; }
    const r = ev.currentTarget.getBoundingClientRect();
    const valeur = el('b', {}, `${Math.round(etat.volume * 100)} %`);
    const curseur = el('input', { type: 'range', min: 0, max: 100, step: 1, value: Math.round(etat.volume * 100), title: 'Volume' });
    const couper = el('button', { className: 'icon-button', title: etat.muet ? 'Remettre le son' : 'Couper le son' }, ico(etat.muet ? 'mute' : 'unmute'));
    const appliquer = () => { valeur.textContent = `${curseur.value} %`; couper.replaceChildren(ico(etat.muet ? 'mute' : 'unmute')); couper.title = etat.muet ? 'Remettre le son' : 'Couper le son'; majBoutonSon(); majMusique(); };
    curseur.addEventListener('input', () => { etat.volume = Number(curseur.value) / 100; localStorage.setItem('volva-volume', String(etat.volume)); if (etat.muet && etat.volume > 0) { etat.muet = false; localStorage.setItem('volva-muet', '0'); } appliquer(); });
    couper.addEventListener('click', () => { etat.muet = !etat.muet; localStorage.setItem('volva-muet', etat.muet ? '1' : '0'); appliquer(); });
    const boite = el('div', { className: 'reglage-son' }, couper, curseur, valeur);
    boite.style.top = `${r.bottom + 6}px`;
    boite.style.right = `${Math.max(6, window.innerWidth - r.right)}px`;
    document.body.append(boite);
    const fermer = (e) => { if (!boite.contains(e.target) && !e.target.closest('#btn-son')) { boite.remove(); document.removeEventListener('pointerdown', fermer, true); } };
    document.addEventListener('pointerdown', fermer, true);
  });
  majBoutonSon();

  // --- Document montré par le MJ ---
  function montrerDocument(d) {
    $('#document').hidden = !d;
    if (!d) { $('#document-corps').replaceChildren(); return; }
    $('#document-nom').textContent = d.nom;
    const url = urlMedia(d.fichier);
    $('#document-corps').replaceChildren(d.sorte === 'video' ? el('video', { src: url, controls: true, autoplay: true }) : d.sorte === 'document' ? el('iframe', { src: url, title: d.nom }) : el('img', { src: url, alt: d.nom }));
  }
  $('#document-fermer').addEventListener('click', () => { $('#document').hidden = true; });

  // --- Völva 0.10 : l'onglet Docs, ce que le MJ partage (rangé par sorte, pastille quand c'est nouveau) ---
  const SORTES_DOCS = [
    ['note', 'Notes', 'note'], ['pnj', 'Personnages', 'account'], ['pj', 'Autres héros', 'person'], ['monstre', 'Créatures', 'bug'],
    ['objet', 'Objets', 'package'], ['table', 'Tables', 'symbol-event'], ['image', 'Images', 'file-media'], ['document', 'PDF', 'file-pdf'], ['video', 'Vidéos', 'device-camera-video'],
  ];
  const CLE_VUS = `volva-docs-vus:${location.pathname}`;
  let docs = null; // null = pas encore reçus (pas d'annonce au premier envoi)
  const vus = () => lireJson(CLE_VUS) || {};
  const estNouveau = (d) => (vus()[d.cle] || 0) < d.maj;
  function recevoirDocuments(liste) {
    const avant = docs;
    docs = Array.isArray(liste) ? liste : [];
    // Au tout premier envoi, ce qui est déjà là compte comme vu : la pastille ne sert qu'aux nouveautés.
    if (!avant && !localStorage.getItem(CLE_VUS)) ecrireJson(CLE_VUS, Object.fromEntries(docs.map((d) => [d.cle, d.maj])));
    if (avant) {
      const neufs = docs.filter((d) => { const a = avant.find((x) => x.cle === d.cle); return !a || a.maj < d.maj; }).filter(estNouveau);
      const maj = (d) => avant.some((x) => x.cle === d.cle);
      if (neufs.length) message(neufs.length > 1 ? `Le MJ partage ${neufs.length} documents.` : maj(neufs[0]) ? `Le MJ a mis à jour « ${neufs[0].nom} ».` : `Le MJ partage « ${neufs[0].nom} ».`);
    }
    majDocs();
  }
  function majDocs() {
    const z = $('#onglet-docs');
    const liste = docs || [];
    const nb = liste.filter(estNouveau).length;
    $('#docs-nb').hidden = !nb;
    $('#docs-nb').textContent = nb > 9 ? '9+' : String(nb);
    if (!liste.length) { z.replaceChildren(el('p', { className: 'aide' }, 'Ton MJ n\'a encore rien partagé.')); return; }
    z.replaceChildren(...SORTES_DOCS.map(([sorte, titre, icone]) => {
      const l = liste.filter((d) => d.sorte === sorte).sort((a, b) => b.maj - a.maj);
      if (!l.length) return '';
      return el('section', { className: 'groupe-docs' },
        el('div', { className: 'sous-titre' }, ico(icone), ` ${titre}`, el('small', {}, String(l.length))),
        ...l.map((d) => el('button', { className: `ligne-doc${estNouveau(d) ? ' neuf' : ''}`, dataset: { cle: d.cle }, onclick: () => ouvrirDoc(d) },
          d.image && !hors.actif ? el('img', { src: urlMedia(d.image), alt: '' }) : d.sorte === 'image' && !hors.actif ? el('img', { src: urlMedia(d.fichier), alt: '' }) : ico(icone),
          el('span', { className: 'doc-texte' }, el('b', {}, d.nom), d.ligne ? el('small', {}, d.ligne) : ''),
          estNouveau(d) ? el('em', { className: 'puce-neuf' }, 'Nouveau') : '')));
    }));
  }
  function ouvrirDoc(d) {
    ecrireJson(CLE_VUS, { ...vus(), [d.cle]: d.maj });
    majDocs();
    if (d.fichier) { montrerDocument({ fichier: d.fichier, nom: d.nom, sorte: d.sorte }); return; }
    const corps = el('div', { className: 'doc-lecture' });
    if (d.image && !hors.actif) corps.append(el('img', { className: 'doc-image', src: urlMedia(d.image), alt: '' }));
    if (d.details?.length) corps.append(el('div', { className: 'doc-details' }, ...d.details.map(([k, v]) => el('span', {}, el('small', {}, k), el('b', {}, String(v))))));
    if (d.html) { const h = el('div', { className: 'doc-html' }); h.innerHTML = d.html; corps.append(h); }
    if (d.lignes) corps.append(el('ol', { className: 'doc-lignes' }, ...d.lignes.map((x) => el('li', {}, x))));
    if (!corps.childNodes.length) corps.append(el('p', { className: 'aide' }, 'Rien d\'écrit pour l\'instant.'));
    // Un lien vers un autre document partagé l'ouvre à la place.
    corps.addEventListener('click', (ev) => { const a = ev.target.closest('a[data-doc]'); if (!a) return; ev.preventDefault(); const x = (docs || []).find((y) => y.cle === a.dataset.doc); if (x) { w.fermer(); ouvrirDoc(x); } });
    const w = fenetre(d.nom, null, el('div', { className: 'defile' }, corps), el('div', { className: 'ajouts' }, el('button', { className: 'button', onclick: () => w.fermer() }, 'Fermer')));
  }

  // --- Une question d'une macro ---
  function poser(q) {
    $('#question').hidden = false;
    $('#question-titre').textContent = q.titre;
    $('#question-texte').textContent = q.question;
    const repondre = (valeur) => { $('#question').hidden = true; envoyer({ type: 'reponse', qid: q.qid, valeur }); };
    if (q.options) $('#question-reponses').replaceChildren(...q.options.map((o, i) => el('button', { className: `button${i === 0 ? ' primary' : ''}`, onclick: () => repondre(i) }, o)), el('button', { className: 'button', onclick: () => repondre(-1) }, 'Annuler'));
    else {
      const n = el('input', { type: 'number', value: q.nombre ?? 0 });
      $('#question-reponses').replaceChildren(n, el('button', { className: 'button primary', onclick: () => repondre(Number(n.value)) }, 'OK'), el('button', { className: 'button', onclick: () => repondre(null) }, 'Annuler'));
      setTimeout(() => n.focus(), 30);
    }
  }

  // --- Mes tableaux blancs (et ceux qu'on me partage) ---
  // Le MJ garde les tableaux ; la page en reçoit une copie, et renvoie chaque changement (un peu après).
  const tb = { liste: [], refs: {}, joueurs: [], moi: '', sel: localStorage.getItem('volva-tableau') || '', vue: null, attente: null, mode: 'carte' };
  const tableauCourant = () => tb.liste.find((t) => t.id === tb.sel) || null;
  function basculer(mode) {
    tb.mode = mode;
    document.body.classList.toggle('mode-tableaux', mode === 'tableaux');
    for (const b of $$('#bascule button')) b.classList.toggle('on', b.dataset.mode === mode);
    if (mode === 'tableaux') $('[data-mode=tableaux]').classList.remove('nouveau');
    $('#zone-carte').hidden = mode !== 'carte';
    $('#zone-tableaux').hidden = mode !== 'tableaux';
    if (mode === 'tableaux') majTableaux(true);
    else requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  }
  for (const b of $$('#bascule button')) b.addEventListener('click', () => basculer(b.dataset.mode));
  function recevoirTableaux(d) {
    const avant = new Set(tb.liste.map((t) => t.id));
    tb.liste = (d.tableaux || []).map((x) => Object.assign(Tableau.norm(x), { id: x.id, de: x.de, mien: Boolean(x.mien), modifiable: Boolean(x.modifiable) }));
    tb.refs = d.refs || {};
    tb.joueurs = d.joueurs || [];
    tb.moi = d.moi || '';
    $('#bascule').hidden = false;
    if (tb.mode !== 'tableaux' && avant.size && tb.liste.some((t) => !avant.has(t.id))) $('[data-mode=tableaux]').classList.add('nouveau');
    if (!tableauCourant()) tb.sel = (tb.liste.find((t) => t.mien) || tb.liste[0])?.id || '';
    if (tb.mode === 'tableaux') majTableaux(false);
  }
  const refEn = (cle) => {
    const r = tb.refs[cle];
    return r ? { ...r, image: r.image ? urlMedia(r.image) : '' } : null;
  };
  function envoyerTableau(t) {
    clearTimeout(tb.attente);
    tb.attente = setTimeout(() => { tb.attente = null; envoyer({ type: 'tableau_maj', id: t.id, elements: t.elements, liens: t.liens, traits: t.traits }); }, 400);
  }
  function texteePartage(t) {
    if (t.partage.avec === 'tous') return `Partagé avec tous${t.partage.modifier ? ', modifiable' : ''}`;
    const noms = t.partage.avec.map((j) => (j === 'mj' ? 'le MJ' : tb.joueurs.find((x) => x.joueur === j)?.nom)).filter(Boolean);
    return noms.length ? `Partagé avec ${noms.join(', ')}${t.partage.modifier ? ', modifiable' : ''}` : 'Privé (le MJ voit tout)';
  }
  function majTableaux(force) {
    const t = tableauCourant();
    const groupe = (titre, ts) => (ts.length ? el('optgroup', { label: titre }, ...ts.map((x) => el('option', { value: x.id, selected: x.id === tb.sel }, x.nom))) : '');
    $('#tb-liste').replaceChildren(groupe('Mes tableaux', tb.liste.filter((x) => x.mien)), groupe('Partagés avec moi', tb.liste.filter((x) => !x.mien)));
    $('#tb-liste').hidden = !tb.liste.length;
    $('#tb-plus').hidden = !t?.mien;
    $('#tb-ajouter').hidden = !t?.modifiable || !Object.keys(tb.refs).length;
    $('#tb-info').textContent = !t ? '' : t.mien ? texteePartage(t) : `De ${t.de}${t.modifiable ? '' : ' · lecture seule'}`;
    if (!t) {
      tb.vue = null;
      $('#tb-barre').replaceChildren();
      $('#tb-corps').replaceChildren(el('div', { className: 'ecran-centre' }, ico('pinned'), el('h2', {}, 'Tes tableaux blancs'),
        el('p', { className: 'aide' }, 'Pour tes notes : pistes, suspects, plans. Tu peux les partager aux autres, ou leur envoyer un morceau.'),
        el('button', { className: 'button primary', onclick: nouveauTableau }, ico('add'), 'Nouveau tableau')));
      return;
    }
    const lecture = !t.modifiable;
    if (!tb.vue) {
      tb.vue = TableauVue.creer({
        tableau: t, lecture, refEn,
        changer: (t) => envoyerTableau(t),
        vueChangee: (t) => localStorage.setItem(`volva-vue:${t.id}`, JSON.stringify(t.vue)),
        actionsChoix: (ids, t) => [el('button', { className: 'button small', onclick: (ev) => envoyerMorceau(t, ids, ev.currentTarget) }, ico('send'), 'Envoyer à…')],
      });
      $('#tb-barre').replaceChildren(tb.vue.barre);
      $('#tb-corps').replaceChildren(tb.vue.zone, tb.vue.aide);
      force = true;
    }
    // Ce qui arrive du réseau n'écrase pas un geste en cours ni un changement pas encore parti.
    if (!force && (tb.vue.occupe() || tb.attente)) return;
    try { const v = JSON.parse(localStorage.getItem(`volva-vue:${t.id}`) || 'null'); if (v && typeof v.s === 'number') t.vue = v; } catch { /* rien */ }
    tb.vue.afficher(t, { lecture });
  }
  $('#tb-liste').addEventListener('change', () => { tb.sel = $('#tb-liste').value; localStorage.setItem('volva-tableau', tb.sel); majTableaux(true); });
  function demander(titre, valeur) {
    return new Promise((fin) => {
      const champ = el('input', { type: 'text', value: valeur, maxLength: 80 });
      const voile = el('div', { className: 'voile' });
      const fermer = (r) => { voile.remove(); fin(r); };
      champ.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') fermer(champ.value.trim()); if (ev.key === 'Escape') fermer(null); });
      voile.append(el('div', { className: 'cadre-question' }, el('b', {}, titre), champ,
        el('div', { className: 'ajouts' }, el('button', { className: 'button primary', onclick: () => fermer(champ.value.trim()) }, 'OK'), el('button', { className: 'button', onclick: () => fermer(null) }, 'Annuler'))));
      document.body.append(voile);
      setTimeout(() => { champ.focus(); champ.select(); }, 30);
    });
  }
  async function nouveauTableau() {
    const nom = await demander('Nom du tableau', `Tableau ${tb.liste.filter((t) => t.mien).length + 1}`);
    if (nom) envoyer({ type: 'tableau_nouveau', nom });
  }
  $('#tb-nouveau').addEventListener('click', nouveauTableau);
  $('#tb-ajouter').addEventListener('click', (ev) => {
    ouvrirMenu(ev.currentTarget, Object.keys(tb.refs).slice(0, 80).map((k) => ({ libelle: tb.refs[k].nom, icone: tb.refs[k].icone || 'note', faire: () => tb.vue?.ajouterRef(k) })));
  });
  $('#tb-plus').addEventListener('click', (ev) => {
    const t = tableauCourant();
    if (!t?.mien) return;
    const p = t.partage;
    const partager = (avec, modifier) => { t.partage = { avec, modifier }; envoyer({ type: 'tableau_partage', id: t.id, avec, modifier }); majTableaux(true); };
    const inverser = (j) => { const liste = p.avec === 'tous' ? [] : p.avec; partager(liste.includes(j) ? liste.filter((x) => x !== j) : [...liste, j], p.modifier); };
    ouvrirMenu(ev.currentTarget, [
      { libelle: 'Renommer…', icone: 'edit', faire: async () => { const n = await demander('Nom du tableau', t.nom); if (n) { t.nom = n; envoyer({ type: 'tableau_maj', id: t.id, nom: n, elements: t.elements, liens: t.liens, traits: t.traits }); majTableaux(true); } } },
      '-', { titre: 'Partager avec' },
      { libelle: 'Tout le monde', coche: p.avec === 'tous', faire: () => partager(p.avec === 'tous' ? [] : 'tous', p.modifier) },
      ...(p.avec === 'tous' ? [] : [{ libelle: 'Le MJ seulement', coche: p.avec.includes('mj'), faire: () => inverser('mj') }, ...tb.joueurs.map((j) => ({ libelle: j.nom, coche: p.avec.includes(j.joueur), faire: () => inverser(j.joueur) }))]),
      { libelle: 'Ils peuvent le modifier', coche: p.modifier, faire: () => partager(p.avec, !p.modifier) },
      '-', { libelle: 'Supprimer le tableau…', icone: 'trash', danger: true, faire: async () => { const n = await demander(`Écris « supprimer » pour effacer « ${t.nom} »`, ''); if (n?.toLowerCase() === 'supprimer') { envoyer({ type: 'tableau_supprimer', id: t.id }); tb.sel = ''; } } },
    ]);
  });
  function envoyerMorceau(t, ids, ancre) {
    ouvrirMenu(ancre, [{ titre: 'Envoyer une copie à' }, { libelle: 'Le MJ', icone: 'shield', faire: () => { envoyer({ type: 'tableau_envoyer', id: t.id, ids, a: 'mj' }); message('Envoyé au MJ.'); } },
      ...tb.joueurs.map((j) => ({ libelle: j.nom, icone: 'person', faire: () => { envoyer({ type: 'tableau_envoyer', id: t.id, ids, a: j.joueur }); message(`Envoyé à ${j.nom}.`); } }))]);
  }

  // =========================================================================
  // Völva 0.8 : entre deux séances. En séance, le MJ donne à cette page sa boîte au coffre de la campagne
  // (sur le relais) et sa clé. Hors séance, la page relit sa copie (chiffrée : le relais ne sait pas la lire),
  // et y laisse les changements du joueur, que le MJ reçoit à la prochaine séance.
  // =========================================================================
  const CLE_HORS = `volva-hors:${location.pathname}`, CLE_COPIE = `volva-copie:${location.pathname}`;
  const CLE_ATTENTE = `volva-attente:${location.pathname}`, CLE_ENVOI = `volva-envoi:${location.pathname}`;
  const hors = { actif: false, copie: null, minuterie: null, retour: null };
  function lireJson(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } }
  const ecrireJson = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* plein */ } };
  // Le relais peut être sous un chemin (https://serveur/relais/p/<campagne>/).
  // La racine du relais : la page vient de /p/<salle>/ ou, depuis le relais v4, de /<nom>/ (voir <base>).
  const racineRelais = () => { const b = new URL(document.baseURI).pathname; return /\/p\/[^/]+\/$/.test(b) ? b.replace(/\/p\/[^/]+\/$/, '') : b.replace(/\/[a-z0-9-]{3,40}\/$/, ''); };
  // Völva 0.12 : sur un relais v5, la partie rejoint la liste « Mes parties » du compte du joueur (s'il est connecté).
  // Ce navigateur la garde aussi : elle rejoindra le compte à la prochaine connexion.
  const compte = { relais: null, envoye: '' };
  async function relaisComptes() {
    if (compte.relais !== null) return compte.relais;
    compte.relais = false;
    if (!/\/(p\/[^/]+|[a-z0-9-]{3,40})\/$/.test(new URL(document.baseURI).pathname)) return false;
    try { compte.relais = Boolean((await (await fetch(`${racineRelais()}/comptes/etat`, { cache: 'no-cache' })).json()).comptes); } catch { /* relais d'avant la v5, ou réseau local */ }
    if (compte.relais) {
      $('#lien-parties').href = `${racineRelais()}/`;
      $('#lien-compte').href = `${racineRelais()}/?retour=${encodeURIComponent(location.pathname)}`;
      $('#lien-parties').hidden = false;
      await montrerCompte();
    }
    return compte.relais;
  }
  // Une vignette d'une image du MJ (couverture, portrait), réduite ici : le compte n'en garde que quelques Ko.
  const vignettes = lireJson(`volva-partie:${location.pathname}`) || {};
  function reduire(fichier, l, h) {
    return new Promise((ok) => {
      const img = new Image();
      img.onload = () => {
        const cv = document.createElement('canvas');
        cv.width = l; cv.height = h;
        const k = Math.max(l / img.naturalWidth, h / img.naturalHeight);
        const g = cv.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, (l - img.naturalWidth * k) / 2, (h - img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k);
        let url = '';
        try { url = cv.toDataURL('image/webp', 0.72); if (!url.startsWith('data:image/webp')) url = cv.toDataURL('image/jpeg', 0.75); } catch { /* rien */ }
        ok(url);
      };
      img.onerror = () => ok('');
      img.src = urlMedia(fichier);
    });
  }
  async function vignette(cle, fichier, l, h) {
    if (hors.actif) return vignettes[cle] || ''; // entre deux séances, le PC du MJ ne sert pas les images
    if (!fichier) return '';
    if (vignettes[`${cle}F`] !== fichier || !vignettes[cle]) { vignettes[cle] = await reduire(fichier, l, h); vignettes[`${cle}F`] = fichier; }
    return vignettes[cle];
  }
  // L'écran « Rejoindre » : connecté, on montre avec quel compte ; sinon, de quoi se connecter.
  async function montrerCompte() {
    const session = lireJson('volva-compte')?.session;
    let moi = null;
    if (session) {
      try {
        const r = await fetch(`${racineRelais()}/comptes/moi`, { headers: { Authorization: `Bearer ${session}` }, cache: 'no-cache' });
        if (r.status === 401) localStorage.removeItem('volva-compte');
        if (r.ok) moi = (await r.json()).compte;
      } catch { /* pas de réseau */ }
    }
    $('#aide-compte').hidden = Boolean(moi);
    $('#carte-compte').hidden = !moi;
    // Avec son compte, pas de prénom à taper : il rejoint sous son identifiant.
    $('#nom').hidden = Boolean(moi);
    $('#nom').required = !moi;
    $('#aide-prenom').hidden = Boolean(moi);
    if (!moi) return;
    $('#carte-compte-photo').replaceChildren(moi.avatar ? el('img', { src: moi.avatar, alt: '' }) : moi.id[0].toUpperCase());
    $('#carte-compte-id').textContent = `@${moi.id}`;
    $('#lien-parties').replaceChildren(moi.avatar ? el('img', { className: 'avatar-tete', src: moi.avatar, alt: '' }) : ico('account'));
    $('#nom').value = moi.id.slice(0, 24);
  }
  async function noterPartie() {
    if (!etat.jeton) return;
    const partie = { chemin: location.pathname, jeton: etat.jeton, campagne: etat.jeu?.campagne || document.title.replace(/ · Völva$/, ''), perso: etat.fiche?.nom || '', joueur: etat.nom || '',
      couverture: await vignette('couverture', etat.jeu?.couverture, 480, 200), portrait: await vignette('portrait', etat.fiche?.image, 96, 96),
      ...(etat.succes ? { succes: etat.succes.map((x) => ({ id: x.id, nom: x.nom, texte: x.texte, obtenu: x.obtenu || 0 })) } : {}) };
    const enSeance = Boolean(etat.jeu?.enSeance);
    const cle = JSON.stringify([partie, enSeance]);
    if (cle === compte.envoye) return;
    compte.envoye = cle;
    ecrireJson(`volva-partie:${location.pathname}`, { ...vignettes, campagne: partie.campagne, perso: partie.perso, joueur: partie.joueur });
    const session = lireJson('volva-compte')?.session;
    if (!session || !(await relaisComptes())) return;
    fetch(`${racineRelais()}/comptes/parties`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session}` }, body: JSON.stringify({ ajouter: partie, enSeance }) })
      .then((r) => { if (r.status === 401) localStorage.removeItem('volva-compte'); }).catch(() => { compte.envoye = ''; });
  }
  // Connecté : pas de champ prénom, même un instant, le temps que le relais confirme le compte.
  if (lireJson('volva-compte')?.session) { $('#nom').hidden = true; $('#nom').required = false; $('#aide-prenom').hidden = true; }
  const comptePret = relaisComptes();
  const deB64 = (t) => Uint8Array.from(atob(String(t).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const b64 = (o) => { let t = ''; for (let i = 0; i < o.length; i += 0x8000) t += String.fromCharCode(...o.subarray(i, i + 0x8000)); return btoa(t).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const cleAes = (h) => crypto.subtle.importKey('raw', deB64(h.cle), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const flot = (octets, t) => new Response(new Blob([octets]).stream().pipeThrough(t)).arrayBuffer().then((b) => new Uint8Array(b));
  async function dechiffrer(h, octets) {
    let clair = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: octets.slice(0, 12) }, await cleAes(h), octets.slice(12)));
    if (clair[0] === 0x1f && clair[1] === 0x8b) clair = await flot(clair, new DecompressionStream('gzip'));
    return new TextDecoder().decode(clair);
  }
  async function chiffrer(h, texte) {
    let octets = new TextEncoder().encode(texte);
    if (window.CompressionStream) octets = await flot(octets, new CompressionStream('gzip'));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cleAes(h), octets));
    const tout = new Uint8Array(12 + c.length);
    tout.set(iv); tout.set(c, 12);
    return b64(tout);
  }
  // La boîte reçue en séance (une nouvelle clé : l'ancienne copie ne vaut plus).
  function garderHors(h) {
    if (!h?.boite) return;
    const avant = lireJson(CLE_HORS);
    if (avant?.cle === h.cle && avant?.boite === h.boite) return;
    ecrireJson(CLE_HORS, h);
    localStorage.removeItem(CLE_COPIE);
    localStorage.removeItem(CLE_ATTENTE);
  }
  // Ce qu'on peut changer hors séance (le MJ revérifie tout à la séance suivante).
  const PERMIS_HORS = new Set(['fiche', 'equiper', 'capacite', 'fiche_style', 'fiche_modifier', 'macro_joueur', 'macro_joueur_suppr', 'tableau_maj', 'tableau_partage']);
  const cleAction = (a) => ({ fiche: `fiche:${a.champ}`, equiper: `equiper:${a.i}`, fiche_style: 'style', fiche_modifier: 'fiche-entiere', macro_joueur: `macro:${a.macro?.id}`, macro_joueur_suppr: `macro:${a.id}`, tableau_maj: `tb:${a.id}`, tableau_partage: `tp:${a.id}` })[a.type] || '';
  // Un seul changement gardé par champ, objet ou tableau (le dernier) ; les utilisations s'ajoutent.
  const fusionner = (liste, a) => { const k = cleAction(a); return [...(k ? liste.filter((x) => cleAction(x) !== k) : liste), a]; };
  function appliquer(copie, a) {
    const f = copie?.fiche;
    if (a.type === 'fiche' && f) {
      if (a.champ === 'pv') f.pv = Number(a.valeur) || 0;
      const ch = f.champs?.find((x) => x.cle === a.champ);
      if (ch) ch.valeur = a.valeur;
    } else if (a.type === 'equiper' && f) { const x = f.inventaire?.find((y) => y.i === a.i); if (x) x.equipe = Boolean(a.oui); }
    else if (a.type === 'capacite' && f) { const x = f.capacites?.find((y) => y.i === a.i); if (x?.max && x.restant > 0) x.restant -= 1; }
    else if (a.type === 'fiche_style' && f?.mise) f.mise.cssJoueur = a.css;
    else if (a.type === 'fiche_modifier' && f) {
      // La même chose que le MJ fera à la prochaine séance (il revérifie tout) : la copie suit.
      const d = a.fiche || {};
      for (const k of ['pv', 'pv_max', 'ca', 'niveau', 'or']) if (k in d) f[k] = Number(d[k]) || 0;
      for (const k of ['classe', 'notes']) if (k in d) f[k] = String(d[k] ?? '');
      if (d.carac) for (const x of f.caracs || []) if (x.cle in d.carac) x.valeur = Number(d.carac[x.cle]);
      if (d.valeurs) for (const x of f.champs || []) if (x.cle in d.valeurs) x.valeur = d.valeurs[x.cle];
      if (Array.isArray(d.inventaire)) { const avant = f.inventaire || []; f.inventaire = d.inventaire.filter((x) => x.nom).map((x, i) => { const v = avant.find((y) => y.i === x.i); return { ...(v || {}), ...x, quantite: Number(x.quantite) || 0, equipe: Boolean(x.equipe), i }; }); }
      if (Array.isArray(d.capacites)) { const avant = f.capacites || []; f.capacites = d.capacites.filter((x) => x.nom).map((x, i) => { const v = avant.find((y) => y.i === x.i); const max = Number(x.max) || 0; return { ...x, max, restant: Math.min(max, v ? v.restant : max), i }; }); }
    } else if (a.type === 'macro_joueur' && f && a.macro) {
      const m = f.macros.find((x) => x.id === a.macro.id);
      if (m) Object.assign(m, a.macro, { auteur: 'joueur' }); else f.macros.push({ ...a.macro, perso: true, auteur: 'joueur' });
    } else if (a.type === 'macro_joueur_suppr' && f) f.macros = f.macros.filter((x) => x.id !== a.id);
    else if (a.type === 'tableau_maj' || a.type === 'tableau_partage') {
      const t = copie?.tableaux?.tableaux?.find((x) => x.id === a.id);
      if (!t) return;
      if (a.type === 'tableau_partage') t.partage = { avec: a.avec, modifier: a.modifier };
      else Object.assign(t, { elements: a.elements, liens: a.liens, traits: a.traits }, a.nom !== undefined ? { nom: a.nom } : {});
    }
  }
  async function entrerHors() {
    const h = lireJson(CLE_HORS);
    if (!h?.boite || !window.crypto?.subtle) return false;
    if (hors.actif) return true;
    hors.actif = true;
    flux?.close(); flux = null;
    statut('Hors séance');
    let copie = null;
    try {
      const r = await fetch(`${racineRelais()}/campagne/${encodeURIComponent(h.id)}/coffre/${encodeURIComponent(h.boite)}`, { cache: 'no-cache' });
      if (r.ok) { copie = JSON.parse(await dechiffrer(h, new Uint8Array(await r.arrayBuffer()))); ecrireJson(CLE_COPIE, copie); }
    } catch { /* sans réseau : la copie gardée ici */ }
    copie = copie || lireJson(CLE_COPIE);
    // Les changements faits depuis cette copie (une copie plus récente du MJ les contient déjà).
    const att = lireJson(CLE_ATTENTE);
    if (copie && att?.base === copie.t) for (const a of att.actions) appliquer(copie, a);
    else localStorage.removeItem(CLE_ATTENTE);
    hors.copie = copie;
    afficherHors();
    planifierEnvoi(500);
    return true;
  }
  function afficherHors() {
    const c = hors.copie;
    ecran('table');
    etat.vue = null; etat.jeu = { campagne: c?.campagne || '', enSeance: false, hors: true }; noterPartie();
    etat.fiche = c?.fiche || null;
    etat.chat = c?.chat || [];
    etat.suivi = c?.suivi || null;
    etat.succes = c?.succes || etat.succes || null;
    noterPartie();
    if (c?.documents) recevoirDocuments(c.documents);
    majCarte(); majChat(); majFiche(); majInitiative(); majCampagne();
    $('#scene-nom').textContent = '';
    $('#tour').hidden = true;
    $('#sans-scene-titre').textContent = 'Entre deux séances';
    const date = c ? new Date(c.t).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '';
    $('#sans-scene-texte').textContent = c ? `Ta fiche et tes tableaux tels qu'ils étaient le ${date}${c.seance ? ` (fin de « ${c.seance} »)` : ''}. Ce que tu y changes part à ton MJ : il le reçoit à la prochaine séance.` : 'Ton MJ n\'a pas encore déposé ta copie : elle arrive à la fin de la prochaine séance.';
    for (const x of [$('#message'), $('#envoyer'), $('#au-mj')]) x.disabled = true;
    $('#message').placeholder = 'Le chat reprend à la prochaine séance';
    $('#tb-nouveau').hidden = true;
    if (c?.tableaux) recevoirTableaux(c.tableaux);
  }
  function proposer(a) {
    if (!PERMIS_HORS.has(a.type)) {
      message(a.type === 'jet' || a.type === 'macro' || a.type === 'chat' ? 'Hors séance : les dés et le chat reprennent à la prochaine séance.' : 'Hors séance : ça attendra la prochaine séance.');
      return;
    }
    const x = a.type === 'capacite' ? { ...a, lancer: false } : a;
    if (!hors.copie) { message('Pas encore de copie de ta fiche : attends la fin de la prochaine séance.', 'error'); return; }
    appliquer(hors.copie, x);
    const att = lireJson(CLE_ATTENTE);
    ecrireJson(CLE_ATTENTE, { base: hors.copie.t, actions: fusionner(att?.base === hors.copie.t ? att.actions : [], x) });
    ecrireJson(CLE_ENVOI, fusionner(lireJson(CLE_ENVOI) || [], x));
    if (a.type === 'capacite') message('Utilisation notée (sans jet hors séance).');
    if (!a.type.startsWith('tableau')) majFiche();
    planifierEnvoi();
  }
  // Les changements partent au coffre groupés (2 s après le dernier) ; sans réseau, ils attendent ici.
  function planifierEnvoi(delai = 2000) { clearTimeout(hors.minuterie); hors.minuterie = setTimeout(envoyerHors, delai); }
  async function envoyerHors() {
    const h = lireJson(CLE_HORS), lot = lireJson(CLE_ENVOI) || [];
    if (!hors.actif || !h || !lot.length) return;
    try {
      const corps = await chiffrer(h, JSON.stringify({ actions: lot }));
      if (corps.length > 30000) throw Object.assign(new Error('gros'), { garder: true });
      const r = await fetch(`${racineRelais()}/campagne/${encodeURIComponent(h.id)}/coffre/${encodeURIComponent(h.boite)}/proposition`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: corps });
      if (r.status === 413 || r.status === 429) throw Object.assign(new Error('plein'), { garder: true });
      if (!r.ok) throw new Error(String(r.status));
      // Partis : seuls restent ceux faits pendant l'envoi.
      const reste = (lireJson(CLE_ENVOI) || []).filter((x) => !lot.includes(x) && !lot.some((y) => JSON.stringify(y) === JSON.stringify(x)));
      ecrireJson(CLE_ENVOI, reste);
    } catch (err) {
      // Trop gros pour le coffre : ils partiront dès que la séance s'ouvre (la page s'en souvient).
      if (err.garder) message('Ces changements partiront à ton MJ dès la prochaine séance.');
      else planifierEnvoi(15000);
    }
  }
  // La séance est ouverte : les changements pas encore partis vont au MJ en direct.
  function sortirHors() {
    hors.actif = false;
    clearTimeout(hors.minuterie); clearTimeout(hors.retour);
    for (const x of [$('#message'), $('#envoyer'), $('#au-mj')]) x.disabled = false;
    $('#message').placeholder = 'Message, ou /r 1d20+3';
    $('#tb-nouveau').hidden = false;
    const reste = lireJson(CLE_ENVOI) || [];
    localStorage.removeItem(CLE_ENVOI);
    localStorage.removeItem(CLE_ATTENTE);
    for (const a of reste) envoyer(a);
  }
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});

  // Revenir tout seul si on a déjà un jeton.
  if (etat.jeton) rejoindre(etat.nom); else comptePret.finally(() => ecran('rejoindre'));
})();
