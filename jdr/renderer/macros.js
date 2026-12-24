// Völva : les macros, en blocs (sans code).
//
// Une macro : { id, nom, icone, fiche ('' = macro de campagne), joueurs (visible des joueurs), resultat ('' | lanceur | mj), blocs }
// Les blocs :
//   { type: 'jet', libelle, formule, variable }           lance une formule, garde le total dans @variable
//   { type: 'annonce', texte }                             un message (« {1d6} dégâts à @cible »)
//   { type: 'si', condition, alors: [], sinon: [] }
//   { type: 'choix', question, options: [{ libelle, blocs }] }
//   { type: 'nombre', question, variable, defaut }         demande un nombre
//   { type: 'repeter', fois, blocs }
//   { type: 'variable', variable, formule }                @variable = formule
//   { type: 'table', table, variable }                     tire dans une table aléatoire de la campagne
//   { type: 'fiche', champ, operation ('ajouter'|'fixer'), formule }   change une valeur de la fiche (PV…)
//
// executer(macro, outils) → Promise<{ sorties: [{ sorte, texte, total, detail, critique }] }>
//   outils : { variable(nom), alea, demanderChoix(question, libelles) → index, demanderNombre(question, defaut),
//              tirerTable(nom) → texte, modifierFiche(champ, operation, valeur) }

