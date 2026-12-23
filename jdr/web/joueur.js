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
    const pv = el('div', { className: 'pv-joueur' },
      el('button', { className: 'icon-button', title: '−1 PV', onclick: () => envoyer({ type: 'fiche', champ: 'pv', valeur: (f.pv || 0) - 1 }) }, ico('remove')),
      el('div', {}, el('small', {}, 'PV'), el('b', {}, `${f.pv} / ${f.pv_max}`)),
      el('button', { className: 'icon-button', title: '+1 PV', onclick: () => envoyer({ type: 'fiche', champ: 'pv', valeur: Math.min(f.pv_max, (f.pv || 0) + 1) }) }, ico('add')));
    const champs = f.champs.map((c) => {
      let ctrl;
      if (c.type === 'calcul' || c.modif !== 'joueur') ctrl = el('b', {}, c.type === 'case' ? (Number(c.valeur) ? 'oui' : 'non') : `${Formules.joli(Number(c.valeur) || 0)}${c.max !== null ? ` / ${c.max}` : ''}`);
      else if (c.type === 'case') { ctrl = el('input', { type: 'checkbox', checked: Number(c.valeur) === 1 }); ctrl.addEventListener('change', () => envoyer({ type: 'fiche', champ: c.cle, valeur: ctrl.checked ? 1 : 0 })); }
      else if (c.type === 'texte') { ctrl = el('input', { type: 'text', value: c.valeur ?? '' }); ctrl.addEventListener('change', () => envoyer({ type: 'fiche', champ: c.cle, valeur: ctrl.value })); }
      else { ctrl = el('input', { type: 'number', value: Number(c.valeur) || 0 }); ctrl.addEventListener('change', () => envoyer({ type: 'fiche', champ: c.cle, valeur: Number(ctrl.value) })); if (c.max !== null) ctrl = el('span', { className: 'jauge' }, ctrl, el('span', {}, `/ ${c.max}`)); }
      return el('label', { className: `champ${c.type === 'case' && c.modif === 'joueur' ? ' case' : ''}` }, el('span', { className: 'champ-nom' }, c.nom), ctrl);
    });
    z.replaceChildren(
      el('div', { className: 'fiche-tete' }, f.image ? el('img', { src: urlMedia(f.image), alt: '' }) : el('span', { className: 'pastille grande' }, (f.nom || '?')[0]), el('div', {}, el('b', {}, f.nom), el('small', {}, [f.classe, f.classe ? `niv. ${f.niveau}` : ''].filter(Boolean).join(' ')))),
      pv,
      el('div', { className: 'mini-valeurs' }, el('span', {}, `CA ${f.ca}`), el('span', {}, `Vitesse ${f.vitesse} m`)),
      f.etats.length ? el('div', { className: 'puces' }, ...f.etats.map((e) => el('span', { className: 'puce on' }, e))) : '',
      el('div', { className: 'caracs' }, ...f.caracs.map((c) => el('button', { className: 'carac', title: `Test de ${c.nom}`, onclick: () => envoyer({ type: 'jet', nom: `Test de ${c.nom}`, formule: `1d20 + @mod_${c.cle}` }) }, el('span', {}, c.court), el('b', {}, String(c.valeur)), el('small', {}, c.mod === null || c.mod === undefined ? '' : (c.mod >= 0 ? `+${c.mod}` : String(c.mod)))))),
      f.macros.length ? el('div', { className: 'sous-titre' }, 'Mes actions') : '',
      el('div', { className: 'boutons-macros' }, ...f.macros.map((m) => el('button', { className: `button${m.perso ? ' primary' : ''}`, onclick: () => envoyer({ type: 'macro', id: m.id }) }, ico(m.icone), m.nom))),
      f.jets.length ? el('div', { className: 'sous-titre' }, 'Jets') : '',
      el('div', { className: 'boutons-macros' }, ...f.jets.map((j) => el('button', { className: 'button small', onclick: () => envoyer({ type: 'jet', nom: j.nom, formule: j.formule }) }, ico('symbol-event'), j.nom))),
      champs.length ? el('div', { className: 'sous-titre' }, 'Ma fiche') : '',
      ...champs,
      f.calculees.length ? el('details', { className: 'replie' }, el('summary', {}, 'Valeurs calculées'), el('div', { className: 'calculees' }, ...f.calculees.map((c) => el('div', { className: 'valeur' }, el('span', {}, c.nom), el('b', {}, Formules.joli(c.valeur)))))) : '',
      f.notes ? el('div', { className: 'notes-fiche' }, f.notes) : '');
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

  // Revenir tout seul si on a déjà un jeton.
  if (etat.jeton) rejoindre(etat.nom); else ecran('rejoindre');
})();
