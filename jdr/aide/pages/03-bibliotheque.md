# Bibliothèque

![Recherche dans la bibliothèque](03-recherche-texte.webp)

La bibliothèque range tout ce que la campagne contient : fiches, notes, tables aléatoires et médias.

## Accueil de la campagne

Le tableau de bord de la campagne :

- nom et description, modifiables sur place ;
- image de couverture (bouton image, choisie parmi les images de la bibliothèque) ;
- prochaine séance (date, compte à rebours, Lancer ou Reprendre, Préparer) et dernière séance jouée (**Récap** la rouvre) ;
- les **Statistiques** de la campagne : temps de préparation, temps de jeu, séances, dés, critiques, échecs, dégâts reçus par les personnages, puis une ligne par joueur ;
- l’équipe, avec un point vert pour qui est en ligne ;
- les derniers tableaux blancs et le suivi (quêtes en cours, date du monde) ;
- les éléments modifiés récemment et des boutons d’ajout.

Le temps de préparation compte quand tu travailles dans la campagne hors séance ; une pause de plus de 5 minutes ne compte pas. Le temps de jeu compte tant que la séance est ouverte. Les jets du MJ comptent dans les totaux, pas dans les lignes des joueurs. Les statistiques sont dans `stats.json`, dans le dossier de la campagne.

![Les statistiques de la campagne](263-accueil-chiffres.webp)

## L’écran Bibliothèque

Trois colonnes : les dossiers à gauche, la grille au centre, le détail de l’élément choisi à droite. Les bords des colonnes se tirent ; double-clic sur un bord pour revenir à la largeur d’origine.

- **Filtres** (pastilles en haut) : Tout, PJ, PNJ, Monstres, Objets, Notes, Tables, Médias.
- **Ajouter** : PJ, PNJ, Monstre, Objet, Note, Table aléatoire, Images… (médias), Dossier, Importer depuis Tafl / Saga.
- **Glisser des fichiers** dans la fenêtre les ajoute comme médias.
- **Supprimer** (bouton ou Suppr) envoie le fichier à la corbeille de Windows. Une notification propose d’annuler.
- **Ctrl+Z / Ctrl+Y** annule et refait les changements des fiches, notes et tables, créations et suppressions comprises (100 pas). Les frappes d’une même seconde et demie comptent pour un pas. Les médias n’y sont pas.
- **Dupliquer** fait une copie « (copie) ».

## Ce que chaque élément a

| Champ | Rôle |
| --- | --- |
| Dossier | Où il est rangé (« Brumeval/La taverne » pour un sous-dossier). Glisser une carte sur un dossier la range. |
| Tags | Mots séparés par des virgules, cherchables avec `#tag`. |
| Visible par | **MJ seulement** ou **Tout le monde**. « Tout le monde » le montre aux joueurs (onglet Docs, tableaux, liens). Un œil sur la carte le signale. |
| Identifiant | Le nom court du lien `[[…]]`. Voir plus bas. |

## Les fiches

Quatre sortes : **personnage joueur**, **PNJ**, **monstre**, **objet**.

| Sorte | Champs propres |
| --- | --- |
| PJ | Joueur (son prénom : la fiche lui est donnée d’office à sa connexion), Classe, Niveau, bouton **Niveau +1** |
| PNJ | Rôle |
| Monstre | FP, Nombre (poser la fiche sur une carte pose ce nombre de pions, 20 au plus) |
| Objet | Prix, Poids, Jet (lancé depuis l’inventaire) |

Toutes les fiches (sauf objet) ont : En une ligne, portrait (une image de la bibliothèque), caractéristiques avec leur modificateur, PV, PV max, CA, Vitesse (m), les champs du modèle de la campagne, les valeurs calculées (repliées), les boutons des macros et jets, et des notes (avec liens).

**Inventaire** : des lignes reliées à des fiches Objet (ou un nom libre). Quantité, case Équipé, bouton de jet si l’objet en a un, et l’or.

**Sorts et aptitudes** : nom, sorte (sort, aptitude, pouvoir, autre), jet (`2d6 + @mod_sag`), utilisations (0 = sans limite), recharge (repos court, repos long, jamais). Le bouton moins dépense une utilisation ; lancer le jet en dépense une aussi. **Repos court** recharge ce qui se recharge au repos court ; **Repos long** recharge tout.

