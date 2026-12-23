// Petits outils communs à l'interface de Völva.
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else node[k] = v;
  }
  for (const c of children) if (c != null && c !== false) node.append(c);
  return node;
}
const ico = (nom) => el('i', { className: `codicon codicon-${nom}` });
// Attendre un peu avant d'écrire sur le disque : une frappe au clavier n'enregistre pas à chaque lettre.
function plusTard(ms) {
  const attente = new Map(); // clé → { minuterie, action }
  const fn = (cle, action) => {
    clearTimeout(attente.get(cle)?.minuterie);
    attente.set(cle, { action, minuterie: setTimeout(() => { attente.delete(cle); action(); }, ms) });
  };
  // Tout écrire tout de suite (avant de changer de campagne ou de fermer).
  fn.maintenant = () => {
    for (const [cle, { minuterie, action }] of attente) { clearTimeout(minuterie); attente.delete(cle); action(); }
  };
  return fn;
}
const dateCourte = (ms) => (ms ? new Date(ms).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
