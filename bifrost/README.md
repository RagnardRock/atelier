# Bifrost ᛒ (l'appli)

L'appli de bureau de **Bifrost**, le CMS des sites clients (dépôt `RagnardRock/Bifrost`, en ligne sur
https://bifrost.ragnardrock.fr). Elle ne contient pas Bifrost : c'est une fenêtre de l'Atelier qui
ouvre ton Bifrost en ligne. Bifrost lui-même se met à jour tout seul sur le serveur ; l'appli n'a
besoin d'une nouvelle version que si sa fenêtre change.

## Ce qu'elle fait

- **Ta connexion est gardée** d'une fois sur l'autre (comme dans un navigateur, mais à part).
- **Rouvre la dernière page vue** au démarrage (réglable), sinon l'accueil de Bifrost.
- **Barre du haut** : précédent, suivant, recharger, accueil, l'adresse de la page (clic = la copier),
  ouvrir la page dans le navigateur, nouvelle fenêtre, réglages, mise à jour.
- **Les liens** : une page de Bifrost reste dans l'appli ; l'éditeur d'un site ouvert « dans un nouvel
  onglet » depuis l'espace dev s'ouvre dans une **nouvelle fenêtre** ; la connexion Instagram/Facebook
  (Gérer › Réseaux) se fait dans la fenêtre et revient sur Bifrost ; un site client en ligne, un lien
  vers un autre site, un e-mail ou un téléphone s'ouvrent dans ton **navigateur**.
- **Clic droit** : couper, copier, coller (aussi sans mise en forme), corrections d'orthographe,
  liens et images.
- **Bifrost ne répond pas** (pas d'Internet, serveur en redémarrage) : un écran le dit, avec
  « Réessayer ».
- **Téléchargements** (export ZIP d'un site…) : Windows demande où enregistrer, une notification
  prévient quand c'est fini.
- **Réglages** (engrenage ou Ctrl+,) : l'adresse de Bifrost (pour essayer un Bifrost lancé sur ce PC,
  par exemple `http://localhost:<port>`), rouvrir la dernière page.

Raccourcis : F5 ou Ctrl+R recharger, Alt+← / Alt+→ précédent / suivant, Alt+Début accueil,
Ctrl+N nouvelle fenêtre, Ctrl+molette ou Ctrl+plus / moins / 0 zoom (retenu), F12 outils de
développement de la page, Ctrl+Maj+I ceux de l'appli.

Pas de notifications push dans l'appli : Electron ne reçoit pas le Web Push. Elles restent sur le
téléphone (appli installée depuis le navigateur, PWA).

## Sécurité

La page de Bifrost tourne dans une `<webview>` séparée, sans accès au PC : seules les pages de ton
Bifrost peuvent s'y ouvrir, et seulement elles reçoivent le presse-papiers, la caméra ou les
notifications. Les règles des liens sont dans `liens.js` (essayées dans
`verif/essais/bifrost-liens.test.js`).

## Fichiers

- `main.js` : la fenêtre, la page de Bifrost (liens, clic droit, raccourcis, permissions), la mise à jour.
- `liens.js` : où s'ouvre chaque adresse (ici, nouvelle fenêtre, navigateur, refusée).
- `preload.js` : le pont `window.bifrost` de la barre du haut.
- `renderer/` : la barre du haut, l'écran « ne répond pas », les réglages.
- Données : `%APPDATA%\atelier-bifrost` (config.json, fenetre.json, bifrost.log, la session).

## Lancer depuis le clone

```
cd bifrost
npm install
npm start
```

Version : `package.json`, étiquette `bifrost-v…` (Release publiée toute seule à la fusion sur main).