**Niveau +1** : demande les PV gagnés (un nombre ou un jet, par défaut `1d8 + @mod_con`, puis la dernière formule utilisée) et ce que le personnage gagne. Les PV sont lancés et ajoutés, la montée est notée.

## Les notes

Du Markdown : `# titre`, `- liste`, `**gras**`, `*italique*`, `> citation`, et des liens `[[…]]`. Deux modes : Écrire et Lire. En Lire, un lien vers une table la tire d’un clic.

## Les tables aléatoires

Une ligne = un résultat et son poids (2 = deux fois plus de chances). Völva calcule le dé (d6 pour six lignes de poids 1, sinon « 1-total ») et affiche les plages comme dans un livre.

- `{2d6}` dans une ligne lance les dés au tirage : « {1d4} gobelins ».
- `[[Butin]]` tire dans une autre table (5 niveaux au plus).
- **Coller une liste** remplace les lignes, une par ligne de texte.
- **Tirer** affiche le résultat ; les derniers tirages restent visibles.

## Les médias

| Sorte | Formats |
| --- | --- |
| Image | png, jpg, jpeg, webp, gif, svg, avif |
| Musique | mp3, ogg, wav, flac, m4a, opus |
| Vidéo | mp4, webm, mov, mkv |
| PDF | pdf |

Un média sert de portrait, de fond de carte, de décor animé, de musique de scène ou de document montré aux joueurs. « Montrer le fichier » l’ouvre dans l’explorateur.

## Chercher (Ctrl+K)

La recherche fouille les noms, tags, dossiers, et les textes : notes, notes des fiches, lignes des tables. Un extrait entoure le mot trouvé. Accents et majuscules ne comptent pas.

- `#taverne` : les éléments qui ont ce tag.
- `"prêtresse qui ment"` : l’expression exacte.
- Plusieurs mots : tous doivent être présents.

Échap vide la recherche ou ferme le détail.

## Liens et identifiants

Dans une note, les notes d’une fiche ou une ligne de table :

- `[[epee-longue]]` : lien par identifiant (conseillé, il survit au renommage) ;
- `[[Épée longue]]` : lien par nom ;
- `[[epee-longue|la lame du roi]]` : lien avec un autre texte affiché.

Taper `[[` ouvre la complétion (flèches, Entrée ou Tab, Échap). Chaque élément montre son lien (bouton copier), **Mène à** (ce qu’il cite) et **Cité dans** (ce qui le cite).

L’identifiant d’un élément neuf suit son nom tant qu’il garde le nom par défaut (« nouvelle-note » devient « la-taverne »). Il se change à la main dans le détail ; les liens des textes suivent. Il ne change plus si une macro, une scène, l’équipe ou un tableau utilise l’élément. Un identifiant déjà pris prend `-2`, `-3`…

Pour une liste d’armes, de sorts ou de PNJ : une note avec une ligne `- [[id]]` par élément. Chaque élément affiche alors « Cité dans » cette note.

## La bibliothèque du MJ

Une bibliothèque commune à toutes les campagnes, pour les PNJ récurrents, monstres, tables, musiques. C’est un dossier « Bibliothèque du MJ » dans le dossier des campagnes.

- Sur un élément d’une campagne : **Dans ma bibliothèque du MJ** l’y copie.
- Dans la bibliothèque d’une campagne : bouton **Bibliothèque du MJ**, coche les éléments, **Copier dans la campagne**.
- La copie se souvient de son modèle. Si le modèle change, la copie propose **Mettre à jour** ; dans l’autre sens, **Mettre à jour ma bibliothèque du MJ**.
- Ouverte depuis une campagne, la bibliothèque du MJ a un bouton **Retour**.

## Importer depuis Tafl / Saga

Ajouter › Importer depuis Tafl / Saga, puis choisir le dossier d’un jeu. Filtres : Cartes, Monstres, Personnages, Objets, Sorts, Rencontres. Tout cocher, choisir le dossier de rangement, importer.

- **Cartes** : dessinées avec leurs tuiles, en grille, pièces comprises. Option : murs aux cases bloquées (ils arrêtent la vue).
- **Monstres** (pack JDR) : une fiche complète et une macro par attaque.
- **Personnages** : PJ ou PNJ selon le jeu. **Objets** : fiches Objet.
- **Sorts** : une note chacun. **Rencontres** : une note avec des liens vers les monstres.
