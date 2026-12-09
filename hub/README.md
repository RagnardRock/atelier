# Atelier ᚨ

Le hub de mes outils : il **lance, installe et met à jour** Rune, Skald, Brokk, Tafl et les suivants, et réunit des **widgets** pour le quotidien (notes, projets, presse-papiers, minuteurs, calendrier, et Claude).

Tout reste sur ton PC, dans `%APPDATA%\atelier-hub` : réglages (`config.json`), notes, couleurs, minuteurs, calendrier, et le journal `atelier.log`. La désinstallation ne les efface pas.

## Installer Atelier (Windows)

Comme Rune et Skald : télécharge le dernier `Atelier-Setup-….exe` dans l'onglet **Releases** du dépôt, double-clique-le (si Windows affiche « Windows a protégé votre ordinateur » : **Informations complémentaires**, puis **Exécuter quand même**). Atelier s'installe dans `%LOCALAPPDATA%\Programs\Atelier`, sans droits administrateur.

Ensuite, Atelier installe lui-même Rune, Skald, Brokk et Tafl : plus besoin d'aller dans les Releases.

## Ton prénom

Au premier lancement, Atelier demande ton prénom : il s'affiche en haut à gauche (« Bonjour … »)
et Loki le connaît dans tous les outils (il est recopié dans `%APPDATA%\atelier-commun\utilisateur.json`).
« Plus tard » redemande au prochain lancement. Il se change dans les réglages (Ctrl+,).

## La colonne Outils

Une carte par outil, avec sa version installée et la dernière publiée sur GitHub. Le bouton change selon le cas :

- **Installer** : l'outil n'est pas sur ce PC. Atelier télécharge son installeur, vérifie qu'il n'est pas abîmé (empreinte sha512 de `latest.yml`), puis l'ouvre : tu choisis le dossier comme d'habitude.
- **Mettre à jour** : une version plus récente existe. Atelier montre ce qui change, vérifie que l'outil est fermé, puis installe la nouvelle version **en silence** à la place de l'ancienne. Tes réglages sont gardés.
- **Lancer** : ouvre l'outil (double-clic sur son icône aussi). L'icône dossier ouvre son dossier d'installation.
- **Désinstaller** (corbeille, sur un outil installé, depuis Atelier 0.15) : après confirmation, et une fois l'outil fermé, Atelier lance le désinstalleur de l'outil en silence, le même que « Paramètres › Applications » de Windows (lu dans le registre, sinon `Uninstall <nom>.exe` dans son dossier), puis attend qu'il ait disparu. Les réglages et fichiers de l'outil sont gardés : en le réinstallant, tu les retrouves.

**Rangés par catégorie** (depuis Atelier 0.11) : Développement (Rune, Bifrost), Graphisme (Skald, Brokk), Bureautique (Mímir, Kenning, Reikna, Fehu, Edda), Jeu (Tafl, Saga), et « Autres » pour un outil sans catégorie. Un clic sur le titre d'une catégorie la replie ou la déplie. En haut, un **filtre façon Steam** : **Tous**, **Installés** (seulement ceux qui sont sur ce PC), et **Mises à jour** (n'apparaît que s'il y en a). Le nombre d'outils est écrit à côté. Atelier retient le filtre et les catégories repliées.

**Favoris** (depuis Atelier 0.21.1) : l'étoile en haut à droite d'une carte (visible au survol) met l'outil en favori. Les favoris passent en tête de leur catégorie, et le filtre **Favoris** (qui apparaît dès le premier favori) ne montre qu'eux. Gardés dans `config.json` (`outilsFavoris`).

**Nouveautés** (depuis Atelier 0.22.0) : le bouton mégaphone de la barre de titre (ou Ctrl+Maj+N, ou le mégaphone d'une carte d'outil) ouvre la liste de toutes les versions publiées de tous les outils et d'Atelier, des plus récentes aux plus anciennes, rangées par jour, avec les notes de GitHub (titres des PR, lien vers chaque PR). Filtre par outil à gauche, recherche dans les notes, badge « Nouveau » sur ce qui est sorti depuis la dernière visite (pastille sur le bouton ; `config.json` : `nouveautesVuesLe`). L'historique complet (plus de 100 Releases) est lu page par page dans l'API au plus une fois par jour et gardé dans `github-releases.json` (`commun/github.js` › `historique`).

Le bouton ↻ redemande les dernières versions à GitHub. Au démarrage, Atelier le fait tout seul (réglable).

