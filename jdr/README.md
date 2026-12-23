# Völva ᚹ

L'outil de JdR sur table de l'Atelier, pensé pour le confort du MJ et des joueurs. Il remplacera
à terme le mode table de Tafl + Saga. « Völva » : la voyante, celle qui raconte, dans les sagas.

Völva se construit par étapes (plan : Campagne > Séances > Scènes). La 0.1 est le **hub de
campagne** : tout ce que le MJ prépare, rangé au même endroit.

## Lancer depuis le clone

```
cd jdr
npm install
npm start
```

## Ce qu'on fait dans Völva 0.1

- **Campagnes** : une campagne = un dossier lisible (par défaut `D:\Projets\JdR\<campagne>`, ou
  `Documents\JdR`), modifiable dans l'écran d'accueil ou les Réglages. « Campagne d'exemple » crée
  *La crypte de Brumeval* pour essayer.
- **Accueil de la campagne** : nom, description, nombre de fiches / notes / tables / médias, derniers
  éléments modifiés, boutons d'ajout.
- **Bibliothèque** : dossiers (glisser une carte sur un dossier pour la ranger), filtres par sorte,
  recherche Ctrl+K sans accents, panneau de détail pour tout modifier. Enregistré tout seul.
  - **Fiches** : personnage joueur, PNJ, monstre, objet (caractéristiques, PV, CA, vitesse, portrait,
    notes). Les règles et fiches personnalisables arrivent en 0.2.
  - **Notes** en Markdown (Écrire / Lire). `[[Nom d'une table]]` dans une note la tire d'un clic.
  - **Tables aléatoires** : lignes avec poids, dé calculé tout seul, `{2d6}` dans une ligne,
    `[[Autre table]]` pour tirer dans une autre table, « Coller une liste ».
  - **Médias** : images, musiques, vidéos, PDF, glissés dans la fenêtre ou ajoutés par « Médias… ».
- Chaque élément a un **dossier**, des **tags** et une visibilité (MJ seulement / tout le monde),
  utilisée par les séances en ligne plus tard.
- Supprimer envoie à la corbeille de Windows.

## Raccourcis

Ctrl+K recherche · Ctrl+, Réglages · Échap ferme le détail ou vide la recherche · Suppr supprime
l'élément choisi.

## Le dossier d'une campagne

```
campagne.json        nom, description, règles, dossiers
fiches/<id>.json     une fiche par fichier
notes/<id>.md        Markdown, avec un petit en-tête (nom, dossier, tags, visible)
tables/<id>.json     une table aléatoire par fichier
medias/              les fichiers tels quels + medias.json (dossier, tags, visibilité, nom affiché)
```

Réglages et journal : `%APPDATA%\atelier-jdr` (`volva.log`).

## Les étapes suivantes

0.2 règles, fiches et macros · 0.3 cartes, scènes et séances · 0.4 séance en ligne · 0.5 confort de
jeu · 0.6 import Tafl/Saga, export et Loki · 0.7 enregistrement audio et transcription · 1.0 première
vraie séance.
