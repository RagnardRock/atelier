// Völva : la section Tableaux du hub. Les tableaux blancs du MJ, et ceux que les joueurs lui partagent.
// L'interface du tableau lui-même est dans tableau-vue.js (la même que chez les joueurs).
// Besoin de : base.js, biblio.js, tableau.js, tableau-vue.js, seance.js (Seance) et le contexte d'app.js.

const VueTableaux = (() => {
  let sel = null;          // le tableau ouvert
  let recherche = '';
  let tv = null;           // l'interface du tableau, gardée d'un affichage à l'autre (annuler, zoom)
  let ctxCourant = null;

  // Un élément de la bibliothèque, tel qu'une carte du tableau l'affiche.
  function refEn(ctx, cle) {
    const c = ctx.etat.camp;
    const g = cle.split(':')[0], rid = cle.slice(cle.indexOf(':') + 1);
    const S = Biblio.SORTES;
    if (g === 'medias') {
      const m = c.medias.find((x) => x.fichier === rid);
      if (!m) return null;
      const sorte = Biblio.sorteMedia(m.fichier);
      return { nom: Biblio.nomMedia(m), sorte, icone: S[sorte]?.icone, couleur: S[sorte]?.couleur, image: sorte === 'image' ? ctx.urlMedia(m.fichier) : '' };
    }
    const o = (c[g] || []).find((x) => x.id === rid);
    if (!o) return null;
    if (g === 'fiches') return { nom: o.nom, sorte: o.sorte, icone: S[o.sorte]?.icone, couleur: S[o.sorte]?.couleur, ligne: Biblio.ligneFiche(o), image: o.image ? ctx.urlMedia(o.image) : '' };
    if (g === 'notes') return { nom: o.nom, sorte: 'note', icone: 'note', couleur: S.note.couleur, ligne: o.texte.replace(/[#*>`[\]]/g, '').replace(/\s+/g, ' ').trim().slice(0, 220) };
    return { nom: o.nom, sorte: 'table', icone: S.table.icone, couleur: S.table.couleur, ligne: `${o.lignes.length} lignes` };
  }

  const texteePartage = (t) => {
    const p = t.partage;
    if (p.avec === 'tous') return p.modifier ? 'Partagé avec tous, modifiable' : 'Partagé avec tous';
    const noms = p.avec.map((j) => Seance.nomJoueur(j));
    if (!noms.length) return t.proprietaire ? 'Privé' : 'MJ seulement';
    return `Partagé avec ${noms.join(', ')}${p.modifier ? ', modifiable' : ''}`;
  };

  function rendre(v, ctx) {
    ctxCourant = ctx;
    const c = ctx.etat.camp;
    const t = c.tableaux.find((x) => x.id === sel) || null;
    const equipe = Seance.equipe();
    const prevenir = () => { if (Seance.S.ouvert) Seance.envoyerTableaux(); };
    const sauverT = (x) => { x.maj = Date.now(); ctx.sauverObjet('tableaux', x); prevenir(); };
    const sauver = () => { if (t) sauverT(t); };
    const ouvrirTableau = (id) => { sel = id; ctx.rafraichir(); };

    // --- Liste : les miens, puis ceux des joueurs ---
    const nouveau = async () => {
      const o = await ctx.nouvelObjet('tableaux', Tableau.norm({ nom: `Tableau ${c.tableaux.filter((x) => !x.proprietaire).length + 1}` }));
      ouvrirTableau(o.id);
    };
    const ligne = (x) => el('div', { className: `ligne${x.id === sel ? ' on' : ''}`, title: texteePartage(x), onclick: () => ouvrirTableau(x.id) },
      ico(x.partage.avec === 'tous' || x.partage.avec.length ? 'live-share' : 'pinned'), el('span', { className: 'ligne-nom' }, x.nom));
    const miens = c.tableaux.filter((x) => !x.proprietaire);
    const parJoueur = new Map();
    for (const x of c.tableaux.filter((y) => y.proprietaire)) {
      if (!parJoueur.has(x.proprietaire)) parJoueur.set(x.proprietaire, []);
      parJoueur.get(x.proprietaire).push(x);
    }
    const liste = el('div', { className: 'liste' }, ...miens.map(ligne));
    for (const [j, ts] of parJoueur) liste.append(el('div', { className: 'sous-titre' }, Seance.nomJoueur(j)), ...ts.map(ligne));
    const gauche = el('aside', { className: 'panneau liste-cartes' },
      el('div', { className: 'panneau-tete' }, 'Tableaux', el('button', { className: 'icon-button', title: 'Nouveau tableau', onclick: () => nouveau().catch(ctx.erreur) }, ico('add'))),
      el('div', { className: 'defile' }, c.tableaux.length ? liste : el('p', { className: 'aide' }, 'Un tableau blanc pour réfléchir : pistes, suspects, intrigues, liens entre les PNJ. Les joueurs ont les leurs, et peuvent te les partager.')));
    if (!t) {
      tv = null;
      v.replaceChildren(gauche, el('div', { className: 'vide-centre' }, ico('pinned'), el('p', {}, 'Pose des notes et des éléments de ta bibliothèque, relie-les, entoure, surligne.'), el('button', { className: 'button primary', onclick: () => nouveau().catch(ctx.erreur) }, ico('add'), 'Nouveau tableau')));
      return;
    }
    const lecture = !Tableau.peutModifier(t, 'mj');

    // --- Envoyer un morceau à un joueur ---
    const envoyer = (x, ids, ancre) => {
      const equipe = Seance.equipe();
      if (!equipe.length) { notify('Aucun joueur n\'est encore venu à une séance de cette campagne.', 'info'); return; }
      ouvrirMenu(ancre, equipe.filter((j) => j.joueur !== x.proprietaire).map((j) => ({ libelle: j.nom, icone: 'person', faire: async () => {
        const r = await Seance.envoyerMorceau(x, ids, 'MJ', j.joueur);
        if (r) notify(`Envoyé à ${j.nom}, dans « ${r.nom} ».`, 'success');
      } })));
    };

    // --- Le tableau (l'interface est gardée d'un affichage à l'autre : ses rappels reçoivent le tableau) ---
    const options = {
      tableau: t, lecture,
      refEn: (cle) => refEn(ctxCourant, cle),
      ouvrir: (cle) => ctxCourant.ouvrirElement(cle),
      changer: (x) => sauverT(x),
      vueChangee: (x) => ctxCourant.sauverObjet('tableaux', x),
      actionsChoix: (ids, x) => [el('button', { className: 'button small', onclick: (ev) => envoyer(x, ids, ev.currentTarget) }, ico('send'), 'Envoyer à…')],
    };
    if (!tv) tv = TableauVue.creer(options);
    else tv.afficher(t, { lecture });

    // --- Panneau de droite : partage, puis la bibliothèque à glisser ---
    const partage = el('div', { className: 'tb-partage' });
    if (t.proprietaire) {
      partage.append(el('div', { className: 'sous-titre' }, `Tableau de ${Seance.nomJoueur(t.proprietaire)}`),
        el('p', { className: 'aide' }, lecture ? 'Tu le vois parce que le MJ voit tout. Il ne peut pas le modifier, sauf si son joueur l\'ouvre aux modifications.' : 'Son joueur te l\'a ouvert : tu peux le modifier.'),
        el('p', { className: 'aide' }, texteePartage(t)));
    } else {
      const majPartage = (avec, modifier) => { t.partage = Tableau.norm({ partage: { avec, modifier } }).partage; sauver(); ctx.rafraichir(); };
      const tous = el('input', { type: 'checkbox', checked: t.partage.avec === 'tous' });
      tous.addEventListener('change', () => majPartage(tous.checked ? 'tous' : [], t.partage.modifier));
      const modif = el('input', { type: 'checkbox', checked: t.partage.modifier });
      modif.addEventListener('change', () => majPartage(t.partage.avec, modif.checked));
      partage.append(el('div', { className: 'sous-titre' }, 'Partage'),
        el('label', { className: 'champ case' }, tous, el('span', {}, 'Tous les joueurs')));
      if (t.partage.avec !== 'tous') {
        for (const j of equipe) {
          const b = el('input', { type: 'checkbox', checked: t.partage.avec.includes(j.joueur) });
          b.addEventListener('change', () => majPartage(b.checked ? [...t.partage.avec, j.joueur] : t.partage.avec.filter((x) => x !== j.joueur), t.partage.modifier));
          partage.append(el('label', { className: 'champ case' }, b, el('span', {}, j.nom)));
        }
        if (!equipe.length) partage.append(el('p', { className: 'aide' }, 'Les joueurs apparaissent ici après leur première séance.'));
      }
      partage.append(el('label', { className: 'champ case' }, modif, el('span', {}, 'Ils peuvent le modifier')),
        el('p', { className: 'aide' }, 'Les joueurs ne voient que les éléments de la bibliothèque visibles par tous. Pour un morceau seulement : choisis des cartes, puis « Envoyer à… ».'));
    }

    const listeBiblio = el('div', { className: 'liste' });
    const chercher = el('input', { type: 'search', placeholder: 'Chercher dans la bibliothèque', value: recherche });
    function majBiblio() {
      const q = Biblio.sansAccents(recherche).toLowerCase().split(/\s+/).filter(Boolean);
      const tous = Biblio.elements(c).filter((x) => !['audio', 'musique', 'document', 'video'].includes(x.sorte))
        .filter((x) => q.every((m) => Biblio.sansAccents(`${x.nom} ${x.dossier} ${x.tags.join(' ')}`).toLowerCase().includes(m)));
      listeBiblio.replaceChildren(...tous.slice(0, 200).map((x) => {
        const s = Biblio.SORTES[x.sorte] || Biblio.SORTES.note;
        return el('div', { className: 'ligne', draggable: !lecture, title: lecture ? '' : 'Glisser sur le tableau (ou double-clic)', ondragstart: (ev) => ev.dataTransfer.setData('text/volva-element', x.cle), ondblclick: () => { if (!lecture) tv.ajouterRef(x.cle); } },
          el('i', { className: `codicon codicon-${s.icone}`, style: `color:${s.couleur}` }), el('span', { className: 'ligne-nom' }, x.nom), el('small', {}, s.court || ''));
      }));
      if (!tous.length) listeBiblio.append(el('p', { className: 'aide' }, 'Rien ne correspond.'));
    }
    chercher.addEventListener('input', () => { recherche = chercher.value; majBiblio(); });
    majBiblio();

    const nom = el('input', { type: 'text', className: 'titre-section-input', value: t.nom, disabled: Boolean(t.proprietaire) });
    nom.addEventListener('input', () => { t.nom = nom.value; sauver(); });
    nom.addEventListener('change', () => ctx.rafraichir());
    const droit = el('aside', { className: 'panneau detail-carte' },
      el('div', { className: 'detail-tete' }, ico('pinned'), el('span', { className: 'detail-titre' }, 'Tableau'), el('span', { className: 'detail-sorte' }, t.proprietaire ? Seance.nomJoueur(t.proprietaire) : 'MJ')),
      el('div', { className: 'defile detail-corps' }, partage,
        lecture ? '' : el('div', { className: 'sous-titre' }, 'Glisser depuis la bibliothèque'),
        lecture ? '' : chercher, lecture ? '' : listeBiblio),
      el('div', { className: 'detail-pied' }, el('span', { className: 'spacer' }),
        el('button', { className: 'button small danger', onclick: async () => {
          const autre = t.proprietaire ? ` C'est le tableau de ${Seance.nomJoueur(t.proprietaire)} : il le perdra aussi.` : '';
          if (!(await Dialogs.ask('Supprimer le tableau ?', `« ${t.nom} » ira dans la corbeille. Les éléments de la bibliothèque restent.${autre}`, [{ label: 'Annuler', value: false }, { label: 'Supprimer', value: true, primary: true, danger: true }]))) return;
          await ctx.supprimerObjet('tableaux', t); sel = null; prevenir(); ctx.rafraichir();
        } }, ico('trash'), 'Supprimer')));

    v.replaceChildren(gauche, el('div', { className: 'centre-plateau' },
      el('div', { className: 'tb-tete' }, nom, el('span', { className: 'spacer' }), tv.barre), tv.zone, tv.aide), droit);
    tv.dessiner();
  }

  // Un joueur a changé un tableau (ou en a supprimé un) : on suit, sauf pendant un geste du MJ.
  function distant(t) {
    const ctx = ctxCourant;
    if (!ctx || ctx.etat.vue !== 'tableaux' || Seance.enCours) return;
    if (tv?.occupe()) return;
    if (t && t.id === sel && tv) { tv.afficher(t, { lecture: !Tableau.peutModifier(t, 'mj') }); return; }
    ctx.rafraichir();
  }

  return { rendre, distant, ouvrir: (id) => { sel = id; }, OUTILS: TableauVue.OUTILS };
})();
