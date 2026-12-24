# Raccourcis et dépannage

## Hub

| Touche | Effet |
| --- | --- |
| Ctrl+K ou Ctrl+F | Chercher dans la bibliothèque |
| F1 | Cette aide |
| Ctrl+Maj+K | Loki |
| Ctrl+, | Réglages |
| Ctrl+Z / Ctrl+Y | Annuler / refaire (bibliothèque) |
| Suppr | Supprimer l’élément choisi |
| Échap | Fermer le détail ou vider la recherche |
| `[[` | Complétion des liens dans un texte |

## Table de jeu (MJ)

| Touche | Effet |
| --- | --- |
| V | Pions et vue |
| R | Règle |
| P, ou Alt+clic | Signaler |
| G | Gabarit |
| F | Révéler une zone |
| H | Cacher / montrer les pions choisis |
| N | Tour suivant |
| Suppr | Retirer les pions choisis |
| Maj+clic | Choisir plusieurs pions |
| Ctrl+Z / Ctrl+Y | Annuler / refaire |
| Échap | Vider la sélection, puis revenir à l’outil Pions |
| Clic droit | Menu du pion, de la porte, de la pièce |
| Double-clic sur un pion | Sa fiche |

## Tableaux blancs

V choisir · N note · T texte · F cadre · L relier · P crayon · S surligneur · C entourer · E gomme · Suppr retirer · Ctrl+Z / Ctrl+Y.

## Chat

| Écriture | Effet |
| --- | --- |
| `/r 1d20+5` | Un jet (`/roll`, `/j`, `/jet` aussi) |
| `/mj texte` | Message que seul le MJ voit |

## Dépannage

| Problème | Piste |
| --- | --- |
| Un joueur de la maison n’arrive pas à se connecter | Il doit être sur le même réseau. Autoriser Völva dans le pare-feu Windows (réseau privé). |
| « Les ports 7790 à 7800 sont déjà pris » | Un autre Völva (ou un autre programme) tourne déjà. Le fermer. |
| Le lien Internet ne marche pas | Vérifier l’adresse du relais et que tu es connecté (Réglages), et que `/sante` du relais répond en version 11. |
| « Le relais ne répond plus » | Völva essaie de revenir seul. Les joueurs se reconnectent ensuite d’eux-mêmes. |
| Les joueurs arrivent dans une autre campagne | L’accueil suit la campagne ouverte. Ouvrir la bonne campagne, puis rouvrir l’accueil. |
| Un joueur ne voit rien sur la carte | Brouillard actif et rien de révélé ; ou son pion n’est pas sur la scène ; ou il n’a pas de fiche attribuée. |
| Un joueur ne peut pas bouger son pion | Pion caché, pas sa fiche, ou un mur / une porte fermée sur le chemin. |
| Un joueur n’entend pas la musique | Le navigateur bloque le son tant qu’on n’a pas touché la page : toucher la page. Vérifier le volume de sa page. |
| « Mot inconnu » dans une formule | Une variable s’écrit avec `@` : `@for`, pas `for`. |
| « Variable inconnue : @x » | Le champ n’existe pas pour cette sorte de fiche. Voir Règles › Vérification. |
| « @x dépend de lui-même » | Deux variables calculées se lisent l’une l’autre. |
| Un identifiant ne veut pas changer | Une macro, une scène, l’équipe ou un tableau utilise l’élément, ou l’identifiant est pris. |
| « Termine-la d’abord » | Une autre séance est en cours. La terminer avant d’en lancer une autre. |
| Les dés ne roulent plus à l’écran | L’œil au bout de la rangée de dés est fermé. |
| Changements d’un joueur hors séance pas arrivés | Ouvrir le lien Internet de la campagne, ou Joueurs › Relever les changements. |
| Une erreur bizarre | Le fichier `volva.log` dans `%APPDATA%\atelier-jdr` dit ce qui s’est passé. |
