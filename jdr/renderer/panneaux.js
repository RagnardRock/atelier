// Völva 0.9 : des panneaux libres. Les bords entre les colonnes se tirent (double-clic : taille
// d'origine), les onglets de la séance se détachent en fenêtres qu'on déplace et redimensionne, et
// le panneau à onglets passe à gauche ou à droite. Tout est gardé dans ce navigateur / cette appli
// (localStorage « volva-disposition »). Partagé par le hub du MJ et la page des joueurs.
//
//   Panneaux.separateur(cible, { cle, sens, min, max }) → élément à poser entre deux colonnes
//     cible : l'élément (ou une fonction qui le rend) dont on change la largeur ;
//     sens : 1 si la cible est à gauche du séparateur, -1 si elle est à droite.
//   Panneaux.flottant({ cle, titre, icone, corps, defaut, raccrocher, devant }) → fenêtre flottante
//   Panneaux.lire(cle), Panneaux.ecrire(cle, valeur)

const Panneaux = (() => {
  const CLE = 'volva-disposition';
  const tout = () => { try { const d = JSON.parse(localStorage.getItem(CLE) || '{}'); return d && typeof d === 'object' ? d : {}; } catch { return {}; } };
  const lire = (cle) => tout()[cle];
  function ecrire(cle, valeur) {
    const d = tout();
    if (valeur === undefined || valeur === null) delete d[cle]; else d[cle] = valeur;
    try { localStorage.setItem(CLE, JSON.stringify(d)); } catch { /* plein : tant pis */ }
  }
  const borne = (v, a, b) => Math.max(a, Math.min(b, v));

  // Un bord à tirer entre deux colonnes.
  function separateur(cible, { cle, sens = 1, min = 160, max = 720 } = {}) {
    const trouver = () => (typeof cible === 'function' ? cible() : cible);
    const appliquer = (w) => { const c = trouver(); if (c) { c.style.width = w ? `${w}px` : ''; c.style.flexShrink = w ? '0' : ''; } };
    const garde = lire(`largeur:${cle}`);
    if (garde) queueMicrotask(() => appliquer(borne(garde, min, max)));
    const s = el('div', { className: 'separateur', title: 'Tirer pour élargir ou rétrécir (double-clic : taille d\'origine)' });
    s.setAttribute('role', 'separator');
    s.setAttribute('aria-orientation', 'vertical');
    s.addEventListener('pointerdown', (ev) => {
      const c = trouver();
      if (!c || ev.button !== 0) return;
      ev.preventDefault();
      s.setPointerCapture(ev.pointerId);
      const x0 = ev.clientX, w0 = c.getBoundingClientRect().width;
      document.body.classList.add('tire-bord');
      s.classList.add('actif');
      let w = w0;
      const bouger = (e) => { w = Math.round(borne(w0 + (e.clientX - x0) * sens, min, max)); appliquer(w); window.dispatchEvent(new Event('resize')); };
      const fin = () => {
        s.removeEventListener('pointermove', bouger);
        document.body.classList.remove('tire-bord');
        s.classList.remove('actif');
        ecrire(`largeur:${cle}`, w);
      };
      s.addEventListener('pointermove', bouger);
      s.addEventListener('pointerup', fin, { once: true });
      s.addEventListener('pointercancel', fin, { once: true });
    });
    s.addEventListener('dblclick', () => { ecrire(`largeur:${cle}`, null); appliquer(0); window.dispatchEvent(new Event('resize')); });
    return s;
  }

  // Une fenêtre flottante dans la page : on la tire par sa barre, on la redimensionne par son coin.
  let plan = 30;
  function flottant({ cle, titre, icone = 'window', corps, defaut = { x: 80, y: 80, w: 360, h: 420 }, raccrocher, boutons = [], minH = 160 }) {
    const g = { ...defaut, ...(lire(`fenetre:${cle}`) || {}) };
    const f = el('section', { className: 'panneau flottant', dataset: { fenetre: cle } });
    const placer = () => {
      const W = window.innerWidth, H = window.innerHeight;
      g.w = borne(g.w, 220, W - 16); g.h = borne(g.h, minH, H - 16);
      g.x = borne(g.x, 8 - g.w + 120, W - 120); g.y = borne(g.y, 8, H - 40);
      Object.assign(f.style, { left: `${g.x}px`, top: `${g.y}px`, width: `${g.w}px`, height: `${g.h}px` });
    };
    const devant = () => { f.style.zIndex = String(++plan); };
    const garder = () => ecrire(`fenetre:${cle}`, { x: Math.round(g.x), y: Math.round(g.y), w: Math.round(g.w), h: Math.round(g.h) });
    const tete = el('div', { className: 'panneau-tete flottant-tete' },
      el('span', { className: 'flottant-titre' }, ico(icone), titre),
      ...boutons,
      raccrocher ? el('button', { className: 'icon-button', title: 'Raccrocher au panneau', ariaLabel: 'Raccrocher au panneau', onclick: raccrocher }, ico('pin')) : '');
    tete.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || ev.target.closest('button')) return;
      ev.preventDefault();
      devant();
      tete.setPointerCapture(ev.pointerId);
      const x0 = ev.clientX - g.x, y0 = ev.clientY - g.y;
      const bouger = (e) => { g.x = e.clientX - x0; g.y = e.clientY - y0; placer(); };
      tete.addEventListener('pointermove', bouger);
      tete.addEventListener('pointerup', () => { tete.removeEventListener('pointermove', bouger); garder(); }, { once: true });
    });
    const coin = el('div', { className: 'flottant-coin', title: 'Redimensionner' });
    coin.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      devant();
      coin.setPointerCapture(ev.pointerId);
      const x0 = ev.clientX, y0 = ev.clientY, w0 = g.w, h0 = g.h;
      const bouger = (e) => { g.w = w0 + e.clientX - x0; g.h = h0 + e.clientY - y0; placer(); window.dispatchEvent(new Event('resize')); };
      coin.addEventListener('pointermove', bouger);
      coin.addEventListener('pointerup', () => { coin.removeEventListener('pointermove', bouger); garder(); }, { once: true });
    });
    f.addEventListener('pointerdown', devant, true);
    f.append(tete, el('div', { className: 'flottant-corps' }, corps || ''), coin);
    placer();
    devant();
    return Object.assign(f, { devant, corps: () => f.querySelector('.flottant-corps') });
  }

  return { separateur, flottant, lire, ecrire };
})();

if (typeof module !== 'undefined') module.exports = Panneaux;