**Comment Atelier trouve les outils installés.** Les installeurs de Rune, Skald, Brokk et Tafl s'inscrivent dans le registre de Windows, à l'endroit que lit « Paramètres › Applications » (nom, version, dossier). Atelier lit cet endroit ; s'il n'y trouve rien, il regarde `%LOCALAPPDATA%\Programs\<nom>`.

**Comment Atelier trouve les nouvelles versions.** Toutes les versions de tous les outils sont des Releases du même dépôt. Atelier garde pour chaque outil la plus récente dont l'étiquette commence par son préfixe (`rune-v`, `skald-v`, `brokk-v`, `tafl-v`).

**Juste après une fusion.** GitHub met quelques minutes à fabriquer l'installeur avant de publier la Release : pendant ce temps, la dernière Release est encore l'ancienne version. Atelier regarde donc aussi les fabrications en cours sur `main` (onglet « Actions » du dépôt) : la carte affiche « 0.2.0 en préparation sur GitHub… », et si tu cliques Installer ou Mettre à jour, Atelier propose d'**attendre** cette version et de l'installer dès qu'elle est publiée (il relit GitHub toutes les 30 secondes), ou d'installer l'ancienne tout de suite.

### Ajouter un futur outil

1. Une ligne de plus dans [`outils.js`](outils.js) : nom, rune, catégorie (`developpement`, `graphisme`, `bureautique`, `jeu` : la liste `CATEGORIES` en bas du fichier), description, préfixe d'étiquette, nom du `.exe`, son dossier dans le dépôt, et la version à partir de laquelle il sait ouvrir un dossier.
2. Son icône dans `renderer/outils/`, et son workflow nommé `.github/workflows/<id>.yml`.
3. Son installeur doit s'appeler `<Nom>-Setup-<version>.exe`, avec `latest.yml` dans sa Release, et sa Release **ne doit pas** être marquée « Latest » (comme Skald, Brokk, Tafl et Atelier : Rune cherche ses mises à jour dans la Release « Latest »).

## Les widgets

Chaque widget s'affiche ou se cache dans les réglages (`Ctrl+,`). Sur un écran ultralarge ils tiennent tous côte à côte ; sur un écran plus petit la zone défile.

- **Notes** : la première ligne devient le titre. Tout s'enregistre une demi-seconde après la dernière frappe. `Ctrl+N` nouvelle note, `Ctrl+F` chercher, l'épingle garde une note en haut. **Cases à cocher** (depuis Atelier 0.20) : une ligne qui commence par `- [ ] ` devient une case ; un clic la coche (`- [x]`, texte barré), Entrée crée la tâche suivante (Entrée sur une tâche vide arrête la liste), le bouton liste ou `Ctrl+Shift+L` transforme la ligne ou les lignes sélectionnées en tâches (ou l'inverse), et la liste des notes montre un compteur « 2/5 ». C'est du Markdown ordinaire dans le texte de la note, donc Loki les lit et les coche avec ses actions de notes. Les fautes d'orthographe sont soulignées ; un clic droit sur un mot souligné propose les corrections et « Ajouter au dictionnaire » (aussi dans le message à Claude). Réglages : activer ou non, et la langue (français, anglais, ou les deux).
- **Projets récents** : les dossiers de ton dossier de projets (`D:\Projets` par défaut, réglable), du plus récent au plus ancien, avec leur type (Vue, Vite, Node, HTML, Images…), leur branche Git, les fichiers modifiés (● jaune), les commits à pousser (↑) ou à récupérer (↓).
  - **Un clic ouvre le projet avec son outil**, montré par la petite icône à gauche. Atelier le devine en comptant les fichiers : un projet surtout fait d'images (PSD, AI, PNG, SVG…) s'ouvre dans **Skald** (la fenêtre « Ouvrir » se place dans le dossier), le reste dans **Rune** (sur le dossier).
  - **Clic droit** : ouvrir avec Rune, Skald ou l'Explorateur, **« Exporter les assets avec Brokk »** (Brokk s'ouvre avec ce projet comme destination), et « Toujours ouvrir ce projet avec… » pour corriger la devinette. Ce choix est gardé dans les réglages d'Atelier, rien n'est ajouté au dossier du projet.
  - Il faut Rune 0.12 et Skald 0.3 ou plus : une version plus ancienne s'ouvrirait sur son dernier dossier, alors Atelier te propose plutôt de la mettre à jour.
