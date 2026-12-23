// La bibliothèque d'une campagne Völva, sans fenêtre (testée par verif/essais/volva-biblio.test.js) :
// les sortes d'éléments, les fiches, les notes (Markdown avec un petit en-tête), les tables aléatoires
// et leurs tirages, le rangement en dossiers, la recherche.
//
// Un élément de la bibliothèque, vu par l'interface : { cle, sorte, nom, dossier, tags, maj, ref }
//   cle    « fiches:<id> », « notes:<id> », « tables:<id> » ou « medias:<fichier> » (unique)
//   sorte  pj, pnj, monstre, objet, note, table, image, musique, video, document
//   dossier un chemin « Brumeval/La taverne » ('' = à la racine)
//   ref    l'objet lui-même (la fiche, la note, la table ou le média)

const Biblio = (() => {
  const SORTES = {
    pj: { libelle: 'Personnage joueur', court: 'PJ', icone: 'person', couleur: '#93c5fd', groupe: 'fiches' },
    pnj: { libelle: 'PNJ', court: 'PNJ', icone: 'account', couleur: '#86efac', groupe: 'fiches' },
    monstre: { libelle: 'Monstre', court: 'Monstre', icone: 'bug', couleur: '#fca5a5', groupe: 'fiches' },
    objet: { libelle: 'Objet', court: 'Objet', icone: 'package', couleur: '#fcd34d', groupe: 'fiches' },
    note: { libelle: 'Note', court: 'Note', icone: 'note', couleur: '#e2e4ea', groupe: 'notes' },
    table: { libelle: 'Table aléatoire', court: 'Table', icone: 'symbol-event', couleur: '#c4b5fd', groupe: 'tables' },
    image: { libelle: 'Image', court: 'Image', icone: 'file-media', couleur: '#f9a8d4', groupe: 'medias' },
    musique: { libelle: 'Musique', court: 'Musique', icone: 'unmute', couleur: '#67e8f9', groupe: 'medias' },
    video: { libelle: 'Vidéo', court: 'Vidéo', icone: 'device-camera-video', couleur: '#fda4af', groupe: 'medias' },
    document: { libelle: 'PDF', court: 'PDF', icone: 'file-pdf', couleur: '#fdba74', groupe: 'medias' },
  };
  // Les filtres de la bibliothèque, dans l'ordre des pastilles.
  const FILTRES = [
    ['tout', 'Tout', null],
    ['pj', 'PJ', ['pj']], ['pnj', 'PNJ', ['pnj']], ['monstre', 'Monstres', ['monstre']], ['objet', 'Objets', ['objet']],
    ['note', 'Notes', ['note']], ['table', 'Tables', ['table']],
    ['medias', 'Médias', ['image', 'musique', 'video', 'document']],
  ];
  const EXT_MEDIA = {
    image: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'avif'],
    musique: ['mp3', 'ogg', 'wav', 'flac', 'm4a', 'opus'],
    video: ['mp4', 'webm', 'mov', 'mkv'],
    document: ['pdf'],
  };
  const CARACS = [['for', 'FOR'], ['dex', 'DEX'], ['con', 'CON'], ['int', 'INT'], ['sag', 'SAG'], ['cha', 'CHA']];
  const VISIBILITES = [['mj', 'MJ seulement'], ['tous', 'Tout le monde']];

  // --- Petits outils ---
  const sansAccents = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const slug = (t) => sansAccents(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'element';
  // Un identifiant de fichier lisible et unique : « mere-ysolde-k3f9 ».
  // L'identifiant d'un nouvel élément : son nom en minuscules (« epee-longue »), puis « epee-longue-2 »…
  // C'est lui qu'on écrit dans un lien [[epee-longue]] (les anciens finissent par 4 lettres au hasard).
  function uid(nom, existants = new Set()) {
    const base = slug(nom);
    // Windows refuse ces noms de fichiers (con.json, nul.json…).
    if (!existants.has(base) && !/^(con|prn|aux|nul|com\d|lpt\d)$/.test(base)) return base;
    for (let i = 2; ; i++) if (!existants.has(`${base}-${i}`)) return `${base}-${i}`;
  }
  const mod = (v) => Math.floor((Number(v) - 10) / 2);
  const signe = (n) => (n >= 0 ? `+${n}` : `${n}`);
  const nombre = (v, defaut = 0) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Number(v) : defaut);
  const tags = (t) => (Array.isArray(t) ? t : String(t || '').split(',')).map((x) => String(x).trim()).filter(Boolean);
  const dossier = (d) => String(d || '').split('/').map((p) => p.trim()).filter(Boolean).join('/');

  // --- Fiches ---
  function ficheVide(sorte, nom = '', dans = '') {
    const f = { sorte, nom: nom || SORTES[sorte].libelle, dossier: dossier(dans), tags: [], resume: '', image: '', notes: '', visible: 'mj', maj: Date.now() };
    if (sorte !== 'objet') {
      Object.assign(f, { carac: { for: 10, dex: 10, con: 10, int: 10, sag: 10, cha: 10 }, pv: 10, pv_max: 10, ca: 10, vitesse: 9 });
      if (sorte === 'pj') Object.assign(f, { joueur: '', classe: '', niveau: 1 });
      if (sorte === 'pnj') Object.assign(f, { role: '' });
      if (sorte === 'monstre') Object.assign(f, { fp: '1/4', nombre: 1 });
    }
    return f;
  }
  const CAPACITES = [['sort', 'Sort'], ['aptitude', 'Aptitude'], ['pouvoir', 'Pouvoir'], ['autre', 'Autre']];
  function normFiche(f) {
    const sorte = SORTES[f.sorte] && SORTES[f.sorte].groupe === 'fiches' ? f.sorte : 'pnj';
    const base = ficheVide(sorte);
    const n = { ...base, ...f, sorte, nom: String(f.nom || base.nom), dossier: dossier(f.dossier), tags: tags(f.tags), visible: f.visible === 'tous' ? 'tous' : 'mj' };
    // Les caractéristiques : les six de base, plus celles que les règles de la campagne ajoutent.
    if (base.carac) {
      const autres = Object.keys((f.carac && typeof f.carac === 'object') ? f.carac : {}).filter((k) => /^[a-z0-9_]{1,40}$/.test(k));
      n.carac = Object.fromEntries([...new Set([...CARACS.map(([k]) => k), ...autres])].map((k) => [k, nombre(f.carac && f.carac[k], 10)]));
    }
    // Les champs du modèle de fiche de la campagne (Santé mentale, Destin…) : { cle: valeur }.
    n.valeurs = f.valeurs && typeof f.valeurs === 'object' && !Array.isArray(f.valeurs) ? { ...f.valeurs } : {};
    n.etats = Array.isArray(f.etats) ? f.etats.map(String).slice(0, 30) : [];
    for (const k of ['pv', 'pv_max', 'ca', 'vitesse', 'niveau', 'nombre']) if (k in base) n[k] = nombre(n[k], base[k]);
    if (n.styleJoueur !== undefined) n.styleJoueur = String(n.styleJoueur || '').slice(0, 40000);
    // Un objet : son prix, son poids, et son jet (dégâts…) qu'on lance depuis l'inventaire.
    if (sorte === 'objet') {
      n.prix = String(f.prix ?? '').slice(0, 40); n.poids = String(f.poids ?? '').slice(0, 20); n.jet = String(f.jet ?? '').slice(0, 200);
    } else {
      // L'inventaire : des lignes, reliées (ref) ou non à une fiche Objet de la bibliothèque.
      n.inventaire = (Array.isArray(f.inventaire) ? f.inventaire : []).filter((i) => i?.nom || i?.ref).slice(0, 200).map((i) => ({
        ref: String(i?.ref || '').slice(0, 90), nom: String(i?.nom || '').slice(0, 80), quantite: Math.max(0, nombre(i?.quantite, 1)), equipe: Boolean(i?.equipe), notes: String(i?.notes || '').slice(0, 300),
      }));
      n.or = nombre(f.or, 0);
      // Les sorts, aptitudes, pouvoirs : un jet, des utilisations qui se rechargent au repos.
      n.capacites = (Array.isArray(f.capacites) ? f.capacites : []).filter((c) => c?.nom || c?.ref).slice(0, 200).map((c) => ({
        ref: String(c?.ref || '').slice(0, 90), nom: String(c?.nom || '').slice(0, 80), sorte: CAPACITES.some(([k]) => k === c?.sorte) ? c.sorte : 'aptitude',
        jet: String(c?.jet || '').slice(0, 200), max: Math.max(0, nombre(c?.max, 0)), restant: Math.max(0, nombre(c?.restant ?? c?.max, 0)),
        recharge: ['court', 'long', ''].includes(c?.recharge) ? c.recharge : 'long', notes: String(c?.notes || '').slice(0, 300),
      })).map((c) => (c.max ? { ...c, restant: Math.min(c.restant, c.max) } : c));
      // Les montées de niveau : { niveau, date, pv, note }.
      n.progression = (Array.isArray(f.progression) ? f.progression : []).slice(-40).map((x) => ({ niveau: nombre(x?.niveau, 1), date: String(x?.date || '').slice(0, 30), pv: nombre(x?.pv, 0), note: String(x?.note || '').slice(0, 300) }));
    }
    n.maj = nombre(f.maj, 0);
    return n;
  }
  // La petite ligne sous le nom, sur la carte de la bibliothèque.
  function ligneFiche(f) {
    if (f.resume) return f.resume;
    if (f.sorte === 'objet') return '';
    const bouts = [];
    if (f.sorte === 'pj') bouts.push([f.classe, f.niveau ? `niv. ${f.niveau}` : ''].filter(Boolean).join(' '));
    if (f.sorte === 'pnj' && f.role) bouts.push(f.role);
    if (f.sorte === 'monstre') bouts.push(`FP ${f.fp}`);
    bouts.push(`CA ${f.ca}`, `PV ${f.pv_max}`);
    if (f.sorte === 'monstre' && f.nombre > 1) bouts.push(`×${f.nombre}`);
    return bouts.filter(Boolean).join(' · ');
  }

  // --- Notes : un fichier Markdown avec un en-tête ---
  //   ---
  //   nom: Secrets du village
  //   dossier: Brumeval
  //   tags: secret, prêtresse
  //   visible: mj
  //   maj: 1766480000000
  //   ---
  //   Le texte…
  function lireNote(id, brut) {
    const t = String(brut || '').replace(/\r\n/g, '\n');
    const m = t.match(/^---\n([\s\S]*?)\n---\n?/);
    const entete = {};
    if (m) for (const l of m[1].split('\n')) { const i = l.indexOf(':'); if (i > 0) entete[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
    const o = /^([a-z0-9][a-z0-9_-]{0,79})@(\d+)$/i.exec(entete.origine || '');
    return { id, nom: entete.nom || id, dossier: dossier(entete.dossier), tags: tags(entete.tags), visible: entete.visible === 'tous' ? 'tous' : 'mj', maj: nombre(entete.maj, 0), ...(o ? { origine: { id: o[1], maj: Number(o[2]) } } : {}), texte: m ? t.slice(m[0].length) : t };
  }
  const uneLigne = (v) => String(v).replace(/[\r\n]+/g, ' ').trim();
  function ecrireNote(n) {
    return `---\n${n.origine?.id ? `origine: ${uneLigne(n.origine.id)}@${Math.round(nombre(n.origine.maj, 0))}\n` : ''}nom: ${uneLigne(n.nom)}\ndossier: ${dossier(n.dossier)}\ntags: ${tags(n.tags).map(uneLigne).join(', ')}\nvisible: ${n.visible === 'tous' ? 'tous' : 'mj'}\nmaj: ${nombre(n.maj, Date.now())}\n---\n${n.texte || ''}`;
  }

  // Un Markdown simple et sûr (le texte est échappé d'abord) : titres, gras, italique, listes, citations, liens.
  const echapper = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  // Un lien vers un élément : [[id]], [[Nom]] ou [[id|texte affiché]]. lien(ref, texte) rend le HTML
  // (ref et texte déjà échappés) ; sans lien, le texte s'affiche simplement souligné.
  const RE_LIEN = /\[\[([^\]|\n]{1,120})(?:\|([^\]\n]{1,120}))?\]\]/g;
  const lienSimple = (ref, texte) => `<span class="lien-interne">${texte || ref}</span>`;
  function enLigne(t, lien = lienSimple) {
    return echapper(t)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<em>$2</em>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(RE_LIEN, (_m, ref, texte) => lien(ref.trim(), (texte || '').trim()))
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>');
  }
  function markdown(texte, lien) {
    const lignes = String(texte || '').replace(/\r\n/g, '\n').split('\n');
    const out = [];
    let liste = null;
    const fermer = () => { if (liste) { out.push(`</${liste}>`); liste = null; } };
    for (const l of lignes) {
      let m;
      if ((m = l.match(/^(#{1,4})\s+(.*)$/))) { fermer(); out.push(`<h${m[1].length + 1}>${enLigne(m[2], lien)}</h${m[1].length + 1}>`); } else if ((m = l.match(/^\s*[-*]\s+(.*)$/))) { if (liste !== 'ul') { fermer(); out.push('<ul>'); liste = 'ul'; } out.push(`<li>${enLigne(m[1], lien)}</li>`); } else if ((m = l.match(/^\s*\d+[.)]\s+(.*)$/))) { if (liste !== 'ol') { fermer(); out.push('<ol>'); liste = 'ol'; } out.push(`<li>${enLigne(m[1], lien)}</li>`); } else if ((m = l.match(/^>\s?(.*)$/))) { fermer(); out.push(`<blockquote>${enLigne(m[1], lien)}</blockquote>`); } else if (!l.trim()) { fermer(); } else { fermer(); out.push(`<p>${enLigne(l, lien)}</p>`); }
    }
    fermer();
    return out.join('\n');
  }

  // --- Dés ---
  // « 2d6+3 », « 1d20 - 1 », « d8 », « 3 » → { total, detail }. alea() rend un nombre dans [0, 1[.
  function lancer(formule, alea = Math.random) {
    const f = String(formule).toLowerCase().replace(/\s+/g, '').replace(/^d/, '1d');
    if (!/^[+-]?(\d*d\d+|\d+)([+-](\d*d\d+|\d+))*$/.test(f)) return null;
    let total = 0;
    const detail = [];
    for (const [, s, terme] of f.matchAll(/([+-]?)(\d*d\d+|\d+)/g)) {
      const k = s === '-' ? -1 : 1;
      const m = terme.match(/^(\d*)d(\d+)$/);
      if (m) {
        const n = Math.min(100, Number(m[1] || 1)), faces = Math.max(1, Math.min(1000, Number(m[2])));
        const jets = Array.from({ length: n }, () => 1 + Math.floor(alea() * faces));
        total += k * jets.reduce((a, b) => a + b, 0);
        detail.push(`${s}[${jets.join(', ')}]`);
      } else {
        total += k * Number(terme);
        detail.push(`${s}${terme}`);
      }
    }
    return { total, detail: detail.join(' ').replace(/^\+/, '') };
  }

  // --- Tables aléatoires ---
  // { nom, dossier, tags, lignes: [{ texte, poids }] }. Une ligne peut contenir des dés entre accolades
  // (« {1d6} gobelins ») et le nom d'une autre table entre doubles crochets (« [[Butin]] ») : on la tire aussi.
  function normTable(t) {
    const lignes = (Array.isArray(t.lignes) ? t.lignes : []).map((l) => (typeof l === 'string' ? { texte: l, poids: 1 } : { texte: String(l.texte || ''), poids: Math.max(1, Math.round(nombre(l.poids, 1))) }));
    return { ...t, nom: String(t.nom || 'Table'), dossier: dossier(t.dossier), tags: tags(t.tags), visible: t.visible === 'tous' ? 'tous' : 'mj', lignes, maj: nombre(t.maj, 0) };
  }
  // Le dé qui correspond à la table : d6 pour 6 lignes de poids 1, sinon « 1-total ».
  function deTable(t) {
    const total = t.lignes.reduce((a, l) => a + l.poids, 0);
    return [2, 3, 4, 6, 8, 10, 12, 20, 100].includes(total) ? `d${total}` : total ? `1-${total}` : '';
  }
  // Les plages de chaque ligne (« 1-2 », « 3 »…), comme sur une table de livre.
  function plages(t) {
    let n = 0;
    return t.lignes.map((l) => { const de = n + 1; n += l.poids; return de === n ? `${de}` : `${de}-${n}`; });
  }
  function tirer(table, tables = [], alea = Math.random, profondeur = 0) {
    const t = normTable(table);
    const total = t.lignes.reduce((a, l) => a + l.poids, 0);
    if (!total) return { texte: '(table vide)', jet: null, ligne: -1 };
    const jet = 1 + Math.floor(alea() * total);
    let n = 0, i = 0;
    for (; i < t.lignes.length; i++) { n += t.lignes[i].poids; if (jet <= n) break; }
    let texte = t.lignes[i].texte.replace(/\{([^}]+)\}/g, (tout, f) => { const r = lancer(f, alea); return r ? String(r.total) : tout; });
    texte = texte.replace(/\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g, (tout, nom, affiche) => {
      const voulu = sansAccents(nom).toLowerCase().trim();
      const autre = tables.find((x) => x.id === nom.trim() || sansAccents(x.nom).toLowerCase() === voulu);
      if (!autre || profondeur >= 5 || autre === table) return (affiche || nom).trim();
      return tirer(autre, tables, alea, profondeur + 1).texte;
    });
    return { texte, jet, ligne: i };
  }

  // --- Médias ---
  function sorteMedia(fichier) {
    const ext = String(fichier).split('.').pop().toLowerCase();
    return Object.keys(EXT_MEDIA).find((s) => EXT_MEDIA[s].includes(ext)) || null;
  }
  const nomMedia = (m) => m.nom || String(m.fichier).replace(/\.[^.]+$/, '');
  function taille(o) {
    if (o < 1024) return `${o} o`;
    if (o < 1024 ** 2) return `${Math.round(o / 1024)} Ko`;
    if (o < 1024 ** 3) return `${(o / 1024 ** 2).toFixed(1).replace('.', ',')} Mo`;
    return `${(o / 1024 ** 3).toFixed(1).replace('.', ',')} Go`;
  }

  // --- Tout ensemble ---
  // camp : { fiches, notes, tables, medias } tels que l'interface les garde.
  // Petite ligne d'une note : sa première ligne de texte, sans le titre s'il répète le nom.
  function ligneNote(n) {
    const lignes = n.texte.split('\n').map((l) => l.replace(/[#*>`[\]]/g, '').replace(/^\s*[-+]\s+/, '').trim()).filter(Boolean);
    if (lignes[0] && sansAccents(lignes[0]).toLowerCase() === sansAccents(n.nom).toLowerCase()) lignes.shift();
    return (lignes[0] || '').slice(0, 90);
  }

  function elements(camp) {
    const out = [];
    for (const f of camp.fiches) out.push({ cle: `fiches:${f.id}`, sorte: f.sorte, nom: f.nom, dossier: f.dossier, tags: f.tags, maj: f.maj, ligne: ligneFiche(f), ref: f });
    for (const n of camp.notes) out.push({ cle: `notes:${n.id}`, sorte: 'note', nom: n.nom, dossier: n.dossier, tags: n.tags, maj: n.maj, ligne: ligneNote(n), ref: n });
    for (const t of camp.tables) out.push({ cle: `tables:${t.id}`, sorte: 'table', nom: t.nom, dossier: t.dossier, tags: t.tags, maj: t.maj, ligne: `${t.lignes.length} ligne${t.lignes.length > 1 ? 's' : ''}${deTable(t) ? ` · ${deTable(t)}` : ''}`, ref: t });
    for (const m of camp.medias) {
      const sorte = sorteMedia(m.fichier);
      if (sorte) out.push({ cle: `medias:${m.fichier}`, sorte, nom: nomMedia(m), dossier: dossier(m.dossier), tags: tags(m.tags), maj: m.maj || 0, ligne: taille(m.taille || 0), ref: m });
    }
    return out;
  }
  // Le texte d'un élément, au-delà de son nom : ce que la recherche fouille aussi.
  function texteDe(e) {
    const r = e.ref || {};
    if (e.cle.startsWith('fiches:')) {
      // L'inventaire et les capacités reliés à la bibliothèque comptent comme des liens (« Cité dans »).
      const lien = (x) => (x.ref ? `[[${x.ref}${x.nom ? `|${x.nom}` : ''}]]` : x.nom);
      return [r.resume, r.role, r.classe, r.joueur, r.notes, ...(r.etats || []), ...Object.values(r.valeurs || {}), ...(r.inventaire || []).map(lien), ...(r.capacites || []).map(lien)].filter((x) => x !== undefined && x !== null && x !== '').join('\n');
    }
    if (e.cle.startsWith('notes:')) return r.texte || '';
    if (e.cle.startsWith('tables:')) return (r.lignes || []).map((l) => l.texte).join('\n');
    return '';
  }
  const pli = (t) => sansAccents(String(t)).toLowerCase();
  // La recherche : des mots (tous doivent y être, dans le nom, les tags, le dossier ou le texte),
  // « #tag » pour un tag, « "deux mots" » pour une expression. Sans accents ni majuscules.
  function analyser(recherche) {
    const mots = [], tagsVoulus = [];
    for (const [, guillemets, mot] of String(recherche || '').matchAll(/"([^"]+)"|(\S+)/g)) {
      const m = pli(guillemets || mot);
      if (!guillemets && m.startsWith('#') && m.length > 1) tagsVoulus.push(m.slice(1)); else if (m) mots.push(m);
    }
    return { mots, tags: tagsVoulus };
  }
  // Le filtre (une pastille), le dossier choisi (ses sous-dossiers compris) et la recherche. Chaque
  // élément trouvé reçoit un score (le nom compte plus que le texte), pour trier les résultats.
  function filtrer(liste, { filtre = 'tout', dans = '', recherche = '' } = {}) {
    const sortes = (FILTRES.find(([id]) => id === filtre) || FILTRES[0])[2];
    const { mots, tags: voulus } = analyser(recherche);
    return liste.filter((e) => {
      if (sortes && !sortes.includes(e.sorte)) return false;
      if (dans && e.dossier !== dans && !e.dossier.startsWith(`${dans}/`)) return false;
      if (!mots.length && !voulus.length) return true;
      const tagsE = e.tags.map(pli);
      if (!voulus.every((t) => tagsE.some((x) => x.startsWith(t)))) return false;
      const nom = pli(e.nom);
      const autour = pli(`${e.tags.join(' ')} ${e.dossier} ${e.ligne || ''} ${SORTES[e.sorte].libelle} ${e.cle.slice(e.cle.indexOf(':') + 1)}`);
      let texte = null;
      let score = 0;
      for (const m of mots) {
        if (nom.includes(m)) score += nom.startsWith(m) ? 4 : 3;
        else if (autour.includes(m)) score += 2;
        else if ((texte ??= pli(texteDe(e))).includes(m)) score += 1;
        else return false;
      }
      e.score = score;
      return true;
    });
  }
  // Un bout du texte autour du premier mot trouvé ailleurs que dans le nom : [avant, trouvé, après].
  function extrait(e, recherche) {
    const { mots } = analyser(recherche);
    const nom = pli(e.nom);
    const brut = texteDe(e).replace(/\s+/g, ' ');
    const plie = pli(brut);
    for (const m of mots) {
      if (nom.includes(m)) continue;
      const i = plie.indexOf(m);
      if (i < 0) continue;
      const debut = Math.max(0, i - 40), fin = Math.min(brut.length, i + m.length + 60);
      return [(debut ? '…' : '') + brut.slice(debut, i), brut.slice(i, i + m.length), brut.slice(i + m.length, fin) + (fin < brut.length ? '…' : '')];
    }
    return null;
  }

  // --- Liens entre éléments ---
  // L'identifiant d'un élément : celui de son fichier (« epee-longue », ou le nom du fichier d'un média).
  const idDe = (e) => e.cle.slice(e.cle.indexOf(':') + 1);
  const deEchapper = (t) => String(t).replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
  // [[ref]] → l'élément : par sa clé (« fiches:epee-longue »), son identifiant, puis son nom.
  function resoudre(liste, ref) {
    const r = deEchapper(ref).trim();
    if (!r) return null;
    return liste.find((e) => e.cle === r) || liste.find((e) => idDe(e) === r)
      || liste.find((e) => pli(idDe(e)) === pli(r)) || liste.find((e) => pli(e.nom) === pli(r))
      || liste.find((e) => slug(idDe(e).replace(/-[a-z0-9]{4}$/, '')) === slug(r) || slug(e.nom) === slug(r)) || null;
  }
  // Les liens écrits dans un élément : [{ ref, texte }].
  const liensDans = (texte) => [...String(texte || '').matchAll(RE_LIEN)].map((m) => ({ ref: m[1].trim(), texte: (m[2] || '').trim() }));
  // Ceux qui mènent ailleurs (sans doublons) et ceux qui citent cet élément.
  function liensDe(liste, e) {
    const vus = new Map();
    for (const l of liensDans(texteDe(e))) { const c = resoudre(liste, l.ref); if (c && c.cle !== e.cle) vus.set(c.cle, c); }
    return [...vus.values()];
  }
  function citePar(liste, e) {
    return liste.filter((x) => x.cle !== e.cle && liensDans(texteDe(x)).some((l) => resoudre(liste, l.ref)?.cle === e.cle));
  }
  // Le rendu Markdown avec des liens qui marchent : un lien trouvé porte data-cle, les autres sont barrés.
  function lienVers(liste) {
    return (ref, texte) => {
      const c = resoudre(liste, ref);
      if (!c) return `<span class="lien-interne casse" title="Introuvable dans la bibliothèque">${texte || ref}</span>`;
      return `<a class="lien-interne" data-cle="${echapper(c.cle)}" title="${echapper(SORTES[c.sorte].libelle)} : ${echapper(c.nom)}">${texte || echapper(c.nom)}</a>`;
    };
  }

  // Tous les dossiers (ceux des éléments, plus ceux créés vides), parents compris, triés.
  function tousDossiers(liste, vides = []) {
    const s = new Set();
    for (const d of [...liste.map((e) => e.dossier), ...vides.map(dossier)]) {
      const parts = dossier(d).split('/').filter(Boolean);
      for (let i = 1; i <= parts.length; i++) s.add(parts.slice(0, i).join('/'));
    }
    return [...s].sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }));
  }
  // Ranger un élément ailleurs : le nouveau chemin d'un dossier déplacé (pour renommer un dossier).
  function deplacerChemin(chemin, de, vers) {
    if (chemin === de) return dossier(vers);
    if (chemin.startsWith(`${de}/`)) return dossier(`${vers}/${chemin.slice(de.length + 1)}`);
    return chemin;
  }
  const compter = (liste) => Object.fromEntries(FILTRES.map(([id, , sortes]) => [id, sortes ? liste.filter((e) => sortes.includes(e.sorte)).length : liste.length]));

  return {
    SORTES, FILTRES, CARACS, VISIBILITES, EXT_MEDIA,
    slug, uid, mod, signe, sansAccents, dossier, tags,
    ficheVide, normFiche, ligneFiche, CAPACITES,
    lireNote, ecrireNote, markdown, echapper, texteDe, analyser, extrait, idDe, resoudre, liensDans, liensDe, citePar, lienVers,
    lancer, normTable, deTable, plages, tirer,
    sorteMedia, nomMedia, taille,
    elements, filtrer, tousDossiers, deplacerChemin, compter,
  };
})();
