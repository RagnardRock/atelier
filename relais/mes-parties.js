// Völva 0.12 : la page « Mes parties » du relais (https://<relais>/). Le joueur s'y connecte et retrouve toutes
// ses campagnes. Ouvrir une partie = remettre son jeton dans ce navigateur, puis aller à son adresse.
// Les parties connues de ce navigateur (volva-jeton:<chemin>) rejoignent le compte à la connexion.
(() => {
  'use strict';
  const CLE_SESSION = 'volva-compte';
  const zone = document.getElementById('zone');
  const sous = document.getElementById('sous');
  const btnSortir = document.getElementById('btn-deconnexion');
  let etat = { compte: null, mail: false };

  const el = (tag, props = {}, ...enfants) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) { if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (k === 'dataset') Object.assign(n.dataset, v); else n[k] = v; }
    for (const e of enfants) if (e !== null && e !== undefined && e !== false && e !== '') n.append(e);
    return n;
  };
  const session = () => { try { return JSON.parse(localStorage.getItem(CLE_SESSION) || 'null'); } catch { return null; } };
  async function api(chemin, corps, methode = 'POST') {
    const s = session();
    const r = await fetch(`comptes/${chemin}`, { method: methode, headers: { 'Content-Type': 'application/json', ...(s?.session ? { Authorization: `Bearer ${s.session}` } : {}) }, body: methode === 'GET' ? undefined : JSON.stringify(corps || {}) }).catch(() => null);
    if (!r) throw new Error('Pas de connexion au relais.');
    const texte = await r.text();
    let d = null;
    try { d = JSON.parse(texte); } catch { /* un message */ }
    if (r.status === 401 && chemin === 'moi') { localStorage.removeItem(CLE_SESSION); }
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
  function ouvrir(p) {
    localStorage.setItem(`volva-jeton:${p.chemin}`, p.jeton);
    if (p.joueur) localStorage.setItem('volva-nom', p.joueur);
    location.href = p.chemin;
  }
  const quand = (t) => (t ? new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '');

  // --- Pas connecté : connexion, création, mot de passe oublié ---
  function ecranConnexion(onglet = 'connexion', message = '') {
    btnSortir.hidden = true;
    sous.textContent = 'Völva · toutes tes campagnes au même endroit';
    const erreur = el('p', { className: 'erreur' }, message);
    const champ = (nom, props) => { const i = el('input', props); return [el('label', {}, nom, i), i]; };
    const formulaire = () => {
      if (onglet === 'creer') {
        const [lId, id] = champ('Identifiant', { autocomplete: 'username', required: true, maxLength: 32, pattern: '[a-z0-9][a-z0-9._\\-]{2,31}', placeholder: 'ex. karruk' });
        const [lMdp, mdp] = champ('Mot de passe (8 caractères au moins)', { type: 'password', autocomplete: 'new-password', required: true, minLength: 8 });
        const [lMail, email] = champ('E-mail (facultatif : pour retrouver ton mot de passe)', { type: 'email', autocomplete: 'email' });
        id.addEventListener('input', () => { id.value = id.value.toLowerCase(); });
        return el('form', { onsubmit: async (ev) => {
          ev.preventDefault();
          try { connecte(await api('creer', { id: id.value, mdp: mdp.value, email: email.value })); } catch (err) { erreur.textContent = err.message; }
        } }, lId, lMdp, lMail, el('div', { className: 'actions' }, el('button', { className: 'principal', type: 'submit' }, 'Créer mon compte')));
      }
      if (onglet === 'oubli') {
        const [lId, id] = champ('Identifiant ou e-mail', { autocomplete: 'username', required: true });
        return el('form', { onsubmit: async (ev) => {
          ev.preventDefault();
          try { await api('oubli', { id: id.value }); erreur.className = 'erreur ok'; erreur.textContent = 'Si ce compte a une adresse e-mail, un lien vient d\'y partir (valable une heure).'; } catch (err) { erreur.className = 'erreur'; erreur.textContent = err.message; }
        } }, el('p', { className: 'aide' }, 'Un lien pour choisir un nouveau mot de passe part à l\'adresse e-mail du compte. Tes parties sont gardées.'), lId, el('div', { className: 'actions' }, el('button', { className: 'principal', type: 'submit' }, 'Envoyer le lien'), el('button', { type: 'button', className: 'lien', onclick: () => ecranConnexion('connexion') }, 'Retour')));
      }
      const [lId, id] = champ('Identifiant ou e-mail', { autocomplete: 'username', required: true });
      const [lMdp, mdp] = champ('Mot de passe', { type: 'password', autocomplete: 'current-password', required: true });
      return el('form', { onsubmit: async (ev) => {
        ev.preventDefault();
        try { connecte(await api('connexion', { id: id.value, mdp: mdp.value })); } catch (err) { erreur.textContent = err.message; }
      } }, lId, lMdp, el('div', { className: 'actions' }, el('button', { className: 'principal', type: 'submit' }, 'Se connecter'),
        etat.mail ? el('button', { type: 'button', className: 'lien', onclick: () => ecranConnexion('oubli') }, 'Mot de passe oublié ?') : ''));
    };
    const onglets = onglet === 'oubli' ? '' : el('div', { className: 'onglets' },
      el('button', { className: onglet === 'connexion' ? 'on' : '', onclick: () => ecranConnexion('connexion') }, 'Se connecter'),
      el('button', { className: onglet === 'creer' ? 'on' : '', onclick: () => ecranConnexion('creer') }, 'Créer un compte'));
    const locales = partiesLocales();
    zone.replaceChildren(
      el('section', { className: 'plaque' }, el('h2', {}, onglet === 'oubli' ? 'Mot de passe oublié' : 'Ton compte'), onglets,
        onglet === 'creer' ? el('p', { className: 'aide' }, 'Un compte garde la liste de tes parties : tu les retrouves sur ton téléphone, ton PC, partout.') : '',
        formulaire(), erreur),
      locales.length ? el('section', { className: 'plaque' }, el('h2', {}, 'Sur cet appareil'), el('p', { className: 'aide' }, 'Elles rejoindront ton compte dès que tu te connectes.'), ...locales.map(ligne)) : '');
    zone.querySelector('input')?.focus();
  }
  // --- Le lien du mail : un nouveau mot de passe ---
  function ecranReinit(jeton) {
    const erreur = el('p', { className: 'erreur' });
    const mdp = el('input', { type: 'password', autocomplete: 'new-password', required: true, minLength: 8 });
    zone.replaceChildren(el('section', { className: 'plaque' }, el('h2', {}, 'Nouveau mot de passe'),
      el('form', { onsubmit: async (ev) => {
        ev.preventDefault();
        try { connecte(await api('reinit', { jeton, mdp: mdp.value })); } catch (err) { erreur.textContent = err.message; }
      } }, el('label', {}, 'Ton nouveau mot de passe (8 caractères au moins)', mdp), el('div', { className: 'actions' }, el('button', { className: 'principal', type: 'submit' }, 'Enregistrer'))), erreur));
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
  // --- Connecté : la liste ---
  function ligne(p) {
    return el('div', { className: 'partie' },
      el('span', { className: 'rune' }, (nomDe(p)[0] || 'ᚹ').toUpperCase()),
      el('span', { className: 'infos' }, el('b', {}, nomDe(p)),
        el('small', {}, [p.perso, p.joueur && p.joueur !== p.perso ? `joué par ${p.joueur}` : '', p.vu ? `depuis le ${quand(p.vu)}` : ''].filter(Boolean).join(' · ') || p.chemin)),
      p.local && etat.compte ? el('span', { className: 'local' }, 'cet appareil') : '',
      el('button', { className: 'principal', onclick: () => ouvrir(p) }, 'Ouvrir'),
      etat.compte && !p.local ? el('button', { title: 'Retirer de mon compte (le MJ, lui, ne t\'oublie pas)', onclick: async () => {
        if (!confirm(`Retirer « ${nomDe(p)} » de tes parties ?`)) return;
        try { etat.compte = (await api('parties', { oublier: p.chemin })).compte; ecranParties(); } catch (err) { alert(err.message); }
      } }, '✕') : '');
  }
  function ecranParties() {
    const c = etat.compte;
    btnSortir.hidden = false;
    sous.textContent = `Connecté : ${c.id}`;
    const parties = [...c.parties].sort((a, b) => (b.vu || 0) - (a.vu || 0));
    const erreur = el('p', { className: 'erreur' });
    const email = el('input', { type: 'email', value: c.email || '', autocomplete: 'email' });
    const actuel = el('input', { type: 'password', autocomplete: 'current-password' });
    const nouveau = el('input', { type: 'password', autocomplete: 'new-password', minLength: 8 });
    zone.replaceChildren(
      el('section', { className: 'plaque' }, el('h2', {}, `Tes parties (${parties.length})`),
        parties.length ? el('div', {}, ...parties.map(ligne)) : el('p', { className: 'vide' }, 'Aucune pour l\'instant. Ouvre le lien que ton MJ t\'a donné : la partie s\'ajoute ici toute seule.')),
      el('section', { className: 'plaque' }, el('details', {}, el('summary', {}, 'Réglages du compte'),
        el('div', { style: 'margin-top:12px' },
          el('label', {}, 'E-mail (pour un mot de passe oublié)', email),
          el('label', {}, 'Nouveau mot de passe (laisse vide pour le garder)', nouveau),
          el('label', {}, 'Mot de passe actuel (pour enregistrer)', actuel),
          el('div', { className: 'actions' },
            el('button', { className: 'principal', onclick: async () => {
              erreur.className = 'erreur';
              try {
                etat.compte = (await api('reglages', { mdp: actuel.value, email: email.value, ...(nouveau.value ? { nouveau: nouveau.value } : {}) })).compte;
                erreur.className = 'erreur ok'; erreur.textContent = 'Enregistré.'; actuel.value = ''; nouveau.value = '';
              } catch (err) { erreur.textContent = err.message; }
            } }, 'Enregistrer'),
            el('span', { style: 'flex:1' }),
            el('button', { className: 'danger', onclick: async () => {
              if (!actuel.value) { erreur.textContent = 'Écris ton mot de passe actuel pour supprimer le compte.'; return; }
              if (!confirm('Supprimer ton compte ? Tes parties restent ouvertes dans ce navigateur, et tes MJ ne t\'oublient pas.')) return;
              try { await api('supprimer', { mdp: actuel.value }); localStorage.removeItem(CLE_SESSION); etat.compte = null; ecranConnexion(); } catch (err) { erreur.textContent = err.message; }
            } }, 'Supprimer le compte')),
          erreur))));
  }
  btnSortir.addEventListener('click', async () => {
    try { await api('deconnexion'); } catch { /* déjà fermée */ }
    localStorage.removeItem(CLE_SESSION);
    etat.compte = null;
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
