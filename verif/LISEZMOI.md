# Vérificateur de code et essais rapides

Ils tournent tout seuls sur GitHub à chaque pull request (« Vérificateur de code » dans l'onglet
**Checks**), en moins d'une minute. Les gros essais de Tafl et Saga (robot qui joue) sont à part,
dans `tests/`.

## Le vérificateur (ESLint)

Réglé dans `eslint.config.mjs`, à la racine du dépôt. Il ne regarde pas le style, seulement de vraies
erreurs : une variable ou une fonction jamais utilisée, une clé en double dans un objet (la seconde
écrase la première sans rien dire), du code jamais atteint, `x === NaN`… Il ignore les copies de
`commun/` faites par `npm install`, `foliate-js` et les fichiers `vendor/`.

## Les essais rapides (`essais/*.test.js`)

Avec `node --test`, sans fenêtre et presque sans dépendance. `charger.js` charge des scripts de
l'interface d'un outil dans un bac à sable Node, comme le fait la page.

- `github-hors-ligne.test.js` : `commun/github.js` sans réseau (Atelier 0.25.1) : les versions vues la
  dernière fois restent disponibles, et une liste rendue sans réponse de GitHub le signale.
- `reikna-formules.test.js` : formules françaises ↔ moteur de calcul, lecture de ce qu'on tape dans
  une cellule (12,5 ; 15 % ; 24/10/2026…), dates ↔ numéros de série d'Excel.
- `volva-aide.test.js` : l'aide de Völva (F1). `renderer/aide-pages.js` est à jour avec `aide/pages/*.md`,
  chaque lien `[[Page]]` mène à une page, chaque image existe, aucune adresse de serveur.
- `saga-jdr.test.js` : les dés du pack JDR (même graine = mêmes jets), formules `2d6+3`, avantage et
  désavantage, coups critiques, modificateurs et bonus de maîtrise, journal limité à 200 jets.
- `rune-bifrost.test.js` : panneau Bifrost de Rune. Zones `data-bf` d'une page (type, ligne, listes,
  formulaires), erreurs signalées (noms en double, liste sans élément, formulaire sans nom…), balise sous
  le curseur et attribut ajouté au bon endroit.
- `rune-visuel.test.js` et `rune-visuel-css.test.js` : mode visuel et Inspecteur de Rune. Élément
  cliqué retrouvé dans le code, déplacé avant / après / dans un conteneur avec son indentation,
  dupliqué (clés Bifrost renommées hors des listes), supprimé, attributs et classes, arbre de la page ;
  règle CSS d'une classe lue et écrite par appareil (ordinateur, tablette, téléphone) sans toucher
  au reste de la feuille.
- `bifrost-liens.test.js` : appli Bifrost. Une page de Bifrost reste dans la fenêtre, l'éditeur ouvert
  « dans un nouvel onglet » va dans une nouvelle fenêtre, la connexion Instagram/Facebook reste dans la
  fenêtre, un site client ou un autre site va dans le navigateur, file: et javascript: sont refusés ;
  adresse tapée dans les réglages (https ajouté, http seulement en local).
- `volva-biblio.test.js` : bibliothèque de Völva. Notes Markdown avec en-tête (aller-retour), Markdown
  échappé, dés, tables aléatoires (plages, poids, dés et tables imbriquées, pas de boucle), dossiers,
  filtres et recherche sans accents.
- `volva-regles.test.js` : Völva. Formules et dés (garder les meilleurs, @variables, fonctions), variables
  d'une fiche selon les règles et le modèle (boucle refusée), macro en blocs (choix, si, répéter,
  changer la fiche), ce qu'un joueur reçoit de la scène (brouillard, murs, pions cachés, PV), portes,
  grille, scènes reportées, et le tableau blanc (liens, traits, gomme).
- `edda-formats.test.js` : un document enregistré puis rouvert en Word, OpenDocument, RTF, Markdown
  et HTML garde son texte, gras, italique, titres, listes et tableau (dans Chromium, car les formats
  ont besoin d'une vraie page).

## Les lancer sur ton PC

```
cd verif
npm install
npx eslint ..          (le vérificateur)
cd ..\texte && npm install && cd ..\verif
npx playwright install chromium
node --test            (les essais rapides)
```

Un nouvel essai : un fichier `essais/<outil>-<sujet>.test.js`, trouvé tout seul par `node --test`.
