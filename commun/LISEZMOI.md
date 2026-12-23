# Code commun aux outils de l'Atelier

Ce dossier contient ce que les outils (Skald, Tafl, Brokk, Völva…) partagent : le **panneau Claude**, et le moyen pour Claude d'**agir dans l'outil**.

> Dans l'interface, l'assistant s'appelle **Loki** (rune ᛚ) : seuls les libellés ont changé. Le code garde le nom `claude` (fichiers, réglages `claude*`, `ClaudePanneau`), et c'est toujours Claude Code qui tourne derrière.

| Fichier | Rôle |
| --- | --- |
| `claude.js` | Processus principal : lance Claude Code, transmet tes messages et ses demandes de permission, garde l'historique des conversations par projet. |
| `mcp-commun.js` | Petit serveur MCP donné à Claude : la mémoire du projet et tes notes, lues et écrites dans le dossier partagé `%APPDATA%\atelier-commun` (tenu à jour par Atelier 0.8 ou plus). |
| `claude-panneau.js` / `.css` | Le panneau dans la fenêtre : bulles, outils utilisés, cartes Autoriser / Refuser, historique. Bouton étincelle dans la barre de titre, ou `Ctrl+Maj+K`. |
| `github.js` | Lit les Releases GitHub pour les mises à jour sans épuiser la limite de 60 demandes par heure de GitHub : le flux des Releases d'abord (non compté), l'API seulement en complément (au plus une fois par demi-heure, gardée sur le disque), et un message clair avec l'heure où réessayer si la limite est atteinte. Atelier et Saga l'utilisent aussi (`hub/commun/`, `moteur/commun/`, copiés par `npm install`). |
| `ollama.js` | L'IA locale : parle à Ollama (serveur sur le PC, `127.0.0.1:11434`), le démarre, l'installe (Windows), télécharge ou supprime les modèles, libère la carte graphique. Réglages partagés : `%APPDATA%\atelier-commun\ia-locale.json`. |
| `loki-local.js` | Loki avec un modèle local : la boucle « réfléchir → action → résultat » que Claude Code fait d'habitude, avec les mêmes actions, la même mémoire et les mêmes cartes Autoriser / Refuser. Aussi utilisé par Atelier et Rune. |
| `notifications.js` | Les notifications en bas à droite (`notify`) et les erreurs inattendues. La balise dit quel pont écouter : `data-api="brokk"`. |
| `dialogues.js` | Les fenêtres de dialogue en verre : `Dialogs.form` (une fenêtre faite d'une liste de champs) et `Dialogs.ask` (une petite question). |
| `mise-a-jour.js` | Le bouton « Mise à jour » de la barre de titre : `data-api="brokk" data-nom="Brokk"`. Avant de fermer pour s'installer, il appelle `App.avantMiseAJour()` si l'outil en a une (enregistrer ce qui ne l'est pas, ou `false` pour annuler). |
| `socle.css` | Le style de base : page, boutons, champs, barre de titre, fenêtres de dialogue, notifications, verre. Chargé avant le `style.css` de l'outil, qui garde ses couleurs (`:root`) et ce qui lui est propre. |
| `copier.js` | Recopie ces fichiers dans `<outil>/commun/`. |

**Pourquoi une copie ?** Chaque outil est fabriqué depuis son propre dossier, et son installeur
n'emporte que ce qui s'y trouve. Après chaque `npm install` (ou `npm ci`) dans `retouche/`,
`tuiles/` ou `export/`, npm lance `copier.js` tout seul (`postinstall`). Les copies sont ignorées
par git : on ne modifie que les fichiers de ce dossier-ci, puis `npm install` dans l'outil (ou
`node ../commun/copier.js`) pour les recopier.

Rune a son propre panneau Claude (`ide/`), plus riche (contexte de l'éditeur, rechargement des
fichiers). Il prend seulement `mcp-commun.js` (avec ses actions à lui depuis Rune 1.6, voir
`ide/loki-rune.js`), `ollama.js` et `loki-local.js`.

## Ce que Claude sait en arrivant

**Qui lui parle.** Atelier demande le prénom au premier lancement (modifiable dans ses réglages) et
l'écrit dans `%APPDATA%\atelier-commun\utilisateur.json`. `claude.js` le lit à chaque message : les
consignes disent à Loki comment s'appelle la personne, et le « Ragna » écrit dans les consignes et
les descriptions d'actions des outils est remplacé par ce prénom (ou « l'utilisateur » s'il manque).

À chaque lancement, `claude.js` écrit `claude-consignes.md` (dans le dossier de réglages de l'outil)
et le donne à Claude Code (`--append-system-prompt-file`) : dans quel outil il est, le projet et sa
mémoire (déjà lue), et qu'il doit passer par les actions de l'outil sans explorer le PC. Chaque outil
y ajoute ses propres consignes (`CLAUDE_CONSIGNES` dans son `main.js`).

Pour qu'il réponde vite, Claude Code n'a que ses outils de fichiers et de web (`--tools`), et
seulement le serveur MCP de l'Atelier (`--strict-mcp-config`). Les commandes (PowerShell, Bash)
s'ajoutent si la case « Claude peut lancer des commandes » est cochée dans les réglages de l'outil.

Le panneau dit ce que fait Claude quand il n'écrit rien (il réfléchit, prépare une action, ou les
serveurs de Claude ne répondent pas et Claude Code réessaie), avec le temps écoulé. ■ l'arrête,
même s'il est bloqué (au bout de 5 s, Claude Code est arrêté ; le message suivant reprend la conversation).

Sous chaque réponse, une petite ligne dit ce qu'elle a coûté en jetons (l'unité de la limite d'utilisation) :
les jetons lus (toute la conversation, relue à chaque action ; la part en cache coûte moins), écrits, le
nombre d'appels et la taille de la conversation. Au-delà de 80 000 jetons, le panneau conseille d'en
commencer une nouvelle. Ces chiffres viennent du résumé (`result`) que Claude Code envoie à la fin.

## Les actions de l'outil

Chaque outil décrit ce que Claude peut y faire dans `renderer/claude-actions.js`, avec
`ClaudePanneau.actions({ nom: { description, schema, lecture, icone, libelle, faire } })`.
`faire(args)` tourne dans la fenêtre et renvoie un texte, ou `{ texte, image: <canvas> }` pour que
Claude voie le résultat.

Le chemin d'un appel : Claude Code → `mcp-commun.js` (qui annonce les actions comme des outils
`mcp__atelier__<nom>`) → un canal privé (tube nommé sous Windows, protégé par un jeton) →
`claude.js` dans le processus principal → la fenêtre → `faire()` → et retour. Les actions
`lecture: true` ne demandent pas la permission ; les autres affichent la carte Autoriser / Refuser.

