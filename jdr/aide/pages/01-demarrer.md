# Démarrer

Le MJ installe Völva une fois, sur Windows. Les joueurs n’installent rien.

## Installer

1. Ouvre Atelier, rayon **Jeu**, carte **Völva** (ᚹ), bouton Installer.
2. L’installeur s’appelle `Volva` (sans accent) : c’est aussi le nom inscrit dans Windows.
3. Depuis le clone du dépôt : `cd jdr`, `npm install`, `npm start`.

## L’écran des campagnes

Au lancement, Völva montre la liste des campagnes et six boutons :

| Bouton | Effet |
| --- | --- |
| Nouvelle campagne | Demande un nom et une description, crée le dossier. Règles de départ : D&D 5e (SRD). |
| Ouvrir un dossier | Ouvre une campagne rangée ailleurs. |
| Importer une campagne | Reprend un fichier `.volva` (le tien ou celui d’un autre MJ). |
| Campagne d’exemple | Crée *La crypte de Brumeval* : fiches, notes, tables, macros, séances, suivi. Bon point de départ pour essayer. |
| Ma bibliothèque du MJ | Ce qui sert à toutes tes campagnes (voir [[Bibliothèque]]). |
| Changer (dossier) | Change le dossier où Völva crée et cherche les campagnes. |

Dossier par défaut : `D:\Projets\JdR` si le disque D: existe, sinon `Documents\JdR`.

## Le hub d’une campagne

Une campagne ouverte affiche ses sections à gauche : Accueil, Bibliothèque, Séances, Cartes, Suivi, Tableaux, Règles, Macros, Joueurs. En bas : Sauvegardes, Exporter, Dossier (ouvre l’explorateur), Campagnes (retour à la liste).

En haut : le nom de la campagne, la recherche (Ctrl+K), **Lancer la séance**, les Réglages (roue) et la mise à jour (nuage).

Tout s’enregistre seul, un instant après chaque changement. Il n’y a pas de bouton Enregistrer.

## Réglages (Ctrl+,)

| Réglage | À savoir |
| --- | --- |
| Couleur d’accent | La couleur des boutons et sélections. |
| Verre dépoli | L’effet glassmorphism de l’Atelier. |
| Flou de Windows 11 | Floute le bureau derrière la fenêtre. Actif au prochain démarrage. |
| Dossier des campagnes | Même chose que « Changer » sur l’écran des campagnes. |
| Relais (adresse, compte) | L’adresse de ton relais pour jouer par Internet. Voir [[Accueillir les joueurs]]. |
| Modèle de Loki | Par défaut, Opus, Sonnet ou Haiku. |
| Commande Claude Code | `claude` en général. |
| Loki peut lancer des commandes | Rarement utile, plus lent. |
| Loki fait sans demander | Trois familles d’actions à autoriser pour de bon (voir [[Loki]]). |

## Mettre à jour

Le bouton nuage en haut cherche la dernière version et l’installe. Atelier propose aussi les mises à jour. Depuis le clone, ce bouton lance `jdr/mettre-a-jour.bat` : `git pull`, `npm install`, puis relance.
