// Fehu : lire les relevés bancaires (CSV Caisse d'Épargne, OFX, QIF), classer par règles, calculer.
const test = require('node:test');
const assert = require('node:assert/strict');
const { charger } = require('../charger');

const { Modele, Lecture } = charger('compta/renderer', ['modele.js', 'lecture.js']);

const CE_NOUVEAU = [
  'Date de comptabilisation;Libelle simplifie;Libelle operation;Reference;Informations complementaires;Type operation;Categorie;Sous categorie;Debit;Credit;Date operation;Date de valeur;Pointage operation',
  '05/12/2026;CARREFOUR;CB CARREFOUR MARKET FACT 031226;;;Carte bancaire;Alimentation;Supermarché;-45,20;;03/12/2026;05/12/2026;0',
  '04/12/2026;CAF;VIR SEPA CAF DE LA LOIRE;REF1;PRESTATIONS;Virement reçu;Revenus;Allocations;;+312,00;04/12/2026;04/12/2026;0',
  '02/12/2026;FREE MOBILE;PRLV SEPA FREE MOBILE;;FACTURE 11/2026;Prélèvement;Téléphone;Mobile;-19,99;;02/12/2026;02/12/2026;0',
  '02/12/2026;"CAFE ""LE PETIT""";CB CAFE LE PETIT FACT 011226;;;Carte bancaire;;;-2,50;;01/12/2026;02/12/2026;0',
  '02/12/2026;"CAFE ""LE PETIT""";CB CAFE LE PETIT FACT 011226;;;Carte bancaire;;;-2,50;;01/12/2026;02/12/2026;0',
].join('\r\n');

const CE_ANCIEN = [
  'Code de la banque : 12345;Code de l\'agence : 00001;',
  'Date de début de téléchargement : 01/11/2026;Date de fin de téléchargement : 30/11/2026;',
  'Numéro de compte : 0123456;Type de compte : CPT DEPOT PART.;Devise : EUR;',
  'Solde en fin de période;;;;1 234,56',
  'Date;Numéro d\'opération;Libellé;Débit;Crédit;Détail;',
  '28/11/2026;ABC123;CB AMAZON EU;-19,99;;AMAZON PAYMENTS;',
  '27/11/2026;ABC124;VIR M DUPONT;;1 500,00;SITE VITRINE;',
].join('\n');

