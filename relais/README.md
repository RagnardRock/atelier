# Le relais de Saga

Un petit programme à poser sur un serveur (un VPS) pour jouer en ligne avec des amis **sans ouvrir de
port sur sa box**. Saga (le MJ) s'y connecte et reçoit un lien d'invitation ; les amis ouvrent ce lien
dans leur navigateur. Le relais ne fait que transmettre : le code de la partie, l'accord du MJ et ce
que chacun a le droit de voir se décident dans Saga, chez le MJ. Les infos cachées ne passent jamais
par le serveur.

N'importe qui peut installer son propre relais : Saga n'en connaît aucun d'avance, on lui donne
l'adresse dans ses réglages.

## Ce qu'il faut

- Un serveur Linux avec **Node.js 18 ou plus** (`node -v`).
- Un **nom de domaine** (ou un sous-domaine, ex. `relais.mon-domaine.fr`) qui pointe vers le serveur.
- **Caddy** (le plus simple : il fait le HTTPS tout seul) ou nginx devant le relais.

Aucune dépendance : c'est un seul fichier, `relais.js`.

## Installer

1. Copier `relais.js` sur le serveur, par exemple dans `/opt/saga-relais/`.
2. Choisir une **clé** (une longue phrase de passe) : seul un Saga qui la connaît peut ouvrir une partie.
   Par exemple : `openssl rand -base64 24`.
3. Le lancer comme un service, avec `saga-relais.service` (dans ce dossier) :

   ```
   sudo cp saga-relais.service /etc/systemd/system/
   sudo nano /etc/systemd/system/saga-relais.service   # mettre la clé dans RELAIS_CLE
   sudo systemctl daemon-reload
   sudo systemctl enable --now saga-relais
   ```

4. Mettre Caddy devant (fichier `/etc/caddy/Caddyfile`) :

   ```
   relais.mon-domaine.fr {
       reverse_proxy 127.0.0.1:8790 {
           flush_interval -1
       }
   }
   ```

   puis `sudo systemctl reload caddy`. Avec nginx, voir plus bas.

5. Vérifier : `https://relais.mon-domaine.fr/sante` répond `{"ok":true,...,"cle":true}`.

## Dans Saga

Multijoueur › **Réglages du relais** : l'adresse (`relais.mon-domaine.fr`) et la clé. Elles restent
dans les réglages de Saga, sur le PC du MJ. Puis **Par un relais** : Saga donne le lien à envoyer aux
amis (le code de la partie est dedans). Chaque nouveau joueur attend que le MJ l'accepte.

## Les réglages (variables d'environnement)

