// Les données de Fehu et les calculs, sans rien afficher (testés dans verif/essais/fehu-compta.test.js).
// Tous les montants sont en centimes (des entiers) : 12,50 € = 1250. Pas d'erreur d'arrondi possible.
//
// Le fichier de données (fehu.json) :
// {
//   version: 1,
//   comptes:    [{ id, nom, banque, type, usage: 'perso'|'pro', ref: { montant, date }, couleur, importCsv }],
//   categories: [{ id, nom, type: 'depense'|'revenu'|'neutre', couleur, budget, usage: ''|'perso'|'pro' }],
//   operations: [{ id, compte, date: 'AAAA-MM-JJ', libelle, montant, categorie, usage, note, cle }],
//   regles:     [{ id, texte, sens: ''|'debit'|'credit', categorie, usage }],
//   ignorees:   [cle, …],   les opérations de relevé supprimées exprès (un nouvel import ne les remet pas)
// }
// - ref : un solde connu du compte (celui que la banque affichait ce jour-là). Le solde du jour en découle.
// - categorie : null = « À classer ». Une catégorie « neutre » (virement entre tes comptes, épargne)
//   ne compte ni dans les entrées ni dans les sorties.
// - usage : perso ou pro, pour chaque opération. Par défaut celui du compte, mais une catégorie pro
//   (Urssaf…) ou une règle peut le changer : utile tant que le pro passe par le compte perso.
// - cle : l'empreinte de l'opération dans le relevé, pour ne jamais l'importer deux fois.

