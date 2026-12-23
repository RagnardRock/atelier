# Accueillir les joueurs

Les joueurs viennent par un lien, dans leur navigateur. Le MJ les accepte une fois ; ensuite ils reviennent seuls. Tout se règle dans la section **Joueurs**.

## Deux sortes de liens

| Lien | Quand | À savoir |
| --- | --- | --- |
| Maison | Joueurs sur le même réseau (même box) | L’adresse locale du PC du MJ, port 7790 (ou le suivant libre, jusqu’à 7800). Rien à régler. |
| Internet (relais) | Joueurs à distance | Passe par ton relais. Aucun port à ouvrir chez toi. |

Le lien du relais est court et fixe pour la campagne : `https://<ton relais>/<nom-de-la-campagne>` (`-2` si le nom est déjà pris). Il reste le même d’une séance à l’autre. Il faut le relais à jour (`/sante` en version 5).

## Régler le relais

1. Poser le relais (`relais/` dans l’Atelier) sur ton serveur.
2. Dans Völva, Réglages : **Relais des séances en ligne (adresse)**, puis **Compte MJ** (ton compte Mes parties, fait MJ par l’administrateur du relais) ou la **clé** du relais.
3. Joueurs › **Ouvrir le lien Internet (relais)**.

L’administrateur du relais (son identifiant est dans `RELAIS_ADMIN` sur le serveur) gère les MJ dans Mes parties › Mon compte › **MJ du relais** : Faire MJ, Retirer MJ, Couper (ses tables se ferment), Rétablir.

Connecté avec ton compte MJ, Völva envoie les statistiques de tes campagnes au relais. Mes parties les additionne pour toutes tes campagnes, même jouées sur un autre PC, et ouvre ton **Bilan** de l’année : heures de préparation et de jeu, séances, dés, ton mois le plus chargé, ta campagne de l’année.

![Bilan de l’année](bilan-mj.webp)

L’adresse du relais reste dans les Réglages de ton PC : elle n’est jamais écrite dans la campagne.

## Mes parties : les comptes joueur

Un joueur qui suit plusieurs campagnes n’a pas à garder tous les liens. L’adresse du relais seule, `https://<ton relais>/`, ouvre **Mes parties** : il crée un compte (identifiant, mot de passe, e-mail s’il veut) et y retrouve toutes ses campagnes, celles de tous les MJ qui passent par ce relais, sur tous ses appareils.

- Une campagne rejointe par le lien s’ajoute toute seule au compte.
- **Ouvrir** le fait entrer sans retaper son prénom, même depuis un autre appareil.
- Mot de passe oublié : un lien part par mail (si le relais sait envoyer des mails et que le compte a un e-mail). La liste est gardée.
- Chaque carte montre la couverture de la campagne (choisie dans l’Accueil de Völva), le portrait du personnage, et « Table ouverte » quand le MJ a ouvert le lien Internet.
- **Mon compte** : photo, identifiant, e-mail, mot de passe, appareils connectés, parties retirées (à remettre), suppression.
- Un joueur connecté rejoint avec son compte : pas de prénom à taper. Tu vois son `@identifiant` et sa photo dans l’équipe et dans les demandes.
- Accepté une fois, il revient depuis n’importe quel appareil où il se connecte, sans nouvelle demande. Ouvert sur deux appareils à la fois, il reçoit tout sur chacun.
- **Inviter** par identifiant (`ael`) : il entre sans que tu l’acceptes, et reçoit le personnage prévu.

Les mots de passe ne sont pas gardés en clair, et les listes sont chiffrées sur le relais.

## L’accueil des joueurs

**Ouvrir l’accueil des joueurs** les laisse se connecter avant la séance : voir leur fiche, créer leur personnage, préparer leurs tableaux. Lancer une séance l’ouvre aussi. **Fermer l’accueil** coupe tout (hors séance). L’accueil appartient à une campagne : ouvrir une autre campagne le ferme.

Chaque lien a un bouton **Copier**. À envoyer sur Discord ou ailleurs.

![Section Joueurs (adresses d’essai)](40-joueurs-lien-court.webp)

## Arrivée d’un joueur

1. Il ouvre le lien et tape son prénom.
2. Le MJ voit « X demande à rejoindre » (notification, section Joueurs, en-tête de la table). **Accepter** ou **Refuser**.
3. Si une fiche PJ porte son prénom dans le champ « Joueur », elle lui est donnée tout de suite. Sinon, le MJ choisit sa fiche dans la liste « Joueurs là ».

Un joueur accepté est « connu » : il revient sans rien demander, depuis le même navigateur, même après une coupure ou une page rechargée. **Oublier** l’oblige à redemander.

## Créer son personnage

Un joueur sans fiche peut proposer son personnage depuis sa page : nom, classe, niveau, caractéristiques (avec un bouton pour les tirer), PV max, CA, notes. Trois propositions au plus. Le MJ les voit sous **Personnages proposés** : **Valider** crée la fiche (dossier « Personnages joueurs ») et la donne au joueur ; **Refuser** l’efface.

Pour placer le pion du nouveau PJ, glisser sa fiche sur la carte depuis la bibliothèque.

## L’équipe

Une carte par joueur :

- son personnage actuel (à changer dans la liste) et ses anciens (« Avant ») ;
- son statut : en ligne, vu le…, invité pas encore venu ;
- sa présence : un point par séance jouée (16 dernières), « 5 séances sur 7 » ;
- tes notes (disponibilités, goûts).

**Inviter** ajoute quelqu’un à l’avance : son identifiant « Mes parties » ou son prénom (celui qu’il tapera) et, si tu veux, un personnage déjà prêt. Le lien est copié pour le lui envoyer. À son arrivée, il reçoit ce personnage.

Retirer quelqu’un de l’équipe garde ses personnages et ses tableaux ; s’il revient, il réapparaît.

## Succès

Völva débloque les succès de chaque joueur d’après les statistiques de la campagne (dés, critiques, dégâts reçus, séances jouées). La carte du joueur dans L’équipe montre les siens ; la liste est dans [[Côté joueur]].

## Entre deux séances

Avec le relais, chaque joueur rouvre le même lien hors séance et retrouve sa fiche, ses tableaux, ses macros, l’onglet Campagne et l’onglet Docs.

- À la fin de chaque séance, Völva dépose une copie chiffrée par joueur sur le relais. Le relais ne sait pas la lire.
- Ce que le joueur change hors séance (PV, fiche, inventaire, macros, tableaux) attend sur le relais.
- À la prochaine ouverture du lien Internet, le MJ reçoit ces changements, revérifiés comme en séance. Une notification dit ce qui a été appliqué.

Boutons : **Déposer les copies maintenant** (après une préparation hors séance) et **Relever les changements**. La date du dernier dépôt est affichée.