- **Presse-papiers et couleurs** : l'historique de ce que tu copies (texte seulement, 40 éléments) ; un clic le recopie. En haut, ta palette : clic sur une pastille = copier en HEX, clic droit = copier en RGB ou HSL. La pipette prend une couleur n'importe où sur l'écran. Un code couleur copié s'affiche avec sa pastille et le bouton ⊕ l'ajoute à la palette. Par défaut, l'historique est oublié à la fermeture (un mot de passe copié ne doit pas finir dans un fichier) ; un réglage permet de le garder.
- **Minuteurs** : 5, 15, 25 minutes, Pomodoro (25 min de travail, 5 min de pause, grande pause de 15 min toutes les 4 séances, enchaînés tout seuls), ou durée au choix avec `+`. À la fin : un carillon, une notification de Windows, et l'icône d'Atelier clignote dans la barre des tâches. Ils continuent de compter si tu fermes Atelier.
- **Calendrier** : double-clic sur un jour pour ajouter un évènement (heure facultative), clic pour le modifier ou le supprimer. Sous la grille : le jour choisi puis les 14 prochains jours. Si Atelier est ouvert, il te prévient 10 minutes avant un évènement qui a une heure.
- **Calculatrice** (depuis Atelier 0.11) : tape le calcul au clavier ou clique sur le pavé, le résultat s'affiche pendant la frappe. `+ − × ÷` (ou `* /`), puissance `^`, racine `√`, parenthèses, `π`, et la virgule comme le point. Le **pourcentage** marche comme sur une calculatrice de poche : `200 + 10 %` = 220, `200 × 10 %` = 20. La multiplication peut être sous-entendue (`2(3+4)`, `3√16`). **Rés** reprend le dernier résultat ; après `=`, un opérateur continue à partir du résultat et un chiffre commence un nouveau calcul. Clavier : Entrée calcule, Échap efface, ↑ / ↓ reprennent les calculs précédents. À droite, les 30 derniers calculs (gardés dans `calculatrice.json`) : clic pour reprendre un calcul, clic droit pour copier ou retirer. Le bouton copie le résultat sans espaces (`1234,5`), prêt à coller.
- **Claude** : une conversation avec Claude Code (celui installé sur ton PC, avec ton compte : pas de clé API). Il connaît tes notes, ton calendrier, tes projets récents avec leurs commits des 30 derniers jours, et **Atelier lui-même** (`atelier.md`, depuis Atelier 0.17 : chaque outil de `outils.js` avec sa catégorie, s'il est installé, sa version et celle publiée, et chaque widget, affiché ou caché) : avant chacun de tes messages, Atelier les écrit en Markdown dans `%APPDATA%\atelier-hub\claude` (bouton dossier du widget), et Claude les lit. Il ne modifie aucun fichier et ne lance aucune commande (outils Read, Glob, Grep), et ne voit jamais le presse-papiers. En revanche il peut **agir dans Atelier** : ajouter, modifier ou supprimer une note ou un évènement, lancer un minuteur, ouvrir un projet, lancer un outil, et depuis 0.17 **installer, mettre à jour ou désinstaller un outil** (si une version est en préparation sur GitHub, il te demande s'il faut l'attendre). Deux actions ne changent rien et ne demandent pas : **calculer** (avec l'interpréteur de la calculatrice, plus fiable qu'un calcul de tête) et **chercher les mises à jour** (comme ↻). Ces actions passent par un petit serveur MCP (`mcp-atelier.js`, le seul qu'il voit) et sont faites par les widgets eux-mêmes, qui se mettent à jour tout de suite. Avant chaque action, une carte te demande Autoriser ou Refuser ; « Toujours autoriser » ne demande plus pour cette famille d'actions (notes, calendrier, minuteurs, projets, mémoire, installation). Il a aussi une **mémoire par projet** : quand tu lui apprends quelque chose (hébergement, client, décision, étapes restantes…), il peut le retenir ; Atelier le garde dans `%APPDATA%\atelier-commun\memoire-projets.json` et le lui redonne dans `projets.md` à chaque message. Un marque-page à côté du nom du projet, dans Projets récents, montre ce qu'il retient (clic droit › « Ce que Claude retient… » pour le modifier). Dans les réglages : le modèle, la commande `claude`, s'il peut lire les fichiers de tes projets, s'il peut agir, et les familles (notes, calendrier, minuteurs, projets, mémoire, installation) d'actions qui ne demandent plus. Les conversations sont gardées dans `claude-conversations.json` : la dernière est reprise au prochain démarrage, `+` en commence une nouvelle, et le bouton horloge (ou `Ctrl+H` dans la zone de message) ouvre la **liste des conversations** : chercher, rouvrir (Claude la reprend là où elle en était), renommer, supprimer. Si Claude Code a effacé une très vieille conversation (il les garde 30 jours par défaut), Claude repart de ton message et le widget le dit.
- **Dossier partagé avec les outils** (depuis Atelier 0.8) : `%APPDATA%\atelier-commun`, pour que le Claude de Rune, Skald et Tafl sache ce que celui d'Atelier sait déjà. Il contient `memoire-projets.json` (la mémoire de chaque projet, le seul exemplaire : Atelier et les outils lisent et écrivent ce même fichier ; celle d'avant 0.8 y est déplacée au premier démarrage), `notes.md` (une copie de tes notes, réécrite à chaque changement), `projet-en-cours.json` (le dernier projet ouvert depuis Atelier et l'outil choisi) et `LISEZMOI.md` (le mode d'emploi). Quand un outil change la mémoire d'un projet, le widget Projets récents se met à jour tout seul. Réglages › « Dossier partagé avec les outils » l'ouvre. Skald, Tafl et Brokk ont leur propre panneau Claude (depuis Atelier 0.9, Skald 0.4, Tafl 0.3, Brokk 0.2) qui continue le projet ouvert depuis Atelier ; le clic droit sur un projet propose aussi Tafl.

