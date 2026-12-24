# Règles et formules

![La section Règles](01-regles.webp)

Völva n’impose aucun système. Les règles de la campagne se décrivent avec des formules, sans code.

Au départ, une campagne a les règles de D&D 5e. Pour un autre système, on le décrit ici. Le pas à pas suffit pour démarrer. Les tableaux plus bas servent de référence.

## Les mots à connaître

| Mot | Sens |
| --- | --- |
| Formule | Un jet de dés écrit sur une ligne : `1d20 + 2`. |
| Caractéristique | Une valeur notée sur la fiche : Force, Agilité… |
| Variable | Le nom d’une valeur, avec `@` devant, pour l’utiliser dans une formule : `@agilite`. |
| Variable calculée | Une valeur que Völva calcule à partir d’une formule, sans saisie : une défense, un modificateur. |
| Modificateur | En D&D, le bonus tiré d’une caractéristique : 14 donne +2. |

## Pas à pas : un petit système maison

Exemple : trois attributs notés de 1 à 3, et un test = 1d20 + attribut. Environ 10 minutes. À faire sur une campagne d’essai : l’étape 1 remplace les règles.

1. Règles › **Modèle de départ** › **Repartir de zéro (sur mesure)** › Remplacer.
2. Caractéristiques › **Ajouter**. Nom : `Vigueur`, puis clique ailleurs. La variable devient `@vigueur`, le nom court `VIG`.
3. Même chose pour `Agilité` (`@agilite`) et `Esprit` (`@esprit`).
4. Variables calculées › **Ajouter**. Nom : `Défense`. Formule : `10 + @agilite`.
5. Jets de la campagne › **Ajouter**. Nom : `Test d’Agilité`. Formule : `1d20 + @agilite`.
6. Initiative : `1d20 + @agilite`.
7. États › **Ajouter** : `Sonné`, avec une couleur.
8. Bibliothèque › une fiche PJ : mets 1, 2 ou 3 à chaque attribut. Un attribut laissé vide vaut 10.
9. Retour dans Règles. **Essai sur une fiche** : choisis ce PJ. Défense doit valoir 10 + son Agilité.
10. **Vérification** doit afficher « Toutes les formules sont bien écrites. » Sinon, elle dit quelle ligne corriger.
11. Le bouton lecture à côté de « Test d’Agilité » lance le jet sur la fiche d’essai.

Ensuite : une macro pour ce test ([[Macros]]), une fiche à ton goût (plus bas, « La fiche des joueurs en HTML »).

Une variable garde le nom qu’elle a reçu la première fois. Si tu renommes « Agilité » plus tard, elle reste `@agilite` : les formules qui s’en servent continuent de marcher.

## Écrire une formule

Une formule sert partout : règles, jets, macros, chat (`/r`), dégâts, montée de niveau.

| Écriture | Sens |
| --- | --- |
| `2d6`, `d20`, `d%` | Dés (`d%` = d100). 100 dés et 1000 faces au plus. |
| `4d6kh3` | Garde les 3 meilleurs. `kh` = garder haut, `kl` = garder bas. |
| `2d20kh1` / `2d20kl1` | Avantage / désavantage. |
| `+ - * /` et `( )` | Calcul (`×` et `÷` passent aussi). |
| `@for`, `@mod_dex`, `@pv` | Une variable de la fiche. |
| `@{Santé mentale}` | Une variable avec espaces ou accents (devient `@sante_mentale`). |
| `< > <= >= = !=` | Comparaison : 1 si vrai, 0 si faux. |
| `et`, `ou`, `non` | Logique (`and`, `or`, `not` aussi). `vrai` / `faux` valent 1 / 0. |
| `plancher`, `plafond`, `arrondi`, `min`, `max`, `abs` | Fonctions (`floor`, `ceil`, `round` aussi). |

Un nom de variable s’écrit en minuscules, chiffres et `_` : « Santé mentale » devient `@sante_mentale`.

Le résultat montre le détail : `1d20 [14] + 3 = 17`. Un dé écarté par `kh`/`kl` apparaît entre parenthèses. Un 20 naturel sur le premier d20 est un **critique**, un 1 naturel un **échec**.

Dans un texte (annonce de macro, ligne de table), `{1d6}` lance une formule et `@nom` met une valeur : « @nom gagne {2d6} pièces ».

## D’où vient une variable

Quand une formule lit `@x`, Völva cherche dans cet ordre :

1. les variables de la macro en cours (`@resultat`, `@tour`…) ;
2. les valeurs de la fiche : caractéristiques, `niveau`, `pv`, `pv_max`, `ca`, `vitesse`, `nombre` ;
3. les champs du modèle de fiche (et `@cle_max` pour une jauge) ;
4. les variables calculées des règles.

Une caractéristique absente de la fiche vaut 10 ; un niveau absent vaut 1. Une variable qui dépend d’elle-même est refusée. Dans une variable calculée, un dé prend sa valeur moyenne (une variable ne se relance pas à chaque lecture).

## La section Règles

Trois onglets : **Règles**, **Modèle de fiche**, **Fiche des joueurs**. Le titre (« D&D 5e (SRD) ») se renomme. **Modèle de départ** remet D&D 5e ou vide tout (« sur mesure ») ; le modèle de fiche ne change pas.

