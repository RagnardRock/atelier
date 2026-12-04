// L'onglet Blocs : la bibliothèque de blocs de ton Bifrost (blocs fournis + « Mes blocs »), la même que
// dans Rune et le mode dev de Bifrost.
// - Insérer : un bloc fait dans Drög (il porte data-drog) revient en éléments Drög modifiables ;
//   un bloc fourni par Bifrost est gardé tel quel (nœud « bloc »), avec sa feuille (doc.bifrost.css).
// - Enregistrer : un cadre de la maquette part dans « Mes blocs » (Rendu.bloc : HTML flaggé + son style).

const Blocs = (() => {
  const api = window.drog;
  const E = () => App.etat;
  const CATEGORIES = [['entete', 'Entêtes'], ['contenu', 'Contenu'], ['images', 'Images'], ['contact', 'Contact'], ['pied', 'Pieds de page'], ['autres', 'Autres']];
  const s = { etat: null, blocs: null, erreur: '', recherche: '', charge: false, enCours: false };
  const propre = (m) => String(m || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

  async function charger(force = false) {
    if (s.enCours || (s.charge && !force)) return;
    s.enCours = true;
    s.erreur = '';
    try {
      s.etat = await api.bifrostEtat();
      s.blocs = s.etat.connecte ? await api.bifrostBlocs() : null;
    } catch (err) {
      s.erreur = propre(err.message);
    }
    s.charge = true;
    s.enCours = false;
    Panneaux.rendre();
  }

  function onglet() {
    if (!s.charge) { charger(); return el('p', { className: 'aide', textContent: 'Connexion à Bifrost…' }); }
    if (!s.etat || !s.etat.connecte) return connexion();
    const q = s.recherche.trim().toLowerCase();
    const recherche = el('input', { type: 'search', placeholder: 'Chercher un bloc…', value: s.recherche, oninput: () => { s.recherche = recherche.value; const l = liste(); $('#blocs-liste').replaceWith(l); } });
    const liste = () => {
      const out = el('div', { id: 'blocs-liste' });
      const tous = (s.blocs || []).filter((b) => !q || `${b.nom} ${b.description}`.toLowerCase().includes(q));
      const groupes = [['perso', 'Mes blocs'], ...CATEGORIES];
      for (const [cat, titre] of groupes) {
        const l = tous.filter((b) => (cat === 'perso' ? b.perso : !b.perso && b.categorie === cat));
        if (!l.length) continue;
        out.append(el('div', { className: 'sous-titre', textContent: titre }),
          ...l.map((b) => el('button', { className: 'bloc-ligne', title: `${b.description || b.nom}\nClic : l'insérer après la section choisie`, onclick: () => inserer(b) },
            el('span', { className: 'bloc-icone', textContent: b.icone || '▫️' }),
            el('span', { className: 'bloc-texte' }, el('b', { textContent: b.nom }), b.description ? el('small', { textContent: b.description }) : null))));
      }
      if (!out.children.length) out.append(el('p', { className: 'aide', textContent: q ? 'Aucun bloc ne correspond.' : 'Ta bibliothèque est vide.' }));
      return out;
    };
    return el('div', {},
      recherche, liste(),
      el('p', { className: 'aide', textContent: `Connecté à ${s.etat.serveur.replace(/^https:\/\//, '')}${s.etat.source === 'rune' ? ' (avec le compte de Rune)' : ''}. Pour ranger un cadre dans « Mes blocs » : choisis-le, puis Inspecteur › Enregistrer comme bloc.` }),
      el('div', { className: 'rangee' },
        el('button', { className: 'button small', onclick: () => charger(true) }, ico('refresh'), ' Actualiser'),
        s.etat.source === 'drog' ? el('button', { className: 'button small', onclick: async () => { await api.bifrostDeconnexion(); charger(true); } }, ico('sign-out'), ' Déconnexion') : null));
  }

  function connexion() {
    const e = s.etat || {};
    const serveur = el('input', { type: 'text', value: e.serveur || '', placeholder: 'https://bifrost.mon-domaine.fr' });
    const email = el('input', { type: 'email', value: e.email || '', placeholder: 'ton e-mail' });
    const mdp = el('input', { type: 'password', placeholder: 'mot de passe' });
    const code = el('input', { type: 'text', inputMode: 'numeric', placeholder: 'code à 6 chiffres', hidden: !s.codeRequis });
    const msg = el('p', { className: 'aide erreur', textContent: s.erreur, hidden: !s.erreur });
    const go = el('button', { className: 'button primary small large', textContent: 'Se connecter' });
    const valider = async () => {
      go.disabled = true;
      try {
        const r = await api.bifrostConnexion({ serveur: serveur.value, email: email.value.trim(), motDePasse: mdp.value, code: code.value });
        if (r && r.codeRequis) {
          s.codeRequis = true;
          code.hidden = false;
          code.focus();
          msg.textContent = r.message || 'Entre le code de ton application de double authentification.';
          msg.hidden = false;
          return;
        }
        s.codeRequis = false;
        await charger(true);
      } catch (err) {
        msg.textContent = propre(err.message);
        msg.hidden = false;
      } finally {
        go.disabled = false;
      }
    };
    go.addEventListener('click', valider);
    for (const i of [serveur, email, mdp, code]) i.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') valider(); });
    return el('div', { className: 'bifrost-connexion' },
      el('p', { className: 'aide', textContent: 'Connecte-toi à ton Bifrost pour retrouver tes blocs (les mêmes que dans Rune). Si Rune est déjà connecté, Drög utilise son compte.' }),
      Panneaux.champ('Adresse', serveur), Panneaux.champ('E-mail', email), Panneaux.champ('Mot de passe', mdp), code, msg, go);
  }

  // --- Insérer ---
  // Après la section choisie (ou à la fin de la page).
  function placeDInsertion() {
    const racine = App.page().racine;
    const sel = App.selection();
    let i = racine.enfants.length;
    if (sel) {
      const section = racine.enfants.find((x) => Doc.contient(x, sel.n.id));
      if (section) i = racine.enfants.indexOf(section) + 1;
    }
    return i;
  }

  // Les clés d'un bloc venu de Drög : son préfixe change s'il est déjà pris (comme Bifrost le fait).
  function renommerCles(n, pris) {
    const libre = new Map();
    const nouveau = (p) => {
      if (!pris.has(p)) return p;
      if (!libre.has(p)) { let k = 2; while (pris.has(`${p}-${k}`)) k++; libre.set(p, `${p}-${k}`); pris.add(`${p}-${k}`); }
      return libre.get(p);
    };
    const visiter = (x, dansListe) => {
      if (x.bf && x.bf.cle && !dansListe) { const [p, ...reste] = x.bf.cle.split('.'); x.bf.cle = [nouveau(p), ...reste].join('.'); }
      for (const e of x.enfants || []) visiter(e, dansListe || (x.bf && x.bf.type === 'liste'));
    };
    visiter(n, false);
  }

  function lireDrog(html) {
    const m = /^\s*<[a-z0-9]+[^>]*\sdata-drog="([^"]*)"/i.exec(html);
    if (!m) return null;
    try {
      const t = document.createElement('textarea');
      t.innerHTML = m[1];
      const d = JSON.parse(t.value);
      return d && d.drog === 1 && d.noeud ? d : null;
    } catch { return null; }
  }

  async function inserer(b) {
    const d = E().doc;
    let r;
    try {
      r = await api.bifrostPreparerBloc(b.id, Doc.clesPrises(d));
    } catch (err) {
      return notify(`Bloc illisible : ${propre(err.message)}`, 'error');
    }
    const drog = lireDrog(r.html);
    const i = placeDInsertion();
    App.changer(() => {
      let n;
      if (drog) {
        n = Doc.copier(drog.noeud);
        renommerCles(n, new Set(Doc.clesPrises(d)));
        for (const c of drog.couleurs || []) if (!d.couleurs.some((x) => x.id === c.id)) d.couleurs.push(c);
        if (n.type !== 'cadre') {
          const sct = Doc.section({ hauteur: 'auto' });
          n.x = 5; n.y = 40; n.l = 90;
          sct.enfants.push(n);
          n = sct;
        } else Object.assign(n, { largeur: 'remplir' });
        n = Doc.normaliser({ pages: [{ racine: { ...Doc.noeud('cadre'), enfants: [n] } }] }).pages[0].racine.enfants[0];
      } else {
        n = Doc.noeud('bloc', { nom: b.nom, source: b.nom, html: r.html, largeur: 'remplir' });
        if (r.fichiers && r.fichiers['assets/bifrost-blocs.css']) d.bifrost.css = r.fichiers['assets/bifrost-blocs.css'];
        if (r.fichiers && r.fichiers['assets/bifrost-attente.svg']) d.bifrost.attente = r.fichiers['assets/bifrost-attente.svg'];
      }
      App.page().racine.enfants.splice(i, 0, n);
      E().sel = n.id;
    });
    notify(drog ? `« ${b.nom} » ajouté (modifiable)` : `« ${b.nom} » ajouté`, 'success', 1800);
  }

  // --- Enregistrer un cadre dans « Mes blocs » ---
  async function enregistrer(n) {
    const etat = await api.bifrostEtat().catch(() => null);
    if (!etat || !etat.connecte) {
      Panneaux.ouvrirOnglet('blocs');
      return notify('Connecte-toi d\'abord à Bifrost (onglet Blocs)', 'error');
    }
    const r = await Dialogs.form({
      title: 'Enregistrer comme bloc',
      fields: [
        { key: 'nom', label: 'Nom', type: 'text', value: n.nom },
        { key: 'categorie', label: 'Rangé dans', type: 'select', value: n.balise === 'header' ? 'entete' : n.balise === 'footer' ? 'pied' : 'contenu', choices: CATEGORIES },
        { key: 'description', label: 'Description (facultative)', type: 'text', value: '' },
        { key: 'info', type: 'info', text: 'Le bloc garde sa mise en page, ses couleurs et ses clés Bifrost ; les photos deviennent des images d\'attente. Tu le retrouves dans Drög, Rune et le mode dev de Bifrost.' },
      ],
      okLabel: 'Enregistrer',
    });
    if (!r || !r.nom.trim()) return;
    try {
      const t = Doc.trouver(App.page().racine, n.id);
      const html = Rendu.bloc(E().doc, n, r.nom.trim(), Boolean(t && t.parent && t.parent.disposition === 'libre'));
      if (html.length > 300000) throw new Error('Ce bloc est trop gros pour Bifrost (300 ko au plus)');
      await api.bifrostEnregistrerBloc({ nom: r.nom.trim(), categorie: r.categorie, description: r.description.trim(), html });
      notify(`« ${r.nom.trim()} » est dans Mes blocs`, 'success', 2200);
      s.charge = false;
      if (s.blocs) charger(true);
    } catch (err) {
      notify(`Enregistrement impossible : ${propre(err.message)}`, 'error');
    }
  }

  return { onglet, enregistrer, inserer, lireDrog };
})();
