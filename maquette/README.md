# Drög ᛟ

L'outil de maquettes de sites de l'Atelier. On **dessine** un site librement (sans code), on le
**montre** au client (images, PDF annoté, présentation), puis on l'**envoie dans Rune** : le HTML et le
CSS sont déjà écrits et les zones modifiables par le client déjà flaggées pour Bifrost.

« Drög » veut dire « brouillon » en islandais.

## Lancer depuis le clone

```
cd maquette
npm install
npm start
```

## Ce qu'on fait dans Drög

- **Pages** : une maquette = plusieurs pages (la première devient `index.html`). Un élément **Menu**
  liste toutes les pages tout seul.
- **Toile** : la page est dessinée en vrai HTML, à la largeur d'un ordinateur (1280), d'une tablette (820)
  ou d'un téléphone (390). Ctrl+molette pour zoomer, Espace (ou H) pour faire défiler.
- **Outils** : Sélection (V), Main (H), Cadre (F), Forme (U : rectangle, ellipse, étoile, triangle,
  losange, hexagone, flèche, bulle), Texte (T), Image (K), Bouton (B), Menu (M), Formulaire (G),
  Annotation (P).
- **Cadres** : chaque cadre range ses éléments **librement** (placés à la souris, X et largeur en %
  du cadre), en **colonne**, en **ligne** ou en **grille**. Sur téléphone, un cadre libre ou en ligne
  empile ses éléments (réglable). Un cadre peut être **découpé** en forme (étoile, ellipse…) : la photo
  qu'il contient prend sa forme. Une forme se transforme en cadre découpé avec « Utiliser comme cadre ».
- **Calques** : l'arbre de la page ; double-clic pour renommer, flèches pour changer l'ordre.
- **Couleurs** : les couleurs et polices du site, réutilisées partout (« var:… ») ; elles deviennent
  le thème Bifrost (`assets/bf-theme.css`).
- **Inspecteur** : place, taille, disposition, style, texte, image (recadrage, zoom, rotation), lien,
  et **Bifrost** : ce que le client pourra modifier (texte, texte riche, image, lien, liste) et la clé.
  Les clés en double sont signalées.
- **Blocs** : la bibliothèque de ton Bifrost (blocs fournis + « Mes blocs »), la même que dans Rune et le
  mode dev de Bifrost. Drög reprend la connexion de Rune s'il en a une, sinon il se connecte lui-même
  (e-mail, mot de passe, code de double authentification). Un clic insère un bloc après la section choisie.
  « Enregistrer comme bloc » (inspecteur d'un cadre) range ce cadre dans « Mes blocs » : HTML flaggé + son
  style, utilisable partout ; réinséré dans Drög, il redevient modifiable.
- **Formulaire** : un formulaire de contact branché sur Bifrost (`data-bf-formulaire`), champs réglables,
  page de remerciement au choix.
- **Prototype** : effet au survol des boutons, menu replié derrière ☰ sur téléphone (sans script), liens
  entre pages cliquables dans la présentation.
- **Skald** : « Retoucher dans Skald » sur une image ; quand tu l'enregistres dans Skald, elle se met à jour.
- **Rendus** : Croquis (dessiné à la main), Maquette (gris), Final. Le même dessin, plus ou moins fini.
- **Annotations** : des pastilles numérotées avec un texte, pour expliquer au client. Elles vont dans
  le PDF et la présentation, jamais dans le site.

Raccourcis : Ctrl+Z / Ctrl+Y, Ctrl+D (dupliquer), Ctrl+C / Ctrl+V (même entre pages), Suppr, flèches
(1 px, 10 avec Maj), Échap (remonter au cadre parent), Entrée ou double-clic (écrire), Ctrl+0 (ajuster),
F5 (présenter), Ctrl+S / Ctrl+O / Ctrl+N.

## Les exports

| Export | Pour qui | Ce qui sort |
|---|---|---|
| Images PNG | le client | chaque page en entier, à une ou trois largeurs d'écran |
| PDF | le client | toutes les pages, annotations numérotées et leur texte sous chaque page |
| Présentation (F5) | le client, en rendez-vous | le site en plein écran, boutons et menu cliquables |
| Site pour Rune | toi | `index.html` et les autres pages, `assets/style.css`, `assets/bf-theme.css`, `assets/images/` ; ouvert dans Rune en un clic |

Le site exporté est du HTML/CSS simple (ordinateur d'abord, puis `@media` tablette ≤ 1024 px et
téléphone ≤ 640 px). Les flags suivent ceux du panneau Bifrost de Rune : `data-bf`, `data-bf-type="riche"`,
`data-bf-liste` et `data-bf-element`. Dans une liste, tous les éléments partagent les classes du premier,
pour qu'un élément ajouté par le client ait le même style.

## Le code

| Fichier | Rôle |
|---|---|
| `main.js` | Fenêtre, fichiers `.drog`, exports (fenêtre cachée pour le PNG et le PDF), ouverture dans Rune, mise à jour |
| `renderer/doc.js` | Le document (pages, éléments, couleurs, images) et ses outils (parcours, copie, vérification des clés) |
| `renderer/rendu.js` | Maquette → HTML + CSS : le même code pour la toile et pour les exports |
| `renderer/toile.js` | La toile : choisir, déplacer, redimensionner, dessiner, écrire, déposer des images, zoom |
| `renderer/panneaux.js` | Pages, calques, couleurs, inspecteur |
| `renderer/blocs.js` | L'onglet Blocs : connexion à Bifrost, insérer un bloc, enregistrer un cadre dans « Mes blocs » |
| `bifrost.js` | Côté application : compte Bifrost (celui de Rune ou le nôtre, jeton chiffré) et API `/api/dev/blocs` |
| `renderer/exports.js` | Les exports et la présentation |
| `renderer/modeles.js` | Les points de départ (site vitrine esquissé, page vide) |
| `renderer/app.js` | L'état, l'historique, les fichiers, les raccourcis |

Un fichier `.drog` est un JSON : il contient aussi les images (réduites à 2400 px de large), pour qu'une
maquette se partage en un seul fichier. Essais rapides : `verif/essais/drog-rendu.test.js`.

## Pas encore là

Loki (premier jet d'une maquette à partir d'une phrase), icônes, envoi du prototype au client par
Bifrost avec retours (quand Bifrost aura un canal dev ↔ client).
