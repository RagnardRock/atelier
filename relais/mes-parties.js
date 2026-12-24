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
    profil: '<circle cx="8" cy="5.5" r="2.8"/><path d="M2.8 14c.6-2.8 2.7-4.3 5.2-4.3s4.6 1.5 5.2 4.3"/>',
    appareils: '<rect x="1.5" y="3" width="9" height="7" rx="1"/><path d="M4 13h4M6 10v3"/><rect x="11.5" y="5.5" width="3.5" height="7.5" rx=".8"/>',
    corbeille: '<path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.8 6.5v5M9.2 6.5v5"/>',
    retour: '<path d="M10 3 5 8l5 5"/>',
    archive: '<rect x="2" y="3" width="12" height="3" rx=".6"/><path d="M3 6v7h10V6M6.5 8.5h3"/>',
    medaille: '<circle cx="8" cy="10" r="3.8"/><path d="M5.5 7.2 3.5 1.8h3L8 5.5l1.5-3.7h3l-2 5.4M8 8.3v3.4"/>',
    groupe: '<circle cx="5.5" cy="5.5" r="2.3"/><circle cx="11" cy="6" r="1.9"/><path d="M1.5 13c.4-2.4 2-3.7 4-3.7s3.6 1.3 4 3.7M10 9.4c1.9 0 3.5 1.1 4 3.6"/>',
    cloche: '<path d="M4 11V7a4 4 0 0 1 8 0v4l1.2 1.5H2.8zM6.5 14h3"/>',
    horloge: '<circle cx="8" cy="8" r="6"/><path d="M8 4.5V8l2.5 1.5"/>',
    mj: '<path d="M8 1.8 13.5 5v6L8 14.2 2.5 11V5z"/><path d="M8 1.8 5 9.5h6zM2.5 5 5 9.5 2.5 11M13.5 5 11 9.5l2.5 1.5M5 9.5 8 14.2l3-4.7"/>',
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
      out.push({ chemin, jeton, campagne: meta.campagne || '', perso: meta.perso || '', joueur: meta.joueur || localStorage.getItem('volva-nom') || '', couverture: meta.couverture || '', portrait: meta.portrait || '', local: true });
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

  function barre(vue = 'parties') {
    const c = etat.compte;
    $('#moi').hidden = !c;
    $('#recherche').hidden = !c || vue !== 'parties' || c.parties.length < 4;
    $('#sous-titre').textContent = vue === 'compte' ? 'Mon compte' : vue === 'bilan' ? 'Bilan de MJ' : vue === 'mj' ? 'Page du MJ' : 'Mes parties';
    $('#btn-compte').classList.toggle('on', vue === 'compte');
    if (c) { $('#moi-nom').textContent = c.id; remplirAvatar($('#moi-initiale'), c); }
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
      el('h1', { style: 'margin-bottom:22px' }, 'Mes parties'),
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
    for (const p of partiesLocales()) if (!connues.has(p.chemin)) { try { const { local, ...x } = p; etat.compte = (await api('parties', { ajouter: x, appareil: true })).compte; } catch { /* tant pis */ } }
    if (retourner()) return;
    if (location.hash) history.replaceState(null, '', location.pathname);
    ecranParties();
  }

  // Venu de la page d'une partie (« Se connecter avec Mes parties ») : on y retourne une fois connecté.
  function retourner() {
    const retour = new URLSearchParams(location.search).get('retour') || '';
    if (!/^\/[A-Za-z0-9._/-]*\/$/.test(retour) || retour.includes('//')) return false;
    location.href = retour;
    return true;
  }
  // Völva 0.12.7 : la prochaine séance (compte à rebours) et le sondage de dates, sur la carte de la partie.
  const jourDe = (t) => new Date(t).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
  const heureDe = (t) => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  function rebours(t, avecHeure) {
    const minuit = (x) => { const d = new Date(x); d.setHours(0, 0, 0, 0); return d.getTime(); };
    const j = Math.round((minuit(t) - minuit(Date.now())) / 86400e3);
    const h = avecHeure ? ` à ${heureDe(t)}` : '';
    if (avecHeure && t - Date.now() < 3600e3 && t > Date.now()) return `dans ${Math.max(1, Math.round((t - Date.now()) / 60e3))} min`;
    if (j <= 0) return `aujourd'hui${h}`;
    if (j === 1) return `demain${h}`;
    return j < 7 ? `${new Date(t).toLocaleDateString('fr-FR', { weekday: 'long' })}${h} · dans ${j} jours` : `${jourDe(t)}${h} · dans ${j} jours`;
  }
  function agendaCarte(p) {
    const a = p.agenda;
    if (!a) return '';
    const bloc = el('div', { className: 'agenda', onclick: (ev) => ev.stopPropagation() });
    if (a.prochaine) bloc.append(el('span', { className: `prochaine${a.prochaine - Date.now() < 86400e3 ? ' bientot' : ''}`, title: a.titre || '' }, ico('horloge'), rebours(a.prochaine, a.heure !== false)));
    if (a.dates?.length) {
      const oui = new Set(a.oui || []);
      const repondre = async (t) => {
        if (oui.has(t)) oui.delete(t); else oui.add(t);
        try { etat.compte = (await api('agenda', { chemin: p.chemin, oui: [...oui] })).compte; ecranParties(); } catch (err) { alert(err.message); }
      };
      bloc.append(el('span', { className: 'sondage-titre' }, a.oui ? 'Tes dispos' : 'Tes dispos ?'),
        el('div', { className: 'dispos' }, ...a.dates.map((t) => el('button', { className: `dispo${oui.has(t) ? ' on' : ''}`, title: oui.has(t) ? 'Je viens' : 'Je ne peux pas', onclick: () => repondre(t) },
          el('b', {}, jourDe(t)), el('small', {}, heureDe(t))))));
    }
    return bloc;
  }
  // --- Connecté : les parties en cartes ---
  const titreSection = (texte, nb) => el('h2', { className: 'titre-section' }, texte, el('span', { className: 'nb' }, String(nb)));
  function carte(p) {
    const nom = nomDe(p);
    const vignette = el('div', { className: `vignette${p.couverture ? ' image' : ''}` },
      p.couverture ? el('img', { className: 'couverture', src: p.couverture, alt: '' }) : el('b', {}, (nom[0] || 'ᚹ').toUpperCase()),
      p.direct ? el('span', { className: 'direct' }, el('i'), 'Table ouverte') : '',
      p.portrait ? el('img', { className: 'portrait', src: p.portrait, alt: '', title: p.perso }) : '',
      el('span', { className: 'jouer' }, ico('jouer')));
    vignette.style.setProperty('--t', teinte(nom));
    const qui = [p.perso, p.joueur && p.joueur !== p.perso ? `joué par ${p.joueur}` : ''].filter(Boolean).join(' · ');
    const c = el('div', { className: 'carte', tabIndex: 0, title: `Ouvrir ${nom}`, onclick: () => ouvrir(p), onkeydown: (ev) => { if (ev.key === 'Enter') ouvrir(p); } },
      vignette,
      el('span', { className: `carte-sorte${p.local ? ' local' : ''}` }, p.local ? 'Sur cet appareil' : 'Campagne'),
      el('span', { className: 'carte-nom' }, nom),
      el('span', { className: 'carte-ligne' }, qui || 'Pas encore de personnage'),
      el('span', { className: 'carte-ligne' }, [p.seances ? `${p.seances} séance${p.seances > 1 ? 's' : ''}` : '', p.vu ? `ouverte ${quand(p.vu)}` : ''].filter(Boolean).join(' · ').replace(/^o/, 'O') || p.chemin),
      p.mj && p.mj.id !== etat.compte?.id ? el('a', { className: 'carte-mj', href: `#mj/${encodeURIComponent(p.mj.id)}`, title: 'La page du MJ', onclick: (ev) => ev.stopPropagation() },
        p.mj.avatar ? el('img', { src: p.mj.avatar, alt: '' }) : el('span', { className: 'mini' }, p.mj.id[0].toUpperCase()), 'MJ ', el('b', {}, p.mj.id)) : '',
      agendaCarte(p));
    if (p.direct) c.classList.add('en-direct');
    if (etat.compte && !p.local) {
      c.append(el('button', { className: 'icon-button retirer', title: 'Retirer de mes parties (le MJ, lui, ne t\'oublie pas)', onclick: async (ev) => {
        ev.stopPropagation();
        if (!confirm(`Retirer « ${nom} » de tes parties ?`)) return;
        try { etat.compte = (await api('parties', { oublier: p.chemin })).compte; ecranParties(); } catch (err) { alert(err.message); }
      } }, ico('croix')));
    }
    return c;
  }
  // L'en-tête : la photo, un bonjour, et ce que le joueur a en cours.
  function accueil(c) {
    const photo = el('a', { className: 'pastille grande', href: '#compte', title: 'Mon compte' });
    remplirAvatar(photo, c);
    const h = new Date().getHours();
    const seances = c.parties.reduce((n, p) => n + (p.seances || 0), 0);
    const direct = c.parties.filter((p) => p.direct).length;
    const chiffre = (n, un, plusieurs) => el('span', { className: 'chiffre' }, el('b', {}, String(n)), ` ${n > 1 ? plusieurs : un}`);
    return el('section', { className: 'plaque bonjour' }, photo,
      el('div', { className: 'bonjour-texte' },
        el('h1', {}, `${h >= 5 && h < 18 ? 'Bonjour' : 'Bonsoir'}, ${c.id}`),
        el('div', { className: 'chiffres' }, chiffre(c.parties.length, 'partie', 'parties'), seances ? chiffre(seances, 'séance jouée', 'séances jouées') : '',
          direct ? el('span', { className: 'chiffre vert' }, el('i'), el('b', {}, String(direct)), ` table${direct > 1 ? 's' : ''} ouverte${direct > 1 ? 's' : ''}`) : '')),
      c.email ? '' : el('a', { className: 'compte', href: '#compte' }, 'Ajoute un e-mail pour ne pas perdre ton compte'));
  }
  // Völva 0.12.6 : côté MJ, les chiffres de ses campagnes (envoyés par Völva) et le bilan de l'année.
  const heures = (ms) => { const m = Math.round((ms || 0) / 60e3); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}`; };
  const fr = (n) => Number(n || 0).toLocaleString('fr-FR');
  function bandeauMj(c) {
    const l = c.statsMj || [];
    if (!c.mj || !l.length) return '';
    const somme = (k) => l.reduce((n, x) => n + (x[k] || 0), 0);
    const annee = new Date().getFullYear();
    const chiffre = (v, t) => el('span', { className: 'chiffre' }, el('b', {}, v), ` ${t}`);
    return el('section', { className: 'plaque bandeau-mj' }, ico('mj'),
      el('div', { className: 'chiffres' }, chiffre(heures(somme('prep')), 'de préparation'), chiffre(heures(somme('joue')), 'de jeu'),
        chiffre(fr(l.reduce((n, x) => n + x.seances.length, 0)), 'séances menées'), chiffre(String(l.length), `campagne${l.length > 1 ? 's' : ''}`)),
      el('a', { className: 'button primary', href: `#bilan/${annee}` }, `Bilan ${annee}`));
  }
  function bilanDe(l, annee) {
    const a = String(annee);
    const b = { prep: 0, joue: 0, des: 0, critiques: 0, seances: 0, longue: 0, mois: new Array(12).fill(0), jours: 0, record: null, campagnes: [] };
    for (const x of l) {
      let joue = 0, prep = 0;
      for (const [k, j] of Object.entries(x.jours || {})) {
        if (!k.startsWith(a)) continue;
        b.prep += j.prep; b.joue += j.joue; b.des += j.des; b.critiques += j.critiques; joue += j.joue; prep += j.prep;
        b.mois[Number(k.slice(5, 7)) - 1] += j.prep + j.joue;
        if (j.prep + j.joue > 0) b.jours += 1;
        if (!b.record || j.prep + j.joue > b.record.ms) b.record = { jour: k, ms: j.prep + j.joue };
      }
      const s = x.seances.filter((y) => new Date(y.debut).getFullYear() === Number(annee));
      b.seances += s.length;
      for (const y of s) b.longue = Math.max(b.longue, y.duree);
      if (joue + prep > 0) b.campagnes.push({ nom: x.nom || 'Sans nom', joue, prep, seances: s.length });
    }
    b.campagnes.sort((x, y) => y.joue + y.prep - (x.joue + x.prep));
    return b;
  }
  const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  function ecranBilan(annee) {
    const c = etat.compte;
    barre('bilan');
    const l = c.statsMj || [];
    const annees = [...new Set(l.flatMap((x) => Object.keys(x.jours || {}).map((k) => Number(k.slice(0, 4)))))].sort();
    if (!annees.includes(annee)) annees.push(annee);
    const b = bilanDe(l, annee);
    const max = Math.max(1, ...b.mois);
    const tuile = (classe, grand, petit, ...plus) => el('div', { className: `plaque tuile-bilan ${classe}` }, el('b', {}, grand), el('span', {}, petit), ...plus);
    const top = b.campagnes[0];
    const moisFort = b.mois.indexOf(Math.max(...b.mois));
    zone.replaceChildren(el('main', { className: 'bilan' },
      el('a', { className: 'retour', href: '#' }, ico('retour'), 'Mes parties'),
      el('div', { className: 'entete' }, el('h1', {}, `Ton année ${annee} de MJ`),
        annees.length > 1 ? el('div', { className: 'annees' }, ...annees.map((x) => el('a', { className: `puce${x === annee ? ' on' : ''}`, href: `#bilan/${x}` }, String(x)))) : ''),
      b.prep + b.joue === 0 ? el('div', { className: 'plaque vide' }, ico('mj'), el('b', {}, 'Rien encore cette année'))
        : el('div', { className: 'grille-bilan' },
          tuile('large prep', heures(b.prep), 'à préparer tes parties'),
          tuile('large jeu', heures(b.joue), 'autour de la table'),
          tuile('', fr(b.seances), `séance${b.seances > 1 ? 's' : ''} menée${b.seances > 1 ? 's' : ''}`),
          tuile('', fr(b.des), 'dés lancés à ta table'),
          tuile('', fr(b.critiques), `20 naturel${b.critiques > 1 ? 's' : ''}`),
          tuile('', fr(b.jours), `jour${b.jours > 1 ? 's' : ''} passés sur Völva`),
          b.longue ? tuile('', heures(b.longue), 'ta plus longue séance') : '',
          b.record ? tuile('', new Date(`${b.record.jour}T12:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }), `ton plus gros jour (${heures(b.record.ms)})`) : '',
          top ? tuile('large campagne', top.nom, `ta campagne de l'année : ${heures(top.joue)} de jeu, ${heures(top.prep)} de préparation`) : '',
          tuile('large mois', MOIS[moisFort], 'ton mois le plus chargé',
            el('div', { className: 'histogramme' }, ...b.mois.map((v, i) => el('div', { className: `barre-mois${i === moisFort ? ' fort' : ''}`, title: `${MOIS[i]} : ${heures(v)}` }, el('i', { style: `height:${Math.round((v / max) * 100)}%` }), el('small', {}, MOIS[i][0].toUpperCase())))))),
      b.campagnes.length > 1 ? el('div', { className: 'plaque liste-bilan' }, ...b.campagnes.map((x) => el('div', { className: 'ligne' },
        el('span', { className: 'texte' }, el('b', {}, x.nom), el('small', {}, `${x.seances} séance${x.seances > 1 ? 's' : ''}`)),
        el('span', {}, `${heures(x.joue)} de jeu · ${heures(x.prep)} de préparation`)))) : ''));
  }
  // Les tables qui s'ouvrent : la liste se met à jour toute seule.
  setInterval(async () => {
    if (!etat.compte || location.hash.startsWith('#compte') || location.hash.startsWith('#bilan') || location.hash.startsWith('#mj') || document.hidden) return;
    try {
      const avant = JSON.stringify(etat.compte.parties.map((p) => p.direct));
      etat.compte = (await api('moi', null, 'GET')).compte;
      if (JSON.stringify(etat.compte.parties.map((p) => p.direct)) !== avant && !document.activeElement?.matches('input')) ecranParties();
    } catch { /* plus tard */ }
  }, 30000);
  const grille = (liste) => el('div', { className: 'cartes' }, ...liste.map(carte));
  function ecranParties() {
    const c = etat.compte;
    barre('parties');
    const f = etat.filtre.trim().toLowerCase();
    const parties = [...c.parties].sort((a, b) => (b.direct - a.direct) || (b.vu || 0) - (a.vu || 0))
      .filter((p) => !f || `${nomDe(p)} ${p.perso} ${p.joueur}`.toLowerCase().includes(f));
    zone.replaceChildren(el('main', {},
      accueil(c),
      bandeauMj(c),
      titreSection(f ? 'Trouvées' : 'Tes campagnes', parties.length),
      parties.length ? grille(parties)
        : el('div', { className: 'plaque vide' }, ico('carte'), el('b', {}, f ? 'Aucune campagne ne correspond' : 'Pas encore de campagne'),
          f ? '' : el('span', {}, 'Ouvre le lien que ton MJ t\'a donné : la partie s\'ajoute ici toute seule.')),
      f ? '' : galerie(c.parties),
      f ? '' : succesDe(c.parties)));
  }
  // Völva 0.12.8 : le profil du joueur. Ses personnages de toutes ses campagnes, et ses succès.
  function galerie(parties) {
    const l = parties.filter((p) => p.perso);
    if (!l.length) return '';
    return el('div', {}, titreSection('Tes personnages', l.length),
      el('div', { className: 'galerie' }, ...l.map((p) => el('div', { className: 'perso', title: nomDe(p) },
        p.portrait ? el('img', { src: p.portrait, alt: '' }) : el('span', { className: 'initiale', style: `--t:${teinte(p.perso)}` }, p.perso[0].toUpperCase()),
        el('b', {}, p.perso), el('small', {}, nomDe(p))))));
  }
  // Les succès de chaque campagne : tous, ceux à débloquer grisés, et la complétion.
  function succesDe(parties) {
    const l = parties.filter((p) => p.succes?.length);
    if (!l.length) return '';
    const tous = l.flatMap((p) => p.succes);
    const faits = tous.filter((x) => x.obtenu).length;
    const barre = (n, total) => el('span', { className: 'completion' }, el('span', { className: 'jauge' }, el('i', { style: `width:${total ? Math.round((n / total) * 100) : 0}%` })), el('b', {}, `${n}/${total}`), ` · ${total ? Math.round((n / total) * 100) : 0} %`);
    return el('div', {}, el('div', { className: 'titre-succes' }, titreSection('Tes succès', faits), barre(faits, tous.length)),
      ...l.map((p) => {
        const s = [...p.succes].sort((a, b) => Number(Boolean(b.obtenu)) - Number(Boolean(a.obtenu)) || b.obtenu - a.obtenu);
        return el('div', { className: 'succes-campagne' },
          l.length > 1 ? el('div', { className: 'succes-tete' }, el('b', {}, nomDe(p)), barre(s.filter((x) => x.obtenu).length, s.length)) : '',
          el('div', { className: 'succes-profil' }, ...s.map((x) => el('div', { className: `plaque succes${x.obtenu ? '' : ' verrou'}`, title: x.obtenu ? `Le ${new Date(x.obtenu).toLocaleDateString('fr-FR')}` : 'À débloquer' },
            ico('medaille'), el('div', {}, el('b', {}, x.nom), el('small', {}, x.texte || nomDe(p)))))));
      }));
  }
  // La page d'un MJ, vue par ses joueurs : ses campagnes, leurs tables, ses chiffres.
  async function ecranMj(id) {
    barre('mj');
    let m;
    try { m = (await api(`mj?id=${encodeURIComponent(id)}`, null, 'GET')).mj; } catch (err) {
      zone.replaceChildren(el('main', {}, el('a', { className: 'retour', href: '#' }, ico('retour'), 'Mes parties'), el('div', { className: 'plaque vide' }, ico('mj'), el('b', {}, err.message))));
      return;
    }
    const photo = el('span', { className: 'pastille grande' });
    remplirAvatar(photo, m);
    const chiffre = (v, t) => el('span', { className: 'chiffre' }, el('b', {}, v), ` ${t}`);
    zone.replaceChildren(el('main', { className: 'page-mj' },
      el('a', { className: 'retour', href: '#' }, ico('retour'), 'Mes parties'),
      el('section', { className: 'plaque bonjour' }, photo, el('div', { className: 'bonjour-texte' },
        el('h1', {}, m.id, el('span', { className: 'badge-mj' }, 'MJ')),
        el('div', { className: 'chiffres' }, chiffre(String(m.campagnes.length), `campagne${m.campagnes.length > 1 ? 's' : ''}`),
          m.seances ? chiffre(fr(m.seances), `séance${m.seances > 1 ? 's' : ''} menée${m.seances > 1 ? 's' : ''}`) : '',
          m.joue ? chiffre(heures(m.joue), 'de jeu') : '', chiffre(String(m.joueurs), `joueur${m.joueurs > 1 ? 's' : ''}`),
          m.depuis ? el('span', { className: 'chiffre' }, `MJ depuis ${new Date(m.depuis).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}`) : ''))),
      titreSection('Ses campagnes', m.campagnes.length),
      el('div', { className: 'campagnes-mj' }, ...m.campagnes.map((x) => {
        const v = el('div', { className: `vignette${x.couverture ? ' image' : ''}` }, x.couverture ? el('img', { className: 'couverture', src: x.couverture, alt: '' }) : el('b', {}, (x.nom[0] || 'ᚹ').toUpperCase()),
          x.direct ? el('span', { className: 'direct' }, el('i'), 'Table ouverte') : '');
        v.style.setProperty('--t', teinte(x.nom || '?'));
        return el('section', { className: 'plaque campagne-mj' }, v,
          el('div', { className: 'campagne-mj-corps' },
            el('b', { className: 'carte-nom' }, x.nom || 'Campagne'),
            el('span', { className: 'carte-ligne' }, [x.seances ? `${x.seances} séance${x.seances > 1 ? 's' : ''}` : '', x.joue ? `${heures(x.joue)} de jeu` : '', x.prochaine ? `prochaine ${rebours(x.prochaine, true)}` : ''].filter(Boolean).join(' · ')),
            el('div', { className: 'table-mj' }, ...x.joueurs.map((j) => el('div', { className: 'joueur-mj', title: j.perso ? `${j.perso} (@${j.id})` : `@${j.id}` },
              j.portrait ? el('img', { src: j.portrait, alt: '' }) : j.avatar ? el('img', { src: j.avatar, alt: '' }) : el('span', { className: 'initiale', style: `--t:${teinte(j.id)}` }, j.id[0].toUpperCase()),
              el('small', {}, j.perso || j.id))))));
      }))));
  }
  // La photo de profil, ou l'initiale sur le dégradé de Völva.
  function remplirAvatar(n, c) {
    n.replaceChildren(c.avatar ? el('img', { src: c.avatar, alt: '' }) : c.id[0].toUpperCase());
    n.classList.toggle('photo', Boolean(c.avatar));
  }
  // Une image choisie → un carré de 128 px (le centre), en WebP léger.
  function reduire(fichier) {
    return new Promise((ok, ko) => {
      const img = new Image();
      img.onload = () => {
        const cote = Math.min(img.naturalWidth, img.naturalHeight);
        const cv = el('canvas', { width: 128, height: 128 });
        const g = cv.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, (img.naturalWidth - cote) / 2, (img.naturalHeight - cote) / 2, cote, cote, 0, 0, 128, 128);
        let url = cv.toDataURL('image/webp', 0.85);
        if (!url.startsWith('data:image/webp')) url = cv.toDataURL('image/jpeg', 0.85);
        ok(url);
      };
      img.onerror = () => ko(new Error('Cette image ne s\'ouvre pas.'));
      const lecteur = new FileReader();
      lecteur.onload = () => { img.src = lecteur.result; };
      lecteur.onerror = img.onerror;
      lecteur.readAsDataURL(fichier);
    });
  }
  // --- Mon compte : profil, mot de passe, appareils, parties retirées, suppression ---
  const depuis = quand;
  function bloc(icone, titre, aide, ...contenu) {
    return el('section', { className: `plaque bloc${icone === 'corbeille' ? ' danger' : ''}` }, el('h3', {}, ico(icone), titre), aide ? el('p', { className: 'aide' }, aide) : '', ...contenu);
  }
  function formulaire(champs, bouton, envoi) {
    const erreur = el('p', { className: 'erreur' });
    const f = el('form', { onsubmit: async (ev) => {
      ev.preventDefault();
      erreur.className = 'erreur'; erreur.textContent = '';
      try { await envoi(); erreur.className = 'erreur ok'; erreur.textContent = 'Enregistré.'; } catch (err) { erreur.textContent = err.message; }
    } }, ...champs, el('div', { className: 'actions' }, el('button', { className: `button ${bouton[1] || 'primary'}`, type: 'submit' }, bouton[0])), erreur);
    return f;
  }
  const champ = (nom, props) => { const i = el('input', { className: 'champ', ...props }); return [el('label', {}, nom, i), i]; };
  function ecranCompte() {
    const c = etat.compte;
    barre('compte');
    $('#reglages')?.remove();
    const maj = (r) => { etat.compte = r.compte; ecranCompte(); };

    const [lId, identifiant] = champ('Identifiant', { value: c.id, autocomplete: 'username', maxLength: 32, pattern: '[a-z0-9][a-z0-9._\\-]{2,31}' });
    identifiant.addEventListener('input', () => { identifiant.value = identifiant.value.toLowerCase(); });
    const [lMail, email] = champ('E-mail', { type: 'email', value: c.email || '', autocomplete: 'email', placeholder: 'pour un mot de passe oublié' });
    const [lMdp1, mdp1] = champ('Mot de passe actuel', { type: 'password', autocomplete: 'current-password', required: true });
    const photo = el('span', { className: 'pastille grande' });
    remplirAvatar(photo, c);
    const choix = el('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => {
      const f = choix.files[0];
      choix.value = '';
      if (!f) return;
      try { maj(await api('avatar', { avatar: await reduire(f) })); } catch (err) { alert(err.message); }
    } });
    const avatar = el('div', { className: 'avatar-choix' }, photo, el('div', { className: 'actions' },
      el('button', { type: 'button', className: 'button', onclick: () => choix.click() }, c.avatar ? 'Changer la photo' : 'Choisir une photo'),
      c.avatar ? el('button', { type: 'button', className: 'lien', onclick: async () => maj(await api('avatar', { avatar: '' })) }, 'Retirer') : ''), choix);
    const profil = formulaire([avatar, lId, lMail, lMdp1], ['Enregistrer'], async () => {
      const r = await api('reglages', { mdp: mdp1.value, identifiant: identifiant.value, email: email.value });
      localStorage.setItem(CLE_SESSION, JSON.stringify({ ...session(), id: r.compte.id }));
      etat.compte = r.compte; mdp1.value = ''; barre('compte');
    });

    const [lAct, actuel] = champ('Mot de passe actuel', { type: 'password', autocomplete: 'current-password', required: true });
    const [lNv, nouveau] = champ('Nouveau mot de passe (8 caractères au moins)', { type: 'password', autocomplete: 'new-password', required: true, minLength: 8 });
    const [lConf, confirmer] = champ('Encore une fois', { type: 'password', autocomplete: 'new-password', required: true, minLength: 8 });
    const motDePasse = formulaire([lAct, lNv, lConf], ['Changer le mot de passe'], async () => {
      if (nouveau.value !== confirmer.value) throw new Error('Les deux nouveaux mots de passe ne sont pas pareils.');
      etat.compte = (await api('reglages', { mdp: actuel.value, nouveau: nouveau.value })).compte;
      actuel.value = nouveau.value = confirmer.value = '';
      majAppareils();
    });

    const appareils = el('div');
    function majAppareils() {
      const s = etat.compte.sessions || [];
      appareils.replaceChildren(...s.map((x) => el('div', { className: 'ligne' },
        el('span', { className: 'texte' }, el('b', {}, x.appareil, x.actuelle ? el('span', { className: 'ici' }, 'cet appareil') : ''),
          el('small', {}, `Connecté ${depuis(x.cree)} · vu ${depuis(x.vu)}`)),
        x.actuelle ? '' : el('button', { className: 'button', onclick: async () => { maj(await api('sessions', { fermer: x.id })); } }, 'Déconnecter'))),
      s.length > 1 ? el('div', { className: 'actions', style: 'margin-top:10px' }, el('button', { className: 'button', onclick: async () => { maj(await api('sessions', { autres: true })); } }, 'Déconnecter tous les autres')) : '');
    }
    majAppareils();

    const retirees = c.oubliees || [];
    const listeRetirees = retirees.length ? el('div', {}, ...retirees.map((x) => el('div', { className: 'ligne' },
      el('span', { className: 'texte' }, el('b', {}, nomDe(x)), el('small', {}, [x.perso, x.joueur && x.joueur !== x.perso ? `joué par ${x.joueur}` : ''].filter(Boolean).join(' · ') || x.chemin)),
      el('button', { className: 'button', onclick: async () => { maj(await api('parties', { remettre: x.chemin })); } }, 'Remettre'),
      el('button', { className: 'icon-button', title: 'Oublier pour de bon', onclick: async () => { maj(await api('parties', { effacer: x.chemin })); } }, ico('croix')))))
      : el('p', { className: 'aide', style: 'margin:0' }, 'Aucune.');

    const [lSup, mdpSup] = champ('Mot de passe actuel', { type: 'password', autocomplete: 'current-password', required: true });
    const suppression = formulaire([lSup], ['Supprimer mon compte', 'danger'], async () => {
      if (!confirm('Supprimer ton compte pour de bon ?')) throw new Error('Rien n\'a été supprimé.');
      await api('supprimer', { mdp: mdpSup.value });
      localStorage.removeItem(CLE_SESSION);
      history.replaceState(null, '', location.pathname);
      ecranConnexion();
    });

    // Völva 0.12.7 : le mail de rappel la veille d'une séance.
    const rappels = el('label', { className: 'interrupteur' }, el('input', { type: 'checkbox', checked: c.rappels !== false, disabled: !c.email, onchange: async (ev) => {
      try { etat.compte = (await api('agenda', { rappels: ev.target.checked })).compte; } catch (err) { ev.target.checked = !ev.target.checked; alert(err.message); }
    } }), el('span', {}, 'Un mail la veille de chaque séance'));
    // Völva 0.12.9 : « La table est ouverte » en notification, sur cet appareil.
    const notifications = el('div');
    async function majNotifications() {
      const sait = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
      const ios = /iPhone|iPad/.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches;
      if (!sait) { notifications.replaceChildren(el('p', { className: 'aide', style: 'margin:0' }, ios ? 'Sur iPhone : Partager › Sur l\'écran d\'accueil, puis ouvre Völva depuis l\'écran d\'accueil.' : 'Ce navigateur ne reçoit pas de notifications.')); return; }
      const reg = await navigator.serviceWorker.register('comptes/sw.js').catch(() => null);
      const ab = reg ? await reg.pushManager.getSubscription().catch(() => null) : null;
      const ici = ab && (etat.compte.notifications || []).some((x) => x.endpoint === ab.endpoint);
      const autres = (etat.compte.notifications || []).filter((x) => !ab || x.endpoint !== ab.endpoint);
      const bouton = (texte, f, classe = '') => el('button', { className: `button ${classe}`, onclick: () => f().catch((err) => alert(err.message)) }, texte);
      notifications.replaceChildren(
        el('div', { className: 'ligne' }, el('span', { className: 'texte' }, el('b', {}, 'La table est ouverte'), el('small', {}, ici ? 'Activé sur cet appareil' : Notification.permission === 'denied' ? 'Bloqué par ce navigateur' : 'Pas sur cet appareil')),
          ici ? bouton('Essayer', async () => { await api('push', { essai: true }); }) : '',
          ici ? bouton('Couper', async () => { await ab.unsubscribe(); etat.compte = (await api('push', { desabonner: ab.endpoint })).compte; majNotifications(); })
            : bouton('Activer', async () => {
              if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications refusées par le navigateur.');
              const { cle } = await api('push-cle', null, 'GET');
              const brut = Uint8Array.from(atob(cle.replace(/-/g, '+').replace(/_/g, '/')), (x) => x.charCodeAt(0));
              const n = await (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: brut });
              const j = n.toJSON();
              etat.compte = (await api('push', { abonner: { endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth } })).compte;
              majNotifications();
            }, 'primary')),
        ...autres.map((x) => el('div', { className: 'ligne' }, el('span', { className: 'texte' }, el('b', {}, x.appareil || 'Appareil'), el('small', {}, `Activé ${depuis(x.cree)}`)),
          bouton('Couper', async () => { etat.compte = (await api('push', { desabonner: x.endpoint })).compte; majNotifications(); }))));
    }
    majNotifications().catch(() => {});
    // Völva 0.12.5 : l'administrateur du relais choisit les comptes MJ, et coupe un MJ.
    const mjs = el('div');
    async function majMjs(corps = {}) {
      const l = (await api('admin', corps)).comptes;
      mjs.replaceChildren(...l.map((x) => el('div', { className: 'ligne' },
        el('span', { className: 'texte' }, el('b', {}, x.id, x.admin ? el('span', { className: 'ici' }, 'admin') : x.coupe ? el('span', { className: 'ici coupe' }, 'coupé') : ''),
          el('small', {}, [x.campagnes.length ? x.campagnes.map((k) => k.nom || '?').join(', ') : '', `vu ${depuis(x.vu)}`].filter(Boolean).join(' · '))),
        ...boutonsMj(x))));
    }
    function boutonsMj(x) {
      const b = (texte, corps, classe = '') => el('button', { className: `button ${classe}`, onclick: () => {
        if (corps.coupe && !confirm(`Couper ${x.id} ? Ses tables se ferment tout de suite.`)) return;
        majMjs({ id: x.id, ...corps }).catch((err) => alert(err.message));
      } }, texte);
      if (x.admin) return [];
      if (x.coupe) return [b('Rétablir', { coupe: false })];
      return [b('Couper', { coupe: true }, 'danger')];
    }
    if (c.admin) majMjs().catch(() => {});

    zone.replaceChildren(el('main', {},
      el('a', { className: 'retour', href: '#' }, ico('retour'), 'Mes parties'),
      el('div', { className: 'entete' }, el('h1', {}, 'Mon compte')),
      el('div', { className: 'infos-compte' },
        el('span', {}, 'Identifiant ', el('b', {}, c.id)),
        c.admin ? el('span', {}, el('b', {}, 'Administrateur'), ' du relais') : '',
        el('span', {}, 'Créé ', el('b', {}, depuis(c.cree))),
        el('span', {}, el('b', {}, String(c.parties.length)), ` partie${c.parties.length > 1 ? 's' : ''}`)),
      el('div', { className: 'compte-grille' },
        bloc('profil', 'Profil', '', profil),
        bloc('cle', 'Mot de passe', '', motDePasse),
        bloc('appareils', 'Appareils connectés', '', appareils),
        bloc('cloche', 'Notifications', '', notifications),
        c.mail ? bloc('horloge', 'Rappels', c.email ? '' : 'Ajoute un e-mail pour les recevoir.', rappels) : '',
        bloc('archive', 'Parties retirées', '', listeRetirees),
        c.admin ? bloc('mj', 'Comptes du relais', '', mjs) : '',
        bloc('corbeille', 'Supprimer le compte', '', suppression))));
  }
  function route() {
    if (!etat.compte) return;
    const bilan = location.hash.match(/^#bilan(?:\/(\d{4}))?$/);
    // Une notification touchée : on ouvre la partie (avec son jeton).
    const o = location.hash.match(/^#ouvrir=(.+)$/);
    if (o) {
      const chemin = decodeURIComponent(o[1]);
      const p = [...etat.compte.parties, ...partiesLocales()].find((x) => x.chemin === chemin);
      history.replaceState(null, '', location.pathname);
      if (p) { ouvrir(p); return; }
    }
    const mj = location.hash.match(/^#mj\/([a-z0-9._-]{3,32})$/);
    if (location.hash === '#compte') ecranCompte();
    else if (mj) ecranMj(mj[1]);
    else if (bilan && etat.compte.mj) ecranBilan(Number(bilan[1]) || new Date().getFullYear());
    else ecranParties();
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);
  $('#filtre').addEventListener('input', (ev) => { etat.filtre = ev.target.value; ecranParties(); $('#filtre').focus(); });
  document.addEventListener('keydown', (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && (ev.key === 'k' || ev.key === 'f') && !$('#recherche').hidden) { ev.preventDefault(); $('#filtre').focus(); }
    if (ev.key === 'Escape' && (location.hash === '#compte' || location.hash.startsWith('#bilan') || location.hash.startsWith('#mj'))) location.hash = '';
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
      try { etat.compte = (await api('moi', null, 'GET')).compte; if (!retourner()) route(); return; } catch { /* session finie */ }
    }
    ecranConnexion();
  })();
})();
