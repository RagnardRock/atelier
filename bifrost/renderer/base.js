// Petits outils communs à l'interface (utilisés aussi par ../commun/notifications.js, dialogues.js
// et mise-a-jour.js).
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
