// Völva : les formules des règles, des fiches et des macros (« 1d20 + @mod_for + @maitrise »).
// Sans eval : un petit analyseur qui comprend
//   nombres, + - * / ( ), dés (2d6, d20, 4d6kh3, 2d20kl1, d%), @variables,
//   comparaisons (< > <= >= = !=), et / ou / non, et les fonctions
//   plancher, plafond, arrondi, min, max, abs (aussi floor, ceil, round).
// evaluer(texte, { variable, alea }) → { total, detail, des: [{ formule, valeurs, gardes }] }
// Partagé par l'appli du MJ et la page des joueurs (aucune dépendance).

const Formules = (() => {
  const MAX_DES = 100, MAX_FACES = 1000, MAX_LONGUEUR = 400;
  const FONCTIONS = {
    plancher: Math.floor, floor: Math.floor,
    plafond: Math.ceil, ceil: Math.ceil,
    arrondi: Math.round, round: Math.round,
    abs: Math.abs,
    min: (...v) => Math.min(...v),
    max: (...v) => Math.max(...v),
  };
  const sansAccents = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // Un nom de variable : minuscules, chiffres et _ (« Santé mentale » → sante_mentale).
  const cle = (t) => sansAccents(t).toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);

  // --- Découpage en jetons ---
  function jetons(texte) {
    const s = String(texte ?? '');
    if (s.length > MAX_LONGUEUR) throw new Error('Formule trop longue');
    const out = [];
    let i = 0;
    while (i < s.length) {
      const c = s[i];
      if (/\s/.test(c)) { i++; continue; }
      let m;
      const reste = s.slice(i);
      // Un dé : 2d6, d20, 4d6kh3, 2d20kl1, d%
      if ((m = /^(\d*)[dD](\d+|%)(?:(kh|kl|k)(\d+))?(?![A-Za-z0-9_])/.exec(reste))) {
        out.push({ t: 'de', nb: m[1] === '' ? 1 : Number(m[1]), f: m[2] === '%' ? 100 : Number(m[2]), garde: m[3] ? (m[3] === 'kl' ? 'bas' : 'haut') : null, combien: m[4] ? Number(m[4]) : null, texte: m[0] });
        i += m[0].length;
        continue;
      }
      if ((m = /^\d+(?:[.,]\d+)?/.exec(reste))) { out.push({ t: 'nb', v: Number(m[0].replace(',', '.')), texte: m[0] }); i += m[0].length; continue; }
      if ((m = /^@\{([^}]{1,40})\}/.exec(reste)) || (m = /^@([A-Za-z_\u00c0-\u017f][A-Za-z0-9_\u00c0-\u017f]*)/.exec(reste))) { out.push({ t: 'var', nom: cle(m[1]), texte: m[0] }); i += m[0].length; continue; }
      if ((m = /^[A-Za-z\u00c0-\u017f]+/.exec(reste))) {
        const mot = sansAccents(m[0]).toLowerCase();
        if (mot === 'et' || mot === 'and') out.push({ t: 'op', v: 'et', texte: m[0] });
        else if (mot === 'ou' || mot === 'or') out.push({ t: 'op', v: 'ou', texte: m[0] });
        else if (mot === 'non' || mot === 'not') out.push({ t: 'op', v: 'non', texte: m[0] });
        else if (mot === 'vrai' || mot === 'true') out.push({ t: 'nb', v: 1, texte: m[0] });
        else if (mot === 'faux' || mot === 'false') out.push({ t: 'nb', v: 0, texte: m[0] });
        else if (FONCTIONS[mot]) out.push({ t: 'fn', nom: mot, texte: m[0] });
        else throw new Error(`Mot inconnu : « ${m[0]} » (une variable s'écrit @${cle(m[0]) || 'nom'})`);
        i += m[0].length;
        continue;
      }
      if ((m = /^(<=|>=|!=|==|&&|\|\||[-+*/×÷()<>=,!])/.exec(reste))) {
        const v = { '×': '*', '÷': '/', '==': '=', '&&': 'et', '||': 'ou', '!': 'non' }[m[0]] || m[0];
        out.push({ t: 'op', v, texte: m[0] });
        i += m[0].length;
        continue;
      }
      throw new Error(`Caractère inattendu : « ${c} »`);
    }
    return out;
  }

  // --- Analyse : un arbre de nœuds ---
  function analyser(texte) {
    const j = jetons(texte);
    let p = 0;
    const voir = () => j[p];
    const est = (v) => j[p] && j[p].t === 'op' && j[p].v === v;
    const prendre = (v) => { if (!est(v)) throw new Error(j[p] ? `« ${j[p].texte} » inattendu` : `Il manque « ${v} »`); p++; };
    function ou() { let g = et(); while (est('ou')) { p++; g = { n: 'ou', g, d: et() }; } return g; }
    function et() { let g = cmp(); while (est('et')) { p++; g = { n: 'et', g, d: cmp() }; } return g; }
    function cmp() {
      const g = add();
      for (const o of ['<=', '>=', '!=', '<', '>', '=']) if (est(o)) { p++; return { n: 'cmp', o, g, d: add() }; }
      return g;
    }
    function add() { let g = mul(); while (est('+') || est('-')) { const o = j[p++].v; g = { n: 'bin', o, g, d: mul() }; } return g; }
    function mul() { let g = un(); while (est('*') || est('/')) { const o = j[p++].v; g = { n: 'bin', o, g, d: un() }; } return g; }
    function un() {
      if (est('-')) { p++; return { n: 'neg', x: un() }; }
      if (est('+')) { p++; return un(); }
      if (est('non')) { p++; return { n: 'non', x: un() }; }
      return prim();
    }
    function prim() {
      const t = voir();
      if (!t) throw new Error('La formule s\'arrête trop tôt');
      if (t.t === 'nb') { p++; return { n: 'nb', v: t.v }; }
      if (t.t === 'var') { p++; return { n: 'var', nom: t.nom }; }
      if (t.t === 'de') {
        p++;
        if (t.nb < 1 || t.nb > MAX_DES) throw new Error(`Entre 1 et ${MAX_DES} dés`);
        if (t.f < 1 || t.f > MAX_FACES) throw new Error(`Entre 1 et ${MAX_FACES} faces`);
        return { ...t, n: 'de' };
      }
      if (t.t === 'fn') {
        p++;
        prendre('(');
        const args = [];
        if (!est(')')) { args.push(ou()); while (est(',')) { p++; args.push(ou()); } }
        prendre(')');
        return { n: 'fn', nom: t.nom, args };
      }
      if (est('(')) { p++; const x = ou(); prendre(')'); return { n: 'par', x }; }
      throw new Error(`« ${t.texte} » inattendu`);
    }
    if (!j.length) throw new Error('Formule vide');
    const arbre = ou();
    if (p < j.length) throw new Error(`« ${j[p].texte} » inattendu`);
    return arbre;
  }

  const joli = (v) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100));

  // --- Calcul : chaque nœud donne { v, d } (valeur, détail lisible) ---
  function calculer(arbre, ctx, des) {
    const alea = ctx.alea || Math.random;
    function c(x) {
      switch (x.n) {
        case 'nb': return { v: x.v, d: joli(x.v) };
        case 'var': {
          const v = ctx.variable ? ctx.variable(x.nom) : undefined;
          if (v === undefined || v === null || v === '') throw new Error(`Variable inconnue : @${x.nom}`);
          const n = typeof v === 'boolean' ? Number(v) : Number(v);
          if (!Number.isFinite(n)) throw new Error(`@${x.nom} n'est pas un nombre`);
          return { v: n, d: joli(n) };
        }
        case 'de': {
          const valeurs = [];
          for (let i = 0; i < x.nb; i++) valeurs.push(1 + Math.floor(alea() * x.f));
          let gardes = valeurs.map(() => true);
          if (x.garde && x.combien !== null) {
            const ordre = valeurs.map((v, i) => [v, i]).sort((a, b) => (x.garde === 'haut' ? b[0] - a[0] : a[0] - b[0]));
            const garder = new Set(ordre.slice(0, Math.max(0, x.combien)).map((o) => o[1]));
            gardes = valeurs.map((_, i) => garder.has(i));
          }
          const v = valeurs.reduce((s, n, i) => s + (gardes[i] ? n : 0), 0);
          des.push({ formule: x.texte, faces: x.f, valeurs, gardes });
          return { v, d: `${x.texte} [${valeurs.map((n, i) => (gardes[i] ? n : `(${n})`)).join(', ')}]` };
        }
        case 'neg': { const a = c(x.x); return { v: -a.v, d: `-${a.d}` }; }
        case 'non': { const a = c(x.x); return { v: a.v ? 0 : 1, d: `non ${a.d}` }; }
        case 'par': { const a = c(x.x); return { v: a.v, d: `(${a.d})` }; }
        case 'bin': {
          const a = c(x.g), b = c(x.d);
          let v;
          if (x.o === '+') v = a.v + b.v;
          else if (x.o === '-') v = a.v - b.v;
          else if (x.o === '*') v = a.v * b.v;
          else { if (b.v === 0) throw new Error('Division par zéro'); v = a.v / b.v; }
          return { v, d: `${a.d} ${x.o === '*' ? '×' : x.o} ${b.d}` };
        }
        case 'cmp': {
          const a = c(x.g), b = c(x.d);
          const r = { '<': a.v < b.v, '>': a.v > b.v, '<=': a.v <= b.v, '>=': a.v >= b.v, '=': a.v === b.v, '!=': a.v !== b.v }[x.o];
          return { v: r ? 1 : 0, d: `${a.d} ${x.o === '!=' ? '≠' : x.o === '<=' ? '≤' : x.o === '>=' ? '≥' : x.o} ${b.d}` };
        }
        case 'et': { const a = c(x.g); if (!a.v) return { v: 0, d: `${a.d} et …` }; const b = c(x.d); return { v: b.v ? 1 : 0, d: `${a.d} et ${b.d}` }; }
        case 'ou': { const a = c(x.g); if (a.v) return { v: 1, d: `${a.d} ou …` }; const b = c(x.d); return { v: b.v ? 1 : 0, d: `${a.d} ou ${b.d}` }; }
        case 'fn': {
          const args = x.args.map(c);
          if (!args.length) throw new Error(`${x.nom}() attend une valeur`);
          return { v: FONCTIONS[x.nom](...args.map((a) => a.v)), d: `${x.nom}(${args.map((a) => a.d).join(', ')})` };
        }
        default: throw new Error('Formule illisible');
      }
    }
    return c(arbre);
  }

  function evaluer(texte, ctx = {}) {
    const des = [];
    const r = calculer(analyser(texte), ctx, des);
    if (!Number.isFinite(r.v)) throw new Error('Le résultat n\'est pas un nombre');
    return { total: Math.round(r.v * 100) / 100, detail: r.d, des };
  }
  // null si la formule est bien écrite, sinon le message.
  function verifier(texte) {
    try { analyser(texte); return null; } catch (err) { return err.message; }
  }
  function variables(texte) {
    try { return [...new Set(jetons(texte).filter((t) => t.t === 'var').map((t) => t.nom))]; } catch { return []; }
  }
  const aDes = (texte) => { try { return jetons(texte).some((t) => t.t === 'de'); } catch { return false; } };
  // Un texte avec des {formules} et des @variables (« {1d6} pièces pour @nom »).
  function texte(modele, ctx = {}) {
    return String(modele ?? '')
      .replace(/\{([^{}]{1,200})\}/g, (tout, f) => { try { return joli(evaluer(f, ctx).total); } catch { return tout; } })
      .replace(/@\{([^}]{1,40})\}|@([A-Za-z_\u00c0-\u017f][A-Za-z0-9_\u00c0-\u017f]*)/g, (tout, a, b) => {
        const v = ctx.variable ? ctx.variable(cle(a || b)) : undefined;
        return v === undefined || v === null ? tout : typeof v === 'number' ? joli(v) : String(v);
      });
  }
  // Un jet critique (20 naturel) ou raté (1 naturel) sur le premier d20.
  function naturel(resultat) {
    const d = resultat.des.find((x) => x.faces === 20);
    if (!d) return null;
    const garde = d.valeurs.find((_, i) => d.gardes[i]);
    return garde === 20 ? 'critique' : garde === 1 ? 'echec' : null;
  }

  return { evaluer, verifier, variables, texte, cle, aDes, naturel, joli };
})();

if (typeof module !== 'undefined') module.exports = Formules;