| Variable | Par défaut | Rôle |
|---|---|---|
| `PORT` | `8790` | Le port d'écoute |
| `HOTE` | `127.0.0.1` | L'adresse d'écoute (laisser 127.0.0.1 derrière Caddy ou nginx) |
| `RELAIS_CLE` | vide | La clé demandée à Saga. **Vide = n'importe qui peut ouvrir une partie** |
| `MAX_SALLES` | `20` | Les parties ouvertes en même temps |
| `CONFIANCE_PROXY` | `0` | `1` derrière Caddy ou nginx : l'adresse des amis est lue dans `X-Forwarded-For` |
| `DONNEES` | `./donnees` (à côté de `relais.js`) | Le dossier des campagnes (Saga 1.38). Le relais doit pouvoir y écrire |
| `MAX_CAMPAGNES` | `100` | Les campagnes gardées |
| `MAX_CAMPAGNE_MO` | `20` | La place d'une campagne (toutes ses copies), en Mo |
| `MAX_COMPTES` | `500` | Les comptes joueur (Völva 0.12) |
| `COMPTES_CLE` | vide | La clé qui chiffre les listes des comptes. Vide : une clé tirée au hasard, gardée dans `DONNEES/.cle-comptes` |
| `SMTP_HOTE`, `SMTP_PORT` | vide, `465` | Le serveur de mail du « mot de passe oublié » (TLS direct). Vide : pas de mail |
| `SMTP_UTILISATEUR`, `SMTP_MDP`, `SMTP_DE` | vide | Le compte d'envoi (`SMTP_DE` : l'expéditeur, sinon l'utilisateur) |
| `SMTP_TLS` | `oui` | `non` : un serveur de mail sur la même machine, sans chiffrement |
| `ADRESSE_PUBLIQUE` | vide | `https://…` du relais, pour le lien du mail (sinon l'en-tête Host, avec `CONFIANCE_PROXY=1`) |
| `RELAIS_ADMIN` | vide | L'identifiant du compte administrateur (Völva 0.12.5). Avec lui, plus d'ouverture sans clé ni compte MJ |

Les limites sont prudentes : 40 requêtes par seconde et par adresse, 64 Ko par demande d'un ami, une
partie fermée 90 s après que le MJ a perdu le fil (il revient dans la même partie s'il se reconnecte
avant). Les fichiers de l'interface de Saga sont gardés en mémoire le temps d'une partie (40 Mo au
plus), pour ne pas les redemander au PC du MJ à chaque ami.

## Les campagnes (Saga 1.38)

Une partie de JdR peut avoir une **salle de campagne** : un lien et un code qui ne changent plus d'une
séance à l'autre, et des téléphones reliés une fois pour toutes. Entre deux séances, chaque joueur garde sur
son téléphone une copie de sa fiche et de ses documents, et peut proposer des changements que le MJ accepte
à la séance suivante.

- Le relais garde, par campagne, l'empreinte (sha256) de son secret, pas le secret : un autre MJ ne peut
  pas prendre la salle.
- Les copies sont **chiffrées par Saga** (AES-256-GCM, une clé par joueur, donnée à ses seuls téléphones) ;
  les propositions sont chiffrées par le téléphone. Le relais ne lit ni les fiches ni les documents.
- Le MJ n'a pas de copie : ce qu'il sait ne quitte jamais son PC.
- Entre deux séances, le lien de la partie mène au compagnon (`/p/<campagne>/compagnon/`) : un compagnon déjà
  ouvert sur cet appareil (téléphone ou PC) s'ouvre de son cache et montre la copie (Saga 1.39).
- Limites : 12 Mo par copie, 40 joueurs, 60 propositions de 32 Ko, 20 Mo par campagne. Une campagne
  oubliée depuis 400 jours est effacée.

### Mettre à jour un relais déjà installé

1. Copier le nouveau `relais.js` à la place de l'ancien.
2. Vérifier que le relais peut écrire dans son dossier de données :
   - lancé depuis un dossier à soi (par exemple `/home/ubuntu/saga-relais`, utilisateur `ubuntu`) : rien à
     faire, il crée `donnees/` à côté de `relais.js` ;
   - avec le service fourni (`DynamicUser=yes`) : ajouter `StateDirectory=saga-relais` et
     `Environment=DONNEES=/var/lib/saga-relais` (voir `saga-relais.service`), puis `sudo systemctl daemon-reload`.
3. `sudo systemctl restart saga-relais`.
4. Vérifier : `/sante` répond avec `"version":6` (5 : sans les comptes MJ ; 4 : sans les comptes joueur ; 3 : liens courts qui renvoient vers `/p/…` ; 2 : avant Völva 0.8). Sans cela, Saga prévient que le relais n'est pas à jour
   et ouvre une salle ordinaire (un nouveau lien à chaque séance).

## Avec nginx

```
server {
    server_name relais.mon-domaine.fr;
    # (le HTTPS : certbot --nginx -d relais.mon-domaine.fr)
    location / {
        proxy_pass http://127.0.0.1:8790;
        proxy_http_version 1.1;
        proxy_set_header Connection '';
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_buffering off;
        proxy_read_timeout 1h;
        client_max_body_size 50m;
    }
}
```

## Mes parties : les comptes joueur (Völva 0.12, version 5)

`https://<relais>/` ouvre **Mes parties** (`mes-parties.html` et `mes-parties.js`, à copier à côté de
`relais.js`). Un joueur y crée un compte et retrouve toutes ses campagnes, de tous les MJ qui passent par ce
relais. La page du joueur y ajoute chaque campagne rejointe.

- Mots de passe : empreinte scrypt avec un sel par compte ; jamais gardés en clair.
- Liste des parties (avec les jetons) : chiffrée (AES-256-GCM) avec la clé du relais (`COMPTES_CLE`). Une copie
  de `comptes.json` seule ne dit rien. Un mot de passe oublié ne fait rien perdre.
- Sessions : un jeton par appareil (120 jours), dont le relais ne garde que l'empreinte.
- Limites : 8 essais ratés par quart d'heure et par compte, 30 comptes créés par jour et par adresse, 3 mails
  par heure et par compte.
- Les identifiants SMTP vont dans le service (`Environment=` ou un `EnvironmentFile=` lisible du seul
  service), jamais dans le dépôt.

Mettre à jour (sur le VPS, dans le dossier du relais) :

```sh
cd /home/ubuntu/saga-relais
for f in relais.js mes-parties.html mes-parties.js; do curl -fsSLO "https://raw.githubusercontent.com/RagnardRock/atelier/main/relais/$f"; done
sudo systemctl restart saga-relais
```

## Les comptes MJ (Völva 0.12.5, version 6)

Un MJ ouvre ses tables avec son compte « Mes parties » au lieu de la clé partagée (Réglages de Völva ›
**Compte MJ**). L'administrateur du relais est le compte nommé dans `RELAIS_ADMIN` : dans **Mon compte**, le
bloc **MJ du relais** liste les comptes, **Faire MJ**, **Retirer MJ**, **Couper** (ses tables se ferment tout
de suite, son coffre ne reçoit plus rien) et **Rétablir**.

- Avec `RELAIS_ADMIN`, sans `RELAIS_CLE` : seuls les comptes MJ ouvrent une table.
- Avec les deux : la clé marche encore (Saga, un MJ sans compte), sauf pour les campagnes d'un MJ coupé.
- `/sante` donne `"mj"` : le nombre de comptes MJ.

Mettre en place sur un relais déjà installé :

```sh
cd /home/ubuntu/saga-relais
for f in relais.js mes-parties.html mes-parties.js; do curl -fsSLO "https://raw.githubusercontent.com/RagnardRock/atelier/main/relais/$f"; done
sudo systemctl edit saga-relais    # ajouter : [Service] puis Environment=RELAIS_ADMIN=<ton identifiant>
sudo systemctl restart saga-relais
curl -s http://127.0.0.1:8790/sante   # "version":6
```

## « La table est ouverte » sur le téléphone (Völva 0.12.9, version 10)

Mon compte › Notifications abonne l'appareil (Web Push). Quand un MJ ouvre la salle d'une campagne, le relais
prévient chaque joueur qui la suit (au plus une fois en 4 heures). Les clés VAPID se créent toutes seules dans
`DONNEES/.vapid.json` (ou `VAPID_PUBLIQUE` / `VAPID_PRIVEE`, en base64url). Le relais doit pouvoir joindre les
services de notification (fcm.googleapis.com, push.services.mozilla.com, push.apple.com, notify.windows.com).
Il faut le HTTPS (Caddy). Mettre à jour : les trois fichiers comme plus haut, puis `/sante` doit répondre `"version":10`.

## La page du MJ et le profil du joueur (Völva 0.12.8, version 9)

Chaque partie d'un compte dit qui en est le MJ (le compte qui ouvre sa salle). `GET /comptes/mj?id=` donne la
page d'un MJ (ses campagnes, leurs joueurs et leurs personnages, ses chiffres) à ceux qui jouent à une de ses
tables. La page du joueur garde aussi ses succès avec la partie : Mes parties montre ses personnages et ses succès.
Mettre à jour : les trois fichiers comme plus haut, puis `/sante` doit répondre `"version":9`.

## La prochaine séance et le sondage (Völva 0.12.7, version 8)

Völva envoie la date de la prochaine séance et les dates proposées (`PUT /campagne/<id>/agenda`). Mes parties
les montre sur la carte de la partie ; un joueur connecté coche ses disponibilités (`POST /comptes/agenda`).
La veille, le relais écrit à chaque joueur qui a un e-mail (sauf s'il a coupé les rappels dans Mon compte).
`FUSEAU` (Europe/Paris par défaut) règle l'heure écrite dans le mail ; `ADRESSE_PUBLIQUE` ajoute le lien.
Mettre à jour : les trois fichiers comme plus haut, puis `/sante` doit répondre `"version":8`.

## Le bilan du MJ (Völva 0.12.6, version 7)

Völva connecté avec un compte MJ envoie les statistiques de chaque campagne (`POST /comptes/mj-stats`, au plus
toutes les 10 minutes et à la fin d'une séance). Elles sont chiffrées avec le compte. Mes parties montre un
bandeau MJ (préparation, jeu, séances, campagnes) et le bilan de l'année sous `#bilan/<année>`.
Mettre à jour : les trois fichiers comme plus haut, puis `/sante` doit répondre `"version":7`.

## Les liens courts (Völva 0.8)

Une campagne de Völva demande un nom court tiré de son nom (« La crypte de Brumeval » →
`la-crypte-de-brumeval`). Ses joueurs ouvrent alors `https://relais…/la-crypte-de-brumeval/` et la partie
se joue sous cette adresse (relais version 4 ; la version 3 renvoyait vers `/p/<campagne>/`). Si le nom est déjà pris par une autre campagne du relais, elle reçoit `…-2`, `…-3`.
L'ancien lien `/p/<campagne>/` marche toujours.

Un même relais peut répondre sous plusieurs adresses (une ligne `server_name` avec les deux noms, et
`certbot --nginx -d` pour chacun) : Saga et Völva peuvent garder chacun la leur.

## Comment ça marche

- Saga ouvre une salle : `GET /hote/ouvrir?cle=…` (un flux qui reste ouvert). Le relais lui donne un
  identifiant de salle et un secret.
- Un ami ouvre `https://relais…/p/<salle>/` : chaque requête est envoyée à Saga par son flux, Saga la
  rejoue sur son petit serveur de partie (le même qu'en réseau local) et renvoie la réponse par
  morceaux (`POST /hote/reponse`).
- Le relais ne lit pas le contenu : il ne connaît ni le jeu, ni les joueurs, ni le code de la partie.