## Mettre Atelier à jour

Le bouton nuage en haut à droite, comme dans Rune et Skald :

- Atelier **installé** : il cherche la Release `atelier-vX.Y.Z` la plus récente, la télécharge, se ferme, s'installe en silence et se relance.
- La **taille et la place de la fenêtre** (et si elle était agrandie) sont reprises au démarrage suivant (`fenetre.json`). Si l'écran où elle était n'est plus branché, elle s'ouvre au milieu de l'écran principal.
- Atelier **lancé depuis le clone** : il lance `hub/mettre-a-jour.bat` (git pull + npm install) dans sa propre fenêtre, puis se relance.

### Publier une nouvelle version d'Atelier

Monte la version dans `hub/package.json` dans la PR. Quand elle est fusionnée sur `main`, GitHub fabrique `Atelier-Setup-<version>.exe` (fichier `.github/workflows/atelier.yml`), crée l'étiquette `atelier-v<version>` et publie la Release, sans la marquer « Latest ». Pas d'étiquette à poser à la main.

Sur chaque pull request qui touche `hub/`, l'installeur est aussi fabriqué sans être publié : il se télécharge depuis l'onglet **Checks** de la PR, rubrique « Artifacts ».

## Lancer Atelier depuis le clone

```bat
cd hub
npm install
npm start
```

`F12` ouvre les outils de développement, `Ctrl+R` recharge l'interface.

## Les fichiers

| Fichier | Rôle |
|---------|------|
| `main.js` | Processus principal : fenêtre, registre de Windows, GitHub, téléchargement et lancement des installeurs, presse-papiers, fichiers de données, mise à jour d'Atelier |
| `preload.js` | Le pont : la liste des fonctions que l'interface a le droit d'appeler (`window.atelier`) |
| `outils.js` | La liste des outils gérés par Atelier |
| `claude.js` | Widget Claude côté processus principal : lance Claude Code, lui prépare les fichiers de contexte (Atelier, notes, calendrier, projets), gère les permissions et le canal des actions |
| `mcp-atelier.js` | Le serveur MCP qui donne à Claude ses actions dans Atelier (lancé par Electron en mode Node) |
| `renderer/index.html`, `style.css` | L'interface et son style (verre sombre, comme Rune et Skald) |
| `renderer/app.js` | Démarrage, thème, réglages, widgets affichés |
| `renderer/outils.js` | La colonne Outils |
| `renderer/notes.js`, `projets.js`, `presse-papiers.js`, `minuteurs.js`, `calendrier.js`, `calculatrice.js`, `claude.js` | Un fichier par widget |
| `renderer/base.js` et `../commun/notifications.js`, `dialogues.js`, `mise-a-jour.js` | Petits outils communs : raccourcis, notifications, fenêtres de dialogue, bouton de mise à jour |
