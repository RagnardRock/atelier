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
// Un petit menu sous un bouton (ou à un endroit { x, y }) : items = [{ icone, libelle, faire, danger }, '-', …].
function ouvrirMenu(ancre, items) {
  for (const m of $$('.menu')) m.remove();
  const r = ancre instanceof Element ? ancre.getBoundingClientRect() : { left: ancre.x, right: ancre.x, bottom: ancre.y, top: ancre.y };
  const menu = el('div', { className: 'menu' });
  const fermer = () => { menu.remove(); document.removeEventListener('mousedown', dehors, true); document.removeEventListener('keydown', echap, true); };
  const dehors = (ev) => { if (!menu.contains(ev.target)) fermer(); };
  const echap = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); fermer(); } };
  for (const it of items) {
    if (!it) continue;
    if (it === '-') { menu.append(el('div', { className: 'menu-sep' })); continue; }
    if (it.titre) { menu.append(el('div', { className: 'menu-titre' }, it.titre)); continue; }
    menu.append(el('button', { className: `menu-item${it.danger ? ' danger' : ''}${it.coche ? ' coche' : ''}`, disabled: Boolean(it.inactif), onclick: () => { fermer(); it.faire(); } },
      it.couleur ? el('span', { className: 'pastille', style: `background:${it.couleur}` }) : ico(it.coche ? 'check' : it.icone || 'blank'), el('span', {}, it.libelle), it.raccourci ? el('kbd', {}, it.raccourci) : ''));
  }
  document.body.append(menu);
  const m = menu.getBoundingClientRect();
  const x = Math.min(Math.max(4, r.left), window.innerWidth - m.width - 4);
  const y = r.bottom + 4 + m.height > window.innerHeight ? Math.max(4, r.top - m.height - 4) : r.bottom + 4;
  Object.assign(menu.style, { left: `${x}px`, top: `${y}px` });
  setTimeout(() => { document.addEventListener('mousedown', dehors, true); document.addEventListener('keydown', echap, true); });
  return fermer;
}
