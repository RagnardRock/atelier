// Völva 0.8 : les dés à l'écran (MJ et joueurs) et le lanceur de dés.
//
// PisteDes : chaque jet roule sur un tapis de verre au-dessus de la page (les dés de Saga, des-3d.js) puis
// s'arrête sur sa vraie valeur (tirée par le MJ : la piste ne décide rien) ; le total s'affiche, un 20
// naturel brille, un 1 rougit. Les jets qui arrivent ensemble passent l'un après l'autre. Un clic ferme.
//   const p = PisteDes.creer({ accent }); p.montrer(entree) · p.vider() · p.actif = false (sans animation)
//
// ComposeurDes : choisir ses dés (plusieurs, de plusieurs sortes), un bonus, l'avantage ou le
// désavantage, puis Lancer ; les derniers jets se relancent d'un clic.
//   ComposeurDes.creer({ lancer(formule), cle, piste, detacher }) → élément (piste : le bouton « Dés animés » à côté des dés ;
//   detacher : le bouton qui le met dans une fenêtre à part)

const PisteDes = (() => {
  function creer({ accent = '#a78bfa' } = {}) {
    const toile = el('canvas', { className: 'piste-toile' });
    const titre = el('div', { className: 'piste-titre' });
    const total = el('div', { className: 'piste-total' });
    const racine = el('div', { className: 'piste-des', hidden: true }, toile, titre, total);
    document.body.append(racine);
    const file = [];
    let en = null, minuterie = 0, poser = 0;
    const api = { actif: true };
    const plateau = PlateauDes.creer(toile, { accent, finir: () => arrete() });
    racine.addEventListener('click', () => { file.length = 0; fermer(); });

    function fermer() {
      clearTimeout(minuterie); clearTimeout(poser);
      en = null;
      racine.classList.add('sort');
      minuterie = setTimeout(() => { racine.hidden = true; racine.classList.remove('sort'); plateau.vider(); }, 220);
    }
    function montrer(e) {
      if (!api.actif || !e || e.sorte !== 'jet') return;
      file.push(e);
      if (file.length > 4) file.splice(0, file.length - 4);
      if (!en) suivant();
    }
    function suivant() {
      clearTimeout(minuterie);
      en = file.shift();
      if (!en) { fermer(); return; }
      racine.hidden = false;
      racine.classList.remove('sort', 'fini', 'max', 'min');
      titre.replaceChildren(el('b', {}, en.de || 'MJ'), el('span', {}, en.texte || ''), en.pour && en.pour !== 'tous' ? el('small', {}, ico('eye-closed'), 'caché') : '');
      total.textContent = '';
      const des = (en.des || []).flatMap((d) => d.valeurs.map((v, i) => ({ type: `d${d.faces}`, v, garde: d.gardes?.[i] !== false })));
      if (!des.length) { arrete(); return; }
      plateau.lancer(des.map((d) => d.type));
      // Les valeurs arrivent un instant après : les dés ont le temps de rouler.
      poser = setTimeout(() => plateau.poser(des.map((d) => d.v), des.map((d) => !d.garde)), 420);
    }
    function arrete() {
      if (!en) return;
      total.textContent = Formules.joli(en.total);
      racine.classList.add('fini');
      if (en.critique === 'critique') racine.classList.add('max');
      if (en.critique === 'echec') racine.classList.add('min');
      minuterie = setTimeout(suivant, file.length ? 900 : 2400);
    }
    const vider = () => { file.length = 0; if (!racine.hidden) fermer(); };
    return Object.assign(api, { montrer, fermer, vider });
  }
  return { creer };
})();

