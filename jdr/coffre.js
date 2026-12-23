// Völva 0.8 : les joueurs entre deux séances, par le coffre de la campagne sur le relais (relais/relais.js,
// le même que Saga 1.38).
//
// À la fin d'une séance (et à la demande), Völva dépose pour chaque joueur une copie de ce qu'il a le droit
// de voir (sa fiche, ses tableaux blancs, la fin du chat), chiffrée avec SA clé (AES-256-GCM) : le relais
// garde des octets qu'il ne sait pas lire. La page du joueur a reçu la clé et sa boîte en séance ; hors
// séance, elle relit la copie et y laisse ses changements (chiffrés de même), que Völva relève à la séance
// suivante et rejoue comme s'il les faisait en direct (avec les mêmes vérifications).
//
// Format chiffré (celui de WebCrypto) : iv (12 octets) · texte chiffré · étiquette (16 octets). Une
// proposition peut être compressée (gzip) avant d'être chiffrée (le navigateur du joueur le fait s'il sait).
//
//   creer({ log, donnees }) → { boites(campagneId, joueurs) , deposer({ base, campagne, copies }), relever({ base, campagne }) }

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const cleDe = (cle) => {
  const k = Buffer.from(String(cle || ''), 'base64url');
  if (k.length !== 32) throw new Error('clé de coffre invalide');
  return k;
};
function chiffrer(cle, texte) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', cleDe(cle), iv);
  const corps = Buffer.concat([c.update(Buffer.isBuffer(texte) ? texte : Buffer.from(String(texte), 'utf8')), c.final()]);
  return Buffer.concat([iv, corps, c.getAuthTag()]);
}
function dechiffrer(cle, octets) {
  const b = Buffer.from(octets);
  if (b.length < 29) throw new Error('trop court');
  const d = crypto.createDecipheriv('aes-256-gcm', cleDe(cle), b.subarray(0, 12));
  d.setAuthTag(b.subarray(b.length - 16));
  let clair = Buffer.concat([d.update(b.subarray(12, b.length - 16)), d.final()]);
  if (clair[0] === 0x1f && clair[1] === 0x8b) clair = zlib.gunzipSync(clair, { maxOutputLength: 4 * 1024 * 1024 });
  return clair.toString('utf8');
}

function creer({ log = () => {}, donnees }) {
  // Les boîtes et les clés, hors du dossier de la campagne (une copie partagée de la campagne ne les emporte pas).
  const fichier = () => path.join(donnees(), 'coffres.json');
  const lire = () => { try { const c = JSON.parse(fs.readFileSync(fichier(), 'utf8')); return c && typeof c === 'object' ? c : {}; } catch { return {}; } };
  function ecrire(c) {
    fs.writeFileSync(`${fichier()}.tmp`, JSON.stringify(c, null, 2));
    fs.renameSync(`${fichier()}.tmp`, fichier());
  }
  // La boîte de chaque joueur (créée la première fois) : { joueur: { boite, cle } }.
  function boites(campagneId, joueurs = []) {
    const tout = lire();
    const c = tout[campagneId] || (tout[campagneId] = {});
    let change = false;
    for (const j of joueurs) {
      if (!/^p[0-9a-f]{12}$/.test(String(j)) || c[j]) continue;
      c[j] = { boite: crypto.randomBytes(18).toString('base64url'), cle: crypto.randomBytes(32).toString('base64url') };
      change = true;
    }
    if (change) ecrire(tout);
    return c;
  }

  const adresse = (base, campagne, suite, extra = '') => `${base}/campagne/${encodeURIComponent(campagne.id)}${suite}?cs=${encodeURIComponent(campagne.secret)}${extra}`;
  const raison = async (r) => (await r.text().catch(() => '')).slice(0, 200) || `le relais répond ${r.status}`;

  // copies : [{ joueur, nom, json }] → { deposes: [noms], erreurs: [{ nom, erreur }], octets }
  async function deposer({ base, campagne, copies }) {
    const b = boites(campagne.id, copies.map((x) => x.joueur));
    const deposes = [], erreurs = [];
    let octets = 0;
    for (const x of copies) {
      try {
        const corps = chiffrer(b[x.joueur].cle, x.json);
        const r = await fetch(adresse(base, campagne, `/coffre/${encodeURIComponent(b[x.joueur].boite)}`), { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: corps });
        if (!r.ok) throw new Error(r.status === 404 ? 'le relais ne connaît pas encore cette campagne : ouvre une fois son lien sur le relais' : await raison(r));
        deposes.push(x.nom);
        octets += corps.length;
      } catch (err) { erreurs.push({ nom: x.nom, erreur: err.message }); }
    }
    if (deposes.length) log('INFO', `Coffre : copies déposées pour ${deposes.join(', ')} (${Math.round(octets / 1024)} Ko)`);
    for (const e of erreurs) log('AVERTISSEMENT', `Coffre : copie de ${e.nom} non déposée (${e.erreur})`);
    return { deposes, erreurs, octets };
  }

  // Les changements faits hors séance → [{ joueur, actions: [...] }] (dans l'ordre), puis effacés du relais.
  async function relever({ base, campagne }) {
    const r = await fetch(adresse(base, campagne, '/propositions'));
    if (!r.ok) throw new Error(await raison(r));
    const parBoite = await r.json();
    const b = boites(campagne.id);
    const joueurDe = new Map(Object.entries(b).map(([j, x]) => [x.boite, { joueur: j, cle: x.cle }]));
    const out = [], lues = [];
    for (const [boite, liste] of Object.entries(parBoite || {})) {
      lues.push(boite);
      const j = joueurDe.get(boite);
      if (!j || !Array.isArray(liste)) continue;
      const actions = [];
      for (const texte of liste) {
        try {
          const p = JSON.parse(dechiffrer(j.cle, Buffer.from(String(texte), 'base64url')));
          for (const a of Array.isArray(p?.actions) ? p.actions.slice(0, 200) : []) if (a && typeof a === 'object' && typeof a.type === 'string') actions.push(a);
        } catch { log('AVERTISSEMENT', 'Coffre : une proposition illisible (ignorée)'); }
      }
      if (actions.length) out.push({ joueur: j.joueur, actions });
    }
    if (lues.length) await fetch(adresse(base, campagne, '/propositions', `&boites=${lues.map(encodeURIComponent).join(',')}`), { method: 'DELETE' }).catch(() => {});
    return out;
  }

  return { boites, deposer, relever };
}

module.exports = { creer, chiffrer, dechiffrer };
