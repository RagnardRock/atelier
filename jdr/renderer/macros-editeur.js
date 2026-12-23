// Völva : l'éditeur des macros en blocs (lancer, annoncer, si… alors…, choix…), sans code.
// Partagé par le hub du MJ (section Macros) et la page des joueurs (leurs macros, Völva 0.10).
//   EditeurMacros.blocs(liste, { change(), champ(nom, controle, aide), variables: [{ cle, nom }],
//                                champsFiche: [[cle, nom]], tables: [nom] }) → élément (modifie liste en place)
// Besoin de : base.js (el, ico, ouvrirMenu), formules.js, macros.js.

const EditeurMacros = (() => {
  const champDefaut = (nom, controle, aide) => el('label', { className: 'champ' }, el('span', { className: 'champ-nom' }, nom), controle, aide ? el('span', { className: 'champ-aide' }, aide) : '');
  function blocs(liste, o = {}) {
    const zone = el('div', { className: 'blocs' });
    const redessiner = () => { zone.replaceWith(blocs(liste, o)); };
    const change = () => { o.change?.(); };
    const champ = o.champ || champDefaut;
    const texte = (b, cle, props = {}) => { const i = el('input', { type: 'text', value: b[cle] ?? '', ...props }); i.addEventListener('input', () => { b[cle] = i.value; change(); }); return i; };
    const formule = (b, cle) => {
      const i = el('input', { type: 'text', className: 'formule', value: b[cle] ?? '', spellcheck: false });
      const montrer = () => { const e = i.value.trim() ? Formules.verifier(i.value) : 'formule vide'; i.classList.toggle('faux', Boolean(e)); i.title = e || ''; };
      i.addEventListener('input', () => { b[cle] = i.value; montrer(); change(); });
      montrer();
      const at = el('button', { className: 'icon-button', title: 'Insérer une variable', onclick: (ev) => ouvrirMenu(ev.currentTarget, (o.variables || []).map((x) => ({ icone: 'symbol-variable', libelle: `@${x.cle} · ${x.nom}`, faire: () => { i.value += `@${x.cle}`; i.dispatchEvent(new Event('input')); i.focus(); } }))) }, ico('symbol-variable'));
      return el('span', { className: 'formule-cadre' }, i, at);
    };
    const ajouter = (cible, apres) => el('button', { className: 'button small ajout-bloc', onclick: (ev) => ouvrirMenu(ev.currentTarget,
      Object.entries(Macros.SORTES).map(([t, s]) => ({ icone: s.icone, libelle: s.libelle, faire: () => { cible.push(Macros.bloc(t)); change(); apres(); } }))) }, ico('add'), 'Bloc');

    liste.forEach((b, i) => {
      const s = Macros.SORTES[b.type];
      const outils = el('span', { className: 'bloc-outils' },
        el('button', { className: 'icon-button', title: 'Monter', disabled: i === 0, onclick: () => { liste.splice(i - 1, 0, ...liste.splice(i, 1)); change(); redessiner(); } }, ico('arrow-up')),
        el('button', { className: 'icon-button', title: 'Descendre', disabled: i === liste.length - 1, onclick: () => { liste.splice(i + 1, 0, ...liste.splice(i, 1)); change(); redessiner(); } }, ico('arrow-down')),
        el('button', { className: 'icon-button', title: 'Retirer', onclick: () => { liste.splice(i, 1); change(); redessiner(); } }, ico('close')));
      const tete = el('div', { className: 'bloc-tete' }, ico(s.icone), el('b', {}, s.libelle), el('span', { className: 'spacer' }), outils);
      const corps = el('div', { className: 'bloc-champs' });
      const sous = (titre, cible) => el('div', { className: 'sous-blocs' }, el('div', { className: 'sous-titre-bloc' }, titre), blocs(cible, o));
      if (b.type === 'jet') corps.append(el('div', { className: 'rangee' }, champ('Libellé', texte(b, 'libelle')), champ('Formule', formule(b, 'formule')), champ('Garder dans', texte(b, 'variable', { placeholder: 'resultat' }))));
      else if (b.type === 'annonce') corps.append(champ('Texte', texte(b, 'texte'), '{1d6} pour un dé, @variable pour une valeur'));
      else if (b.type === 'si') corps.append(champ('Si', formule(b, 'condition'), 'ex. @attaque >= 15, ou @pv <= 0 et @inconscient = 0'), sous('Alors', b.alors), sous('Sinon', b.sinon));
      else if (b.type === 'choix') {
        corps.append(champ('Question', texte(b, 'question')));
        b.options.forEach((opt, j) => {
          corps.append(el('div', { className: 'sous-blocs' },
            el('div', { className: 'sous-titre-bloc' }, el('span', {}, 'Réponse'), texte(opt, 'libelle'), el('button', { className: 'icon-button', title: 'Retirer la réponse', onclick: () => { b.options.splice(j, 1); change(); redessiner(); } }, ico('close'))),
            blocs(opt.blocs, o)));
        });
        corps.append(el('button', { className: 'button small ajout-bloc', onclick: () => { b.options.push({ libelle: 'Autre', blocs: [] }); change(); redessiner(); } }, ico('add'), 'Réponse'));
      } else if (b.type === 'nombre') corps.append(el('div', { className: 'rangee' }, champ('Question', texte(b, 'question')), champ('Garder dans', texte(b, 'variable')), champ('Par défaut', texte(b, 'defaut'))));
      else if (b.type === 'repeter') corps.append(champ('Combien de fois', formule(b, 'fois'), '@tour vaut 1, 2, 3… à chaque passage'), sous('Blocs', b.blocs));
      else if (b.type === 'variable') corps.append(el('div', { className: 'rangee' }, champ('Variable', texte(b, 'variable')), champ('Formule', formule(b, 'formule'))));
      else if (b.type === 'table') {
        const t = el('select', {}, el('option', { value: '', textContent: '(choisir)' }), ...(o.tables || []).map((x) => el('option', { value: x, textContent: x, selected: x === b.table })));
        t.addEventListener('change', () => { b.table = t.value; change(); });
        corps.append(el('div', { className: 'rangee' }, champ('Table', t), champ('Garder dans', texte(b, 'variable', { placeholder: '(facultatif)' }))));
      } else if (b.type === 'fiche') {
        const champs = o.champsFiche || [['pv', 'PV'], ['pv_max', 'PV max']];
        const ch = el('select', {}, ...champs.map(([k, l]) => el('option', { value: k, textContent: l, selected: b.champ === k })));
        ch.addEventListener('change', () => { b.champ = ch.value; change(); });
        const op = el('select', {}, el('option', { value: 'ajouter', textContent: 'Ajouter', selected: b.operation === 'ajouter' }), el('option', { value: 'fixer', textContent: 'Fixer à', selected: b.operation === 'fixer' }));
        op.addEventListener('change', () => { b.operation = op.value; change(); });
        corps.append(el('div', { className: 'rangee' }, champ('Valeur', ch), champ('Opération', op), champ('Formule', formule(b, 'formule'), 'ex. -1d6 pour des dégâts')));
      }
      zone.append(el('div', { className: `bloc bloc-${b.type}` }, tete, corps));
    });
    zone.append(ajouter(liste, redessiner));
    return zone;
  }

  return { blocs };
})();
if (typeof module !== 'undefined') module.exports = EditeurMacros;
