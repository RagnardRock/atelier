# Sauvegardes et fichiers

![Les sauvegardes](121-sauvegardes.webp)

Une campagne est un dossier de fichiers lisibles. On peut la copier, la mettre sur un disque, la versionner avec git.

## Le dossier d’une campagne

| Fichier ou dossier | Contenu |
| --- | --- |
| `campagne.json` | Nom, description, dossiers de la bibliothèque, équipe, réglages |
| `fiches/` | Une fiche par fichier (`<id>.json`) |
| `notes/` | Une note par fichier, en Markdown (`<id>.md`) |
| `tables/` | Une table aléatoire par fichier |
| `medias/` | Images, musiques, vidéos, PDF (copiés à l’import) + `medias.json` (leur rangement) |
| `cartes/`, `scenes/`, `seances/`, `tableaux/` | Un fichier JSON chacun |
| `regles.json`, `modeles.json`, `macros.json`, `suivi.json` | Règles, modèle de fiche, macros, suivi |

Le nom d’un fichier est l’identifiant de l’élément. Mieux vaut ne pas modifier ces fichiers à la main pendant que Völva est ouvert : la fenêtre garde les données en mémoire et les réécrit.

## Les données de Völva

Dans `%APPDATA%\atelier-jdr` : `config.json` (réglages, dont l’adresse du relais), `sauvegardes/`, `coffres.json` (les clés des copies des joueurs), `volva.log` (le journal technique, utile en cas de bug).

## Sauvegardes automatiques

Völva fait une copie de la campagne :

- à l’ouverture, au plus toutes les 6 heures ;
- à la fin de chaque séance ;
- à la demande (**Sauvegarder maintenant**).

Les 20 dernières sont gardées. Les fichiers des médias n’y sont pas (trop gros, rarement modifiés) : ils sont repris de la campagne.

Bouton **Sauvegardes** en bas de la barre de gauche : la liste, **Ouvrir une copie** (elle s’ouvre à côté, la campagne du jour reste intacte), **Montrer le dossier**.

## Annuler

- Bibliothèque : Ctrl+Z / Ctrl+Y, suppressions comprises (fiches, notes, tables).
- Table de jeu : Ctrl+Z / Ctrl+Y sur les pions, le brouillard, l’initiative, les portes.
- Tableaux blancs : Ctrl+Z / Ctrl+Y.
- Une suppression envoie le fichier à la corbeille de Windows.

## Exporter et importer

**Exporter** (bas de la barre de gauche) met toute la campagne dans un fichier `.volva` (un zip), médias compris. Pour la garder de côté, la passer sur un autre PC ou l’envoyer à un autre MJ. Les éléments pris dans la bibliothèque du MJ partent avec elle.

**Importer une campagne** (écran des campagnes) la reprend.

## Ce qui part chez les joueurs

Rien de ce qui est caché ne quitte le PC du MJ. Chaque joueur reçoit seulement :

- la carte sans les décors MJ ni les calques masqués, et seulement les zones qu’il voit ;
- les pions visibles dans ces zones et l’état(Indemne, Égratigné, Blessé, En sang, À terre) de ceux qu’il ne voit pas ;
- sa fiche (sans les champs « MJ seulement ») ;
- les éléments « visibles de tous », le suivi visible, les tableaux partagés ;
- les messages et jets qui ne sont pas cachés.

La copie déposée sur le relais pour l’entre-deux est chiffrée ; le relais ne peut pas la lire.
