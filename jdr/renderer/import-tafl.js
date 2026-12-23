// Völva : importer depuis Tafl (et donc Saga, qui joue les mêmes dossiers de jeu) : les cartes, dessinées
// avec leurs tuiles (murs aux cases bloquées, pièces), et les fiches du pack JDR : monstres (avec une
// macro par attaque), personnages, objets, sorts (une note chacun) et groupes de rencontres (une note
// avec des liens [[id]] vers les monstres).
// Besoin de : base.js, biblio.js, carte.js, macros.js, dialogues, et App (app.js).

const ImportTafl = (() => {
  const B = Biblio;
  const DEGATS = { perforant: 'perforants', tranchant: 'tranchants', contondant: 'contondants' };
  const CARAC = { for: 'FOR', dex: 'DEX', con: 'CON', int: 'INT', sag: 'SAG', cha: 'CHA' };
  const signe = (n) => (Number(n) >= 0 ? `+${Number(n)}` : String(n));
  const texte = (v) => String(v ?? '').trim();

  // --- Ce qu'on peut prendre ---
  function elementsDe(jeu) {
    const out = [];
    for (const c of jeu.cartes) out.push({ cle: `carte:${c.id || c.nom}`, sorte: 'carte', nom: texte(c.nom || c.id || 'Carte'), ligne: `${c.largeur} × ${c.hauteur} cases${c.interieur ? ' · intérieur' : ''}`, ref: c });
    const d = jeu.donnees;
    for (const m of d.monstres_jdr || []) out.push({ cle: `monstre:${m.id}`, sorte: 'monstre', nom: texte(m.nom || m.id), ligne: `FP ${m.fp ?? '?'}${m.type ? ` · ${m.type}` : ''}`, ref: m });
    for (const p of d.personnages || []) out.push({ cle: `perso:${p.id}`, sorte: p.jdr ? 'pj' : 'pnj', nom: texte(p.nom || p.id), ligne: p.jdr ? `${p.jdr.classe || ''} niv. ${p.jdr.niveau || 1}` : texte(p.description).slice(0, 60), ref: p });
    for (const o of d.objets || []) out.push({ cle: `objet:${o.id}`, sorte: 'objet', nom: texte(o.nom || o.id), ligne: texte(o.categorie), ref: o });
    for (const s of d.sorts || []) out.push({ cle: `sort:${s.id}`, sorte: 'sort', nom: texte(s.nom || s.id), ligne: `${s.niveau ? `Niveau ${s.niveau}` : 'Tour de magie'}${s.ecole ? ` · ${s.ecole}` : ''}`, ref: s });
    for (const g of d.groupes || []) out.push({ cle: `groupe:${g.id}`, sorte: 'groupe', nom: texte(g.nom || g.id), ligne: (g.monstres || []).map((x) => `${x.nombre}× ${x.monstre}`).join(', '), ref: g });
    return out;
  }
  const FILTRES = [['tout', 'Tout'], ['carte', 'Cartes'], ['monstre', 'Monstres'], ['perso', 'Personnages'], ['objet', 'Objets'], ['sort', 'Sorts'], ['groupe', 'Rencontres']];
  const ICONES = { carte: ['map', '#60a5fa'], monstre: ['bug', '#f87171'], pj: ['person', '#60a5fa'], pnj: ['account', '#4ade80'], objet: ['package', '#facc15'], sort: ['sparkle', '#c084fc'], groupe: ['organization', '#fb923c'] };
  const dansFiltre = (e, f) => f === 'tout' || (f === 'perso' ? ['pj', 'pnj'].includes(e.sorte) : e.sorte === f);

  // --- Les cartes : dessinées case par case avec les tuiles du jeu ---
  const chargerImage = (src) => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('Tuile illisible')); i.src = src; });
  async function dessinerCarte(jeu, c, tuilesImg) {
    const s = Number(c.tailleTuiles || jeu.tailleTuiles) || 16;
    const l = Math.max(1, Number(c.largeur) || 1), h = Math.max(1, Number(c.hauteur) || 1);
    // Des cases d'environ 64 px (32 px × 2, 16 px × 4), sans dépasser 8192 px de côté.
    let echelle = Math.max(1, Math.round(64 / s));
    while (echelle > 1 && Math.max(l, h) * s * echelle > 8192) echelle--;
    const cote = s * echelle;
    const toile = el('canvas', { width: Math.min(8192, l * cote), height: Math.min(8192, h * cote) });
    const g = toile.getContext('2d');
    g.imageSmoothingEnabled = false;
    if (typeof c.fond?.image === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(c.fond.image)) {
      g.drawImage(await chargerImage(c.fond.image), 0, 0, toile.width, toile.height);
    }
    for (const calque of Array.isArray(c.calques) ? c.calques : []) {
      if (calque.visible === false) continue;
      g.globalAlpha = Number(calque.opacite ?? 1);
      g.globalCompositeOperation = calque.fusion && calque.fusion !== 'normal' ? calque.fusion : 'source-over';
      const cases = calque.cases || [];
      for (let i = 0; i < l * h; i++) {
        const t = tuilesImg[cases[i]];
        if (t) g.drawImage(t, (i % l) * cote, Math.floor(i / l) * cote, cote, cote);
      }
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    return { toile, cote, l, h };
  }
  // Les murs : le bord entre une case bloquée et une case libre (pas les tuiles « transparentes »,
  // qui bloquent le pas mais pas la vue), fusionnés en longs segments.
  function murs(jeu, c, cote) {
    const l = c.largeur, h = c.hauteur;
    const col = c.collisions || [];
    const transparente = new Set((jeu.tuiles || []).map((t, i) => (t?.transparent ? i : -1)).filter((i) => i >= 0));
    const dessous = (c.calques || []).filter((k) => k.profondeur !== 'dessus');
    const bloque = (x, y) => {
      if (x < 0 || y < 0 || x >= l || y >= h) return false;
      const i = y * l + x;
      if (Number(col[i]) !== 2) return false;
      return !dessous.some((k) => transparente.has(k.cases?.[i]));
    };
    const out = [];
    const ajouter = (a, b) => out.push({ a, b });
    // Bords horizontaux (entre y-1 et y), puis verticaux (entre x-1 et x).
    for (let y = 0; y <= h; y++) {
      let debut = -1;
      for (let x = 0; x <= l; x++) {
        const bord = x < l && bloque(x, y - 1) !== bloque(x, y) && y > 0 && y < h;
        if (bord && debut < 0) debut = x;
        if (!bord && debut >= 0) { ajouter([debut * cote, y * cote], [x * cote, y * cote]); debut = -1; }
      }
    }
    for (let x = 0; x <= l; x++) {
      let debut = -1;
      for (let y = 0; y <= h; y++) {
        const bord = y < h && bloque(x - 1, y) !== bloque(x, y) && x > 0 && x < l;
        if (bord && debut < 0) debut = y;
        if (!bord && debut >= 0) { ajouter([x * cote, debut * cote], [x * cote, y * cote]); debut = -1; }
      }
    }
    return out;
  }
  const pieces = (c, cote) => (c.zones || []).filter((z) => z.piece).map((z) => {
    const [x, y, w, hh] = [z.x, z.y, z.largeur || 1, z.hauteur || 1].map(Number);
    return { nom: texte(z.nom) || 'Pièce', points: [[x * cote, y * cote], [(x + w) * cote, y * cote], [(x + w) * cote, (y + hh) * cote], [x * cote, (y + hh) * cote]] };
  });
  async function importerCarte(jeu, c, dossier, tuilesImg, avecMurs) {
    const { toile, cote } = await dessinerCarte(jeu, c, tuilesImg);
    const base64 = toile.toDataURL('image/png').split(',')[1];
    const m = await window.volva.ecrireImage(texte(c.nom || c.id || 'Carte'), base64);
    App.etat.camp.medias.push({ ...m, dossier: B.dossier(`${dossier}/Cartes`), tags: ['tafl'], visible: 'mj' });
    await App.ctx.sauverRangement();
    await App.ctx.nouvelObjet('cartes', Carte.normCarte({
      nom: texte(c.nom || c.id), image: m.fichier, largeur: toile.width, hauteur: toile.height, type: 'battlemap',
      grille: { taille: cote, metres: 1.5, visible: true },
      murs: avecMurs ? murs(jeu, c, cote) : [], pieces: pieces(c, cote),
    }));
  }

  // --- Les fiches ---
  function lignesMonstre(m) {
    const out = [];
    // Du texte simple : les notes d'une fiche se lisent telles quelles.
    const vide = (v) => v === undefined || v === null || v === '' || (typeof v === 'object' && !Object.keys(v).length);
    const ligne = (nom, v) => { if (!vide(v)) out.push(`${nom} : ${Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${k} ${signe(x)}`).join(', ') : v}`); };
    ligne('CA', m.ca_texte ? `${m.ca} (${m.ca_texte})` : m.ca);
    ligne('PV', m.pv_des ? `${m.pv} (${m.pv_des})` : m.pv);
    ligne('Sauvegardes', m.sauvegardes);
    ligne('Compétences', m.competences);
    ligne('Vulnérabilités', m.vulnerabilites_degats);
    ligne('Résistances', m.resistances_degats);
    ligne('Immunités', [...(m.immunites_degats || []), ...(m.immunites_etats || [])]);
    ligne('Sens', m.sens);
    ligne('Langues', m.langues);
    if (m.multiattaque) out.push(`Attaque multiple : ${m.multiattaque} attaques par tour.`);
    if (m.actions?.length) out.push('', 'Actions', ...m.actions.map((a) => `- ${a.nom} : ${descAction(a)}`));
    if (m.traits?.length) out.push('', 'Traits', ...m.traits.map((t) => `- ${t.nom} : ${t.description}`));
    if (m.description) out.push('', m.description);
    return out.join('\n');
  }
  function descAction(a) {
    const deg = a.degats ? `${a.degats} ${DEGATS[a.type_degats] || a.type_degats || ''}`.trim() : '';
    if (a.sauvegarde) return `sauvegarde de ${CARAC[a.sauvegarde.carac] || a.sauvegarde.carac} DD ${a.sauvegarde.dd}${deg ? `, ${deg}${a.sauvegarde.moitie ? ' (moitié si réussie)' : ''}` : ''}`;
    return `${a.attaque !== undefined ? `${signe(a.attaque)} pour toucher` : ''}${a.distance ? ' (distance)' : ''}${deg ? `, ${deg}` : ''}`.replace(/^, /, '');
  }
  // Une macro par attaque du monstre : le jet pour toucher (ou le DD), puis les dégâts.
  function macrosMonstre(m, ficheId) {
    return (m.actions || []).filter((a) => a.degats || a.attaque !== undefined || a.sauvegarde).map((a) => {
      const blocs = [];
      if (a.sauvegarde) blocs.push({ type: 'annonce', texte: `@nom : ${a.nom}, sauvegarde de ${CARAC[a.sauvegarde.carac] || a.sauvegarde.carac} DD ${a.sauvegarde.dd}.` });
      else if (a.attaque !== undefined) blocs.push({ type: 'jet', libelle: `${a.nom} : pour toucher`, formule: `1d20 ${Number(a.attaque) >= 0 ? '+' : '-'} ${Math.abs(Number(a.attaque))}`, variable: 'toucher' });
      if (a.degats) blocs.push({ type: 'jet', libelle: `Dégâts ${DEGATS[a.type_degats] || a.type_degats || ''}`.trim(), formule: String(a.degats).replace(/([+-])/g, ' $1 '), variable: 'degats' });
      return { ...Macros.norm({ nom: a.nom, icone: a.sauvegarde ? 'flame' : a.distance ? 'target' : 'symbol-event', fiche: ficheId, joueurs: false, blocs }) };
    });
  }
  function ficheMonstre(m, dossier) {
    return {
      ...B.ficheVide('monstre', texte(m.nom || m.id), `${dossier}/Bestiaire`),
      resume: [m.type, m.taille].filter(Boolean).join(', '), fp: String(m.fp ?? '1/4'), nombre: 1,
      carac: { ...B.ficheVide('monstre').carac, ...(m.carac || {}) },
      pv: Number(m.pv) || 1, pv_max: Number(m.pv) || 1, ca: Number(m.ca) || 10, vitesse: Number(m.vitesse) || 9,
      notes: lignesMonstre(m), tags: ['tafl', m.type ? String(m.type).split(' ')[0] : ''].filter(Boolean),
    };
  }
  function fichePerso(p, dossier) {
    const j = p.jdr;
    const f = B.ficheVide(j ? 'pj' : 'pnj', texte(p.nom || p.id), `${dossier}/Personnages`);
    f.resume = texte(p.description).slice(0, 140);
    f.tags = ['tafl'];
    if (j) {
      Object.assign(f, { classe: texte(j.classe), niveau: Number(j.niveau) || 1, carac: { ...f.carac, ...(j.carac || {}) } });
      const lignes = [j.origine ? `Origine : ${j.origine}` : '', j.competences?.length ? `Compétences : ${j.competences.join(', ')}` : '',
        j.equipement ? `Équipement : ${Object.values(j.equipement).filter(Boolean).map((x) => `[[${x}]]`).join(', ')}` : '',
        j.sorts?.length ? `Sorts : ${j.sorts.map((x) => `[[${x}]]`).join(', ')}` : ''].filter(Boolean);
      f.notes = [texte(p.description), ...lignes].filter(Boolean).join('\n');
    } else f.notes = texte(p.description);
    return f;
  }
  function ficheObjet(o, dossier) {
    const f = B.ficheVide('objet', texte(o.nom || o.id), `${dossier}/Objets`);
    const a = o.jdr?.arme, ar = o.jdr?.armure;
    const bouts = [];
    if (a) bouts.push(`${a.degats} ${DEGATS[a.type] || a.type || ''}`.trim(), ...(a.proprietes || []), a.polyvalente ? `polyvalente (${a.polyvalente})` : '', a.portee ? `portée ${a.portee}` : '');
    if (ar) bouts.push(`CA ${ar.ca}`, ar.force ? `FOR ${ar.force}` : '', ar.discretion ? 'désavantage en Discrétion' : '');
    if (o.prix) bouts.push(`${o.prix} po`);
    f.resume = bouts.filter(Boolean).join(', ');
    f.notes = texte(o.description);
    f.tags = ['tafl', o.categorie].filter(Boolean);
    return f;
  }
  function noteSort(s, dossier) {
    const t = [
      `*${s.niveau ? `Niveau ${s.niveau}` : 'Tour de magie'}${s.ecole ? `, ${s.ecole}` : ''}${s.rituel ? ' (rituel)' : ''}*`, '',
      `**Incantation** : ${texte(s.temps)}`, `**Portée** : ${texte(s.portee)}`, `**Composantes** : ${Array.isArray(s.composantes) ? s.composantes.join(', ') : texte(s.composantes)}`,
      `**Durée** : ${s.concentration ? 'concentration, ' : ''}${texte(s.duree)}`, s.classes?.length ? `**Classes** : ${s.classes.join(', ')}` : '', '', texte(s.description),
    ].filter((x, i, l) => x !== '' || l[i - 1] !== '').join('\n');
    return { nom: texte(s.nom || s.id), dossier: `${dossier}/Sorts`, tags: ['tafl', 'sort', ...(s.niveau ? [`niveau ${s.niveau}`] : ['tour de magie'])], texte: t };
  }

  // --- La fenêtre ---
  async function ouvrir() {
    const jeu = await window.volva.choisirTafl();
    if (!jeu) return;
    jeu.cartes = (jeu.cartes || []).filter((c) => Array.isArray(c.calques) && c.largeur && c.hauteur);
    jeu.donnees = jeu.donnees || {};
    const elements = elementsDe(jeu);
    if (!elements.length) { notify('Rien à importer dans ce jeu (ni carte, ni fiche du pack JDR).', 'warning'); return; }
    const choisis = new Set(elements.filter((e) => e.sorte === 'carte').map((e) => e.cle));
    let recherche = '', filtre = 'tout';
    const liste = el('div', { className: 'liste liste-mj' });
    const compte = el('span', { className: 'aide' });
    const ok = el('button', { className: 'button primary' }, ico('cloud-download'), 'Importer');
    const filtres = el('div', { className: 'puces' });
    const champ = el('input', { type: 'search', placeholder: 'Chercher' });
    const dossier = el('input', { type: 'text', value: `Tafl/${jeu.nom}` });
    const avecMurs = el('input', { type: 'checkbox', checked: true });
    const vus = () => B.filtrer(elements.filter((e) => dansFiltre(e, filtre)).map((e) => ({ ...e, dossier: '', tags: [], sorte: B.SORTES[e.sorte] ? e.sorte : 'note' })), { recherche }).map((x) => elements.find((e) => e.cle === x.cle));
    const maj = () => {
      const v = vus();
      filtres.replaceChildren(...FILTRES.map(([id, libelle]) => {
        const n = elements.filter((e) => dansFiltre(e, id)).length;
        return n || id === 'tout' ? el('button', { className: `puce${filtre === id ? ' on' : ''}`, onclick: () => { filtre = id; maj(); } }, libelle, el('small', {}, ` ${n}`)) : '';
      }));
      liste.replaceChildren(...v.slice(0, 400).map((e) => {
        const [icone, couleur] = ICONES[e.sorte];
        const b = el('input', { type: 'checkbox', checked: choisis.has(e.cle) });
        b.addEventListener('change', () => { if (b.checked) choisis.add(e.cle); else choisis.delete(e.cle); majCompte(); });
        return el('label', { className: 'ligne' }, b, el('i', { className: `codicon codicon-${icone}`, style: `color:${couleur}` }), el('span', { className: 'ligne-nom' }, e.nom), el('small', {}, e.ligne));
      }));
      if (!v.length) liste.append(el('p', { className: 'aide' }, 'Rien ne correspond.'));
    };
    const majCompte = () => { compte.textContent = `${choisis.size} choisi${choisis.size > 1 ? 's' : ''}`; ok.disabled = !choisis.size; };
    const toutCocher = el('button', { className: 'button small', onclick: () => {
      const v = vus();
      const tous = v.every((e) => choisis.has(e.cle));
      for (const e of v) { if (tous) choisis.delete(e.cle); else choisis.add(e.cle); }
      maj(); majCompte();
    } }, ico('check-all'), 'Tout cocher');
    champ.addEventListener('input', () => { recherche = champ.value; maj(); });
    maj(); majCompte();
    const voile = el('div', { className: 'modal-overlay' });
    const fermer = () => voile.remove();
    ok.addEventListener('click', async () => {
      ok.disabled = true;
      ok.lastChild.textContent = 'Import…';
      try {
        const n = await importer(jeu, elements.filter((e) => choisis.has(e.cle)), { dossier: B.dossier(dossier.value) || 'Tafl', murs: avecMurs.checked });
        fermer();
        notify(`Importé depuis ${jeu.nom} : ${n}.`, 'success', 6000);
      } catch (err) { ok.disabled = false; ok.lastChild.textContent = 'Importer'; App.ctx.erreur(err); }
    });
    const aJdr = elements.some((e) => e.sorte !== 'carte');
    voile.append(el('div', { className: 'modal fenetre-mj fenetre-tafl' },
      el('header', {}, el('span', { className: 'modal-title' }, `Importer depuis Tafl : ${jeu.nom}`), el('button', { className: 'icon-button', title: 'Fermer', onclick: () => fermer() }, ico('close'))),
      el('div', { className: 'corps-mj' },
        el('p', { className: 'aide' }, `Les cartes arrivent dessinées avec leurs tuiles, en grille. ${aJdr ? 'Les monstres ont une macro par attaque ; les sorts deviennent des notes ; les rencontres, des notes avec des liens vers les monstres.' : ''}`),
        el('div', { className: 'rangee' }, champ, toutCocher), filtres, liste,
        el('div', { className: 'rangee options-tafl' },
          el('label', { className: 'champ' }, el('span', { className: 'champ-nom' }, 'Ranger dans le dossier'), dossier),
          el('label', { className: 'case' }, avecMurs, 'Murs aux cases bloquées des cartes (ils arrêtent la vue)'))),
      el('footer', {}, compte, el('button', { className: 'button pousse-droite', onclick: fermer }, 'Annuler'), ok)));
    voile.addEventListener('mousedown', (ev) => { if (ev.target === voile) fermer(); });
    $('#modal-root').append(voile);
    setTimeout(() => champ.focus(), 30);
  }

  async function importer(jeu, choisis, { dossier, murs: avecMurs }) {
    const camp = App.etat.camp;
    const compte = {};
    const plus = (k) => { compte[k] = (compte[k] || 0) + 1; };
    // Les identifiants Tafl → ceux de la campagne (pour les liens [[…]] des rencontres et des personnages).
    const ids = new Map();
    const cartes = choisis.filter((e) => e.sorte === 'carte');
    if (cartes.length) {
      const tuilesImg = await Promise.all((jeu.tuiles || []).map((t) => (t?.png ? chargerImage(t.png).catch(() => null) : null)));
      for (const e of cartes) { await importerCarte(jeu, e.ref, dossier, tuilesImg, avecMurs); plus('carte'); }
    }
    for (const e of choisis) {
      if (e.sorte === 'monstre') {
        const cle = await App.ajouter('fiches', ficheMonstre(e.ref, dossier), false);
        const id = cle.split(':')[1];
        ids.set(e.ref.id, id);
        const deja = new Set(camp.macros.map((m) => m.id));
        for (const m of macrosMonstre(e.ref, id)) { m.id = B.uid(`${e.ref.id}-${m.nom}`, deja); deja.add(m.id); camp.macros.push(m); }
        plus('monstre');
      } else if (e.sorte === 'objet') {
        ids.set(e.ref.id, (await App.ajouter('fiches', ficheObjet(e.ref, dossier), false)).split(':')[1]); plus('objet');
      } else if (e.sorte === 'sort') {
        ids.set(e.ref.id, (await App.ajouter('notes', noteSort(e.ref, dossier), false)).split(':')[1]); plus('sort');
      }
    }
    // Les personnages et les rencontres pointent vers les objets, sorts et monstres importés.
    const lien = (id) => (ids.has(id) ? ids.get(id) : id);
    for (const e of choisis) {
      if (e.sorte === 'pj' || e.sorte === 'pnj') {
        const f = fichePerso(e.ref, dossier);
        f.notes = f.notes.replace(/\[\[([^\]]+)\]\]/g, (_m, id) => `[[${lien(id)}]]`);
        await App.ajouter('fiches', f, false); plus('personnage');
      } else if (e.sorte === 'groupe') {
        const g = e.ref;
        const t = [`Rencontre${g.fuite === false ? ' (on ne fuit pas)' : ''} :`, '', ...(g.monstres || []).map((x) => `- ${x.nombre} × [[${lien(x.monstre)}]]`)].join('\n');
        await App.ajouter('notes', { nom: texte(g.nom || g.id), dossier: `${dossier}/Rencontres`, tags: ['tafl', 'rencontre'], texte: t }, false); plus('rencontre');
      }
    }
    if (compte.monstre) App.ctx.sauverFichier('macros');
    App.ctx.rafraichir();
    const mots = { carte: ['carte', 'cartes'], monstre: ['monstre', 'monstres'], personnage: ['personnage', 'personnages'], objet: ['objet', 'objets'], sort: ['sort', 'sorts'], rencontre: ['rencontre', 'rencontres'] };
    return Object.entries(compte).map(([k, n]) => `${n} ${mots[k][n > 1 ? 1 : 0]}`).join(', ');
  }

  return { ouvrir, elementsDe, ficheMonstre, macrosMonstre, ficheObjet, fichePerso, noteSort, murs, dessinerCarte };
})();

if (typeof module !== 'undefined') module.exports = ImportTafl;
