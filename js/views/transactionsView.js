/*==================================================
  MODULE : transactionsView.js

  RESPONSABILITÉS :
  - Afficher la liste des transactions
  - Filtrer les transactions par type
  - Rechercher parmi les transactions
  - Trier les transactions par date
  - Afficher le nombre de résultats
  - Construire les cartes appropriées

  IMPORTANT :
  Ce module ne modifie aucune donnée métier.

  La construction des cartes est déléguée à :
  - purchaseCard.js
  - exitCard.js

  Les règles métier sont centralisées
  dans transactions.js.
==================================================*/

/*==================================================
  1. IMPORTS
==================================================*/

import { state } from "../state.js";

import { createPurchaseCard } from "./purchaseCard.js";

import { createExitCard } from "./exitCard.js";

import { gameLabels } from "../utils/games.js";

import { sortByDate } from "../utils/dates.js";

import {
  EXIT_TRANSACTION_TYPES,
  TRANSACTION_TYPE_LABELS,
} from "../modules/transactions.js";

/*==================================================
  2. ÉTAT LOCAL DE LA VUE
==================================================*/

// Ces filtres concernent uniquement l'affichage.
//
// Ils ne font pas partie des données métier
// et ne sont pas sauvegardés dans Supabase.

const transactionFilters = {
  type: "all",
  search: "",
  sort: "desc",
};

// Empêcher l'installation multiple
// des écouteurs d'événements.

let filtersInitialized = false;

/*==================================================
  3. NORMALISATION DE LA RECHERCHE
==================================================*/

/**
 * Normalise un texte pour rendre la recherche
 * insensible aux majuscules et aux accents.
 */

