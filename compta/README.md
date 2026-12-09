# Fehu ᚠ

Les comptes perso et pro, au même endroit. Fehu lit les relevés téléchargés sur le site de la banque,
classe les opérations avec des règles, suit un budget par catégorie et montre le mois en un coup d'œil.
Le nom vient de la rune ᚠ (Fehu) : la richesse, le bétail, l'argent qui circule.

**Tout reste sur ce PC** : rien ne part sur Internet (seule la recherche de mise à jour contacte GitHub).

## Ce que fait la version 0.1

- **Comptes** : compte courant, livret, carte, espèces… chacun **perso** ou **pro**, avec son solde.
  On donne le solde affiché par la banque aujourd'hui ; importer des opérations plus anciennes ne le change pas (elles étaient déjà dedans).
- **Import des relevés** : CSV (Caisse d'Épargne et la plupart des banques françaises), OFX / QFX, QIF.
  Fehu devine les colonnes (date, libellé, montant ou débit / crédit) et l'encodage (UTF-8 ou Windows-1252).
  Une fenêtre montre ce qu'il a compris avant d'importer : colonnes modifiables, aperçu, nombre de nouvelles opérations et de doublons.
  Les colonnes choisies restent attachées au compte : le relevé suivant s'importe sans rien régler.
  **Jamais de doublon** : un relevé qui chevauche le précédent n'ajoute que les nouvelles opérations, et une opération supprimée exprès ne revient pas.
  Si le relevé donne un solde (OFX, ancien CSV de la Caisse d'Épargne), Fehu propose de régler le compte dessus.
- **Catégories** : une liste de départ (courses, logement, abonnements… et des catégories **pro** : paiements des clients, Urssaf, serveurs, logiciels, matériel).
  Une catégorie pro rend pro les opérations qu'on y range : pratique tant que le pro passe par le compte perso.
  « Virement entre mes comptes » et « Épargne » ne comptent ni en entrée ni en sortie.
- **Règles** : « le libellé contient CARREFOUR → Courses ». Une quarantaine sont fournies, modifiables.
  Classer à la main une opération qu'aucune règle ne connaît propose d'en créer une (« Toujours classer « LIDL » dans Courses ? »).
- **Opérations** : recherche (texte ou montant), filtres (compte, catégorie, « À classer », perso / pro, mois), catégorie et perso / pro modifiables dans la liste,
  sélection multiple pour classer ou supprimer d'un coup, ajout à la main (espèces, chèque), export CSV pour Excel ou Reikna.
- **Tableau de bord** : solde, entrées, sorties et reste du mois, dépenses par catégorie avec leur budget (barre rouge au-delà),
  les comptes, et les 12 derniers mois (clic sur un mois pour y aller). Le filtre **Tout / Perso / Pro** en haut s'applique partout.
- **Budget** : un plafond par mois sur chaque catégorie de dépense (onglet Catégories et règles).
- **Annuler / refaire** (Ctrl+Z / Ctrl+Y) pour tout, et **enregistrement automatique**.

## Télécharger un relevé à la Caisse d'Épargne

Sur le site de la banque, depuis le compte, cherche la fonction de téléchargement ou d'export des opérations,
choisis la période puis le format **CSV** (ou **OFX**, qui donne aussi le solde). Ensuite dans Fehu : **Importer un relevé** (Ctrl+I).

## Où sont les données

`%APPDATA%\atelier-compta\donnees\fehu.json` (un seul fichier JSON lisible). Chaque jour, la première modification
garde une copie de la veille dans `sauvegardes\` (30 jours). Les réglages permettent d'ouvrir ce dossier,
d'en choisir un autre (un dossier synchronisé, par exemple) ou de revenir à une sauvegarde.

## Raccourcis

| Touche | Action |
|---|---|
| Ctrl+1 … Ctrl+4 | Tableau de bord, Opérations, Comptes, Catégories et règles |
| Ctrl+I | Importer un relevé |
| Ctrl+F | Chercher une opération |
| Ctrl+Z / Ctrl+Y | Annuler / refaire |
| Ctrl+, | Réglages |
| Double-clic sur une opération | La modifier |

## La suite prévue

1. **0.2, le côté micro-entreprise** : livre des recettes, montant à déclarer à l'Urssaf par période avec une estimation des cotisations, suivi des seuils.
2. **0.3, la banque en automatique** avec Enable Banking (accès gratuit à ses propres comptes), l'import de fichier restant possible.
3. **0.4, les factures** lues dans la plateforme de facturation (Abby) et rapprochées des paiements reçus ; puis la facturation de Bifrost branchée dessus.

## Les fichiers

| Fichier | Rôle |
|---|---|
| `main.js` | Processus principal : fenêtre, lecture et écriture de `fehu.json` (écriture sûre, sauvegarde du jour), choix des relevés, export CSV, mise à jour |
| `preload.js` | Le pont `window.fehu` entre l'interface et `main.js` |
| `renderer/modele.js` | Les données et les calculs (montants en centimes, règles, soldes, bilans, budget, import sans doublon). Sans affichage, testé dans `verif/essais/fehu-compta.test.js` |
| `renderer/lecture.js` | La lecture des relevés : CSV (séparateur, préambule, colonnes), OFX, QIF, encodage. Testé aussi |
| `renderer/app.js` | L'état, l'enregistrement automatique, l'historique, les raccourcis, les réglages |
| `renderer/tableau.js`, `operations.js`, `comptes.js`, `categories.js` | Les quatre vues |
| `renderer/import.js` | La fenêtre d'import d'un relevé |
| `renderer/fenetres.js` | Les fenêtres de saisie : compte, opération, règle |
| `build/icon.svg` | L'icône : la rune ᚠ en dégradé or → vert. `icon.png` et `icon.ico` en sont tirés |

Lancer depuis le clone : `cd compta`, `npm install`, `npm start`. Installeur Windows : `Fehu-Setup-<version>.exe`, publié à chaque nouvelle version (étiquette `fehu-v…`).
