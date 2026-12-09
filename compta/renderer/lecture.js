// Lire un relevé bancaire : CSV (Caisse d'Épargne et la plupart des banques), OFX / QFX, QIF.
// Rien d'affiché ici : on rend des lignes { date, libelle, montant (centimes), note, cle? }.
// Testé dans verif/essais/fehu-compta.test.js.

const Lecture = (() => {
  // Les octets du fichier → texte. Les banques françaises écrivent souvent en Windows-1252 (« é »
  // sur un seul octet) : si ce n'est pas de l'UTF-8 valide, on lit en Windows-1252.
  function decoder(octets) {
    const u8 = octets instanceof Uint8Array ? octets : new Uint8Array(octets);
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(u8).replace(/^﻿/, '');
    } catch {
      return new TextDecoder('windows-1252').decode(u8);
    }
  }

  function format(nom, texte) {
    if (/<OFX>|OFXHEADER/i.test(texte.slice(0, 2000))) return 'ofx';
    if (/^!Type:/im.test(texte.slice(0, 200)) || /\.qif$/i.test(nom)) return 'qif';
    return 'csv';
  }

  // --- CSV ---
  function separateur(texte) {
    const lignes = texte.split(/\r?\n/).filter((l) => l.trim()).slice(0, 30);
    let best = ';', score = -1;
    for (const s of [';', ',', '\t', '|']) {
      const n = lignes.map((l) => l.split(s).length - 1);
      // Le bon séparateur revient souvent, et le même nombre de fois sur la plupart des lignes.
      const freq = new Map();
      for (const x of n) if (x > 0) freq.set(x, (freq.get(x) || 0) + 1);
      const sc = Math.max(0, ...freq.values()) * 10 + Math.max(0, ...freq.keys());
      if (sc > score) { score = sc; best = s; }
    }
    return best;
  }
  function lignesCsv(texte, sep) {
    const rows = [];
    let row = [], cell = '', q = false;
    for (let i = 0; i < texte.length; i++) {
      const ch = texte[i];
      if (q) {
        if (ch === '"') { if (texte[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
      } else if (ch === '"' && cell.trim() === '') { q = true; cell = ''; }
      else if (ch === sep) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && texte[i + 1] === '\n') i++;
        row.push(cell); cell = '';
        if (row.some((c) => c.trim() !== '')) rows.push(row.map((c) => c.trim()));
        row = [];
      } else cell += ch;
    }
    row.push(cell);
    if (row.some((c) => c.trim() !== '')) rows.push(row.map((c) => c.trim()));
    return rows;
  }
  const N = (t) => Modele.normaliserTexte(t);

  // Trouve la ligne des titres de colonnes : celle qui parle de « date », suivie de lignes qui commencent
  // par des dates. Ce qu'il y a au-dessus (numéro de compte, période, solde) est le préambule.
  function ligneTitres(rows) {
    for (let i = 0; i < Math.min(rows.length - 1, 40); i++) {
      if (!rows[i].some((c) => /DATE/.test(N(c)))) continue;
      // La ligne juste en dessous commence une opération (une date dans une de ses cases).
      if (rows[i + 1].some((c) => Modele.lireDate(c))) return i;
    }
    return -1;
  }

  // Devine quelle colonne est quoi d'après les titres.
  function deviner(titres) {
    const t = titres.map(N);
    const cherche = (...motifs) => {
      for (const m of motifs) { const i = t.findIndex((x) => m.test(x)); if (i >= 0) return i; }
      return -1;
    };
    const debit = cherche(/^DEBIT/, /DEBIT/);
    const credit = cherche(/^CREDIT/, /CREDIT/);
    const montant = cherche(/^MONTANT/, /MONTANT/, /^SOMME/, /AMOUNT/);
    return {
      date: cherche(/DATE (DE L'?)?OPERATION/, /DATE DE COMPTABILISATION/, /^DATE$/, /^DATE(?!.*VALEUR)/, /DATE/),
      libelle: cherche(/LIBELLE (DE L'?)?OPERATION/, /^LIBELLE$/, /^LIBELLE(?!.*SIMPLIFIE)/, /LIBELLE/, /INTITULE/, /DESCRIPTION/, /^OPERATION$/, /DETAIL/),
      detail: cherche(/INFORMATIONS? COMPLEMENTAIRES?/, /^DETAIL/, /COMPLEMENT/),
      montant: debit >= 0 && credit >= 0 && montant < 0 ? -1 : montant,
      debit: montant >= 0 ? -1 : debit,
      credit: montant >= 0 ? -1 : credit,
      ordreDate: 'jm',
    };
  }

  // Le solde annoncé dans le préambule (« Solde en fin de période ;; 1 234,56 »), s'il y en a un.
  function soldePreambule(rows, jusqua) {
    for (let i = 0; i < jusqua; i++) {
      if (!/SOLDE/.test(N(rows[i].join(' ')))) continue;
      const montants = rows[i].map((c) => Modele.lireMontant(c)).filter((m) => m != null);
      if (montants.length) return montants[montants.length - 1];
    }
    return null;
  }

  // Analyse un CSV : titres, colonnes devinées (ou celles données), lignes lues.
  function analyserCsv(texte, colonnes = null) {
    const sep = separateur(texte);
    const rows = lignesCsv(texte, sep);
    const h = ligneTitres(rows);
    const largeur = Math.max(0, ...rows.slice(Math.max(0, h)).map((r) => r.length));
    const titres = h >= 0 ? rows[h] : Array.from({ length: largeur }, (_, i) => `Colonne ${i + 1}`);
    const cols = colonnes && colonnes.date != null ? colonnes : (h >= 0 ? deviner(titres) : devinerSansTitres(rows));
    const donnees = rows.slice(h + 1);
    return { sep, titres, colonnes: cols, donnees, solde: soldePreambule(rows, Math.max(0, h)), ...lignesDepuis(donnees, cols) };
  }
  // Pas de titres : la première colonne qui contient des dates, la plus longue colonne de texte, et
  // la colonne de nombres.
  function devinerSansTitres(rows) {
    const echantillon = rows.slice(0, 20);
    const largeur = Math.max(0, ...echantillon.map((r) => r.length));
    const part = (i, f) => echantillon.filter((r) => f(r[i])).length / Math.max(1, echantillon.length);
    let date = -1, montant = -1, libelle = -1, long = 0;
    for (let i = 0; i < largeur; i++) {
      if (date < 0 && part(i, (c) => Modele.lireDate(c)) > 0.6) { date = i; continue; }
      if (montant < 0 && part(i, (c) => c && Modele.lireMontant(c) != null) > 0.6) { montant = i; continue; }
      const l = echantillon.reduce((s, r) => s + String(r[i] || '').length, 0);
      if (l > long) { long = l; libelle = i; }
    }
    return { date, libelle, detail: -1, montant, debit: -1, credit: -1, ordreDate: 'jm' };
  }

  function lignesDepuis(donnees, c) {
    const lignes = [], ignorees = [];
    for (const r of donnees) {
      const date = c.date >= 0 ? Modele.lireDate(r[c.date], c.ordreDate === 'mj' ? 'mj' : 'jm') : null;
      let montant = null;
      if (c.montant >= 0) montant = Modele.lireMontant(r[c.montant]);
      else {
        const d = c.debit >= 0 ? Modele.lireMontant(r[c.debit]) : null;
        const cr = c.credit >= 0 ? Modele.lireMontant(r[c.credit]) : null;
        if (d != null || cr != null) montant = (cr ? Math.abs(cr) : 0) - (d ? Math.abs(d) : 0);
      }
      const libelle = c.libelle >= 0 ? String(r[c.libelle] || '').replace(/\s+/g, ' ').trim() : '';
      if (!date || montant == null || (!libelle && !montant)) { ignorees.push(r); continue; }
      const detail = c.detail >= 0 && c.detail !== c.libelle ? String(r[c.detail] || '').replace(/\s+/g, ' ').trim() : '';
      lignes.push({ date, libelle: libelle || '(sans libellé)', montant, note: detail });
    }
    return { lignes, ignorees: ignorees.length };
  }

  // --- OFX / QFX (SGML ou XML) ---
  function analyserOfx(texte) {
    const champ = (bloc, tag) => {
      const m = new RegExp(`<${tag}>([^<\\r\\n]*)`, 'i').exec(bloc);
      return m ? m[1].trim() : '';
    };
    const lignes = [];
    for (const m of texte.matchAll(/<STMTTRN>([\s\S]*?)(?:<\/STMTTRN>|(?=<STMTTRN>)|<\/BANKTRANLIST>)/gi)) {
      const b = m[1];
      const date = Modele.lireDate(champ(b, 'DTPOSTED'));
      const montant = Modele.lireMontant(champ(b, 'TRNAMT'));
      if (!date || montant == null) continue;
      const nom = champ(b, 'NAME'), memo = champ(b, 'MEMO');
      const libelle = nom && memo && !N(nom).includes(N(memo)) && !N(memo).includes(N(nom)) ? `${nom} ${memo}` : (memo.length > nom.length ? memo : nom);
      const fitid = champ(b, 'FITID');
      lignes.push({ date, libelle: libelle.replace(/\s+/g, ' ').trim() || '(sans libellé)', montant, note: '', ...(fitid ? { cle: fitid } : {}) });
    }
    const bal = /<LEDGERBAL>[\s\S]*?<BALAMT>([^<\r\n]+)/i.exec(texte);
    return { lignes, ignorees: 0, solde: bal ? Modele.lireMontant(bal[1]) : null };
  }

  // --- QIF ---
  function analyserQif(texte) {
    const lignes = [];
    let cur = {};
    for (const brut of texte.split(/\r?\n/)) {
      const l = brut.trim();
      if (!l || l.startsWith('!')) continue;
      const k = l[0], v = l.slice(1).trim();
      if (k === '^') {
        const date = Modele.lireDate(cur.D || '');
        const montant = Modele.lireMontant(cur.T ?? cur.U ?? '');
        if (date && montant != null) lignes.push({ date, libelle: (cur.P || cur.M || '(sans libellé)').replace(/\s+/g, ' '), montant, note: cur.P && cur.M ? cur.M : '' });
        cur = {};
      } else cur[k] = v;
    }
    return { lignes, ignorees: 0, solde: null };
  }

  // Lit un fichier : { format, lignes, ignorees, solde, (csv : titres, colonnes, donnees) }.
  function lire(nom, texte, colonnes = null) {
    const f = format(nom, texte);
    if (f === 'ofx') return { format: 'ofx', ...analyserOfx(texte) };
    if (f === 'qif') return { format: 'qif', ...analyserQif(texte) };
    return { format: 'csv', ...analyserCsv(texte, colonnes) };
  }

  return { decoder, lire, lignesDepuis, analyserCsv };
})();
