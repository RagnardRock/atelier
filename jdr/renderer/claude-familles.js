// Les familles d'actions de Loki dans Völva (voir ../commun/claude-panneau.js, ClaudePanneau.familles).
// « Ne plus demander » vaut pour toute la famille de l'action : pendant la conversation, ou pour de bon
// (Réglages de Völva, ou le bouclier du panneau Loki).

ClaudePanneau.familles({
  bibliotheque: {
    libelle: 'Créer et modifier des fiches, notes et tables',
    actions: ['creer_fiche', 'modifier_fiche', 'creer_note', 'modifier_note', 'creer_table', 'modifier_table'],
  },
  regles: {
    libelle: 'Créer et modifier des macros et les règles',
    actions: ['creer_macro', 'modifier_macro', 'modifier_regles'],
  },
  preparation: {
    libelle: 'Préparer des séances, poser des cartes sur les tableaux, tenir le suivi',
    actions: ['creer_seance', 'modifier_seance', 'tableau', 'suivi'],
  },
});
