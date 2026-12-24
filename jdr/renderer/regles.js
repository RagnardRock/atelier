// Völva : les règles d'une campagne (regles.json), le modèle de fiche (modeles.json) et les variables
// d'une fiche, utilisées par les formules et les macros.
//
// regles  : { base, caracs: [{ cle, nom, court }], variables: [{ cle, nom, formule }],
//             jets: [{ nom, formule, resultat? }], etats: [{ nom, couleur }], initiative, des }
// modeles : { champs: [{ cle, nom, type, defaut, formule, max, pour: ['pj','pnj','monstre'], modif, visible, bloc }], mise: { html, css, stylesJoueurs, ficheJoueurs, macrosJoueurs } }
// Partagé par l'appli du MJ et la page des joueurs (Formules seulement).

const Regles = (() => {
  const F = typeof Formules !== 'undefined' ? Formules : require('./formules.js');
  const cle = F.cle;

  // --- Le modèle de départ : D&D 5e (SRD) ---
  function modele5e() {
    const caracs = [['for', 'Force'], ['dex', 'Dextérité'], ['con', 'Constitution'], ['int', 'Intelligence'], ['sag', 'Sagesse'], ['cha', 'Charisme']];
    return {
      base: 'dnd5e',
      nom: 'D&D 5e (SRD)',
      caracs: caracs.map(([c, nom]) => ({ cle: c, nom, court: c.toUpperCase() })),
      variables: [
        ...caracs.map(([c, nom]) => ({ cle: `mod_${c}`, nom: `Modificateur de ${nom}`, formule: `plancher((@${c} - 10) / 2)` })),
        { cle: 'maitrise', nom: 'Bonus de maîtrise', formule: '2 + plancher((max(@niveau, 1) - 1) / 4)' },
        { cle: 'init', nom: 'Initiative', formule: '@mod_dex' },
        { cle: 'perception_passive', nom: 'Perception passive', formule: '10 + @mod_sag' },
      ],
      jets: [
        { nom: 'Initiative', formule: '1d20 + @init' },
        ...caracs.map(([c, nom]) => ({ nom: `Test de ${nom}`, formule: `1d20 + @mod_${c}` })),
        { nom: 'Avantage', formule: '2d20kh1' },
        { nom: 'Désavantage', formule: '2d20kl1' },
        { nom: 'Jet contre la mort', formule: '1d20' },
      ],
      etats: [
        ['À terre', '#a3a3a3'], ['Agrippé', '#d97706'], ['Assourdi', '#94a3b8'], ['Aveuglé', '#64748b'], ['Charmé', '#f472b6'],
        ['Effrayé', '#a78bfa'], ['Empoisonné', '#22c55e'], ['Entravé', '#b45309'], ['Étourdi', '#facc15'], ['Inconscient', '#ef4444'],
        ['Invisible', '#e5e7eb'], ['Neutralisé', '#f97316'], ['Paralysé', '#38bdf8'], ['Pétrifié', '#78716c'], ['Concentration', '#60a5fa'],
      ].map(([nom, couleur]) => ({ nom, couleur })),
      initiative: '1d20 + @init',
    };
  }
  // Sur mesure : on part de rien.
  function vides() {
    return { base: 'mesure', nom: 'Règles sur mesure', caracs: [], variables: [], jets: [], etats: [], initiative: '1d20' };
  }
  function modeleFichesVide() { return { champs: [] }; }
  // Un exemple de champ à soi, proposé dans l'éditeur.
  const EXEMPLES_CHAMPS = [
    { nom: 'Santé mentale', type: 'jauge', defaut: '10', max: '10', pour: ['pj'] },
    { nom: 'Inspiration', type: 'case', defaut: '0', pour: ['pj'] },
    { nom: 'Points de destin', type: 'nombre', defaut: '3', pour: ['pj'] },
  ];

  const TYPES = [['nombre', 'Nombre'], ['jauge', 'Jauge (valeur / max)'], ['texte', 'Texte'], ['case', 'Case à cocher'], ['calcul', 'Calculé (formule)']];
  const POUR = [['pj', 'PJ'], ['pnj', 'PNJ'], ['monstre', 'Monstres']];

  const texte = (v, n = 200) => String(v ?? '').slice(0, n);
  function norm(r) {
    const d = r && typeof r === 'object' ? r : modele5e();
    const vus = new Set();
    const unique = (k) => { let c = k || 'valeur'; for (let i = 2; vus.has(c); i++) c = `${k}_${i}`; vus.add(c); return c; };
    const caracs = (Array.isArray(d.caracs) ? d.caracs : []).map((c) => {
      const k = unique(cle(c.cle || c.nom));
      return { cle: k, nom: texte(c.nom || k, 40), court: texte(c.court || k.slice(0, 3).toUpperCase(), 6) };
    });
    const variables = (Array.isArray(d.variables) ? d.variables : []).map((v) => {
      const k = unique(cle(v.cle || v.nom));
      return { cle: k, nom: texte(v.nom || k, 60), formule: texte(v.formule || '0') };
    });
    return {
      base: d.base === 'mesure' ? 'mesure' : 'dnd5e',
      nom: texte(d.nom || (d.base === 'mesure' ? 'Règles sur mesure' : 'D&D 5e (SRD)'), 60),
      caracs,
      variables,
      jets: (Array.isArray(d.jets) ? d.jets : []).map((j) => ({ nom: texte(j.nom || 'Jet', 60), formule: texte(j.formule || '1d20'), ...(j.resultat === 'lanceur' || j.resultat === 'mj' ? { resultat: j.resultat } : {}) })),
      etats: (Array.isArray(d.etats) ? d.etats : []).map((e) => ({ nom: texte(e.nom || 'État', 40), couleur: /^#[0-9a-f]{6}$/i.test(e.couleur) ? e.couleur : '#a78bfa' })),
      initiative: texte(d.initiative || '1d20'),
    };
  }
  function normModeles(m, regles) {
    const d = m && typeof m === 'object' ? m : {};
    const pris = new Set(['nom', 'niveau', 'pv', 'pv_max', 'ca', 'vitesse', 'nombre', ...((regles && regles.caracs) || []).map((c) => c.cle), ...((regles && regles.variables) || []).map((v) => v.cle)]);
    const champs = (Array.isArray(d.champs) ? d.champs : []).map((c) => {
      let k = cle(c.cle || c.nom) || 'champ';
      for (let i = 2; pris.has(k); i++) k = `${cle(c.cle || c.nom) || 'champ'}_${i}`;
      pris.add(k);
      const type = TYPES.some(([t]) => t === c.type) ? c.type : 'nombre';
      const pour = Array.isArray(c.pour) ? c.pour.filter((p) => POUR.some(([x]) => x === p)) : ['pj'];
      return {
        cle: k, nom: texte(c.nom || k, 40), type,
        defaut: texte(c.defaut ?? (type === 'texte' ? '' : '0')),
        formule: texte(c.formule || ''), max: texte(c.max || ''),
        pour: pour.length ? pour : ['pj'],
        modif: c.modif === 'mj' ? 'mj' : 'joueur',
        visible: ['tous', 'mj', 'proprietaire'].includes(c.visible) ? c.visible : 'proprietaire',
        bloc: texte(c.bloc || '', 40),
      };
    });
    // La mise en page de la fiche des joueurs (HTML + CSS du MJ ; vide = celle de Völva).
    const mm = d.mise && typeof d.mise === 'object' ? d.mise : {};
    const mise = { html: String(mm.html || '').slice(0, 80000), css: String(mm.css || '').slice(0, 40000), stylesJoueurs: mm.stylesJoueurs !== false,
      // Völva 0.10 : le joueur modifie sa fiche (« libre ») ou seulement les champs permis (« verrou ») ; il écrit ses macros.
      ficheJoueurs: mm.ficheJoueurs === 'verrou' ? 'verrou' : 'libre', macrosJoueurs: mm.macrosJoueurs !== false };
    return { champs, mise };
  }
  const champsPour = (modeles, sorte) => (modeles?.champs || []).filter((c) => c.pour.includes(sorte));

  // --- Les variables d'une fiche ---
  // contexte(fiche, regles, modeles, locales) → { variable(nom), valeurs() }
  // Ordre : variables locales (macro) > valeurs de base de la fiche > champs du modèle > variables des règles.
  function contexte(fiche, regles, modeles, locales = {}) {
    const f = fiche || {};
    const r = regles || vides();
    const cache = new Map();
    const enCours = new Set();
    const champs = new Map(champsPour(modeles, f.sorte || 'pj').map((c) => [c.cle, c]));
    const vars = new Map((r.variables || []).map((v) => [v.cle, v]));
    function calcul(nom, formule) {
      if (enCours.has(nom)) throw new Error(`@${nom} dépend de lui-même`);
      enCours.add(nom);
      try { return F.evaluer(formule, { variable, alea: () => 0.5 }).total; } finally { enCours.delete(nom); }
    }
    function variable(nom) {
      if (Object.prototype.hasOwnProperty.call(locales, nom)) return locales[nom];
      if (cache.has(nom)) return cache.get(nom);
      let v;
      if (f.carac && nom in f.carac) v = Number(f.carac[nom]);
      else if (['niveau', 'pv', 'pv_max', 'ca', 'vitesse', 'nombre'].includes(nom) && nom in f) v = Number(f[nom]);
      else if (nom === 'niveau') v = 1;
      else if (champs.has(nom)) {
        const c = champs.get(nom);
        if (c.type === 'calcul') v = calcul(nom, c.formule || '0');
        else if (c.type === 'texte') v = f.valeurs?.[nom] ?? c.defaut;
        else {
          const brut = f.valeurs?.[nom] ?? c.defaut;
          v = Number.isFinite(Number(brut)) ? Number(brut) : 0;
        }
      } else if (nom.endsWith('_max') && champs.has(nom.slice(0, -4)) && champs.get(nom.slice(0, -4)).type === 'jauge') {
        const c = champs.get(nom.slice(0, -4));
        v = f.valeurs?.[nom] !== undefined ? Number(f.valeurs[nom]) : calcul(nom, c.max || c.defaut || '0');
      } else if (vars.has(nom)) v = calcul(nom, vars.get(nom).formule);
      else if (r.caracs?.some((c) => c.cle === nom)) v = 10;
      cache.set(nom, v);
      return v;
    }
    return { variable };
  }

  // Les valeurs affichées d'une fiche : variables des règles calculées (ou l'erreur).
  function calculees(fiche, regles, modeles) {
    const ctx = contexte(fiche, regles, modeles);
    return (regles?.variables || []).map((v) => {
      try { return { ...v, valeur: ctx.variable(v.cle), erreur: null }; } catch (err) { return { ...v, valeur: null, erreur: err.message }; }
    });
  }
  // Toutes les variables qu'on peut écrire dans une formule (pour les boutons « insérer une variable »).
  function nomsVariables(regles, modeles, sorte = 'pj') {
    const out = [];
    for (const c of regles?.caracs || []) out.push({ cle: c.cle, nom: c.nom });
    for (const [k, nom] of [['niveau', 'Niveau'], ['pv', 'PV'], ['pv_max', 'PV max'], ['ca', 'CA'], ['vitesse', 'Vitesse']]) out.push({ cle: k, nom });
    for (const v of regles?.variables || []) out.push({ cle: v.cle, nom: v.nom });
    for (const c of champsPour(modeles, sorte)) {
      out.push({ cle: c.cle, nom: c.nom });
      if (c.type === 'jauge') out.push({ cle: `${c.cle}_max`, nom: `${c.nom} (max)` });
    }
    return out;
  }
  // Les erreurs des règles : formules mal écrites, variables inconnues.
  function verifier(regles, modeles) {
    const connues = new Set(nomsVariables(regles, modeles, 'pj').map((v) => v.cle));
    for (const s of ['pnj', 'monstre']) for (const v of nomsVariables(regles, modeles, s)) connues.add(v.cle);
    const out = [];
    const voir = (ou, formule) => {
      if (!formule) return;
      const e = F.verifier(formule);
      if (e) { out.push(`${ou} : ${e}`); return; }
      for (const v of F.variables(formule)) if (!connues.has(v)) out.push(`${ou} : @${v} n'existe pas`);
    };
    for (const v of regles?.variables || []) voir(`@${v.cle}`, v.formule);
    for (const j of regles?.jets || []) voir(`Jet « ${j.nom} »`, j.formule);
    voir('Initiative', regles?.initiative);
    for (const c of modeles?.champs || []) { if (c.type === 'calcul') voir(`Champ « ${c.nom} »`, c.formule); if (c.type === 'jauge' && c.max) voir(`Champ « ${c.nom} » (max)`, c.max); }
    return out;
  }

  return { modele5e, vides, modeleFichesVide, EXEMPLES_CHAMPS, TYPES, POUR, norm, normModeles, champsPour, contexte, calculees, nomsVariables, verifier };
})();

if (typeof module !== 'undefined') module.exports = Regles;
