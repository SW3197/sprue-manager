# Sprue Manager — Documentation technique et contexte du projet

**Dernière actualisation : 9 décembre 2026**  
**Version en développement : V2**  
**État : chantiers Wishlist et Transactions validés. Prochain chantier : Collection.**

Ce document constitue une référence des décisions de conception et de l'architecture du projet. En cas de divergence avec l'implémentation, le dépôt GitHub constitue la source de vérité.

## 1. Présentation du projet

Sprue Manager est une application web personnelle de gestion du hobby des figurines et des jeux de figurines.

Elle vise à centraliser :

- La collection et son historique.
- Les souhaits d'acquisition.
- Les achats, ventes, dons et pertes.
- Les activités hobby et leur durée.
- Le suivi budgétaire.
- Les objectifs et événements.
- Les indicateurs de progression.

Le projet constitue également un support d'apprentissage du développement web. Son propriétaire développe l'application lui-même, avec l'accompagnement de ChatGPT.

## 2. Environnement technique

- HTML, CSS et JavaScript natif.
- Modules JavaScript ES.
- Aucun framework frontend ni système de build.
- VS Code et Live Server pour le développement local.
- Git et GitHub pour le versionnement.
- GitHub Pages pour l'hébergement.
- Supabase pour l'authentification et la persistance distante.
- localStorage pour la persistance locale.

Dépôt : https://github.com/SW3197/sprue-manager

Application publiée : https://sw3197.github.io/sprue-manager/

### Organisation Git

- `main` : V1 stable, publiée sur GitHub Pages.
- `develop` : développement de la V2.
- `v1.0.0` : tag de référence de la V1, créé le 15 octobre 2026.

La branche `main` reste gelée jusqu'à la finalisation de la V2.

L'utilisateur travaille depuis plusieurs ordinateurs et synchronise régulièrement son travail.

Début de session :

```bash
git status
git fetch
git pull
```

Fin de session :

```bash
git add .
git commit -m "Description des modifications"
git push
```

Vérifier systématiquement la branche active.

## 3. Stratégie de développement

La décision actuelle est de finaliser la V2 dans l'architecture existante, sans entreprendre de refonte globale.

Une éventuelle V3 pourra permettre de repenser plus profondément l'architecture à partir de l'expérience acquise.

Les fonctionnalités historiques de la V1 sont conservées jusqu'à leur chantier de remplacement. Leur incompatibilité temporaire avec certaines données V2 ne justifie pas leur suppression anticipée.

Une phase spécifique de design et d'harmonisation graphique sera organisée après la finalisation fonctionnelle de la V2.

Les choix techniques doivent privilégier :

- La lisibilité.
- La séparation des responsabilités.
- La réutilisation des composants existants.
- La cohérence du modèle métier.
- La limitation des abstractions inutiles.
- Des fichiers organisés et commentés.

## 4. Méthode de collaboration

La méthode de travail a évolué afin d'accélérer le développement tout en maintenant la compréhension du code.

Chaque chantier suit les étapes suivantes :

1. Inspection du dépôt et de l'architecture existante.
2. Conception fonctionnelle complète du chantier.
3. Identification des règles métier, dépendances et cas particuliers.
4. Validation du périmètre fonctionnel par l'utilisateur.
5. Conception technique et répartition des responsabilités entre fichiers.
6. Validation de l'architecture proposée.
7. Livraison du code, fichier par fichier, avec explications.
8. Intégration dans VS Code par l'utilisateur.
9. Recette automatisée du moteur métier lorsque possible.
10. Recette manuelle ciblée sur l'interface et les services réels.
11. Corrections, audit, documentation, commit et push.

La progression étape par étape concerne désormais les grandes phases du chantier. Il n'est plus nécessaire de tester manuellement chaque petite fonction avant de poursuivre l'intégration.

ChatGPT peut consulter le dépôt et exécuter des tests isolés, mais ne doit pas modifier directement les fichiers distants sans autorisation explicite.

Les tests automatisés doivent utiliser le véritable code source, avec des données isolées, et distinguer les exécutions réelles des simulations.

## 5. Modèle de données V2

Le state applicatif repose actuellement sur la structure suivante :

```javascript
{
  units: [],
  transactions: [],
  wishlist: [],
  hobbySessions: [],
  goals: [],
  events: [],
  filters: {
    game: "all",
    status: "all"
  }
}
```

Les tableaux constituent les données métier. Les filtres relèvent de l'affichage.

Les identifiants permettent d'établir des relations entre les objets sans dupliquer inutilement les informations.

### 5.1 Unités de collection

Une unité représente un ensemble de figurines géré comme un objet hobby cohérent.

Une unité peut donc contenir une seule figurine ou plusieurs figurines.

Principales propriétés :

```javascript
{
  (id,
    purchaseId,
    purchaseItemId,
    name,
    nameSuffix,
    game,
    faction,
    miniatureCount,
    status,
    ownershipStatus);
}
```

Les propriétés `purchaseId` et `purchaseItemId` permettent de retrouver l'origine de l'acquisition.

Les statuts hobby et de possession sont indépendants.

Statuts hobby :

- `boxed`
- `assembled`
- `primed`
- `painted`

Statuts de possession :

- `owned`
- `sold`
- `donated`
- `lost`

Une unité sortie de la collection reste enregistrée afin de conserver son historique.

Les suffixes automatiques distinguent les unités identiques. Leur personnalisation constitue un point à traiter dans le chantier Collection.

### 5.2 Transactions

Types disponibles :

- `purchase`
- `sale`
- `donation`
- `loss`

Propriétés communes :

- Identifiant unique.
- Type.
- Date, éventuellement inconnue.
- Date de création.
- Note facultative.
- Sous-total, frais annexes et total selon le type.

Les achats contiennent un tableau `items`.

Les sorties contiennent un tableau `unitIds`.

Les relations sont établies par identifiants, et non par les noms affichés.

### 5.3 Articles d'achat

Trois types :

- `unit` : unité de figurines.
- `box` : coffret composé d'unités.
- `material` : matériel hobby.

Un article peut avoir une quantité supérieure à un.

Un coffret acheté doit avoir une composition renseignée