Dans l'outil installé, `mcp-commun.js` est sorti de l'archive `app.asar` (`asarUnpack` dans le
`package.json` de l'outil) : Claude Code le lance avec le Node d'Electron, qui ne peut pas lire un
script resté dans l'archive.

## Les autorisations

Chaque demande de permission appartient à une **famille** : celles de tous les outils (modifier les
fichiers du projet, retenir ou oublier, le web, les commandes), et celles de l'outil, données par
`ClaudePanneau.familles({ id: { libelle, actions: [noms] } })` (pour Tafl : `renderer/claude-familles.js`).
Une action sans famille va dans « Les autres actions de l'outil ».

Sur la carte, « Ne plus demander pour … » vaut pour toute la famille : **cette conversation** (gardé
par `claude.js`, oublié à la nouvelle conversation, à la reprise d'une autre ou au changement de
projet) ou **toujours** (`config.claudeSansDemander` de l'outil ; seulement si son `main.js` passe
`writeConfig` à `register`). C'est `claude.js` qui répond à Claude Code, sans lui confier de règles :
tout se voit et se retire avec le **bouclier** de l'en-tête du panneau (« Redemander », « Tout
redemander », si le `preload.js` de l'outil expose `autorisations` et `retirerAutorisation`), et les
familles « pour de bon » se cochent aussi dans les réglages de l'outil.

## Les menus et leurs fenêtres

Skald et Tafl donnent aussi à Claude toutes leurs commandes de menu (actions `menus`, `champs_menu`
et `menu`). Une commande qui ouvre une fenêtre de réglages passe par `Dialogs.automatique()` (dans
`commun/dialogues.js`) : la vraie fenêtre s'ouvre, se remplit avec les valeurs de
Claude comme au clavier, puis se valide toute seule. Une question (« Enregistrer ? ») prend le bouton
demandé, sinon le bouton principal. Les fenêtres de Windows (choisir un fichier, un dossier) restent
pour Ragna : pour écrire dans le projet, Claude a ses propres actions (exporter, enregistrer_sous…).

## L'IA locale (quand Claude n'est pas là)

En haut du panneau, **Auto / Claude / Local** (réglage `lokiMoteur` de chaque outil) :

- **Auto** (par défaut) : Claude Code ; si Claude n'est pas installé, pas connecté, hors ligne ou à
  sa limite d'utilisation, Loki passe au modèle local avec le même message, le dit dans le panneau,
  et reste en local jusqu'à la fin de la conversation (puis 30 minutes avant de réessayer Claude).
- **Claude** ou **Local** : toujours l'un ou l'autre.

Le modèle se choisit et se télécharge dans **Atelier › Réglages › IA locale** (Ollama s'y installe
en un clic). En local : lire, chercher et modifier les fichiers du projet, la mémoire du projet et
les actions de l'outil ; pas de web ni de commandes. Au-delà de 24 actions (Tafl), le modèle reçoit
un catalogue court et passe par `voir_action` / `faire_action` : un petit modèle s'y retrouve mieux.
Il est arrêté après 25 actions dans une même réponse (« continue » pour la suite).

La carte graphique est partagée avec ComfyUI : Tafl décharge les modèles d'Ollama avant de générer
des images, et libère ComfyUI avant une réponse locale (`avantLocal` de `register`).
