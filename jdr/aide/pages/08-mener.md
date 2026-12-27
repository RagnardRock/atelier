# Mener la séance

**Lancer la séance** (en haut, ou sur la séance) ouvre la table. L’accueil des joueurs s’ouvre en même temps. La séance reprend à la scène en cours, sinon à la première non jouée. Une seule séance tourne à la fois.

## L’écran

- **En-tête** : nom de la séance, une pastille par joueur (vert = connecté), les demandes à accepter, **Hub**, **Lien des joueurs**, **Terminer**.
- **Gauche** : les scènes de la séance (clic = y aller), le résumé de la scène, ses notes et documents, **Scène suivante**. Le + ajoute une autre scène de la campagne.
- **Centre** : la carte et sa barre d’outils.
- **Droite** : les onglets Chat et jets, Initiative, Fiche, Musique, Bibliothèque, Joueurs, Journal.

**Hub** ramène au hub sans couper la partie (les joueurs restent). En haut, « Retour à la table » revient.

![La table du MJ](180-mj-panneaux.webp)

## Disposition

- Les bords des colonnes se tirent ; double-clic = largeur d’origine.
- Clic droit sur un onglet, ou le bouton de disposition : **détacher** l’onglet dans une fenêtre flottante (déplaçable par sa barre, agrandie par son coin). L’épingle la raccroche.
- **Mettre le panneau à gauche / à droite**.
- **Disposition d’origine** remet tout. La disposition est gardée d’une séance à l’autre.

## La carte

| Outil | Touche | Usage |
| --- | --- | --- |
| Pions et vue | V | Choisir (Maj+clic : plusieurs), déplacer, molette pour zoomer. |
| Règle | R | Mesure en mètres ; les joueurs la voient. |
| Signaler | P ou Alt+clic | Un rond animé chez tout le monde. |
| Gabarit | G | Cercle (rayon), cône, ligne, cube. 12 au plus ; clic droit sur la carte pour les effacer. |
| Révéler une zone | F | Glisser un rectangle. |
| Recacher |  | Recache les zones révélées dans un rectangle. |
| Brouillard |  | Le couper ou le remettre. Clic droit : son intensité chez les joueurs (100 % noir, moins : la carte en gris). |
| Vision |  | La vision des pions (arrêtée par les murs). |
| Révéler une pièce |  | Liste des pièces à montrer ou recacher. |
| Calques |  | Ouvre l’onglet Calques. |
| Annuler | Ctrl+Z | Ctrl+Y ou Ctrl+Maj+Z refait. |

Le MJ voit tout. Le brouillard est assombri chez lui, opaque chez les joueurs.

**Glisser depuis la bibliothèque** sur la carte : une fiche pose un pion, une image ou une vidéo pose un décor, une musique la lance.

**Clic droit sur la carte** : ouvrir ou fermer une porte, révéler ou recacher la pièce, signaler ici, effacer les gabarits.

**Clic droit sur un pion** (ou sur la sélection) :

- Cacher aux joueurs / Montrer (H) ;
- Dégâts ou soins… : un nombre ou une formule (`7`, `2d6+3`, `-5` pour soigner 5) ;
- États… : ceux des Règles, en couleur sur le pion ; « Retirer tous les états » ;
- Aura… : un cercle coloré de N mètres autour du pion ;
- Ajouter à l’initiative / Retirer ;
- Calque… : aucun, ou un calque de la carte (le pion suit le calque) ;
- Fiche ; Retirer de la scène (Suppr).

Les PV d’un PJ sont ceux de sa fiche. Les PV d’un PNJ ou d’un monstre sont ceux du pion. Les joueurs voient leurs PV ; pour les autres pions, un mot : Indemne, Égratigné, Blessé, En sang, À terre.

## Chat et jets

- Taper un message, ou `/r 1d20+5` pour un jet (`/roll`, `/j`, `/jet` aussi). Un jet lit la fiche du pion choisi.
- `/mj texte` : un message que seul le MJ voit.
- **Jets et messages cachés (MJ seulement)** : tes jets et macros ne s’affichent que chez toi.
- **Lanceur de dés** : clic sur d4, d6, d8, d10, d12, d20, d100 pour composer, clic droit pour retirer ; bonus ± ; avantage ou désavantage avec un seul d20 ; les 6 derniers jets se relancent d’un clic. Il se détache dans sa propre fenêtre.
- **Dés animés** : les dés de verre roulent à l’écran, chez le MJ et chez chaque joueur. L’œil au bout de la rangée de dés les coupe.
- Critique (20 naturel) et échec (1 naturel) sont mis en valeur.