const Macros = (() => {
  const F = typeof Formules !== 'undefined' ? Formules : require('./formules.js');
  const MAX_ETAPES = 500, MAX_REPETITIONS = 50;

  const SORTES = {
    jet: { libelle: 'Lancer', icone: 'symbol-event', aide: 'Lance une formule et garde le total.' },
    annonce: { libelle: 'Annoncer', icone: 'megaphone', aide: 'Écrit un message dans le chat ({1d6}, @variables).' },
    si: { libelle: 'Si… alors…', icone: 'git-compare', aide: 'Fait une chose ou une autre selon une condition.' },
    choix: { libelle: 'Demander un choix', icone: 'list-selection', aide: 'Pose une question avec des réponses.' },
    nombre: { libelle: 'Demander un nombre', icone: 'symbol-number', aide: 'Demande un nombre et le garde dans une variable.' },
    repeter: { libelle: 'Répéter', icone: 'sync', aide: 'Refait les blocs plusieurs fois.' },
    variable: { libelle: 'Retenir', icone: 'symbol-variable', aide: 'Calcule une valeur et la garde dans une variable.' },
    table: { libelle: 'Tirer une table', icone: 'zap', aide: 'Tire dans une table aléatoire de la campagne.' },
    fiche: { libelle: 'Changer la fiche', icone: 'person', aide: 'Ajoute ou fixe une valeur de la fiche (PV…).' },
  };
  function bloc(type) {
    switch (type) {
      case 'jet': return { type, libelle: 'Attaque', formule: '1d20 + @mod_for + @maitrise', variable: 'resultat' };
      case 'annonce': return { type, texte: '@nom fait quelque chose.' };
      case 'si': return { type, condition: '@resultat >= 15', alors: [], sinon: [] };
      case 'choix': return { type, question: 'Quelle arme ?', options: [{ libelle: 'Épée', blocs: [] }, { libelle: 'Arc', blocs: [] }] };
      case 'nombre': return { type, question: 'Combien ?', variable: 'n', defaut: '1' };
      case 'repeter': return { type, fois: '2', blocs: [] };
      case 'variable': return { type, variable: 'bonus', formule: '0' };
      case 'table': return { type, table: '', variable: '' };
      case 'fiche': return { type, champ: 'pv', operation: 'ajouter', formule: '-1d6' };
      default: return { type: 'annonce', texte: '' };
    }
  }
  // Une macro simple (une seule formule) : un bloc « Lancer ».
  function simple(nom, formule) {
    return { nom, icone: 'symbol-event', fiche: '', joueurs: true, blocs: [{ type: 'jet', libelle: nom, formule, variable: 'resultat' }] };
  }
  const nomVar = (v) => F.cle(String(v || '').replace(/^@/, ''));

  function normBlocs(liste, profondeur = 0) {
    if (!Array.isArray(liste) || profondeur > 8) return [];
    return liste.filter((b) => b && SORTES[b.type]).slice(0, 200).map((b) => {
      const s = (v, n = 300) => String(v ?? '').slice(0, n);
      switch (b.type) {
        case 'jet': return { type: 'jet', libelle: s(b.libelle, 80), formule: s(b.formule), variable: nomVar(b.variable) };
        case 'annonce': return { type: 'annonce', texte: s(b.texte, 1000) };
        case 'si': return { type: 'si', condition: s(b.condition), alors: normBlocs(b.alors, profondeur + 1), sinon: normBlocs(b.sinon, profondeur + 1) };
        case 'choix': return { type: 'choix', question: s(b.question, 200), options: (Array.isArray(b.options) ? b.options : []).slice(0, 12).map((o) => ({ libelle: s(o.libelle, 80), blocs: normBlocs(o.blocs, profondeur + 1) })) };
        case 'nombre': return { type: 'nombre', question: s(b.question, 200), variable: nomVar(b.variable) || 'n', defaut: s(b.defaut, 20) };
        case 'repeter': return { type: 'repeter', fois: s(b.fois, 100), blocs: normBlocs(b.blocs, profondeur + 1) };
        case 'variable': return { type: 'variable', variable: nomVar(b.variable) || 'valeur', formule: s(b.formule) };
        case 'table': return { type: 'table', table: s(b.table, 80), variable: nomVar(b.variable) };
        case 'fiche': return { type: 'fiche', champ: nomVar(b.champ) || 'pv', operation: b.operation === 'fixer' ? 'fixer' : 'ajouter', formule: s(b.formule) };
        default: return null;
      }
    }).filter(Boolean);
  }
  function norm(m) {
    const d = m && typeof m === 'object' ? m : {};
    return {
      id: /^[a-z0-9][a-z0-9_-]{0,79}$/i.test(String(d.id || '')) ? String(d.id) : '',
      nom: String(d.nom || 'Macro').slice(0, 60),
      icone: /^[a-z0-9-]{1,40}$/.test(String(d.icone || '')) ? d.icone : 'symbol-event',
      fiche: String(d.fiche || ''),
      joueurs: d.joueurs !== false,
      // Écrite (ou retouchée) par le joueur de la fiche : elle ne lit ni ne change que ce qu'il a le droit de voir.
      ...(d.auteur === 'joueur' ? { auteur: 'joueur' } : {}),
      // Qui voit le résultat : tout le monde (par défaut), le lanceur et le MJ, ou le MJ seul.
      ...(d.resultat === 'lanceur' || d.resultat === 'mj' ? { resultat: d.resultat } : {}),
      blocs: normBlocs(d.blocs),
    };
  }

  // Les erreurs d'une macro (formules mal écrites), pour les montrer avant de lancer.
  function verifier(macro) {
    const out = [];
    const voir = (ou, f) => { if (!String(f || '').trim()) { out.push(`${ou} : formule vide`); return; } const e = F.verifier(f); if (e) out.push(`${ou} : ${e}`); };
    (function parcourir(liste) {
      for (const b of liste || []) {
        if (b.type === 'jet') voir(`Lancer « ${b.libelle} »`, b.formule);
        if (b.type === 'si') { voir('Si', b.condition); parcourir(b.alors); parcourir(b.sinon); }
        if (b.type === 'choix') for (const o of b.options) parcourir(o.blocs);
        if (b.type === 'repeter') { voir('Répéter', b.fois); parcourir(b.blocs); }
        if (b.type === 'variable') voir(`Retenir @${b.variable}`, b.formule);
        if (b.type === 'fiche') voir(`Changer @${b.champ}`, b.formule);
      }
    }(macro.blocs));
    return out;
  }

  async function executer(macro, outils = {}) {
    const locales = {};
    const sorties = [];
    let etapes = 0;
    const variable = (nom) => (Object.prototype.hasOwnProperty.call(locales, nom) ? locales[nom] : outils.variable ? outils.variable(nom) : undefined);
    const ctx = { variable, alea: outils.alea };
    const calc = (f) => F.evaluer(f, ctx);
    async function jouer(liste) {
      for (const b of liste) {
        if (++etapes > MAX_ETAPES) throw new Error('La macro tourne trop longtemps (500 étapes)');
        if (b.type === 'jet') {
          const r = calc(b.formule);
          if (b.variable) locales[b.variable] = r.total;
          sorties.push({ sorte: 'jet', texte: b.libelle || b.formule, total: r.total, detail: r.detail, critique: F.naturel(r), des: r.des.slice(0, 12).map((x) => ({ faces: x.faces, valeurs: x.valeurs.slice(0, 40), gardes: x.gardes.slice(0, 40) })) });
        } else if (b.type === 'annonce') {
          const t = F.texte(b.texte, ctx).trim();
          if (t) sorties.push({ sorte: 'texte', texte: t });
        } else if (b.type === 'si') {
          await jouer(calc(b.condition).total ? b.alors : b.sinon);
        } else if (b.type === 'choix') {
          if (!b.options.length) continue;
          const i = outils.demanderChoix ? await outils.demanderChoix(F.texte(b.question, ctx), b.options.map((o) => o.libelle)) : 0;
          if (i === null || i === undefined || i < 0) throw new Error('Macro arrêtée');
          await jouer(b.options[Math.min(i, b.options.length - 1)].blocs);
        } else if (b.type === 'nombre') {
          const defaut = Number(b.defaut) || 0;
          const n = outils.demanderNombre ? await outils.demanderNombre(F.texte(b.question, ctx), defaut) : defaut;
          if (n === null || n === undefined || !Number.isFinite(Number(n))) throw new Error('Macro arrêtée');
          locales[b.variable] = Number(n);
        } else if (b.type === 'repeter') {
          const n = Math.max(0, Math.min(MAX_REPETITIONS, Math.floor(calc(b.fois).total)));
          for (let i = 0; i < n; i++) { locales.tour = i + 1; await jouer(b.blocs); }
        } else if (b.type === 'variable') {
          locales[b.variable] = calc(b.formule).total;
        } else if (b.type === 'table') {
          const t = outils.tirerTable ? outils.tirerTable(b.table) : null;
          if (t === null || t === undefined) throw new Error(`Table introuvable : ${b.table}`);
          if (b.variable) locales[b.variable] = t;
          sorties.push({ sorte: 'texte', texte: `${b.table} : ${t}` });
        } else if (b.type === 'fiche') {
          const r = calc(b.formule);
          if (outils.modifierFiche) await outils.modifierFiche(b.champ, b.operation, r.total);
          sorties.push({ sorte: 'fiche', texte: `@${b.champ} ${b.operation === 'fixer' ? '=' : r.total >= 0 ? '+' : '−'} ${Math.abs(r.total)}`, total: r.total, detail: r.detail });
        }
      }
    }
    await jouer(macro.blocs || []);
    return { sorties, variables: locales };
  }

  // Qui voit le résultat d'une macro ou d'un jet des règles.
  const VUES = [['', 'Tout le monde'], ['lanceur', 'Lanceur et MJ'], ['mj', 'MJ seul']];
  return { SORTES, VUES, bloc, simple, norm, normBlocs, verifier, executer };
})();

if (typeof module !== 'undefined') module.exports = Macros;