const ComposeurDes = (() => {
  const FACES = [4, 6, 8, 10, 12, 20, 100];
  function creer({ lancer, cle = 'volva-des-recents', piste = null, detacher = null }) {
    const pool = new Map(); // faces → nombre
    let bonus = 0, mode = ''; // mode : '' | 'avantage' | 'desavantage'
    const racine = el('div', { className: 'composeur-des' });
    const recents = () => { try { const l = JSON.parse(localStorage.getItem(cle) || '[]'); return Array.isArray(l) ? l.slice(0, 6) : []; } catch { return []; } };
    function formule() {
      const parts = [];
      for (const f of FACES) {
        const n = pool.get(f) || 0;
        if (!n) continue;
        if (f === 20 && n === 1 && mode) parts.push(mode === 'avantage' ? '2d20kh1' : '2d20kl1');
        else parts.push(`${n}d${f}`);
      }
      if (!parts.length) return '';
      return parts.join(' + ') + (bonus > 0 ? ` + ${bonus}` : bonus < 0 ? ` - ${-bonus}` : '');
    }
    function partir(f) {
      if (!f) return;
      lancer(f);
      localStorage.setItem(cle, JSON.stringify([f, ...recents().filter((x) => x !== f)].slice(0, 6)));
      pool.clear(); bonus = 0; mode = '';
      dessiner();
    }
    function dessiner() {
      const f = formule();
      const d20 = (pool.get(20) || 0) === 1;
      racine.replaceChildren(
        el('div', { className: 'des' }, ...FACES.map((n) => {
          const k = pool.get(n) || 0;
          return el('button', { className: `de${k ? ' on' : ''}`, title: `Ajouter un d${n} (clic droit : en retirer un)`,
            onclick: () => { pool.set(n, Math.min(40, k + 1)); dessiner(); },
            oncontextmenu: (ev) => { ev.preventDefault(); if (k > 1) pool.set(n, k - 1); else pool.delete(n); dessiner(); } },
          k ? el('span', { className: 'nb' }, `${k}×`) : '', `d${n}`);
        }),
        piste ? el('button', { className: `de anime${piste.actif ? ' on' : ''}`, title: piste.actif ? 'Dés animés : oui (cliquer pour les couper)' : 'Dés animés : non (cliquer pour les voir rouler)',
          onclick: () => { piste.actif = !piste.actif; localStorage.setItem('volva-des-animes', piste.actif ? '1' : '0'); dessiner(); } }, ico(piste.actif ? 'eye' : 'eye-closed')) : '',
        detacher ? el('button', { className: 'de anime detacher', title: 'Mettre les dés dans une fenêtre à part', onclick: detacher }, ico('link-external')) : ''),
        // Völva 0.9.1 : une seule rangée de hauteur fixe sous les dés, pour que rien ne saute quand on choisit un dé.
        el('div', { className: 'rangee-des' }, ...(f ? [
          el('div', { className: 'bonus' },
            el('button', { className: 'icon-button', title: 'Bonus −1', onclick: () => { bonus -= 1; dessiner(); } }, ico('remove')),
            el('span', { title: 'Bonus ou malus' }, bonus >= 0 ? `+${bonus}` : String(bonus)),
            el('button', { className: 'icon-button', title: 'Bonus +1', onclick: () => { bonus += 1; dessiner(); } }, ico('add'))),
          d20 ? el('button', { className: `puce${mode === 'avantage' ? ' on' : ''}`, title: 'Avantage (2d20, le meilleur)', onclick: () => { mode = mode === 'avantage' ? '' : 'avantage'; dessiner(); } }, 'Av.') : '',
          d20 ? el('button', { className: `puce${mode === 'desavantage' ? ' on' : ''}`, title: 'Désavantage (2d20, le pire)', onclick: () => { mode = mode === 'desavantage' ? '' : 'desavantage'; dessiner(); } }, 'Désav.') : '',
          el('span', { className: 'spacer' }),
          el('button', { className: 'icon-button', title: 'Vider', onclick: () => { pool.clear(); bonus = 0; mode = ''; dessiner(); } }, ico('close')),
          el('button', { className: 'button primary small lancer-des', title: `Lancer ${f}`, onclick: () => partir(f) }, ico('symbol-event'), 'Lancer'),
        ] : recents().length ? [el('small', {}, 'Relancer'), ...recents().map((r) => el('button', { className: 'puce', onclick: () => partir(r) }, r))]
          : [el('small', { className: 'aide-des' }, 'Clique sur des dés (plusieurs fois pour en prendre plusieurs).')])));
    }
    dessiner();
    return racine;
  }
  return { creer };
})();
