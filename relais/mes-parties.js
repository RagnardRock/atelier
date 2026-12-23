// Völva 0.12 : la page « Mes parties » du relais (https://<relais>/). Le joueur s'y connecte et retrouve toutes
// ses campagnes. Ouvrir une partie = remettre son jeton dans ce navigateur, puis aller à son adresse.
// Les parties connues de ce navigateur (volva-jeton:<chemin>) rejoignent le compte à la connexion.
(() => {
  'use strict';
  const CLE_SESSION = 'volva-compte';
  const $ = (s) => document.querySelector(s);
  const zone = $('#zone');
  const etat = { compte: null, mail: false, filtre: '' };

  const el = (tag, props = {}, ...enfants) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) { if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (k === 'style') n.style.cssText = v; else n[k] = v; }
    for (const e of enfants) if (e !== null && e !== undefined && e !== false && e !== '') n.append(e);
    return n;
  };
  // De petites icônes, dessinées comme celles du hub.
  const TRACES = {
    jouer: '<path d="M5.5 3.5v9l7-4.5z"/>',
    croix: '<path d="M4 4l8 8M12 4l-8 8"/>',
    carte: '<path d="M2 4l4-1.5 4 1.5 4-1.5v9.5l-4 1.5-4-1.5-4 1.5zM6 2.5v9.5M10 4v9.5"/>',
    cle: '<circle cx="5.5" cy="10.5" r="2.5"/><path d="M7.3 8.7 13 3M11 5l1.5 1.5M9.5 6.5 11 8"/>',
  };
  const ico = (nom) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('class', 'i'); s.setAttribute('viewBox', '0 0 16 16'); s.innerHTML = TRACES[nom]; return s; };

  const session = () => { try { return JSON.parse(localStorage.getItem(CLE_SESSION) || 'null'); } catch { return null; } };
  async function api(chemin, corps, methode = 'POST') {
    const s = session();
    const r = await fetch(`comptes/${chemin}`, { method: methode, headers: { 'Content-Type': 'application/json', ...(s?.session ? { Authorization: `Bearer ${s.session}` } : {}) }, body: methode === 'GET' ? undefined : JSON.stringify(corps || {}) }).catch(() => null);
    if (!r) throw new Error('Pas de connexion au relais.');
    const texte = await r.text();
    let d = null;
    try { d = JSON.parse(texte); } catch { /* un message */ }
    if (r.status === 401 && chemin === 'moi') localStorage.removeItem(CLE_SESSION);
    if (!r.ok) throw Object.assign(new Error(d?.message || texte || `Erreur ${r.status}`), { statut: r.status });
    return d;
  }
  // Les parties gardées par ce navigateur (la page du joueur y note aussi le nom de la campagne).
  function partiesLocales() {
    const out = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k.startsWith('volva-jeton:')) continue;
      const chemin = k.slice('volva-jeton:'.length);
      const jeton = localStorage.getItem(k);
      if (!jeton || !/\/$/.test(chemin)) continue;
      let meta = {};
      try { meta = JSON.parse(localStorage.getItem(`volva-partie:${chemin}`) || '{}') || {}; } catch { /* rien */ }
      out.push({ chemin, jeton, campagne: meta.campagne || '', perso: meta.perso || '', joueur: meta.joueur || localStorage.getItem('volva-nom') || '', local: true });
    }
    return out;
  }
  const nomDe = (p) => p.campagne || p.chemin.replace(/^.*\/([^/]+)\/$/, '$1').replace(/-/g, ' ');
  const teinte = (t) => { let h = 0; for (const c of t) h = (h * 31 + c.charCodeAt(0)) % 360; return (h + 250) % 360; };
  function ouvrir(p) {
    localStorage.setItem(`volva-jeton:${p.chemin}`, p.jeton);
    if (p.joueur) localStorage.setItem('volva-nom', p.joueur);
    location.href = p.chemin;
  }
  const quand = (t) => {
    if (!t) return '';
    const j = Math.floor((Date.now() - t) / 86400e3);
    if (j < 1) return 'aujourd\'hui';
    if (j < 2) return 'hier';
    if (j < 30) return `il y a ${j} jours`;
    return `le ${new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}`;
  };

  function barre() {
    const c = etat.compte;
    $('#moi').hidden = !c;
    $('#recherche').hidden = !c || c.parties.length < 4;
    $('#sous-titre').textContent = 'Mes parties';
    if (c) { $('#moi-nom').textContent = c.id; $('#moi-initiale').textContent = c.id[0].toUpperCase(); }
    if (!c) $('#reglages')?.remove();
  }

  // --- Pas connecté : connexion, création, mot de passe oublié ---
  function ecranConnexion(onglet = 'connexion') {
    etat.compte = null;
    barre();
    const erreur = el('p', { className: 'erreur' });
    const champ = (nom, props) => { const i = el('input', { className: 'champ', ...props }); return [el('label', {}, nom, i), i]; };
    let corps;
    if (onglet === 'creer') {
      const [lId, id] = champ('Identifiant', { autocomplete: 'username', required: true, maxLength: 32, pattern: '[a-z0-9][a-z0-9._\\-]{2,31}', placeholder: 'ex. karruk', title: '3 à 32 lettres minuscules, chiffres, point, tiret' });
      const [lMdp, mdp] = champ('Mot de passe (8 caractères au moins)', { type: 'password', autocomplete: 'new-password', required: true, minLength: 8 });
      const [lMail, email] = champ('E-mail (facultatif, pour un mot de passe oublié)', { type: 'email', autocomplete: 'email' });
      id.addEventListener('input', () => { id.value = id.value.toLowerCase(); });
      corps = el('form', { onsubmit: async (ev) => {
        ev.preventDefault();
        try { await connecte(await api('creer', { id: id.value, mdp: mdp.value, email: email.value })); } catch (err) { erreur.textContent = err.message; }
      } }, lId, lMdp, lMail, el('div', { className: 'actions' }, el('button', { className: 'button primary large', type: 'submit' }, 'Créer mon compte')));
    } else if (onglet === 'oubli') {
      const [lId, id] = champ('Identifiant ou e-mail', { autocomplete: 'username', required: true });
      corps = el('form', { onsubmit: async (ev) => {
        ev.preventDefault();
        try { await api('oubli', { id: id.value }); erreur.className = 'erreur ok'; erreur.textContent = 'Si ce compte a une adresse e-mail, un lien vient d\'y partir (valable une heure).'; } catch (err) { erreur.className = 'erreur'; erreur.textContent = err.message; }
      } }, el('h2', {}, 'Mot de passe oublié'), el('p', { className: 'aide' }, 'Un lien pour choisir un nouveau mot de passe part à l\'e-mail du compte. Tes parties sont gardées.'), lId,
      el('div', { className: 'actions' }, el('button', { className: 'button primary large', type: 'submit' }, 'Envoyer le lien'), el('button', { type: 'button', className: 'lien', onclick: () => ecranConnexion('connexion') }, 'Retour')));
    } else {
      const [lId, id] = champ('Identifiant ou e-mail', { autocomplete: 'username', required: true });
      const [lMdp, mdp] = champ('Mot de passe', { type: 'password', autocomplete: 'current-password', required: true });
      corps = el('form', { onsubmit: async (ev) => {
        ev.preventDefault();
        try { await connecte(await api('connexion', { id: id.value, mdp: mdp.value })); } catch (err) { erreur.textContent = err.message; }
      } }, lId, lMdp, el('div', { className: 'actions' }, el('button', { className: 'button primary large', type: 'submit' }, 'Se connecter'),
        etat.mail ? el('button', { type: 'button', className: 'lien', onclick: () => ecranConnexion('oubli') }, 'Mot de passe oublié ?') : ''));
    }
    const onglets = onglet === 'oubli' ? '' : el('div', { className: 'onglets' },
      el('button', { className: onglet === 'connexion' ? 'on' : '', onclick: () => ecranConnexion('connexion') }, 'Se connecter'),
      el('button', { className: onglet === 'creer' ? 'on' : '', onclick: () => ecranConnexion('creer') }, 'Créer un compte'));
    const locales = partiesLocales();
    zone.replaceChildren(el('section', { className: 'accueil' },
      el('img', { className: 'logo', src: $('#marque img').src, alt: '' }),
      el('h1', {}, 'Mes parties'),
      el('p', { className: 'sous' }, 'Toutes tes campagnes au même endroit, sur ton téléphone comme sur ton PC.'),
      el('div', { className: 'plaque formulaire' }, onglets, corps, erreur)),
    locales.length ? el('main', { style: 'padding-top:0' }, titreSection('Sur cet appareil', locales.length), el('p', { className: 'aide' }, 'Elles rejoindront ton compte dès que tu te connectes.'), grille(locales)) : '');
    zone.querySelector('input')?.focus();
  }
  // --- Le lien du mail : un nouveau mot de passe ---
  function ecranReinit(jeton) {
    barre();
    const erreur = el('p', { className: 'erreur' });
    const mdp = el('input', { className: 'champ', type: 'password', autocomplete: 'new-password', required: true, minLength: 8 });
    zone.replaceChildren(el('section', { className: 'accueil' }, el('img', { className: 'logo', src: $('#marque img').src, alt: '' }), el('h1', {}, 'Nouveau mot de passe'),
      el('p', { className: 'sous' }, 'Tes parties t\'attendent.'),
      el('form', { className: 'plaque formulaire', onsubmit: async (ev) => {
        ev.preventDefault();
        try { await connecte(await api('reinit', { jeton, mdp: mdp.value })); } catch (err) { erreur.textContent = err.message; }
      } }, el('label', {}, 'Ton nouveau mot de passe (8 caractères au moins)', mdp), el('div', { className: 'actions' }, el('button', { className: 'button primary large', type: 'submit' }, 'Enregistrer')), erreur)));
    mdp.focus();
  }
  async function connecte(r) {
    localStorage.setItem(CLE_SESSION, JSON.stringify({ session: r.session, id: r.compte.id }));
    etat.compte = r.compte;
    // Les parties de ce navigateur rejoignent le compte.
    const connues = new Set(r.compte.parties.map((p) => p.chemin));
    for (const p of partiesLocales()) if (!connues.has(p.chemin)) { try { etat.compte = (await api('parties', { ajouter: p })).compte; } catch { /* tant pis */ } }
    ecranParties();
  }

  // --- Connecté : les parties en cartes ---
  const titreSection = (texte, nb) => el('h2', { className: 'titre-section' }, texte, el('span', { className: 'nb' }, String(nb)));
  function carte(p) {
    const nom = nomDe(p);
    const vignette = el('div', { className: 'vignette' }, el('b', {}, (nom[0] || 'ᚹ').toUpperCase()), el('span', { className: 'jouer' }, ico('jouer')));
    vignette.style.setProperty('--t', teinte(nom));
    const qui = [p.perso, p.joueur && p.joueur !== p.perso ? `joué par ${p.joueur}` : ''].filter(Boolean).join(' · ');
    const c = el('div', { className: 'carte', tabIndex: 0, title: `Ouvrir ${nom}`, onclick: () => ouvrir(p), onkeydown: (ev) => { if (ev.key === 'Enter') ouvrir(p); } },
      vignette,
      el('span', { className: `carte-sorte${p.local ? ' local' : ''}` }, p.local ? 'Sur cet appareil' : 'Campagne'),
      el('span', { className: 'carte-nom' }, nom),
      el('span', { className: 'carte-ligne' }, qui || 'Pas encore de personnage'),
      el('span', { className: 'carte-ligne' }, p.vu ? `Ouverte ${quand(p.vu)}` : p.chemin));
    if (etat.compte && !p.local) {
      c.append(el('button', { className: 'icon-button retirer', title: 'Retirer de mes parties (le MJ, lui, ne t\'oublie pas)', onclick: async (ev) => {
        ev.stopPropagation();
        if (!confirm(`Retirer « ${nom} » de tes parties ?`)) return;
        try { etat.compte = (await api('parties', { oublier: p.chemin })).compte; ecranParties(); } catch (err) { alert(err.message); }
      } }, ico('croix')));
    }
    return c;
  }
  const grille = (liste) => el('div', { className: 'cartes' }, ...liste.map(carte));
  function ecranParties() {
    const c = etat.compte;
    barre();
    const f = etat.filtre.trim().toLowerCase();
    const parties = [...c.parties].sort((a, b) => (b.vu || 0) - (a.vu || 0))
      .filter((p) => !f || `${nomDe(p)} ${p.perso} ${p.joueur}`.toLowerCase().includes(f));
    zone.replaceChildren(el('main', {},
      el('div', { className: 'entete' }, el('h1', {}, 'Mes parties'), el('span', { className: 'espace' }), el('span', { className: 'compte' }, c.email ? '' : 'Ajoute un e-mail dans les réglages pour ne jamais perdre ton compte.')),
      titreSection(f ? 'Trouvées' : 'Tes campagnes', parties.length),
      parties.length ? grille(parties)
        : el('div', { className: 'plaque vide' }, ico('carte'), el('b', {}, f ? 'Aucune campagne ne correspond' : 'Pas encore de campagne'),
          f ? '' : el('span', {}, 'Ouvre le lien que ton MJ t\'a donné : la partie s\'ajoute ici toute seule.')),
      el('p', { className: 'pied' }, 'Völva · le MJ garde la main sur sa campagne : il t\'accepte une fois, ensuite tu reviens d\'ici.')));
  }
  // --- Réglages du compte : un panneau sous la barre ---
  function basculerReglages() {
    const ouvert = $('#reglages');
    $('#btn-reglages').classList.toggle('on', !ouvert);
    if (ouvert) { ouvert.remove(); return; }
    const c = etat.compte;
    const erreur = el('p', { className: 'erreur' });
    const email = el('input', { className: 'champ', type: 'email', value: c.email || '', autocomplete: 'email' });
    const nouveau = el('input', { className: 'champ', type: 'password', autocomplete: 'new-password', minLength: 8 });
    const actuel = el('input', { className: 'champ', type: 'password', autocomplete: 'current-password' });
    document.body.append(el('section', { id: 'reglages', className: 'plaque' },
      el('h2', {}, 'Réglages du compte', el('span', { className: 'espace' }), el('button', { className: 'icon-button', title: 'Fermer', onclick: basculerReglages }, ico('croix'))),
      el('label', {}, 'E-mail (pour un mot de passe oublié)', email),
      el('label', {}, 'Nouveau mot de passe (vide : il ne change pas)', nouveau),
      el('label', {}, 'Mot de passe actuel, pour enregistrer', actuel),
      el('div', { className: 'actions' },
        el('button', { className: 'button primary', onclick: async () => {
          erreur.className = 'erreur';
          try {
            etat.compte = (await api('reglages', { mdp: actuel.value, email: email.value, ...(nouveau.value ? { nouveau: nouveau.value } : {}) })).compte;
            erreur.className = 'erreur ok'; erreur.textContent = 'Enregistré.'; actuel.value = ''; nouveau.value = '';
            ecranParties();
          } catch (err) { erreur.textContent = err.message; }
        } }, 'Enregistrer')),
      erreur,
      el('hr'),
      el('button', { className: 'button danger', onclick: async () => {
        if (!actuel.value) { erreur.className = 'erreur'; erreur.textContent = 'Écris ton mot de passe actuel pour supprimer le compte.'; return; }
        if (!confirm('Supprimer ton compte ? Tes parties restent ouvertes dans ce navigateur, et tes MJ ne t\'oublient pas.')) return;
        try { await api('supprimer', { mdp: actuel.value }); localStorage.removeItem(CLE_SESSION); ecranConnexion(); } catch (err) { erreur.className = 'erreur'; erreur.textContent = err.message; }
      } }, 'Supprimer le compte')));
    email.focus();
  }
  $('#btn-reglages').addEventListener('click', basculerReglages);
  $('#filtre').addEventListener('input', (ev) => { etat.filtre = ev.target.value; ecranParties(); $('#filtre').focus(); });
  document.addEventListener('keydown', (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && (ev.key === 'k' || ev.key === 'f') && !$('#recherche').hidden) { ev.preventDefault(); $('#filtre').focus(); }
    if (ev.key === 'Escape') $('#reglages') && basculerReglages();
  });
  $('#btn-deconnexion').addEventListener('click', async () => {
    try { await api('deconnexion'); } catch { /* déjà fermée */ }
    localStorage.removeItem(CLE_SESSION);
    ecranConnexion();
  });

  (async () => {
    try { etat.mail = Boolean((await fetch('comptes/etat').then((r) => r.json())).mail); } catch { /* sans mail */ }
    const reinit = new URLSearchParams(location.search).get('reinit');
    if (reinit) { history.replaceState(null, '', location.pathname); ecranReinit(reinit); return; }
    if (session()?.session) {
      try { etat.compte = (await api('moi', null, 'GET')).compte; ecranParties(); return; } catch { /* session finie */ }
    }
    ecranConnexion();
  })();
})();
