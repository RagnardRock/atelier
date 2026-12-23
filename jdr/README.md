# Völva ᚹ

L'outil de JdR sur table de l'Atelier, pensé pour le confort du MJ et des joueurs. Il remplacera
à terme le mode table de Tafl + Saga. « Völva » : la voyante, celle qui raconte, dans les sagas.

Völva se construit par étapes (plan : Campagne > Séances > Scènes). La 0.1 est le **hub de
campagne** ; la 0.5 y ajoute les règles, les macros, les cartes, les séances et la **séance en
ligne** (les joueurs jouent dans leur navigateur, rien à installer).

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

## Ce qu'apportent les 0.2 à 0.5

- **Règles** (0.2) : caractéristiques, variables calculées (`@mod_for = plancher((@for - 10) / 2)`),
  jets proposés à tous, formule d'initiative, états avec leur couleur. Départ D&D 5e (SRD) ou sur
  mesure. Les formules sont vérifiées pendant qu'on tape ; « Essai sur une fiche » montre les valeurs.
  Dés : `1d20`, `2d20kh1` (avantage), `4d6kh3`, `d%` ; fonctions `plancher`, `plafond`, `min`, `max`…
- **Modèle de fiche** : des champs en plus (nombre, jauge avec maximum, texte, case, calcul), par
  sorte de fiche (PJ, PNJ, monstre), avec qui le modifie et qui le voit.
- **Macros en blocs**, sans code : Lancer, Annoncer, Si… alors… sinon, Demander un choix, Demander
  un nombre, Répéter, Retenir une valeur, Tirer une table, Changer la fiche. Panneau « Essai ».
  Une macro est pour toute la campagne ou pour une fiche, visible des joueurs ou non.
