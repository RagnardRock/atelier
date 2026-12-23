// La campagne d'exemple (« La crypte de Brumeval », la même aventure que l'exemple JDR de Tafl) :
// quelques fiches, notes et tables pour essayer la bibliothèque sans partir de rien.

const Exemple = (() => {
  function contenu() {
    const B = Biblio;
    const fiche = (sorte, nom, dossier, plus) => ({ ...B.ficheVide(sorte, nom, dossier), ...plus });
    const fiches = [
      fiche('pj', 'Thorvald', 'Personnages joueurs', { joueur: 'Aël', classe: 'Rôdeuse', niveau: 3, carac: { for: 12, dex: 16, con: 14, int: 10, sag: 14, cha: 8 }, pv: 22, pv_max: 28, ca: 15, tags: ['arc'], visible: 'tous' }),
      fiche('pj', 'Brann', 'Personnages joueurs', { joueur: 'Inès', classe: 'Clerc', niveau: 3, carac: { for: 14, dex: 10, con: 14, int: 10, sag: 16, cha: 12 }, pv: 19, pv_max: 19, ca: 16, visible: 'tous' }),
      fiche('pnj', 'Mère Ysolde', 'Brumeval', { role: 'Prêtresse du village', resume: 'Prêtresse, cache le passage vers la crypte', carac: { for: 9, dex: 10, con: 11, int: 13, sag: 16, cha: 14 }, pv: 18, pv_max: 18, ca: 11, tags: ['secret'], notes: 'Elle sait que son frère repose dans la crypte. Elle ment si on lui parle des disparitions.' }),
      fiche('pnj', 'Hjalmar l\'aubergiste', 'Brumeval', { role: 'Aubergiste du Chaudron', carac: { for: 13, dex: 10, con: 14, int: 10, sag: 11, cha: 12 }, pv: 11, pv_max: 11, ca: 10, notes: 'Bavard. Sert une bière au miel. A vu de la lumière dans le cimetière.' }),
      fiche('monstre', 'Squelette', 'La crypte', { fp: '1/4', nombre: 4, carac: { for: 10, dex: 14, con: 15, int: 6, sag: 8, cha: 5 }, pv: 13, pv_max: 13, ca: 13, notes: 'Vulnérable aux dégâts contondants. Épée courte : +4, 1d6+2 perforants.' }),
      fiche('monstre', 'Le gardien', 'La crypte', { fp: '2', carac: { for: 18, dex: 9, con: 16, int: 8, sag: 10, cha: 6 }, pv: 45, pv_max: 45, ca: 16, notes: 'Armure animée. Deux coups : +6, 1d8+4 contondants. Se réveille si on touche le sarcophage.' }),
      fiche('objet', 'Clé de bronze', 'La crypte', { resume: 'Ouvre la grille du niveau 2', notes: 'Cachée sous l\'autel de la chapelle.', visible: 'tous' }),
    ];
    const note = (nom, dossier, texte, plus = {}) => ({ nom, dossier, tags: [], visible: 'mj', texte, ...plus });
    const notes = [
      note('Secrets du village', 'Brumeval', '# Secrets du village\n\n- Mère Ysolde cache le passage sous la chapelle.\n- Trois villageois ont disparu depuis la dernière lune.\n- Hjalmar a vu de la **lumière** dans le cimetière.\n\n> Ce que les joueurs ne doivent pas apprendre trop tôt : le gardien protège le frère d\'Ysolde.', { tags: ['secret'] }),
      note('Accroche', '', 'Une lettre scellée arrive au groupe : « Venez à Brumeval avant la prochaine lune. » Elle est signée d\'un **Y**.', { visible: 'tous' }),
      note('La crypte, niveau 1', 'La crypte', '## Salles\n\n1. Escalier : gravats, traces de pas récentes.\n2. Ossuaire : 4 squelettes dorment dans les niches.\n3. Salle du gardien : sarcophage, armure debout contre le mur.\n\nTable à tirer en route : [[Rencontres dans la crypte]].'),
    ];
    const table = (nom, dossier, lignes, plus = {}) => ({ nom, dossier, tags: [], visible: 'mj', lignes: lignes.map((l) => (Array.isArray(l) ? { texte: l[0], poids: l[1] } : { texte: l, poids: 1 })), ...plus });
    const tables = [
      table('Rencontres dans la crypte', 'La crypte', ['{1d4} rats géants', ['Rien : un courant d\'air froid', 2], '{1d3} squelettes', 'Une goule affamée', 'Un coffre oublié : [[Butin]]']),
      table('Butin', 'La crypte', [['{2d10} pièces d\'argent', 3], 'Une potion de soins', 'Une dague ornée (25 po)', 'Un parchemin illisible', 'La clé de bronze']),
      table('Noms de villageois', 'Brumeval', ['Ingrid', 'Bjorn', 'Sigrid', 'Ulf', 'Astrid', 'Leif', 'Gunnhild', 'Eirik']),
    ];
    // Deux macros pour tous, une séance prête (ajoute-lui une scène avec ta carte).
    const macros = [
      { nom: 'Attaque (avec choix)', icone: 'flame', joueurs: true, blocs: [
        { type: 'choix', question: 'Comment attaques-tu ?', options: [
          { libelle: 'Normalement', blocs: [{ type: 'jet', libelle: 'Attaque', formule: '1d20 + @mod_for + @maitrise', variable: 'attaque' }] },
          { libelle: 'Avec avantage', blocs: [{ type: 'jet', libelle: 'Attaque (avantage)', formule: '2d20kh1 + @mod_for + @maitrise', variable: 'attaque' }] },
        ] },
        { type: 'nombre', question: 'CA de la cible ?', variable: 'ca_cible', defaut: '13' },
        { type: 'si', condition: '@attaque >= @ca_cible', alors: [
          { type: 'jet', libelle: 'Dégâts', formule: '1d8 + @mod_for', variable: 'degats' },
          { type: 'annonce', texte: '@nom touche et inflige @degats dégâts.' },
        ], sinon: [{ type: 'annonce', texte: '@nom rate son attaque.' }] },
      ] },
      { nom: 'Potion de soins', icone: 'heart', joueurs: true, blocs: [
        { type: 'jet', libelle: 'Soins', formule: '2d4 + 2', variable: 'soin' },
        { type: 'fiche', champ: 'pv', operation: 'ajouter', formule: '@soin' },
        { type: 'annonce', texte: '@nom boit une potion et récupère @soin PV.' },
      ] },
    ];
    const seances = [{ nom: 'Séance 1 : Brumeval', notes: 'Arrivée au village, rencontre avec Mère Ysolde, première descente dans la crypte.' }];
    // Le suivi : une quête, une piste, deux factions, le calendrier du monde.
    const suivi = {
      quetes: [
        { nom: 'Le mal sous la chapelle', etat: 'cours', visible: 'tous', texte: 'Mère Ysolde demande au groupe de chasser ce qui hante la crypte. Récompense : 50 po et la gratitude du village.',
          objectifs: [{ texte: 'Trouver l\'entrée de la crypte', fait: true }, { texte: 'Ouvrir la grille du niveau 2' }, { texte: 'Mère Ysolde ment : découvrir pourquoi', visible: 'mj' }] },
        { nom: 'La lettre scellée', etat: 'piste', visible: 'mj', texte: 'Qui a écrit la lettre qui a fait venir le groupe ? [[Accroche]]' },
      ],
      factions: [
        { nom: 'Le village de Brumeval', attitude: 1, visible: 'tous', texte: 'Inquiet, accueillant tant que le groupe paie ses chopes.' },
        { nom: 'Les gardiens du sceau', attitude: -1, visible: 'mj', texte: 'Ceux qui ont scellé la crypte. Ils ne veulent pas qu\'on l\'ouvre.' },
      ],
      calendrier: { date: { a: 1203, m: 10, j: 28 }, evenements: [{ a: 1203, m: 10, j: 31, texte: 'Nuit des morts : la crypte s\'éveille', visible: 'mj' }, { a: 1203, m: 11, j: 2, texte: 'Foire d\'automne à Brumeval', visible: 'tous' }] },
    };
    return { fiches, notes, tables, macros, seances, suivi };
  }
  return { contenu };
})();
