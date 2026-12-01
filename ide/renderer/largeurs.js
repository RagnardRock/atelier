// Largeurs des panneaux : la barre latérale (Fichiers, Bifrost, Inspecteur…) se redimensionne avec la
// poignée à sa droite, comme l'aperçu et le panneau Loki ; les colonnes de code côte à côte aussi. Les trois largeurs sont retenues d'une
// session à l'autre. Double-clic sur une poignée : retour à la largeur d'origine.

(() => {
  const sidebar = $('#sidebar');
  const poignee = document.createElement('div');
  poignee.id = 'sidebar-resizer';
  poignee.title = 'Glisser pour changer la largeur (double-clic : largeur d\'origine)';
  sidebar.after(poignee);

  const PANNEAUX = [
    { el: sidebar, cle: 'rune.largeur.barre', min: 180 },
    { el: $('#preview-panel'), cle: 'rune.largeur.apercu', min: 320 },
    { el: $('#claude-panel'), cle: 'rune.largeur.loki', min: 280 },
  ];
  const lire = (cle) => { try { return Number(localStorage.getItem(cle)) || 0; } catch { return 0; } };
  const ecrire = (cle, v) => { try { if (v) localStorage.setItem(cle, String(v)); else localStorage.removeItem(cle); } catch { /* sans mémoire */ } };
  // une largeur jamais plus grande que la moitié de la fenêtre (pour la barre), 70 % (pour les autres)
  const borner = (p, l) => Math.round(Math.min(Math.max(l, p.min), window.innerWidth * (p.el === sidebar ? 0.5 : 0.7)));

  for (const p of PANNEAUX) {
    if (!p.el) continue;
    const l = lire(p.cle);
    if (l) p.el.style.width = `${borner(p, l)}px`;
    // les poignées de l'aperçu et de Loki changent style.width : on retient la nouvelle largeur
    new MutationObserver(() => { const w = parseInt(p.el.style.width, 10); if (w) ecrire(p.cle, w); }).observe(p.el, { attributes: true, attributeFilter: ['style'] });
  }

  // Poignée de la barre latérale. Pendant le glisser, les cadres (aperçu) ne doivent pas avaler la souris.
  poignee.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    poignee.classList.add('dragging');
    document.body.classList.add('redimensionne');
    const gauche = sidebar.getBoundingClientRect().left;
    const bouger = (ev) => { sidebar.style.width = `${borner(PANNEAUX[0], ev.clientX - gauche)}px`; };
    const lacher = () => {
      poignee.classList.remove('dragging');
      document.body.classList.remove('redimensionne');
      window.removeEventListener('mousemove', bouger);
      window.removeEventListener('mouseup', lacher);
    };
    window.addEventListener('mousemove', bouger);
    window.addEventListener('mouseup', lacher);
  });
  poignee.addEventListener('dblclick', () => { sidebar.style.width = ''; ecrire(PANNEAUX[0].cle, 0); });
  for (const [id, i] of [['#preview-resizer', 1], ['#claude-resizer', 2]]) {
    $(id)?.addEventListener('dblclick', () => { PANNEAUX[i].el.style.width = ''; ecrire(PANNEAUX[i].cle, 0); });
  }
  // Colonnes de code côte à côte (Ctrl+Alt+D) : la poignée à gauche d'une colonne partage la place
  // entre elle et sa voisine de gauche. Double-clic : toutes les colonnes à parts égales.
  const groupes = $('#groups');
  groupes.addEventListener('mousedown', (e) => {
    const p = e.target.closest('.group-resizer');
    if (!p || e.button !== 0) return;
    const b = p.parentElement;
    const a = b.previousElementSibling;
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    // chaque colonne prend sa largeur actuelle comme part : rien ne bouge au premier clic
    const tous = [...groupes.children];
    const largeurs = tous.map((g) => g.getBoundingClientRect().width); // tout mesurer avant de changer quoi que ce soit
    tous.forEach((g, i) => { g.style.flex = `${largeurs[i]} 1 0px`; });
    const depart = e.clientX;
    const la = largeurs[tous.indexOf(a)];
    const lb = largeurs[tous.indexOf(b)];
    const MIN = 200;
    p.classList.add('dragging');
    document.body.classList.add('redimensionne');
    const bouger = (ev) => {
      const d = Math.max(MIN - la, Math.min(lb - MIN, ev.clientX - depart));
      a.style.flex = `${la + d} 1 0px`;
      b.style.flex = `${lb - d} 1 0px`;
    };
    const lacher = () => {
      p.classList.remove('dragging');
      document.body.classList.remove('redimensionne');
      window.removeEventListener('mousemove', bouger);
      window.removeEventListener('mouseup', lacher);
    };
    window.addEventListener('mousemove', bouger);
    window.addEventListener('mouseup', lacher);
  }, true);
  groupes.addEventListener('dblclick', (e) => {
    if (!e.target.closest('.group-resizer')) return;
    for (const g of groupes.children) g.style.flex = '';
  });

  // la fenêtre rétrécit : les panneaux suivent
  window.addEventListener('resize', () => {
    for (const p of PANNEAUX) { const w = parseInt(p.el?.style.width, 10); if (w && w !== borner(p, w)) p.el.style.width = `${borner(p, w)}px`; }
  });
})();
