// L'aide de Völva (F1, ou le bouton ? de la barre de titre) : les pages de aide/pages/*.md,
// rangées dans aide-pages.js par aide/construire.js. Une fenêtre au-dessus de tout (liste des pages,
// recherche, page), ouverte aussi bien depuis la liste des campagnes, le hub ou la table de jeu.

const Aide = (() => {
  const IMAGES = '../aide/images/';
  let racine = null;
  let courante = 'accueil';
  let recherche = '';

  const pages = () => (typeof AIDE_PAGES !== 'undefined' ? AIDE_PAGES : []);
  const page = (id) => pages().find((p) => p.id === id) || pages()[0];
  const parTitre = (titre) => pages().find((p) => p.titre.toLowerCase() === String(titre).trim().toLowerCase());
  const nomListe = (p) => (p.id === 'accueil' ? 'Accueil' : p.titre);
  const sansAccents = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  // --- Markdown → éléments (titres, listes, tableaux, images, blocs de code, code, gras, italique, [[Page]]) ---
  function enLigne(texte) {
    const frag = document.createDocumentFragment();
    // Le code d'abord : rien n'est interprété dedans.
    String(texte).split(/(`[^`]+`)/).forEach((morceau) => {
      if (/^`[^`]+`$/.test(morceau)) { frag.append(el('code', {}, morceau.slice(1, -1))); return; }
      const re = /\[\[([^\]]+)\]\]|\*\*([^*]+)\*\*|\*([^*]+)\*/g;
      let i = 0, m;
      while ((m = re.exec(morceau))) {
        if (m.index > i) frag.append(morceau.slice(i, m.index));
        if (m[1] != null) {
          const cible = parTitre(m[1]);
          frag.append(cible ? el('a', { href: '#', className: 'aide-lien', onclick: (ev) => { ev.preventDefault(); aller(cible.id); } }, m[1]) : m[1]);
        } else if (m[2] != null) frag.append(el('strong', {}, ...enLigne(m[2]).childNodes));
        else frag.append(el('em', {}, ...enLigne(m[3]).childNodes));
        i = re.lastIndex;
      }
      if (i < morceau.length) frag.append(morceau.slice(i));
    });
    return frag;
  }

  function cellules(ligne) {
    return ligne.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
  }

  function rendre(md) {
    const article = el('article', { className: 'aide-page' });
    const lignes = md.split('\n');
    let liste = null;
    for (let n = 0; n < lignes.length; n++) {
      const l = lignes[n];
      let m;
      if (!/^\s*([-*]|\d+[.)])\s+/.test(l)) liste = null;
      if (!l.trim()) continue;
      if (/^```/.test(l)) {
        const code = [];
        for (n++; n < lignes.length && !/^```/.test(lignes[n]); n++) code.push(lignes[n]);
        article.append(el('pre', {}, el('code', {}, code.join('\n'))));
      } else if ((m = l.match(/^(#{1,4})\s+(.*)$/))) {
        article.append(el(`h${m[1].length}`, {}, enLigne(m[2])));
      } else if ((m = l.match(/^!\[([^\]]*)\]\(([^)]+)\)\s*$/))) {
        const src = IMAGES + m[2];
        article.append(el('figure', {}, el('img', { src, alt: m[1], loading: 'lazy', title: 'Agrandir', onclick: () => agrandir(src, m[1]) }), m[1] ? el('figcaption', {}, m[1]) : ''));
      } else if (/^\s*\|/.test(l)) {
        const bloc = [];
        while (n < lignes.length && /^\s*\|/.test(lignes[n])) bloc.push(lignes[n++]);
        n--;
        const [tete, , ...corps] = bloc;
        article.append(el('div', { className: 'aide-tableau' }, el('table', {},
          el('thead', {}, el('tr', {}, ...cellules(tete).map((c) => el('th', {}, enLigne(c))))),
          el('tbody', {}, ...corps.map((r) => el('tr', {}, ...cellules(r).map((c) => el('td', {}, enLigne(c)))))))));
      } else if ((m = l.match(/^\s*(?:([-*])|\d+[.)])\s+(.*)$/))) {
        const sorte = m[1] ? 'ul' : 'ol';
        if (!liste || liste.tagName.toLowerCase() !== sorte) { liste = el(sorte); article.append(liste); }
        liste.append(el('li', {}, enLigne(m[2])));
      } else if ((m = l.match(/^>\s?(.*)$/))) {
        article.append(el('blockquote', {}, enLigne(m[1])));
      } else {
        article.append(el('p', {}, enLigne(l)));
      }
    }
    return article;
  }

  // --- Recherche : les pages qui contiennent tous les mots, et les mots surlignés dans la page ---
  const mots = () => sansAccents(recherche).split(/\s+/).filter((m) => m.length > 1);
  function trouve(p) {
    const t = sansAccents(p.md);
    return mots().every((m) => t.includes(m));
  }
  function surligner(noeud) {
    const ms = mots();
    if (!ms.length) return null;
    const re = new RegExp(ms.map((m) => m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gi');
    const textes = [];
    const parcours = document.createTreeWalker(noeud, NodeFilter.SHOW_TEXT);
    while (parcours.nextNode()) textes.push(parcours.currentNode);
    let premier = null;
    for (const t of textes) {
      // On compare sans accents, mais on garde le texte tel quel : les deux ont la même longueur ici.
      const plat = sansAccents(t.data);
      if (plat.length !== t.data.length) continue;
      const frag = document.createDocumentFragment();
      let i = 0, m, vu = false;
      re.lastIndex = 0;
      while ((m = re.exec(plat))) {
        vu = true;
        frag.append(t.data.slice(i, m.index));
        const marque = el('mark', {}, t.data.slice(m.index, m.index + m[0].length));
        frag.append(marque);
        premier = premier || marque;
        i = m.index + m[0].length;
      }
      if (!vu) continue;
      frag.append(t.data.slice(i));
      t.replaceWith(frag);
    }
    return premier;
  }

  // --- La fenêtre ---
  function agrandir(src, alt) {
    const voile = el('div', { className: 'aide-zoom', title: 'Fermer', onclick: () => voile.remove() }, el('img', { src, alt }));
    racine.append(voile);
  }

  function dessiner() {
    if (!racine) return;
    const nav = $('.aide-liste', racine);
    const corps = $('.aide-corps', racine);
    const visibles = pages().filter((p) => !recherche.trim() || trouve(p));
    const p = page(courante);
    const article = rendre(p.md);
    // Le sommaire : la page ouverte se déroule et montre ses parties (les titres ##).
    const parties = $$('h2', article);
    const sousListe = el('div', { className: 'aide-parties' }, ...parties.map((h) => el('button', { className: 'aide-partie', onclick: () => { corps.scrollTo({ top: h.offsetTop - 12, behavior: 'smooth' }); } }, h.textContent)));
    nav.replaceChildren(...visibles.flatMap((x) => {
      const ouverte = x.id === courante;
      const entree = el('button', { className: `aide-entree${ouverte ? ' on' : ''}`, onclick: () => (ouverte ? corps.scrollTo({ top: 0, behavior: 'smooth' }) : aller(x.id)) },
        el('span', {}, nomListe(x)), ico(ouverte ? 'chevron-down' : 'chevron-right'));
      return ouverte && parties.length ? [entree, sousListe] : [entree];
    }));
    if (!visibles.length) nav.append(el('p', { className: 'aide' }, 'Rien trouvé.'));
    corps.replaceChildren(article);
    // La partie lue est marquée dans le sommaire.
    corps.onscroll = () => {
      let i = 0;
      parties.forEach((h, n) => { if (h.offsetTop - 40 <= corps.scrollTop) i = n; });
      sousListe.childNodes.forEach((b, n) => b.classList.toggle('on', n === i && corps.scrollTop > 0));
    };
    const premier = surligner(article);
    if (premier) premier.scrollIntoView({ block: 'center' });
    else corps.scrollTop = 0;
    corps.onscroll();
  }

  function aller(id) {
    courante = page(id).id;
    dessiner();
  }

  function ouvrir(id) {
    if (id) courante = page(id).id;
    if (racine) { dessiner(); return; }
    const champ = el('input', { type: 'search', placeholder: 'Chercher dans l\'aide…', value: recherche });
    champ.setAttribute('aria-label', 'Chercher dans l\'aide');
    champ.addEventListener('input', () => {
      recherche = champ.value;
      const premiere = pages().find((p) => !recherche.trim() || trouve(p));
      if (premiere && recherche.trim() && !trouve(page(courante))) courante = premiere.id;
      dessiner();
    });
    champ.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && champ.value) { ev.stopPropagation(); champ.value = ''; recherche = ''; dessiner(); } });
    racine = el('div', { id: 'aide', onmousedown: (ev) => { if (ev.target === racine) fermer(); } },
      el('div', { className: 'aide-fenetre', role: 'dialog', ariaLabel: 'Aide de Völva' },
        el('header', {},
          el('span', { className: 'aide-titre' }, el('img', { src: 'volva.svg', alt: '' }), 'Aide de Völva'),
          el('label', { className: 'aide-recherche' }, ico('search'), champ),
          el('button', { className: 'icon-button', title: 'Fermer (Échap)', onclick: fermer }, ico('close'))),
        el('div', { className: 'aide-milieu' },
          el('nav', { className: 'aide-liste', ariaLabel: 'Pages de l\'aide' }),
          el('div', { className: 'aide-corps' }))));
    document.body.append(racine);
    dessiner();
    champ.focus();
  }

  function fermer() {
    racine?.remove();
    racine = null;
  }

  // Les touches quand l'aide est ouverte : Échap ferme (ou l'image agrandie), F1 ferme.
  function clavier(ev) {
    if (ev.key === 'F1') { ev.preventDefault(); if (racine) fermer(); else ouvrir(); return true; }
    if (!racine) return false;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      const zoom = $('.aide-zoom', racine);
      if (zoom) zoom.remove(); else fermer();
    }
    return true; // l'aide ouverte garde le clavier pour elle
  }

  return { ouvrir, fermer, clavier, rendre, get ouverte() { return !!racine; } };
})();
