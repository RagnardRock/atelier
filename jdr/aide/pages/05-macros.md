# Macros

![Une macro en blocs](03-macro-blocs.webp)

Une macro est une action en blocs : elle lance des dés, annonce un résultat, pose une question, change une fiche. En séance, elle devient un bouton.

## Créer une macro

Section Macros, bouton +. Trois départs :

- **Une formule (simple)** : un seul bloc Lancer (« Attaque à l’épée »).
- **Avec des blocs** : un exemple d’attaque complet (choix normal / avantage, CA de la cible, dégâts si ça touche).
- **Soin** : une potion qui lance `2d4 + 2` et l’ajoute aux PV.

La liste range les macros de la campagne, puis celles de chaque fiche. Une icône personne = écrite par un joueur ; un œil = visible des joueurs.

| Réglage | Effet |
| --- | --- |
| Nom, icône | Ce qu’affiche le bouton (16 icônes : flamme, cœur, bouclier, éclair…). |
| Pour | Toute la campagne, ou une fiche précise. |
| Le joueur la voit et la lance | Décoché : réservée au MJ. |

Dupliquer et Supprimer sont en haut à droite.

## Les blocs

| Bloc | Ce qu’il fait | Réglages |
| --- | --- | --- |
| Lancer | Lance une formule, affiche le jet, garde le total | Libellé, formule, variable (`resultat`) |
| Annoncer | Écrit un message dans le chat | Texte avec `{1d6}` et `@variables` |
| Si… alors… | Fait une chose ou une autre | Condition (`@resultat >= 15`), blocs Alors, blocs Sinon |
| Demander un choix | Pose une question à boutons | Question, réponses (12 au plus), des blocs par réponse |
| Demander un nombre | Demande un nombre | Question, variable, valeur par défaut |
| Répéter | Refait des blocs | Nombre de fois (formule, 50 au plus) ; `@tour` vaut 1, 2, 3… |
| Retenir | Calcule et garde une valeur | Variable, formule |
| Tirer une table | Tire dans une table de la campagne | Table, variable (facultative) |
| Changer la fiche | Ajoute à ou fixe une valeur | Champ (PV, PV max, CA, champs du modèle), Ajouter ou Fixer, formule |

Les blocs se montent, se descendent, se retirent. Les blocs Si, Choix et Répéter en contiennent d’autres. Le bouton `@` insère une variable.

Pour retirer des PV : Changer la fiche, champ PV, Ajouter, `-1d6`.

Garde-fous : 500 étapes par macro, 8 niveaux d’imbrication. Une question sans réponse pendant 2 minutes arrête la macro.

## Essayer

Le panneau **Essai** lance la macro sur la fiche choisie, dans le hub. Les questions s’ouvrent en fenêtres. La fiche n’est pas modifiée. Les formules mal écrites sont listées et bloquent le bouton Lancer.

## En séance

- **MJ** : les macros d’un pion sont dans l’onglet Fiche de la table. Elles agissent sur la fiche du pion. Pour un PNJ ou un monstre, un changement de PV touche le pion (chaque gobelin a ses PV).
- **Joueur** : il voit les macros de campagne cochées « visible » et celles de sa fiche. Les questions s’affichent sur sa page.
- Jets et messages partent dans le chat. Si le MJ a coché « Jets et messages cachés », ses macros ne s’affichent que chez lui.

## Les macros des joueurs

Un joueur peut écrire les macros de son personnage (bouton « Mes macros », même éditeur), en séance ou entre deux séances, si le MJ le permet (Règles › Fiche des joueurs). 60 macros par fiche au plus.

Une macro écrite ou retouchée par le joueur est marquée « écrite par le joueur ». Elle :

- ne lit pas les champs que le MJ cache ;
- ne tire que les tables visibles de tous ;
- ne change que les PV, et si la fiche est libre PV max, CA, niveau, plus les champs « modifiables par le joueur ».

Dans Macros, **Lui faire confiance** lui rend les mêmes droits que les macros du MJ.