function normalizeSearch(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

/*==================================================
  4. CONSTRUCTION DU TEXTE DE RECHERCHE
==================================================*/

/**
 * Ajoute les informations d'une unité
 * au texte utilisé pour la recherche.
 */

function getUnitSearchValues(unit) {
  return [
    unit.name,
    unit.nameSuffix,
    unit.game,
    gameLabels[unit.game],
    unit.faction,
  ];
}

/**
 * Construit le texte de recherche d'un achat.
 *
 * La recherche prend en compte :
 * - Les noms des articles
 * - Les noms des coffrets
 * - Les noms du matériel hobby
 * - Les jeux et factions
 * - Les compositions des coffrets
 * - Les unités réelles et leurs suffixes
 */

function getPurchaseSearchValues(transaction, unitsByPurchaseId) {
  const values = [];

  (transaction.items ?? []).forEach((item) => {
    values.push(item.name, item.game, gameLabels[item.game], item.faction);

    // Ajouter les unités contenues
    // dans les éventuels coffrets.

    (item.composition ?? []).forEach((unit) => {
      values.push(...getUnitSearchValues(unit));
    });
  });

  // Ajouter les unités réellement créées
  // lors de l'acquisition.
  //
  // Les unités sorties de la collection
  // restent également recherchables.

  const units = unitsByPurchaseId.get(transaction.id) ?? [];

  units.forEach((unit) => {
    values.push(...getUnitSearchValues(unit));
  });

  return values;
}

/**
 * Construit le texte de recherche d'une sortie.
 */

function getExitSearchValues(transaction, unitsById) {
  const values = [];

  (transaction.unitIds ?? []).forEach((unitId) => {
    const unit = unitsById.get(unitId);

    if (unit) {
      values.push(...getUnitSearchValues(unit));
    }
  });

  return values;
}

/**
 * Construit le texte de recherche complet
 * d'une transaction.
 */

function getTransactionSearchText(transaction, indexes) {
  const values = [TRANSACTION_TYPE_LABELS[transaction.type], transaction.note];

  if (transaction.type === "purchase") {
    values.push(
      ...getPurchaseSearchValues(transaction, indexes.unitsByPurchaseId),
    );
  } else if (EXIT_TRANSACTION_TYPES.includes(transaction.type)) {
    values.push(...getExitSearchValues(transaction, indexes.unitsById));
  }

  return normalizeSearch(values.filter(Boolean).join(" "));
}

/*==================================================
  5. INDEXATION DES UNITÉS
==================================================*/

/**
 * Construit des index temporaires pour éviter
 * de parcourir toute la collection pour
 * chaque transaction recherchée.
 *
 * Ces index sont reconstruits à chaque recherche
 * et ne modifient pas le state.
 */

function buildUnitIndexes() {
  const unitsById = new Map();

  const unitsByPurchaseId = new Map();

  state.units.forEach((unit) => {
    unitsById.set(unit.id, unit);

    if (!unit.purchaseId) {
      return;
    }

    if (!unitsByPurchaseId.has(unit.purchaseId)) {
      unitsByPurchaseId.set(unit.purchaseId, []);
    }

    unitsByPurchaseId.get(unit.purchaseId).push(unit);
  });

  return {
    unitsById,
    unitsByPurchaseId,
  };
}

/*==================================================
  6. FILTRAGE DES TRANSACTIONS
==================================================*/

/**
 * Retourne les transactions correspondant
 * aux filtres actuellement sélectionnés.
 *
 * Aucun changement n'est effectué
 * dans state.transactions.
 */

function getFilteredTransactions() {
  let transactions = [...state.transactions];

  /*----------------------------------------------
    A. FILTRE PAR TYPE
  ----------------------------------------------*/

  if (transactionFilters.type !== "all") {
    transactions = transactions.filter(
      (transaction) => transaction.type === transactionFilters.type,
    );
  }

  /*----------------------------------------------
    B. RECHERCHE TEXTUELLE
  ----------------------------------------------*/

  const searchTerms = normalizeSearch(transactionFilters.search)
    .split(" ")
    .filter(Boolean);

  if (searchTerms.length > 0) {
    const indexes = buildUnitIndexes();

    transactions = transactions.filter((transaction) => {
      const searchableText = getTransactionSearchText(transaction, indexes);

      // Tous les termes doivent être présents,
      // indépendamment de leur ordre.

      return searchTerms.every((term) => searchableText.includes(term));
    });
  }

  /*----------------------------------------------
    C. TRI CHRONOLOGIQUE
  ----------------------------------------------*/

  // sortByDate retourne un nouveau tableau.
  //
  // Les dates inconnues restent toujours
  // en fin de liste, quel que soit le sens du tri.

  return sortByDate(transactions, {
    direction: transactionFilters.sort,
    dateKey: "date",
    createdAtKey: "createdAt",
  });
}

/*==================================================
  7. INITIALISATION DES FILTRES
==================================================*/

/**
 * Installe les événements des filtres.
 *
 * Cette fonction doit être appelée une seule fois
 * depuis l'initialisation générale de app.js.
 */

export function setupTransactionFilters() {
  if (filtersInitialized) {
    return;
  }

  const typeFilter = document.getElementById("transaction-type-filter");

  const searchInput = document.getElementById("transaction-search");

  const sortFilter = document.getElementById("transaction-sort");

  const resetButton = document.getElementById("transaction-reset-filters");

  if (!typeFilter || !searchInput || !sortFilter || !resetButton) {
    console.warn(
      "Les contrôles de filtrage des transactions " + "sont introuvables.",
    );

    return;
  }

  /*----------------------------------------------
    A. INITIALISATION DES VALEURS
  ----------------------------------------------*/

  typeFilter.value = transactionFilters.type;

  searchInput.value = transactionFilters.search;

  sortFilter.value = transactionFilters.sort;

  /*----------------------------------------------
    B. MODIFICATION DU TYPE
  ----------------------------------------------*/

  typeFilter.addEventListener("change", () => {
    transactionFilters.type = typeFilter.value;

    renderTransactions();
  });

  /*----------------------------------------------
    C. RECHERCHE TEXTUELLE
  ----------------------------------------------*/

  searchInput.addEventListener("input", () => {
    transactionFilters.search = searchInput.value;

    renderTransactions();
  });

  /*----------------------------------------------
    D. MODIFICATION DU TRI
  ----------------------------------------------*/

  sortFilter.addEventListener("change", () => {
    transactionFilters.sort = sortFilter.value;

    renderTransactions();
  });

  /*----------------------------------------------
    E. RÉINITIALISATION
  ----------------------------------------------*/

  resetButton.addEventListener("click", resetTransactionFilters);

  filtersInitialized = true;
}

/*==================================================
  8. RÉINITIALISATION DES FILTRES
==================================================*/

/**
 * Restaure les valeurs par défaut
 * et actualise la liste.
 */

export function resetTransactionFilters() {
  transactionFilters.type = "all";
  transactionFilters.search = "";
  transactionFilters.sort = "desc";

  const typeFilter = document.getElementById("transaction-type-filter");

  const searchInput = document.getElementById("transaction-search");

  const sortFilter = document.getElementById("transaction-sort");

  if (typeFilter) {
    typeFilter.value = "all";
  }

  if (searchInput) {
    searchInput.value = "";
  }

  if (sortFilter) {
    sortFilter.value = "desc";
  }

  renderTransactions();
}

/*==================================================
  9. AFFICHAGE DU NOMBRE DE RÉSULTATS
==================================================*/

function renderTransactionCount(count) {
  const counter = document.getElementById("transaction-results-count");

  if (!counter) {
    return;
  }

  const total = state.transactions.length;

  const label = count > 1 ? "transactions" : "transaction";

  if (count === total) {
    counter.textContent = `${count} ${label}`;
  } else {
    counter.textContent = `${count} ${label} sur ${total}`;
  }
}

/*==================================================
  10. AFFICHAGE DES LISTES VIDES
==================================================*/

function renderEmptyMessage(container) {
  const message = document.createElement("p");

  message.classList.add("transactions-empty-message");

  if (state.transactions.length === 0) {
    message.textContent = "Aucune transaction enregistrée pour le moment.";
  } else {
    message.textContent = "Aucune transaction ne correspond aux filtres.";
  }

  container.appendChild(message);
}

/*==================================================
  11. CONSTRUCTION D'UNE CARTE
==================================================*/

/**
 * Oriente chaque transaction vers
 * le composant d'affichage approprié.
 */

function createTransactionCard(transaction) {
  if (transaction.type === "purchase") {
    return createPurchaseCard(transaction);
  }

  if (EXIT_TRANSACTION_TYPES.includes(transaction.type)) {
    return createExitCard(transaction);
  }

  // Ne pas empêcher l'affichage des autres
  // transactions si un type inconnu est rencontré.

  const message = document.createElement("p");

  message.classList.add("transaction-error");

  message.textContent = `Type de transaction inconnu : ${transaction.type}`;

  console.warn("Transaction de type inconnu :", transaction);

  return message;
}

/*==================================================
  12. AFFICHAGE PRINCIPAL DES TRANSACTIONS
==================================================*/

/**
 * Actualise intégralement la liste des transactions.
 *
 * Cette fonction est appelée :
 * - À l'ouverture de la vue
 * - Après une acquisition
 * - Après une sortie
 * - Après une modification
 * - Après une suppression
 * - Après un changement de filtre
 *
 * Les filtres actifs sont conservés.
 */

export function renderTransactions() {
  const container = document.getElementById("transactions-list");

  if (!container) {
    return;
  }

  /*----------------------------------------------
    A. RÉCUPÉRATION DES TRANSACTIONS
  ----------------------------------------------*/

  const transactions = getFilteredTransactions();

  /*----------------------------------------------
    B. ACTUALISATION DU COMPTEUR
  ----------------------------------------------*/

  renderTransactionCount(transactions.length);

  /*----------------------------------------------
    C. NETTOYAGE DE LA LISTE
  ----------------------------------------------*/

  container.replaceChildren();

  /*----------------------------------------------
    D. GESTION D'UNE LISTE VIDE
  ----------------------------------------------*/

  if (transactions.length === 0) {
    renderEmptyMessage(container);

    return;
  }

  /*----------------------------------------------
    E. CONSTRUCTION DES CARTES
  ----------------------------------------------*/

  // Construire les cartes dans un fragment DOM
  // avant de les insérer dans la page.

  const fragment = document.createDocumentFragment();

  transactions.forEach((transaction) => {
    const card = createTransactionCard(transaction);

    fragment.appendChild(card);
  });

  /*----------------------------------------------
    F. INSERTION DANS LA PAGE
  ----------------------------------------------*/

  container.appendChild(fragment);
}