- **Cartes** (0.3) : une image de la bibliothèque, battlemap (grille réglable) ou carte libre ;
  murs, portes, pièces (à révéler d'un clic), décors animés (images ou vidéos, calque du MJ possible).
- **Séances et scènes** : une séance = des scènes dans l'ordre ; une scène = une carte + ses pions
  (glissés depuis les fiches), son brouillard, sa musique, ses notes et documents. Les scènes non
  jouées passent à la séance suivante.
- **Séance en ligne** (0.4) : « Lancer » ouvre la table. Les joueurs viennent par un lien fixe de la
  campagne (réseau local, ou le relais réglé dans les Réglages), le MJ les accepte une fois ; ils
  reviennent ensuite seuls, même après une coupure. Chaque joueur ne reçoit que ce qu'il voit :
  brouillard, vision bloquée par les murs et portes, pions cachés, santé en mots pour les autres pions.
  Les joueurs déplacent leur pion, mesurent, signalent, lancent leurs jets et macros, modifient leur
  fiche, discutent, et peuvent **créer leur personnage** par le lien (le MJ le valide).
- **Tableaux** : un tableau blanc pour le MJ (thinking board). Notes, textes, cadres, fiches /
  notes / tables / images glissées depuis la bibliothèque, liens fléchés avec un texte, crayon,
  surligneur, entourer, gomme, couleurs, Ctrl+Z. Double-clic sur le fond : une note.
- **Confort** (0.5) : glisser fiches et médias de la bibliothèque sur la carte, musique synchronisée,
  initiative, documents montrés aux joueurs, gabarits, règle partagée, Ctrl+Z / Ctrl+Y, journal de
  séance, revenir au hub pendant la séance.

## Ce qu'apporte la 0.6

- **Tableaux des joueurs** : chaque joueur a ses tableaux blancs dans sa page (bouton Tableaux en
  haut). Il les partage à tous ou à certains (MJ compris), en lecture ou en modification, et peut
  envoyer une copie de quelques cartes à un autre joueur ou au MJ (« Reçu de … »). Le MJ voit tous
  les tableaux dans la section Tableaux et peut aussi partager les siens.
- **Fiche des joueurs en HTML** (Règles › Fiche des joueurs) : le MJ écrit la mise en page (HTML +
  CSS, avec `{{nom}}`, `data-bloc`, `data-jet`, `data-champ`…) et la voit en aperçu. Chaque joueur
  peut ajouter son propre style (bouton « Mon style »). Pas de script ni d'adresse extérieure, et la
  fiche est isolée du reste de la page.
- **Équipe** (section Joueurs) : chaque joueur, son personnage et les anciens, sa présence aux
  séances, tes notes. On peut inviter quelqu'un à l'avance, avec un personnage déjà prêt.
- **Tableau de bord** (Accueil) : couverture, prochaine et dernière séance, l'équipe, les derniers
  tableaux.

## Ce qu'apporte la 0.7

- **Loki dans Völva** (bouton étincelle, Ctrl+Maj+K) : il connaît le logiciel et prépare avec toi :
  fiches, notes, tables, macros, règles, séances, tableaux (une carte Autoriser / Refuser à chaque
  changement, ou « toujours » par famille dans les Réglages).
- **Recherche dans les textes** (Ctrl+K) : noms, tags, dossiers, mais aussi les notes, les notes des
  fiches et les lignes des tables, avec un extrait autour du mot. `#tag` pour un tag, `"deux mots"`
  pour une expression.
- **Liens entre éléments** : `[[epee-longue]]` (l'identifiant), `[[Nom]]` ou `[[id|texte]]` dans une
  note, les notes d'une fiche ou une ligne de table. Taper `[[` propose les éléments. Chaque élément
  montre son lien, ce vers quoi il mène et ce qui le cite (« Cité dans »). L'identifiant suit le
  nom d'un élément tout neuf, et se change à la main (les liens des textes suivent).
- **Bibliothèque du MJ**, commune à toutes tes campagnes : « Dans ma bibliothèque du MJ » sur un
  élément, « Bibliothèque du MJ » pour en prendre ; une copie propose « Mettre à jour » quand le
  modèle change.
- **Import depuis Tafl / Saga** (Ajouter, ou + dans Cartes) : les cartes d'un jeu Tafl dessinées
  avec leurs tuiles, en grille, avec des murs aux cases bloquées et les pièces ; du pack JDR les
  monstres (une macro par attaque), personnages, objets, sorts et rencontres (avec des liens).
- **Exporter** une campagne dans un fichier `.volva`, et **Importer une campagne** depuis l'écran
  des campagnes (pour la garder ou l'envoyer à un autre MJ).

## Ce qu'apporte la 0.8

- **Une fiche plus riche** : un inventaire relié aux fiches Objet (quantité, équipé, l'or ; le jet
  d'un objet se lance depuis l'inventaire), les sorts et aptitudes (un jet, des utilisations qui se
  rechargent au repos court ou long) et « Niveau +1 » (les PV gagnés sont lancés, la montée est
  notée). Les joueurs lancent leurs capacités et s'équipent depuis leur page.
- **Entre deux séances** : par le relais, chaque joueur rouvre le même lien et retrouve sa fiche,
  ses tableaux et l'onglet Campagne. Völva dépose une copie chiffrée pour chacun à la fin de la
  séance (le relais ne sait pas la lire) ; ce que le joueur y change arrive au MJ à la prochaine
  ouverture du lien, avec les mêmes vérifications qu'en séance.
- **Le suivi de la campagne** (section Suivi) : quêtes et pistes avec leurs objectifs, factions (de
  hostile à alliée), calendrier du monde (la date, ses mois, les événements à venir). L'œil le montre
  aux joueurs, dans l'onglet Campagne de leur page. Loki sait le remplir.
- **Sauvegardes** : une copie de la campagne à l'ouverture (au plus toutes les 6 h) et à la fin de
  chaque séance, 20 gardées ; « Ouvrir une copie » la rouvre à côté. Dans la bibliothèque, Ctrl+Z
  annule (même une suppression), Ctrl+Y refait.
- **Les dés** : un lanceur (plusieurs dés de plusieurs sortes, un bonus, l'avantage ou le
  désavantage, les derniers jets à relancer d'un clic) et les dés en verre de Saga qui roulent à
  l'écran, chez le MJ et chez chaque joueur, pour chaque jet (macros comprises). L'œil au bout de la
  rangée de dés les coupe ou les remet (chez le MJ comme chez les joueurs).
- **Sur téléphone** : la carte prend l'écran, le panneau devient un tiroir (replié, moitié, plein :
  la poignée ou l'onglet ouvert), deux doigts zooment, les touches sont plus grandes.
- **Un lien court** : par le relais, le lien de la campagne est `https://<ton relais>/<nom-de-la-campagne>`
  (il faut le relais à jour, `/sante` en version 3). À la maison, une seule adresse locale (celle de la
  vraie carte réseau). La bibliothèque du MJ ouverte depuis une campagne a un bouton Retour.
- Essayé à plusieurs : relais local, trois joueurs en même temps (dont un téléphone).

## Ce qu'apporte la 0.9

- **Panneaux réglables** : on tire le bord des colonnes (dossiers et détail du hub, scènes et panneau de la séance, panneau du joueur) ; double-clic sur le bord pour revenir à la largeur d'origine.
- **Onglets détachables** : dans la séance, le bouton de disposition (ou un clic droit sur un onglet) détache un onglet dans une fenêtre flottante, qu'on déplace par sa barre et qu'on agrandit par son coin ; l'épingle la raccroche.
- **Panneau à gauche ou à droite** : dans la séance et sur la page du joueur.
- La disposition est gardée d'une séance à l'autre ; « Disposition d'origine » remet tout en place.

## Ce qu'apporte la 0.10

- **Le joueur modifie sa fiche** : bouton « Modifier » sous la fiche (PV, PV max, CA, niveau, classe, or, caractéristiques, champs qu'on lui laisse, inventaire, capacités, notes). Le MJ revérifie tout et chaque changement est écrit dans le journal. Règles › Fiche des joueurs : « Le joueur modifie sa fiche » décoché, il ne change que les PV et les champs « modifiables par le joueur ».
- **Les macros du joueur** : « Mes macros » ouvre le même éditeur en blocs que celui du MJ (macros-editeur.js). Une macro écrite ou retouchée par le joueur ne lit que ce qu'il voit, ne tire que les tables visibles et ne change que ce qu'il peut changer ; dans Macros, « Lui faire confiance » lui rend tous les droits.
- **Entre deux séances aussi** : fiche et macros se changent hors séance et arrivent au MJ à la séance suivante.
- **Onglet Docs** : tout ce que le MJ rend « visible de tous » (notes, personnages, créatures, objets, tables, images, PDF, vidéos), rangé par sorte ; une pastille compte les nouveautés et un message annonce chaque partage. Les liens [[…]] d'une note ouvrent l'autre document s'il est partagé.
- **Calques des cartes** (0.10.1) : « Décor » et « MJ seulement », plus les calques qu'on ajoute (nom, ordre, sous ou au-dessus des pions, MJ seulement, verrouillé). L'œil masque un calque pour tout le monde ; en séance, le bouton Calques de la barre le montre ou le cache en direct (le toit d'une maison, une trappe).
- **Taille de la carte** (0.10.1) : largeur et hauteur en pixels ou en pourcentage, proportions liées ou non ; murs, pièces, décors, grille et pions des scènes suivent.
- **Volume** : un curseur continu sur la page du joueur (et au pourcent près pour le MJ) au lieu de paliers fixes.

## Ce qu'apporte la 0.11

- **Aide intégrée** (F1, ou le bouton ? de la barre de titre) : tout le mode d'emploi de Völva, pour
  le MJ et pour les joueurs, avec une partie test pas à pas, des captures, des liens entre les pages
  et une recherche. Elle s'ouvre partout (liste des campagnes, hub, table de jeu).
- Les pages sont en Markdown dans `aide/pages/`, les captures dans `aide/images/`. Après un
  changement : `node aide/construire.js` (refait `renderer/aide-pages.js`).
- **Ctrl+F** ouvre la recherche de la bibliothèque, comme Ctrl+K.
- 0.11.1 : pas à pas dans l'aide pour les Règles (petit système maison), les Macros (trois macros) et la
  fiche HTML des joueurs ; blocs de code dans l'aide. Une caractéristique ou une variable neuve prend la
  variable de son nom (« Agilité » → `@agilite` au lieu de `@carac_2`).
- 0.11.2 : le sommaire de l'aide déroule les parties de la page ouverte (clic : on y descend) ; Loki lit l'aide (action aide : sommaire, recherche, page) et peut l'ouvrir chez le MJ.

## Raccourcis

Partout : F1 aide. Hub : Ctrl+K ou Ctrl+F recherche · Ctrl+Maj+K Loki · Ctrl+, Réglages · Échap ferme le détail ou vide la recherche · Suppr
supprime l'élément choisi · Ctrl+Z / Ctrl+Y (bibliothèque) annuler, refaire.

Séance : V pions · R règle · P signaler · G gabarit · F brouillard · H cacher un pion · N tour
suivant · Suppr retirer le pion · Ctrl+Z / Ctrl+Y · Alt+clic signale · Échap.

## Le dossier d'une campagne

```
campagne.json        nom, description, règles, dossiers
fiches/<id>.json     une fiche par fichier
notes/<id>.md        Markdown, avec un petit en-tête (nom, dossier, tags, visible)
tables/<id>.json     une table aléatoire par fichier
cartes/<id>.json     une carte (image, grille, murs, portes, pièces, décors)
scenes/<id>.json     une scène (carte, pions, brouillard, musique, initiative)
seances/<id>.json    une séance (scènes dans l'ordre, journal, notes)
tableaux/<id>.json   un tableau blanc (cartes, liens, traits)
regles.json          règles de la campagne · modeles.json : modèle de fiche · macros.json
suivi.json           quêtes, factions, calendrier du monde
medias/              les fichiers tels quels + medias.json (dossier, tags, visibilité, nom affiché)
```

Réglages et journal : `%APPDATA%\atelier-jdr` (`volva.log`), avec `sauvegardes/` (les copies
automatiques) et `coffres.json` (les clés des copies des joueurs entre deux séances).

## Les étapes suivantes

0.11 enregistrement audio et transcription (Whisper en local, import Craig, export du texte) ·
1.0 première vraie séance.