const OFX = `OFXHEADER:100
DATA:OFXSGML
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261203<TRNAMT>-45.20<FITID>F1<NAME>CB CARREFOUR<MEMO>MARKET 031226
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261204120000<TRNAMT>312.00<FITID>F2<NAME>VIR CAF
</BANKTRANLIST><LEDGERBAL><BALAMT>1024.50<DTASOF>20261205</LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

test('Fehu : montants et dates à la française', () => {
  assert.equal(Modele.lireMontant('-1 234,56'), -123456);
  assert.equal(Modele.lireMontant('1.234,56'), 123456);
  assert.equal(Modele.lireMontant('+12,5'), 1250);
  assert.equal(Modele.lireMontant('19.99'), 1999);
  assert.equal(Modele.lireMontant('12,00 €'), 1200);
  assert.equal(Modele.lireMontant('1 500,00'), 150000);
  assert.equal(Modele.lireMontant('abc'), null);
  assert.equal(Modele.lireMontant(''), null);
  assert.equal(Modele.lireDate('03/12/2026'), '2026-12-03');
  assert.equal(Modele.lireDate('03/12/26'), '2026-12-03');
  assert.equal(Modele.lireDate('20261203120000'), '2026-12-03');
  assert.equal(Modele.lireDate('31/02/2026'), null);
  assert.equal(Modele.lireDate('Date de début : 01/11/2026'), null);
});

test('Fehu : CSV de la Caisse d\'Épargne (format actuel)', () => {
  const r = Lecture.lire('releve.csv', CE_NOUVEAU);
  assert.equal(r.format, 'csv');
  assert.equal(r.titres[r.colonnes.date], 'Date operation');
  assert.equal(r.titres[r.colonnes.libelle], 'Libelle operation');
  assert.equal(r.lignes.length, 5);
  assert.deepEqual({ ...r.lignes[0] }, { date: '2026-12-03', libelle: 'CB CARREFOUR MARKET FACT 031226', montant: -4520, note: '' });
  assert.equal(r.lignes[1].montant, 31200);
  assert.equal(r.lignes[1].note, 'PRESTATIONS');
});

test('Fehu : CSV de la Caisse d\'Épargne (ancien format, préambule et solde)', () => {
  const texte = Lecture.decoder(new Uint8Array(Buffer.from(CE_ANCIEN, 'latin1')));
  assert.match(texte, /Numéro de compte/);
  const r = Lecture.lire('releve.csv', texte);
  assert.equal(r.solde, 123456);
  assert.equal(r.lignes.length, 2);
  assert.equal(r.lignes[1].montant, 150000);
  assert.equal(r.lignes[1].libelle, 'VIR M DUPONT');
});

test('Fehu : OFX (identifiants de la banque, solde)', () => {
  const r = Lecture.lire('releve.ofx', OFX);
  assert.equal(r.format, 'ofx');
  assert.equal(r.lignes.length, 2);
  assert.equal(r.lignes[0].libelle, 'CB CARREFOUR MARKET 031226');
  assert.equal(r.lignes[0].cle, 'F1');
  assert.equal(r.lignes[1].date, '2026-12-04');
  assert.equal(r.solde, 102450);
});

test('Fehu : import sans doublon, classement par les règles, usage pro', () => {
  const d = Modele.nouveau();
  d.comptes.push({ id: 'cpt', nom: 'Compte courant', usage: 'perso' });
  const { lignes } = Lecture.lire('releve.csv', CE_NOUVEAU);
  const r1 = Modele.importer(d, 'cpt', lignes);
  assert.equal(r1.ajoutees, 5); // les deux cafés identiques restent deux opérations
  assert.equal(r1.classees, 3); // Carrefour, CAF, Free mobile
  const r2 = Modele.importer(d, 'cpt', lignes);
  assert.equal(r2.ajoutees, 0);
  assert.equal(r2.doublons, 5);
  // Une opération supprimée exprès ne revient pas au prochain import.
  const cafe = d.operations.find((o) => /CAFE/.test(o.libelle));
  d.ignorees.push(cafe.cle);
  d.operations = d.operations.filter((o) => o !== cafe);
  assert.equal(Modele.importer(d, 'cpt', lignes).ajoutees, 0);
  const caf = d.operations.find((o) => /CAF DE/.test(o.libelle));
  assert.equal(caf.categorie, 'aides');
  // Une catégorie pro rend l'opération pro, même sur le compte perso.
  d.operations.push({ id: 'u', compte: 'cpt', date: '2026-12-06', libelle: 'PRLV URSSAF RHONE ALPES', montant: -8000, categorie: null, usage: 'perso' });
  Modele.appliquerRegles(d);
  assert.equal(d.operations.find((o) => o.id === 'u').usage, 'pro');
  // La règle la plus précise gagne.
  d.regles.push({ id: 'x', texte: 'UBER EATS', sens: '', categorie: 'restaurants', usage: '' });
  assert.equal(Modele.regleFor(d, { libelle: 'CB UBER EATS PARIS', montant: -1500 }).categorie, 'restaurants');
});

test('Fehu : soldes, bilan du mois, dépenses par catégorie, budget', () => {
  const d = Modele.nouveau();
  d.comptes.push({ id: 'a', nom: 'Courant', usage: 'perso' }, { id: 'b', nom: 'Livret', usage: 'perso' });
  Modele.normaliser(d);
  const op = (compte, date, libelle, montant, categorie) => d.operations.push({ id: Modele.nouvelId(), compte, date, libelle, montant, categorie, usage: 'perso' });
  op('a', '2026-12-01', 'SALAIRE', 200000, 'salaire');
  op('a', '2026-12-03', 'CARREFOUR', -8000, 'courses');
  op('a', '2026-12-10', 'CARREFOUR REMBOURSEMENT', 1000, 'courses');
  op('a', '2026-12-05', 'VIR LIVRET', -50000, 'virement-interne');
  op('b', '2026-12-05', 'VIR DEPUIS COURANT', 50000, 'virement-interne');
  op('a', '2026-12-07', 'BIDULE', -1234, null);
  op('a', '2026-11-28', 'CARREFOUR', -3000, 'courses');
  Modele.fixerSolde(d, 'a', 100000, '2026-12-10');
  assert.equal(Modele.soldeCompte(d, 'a'), 100000);
  assert.equal(Modele.soldeCompte(d, 'a', '2026-12-07'), 99000); // avant le remboursement du 10
  // Une opération plus ancienne importée ensuite ne change pas le solde du jour (elle y était déjà).
  op('a', '2026-10-02', 'VIEUX', -5000, 'divers');
  assert.equal(Modele.soldeCompte(d, 'a'), 100000);
  // Une opération plus récente, oui.
  op('a', '2026-12-12', 'NOUVEAU', -2500, 'divers');
  assert.equal(Modele.soldeCompte(d, 'a'), 97500);
  d.operations = d.operations.filter((o) => !['VIEUX', 'NOUVEAU'].includes(o.libelle));
  const b = Modele.bilanMois(d, '2026-12');
  assert.equal(b.entrees, 201000);
  assert.equal(b.sorties, 9234);
  assert.equal(b.aClasser, 1);
  d.categories.find((c) => c.id === 'courses').budget = 30000;
  const lignes = Modele.depensesParCategorie(d, '2026-12');
  const courses = lignes.find((l) => l.id === 'courses');
  assert.equal(courses.montant, 7000);
  assert.equal(courses.budget, 30000);
  assert.equal(lignes.find((l) => l.id === null).montant, 1234);
  assert.deepEqual({ ...Modele.budgetMois(d, '2026-12') }, { budget: 30000, depense: 7000 });
  assert.equal(Modele.budgetMois(d, '2026-12', 'pro').budget, 0); // le budget des courses n'est pas du pro
  const h = Modele.historique(d, '2026-12', 2);
  assert.equal(h[0].mois, '2026-11');
  assert.equal(h[0].sorties, 3000);
});

test('Fehu : mot-clé proposé pour une règle', () => {
  assert.equal(Modele.motCle('CB CARREFOUR MARKET FACT 031226'), 'CARREFOUR MARKET');
  assert.equal(Modele.motCle('PRLV SEPA FREE MOBILE'), 'FREE MOBILE');
  assert.equal(Modele.motCle('VIR SEPA RECU M DUPONT'), 'DUPONT');
  assert.equal(Modele.motCle('CB RESTO LE COMPTOIR FACT 0712'), 'RESTO LE COMPTOIR');
  assert.equal(Modele.motCle('CB LIDL FACT 0312'), 'LIDL');
});
