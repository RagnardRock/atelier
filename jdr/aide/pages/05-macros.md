# Macros

![Une macro en blocs](03-macro-blocs.webp)

Une macro est une action en blocs : elle lance des dés, annonce un résultat, pose une question, change une fiche. En séance, elle devient un bouton.

Chaque bloc fait une chose, de haut en bas. Pas de code : seulement des formules de dés.

## Pas à pas : trois macros

Les exemples utilisent `@agilite`. Avec les règles D&D, remplace par `@mod_dex`.

### 1. Un jet simple

1. Macros › **+** › **Une formule (simple)**.
2. Nom : `Test d’Agilité`.
3. Dans le bloc **Lancer** : Libellé `Agilité`, Formule `1d20 + @agilite`.
4. Panneau **Essai** : choisis une fiche, **Lancer**. Le résultat s’affiche dessous, avec le détail des dés.

### 2. Une attaque qui touche ou rate

1. **+** › **Une formule (simple)**. Nom : `Tir`.
2. Bloc **Lancer** : Libellé `Attaque`, Formule `1d20 + @agilite`, Garder dans `attaque`.
3. **+ Bloc** › **Demander un nombre**. Question `Défense de la cible ?`, Garder dans `defense`, Par défaut `12`.
4. **+ Bloc** › **Si… alors…**, champ Si : `@attaque >= @defense`.
5. Sous **Alors** : **+ Bloc** › **Lancer**, Libellé `Dégâts`, Formule `2d6`, Garder dans `degats`. Puis **+ Bloc** › **Annoncer** : `@nom touche et inflige @degats dégâts.`
6. Sous **Sinon** : **+ Bloc** › **Annoncer** : `@nom rate.`
7. **Essai** › **Lancer**. Une fenêtre demande la défense, puis le résultat dit touché ou raté.

« Garder dans » donne un nom au résultat. Les blocs suivants le relisent avec `@`.

### 3. Une potion

1. **+** › **Soin (change les PV)**. La macro est prête : Lancer `2d4 + 2` gardé dans `soin`, Changer la fiche (PV, Ajouter, `@soin`), Annoncer.
2. **Essai** › **Lancer** : le résultat montre les PV gagnés. La fiche n’est pas modifiée pendant l’essai.

Pour des dégâts, même chose avec une formule négative : Changer la fiche, PV, Ajouter, `-1d6`.

Coche **Le joueur la voit et la lance** pour qu’elle apparaisse chez les joueurs.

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
| Résultat | Tout le monde ; Lanceur et MJ (les autres joueurs ne voient rien) ; MJ seul (le lanceur lit « résultat pour le MJ »). |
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
- Jets et messages partent dans le chat, selon le réglage **Résultat** de la macro. Si le MJ a coché « Jets et messages cachés », ses macros ne s’affichent que chez lui.
- Un joueur qui coche « Seulement au MJ » envoie ses jets et ses macros au MJ seul ; il les voit aussi.

## Les macros des joueurs

Un joueur peut écrire les macros de son personnage (bouton « Mes macros », même éditeur), en séance ou entre deux séances, si le MJ le permet (Règles › Fiche des joueurs). 60 macros par fiche au plus.

Une macro écrite ou retouchée par le joueur est marquée « écrite par le joueur ». Elle :

- ne lit pas les champs que le MJ cache ;
- ne tire que les tables visibles de tous ;
- ne change que les PV, et si la fiche est libre PV max, CA, niveau, plus les champs « modifiables par le joueur ».

Dans Macros, **Lui faire confiance** lui rend les mêmes droits que les macros du MJ.