![Les dés animés](172-mj-des-roulent.webp)

Un nouvel message dans un onglet fermé fait briller cet onglet.

## Initiative

**Lancer l’initiative** lance la formule des Règles pour les pions choisis, ou pour tous ceux qui ne sont pas encore dans la liste. Les jets des pions cachés restent chez le MJ. La liste est triée, la valeur se corrige à la main, l’ordre se change avec Monter.

- **Tour suivant (N)** : passe au suivant, annonce « Round 2 · au tour de … » (« quelqu’un » pour un pion caché) et signale le pion. Le joueur concerné voit « C’est ton tour ! ».
- Flèche gauche : revenir en arrière.
- **Fin du combat** vide la liste.

L’initiative est facultative : rien n’oblige à jouer au tour par tour.

## Fiche

Le pion choisi : portrait, PV et bouton Dégâts / soins, caractéristiques et modificateurs, CA, vitesse, états, boutons des macros et des jets de la campagne, notes. « Modifier » ouvre la fiche dans la bibliothèque.

## Calques

L’onglet **Calques** liste les calques de la carte, du haut vers le bas, avec leurs décors et leurs pions.

| Colonne | Effet |
| --- | --- |
| Joueurs | Montrer ou cacher le calque aux joueurs, décors et pions ensemble. Le journal le note. « MJ seulement » ne se montre jamais. |
| Moi | Ta vue seule : masquer un calque chez toi ne change rien chez les joueurs. Gardé sur ce PC, carte par carte. |

Pour une embuscade : pose les monstres sur un calque masqué (clic droit › Calque…), puis montre le calque au bon moment. Un pion seul en sort par clic droit › Calque… › Aucun calque.

![L’onglet Calques](370-mj-calques.webp)

## Musique

Lecture / pause, recommencer, volume (au pourcent près, chez tout le monde), en boucle. Clic sur une musique de la bibliothèque pour la jouer. La musique est synchronisée : un joueur qui arrive l’entend au bon moment.

## Bibliothèque

Recherche et liste des éléments, avec des actions rapides : **montrer** une image, vidéo ou PDF aux joueurs ; **jouer** une musique ; **tirer** une table (dans le chat) ; **lire** une note. Un bandeau rappelle le document montré ; la croix le retire.

## Joueurs

Le même contenu que la section Joueurs du hub : liens, demandes, joueurs là, propositions de personnages. Clic sur la pastille d’un joueur dans l’en-tête :

- choisir le personnage qu’il joue, ou aucun ;
- **Envoyer sur une autre scène** : ce joueur voit une autre carte que le groupe (groupe séparé) ;
- **Ramener avec le groupe**.

## Journal

Tout est noté avec l’heure : début et fin, scènes, jets, messages (les cachés marqués « (caché) »), pièces révélées, états, musique, documents, initiative, changements de fiche faits par les joueurs, passage du temps du calendrier. 3000 entrées par séance. Il reste dans la séance.

## Terminer

**Terminer** demande confirmation, puis :

1. les joueurs voient la fin de la séance ;
2. les scènes non jouées passent à la séance suivante ;
3. la musique s’arrête, le document montré disparaît ;
4. une sauvegarde de la campagne est faite ;
5. si le relais est ouvert, chaque joueur reçoit sa copie pour l’entre-deux ;
6. le récap s’affiche chez toi et chez chaque joueur connecté.

## Récap de fin de séance

Durée, dés lancés, critiques, échecs, dégâts reçus, puis les distinctions :

| Distinction | Pour |
|---|---|
| Béni des dés | la meilleure moyenne au d20, 12 ou plus (3 jets au moins, 2 joueurs au moins) |
| Dés maudits | la plus basse, 9 ou moins, 2 points sous la meilleure |
| Roi du critique | le plus de critiques |
| Souffre-douleur | le plus de dégâts reçus (PV de son personnage qui baissent) |

Chaque joueur voit aussi ses propres chiffres et les succès qu’il vient de débloquer. Le récap se rouvre depuis l’Accueil (**Récap**).

![Le récap de fin de séance](260-mj-recap.webp)