| Bloc | Contenu |
| --- | --- |
| Caractéristiques | Nom, nom court (affiché sur la fiche), variable. |
| Variables calculées | Nom, variable, formule. Ex. `@mod_for = plancher((@for - 10) / 2)`. |
| Jets de la campagne | Les jets proposés à tous en séance. Le bouton lecture les essaie sur la fiche d’essai. La liste à droite dit qui voit le résultat : tout le monde, le lanceur et le MJ, ou le MJ seul (une Perception, par exemple). |
| Initiative | La formule lancée pour chaque pion (5e : `1d20 + @init`). |
| États | Nom et couleur, posés sur les pions en séance. |
| Vérification | Liste les formules mal écrites et les variables inconnues, pendant qu’on tape. |
| Essai sur une fiche | Les valeurs calculées pour la fiche choisie. |

Le bouton `@` à côté d’une formule insère une variable.

**D&D 5e (SRD)** donne : FOR, DEX, CON, INT, SAG, CHA ; leurs modificateurs ; `@maitrise` = `2 + plancher((max(@niveau, 1) - 1) / 4)` ; `@init` ; `@perception_passive` ; les jets Initiative, Test de chaque carac, Avantage, Désavantage, Jet contre la mort ; 15 états (À terre, Agrippé, Assourdi, Aveuglé, Charmé, Effrayé, Empoisonné, Entravé, Étourdi, Inconscient, Invisible, Neutralisé, Paralysé, Pétrifié, Concentration).

## Le modèle de fiche

Les champs que les fiches ont en plus des caractéristiques, PV, CA et vitesse.

| Réglage | Choix |
| --- | --- |
| Sorte | Nombre, Jauge (valeur / max), Texte, Case à cocher, Calculé (formule) |
| Valeur de départ | Ou la formule pour un champ calculé |
| Maximum | Pour une jauge (une formule) ; lisible avec `@cle_max` |
| Bloc | Le groupe où le champ s’affiche (« Ressources ») |
| Sur les fiches | PJ, PNJ, Monstres (un modèle plus court pour les PNJ est possible) |
| Qui le modifie | Le joueur et le MJ, ou le MJ seulement |
| Qui le voit | Le joueur et le MJ, Tout le monde, ou le MJ seulement |

Exemples proposés : Santé mentale (jauge 10/10), Inspiration (case), Points de destin (nombre, 3).

## La fiche des joueurs en HTML

Optionnel. Sans rien toucher, les joueurs ont la fiche de Völva. Ce qui suit sert à changer sa mise en page ou ses couleurs. Il faut savoir lire un peu de HTML et de CSS.

### Pas à pas

Règles › **Fiche des joueurs**. Le HTML et le CSS de la fiche de Völva sont déjà dans les deux cadres. L’aperçu à droite change à chaque frappe.

1. **Changer la couleur du nom.** Dans le CSS, trouve `.identite h2` et remplace `color: var(--text-strong);` par `color: #e0b354;`.
2. **Retirer un bloc.** Dans le HTML, efface la ligne `<div data-bloc="calculees"></div>`. Les valeurs calculées disparaissent de la fiche.
3. **Ajouter un bouton de jet.** Sous `<h4>Jets</h4>`, ajoute : `<button data-jet="1d20 + @agilite">Esquive</button>`. Le joueur clique, le jet part dans le chat.
4. **Afficher une valeur.** Écris `{{agilite}}` n’importe où : la valeur de la fiche s’affiche à sa place.
5. **Ajouter un champ modifiable.** Crée d’abord le champ dans Modèle de fiche (ex. `Crédits`, sorte Nombre, modifiable par le joueur). Puis dans le HTML : `<input data-champ="credits">`.

Une erreur ne casse rien : au pire, le bloc ne s’affiche pas. **Revenir à celle de Völva** remet le HTML et le CSS de départ.

### Référence

Le MJ dessine la fiche que voit chaque joueur, en HTML et CSS, avec un aperçu sur un vrai PJ. Vide = la fiche de Völva. **Revenir à celle de Völva** efface le HTML et le CSS.

| Écriture | Effet |
| --- | --- |
| `{{nom}}`, `{{classe}}`, `{{niveau}}`, `{{pv}}`, `{{pv_max}}`, `{{ca}}`, `{{vitesse}}`, `{{for}}`, `{{mod_for}}`, `{{cle}}` | Une valeur de la fiche ou d’un champ du modèle |
| `<div data-bloc="pv"></div>` | Un bloc tout fait : `portrait`, `pv`, `caracs`, `etats`, `macros`, `jets`, `champs`, `calculees`, `inventaire`, `capacites`, `notes` |
| `<button data-jet="1d20 + @mod_dex">Discrétion</button>` | Un bouton de jet (le texte nomme le jet) |
| `<button data-macro="Attaque">` | Lance une macro par son nom |
| `<input data-champ="or">` | Un champ du modèle, modifiable si le joueur en a le droit |
| `<img src="media:portrait.png">` | Une image de la bibliothèque visible du joueur |

Les couleurs de Völva sont dans `--accent`, `--text`, `--muted`, `--plate`. Pas de script, pas d’adresse extérieure (`url()`, `@import`, polices externes sont bloqués). La fiche est isolée du reste de la page : son CSS ne déborde pas.

Trois cases sous le CSS :

- **Chaque joueur peut ajouter son propre style** (bouton « Mon style » chez le joueur, appliqué chez lui seul) ;
- **Le joueur modifie sa fiche** : décoché, il ne change que ses PV et les champs « modifiables par le joueur » ;
- **Le joueur écrit ses propres macros**.

Exemple minimal :

```html
<header><div data-bloc="portrait"></div><h2>{{nom}}</h2><small>{{classe}} · niveau {{niveau}}</small></header>
<div data-bloc="pv"></div>
<div data-bloc="caracs"></div>
<button data-jet="1d20 + @mod_dex">Discrétion</button>
<div data-bloc="inventaire"></div>
```
