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
    const r = await fetch('rejoindre', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nom, jeton: etat.jeton }) }).catch(() => null);
    if (!r) { statut('Hors ligne'); return 'reseau'; }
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
    on('bienvenue', () => { ecran('table'); statut('Connecté', true); });
    on('etat_jeu', (d) => { etat.jeu = d; majJeu(); });
    on('vue', (v) => { etat.vue = v; majCarte(); majInitiative(); });
    on('fiche', (f) => { etat.fiche = f; majFiche(); });
    on('chat', (d) => { etat.chat = d.entrees || []; majChat(); });
    on('chat+', (e) => { etat.chat.push(e); if (etat.chat.length > 300) etat.chat.shift(); ajouterChat(e); if (etat.onglet !== 'chat') $('[data-onglet=chat]').classList.add('nouveau'); });
    on('musique', (m) => { etat.musique = m; majMusique(); });
    on('document', (d) => montrerDocument(d));
    on('question', (q) => poser(q));
    on('ping', (p) => plateau?.ping(p.x, p.y, p.couleur));
    on('tableaux', (d) => recevoirTableaux(d));
    on('tableau_cree', (d) => { tb.sel = d.id; localStorage.setItem('volva-tableau', d.id); });
    on('erreur', (e) => message(e.texte, 'error'));
    on('fin', (d) => {
      flux?.close(); flux = null;
      if (d.raison === 'oublie') { localStorage.removeItem(CLE); etat.jeton = ''; ecran('rejoindre'); $('#msg-rejoindre').textContent = 'Le MJ t\'a retiré de la campagne.'; }
      else { statut('Séance fermée'); $('#sans-scene').hidden = false; $('#sans-scene-titre').textContent = 'Le MJ a fermé la table'; $('#sans-scene-texte').textContent = 'Reviens par le même lien à la prochaine séance.'; $('#outils').hidden = true; setTimeout(() => rejoindre(etat.nom), 15000); }
    });
  }
  async function envoyer(a) {
    const r = await fetch(`action?j=${encodeURIComponent(etat.jeton)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(a) }).catch(() => null);
    if (!r) message('Pas de connexion : réessaie dans un instant.', 'error');
    else if (r.status === 401) rejoindre(etat.nom);
  }

  // --- La carte ---
  let reglePrete = 0;
  function majCarte() {
    const v = etat.vue;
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
  function majFiche() {
    const z = $('#onglet-fiche');
    const f = etat.fiche;
    if (!f) { z.replaceChildren(etat.jeu?.creation ? creation(etat.jeu.creation) : el('p', { className: 'aide' }, 'Le MJ ne t\'a pas encore donné de fiche.')); return; }
    const hote = el('div', { className: 'fiche-hote' });
    const mise = f.mise || {};
    const agir = {
      jet: (nom, formule) => envoyer({ type: 'jet', nom: nom.slice(0, 80), formule: formule.slice(0, 200) }),
      macro: (nom) => { const m = f.macros.find((x) => x.nom.toLowerCase() === nom.toLowerCase() || x.id === nom); if (m) envoyer({ type: 'macro', id: m.id }); else message(`Pas d'action « ${nom} » sur ta fiche.`, 'error'); },
      champ: (cle, valeur) => envoyer({ type: 'fiche', champ: cle, valeur }),
    };
    FicheHtml.monter(hote, {
      html: mise.html, css: mise.css || undefined, cssJoueur: styleEssai ?? mise.cssJoueur, fiche: f, urlMedia, agir,
      blocs: FicheHtml.blocs(f, agir, urlMedia),
      feuilles: $$('link[rel=stylesheet]').map((l) => l.href),
    });
    z.replaceChildren(hote, mise.stylesJoueurs === false ? '' : el('div', { className: 'pied-fiche' }, el('button', { className: 'button small', onclick: monStyle }, ico('paintcan'), 'Mon style')));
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
  $('#des').append(...['d4', 'd6', 'd8', 'd10', 'd12', 'd20'].map((d) => el('button', { className: 'de', onclick: () => envoyer({ type: 'jet', nom: `1${d}`, formule: `1${d}`, mj: $('#au-mj').checked }) }, d)));

  // --- Initiative ---
  function majInitiative() {
    const i = etat.vue?.initiative;
    const z = $('#onglet-initiative');
    if (!i) { z.replaceChildren(el('p', { className: 'aide' }, 'Pas de combat en cours.')); return; }
    z.replaceChildren(el('div', { className: 'round' }, `Round ${i.round}`), el('div', { className: 'liste initiative' }, ...i.liste.map((x, n) => el('div', { className: `ligne${n === i.tour ? ' on' : ''}` }, el('span', { className: 'ligne-nom' }, x.nom), x.valeur !== null ? el('small', {}, String(x.valeur)) : ''))));
  }

  // --- Onglets ---
  for (const b of $$('.onglets [data-onglet]')) {
    b.addEventListener('click', () => {
      etat.onglet = b.dataset.onglet;
      b.classList.remove('nouveau');
      for (const x of $$('.onglets [data-onglet]')) x.classList.toggle('on', x === b);
      for (const o of ['fiche', 'chat', 'initiative']) $(`#onglet-${o}`).hidden = o !== etat.onglet;
      if (etat.onglet === 'chat') $('#chat').scrollTop = 1e9;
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
  $('#btn-son').addEventListener('click', (ev) => ouvrirMenu(ev.currentTarget, [
    { icone: etat.muet ? 'unmute' : 'mute', libelle: etat.muet ? 'Remettre le son' : 'Couper le son', faire: () => { etat.muet = !etat.muet; localStorage.setItem('volva-muet', etat.muet ? '1' : '0'); majMusique(); } },
    ...[1, 0.6, 0.3].map((v) => ({ icone: 'unmute', coche: etat.volume === v, libelle: `Volume ${Math.round(v * 100)} %`, faire: () => { etat.volume = v; localStorage.setItem('volva-volume', String(v)); majMusique(); } })),
  ]));

  // --- Document montré par le MJ ---
  function montrerDocument(d) {
    $('#document').hidden = !d;
    if (!d) { $('#document-corps').replaceChildren(); return; }
    $('#document-nom').textContent = d.nom;
    const url = urlMedia(d.fichier);
    $('#document-corps').replaceChildren(d.sorte === 'video' ? el('video', { src: url, controls: true, autoplay: true }) : d.sorte === 'document' ? el('iframe', { src: url, title: d.nom }) : el('img', { src: url, alt: d.nom }));
  }
  $('#document-fermer').addEventListener('click', () => { $('#document').hidden = true; });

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

  // Revenir tout seul si on a déjà un jeton.
  if (etat.jeton) rejoindre(etat.nom); else ecran('rejoindre');
})();