const Modele = (() => {
  const nouvelId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

  const CATEGORIES_DEPART = [
    ['courses', 'Courses', 'depense', '#4ade80'],
    ['logement', 'Logement', 'depense', '#60a5fa'],
    ['energie', 'Énergie et eau', 'depense', '#facc15'],
    ['telecom', 'Téléphone et internet', 'depense', '#38bdf8'],
    ['abonnements', 'Abonnements', 'depense', '#a78bfa'],
    ['transport', 'Transport', 'depense', '#fb923c'],
    ['sante', 'Santé', 'depense', '#f472b6'],
    ['restaurants', 'Restaurants', 'depense', '#f97316'],
    ['loisirs', 'Loisirs', 'depense', '#c084fc'],
    ['shopping', 'Shopping', 'depense', '#e879f9'],
    ['assurances', 'Assurances', 'depense', '#94a3b8'],
    ['impots', 'Impôts et taxes', 'depense', '#ef4444'],
    ['banque', 'Frais bancaires', 'depense', '#64748b'],
    ['retrait', 'Retraits d\'espèces', 'depense', '#a8a29e'],
    ['divers', 'Divers', 'depense', '#78716c'],
    ['salaire', 'Salaire', 'revenu', '#22c55e'],
    ['aides', 'Aides et allocations', 'revenu', '#2dd4bf'],
    ['remboursements', 'Remboursements', 'revenu', '#5eead4'],
    ['autres-revenus', 'Autres revenus', 'revenu', '#86efac'],
    ['pro-clients', 'Paiements des clients', 'revenu', '#f0c75e', 'pro'],
    ['pro-urssaf', 'Cotisations Urssaf', 'depense', '#eab308', 'pro'],
    ['pro-hebergement', 'Serveurs et domaines', 'depense', '#d4a64a', 'pro'],
    ['pro-logiciels', 'Logiciels et services', 'depense', '#caa35a', 'pro'],
    ['pro-materiel', 'Matériel', 'depense', '#b8913f', 'pro'],
    ['pro-frais', 'Autres frais pro', 'depense', '#a3843f', 'pro'],
    ['virement-interne', 'Virement entre mes comptes', 'neutre', '#9ca3af'],
    ['epargne', 'Épargne', 'neutre', '#7dd3fc'],
  ];

  // Quelques règles pour démarrer (libellés courants des banques françaises). Modifiables.
  const REGLES_DEPART = [
    ['CARREFOUR', 'courses'], ['LECLERC', 'courses'], ['INTERMARCHE', 'courses'], ['AUCHAN', 'courses'],
    ['LIDL', 'courses'], ['CASINO', 'courses'], ['MONOPRIX', 'courses'], ['FRANPRIX', 'courses'], ['ALDI', 'courses'],
    ['SNCF', 'transport'], ['TOTAL', 'transport'], ['ESSO', 'transport'], ['UBER', 'transport'],
    ['NETFLIX', 'abonnements'], ['SPOTIFY', 'abonnements'], ['DISNEY', 'abonnements'], ['DEEZER', 'abonnements'],
    ['FREE MOBILE', 'telecom'], ['ORANGE', 'telecom'], ['SFR', 'telecom'], ['BOUYGUES', 'telecom'], ['SOSH', 'telecom'],
    ['EDF', 'energie'], ['ENGIE', 'energie'], ['VEOLIA', 'energie'],
    ['PHARMACIE', 'sante'], ['CPAM', 'remboursements', 'credit'], ['AMELI', 'remboursements', 'credit'],
    ['CAF', 'aides', 'credit'], ['URSSAF', 'pro-urssaf', 'debit'], ['DGFIP', 'impots'], ['IMPOT', 'impots'],
    ['RETRAIT DAB', 'retrait'], ['LIVRET', 'epargne'], ['COTIS', 'banque', 'debit'], ['FRAIS', 'banque', 'debit'],
    ['MCDONALD', 'restaurants'], ['DELIVEROO', 'restaurants'], ['UBER EATS', 'restaurants'],
    ['AMAZON', 'shopping'], ['OVH', 'pro-hebergement'], ['HOSTINGER', 'pro-hebergement'], ['ANTHROPIC', 'pro-logiciels'],
    ['STEAM', 'loisirs'],
  ];

  function nouveau() {
    return {
      version: 1,
      comptes: [],
      categories: CATEGORIES_DEPART.map(([id, nom, type, couleur, usage = '']) => ({ id, nom, type, couleur, budget: null, usage })),
      operations: [],
      regles: REGLES_DEPART.map(([texte, categorie, sens = '']) => ({ id: nouvelId(), texte, sens, categorie, usage: '' })),
      ignorees: [],
    };
  }

  // Remet d'aplomb un fichier lu sur le disque (champs manquants, anciennes versions).
  function normaliser(d) {
    if (!d || typeof d !== 'object') return nouveau();
    d.version = 1;
    d.comptes = Array.isArray(d.comptes) ? d.comptes : [];
    d.categories = Array.isArray(d.categories) ? d.categories : nouveau().categories;
    d.operations = Array.isArray(d.operations) ? d.operations : [];
    d.regles = Array.isArray(d.regles) ? d.regles : [];
    d.ignorees = Array.isArray(d.ignorees) ? d.ignorees : [];
    for (const c of d.comptes) {
      if (!c.ref || typeof c.ref.montant !== 'number') c.ref = { montant: 0, date: '0000-00-00' };
      c.usage = c.usage === 'pro' ? 'pro' : 'perso';
    }
    for (const o of d.operations) { o.montant = Math.round(Number(o.montant) || 0); o.usage = o.usage === 'pro' ? 'pro' : 'perso'; if (o.categorie === undefined) o.categorie = null; }
    return d;
  }

  // --- Montants et dates ---
  // « -1 234,56 », « 1.234,56 », « +12.5 », « 12,50 € » → centimes. null si ce n'est pas un montant.
  function lireMontant(texte) {
    if (typeof texte === 'number') return Number.isFinite(texte) ? Math.round(texte * 100) : null;
    let t = String(texte ?? '').trim().replace(/[\s  €]|EUR/gi, '');
    if (!t) return null;
    let signe = 1;
    if (/^\(.*\)$/.test(t)) { signe = -1; t = t.slice(1, -1); }
    if (t.startsWith('-')) { signe = -signe; t = t.slice(1); } else if (t.startsWith('+')) t = t.slice(1);
    if (t.endsWith('-')) { signe = -signe; t = t.slice(0, -1); }
    // Le dernier séparateur suivi de 1 ou 2 chiffres est la virgule décimale ; les autres sont des milliers.
    const m = /^(\d{1,3}(?:[.,' ]\d{3})*|\d+)(?:[.,](\d{1,2}))?$/.exec(t);
    if (!m) return null;
    const entier = Number(m[1].replace(/[.,' ]/g, ''));
    const dec = m[2] ? Number(m[2].padEnd(2, '0')) : 0;
    return signe * (entier * 100 + dec);
  }

  const FMT = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
  const euros = (centimes) => FMT.format((centimes || 0) / 100);
  const eurosSigne = (centimes) => (centimes > 0 ? '+' : '') + euros(centimes);
  // Pour un champ de saisie : 1250 → « 12,50 ».
  const saisie = (centimes) => (centimes == null ? '' : ((centimes || 0) / 100).toFixed(2).replace('.', ','));

  // « 31/12/2026 », « 31/12/26 », « 2026-12-31 », « 31.12.2026 », « 20261231 » → « 2026-12-31 ».
  function lireDate(texte, ordre = 'auto') {
    const t = String(texte ?? '').trim();
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
    if (m) return valide(+m[1], +m[2], +m[3]);
    m = /^(\d{4})(\d{2})(\d{2})/.exec(t);
    if (m) return valide(+m[1], +m[2], +m[3]);
    m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(t);
    if (!m) return null;
    let an = +m[3];
    if (an < 100) an += 2000;
    // Les banques françaises écrivent jour/mois ; mois/jour seulement si on le demande.
    return ordre === 'mj' ? valide(an, +m[1], +m[2]) : valide(an, +m[2], +m[1]);
  }
  function valide(a, mo, j) {
    if (mo < 1 || mo > 12 || j < 1 || j > 31 || a < 1970 || a > 2100) return null;
    const d = new Date(Date.UTC(a, mo - 1, j));
    if (d.getUTCMonth() !== mo - 1) return null;
    return `${a}-${String(mo).padStart(2, '0')}-${String(j).padStart(2, '0')}`;
  }
  const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const nomMois = (mois) => { const [a, m] = mois.split('-'); return `${MOIS[+m - 1]} ${a}`; };
  const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  const moisCourt = (mois) => MOIS_COURTS[+mois.split('-')[1] - 1];
  const dateCourte = (iso) => { const [a, m, j] = iso.split('-'); return `${j}/${m}/${a}`; };
  const moisDe = (iso) => iso.slice(0, 7);
  function decalerMois(mois, n) {
    const [a, m] = mois.split('-').map(Number);
    const d = new Date(Date.UTC(a, m - 1 + n, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  }

  // --- Libellés et règles ---
  const normaliserTexte = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();

  // Une règle s'applique si le libellé contient son texte (sans tenir compte des accents ni des
  // majuscules) et si le sens (débit / crédit) correspond.
  function regleCorrespond(r, op) {
    if (!r.texte) return false;
    if (r.sens === 'debit' && op.montant >= 0) return false;
    if (r.sens === 'credit' && op.montant <= 0) return false;
    return normaliserTexte(op.libelle).includes(normaliserTexte(r.texte));
  }
  // La règle la plus précise gagne (le texte le plus long : « UBER EATS » avant « UBER »).
  function regleFor(d, op) {
    let best = null;
    for (const r of d.regles) if (regleCorrespond(r, op) && d.categories.some((c) => c.id === r.categorie) && (!best || r.texte.length > best.texte.length)) best = r;
    return best;
  }
  // L'usage qui va avec une catégorie : celle-ci peut l'imposer (catégories pro), sinon celui du compte.
  function usagePour(d, op, categorieId, usageRegle = '') {
    if (usageRegle) return usageRegle;
    const cat = d.categories.find((c) => c.id === categorieId);
    if (cat && cat.usage) return cat.usage;
    const compte = d.comptes.find((c) => c.id === op.compte);
    return compte ? compte.usage : 'perso';
  }
  // Classe les opérations « À classer » qu'une règle reconnaît. Renvoie le nombre d'opérations classées.
  function appliquerRegles(d, ops = d.operations) {
    let n = 0;
    for (const op of ops) {
      if (op.categorie) continue;
      const r = regleFor(d, op);
      if (!r) continue;
      op.categorie = r.categorie;
      op.usage = usagePour(d, op, r.categorie, r.usage);
      n++;
    }
    return n;
  }
  // Le mot-clé qu'on propose pour une règle tirée d'un libellé :
  // « CB CARREFOUR MARKET 12/11 » → « CARREFOUR MARKET », « PRLV SEPA FREE MOBILE » → « FREE MOBILE ».
  function motCle(libelle) {
    let t = normaliserTexte(libelle);
    t = t.replace(/^(PAIEMENT|PAIE|ACHAT)?\s*(PAR\s+)?(CB|CARTE|CARTE X?\d+)\s*/, '')
      .replace(/^(PRLV|PRELEVEMENT|PRELEV)\s*(SEPA)?\s*/, '')
      .replace(/^(VIR|VIREMENT|VIRT)\s*(SEPA|INST|INSTANTANE|RECU|EMIS|DE|EN FAVEUR DE)?\s*(RECU|EMIS|DE)?\s*/, '')
      .replace(/^(RETRAIT|RET)\s+DAB\s*/, 'RETRAIT DAB ');
    t = t.replace(/\b\d{1,2}[/.]\d{1,2}([/.]\d{2,4})?\b/g, ' ').replace(/\b[A-Z]*\d[A-Z\d]{4,}\b/g, ' ').replace(/\s+/g, ' ').trim();
    // Des mots qui se suivent (la règle cherche ce texte tel quel), jusqu'à deux mots qui comptent :
    // « RESTO LE COMPTOIR » garde le « LE », « FACT » et ce qui suit sont laissés.
    const PETITS = new Set(['LE', 'LA', 'LES', 'DE', 'DU', 'DES', 'ET', 'EN', 'AU', 'AUX', 'L', 'D', 'M', 'MME', 'MR']);
    const pris = [];
    let comptes = 0;
    for (const m of t.split(' ')) {
      if (/^(FACT|FACTURE|REF)$/.test(m) || /^\d+$/.test(m)) { if (comptes) break; continue; }
      if (!pris.length && PETITS.has(m)) continue;
      pris.push(m);
      if (!PETITS.has(m) && m.length > 1) comptes++;
      if (comptes === 2) break;
    }
    while (pris.length && PETITS.has(pris[pris.length - 1])) pris.pop();
    return pris.join(' ') || normaliserTexte(libelle).slice(0, 20);
  }

  // --- Calculs ---
  const estNeutre = (d, op) => d.categories.find((c) => c.id === op.categorie)?.type === 'neutre';
  const filtrerUsage = (ops, usage) => (usage === 'perso' || usage === 'pro' ? ops.filter((o) => o.usage === usage) : ops);

  // Le solde d'un compte se calcule depuis un point connu : ref = { montant, date }, le solde que la
  // banque affichait ce jour-là (opérations de ce jour comprises). Importer des opérations plus anciennes
  // ne change donc pas le solde d'aujourd'hui : elles étaient déjà dedans.
  // jusquA : le solde au soir de cette date (par défaut : avec toutes les opérations connues).
  function soldeCompte(d, compteId, jusquA = null) {
    const c = d.comptes.find((x) => x.id === compteId);
    if (!c) return 0;
    const ref = c.ref || { montant: 0, date: '0000-00-00' };
    let s = ref.montant;
    for (const o of d.operations) {
      if (o.compte !== compteId) continue;
      if (o.date > ref.date && (!jusquA || o.date <= jusquA)) s += o.montant;
      else if (jusquA && o.date > jusquA && o.date <= ref.date) s -= o.montant;
    }
    return s;
  }
  // Donner le solde d'un compte, aujourd'hui ou à la date d'un relevé : il devient le point connu.
  function fixerSolde(d, compteId, solde, date = new Date().toISOString().slice(0, 10)) {
    const c = d.comptes.find((x) => x.id === compteId);
    if (c) c.ref = { montant: solde, date };
  }

  // Entrées et sorties d'un mois (sans les virements entre tes comptes ni l'épargne).
  function bilanMois(d, mois, usage = 'tout') {
    const ops = filtrerUsage(d.operations.filter((o) => moisDe(o.date) === mois && !estNeutre(d, o)), usage);
    let entrees = 0, sorties = 0, aClasser = 0;
    for (const o of ops) {
      if (o.montant > 0) entrees += o.montant; else sorties -= o.montant;
      if (!o.categorie) aClasser++;
    }
    return { entrees, sorties, resultat: entrees - sorties, nombre: ops.length, aClasser };
  }

  // Les dépenses d'un mois par catégorie (un remboursement classé dans la même catégorie la diminue),
  // avec le budget de chaque catégorie. Trié du plus gros au plus petit.
  function depensesParCategorie(d, mois, usage = 'tout') {
    const ops = filtrerUsage(d.operations.filter((o) => moisDe(o.date) === mois), usage);
    const parCat = new Map();
    for (const o of ops) {
      const cat = d.categories.find((c) => c.id === o.categorie);
      if (cat && cat.type !== 'depense') continue;
      if (!cat && o.montant > 0) continue; // une entrée à classer n'est pas une dépense
      const id = cat ? cat.id : null;
      parCat.set(id, (parCat.get(id) || 0) - o.montant);
    }
    const lignes = [];
    for (const cat of d.categories.filter((c) => c.type === 'depense')) {
      const montant = parCat.get(cat.id) || 0;
      // Un budget sans dépense ne se montre que s'il concerne ce qu'on regarde (pas un budget perso dans la vue pro).
      const concerne = usage === 'tout' || cat.usage === usage || (usage === 'perso' && cat.usage !== 'pro');
      if (montant || (cat.budget && concerne)) lignes.push({ id: cat.id, nom: cat.nom, couleur: cat.couleur, montant, budget: cat.budget || null });
    }
    if (parCat.get(null)) lignes.push({ id: null, nom: 'À classer', couleur: '#6b7280', montant: parCat.get(null), budget: null });
    return lignes.sort((a, b) => b.montant - a.montant);
  }

  // Entrées / sorties des n derniers mois (pour le graphique).
  function historique(d, moisFin, n = 12, usage = 'tout') {
    const liste = [];
    for (let i = n - 1; i >= 0; i--) {
      const mois = decalerMois(moisFin, -i);
      const b = bilanMois(d, mois, usage);
      liste.push({ mois, entrees: b.entrees, sorties: b.sorties });
    }
    return liste;
  }

  // Le budget total (catégories qui en ont un) et ce qui est déjà dépensé dessus ce mois-ci.
  function budgetMois(d, mois, usage = 'tout') {
    const lignes = depensesParCategorie(d, mois, usage).filter((l) => l.budget);
    return { budget: lignes.reduce((s, l) => s + l.budget, 0), depense: lignes.reduce((s, l) => s + Math.max(0, l.montant), 0) };
  }

  // Les opérations filtrées pour la liste (récentes en premier).
  function chercher(d, { texte = '', compte = '', categorie = '', usage = '', mois = '' } = {}) {
    const t = normaliserTexte(texte);
    const montantCherche = lireMontant(texte);
    return d.operations.filter((o) => {
      if (compte && o.compte !== compte) return false;
      if (categorie === 'a-classer' ? o.categorie : categorie && o.categorie !== categorie) return false;
      if (usage && o.usage !== usage) return false;
      if (mois && moisDe(o.date) !== mois) return false;
      if (t && !normaliserTexte(`${o.libelle} ${o.note || ''}`).includes(t) && !(montantCherche != null && Math.abs(o.montant) === Math.abs(montantCherche))) return false;
      return true;
    }).sort((a, b) => (a.date === b.date ? (b.ordre || 0) - (a.ordre || 0) : a.date < b.date ? 1 : -1));
  }

  // --- Importer des opérations lues dans un relevé ---
  // lignes : [{ date, libelle, montant, cle? }]. Les opérations déjà présentes (même clé) sont sautées.
  // La clé d'une ligne sans identifiant de la banque : date + montant + libellé + son rang parmi
  // les lignes identiques du relevé (deux cafés le même jour au même prix restent deux opérations).
  function clesLignes(compteId, lignes) {
    const vues = new Map();
    return lignes.map((l) => {
      if (l.cle) return `${compteId}|id|${l.cle}`;
      const base = `${compteId}|${l.date}|${l.montant}|${normaliserTexte(l.libelle)}`;
      const n = (vues.get(base) || 0) + 1;
      vues.set(base, n);
      return `${base}|${n}`;
    });
  }
  function apercuImport(d, compteId, lignes) {
    // Déjà là, ou supprimée exprès (d.ignorees) : on ne la remet pas.
    const existantes = new Set([...d.operations.filter((o) => o.compte === compteId).map((o) => o.cle), ...(d.ignorees || [])]);
    const cles = clesLignes(compteId, lignes);
    const nouvelles = [];
    lignes.forEach((l, i) => { if (!existantes.has(cles[i])) nouvelles.push({ ...l, cle: cles[i] }); });
    const classables = nouvelles.filter((l) => regleFor(d, { ...l, compte: compteId })).length;
    return { total: lignes.length, nouvelles, doublons: lignes.length - nouvelles.length, classables };
  }
  function importer(d, compteId, lignes) {
    const { nouvelles, doublons } = apercuImport(d, compteId, lignes);
    const compte = d.comptes.find((c) => c.id === compteId);
    const base = Date.now();
    const ajoutees = nouvelles.map((l, i) => ({
      id: nouvelId(), compte: compteId, date: l.date, libelle: String(l.libelle || '').trim(), montant: l.montant,
      categorie: null, usage: compte ? compte.usage : 'perso', note: '', cle: l.cle, ordre: base + i,
    }));
    d.operations.push(...ajoutees);
    const classees = appliquerRegles(d, ajoutees);
    return { ajoutees: ajoutees.length, doublons, classees };
  }

  return {
    nouvelId, nouveau, normaliser, lireMontant, lireDate, euros, eurosSigne, saisie, nomMois, moisCourt, dateCourte, moisDe, decalerMois,
    normaliserTexte, regleCorrespond, regleFor, usagePour, appliquerRegles, motCle, estNeutre,
    soldeCompte, fixerSolde, bilanMois, depensesParCategorie, historique, budgetMois, chercher, apercuImport, importer,
  };
})();
