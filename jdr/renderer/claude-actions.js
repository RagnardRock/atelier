// Ce que Loki peut faire dans Völva (panneau commun, ../commun/claude-panneau.js).
//
// Chaque action est décrite pour Loki (description, paramètres) et faite ici, dans la fenêtre, avec
// les mêmes fonctions que les boutons du hub. Les actions « lecture » (campagne, chercher, lire, aide,
// regles, macros, lancer, montrer) ne demandent pas la permission ; les autres affichent la carte
// Autoriser / Refuser. Ce que Loki crée se voit tout de suite dans la fenêtre.
//
// Un élément se désigne par sa clé : fiches:<id>, notes:<id>, tables:<id>, medias:<fichier>,
// et aussi macros:<id>, cartes:<id>, seances:<id>, scenes:<id>, tableaux:<id>.

(() => {
  const B = Biblio;
  const camp = () => {
    const c = App.etat.camp;
    if (!c) throw new Error('Aucune campagne ouverte dans Völva. Demande au MJ d\'en ouvrir une (écran d\'accueil).');
    return c;
  };
  const ctx = () => App.ctx;
  const montrer = (cle) => { const e = App.trouver(cle); if (e) { App.etat.vue = 'biblio'; App.etat.sel = cle; ctx().rafraichir(); } };
  const json = (o) => JSON.stringify(o);
  const texteCourt = (t, n = 160) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n)}…` : s; };
  const SORTES_FICHES = ['pj', 'pnj', 'monstre', 'objet'];

  function objetDe(cle) {
    const c = camp();
    const i = String(cle || '').indexOf(':');
    if (i < 0) throw new Error(`Clé « ${cle} » : écris-la comme fiches:<id>, notes:<id>, tables:<id>, medias:<fichier>, macros:<id>, cartes:<id>, seances:<id>, scenes:<id> ou tableaux:<id>.`);
    const g = cle.slice(0, i), id = cle.slice(i + 1);
    if (g === 'medias') { const m = c.medias.find((x) => x.fichier === id); if (m) return { g, o: m }; }
    else if (Array.isArray(c[g])) { const o = c[g].find((x) => x.id === id); if (o) return { g, o }; }
    throw new Error(`Rien ne porte la clé « ${cle} ». Cherche d'abord avec l'action chercher.`);
  }
  const dossierDe = (d) => {
    const x = B.dossier(d);
    if (x) { const m = camp().meta; if (!(m.dossiers || []).includes(x)) { m.dossiers = [...(m.dossiers || []), x]; ctx().api.ecrireMeta(m).catch(() => {}); } }
    return x;
  };
  const visible = (v) => (v === 'tous' ? 'tous' : 'mj');
  const lignesTable = (l) => (Array.isArray(l) ? l : []).map((x) => (typeof x === 'string' ? { texte: x, poids: 1 } : { texte: String(x.texte || ''), poids: Math.max(1, Math.round(Number(x.poids) || 1)) })).filter((x) => x.texte.trim()).slice(0, 500);

  // --- Décrire ---
  function decrireFiche(f) {
    const { id, ...reste } = f;
    return `Fiche ${f.sorte} « ${f.nom} » (clé fiches:${id}) :\n${json(reste)}`;
  }
  function decrireObjet(g, o) {
    if (g === 'fiches') return decrireFiche(o);
    if (g === 'notes') return `Note « ${o.nom} » (clé notes:${o.id}), dossier « ${o.dossier} », étiquettes ${o.tags.join(', ') || '—'}, visible : ${o.visible}.\n---\n${o.texte}`;
    if (g === 'tables') return `Table « ${o.nom} » (clé tables:${o.id}, dé ${B.deTable(o)}), visible : ${o.visible} :\n${o.lignes.map((l, i) => `${B.plages(o)[i]}. ${l.texte}`).join('\n')}`;
    if (g === 'medias') return `Média « ${B.nomMedia(o)} » (${B.sorteMedia(o.fichier)}, fichier ${o.fichier}), visible : ${o.visible || 'mj'}.`;
    if (g === 'tableaux') {
      const refNom = (cle) => { try { const { g: gg, o: oo } = objetDe(cle); return gg === 'medias' ? B.nomMedia(oo) : oo.nom; } catch { return cle; } };
      const nomEl = (e) => (e.sorte === 'ref' ? `[${refNom(e.ref)}]` : `« ${texteCourt(e.texte, 80)} »`);
      const parId = new Map(o.elements.map((e) => [e.id, e]));
      return [`Tableau « ${o.nom} » (clé tableaux:${o.id})${o.proprietaire ? ` de ${Seance.nomJoueur(o.proprietaire)}` : ''} : ${o.elements.length} cartes, ${o.liens.length} liens, ${o.traits.length} traits.`,
        ...o.elements.map((e) => `- ${e.sorte} ${nomEl(e)} en (${Math.round(e.x)}, ${Math.round(e.y)})`),
        ...o.liens.map((l) => `- lien ${nomEl(parId.get(l.de) || {})} → ${nomEl(parId.get(l.a) || {})}${l.texte ? ` : ${l.texte}` : ''}`)].join('\n');
    }
    if (g === 'cartes') return `Carte « ${o.nom} » (clé cartes:${o.id}) : image ${o.image || '—'}, ${o.grille?.active === false ? 'jeu libre' : `grille de ${o.grille?.taille || '?'} px`}, ${o.murs?.length || 0} murs, ${o.portes?.length || 0} portes, ${o.pieces?.length || 0} pièces.`;
    if (g === 'scenes') return `Scène « ${o.nom} » (clé scenes:${o.id}) : carte ${o.carte || '—'}, ${o.pions?.length || 0} pions${o.musique ? `, musique ${o.musique}` : ''}.\n${o.notes ? `Notes : ${o.notes}` : ''}`;
    if (g === 'seances') {
      const sc = (id) => camp().scenes.find((s) => s.id === id)?.nom || id;
      return `Séance « ${o.nom} » (clé seances:${o.id}), ${o.date || 'sans date'}, état ${o.etat}. Scènes : ${o.scenes.map((s) => `${sc(s)}${o.jouees.includes(s) ? ' (jouée)' : ''}`).join(', ') || '—'}.\nNotes : ${o.notes || '—'}\nJournal : ${o.journal.length} lignes${o.journal.length ? `, dont les dernières :\n${o.journal.slice(-30).map((j) => `  [${j.sorte}] ${j.de ? `${j.de} : ` : ''}${j.texte}`).join('\n')}` : ''}`;
    }
    if (g === 'macros') return `Macro « ${o.nom} » (clé macros:${o.id}) :\n${json(o)}`;
    return json(o);
  }

  ClaudePanneau.actions({
    campagne: {
      lecture: true, icone: 'home', libelle: () => 'Regarde la campagne',
      description: 'Vue d\'ensemble de la campagne ouverte : nom, description, nombre d\'éléments, dossiers de la bibliothèque, règles, séances et scènes, cartes, tableaux, équipe, et ce qui est affiché à l\'écran. Commence par là.',
      faire: () => {
        const c = camp();
        const n = B.compter(B.elements(c));
        const sc = (id) => c.scenes.find((s) => s.id === id)?.nom || id;
        return [
          `Campagne « ${c.meta.nom} » (${c.meta.description || 'sans description'}).`,
          `Bibliothèque : ${n.pj} PJ, ${n.pnj} PNJ, ${n.monstre} monstres, ${n.objet} objets, ${n.note} notes, ${n.table} tables, ${n.medias} médias.`,
          `Dossiers : ${B.tousDossiers(B.elements(c), c.meta.dossiers || []).join(' · ') || '(aucun)'}.`,
          `Règles : ${c.regles.nom} ; caractéristiques ${c.regles.caracs.map((x) => `@${x.cle}`).join(' ')} ; ${c.regles.variables.length} variables, ${c.regles.jets.length} jets, ${c.regles.etats.length} états ; ${c.modeles.champs.length} champs dans le modèle de fiche.`,
          `Macros : ${c.macros.map((m) => m.nom).join(', ') || '—'}.`,
          `Séances : ${c.seances.map((s) => `${s.nom} (seances:${s.id}, ${s.date || 'sans date'}, ${s.etat}, scènes ${s.scenes.map(sc).join(' / ') || '—'})`).join(' ; ') || '—'}.`,
          `Cartes : ${c.cartes.map((x) => `${x.nom} (cartes:${x.id})`).join(', ') || '—'}.`,
          `Tableaux : ${c.tableaux.map((t) => `${t.nom} (tableaux:${t.id}${t.proprietaire ? `, de ${Seance.nomJoueur(t.proprietaire)}` : ''})`).join(', ') || '—'}.`,
          `Suivi : nous sommes le ${Suivi.dateTexte(c.suivi.calendrier.date, c.suivi.calendrier)} ; quêtes ${c.suivi.quetes.map((q) => `${q.nom} (${Suivi.ETIQUETTE[q.etat]}, ${q.visible}${q.objectifs.length ? `, ${q.objectifs.filter((o) => o.fait).length}/${q.objectifs.length} objectifs` : ''})`).join(' ; ') || '—'} ; factions ${c.suivi.factions.map((f) => `${f.nom} (${Suivi.ATTITUDE[f.attitude]})`).join(', ') || '—'} ; événements à venir ${c.suivi.calendrier.evenements.filter((e) => Suivi.comparer(e, c.suivi.calendrier.date) >= 0).map((e) => `${Suivi.dateTexte(e, c.suivi.calendrier)} : ${e.texte}`).join(' ; ') || '—'}.`,
          `Équipe : ${(c.meta.equipe || []).map((x) => `${x.nom}${x.fiche ? ` joue ${c.fiches.find((f) => f.id === x.fiche)?.nom || '?'}` : ''}`).join(', ') || '—'}.`,
          `À l'écran : section ${App.etat.vue}${App.etat.sel ? `, élément ${App.etat.sel}` : ''}${Seance.enCours ? ' — une séance est en cours' : ''}.`,
        ].join('\n');
      },
    },
    chercher: {
      lecture: true, icone: 'search', libelle: (a) => `Cherche ${a.texte ? `« ${a.texte} »` : 'dans la bibliothèque'}`,
      description: 'Cherche dans la bibliothèque (nom, dossier, étiquettes, et le texte des notes et fiches). Renvoie les clés à donner aux autres actions.',
      schema: { type: 'object', properties: { texte: { type: 'string', description: 'Mots à chercher (vide : tout).' }, sorte: { type: 'string', enum: ['pj', 'pnj', 'monstre', 'objet', 'note', 'table', 'image', 'musique', 'video', 'document'] }, dossier: { type: 'string' } } },
      faire: (a) => {
        const q = B.sansAccents(String(a.texte || '')).toLowerCase().split(/\s+/).filter(Boolean);
        const tout = B.elements(camp()).filter((e) => (!a.sorte || e.sorte === a.sorte) && (!a.dossier || e.dossier === B.dossier(a.dossier) || e.dossier.startsWith(`${B.dossier(a.dossier)}/`)))
          .filter((e) => { const t = B.sansAccents(`${e.nom} ${e.dossier} ${e.tags.join(' ')} ${e.ref.texte || ''} ${e.ref.notes || ''} ${e.ref.resume || ''}`).toLowerCase(); return q.every((m) => t.includes(m)); });
        if (!tout.length) return 'Rien ne correspond.';
        return `${tout.length} élément(s)${tout.length > 150 ? ' (les 150 premiers)' : ''} :\n${tout.slice(0, 150).map((e) => `- ${e.cle} · ${e.sorte} · ${e.nom}${e.dossier ? ` · ${e.dossier}` : ''}${e.ref.visible === 'tous' ? ' · visible des joueurs' : ''}`).join('\n')}`;
      },
    },
    lire: {
      lecture: true, icone: 'eye', libelle: (a) => `Lit ${a.cle}`,
      description: 'Lit un élément en entier par sa clé : fiche (tous ses champs), note (Markdown), table (ses lignes), média, macro (ses blocs), carte, scène, séance (notes et journal), tableau (cartes et liens).',
      schema: { type: 'object', properties: { cle: { type: 'string' } }, required: ['cle'] },
      faire: (a) => { const { g, o } = objetDe(a.cle); return decrireObjet(g, o); },
    },
    aide: {
      lecture: true, icone: 'question', libelle: (a) => (a.page ? `Lit l'aide : ${a.page}` : a.texte ? `Cherche « ${a.texte} » dans l'aide` : 'Regarde le sommaire de l\'aide'),
      description: 'L\'aide de Völva (le mode d\'emploi du MJ et des joueurs, celui que F1 ouvre). Sans rien : le sommaire. texte : les pages qui en parlent, avec les lignes trouvées. page (son id) : la page entière, en Markdown. ouvrir : montre aussi cette page au MJ dans la fenêtre d\'aide.',
      schema: { type: 'object', properties: { page: { type: 'string', description: 'Id de la page (voir le sommaire).' }, texte: { type: 'string', description: 'Mots à chercher.' }, ouvrir: { type: 'boolean' } } },
      faire: (a) => {
        const pages = typeof AIDE_PAGES !== 'undefined' ? AIDE_PAGES : [];
        if (a.page) {
          const p = pages.find((x) => x.id === a.page) || pages.find((x) => B.sansAccents(x.titre).toLowerCase() === B.sansAccents(a.page).toLowerCase());
          if (!p) throw new Error(`Pas de page « ${a.page} ». Pages : ${pages.map((x) => x.id).join(', ')}.`);
          if (a.ouvrir) Aide.ouvrir(p.id);
          return p.md;
        }
        if (a.texte) {
          const q = B.sansAccents(String(a.texte)).toLowerCase().split(/\s+/).filter(Boolean);
          const res = pages.map((p) => ({ p, lignes: p.md.split('\n').filter((l) => { const s = B.sansAccents(l).toLowerCase(); return q.some((m) => s.includes(m)); }) }))
            .filter((r) => r.lignes.length && q.every((m) => B.sansAccents(r.p.md).toLowerCase().includes(m)));
          if (!res.length) return 'Rien dans l\'aide.';
          return res.map((r) => `## ${r.p.titre} (page ${r.p.id})\n${r.lignes.slice(0, 12).map((l) => `> ${texteCourt(l, 300)}`).join('\n')}`).join('\n\n');
        }
        return `Pages de l'aide :\n${pages.map((p) => `- ${p.id} · ${p.titre} : ${p.md.split('\n').filter((l) => /^## /.test(l)).map((l) => l.slice(3)).join(', ')}`).join('\n')}`;
      },
    },
    regles: {
      lecture: true, icone: 'law', libelle: () => 'Regarde les règles',
      description: 'Les règles de la campagne (caractéristiques, variables et leurs formules, jets, états, initiative), le modèle de fiche (champs en plus) et toutes les @variables utilisables dans les formules.',
      faire: () => {
        const c = camp();
        return `Règles :\n${json(c.regles)}\n\nModèle de fiche (champs) :\n${json(c.modeles.champs)}\n\nVariables d'une fiche PJ : ${Regles.nomsVariables(c.regles, c.modeles, 'pj').map((v) => `@${v.cle}`).join(' ')}`;
      },
    },
    macros: {
      lecture: true, icone: 'zap', libelle: () => 'Regarde les macros',
      description: 'Toutes les macros de la campagne avec leurs blocs.',
      faire: () => json(camp().macros),
    },
    lancer: {
      lecture: true, icone: 'symbol-event', libelle: (a) => `Lance ${a.formule}`,
      description: 'Vérifie et lance une formule comme Völva (dés, @variables d\'une fiche si tu en donnes une). Le résultat n\'est montré qu\'à toi et au MJ, pas aux joueurs.',
      schema: { type: 'object', properties: { formule: { type: 'string' }, fiche: { type: 'string', description: 'Clé fiches:<id> pour les @variables.' } }, required: ['formule'] },
      faire: (a) => {
        const c = camp();
        const f = a.fiche ? objetDe(a.fiche).o : {};
        const r = Formules.evaluer(String(a.formule), { variable: (n) => Regles.contexte(f, c.regles, c.modeles, { nom: f.nom || '' }).variable(n) });
        return `${Formules.joli(r.total)}  (${r.detail})`;
      },
    },
    montrer: {
      lecture: true, icone: 'go-to-file', libelle: (a) => `Montre ${a.cle || a.section}`,
      description: 'Montre au MJ un élément de la bibliothèque (clé) ou une section du hub (accueil, biblio, seances, cartes, tableaux, regles, macros, joueurs).',
      schema: { type: 'object', properties: { cle: { type: 'string' }, section: { type: 'string', enum: ['accueil', 'biblio', 'seances', 'cartes', 'tableaux', 'regles', 'macros', 'joueurs'] } } },
      faire: (a) => {
        if (a.cle) { const { g, o } = objetDe(a.cle); if (['fiches', 'notes', 'tables', 'medias'].includes(g)) montrer(a.cle); else if (g === 'tableaux') { VueTableaux.ouvrir(o.id); App.etat.vue = 'tableaux'; ctx().rafraichir(); } else { App.etat.vue = g === 'scenes' ? 'seances' : g; ctx().rafraichir(); } return 'Montré.'; }
        if (a.section) { App.etat.vue = a.section; ctx().rafraichir(); return 'Montré.'; }
        return 'Donne une clé ou une section.';
      },
    },

    creer_fiche: {
      icone: 'person-add', libelle: (a) => `Crée la fiche « ${a.nom} »`,
      description: 'Crée une fiche (pj, pnj, monstre ou objet). champs : tout ce qu\'une fiche peut avoir — resume, notes, carac { for, dex, con, int, sag, cha, et celles des règles }, pv, pv_max, ca, vitesse, niveau, classe, joueur (PJ), role (PNJ), fp et nombre (monstre), valeurs { cle: valeur } pour les champs du modèle, tags, image (fichier d\'un média), visible (mj | tous). Objet : prix, poids, jet (dégâts, « 1d8 + @mod_for »). PJ/PNJ/monstre : inventaire [{ ref (id d\'une fiche objet), nom, quantite, equipe }], or, capacites [{ ref (id d\'une note ou fiche), nom, sorte (sort|aptitude|pouvoir|autre), jet, max (utilisations, 0 = illimité), restant, recharge (court|long|"") }].',
      schema: { type: 'object', properties: { sorte: { type: 'string', enum: SORTES_FICHES }, nom: { type: 'string' }, dossier: { type: 'string' }, champs: { type: 'object' } }, required: ['sorte', 'nom'] },
      faire: async (a) => {
        if (!SORTES_FICHES.includes(a.sorte)) throw new Error('sorte : pj, pnj, monstre ou objet.');
        const base = B.ficheVide(a.sorte, String(a.nom), dossierDe(a.dossier));
        const ch = a.champs && typeof a.champs === 'object' ? a.champs : {};
        const f = { ...base, ...ch, sorte: a.sorte, nom: String(a.nom), dossier: dossierDe(a.dossier), carac: { ...base.carac, ...(ch.carac || {}) }, visible: visible(ch.visible) };
        const cle = await App.ajouter('fiches', f, true);
        return `Fiche créée : ${cle}.`;
      },
    },
    modifier_fiche: {
      icone: 'edit', libelle: (a) => `Modifie ${a.cle}`,
      description: 'Change des champs d\'une fiche (mêmes champs que creer_fiche). carac et valeurs sont fusionnées avec celles d\'avant ; le reste est remplacé.',
      schema: { type: 'object', properties: { cle: { type: 'string' }, champs: { type: 'object' } }, required: ['cle', 'champs'] },
      faire: (a) => {
        const { g, o } = objetDe(a.cle);
        if (g !== 'fiches') throw new Error('Ce n\'est pas une fiche.');
        const ch = { ...(a.champs || {}) };
        delete ch.id; delete ch.sorte;
        if (ch.dossier !== undefined) ch.dossier = dossierDe(ch.dossier);
        if (ch.visible !== undefined) ch.visible = visible(ch.visible);
        const n = B.normFiche({ ...o, ...ch, carac: { ...(o.carac || {}), ...(ch.carac || {}) }, valeurs: { ...(o.valeurs || {}), ...(ch.valeurs || {}) } });
        Object.assign(o, n, { id: o.id });
        App.sauver(App.trouver(a.cle));
        montrer(a.cle);
        return 'Fiche modifiée.';
      },
    },
    creer_note: {
      icone: 'note', libelle: (a) => `Écrit la note « ${a.nom} »`,
      description: 'Crée une note en Markdown (titres #, **gras**, listes, [[Nom]] pour un lien interne).',
      schema: { type: 'object', properties: { nom: { type: 'string' }, texte: { type: 'string' }, dossier: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } }, visible: { type: 'string', enum: ['mj', 'tous'] } }, required: ['nom', 'texte'] },
      faire: async (a) => `Note créée : ${await App.ajouter('notes', { nom: String(a.nom), texte: String(a.texte), dossier: dossierDe(a.dossier), tags: a.tags || [], visible: visible(a.visible) }, true)}.`,
    },
    modifier_note: {
      icone: 'edit', libelle: (a) => `Modifie ${a.cle}`,
      description: 'Change une note : texte (remplace tout), ou ajouter (mis à la fin), nom, dossier, tags, visible.',
      schema: { type: 'object', properties: { cle: { type: 'string' }, texte: { type: 'string' }, ajouter: { type: 'string' }, nom: { type: 'string' }, dossier: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } }, visible: { type: 'string', enum: ['mj', 'tous'] } }, required: ['cle'] },
      faire: (a) => {
        const { g, o } = objetDe(a.cle);
        if (g !== 'notes') throw new Error('Ce n\'est pas une note.');
        if (a.texte !== undefined) o.texte = String(a.texte);
        if (a.ajouter) o.texte = `${o.texte.replace(/\s+$/, '')}\n\n${a.ajouter}`;
        if (a.nom) o.nom = String(a.nom);
        if (a.dossier !== undefined) o.dossier = dossierDe(a.dossier);
        if (a.tags) o.tags = B.tags(a.tags);
        if (a.visible) o.visible = visible(a.visible);
        App.sauver(App.trouver(a.cle));
        montrer(a.cle);
        return 'Note modifiée.';
      },
    },
    creer_table: {
      icone: 'symbol-event', libelle: (a) => `Crée la table « ${a.nom} »`,
      description: 'Crée une table aléatoire. lignes : des textes, ou { texte, poids }. {1d6} dans une ligne lance des dés, [[Autre table]] tire dans une autre table. 6, 8, 10, 12, 20 ou 100 lignes de poids 1 donnent un dé rond.',
      schema: { type: 'object', properties: { nom: { type: 'string' }, lignes: { type: 'array' }, dossier: { type: 'string' }, visible: { type: 'string', enum: ['mj', 'tous'] } }, required: ['nom', 'lignes'] },
      faire: async (a) => `Table créée : ${await App.ajouter('tables', { nom: String(a.nom), lignes: lignesTable(a.lignes), dossier: dossierDe(a.dossier), visible: visible(a.visible) }, true)}.`,
    },
    modifier_table: {
      icone: 'edit', libelle: (a) => `Modifie ${a.cle}`,
      description: 'Change une table : lignes (remplace tout) ou ajouter (des lignes en plus), nom, dossier, visible.',
      schema: { type: 'object', properties: { cle: { type: 'string' }, lignes: { type: 'array' }, ajouter: { type: 'array' }, nom: { type: 'string' }, dossier: { type: 'string' }, visible: { type: 'string', enum: ['mj', 'tous'] } }, required: ['cle'] },
      faire: (a) => {
        const { g, o } = objetDe(a.cle);
        if (g !== 'tables') throw new Error('Ce n\'est pas une table.');
        if (a.lignes) o.lignes = lignesTable(a.lignes);
        if (a.ajouter) o.lignes.push(...lignesTable(a.ajouter));
        if (a.nom) o.nom = String(a.nom);
        if (a.dossier !== undefined) o.dossier = dossierDe(a.dossier);
        if (a.visible) o.visible = visible(a.visible);
        App.sauver(App.trouver(a.cle));
        montrer(a.cle);
        return 'Table modifiée.';
      },
    },
    creer_macro: {
      icone: 'zap', libelle: (a) => `Crée la macro « ${a.nom} »`,
      description: 'Crée une macro en blocs (voir « Les macros » dans tes consignes). fiche : clé fiches:<id> pour la macro d\'un personnage (sinon de campagne). joueurs : visible des joueurs (vrai par défaut). Les formules sont vérifiées.',
      schema: { type: 'object', properties: { nom: { type: 'string' }, icone: { type: 'string', description: 'Un nom de codicon : symbol-event, flame, heart, shield, zap…' }, fiche: { type: 'string' }, joueurs: { type: 'boolean' }, blocs: { type: 'array' } }, required: ['nom', 'blocs'] },
      faire: (a) => {
        const c = camp();
        const fiche = a.fiche ? objetDe(a.fiche).o.id : '';
        const m = { ...Macros.norm({ nom: a.nom, icone: a.icone, fiche, joueurs: a.joueurs !== false, blocs: a.blocs }), id: B.uid(a.nom || 'macro', new Set(c.macros.map((x) => x.id))) };
        const erreurs = Macros.verifier(m);
        c.macros.push(m);
        ctx().sauverFichier('macros');
        VueMacros.sel = m.id; App.etat.vue = 'macros'; ctx().rafraichir();
        return `Macro créée : macros:${m.id}.${erreurs.length ? ` À corriger : ${erreurs.join(' ; ')}` : ''}`;
      },
    },
    modifier_macro: {
      icone: 'edit', libelle: (a) => `Modifie ${a.cle}`,
      description: 'Change une macro : nom, icone, joueurs, blocs (remplace tous les blocs).',
      schema: { type: 'object', properties: { cle: { type: 'string' }, nom: { type: 'string' }, icone: { type: 'string' }, joueurs: { type: 'boolean' }, blocs: { type: 'array' } }, required: ['cle'] },
      faire: (a) => {
        const { g, o } = objetDe(a.cle);
        if (g !== 'macros') throw new Error('Ce n\'est pas une macro.');
        const n = Macros.norm({ ...o, ...(a.nom ? { nom: a.nom } : {}), ...(a.icone ? { icone: a.icone } : {}), ...(a.joueurs !== undefined ? { joueurs: a.joueurs } : {}), ...(a.blocs ? { blocs: a.blocs } : {}) });
        Object.assign(o, n, { id: o.id });
        ctx().sauverFichier('macros');
        VueMacros.sel = o.id; App.etat.vue = 'macros'; ctx().rafraichir();
        const erreurs = Macros.verifier(o);
        return `Macro modifiée.${erreurs.length ? ` À corriger : ${erreurs.join(' ; ')}` : ''}`;
      },
    },
    modifier_regles: {
      icone: 'law', libelle: () => 'Modifie les règles',
      description: 'Change les règles. Chaque liste donnée remplace celle d\'avant (lis d\'abord avec regles) : caracs [{ cle, nom, court }], variables [{ cle, nom, formule }], jets [{ nom, formule }], etats [{ nom, couleur #rrggbb }], initiative (formule), nom. champs_modele remplace les champs du modèle de fiche [{ nom, type (nombre|jauge|case|texte|calcul), defaut, formule, max, pour [pj,pnj,monstre], modif (joueur|mj), visible (proprietaire|tous|mj), bloc }].',
      schema: { type: 'object', properties: { nom: { type: 'string' }, caracs: { type: 'array' }, variables: { type: 'array' }, jets: { type: 'array' }, etats: { type: 'array' }, initiative: { type: 'string' }, champs_modele: { type: 'array' } } },
      faire: (a) => {
        const c = camp();
        const r = { ...c.regles };
        for (const k of ['nom', 'caracs', 'variables', 'jets', 'etats', 'initiative']) if (a[k] !== undefined) r[k] = a[k];
        c.regles = Regles.norm(r);
        ctx().sauverFichier('regles');
        if (a.champs_modele) { c.modeles = Regles.normModeles({ ...c.modeles, champs: a.champs_modele }, c.regles); ctx().sauverFichier('modeles'); }
        App.etat.vue = 'regles'; ctx().rafraichir();
        const erreurs = Regles.verifier(c.regles, c.modeles);
        return `Règles modifiées.${erreurs.length ? ` À corriger : ${erreurs.slice(0, 10).join(' ; ')}` : ' Toutes les formules sont bien écrites.'}`;
      },
    },
    creer_seance: {
      icone: 'calendar', libelle: (a) => `Prépare la séance « ${a.nom} »`,
      description: 'Crée une séance (prévue) : nom, date (AAAA-MM-JJ), notes de préparation, scenes (clés scenes:<id> déjà faites, dans l\'ordre).',
      schema: { type: 'object', properties: { nom: { type: 'string' }, date: { type: 'string' }, notes: { type: 'string' }, scenes: { type: 'array', items: { type: 'string' } } }, required: ['nom'] },
      faire: async (a) => {
        const scenes = (a.scenes || []).map((k) => objetDe(k)).filter((x) => x.g === 'scenes').map((x) => x.o.id);
        const s = await ctx().nouvelObjet('seances', Carte.normSeance({ nom: a.nom, date: a.date, notes: a.notes, scenes }));
        VueSeances.selSeance = s.id; VueSeances.selScene = null; App.etat.vue = 'seances'; ctx().rafraichir();
        return `Séance créée : seances:${s.id}.`;
      },
    },
    modifier_seance: {
      icone: 'edit', libelle: (a) => `Modifie ${a.cle}`,
      description: 'Change une séance : nom, date, notes (remplace), ajouter_notes (à la fin).',
      schema: { type: 'object', properties: { cle: { type: 'string' }, nom: { type: 'string' }, date: { type: 'string' }, notes: { type: 'string' }, ajouter_notes: { type: 'string' } }, required: ['cle'] },
      faire: (a) => {
        const { g, o } = objetDe(a.cle);
        if (g !== 'seances') throw new Error('Ce n\'est pas une séance.');
        const n = Carte.normSeance({ ...o, ...(a.nom ? { nom: a.nom } : {}), ...(a.date !== undefined ? { date: a.date } : {}), ...(a.notes !== undefined ? { notes: a.notes } : {}) });
        if (a.ajouter_notes) n.notes = `${n.notes.replace(/\s+$/, '')}\n\n${a.ajouter_notes}`.trim();
        Object.assign(o, n, { id: o.id });
        ctx().sauverObjet('seances', o);
        VueSeances.selSeance = o.id; App.etat.vue = 'seances'; ctx().rafraichir();
        return 'Séance modifiée.';
      },
    },
    tableau: {
      icone: 'pinned', libelle: (a) => `Pose des cartes sur le tableau « ${a.tableau} »`,
      description: 'Pose des cartes sur un tableau blanc du MJ (créé s\'il n\'existe pas, par son nom ou sa clé) : notes { texte, couleur? }, elements (clés de la bibliothèque), puis liens { de, a, texte?, fleche? } où de et a sont des numéros de cartes posées dans cet appel (0, 1, 2… les notes d\'abord, puis les éléments) ou des clés déjà sur le tableau. Les cartes sont rangées en grille sous ce qui y est déjà.',
      schema: { type: 'object', properties: { tableau: { type: 'string' }, titre: { type: 'string', description: 'Un titre posé au-dessus (texte).' }, notes: { type: 'array' }, elements: { type: 'array', items: { type: 'string' } }, liens: { type: 'array' } }, required: ['tableau'] },
      faire: async (a) => {
        const c = camp();
        let t = String(a.tableau).startsWith('tableaux:') ? objetDe(a.tableau).o : c.tableaux.find((x) => !x.proprietaire && x.nom.toLowerCase() === String(a.tableau).toLowerCase());
        if (t && !Tableau.peutModifier(t, 'mj')) throw new Error('Ce tableau est à un joueur, et il ne l\'a pas ouvert aux modifications.');
        if (!t) t = await ctx().nouvelObjet('tableaux', Tableau.norm({ nom: String(a.tableau).slice(0, 80) }));
        const b = Tableau.cadreTout(t);
        let y0 = b ? b.y + b.h + 80 : 0;
        const x0 = b ? b.x : 0;
        if (a.titre) { t.elements.push(Tableau.normElement({ sorte: 'texte', texte: String(a.titre), x: x0, y: y0, couleur: '#e2e4ea' })); y0 += 70; }
        const poses = [];
        const COL = 4, PAS_X = 280, PAS_Y = 190;
        const placer = (e) => { const i = poses.length; Object.assign(e, { x: x0 + (i % COL) * PAS_X, y: y0 + Math.floor(i / COL) * PAS_Y }); t.elements.push(e); poses.push(e); };
        for (const n of a.notes || []) placer(Tableau.normElement({ sorte: 'note', texte: String(n.texte ?? n), couleur: Tableau.COULEURS.includes(n.couleur) ? n.couleur : Tableau.COULEURS[0] }));
        for (const k of a.elements || []) { objetDe(k); placer(Tableau.normElement({ sorte: 'ref', ref: k, l: Tableau.TAILLES.ref[0], h: Tableau.TAILLES.ref[1] })); }
        const carte = (v) => (typeof v === 'number' ? poses[v] : t.elements.find((e) => e.ref === v || e.id === v));
        let liens = 0;
        for (const l of a.liens || []) {
          const de = carte(l.de), vers = carte(l.a);
          if (!de || !vers) continue;
          const x = Tableau.relier(t, de.id, vers.id);
          if (x) { if (l.texte) x.texte = String(l.texte).slice(0, 80); if (l.fleche === false) x.fleche = false; liens++; }
        }
        ctx().sauverObjet('tableaux', t);
        VueTableaux.ouvrir(t.id); App.etat.vue = 'tableaux'; ctx().rafraichir();
        return `Sur « ${t.nom} » (tableaux:${t.id}) : ${poses.length} carte(s), ${liens} lien(s).`;
      },
    },
    suivi: {
      icone: 'checklist', libelle: () => 'Met à jour le suivi de la campagne',
      description: 'Le suivi (section Suivi) : quetes [{ nom, etat (cours|piste|finie|echec), texte, objectifs [{ texte, fait, visible }], visible (mj|tous) }] ajoutées, ou modifiées si une quête porte déjà ce nom ; factions [{ nom, attitude (-2 hostile … 2 alliée), texte, visible }] de même ; evenements [{ a, m, j, texte, visible }] ajoutés au calendrier ; date { a, m, j } la date du monde ; avancer (un nombre de jours). Les joueurs voient ce qui est visible « tous ».',
      schema: { type: 'object', properties: { quetes: { type: 'array' }, factions: { type: 'array' }, evenements: { type: 'array' }, date: { type: 'object' }, avancer: { type: 'number' } } },
      faire: (a) => {
        const s = camp().suivi;
        const fusion = (liste, nouveaux, cle) => {
          for (const n of nouveaux || []) {
            const x = liste.find((y) => y.nom.toLowerCase() === String(n?.nom || '').toLowerCase());
            const propre = Suivi.norm({ [cle]: [{ ...(x || {}), ...n }] })[cle][0];
            if (x) Object.assign(x, { ...propre, id: x.id }); else liste.push({ ...propre, id: B.uid(propre.nom, new Set(liste.map((y) => y.id))) });
          }
        };
        fusion(s.quetes, a.quetes, 'quetes');
        fusion(s.factions, a.factions, 'factions');
        const cal = s.calendrier;
        for (const e of a.evenements || []) if (e?.texte) cal.evenements.push({ id: B.uid(`ev ${e.texte}`.slice(0, 30), new Set(cal.evenements.map((y) => y.id))), ...Suivi.normDate(e, cal.mois), texte: String(e.texte).slice(0, 300), visible: e.visible === 'tous' ? 'tous' : 'mj' });
        cal.evenements.sort(Suivi.comparer);
        if (a.date) cal.date = Suivi.normDate(a.date, cal.mois);
        if (a.avancer) cal.date = Suivi.avancer(cal.date, a.avancer, cal);
        ctx().sauverFichier('suivi');
        Seance.suiviChange?.();
        App.etat.vue = 'suivi'; ctx().rafraichir();
        return `Suivi à jour : ${s.quetes.length} quête(s), ${s.factions.length} faction(s), nous sommes le ${Suivi.dateTexte(cal.date, cal)}.`;
      },
    },
    supprimer: {
      icone: 'trash', libelle: (a) => `Supprime ${a.cle}`,
      description: 'Supprime une fiche, une note ou une table (le fichier va dans la corbeille). Demande toujours au MJ avant.',
      schema: { type: 'object', properties: { cle: { type: 'string' } }, required: ['cle'] },
      faire: async (a) => {
        const { g, o } = objetDe(a.cle);
        if (!['fiches', 'notes', 'tables'].includes(g)) throw new Error('Seules les fiches, notes et tables se suppriment ici.');
        await ctx().api.supprimerElement(g, o.id);
        camp()[g] = camp()[g].filter((x) => x !== o);
        if (App.etat.sel === a.cle) App.etat.sel = null;
        ctx().rafraichir();
        return `« ${o.nom} » supprimé.`;
      },
    },
  });
})();
