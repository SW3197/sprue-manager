/*==================================================
  MODULE : transactions.js

  RESPONSABILITÉS :
  - Calculer les montants des transactions
  - Valider les données des transactions
  - Vérifier leur cohérence chronologique
  - Préparer les créations et modifications
  - Préparer les suppressions
  - Exploiter les analyses de dépendances
  - Préparer les arbitrages nécessaires
  - Appliquer les modifications validées

  IMPORTANT :
  Ce module ne génère aucun élément HTML.
  Il n'ouvre aucun drawer ni aucune modale.
  Il ne déclenche aucun rendu de l'interface.

  Seule applyTransactionChange() est autorisée
  à modifier les données du state transmis.

  La sauvegarde reste à la charge de l'appelant.
==================================================*/

/*==================================================
  1. IMPORTS
==================================================*/

import {
  roundCurrency,
  formatCurrency,
  parseCurrency,
} from "../utils/currency.js";

import { parseDate, formatDate, compareDates } from "../utils/dates.js";

import { createUnitsFromPurchase } from "./units.js";

import { removeEntityPhotoLinks } from "./photos.js";

import {
  analyzeUnitRemoval,
  getExitTransactionsByUnitIds,
} from "./dependencies.js";

/*==================================================
  2. CONSTANTES MÉTIER
==================================================*/

export const TRANSACTION_TYPES = Object.freeze([
  "purchase",
  "sale",
  "donation",
  "loss",
]);

export const EXIT_TRANSACTION_TYPES = Object.freeze([
  "sale",
  "donation",
  "loss",
]);

export const TRANSACTION_TYPE_LABELS = Object.freeze({
  purchase: "Achat",
  sale: "Vente",
  donation: "Don",
  loss: "Perte",
});

export const OWNERSHIP_STATUS_BY_TYPE = Object.freeze({
  sale: "sold",
  donation: "donated",
  loss: "lost",
});

const PURCHASE_ITEM_TYPES = ["unit", "box", "material"];

/*==================================================
  3. FONCTIONS UTILITAIRES INTERNES
==================================================*/

/**
 * Vérifie la présence des tableaux nécessaires
 * au traitement des transactions.
 */

function validateState(state) {
  if (
    !state ||
    !Array.isArray(state.units) ||
    !Array.isArray(state.transactions) ||
    !Array.isArray(state.wishlist)
  ) {
    throw new TypeError("Les données du state sont invalides.");
  }
}

/**
 * Vérifie qu'une valeur correspond à un entier
 * strictement positif.
 */

function parsePositiveInteger(value, label) {
  if (value === null || value === undefined || String(value).trim() === "") {
    throw new Error(`${label} est obligatoire.`);
  }

  const number = Number(value);

  if (!Number.isSafeInteger(number) || number < 1) {
    throw new Error(`${label} doit être un entier supérieur à zéro.`);
  }

  return number;
}

/**
 * Normalise un texte facultatif.
 */

function normalizeOptionalText(value) {
  return String(value ?? "").trim() || null;
}

/**
 * Normalise un texte obligatoire.
 */

function normalizeRequiredText(value, label) {
  const text = normalizeOptionalText(value);

  if (!text) {
    throw new Error(`${label} est obligatoire.`);
  }

  return text;
}

/**
 * Retourne le nom complet d'une unité.
 */

function getUnitLabel(unit) {
  return [unit.name, unit.nameSuffix].filter(Boolean).join(" ");
}

/**
 * Retrouve une transaction à partir de son ID.
 */

function findTransaction(transactionId, state) {
  return state.transactions.find(
    (transaction) => transaction.id === transactionId,
  );
}

/**
 * Vérifie si deux dates connues sont cohérentes.
 *
 * Une date inconnue ne permet pas de vérifier
 * la chronologie et ne bloque donc pas l'action.
 */

function validateChronology(purchaseDate, exitDate, unitName) {
  if (!purchaseDate || !exitDate) {
    return;
  }

  if (compareDates(exitDate, purchaseDate) < 0) {
    throw new Error(
      `La date de sortie de "${unitName}" ` +
        `ne peut pas précéder sa date d'acquisition.`,
    );
  }
}

/**
 * Crée une copie des données concernées
 * par les transactions.
 *
 * Les autres domaines du state ne sont pas modifiés.
 */
function createTransactionSnapshot(state) {
  return structuredClone({
    units: state.units,
    transactions: state.transactions,
    wishlist: state.wishlist,
    photos: state.photos ?? [],
  });
}

/**
 * Compare deux ensembles de données.
 *
 * Utilisé pour détecter une modification du state
 * entre la préparation et l'application d'un plan.
 *
 * Les données de Sprue Manager sont sérialisables
 * en JSON.
 */

function areEqual(first, second) {
  return JSON.stringify(first) === JSON.stringify(second);
}

/*==================================================
  4. CALCUL DES MONTANTS
==================================================*/

/**
 * Calcule le prix total d'un article acheté.
 *
 * Un article reçu en cadeau ne génère
 * aucune dépense d'acquisition.
 */

export function calculatePurchaseItemTotal(item) {
  if (item.isGift) {
    return 0;
  }

  const quantity = parsePositiveInteger(item.quantity, "La quantité");

  const unitPrice = parseCurrency(item.unitPrice);

  return roundCurrency(quantity * unitPrice);
}

/**
 * Calcule les montants d'une transaction.
 *
 * CONVENTIONS :
 *
 * Achat :
 * total = sous-total + frais
 *
 * Vente :
 * total = prix de vente - frais
 *
 * Don :
 * total = montant négatif des éventuels frais
 *
 * Perte :
 * aucun montant financier
 *
 * null représente l'absence de montant.
 * 0 représente un montant explicitement nul.
 *
 * Cette fonction ne modifie pas la transaction.
 */

export function calculateTransactionTotals(transaction) {
  /*----------------------------------------------
    A. ACHAT
  ----------------------------------------------*/

  if (transaction.type === "purchase") {
    if (!Array.isArray(transaction.items)) {
      throw new Error("La liste des articles achetés est invalide.");
    }

    const subtotal = roundCurrency(
      transaction.items.reduce(
        (total, item) => total + calculatePurchaseItemTotal(item),
        0,
      ),
    );

    const additionalCosts =
      parseCurrency(transaction.additionalCosts, { allowEmpty: true }) ?? 0;

    return {
      subtotal,
      additionalCosts,

      total: roundCurrency(subtotal + additionalCosts),
    };
  }

  /*----------------------------------------------
    B. VENTE
  ----------------------------------------------*/

  if (transaction.type === "sale") {
    const subtotal = parseCurrency(transaction.subtotal);

    const additionalCosts = parseCurrency(transaction.additionalCosts, {
      allowEmpty: true,
    });

    return {
      subtotal,
      additionalCosts,

      total: roundCurrency(subtotal - (additionalCosts ?? 0)),
    };
  }

  /*----------------------------------------------
    C. DON
  ----------------------------------------------*/

  if (transaction.type === "donation") {
    const additionalCosts = parseCurrency(transaction.additionalCosts, {
      allowEmpty: true,
    });

    return {
      subtotal: null,
      additionalCosts,

      total: additionalCosts === null ? null : roundCurrency(-additionalCosts),
    };
  }

  /*----------------------------------------------
    D. PERTE
  ----------------------------------------------*/

  if (transaction.type === "loss") {
    return {
      subtotal: null,
      additionalCosts: null,
      total: null,
    };
  }

  throw new Error("Le type de transaction est invalide.");
}

/*==================================================
  5. NORMALISATION DES ARTICLES ACHETÉS
==================================================*/

/**
 * Vérifie et normalise une unité contenue
 * dans un coffret.
 */

function normalizeContainedUnit(unit) {
  return {
    ...unit,

    name: normalizeRequiredText(unit.name, "Le nom de l'unité"),

    faction: normalizeOptionalText(unit.faction),

    miniatureCount: parsePositiveInteger(
      unit.miniatureCount,
      "Le nombre de figurines",
    ),
  };
}

/**
 * Vérifie et normalise un article acheté.
 *
 * Les champs incompatibles avec son type
 * sont neutralisés.
 */

function normalizePurchaseItem(item) {
  if (!PURCHASE_ITEM_TYPES.includes(item.type)) {
    throw new Error("Le type d'article acheté est invalide.");
  }

  const isGift = item.isGift === true;

  const normalizedItem = {
    ...item,

    id: item.id || crypto.randomUUID(),

    wishId: item.wishId || null,

    name: normalizeRequiredText(item.name, "Le nom de l'article"),

    quantity: parsePositiveInteger(item.quantity, "La quantité"),

    isGift,

    unitPrice: isGift ? 0 : parseCurrency(item.unitPrice),

    game: null,
    faction: null,
    miniatureCount: null,
    composition: [],
  };

  /*----------------------------------------------
    A. UNITÉ INDIVIDUELLE
  ----------------------------------------------*/

  if (item.type === "unit") {
    normalizedItem.game = normalizeRequiredText(item.game, "Le jeu");

    normalizedItem.faction = normalizeOptionalText(item.faction);

    normalizedItem.miniatureCount = parsePositiveInteger(
      item.miniatureCount,
      "Le nombre de figurines",
    );
  }

  /*----------------------------------------------
    B. COFFRET
  ----------------------------------------------*/

  if (item.type === "box") {
    normalizedItem.game = normalizeRequiredText(item.game, "Le jeu");

    normalizedItem.faction = normalizeOptionalText(item.faction);

    if (!Array.isArray(item.composition) || item.composition.length === 0) {
      throw new Error(
        `Le coffret "${item.name}" doit contenir ` + "au moins une unité.",
      );
    }

    normalizedItem.composition = item.composition.map(normalizeContainedUnit);
  }

  /*----------------------------------------------
    C. MATÉRIEL HOBBY
  ----------------------------------------------*/

  // Le matériel hobby ne génère aucune unité
  // dans la collection.
  //
  // Les champs spécifiques aux figurines restent
  // donc à null ou sous forme de tableau vide.

  return normalizedItem;
}

/*==================================================
  6. NORMALISATION DES TRANSACTIONS
==================================================*/

/**
 * Construit une transaction normalisée.
 *
 * Les identifiants et dates de création existants
 * sont conservés lors d'une modification.
 */

function normalizeTransaction(draft, original = null) {
  if (!TRANSACTION_TYPES.includes(draft.type)) {
    throw new Error("Le type de transaction est invalide.");
  }

  const transaction = {
    ...(original ?? {}),
    ...draft,

    id: original?.id || draft.id || crypto.randomUUID(),

    createdAt:
      original?.createdAt || draft.createdAt || new Date().toISOString(),

    date: parseDate(draft.date, { allowEmpty: true }),

    note: normalizeOptionalText(draft.note),
  };

  /*----------------------------------------------
    A. TRANSACTION D'ACHAT
  ----------------------------------------------*/

  if (transaction.type === "purchase") {
    if (!Array.isArray(draft.items)) {
      throw new Error("La liste des articles est invalide.");
    }

    transaction.items = draft.items.map(normalizePurchaseItem);

    const itemIds = transaction.items.map((item) => item.id);

    if (new Set(itemIds).size !== itemIds.length) {
      throw new Error("Plusieurs articles possèdent le même identifiant.");
    }

    delete transaction.unitIds;
  }

  /*----------------------------------------------
    B. TRANSACTION DE SORTIE
  ----------------------------------------------*/

  if (EXIT_TRANSACTION_TYPES.includes(transaction.type)) {
    if (!Array.isArray(draft.unitIds)) {
      throw new Error("La sélection des unités est invalide.");
    }

    if (draft.unitIds.some((id) => typeof id !== "string" || !id.trim())) {
      throw new Error("Un identifiant d'unité est invalide.");
    }

    transaction.unitIds = [...new Set(draft.unitIds)];

    delete transaction.items;
  }

  /*----------------------------------------------
    C. CALCUL DES MONTANTS
  ----------------------------------------------*/

  Object.assign(transaction, calculateTransactionTotals(transaction));

  return transaction;
}

/*==================================================
  7. VALIDATION DES TRANSACTIONS
==================================================*/

/**
 * Vérifie la cohérence d'une transaction.
 *
 * Retourne une transaction normalisée.
 * Déclenche une erreur si elle est invalide.
 *
 * original permet de distinguer une création
 * d'une modification.
 */

export function validateTransaction(transaction, state, original = null) {
  validateState(state);

  const normalized = normalizeTransaction(transaction, original);

  /*----------------------------------------------
    A. VÉRIFICATION DU TYPE
  ----------------------------------------------*/

  if (original) {
    const wasPurchase = original.type === "purchase";

    const isPurchase = normalized.type === "purchase";

    // Un achat ne peut pas devenir une sortie,
    // et inversement.

    if (wasPurchase !== isPurchase) {
      throw new Error(
        "Un achat ne peut pas être transformé " +
          "en transaction de sortie, ou inversement.",
      );
    }
  }

  /*----------------------------------------------
    B. VALIDATION D'UN ACHAT
  ----------------------------------------------*/

  if (normalized.type === "purchase") {
    if (normalized.items.length === 0) {
      throw new Error("Un achat doit contenir au moins un article.");
    }

    return normalized;
  }

  /*----------------------------------------------
    C. VALIDATION D'UNE SORTIE
  ----------------------------------------------*/

  if (normalized.unitIds.length === 0) {
    throw new Error("Une sortie doit concerner au moins une unité.");
  }

  const originalUnitIds = new Set(original?.unitIds ?? []);

  normalized.unitIds.forEach((unitId) => {
    const unit = state.units.find((existingUnit) => existingUnit.id === unitId);

    if (!unit) {
      throw new Error("Une unité sélectionnée est introuvable.");
    }

    // Une unité déjà présente dans la transaction
    // peut rester sélectionnée pendant sa modification.

    const alreadyInTransaction = originalUnitIds.has(unitId);

    if (!alreadyInTransaction && unit.ownershipStatus !== "owned") {
      throw new Error(
        `L'unité "${getUnitLabel(unit)}" ` +
          "ne fait plus partie de la collection possédée.",
      );
    }

    // Vérifier qu'aucune autre transaction de sortie
    // ne référence déjà cette unité.

    const otherExit = state.transactions.find(
      (existingTransaction) =>
        EXIT_TRANSACTION_TYPES.includes(existingTransaction.type) &&
        existingTransaction.id !== original?.id &&
        existingTransaction.unitIds?.includes(unitId),
    );

    if (otherExit) {
      throw new Error(
        `L'unité "${getUnitLabel(unit)}" ` +
          "appartient déjà à une autre sortie.",
      );
    }

    // Retrouver la transaction d'acquisition.

    const purchase = findTransaction(unit.purchaseId, state);

    if (!purchase || purchase.type !== "purchase") {
      throw new Error(
        `L'achat d'origine de "${getUnitLabel(unit)}" ` + "est introuvable.",
      );
    }

    validateChronology(purchase.date, normalized.date, getUnitLabel(unit));
  });

  return normalized;
}

/*==================================================
  8. IDENTIFICATION DES UNITÉS À CONSERVER
==================================================*/

/**
 * Construit une signature décrivant une unité
 * telle qu'elle figure dans un article acheté.
 *
 * Le suffixe, le statut hobby et le statut de
 * possession ne font pas partie de cette signature.
 */

function getUnitSignature(unit) {
  return JSON.stringify([
    unit.name,
    unit.game ?? null,
    unit.faction ?? null,
    Number(unit.miniatureCount),
  ]);
}

/**
 * Décrit les unités attendues pour un article.
 *
 * Chaque description correspond à une unité
 * réelle devant exister dans la collection.
 */

function getExpectedUnitDescriptors(item) {
  const descriptors = [];

  for (let index = 0; index < item.quantity; index++) {
    if (item.type === "unit") {
      descriptors.push({
        name: item.name,
        game: item.game,
        faction: item.faction,
        miniatureCount: item.miniatureCount,
      });
    }

    if (item.type === "box") {
      item.composition.forEach((unit) => {
        descriptors.push({
          name: unit.name,
          game: item.game,
          faction: unit.faction,
          miniatureCount: unit.miniatureCount,
        });
      });
    }
  }

  return descriptors;
}

/**
 * Vérifie si la composition d'un article a changé.
 *
 * Les modifications de prix et de statut cadeau
 * n'ont aucun effet sur la collection.
 */

function hasSameUnitComposition(originalItem, updatedItem) {
  const originalSignatures = getExpectedUnitDescriptors(originalItem)
    .map(getUnitSignature)
    .sort();

  const updatedSignatures = getExpectedUnitDescriptors(updatedItem)
    .map(getUnitSignature)
    .sort();

  return areEqual(originalSignatures, updatedSignatures);
}

/**
 * Prépare les changements concernant les unités
 * issues d'un achat.
 *
 * Les unités conservées gardent leurs identifiants,
 * leurs suffixes et leurs statuts.
 *
 * explicitRemovedUnitIds permet de préciser
 * quelle unité individuelle doit être supprimée
 * lorsque plusieurs exemplaires sont identiques.
 */

function preparePurchaseUnitChanges(
  original,
  updated,
  state,
  explicitRemovedUnitIds = [],
) {
  const purchaseId = updated?.id ?? original.id;

  const originalItems = original?.items ?? [];
  const updatedItems = updated?.items ?? [];

  const existingUnits = state.units.filter(
    (unit) => unit.purchaseId === purchaseId,
  );

  const explicitIds = new Set(explicitRemovedUnitIds);

  const removedIds = new Set();
  const addedItems = [];

  /*----------------------------------------------
    A. VÉRIFICATION DES SUPPRESSIONS EXPLICITES
  ----------------------------------------------*/

  explicitIds.forEach((unitId) => {
    if (!existingUnits.some((unit) => unit.id === unitId)) {
      throw new Error("Une unité à supprimer n'appartient pas à cet achat.");
    }
  });

  /*----------------------------------------------
    B. ANALYSE DES ARTICLES EXISTANTS
  ----------------------------------------------*/

  originalItems.forEach((originalItem) => {
    const updatedItem = updatedItems.find(
      (item) => item.id === originalItem.id,
    );

    const itemUnits = existingUnits.filter(
      (unit) => unit.purchaseItemId === originalItem.id,
    );

    // L'article a été entièrement supprimé.

    if (!updatedItem) {
      itemUnits.forEach((unit) => removedIds.add(unit.id));

      return;
    }

    // La composition n'a pas changé :
    // conserver toutes les unités existantes.

    const explicitlyRemoved = itemUnits.filter((unit) =>
      explicitIds.has(unit.id),
    );

    if (
      hasSameUnitComposition(originalItem, updatedItem) &&
      explicitlyRemoved.length === 0
    ) {
      return;
    }

    // Comparer les unités attendues après
    // modification aux unités existantes.

    const expectedDescriptors = getExpectedUnitDescriptors(updatedItem);

    const availableUnits = itemUnits.filter(
      (unit) => !explicitIds.has(unit.id),
    );

    const matchedIds = new Set();
    const missingDescriptors = [];

    expectedDescriptors.forEach((descriptor) => {
      const signature = getUnitSignature(descriptor);

      const matchingUnit = availableUnits.find(
        (unit) =>
          !matchedIds.has(unit.id) && getUnitSignature(unit) === signature,
      );

      if (matchingUnit) {
        matchedIds.add(matchingUnit.id);
      } else {
        missingDescriptors.push(descriptor);
      }
    });

    // Les unités qui ne correspondent plus
    // à la composition attendue doivent disparaître.

    itemUnits.forEach((unit) => {
      if (!matchedIds.has(unit.id)) {
        removedIds.add(unit.id);
      }
    });

    // Une suppression explicite ne doit pas
    // provoquer une recréation involontaire.
    //
    // Pour un coffret, des ajouts et des retraits
    // peuvent être combinés, à condition que toutes
    // les unités non désignées pour suppression
    // soient conservées.

    if (explicitlyRemoved.length > 0) {
      const hasUnexpectedRemoval = availableUnits.some(
        (unit) => !matchedIds.has(unit.id),
      );

      const hasUnexpectedCreation =
        updatedItem.type !== "box" && missingDescriptors.length > 0;

      if (hasUnexpectedRemoval || hasUnexpectedCreation) {
        throw new Error(
          "La composition de l'article ne correspond " +
            "pas aux unités sélectionnées pour suppression.",
        );
      }
    }

    // Préparer uniquement les nouvelles unités
    // nécessaires à la composition modifiée.

    missingDescriptors.forEach((descriptor) => {
      addedItems.push({
        id: updatedItem.id,
        type: "unit",
        quantity: 1,

        ...descriptor,
      });
    });
  });

  /*----------------------------------------------
    C. IDENTIFICATION DES NOUVEAUX ARTICLES
  ----------------------------------------------*/

  updatedItems.forEach((item) => {
    const alreadyExists = originalItems.some(
      (originalItem) => originalItem.id === item.id,
    );

    if (!alreadyExists) {
      addedItems.push(item);
    }
  });

  /*----------------------------------------------
    D. SUPPRESSION INTÉGRALE DE L'ACHAT
  ----------------------------------------------*/

  // Inclure également les éventuelles unités
  // dont l'article d'origine serait introuvable.

  if (!updated) {
    existingUnits.forEach((unit) => removedIds.add(unit.id));
  }

  /*----------------------------------------------
    E. CRÉATION DES NOUVELLES UNITÉS
  ----------------------------------------------*/

  const remainingUnits = state.units.filter((unit) => !removedIds.has(unit.id));

  const addedUnits = createUnitsFromPurchase(
    {
      id: purchaseId,
      items: addedItems,
    },
    remainingUnits,
  );

  return {
    removedUnitIds: [...removedIds],
    addedUnits,
  };
}

/*==================================================
  9. GESTION DE LA WISHLIST
==================================================*/

/**
 * Retire de la wishlist les quantités acquises.
 *
 * Seuls les nouveaux articles sont concernés.
 *
 * La suppression ultérieure d'un achat ne
 * réintroduit jamais les souhaits supprimés.
 *
 * Cette fonction travaille exclusivement sur
 * la copie de travail du state.
 */

function updateWishlistAfterPurchase(original, updated, workingState) {
  if (!updated) {
    return;
  }

  const originalItemIds = new Set(
    (original?.items ?? []).map((item) => item.id),
  );

  updated.items.forEach((item) => {
    if (!item.wishId || originalItemIds.has(item.id)) {
      return;
    }

    const wish = workingState.wishlist.find(
      (existingWish) => existingWish.id === item.wishId,
    );

    if (!wish) {
      return;
    }

    const remainingQuantity = Number(wish.quantity) - item.quantity;

    if (remainingQuantity > 0) {
      wish.quantity = remainingQuantity;
    } else {
      workingState.wishlist = workingState.wishlist.filter(
        (existingWish) => existingWish.id !== wish.id,
      );
    }
  });
}

/*==================================================
  10. CONSTRUCTION DES ARBITRAGES
==================================================*/

/**
 * Construit les questions nécessaires lorsqu'une
 * suppression affecte partiellement une sortie.
 *
 * Les questions respectent le contrat défini
 * dans confirmation.js.
 *
 * Aucune modale n'est ouverte ici.
 */

function buildDependencyQuestions(analysis) {
  const questions = [];

  analysis.exitDependencies.forEach((dependency) => {
    const prefix = `exit-${dependency.transactionId}`;

    const label = TRANSACTION_TYPE_LABELS[dependency.type];

    const date = formatDate(dependency.date);

    /*--------------------------------------------
      A. ARBITRAGE DU PRIX DE VENTE
    --------------------------------------------*/

    if (dependency.requiresPriceDecision) {
      const actionId = `${prefix}-price-action`;

      questions.push({
        id: actionId,

        type: "radio",

        label: `${label} du ${date} : prix global`,

        description:
          "Une partie seulement des unités " + "de cette vente sera supprimée.",

        options: [
          {
            value: "keep",

            label:
              "Conserver le prix actuel de " +
              formatCurrency(dependency.subtotal),
          },
          {
            value: "change",

            label: "Modifier le prix global",
          },
        ],
      });

      questions.push({
        id: `${prefix}-price`,

        type: "number",

        label: "Nouveau prix de vente (€)",

        min: 0,
        step: 0.01,

        defaultValue: dependency.subtotal ?? "",

        visibleWhen: {
          questionId: actionId,
          value: "change",
        },
      });
    }

    /*--------------------------------------------
      B. ARBITRAGE DES FRAIS ANNEXES
    --------------------------------------------*/

    if (dependency.requiresCostsDecision) {
      const actionId = `${prefix}-costs-action`;

      questions.push({
        id: actionId,

        type: "radio",

        label: `${label} du ${date} : frais annexes`,

        options: [
          {
            value: "keep",

            label:
              "Conserver les frais actuels de " +
              formatCurrency(dependency.additionalCosts),
          },
          {
            value: "change",

            label: "Modifier les frais annexes",
          },
          {
            value: "remove",

            label: "Supprimer les frais annexes",
          },
        ],
      });

      questions.push({
        id: `${prefix}-costs`,

        type: "number",

        label: "Nouveaux frais annexes (€)",

        min: 0,
        step: 0.01,

        defaultValue: dependency.additionalCosts ?? "",

        visibleWhen: {
          questionId: actionId,
          value: "change",
        },
      });
    }
  });

  return questions;
}

/*==================================================
  11. CONSTRUCTION DES CONSÉQUENCES
==================================================*/

/**
 * Transforme un rapport de dépendances en une
 * liste de conséquences compréhensibles.
 */

function buildDependencyConsequences(analysis) {
  const consequences = [];

  if (analysis.summary.unitCount > 0) {
    consequences.push(
      `${analysis.summary.unitCount} unité(s), ` +
        `représentant ${analysis.summary.miniatureCount} ` +
        "figurine(s), seront définitivement supprimées.",
    );

    analysis.units.forEach((unit) => {
      consequences.push(`Unité supprimée : ${getUnitLabel(unit)}.`);
    });
  }

  analysis.exitDependencies.forEach((dependency) => {
    const label = TRANSACTION_TYPE_LABELS[dependency.type];

    const date = formatDate(dependency.date);

    if (dependency.action === "delete") {
      consequences.push(
        `${label} du ${date} : suppression intégrale ` +
          `de la transaction ` +
          `(${formatCurrency(dependency.total)}).`,
      );
    } else {
      consequences.push(
        `${label} du ${date} : retrait de ` +
          `${dependency.removedUnitIds.length} unité(s), ` +
          `conservation de ` +
          `${dependency.remainingUnitIds.length} unité(s).`,
      );
    }
  });

  /*----------------------------------------------
  CONSÉQUENCES PHOTOGRAPHIQUES
----------------------------------------------*/

  if (analysis.summary.photosToUpdate > 0) {
    consequences.push(
      `${analysis.summary.photoLinksToRemove} ` +
        `rattachement(s) seront retirés de ` +
        `${analysis.summary.photosToUpdate} ` +
        `photographie(s). ` +
        "Toutes les photographies seront conservées.",
    );

    if (analysis.summary.photosBecomingUnlinked > 0) {
      consequences.push(
        `${analysis.summary.photosBecomingUnlinked} ` +
          `photographie(s) ne seront plus associées ` +
          "à aucune unité, session hobby ou événement.",
      );
    }
  }

  return consequences;
}

/*==================================================
  12. PRÉPARATION D'UNE MODIFICATION D'ACHAT
==================================================*/

/**
 * Prépare les conséquences d'une création,
 * modification ou suppression d'achat.
 */

function preparePurchaseChange(original, updated, state, options) {
  const unitChanges = preparePurchaseUnitChanges(
    original,
    updated,
    state,
    options.removedUnitIds ?? [],
  );

  const analysis = analyzeUnitRemoval(unitChanges.removedUnitIds, state);

  if (analysis.missingUnitIds.length > 0) {
    throw new Error("Certaines unités à supprimer sont introuvables.");
  }

  /*----------------------------------------------
    A. PROTECTION DES SESSIONS HOBBY
  ----------------------------------------------*/

  // Tant que les dépendances des sessions hobby
  // ne sont pas implémentées, empêcher une
  // suppression potentiellement incohérente si
  // des sessions V2 existent déjà.

  if (
    unitChanges.removedUnitIds.length > 0 &&
    !analysis.hobbyAnalysisComplete &&
    (state.hobbySessions?.length ?? 0) > 0
  ) {
    throw new Error(
      "La suppression est temporairement impossible : " +
        "les dépendances des sessions hobby " +
        "ne sont pas encore prises en charge.",
    );
  }

  /*----------------------------------------------
    B. VÉRIFICATION CHRONOLOGIQUE
  ----------------------------------------------*/

  if (updated) {
    const removedIds = new Set(unitChanges.removedUnitIds);

    const retainedUnits = state.units.filter(
      (unit) => unit.purchaseId === updated.id && !removedIds.has(unit.id),
    );

    retainedUnits.forEach((unit) => {
      const exitTransactions = getExitTransactionsByUnitIds([unit.id], state);

      exitTransactions.forEach((exit) => {
        validateChronology(updated.date, exit.date, getUnitLabel(unit));
      });
    });
  }

  /*----------------------------------------------
    C. CONSÉQUENCES ET ARBITRAGES
  ----------------------------------------------*/

  const consequences = buildDependencyConsequences(analysis);

  const questions = buildDependencyQuestions(analysis);

  const updatedItemIds = new Set((updated?.items ?? []).map((item) => item.id));

  const removedItems = (original?.items ?? []).filter(
    (item) => !updatedItemIds.has(item.id),
  );

  removedItems.forEach((item) => {
    consequences.push(`Article retiré de l'achat : ${item.name}.`);
  });

  if (original && !updated) {
    consequences.unshift("La transaction d'achat sera supprimée.");
  }

  if (unitChanges.addedUnits.length > 0) {
    consequences.push(
      `${unitChanges.addedUnits.length} nouvelle(s) ` +
        "unité(s) seront ajoutées à la collection.",
    );
  }

  if (original && original.total !== updated?.total) {
    consequences.push("Le budget sera actualisé.");
  }

  /*----------------------------------------------
    D. RAPPORT DE PRÉPARATION
  ----------------------------------------------*/

  return {
    unitChanges,
    dependencyAnalysis: analysis,

    consequences,
    questions,

    requiresConfirmation:
      Boolean(original && !updated) ||
      removedItems.length > 0 ||
      unitChanges.removedUnitIds.length > 0,
  };
}

/*==================================================
  13. PRÉPARATION D'UNE TRANSACTION DE SORTIE
==================================================*/

/**
 * Prépare les changements de possession
 * liés à une vente, un don ou une perte.
 */

function prepareExitChange(original, updated, state) {
  const originalIds = new Set(original?.unitIds ?? []);

  const updatedIds = new Set(updated?.unitIds ?? []);

  const restoredUnitIds = [...originalIds].filter((id) => !updatedIds.has(id));

  const newlyExitedUnitIds = [...updatedIds].filter(
    (id) => !originalIds.has(id),
  );

  const consequences = [];

  /*----------------------------------------------
    A. UNITÉS RÉINTÉGRANT LA COLLECTION
  ----------------------------------------------*/

  restoredUnitIds.forEach((unitId) => {
    const unit = state.units.find((existingUnit) => existingUnit.id === unitId);

    if (!unit) {
      throw new Error("Une unité à réintégrer est introuvable.");
    }

    const otherExits = getExitTransactionsByUnitIds([unitId], state).filter(
      (exit) => exit.id !== original?.id,
    );

    if (otherExits.length > 0) {
      throw new Error(
        `L'unité "${getUnitLabel(unit)}" ` +
          "est référencée dans plusieurs sorties.",
      );
    }

    consequences.push(
      `"${getUnitLabel(unit)}" ` + "réintégrera la collection possédée.",
    );
  });

  /*----------------------------------------------
    B. NOUVELLES UNITÉS SORTANTES
  ----------------------------------------------*/

  newlyExitedUnitIds.forEach((unitId) => {
    const unit = state.units.find((existingUnit) => existingUnit.id === unitId);

    consequences.push(
      `"${getUnitLabel(unit)}" ` + "sortira de la collection possédée.",
    );
  });

  /*----------------------------------------------
    C. CHANGEMENT DE TYPE
  ----------------------------------------------*/

  const typeChanged = Boolean(
    original && updated && original.type !== updated.type,
  );

  if (typeChanged) {
    consequences.push(
      `La transaction passera de ` +
        `${TRANSACTION_TYPE_LABELS[original.type]} à ` +
        `${TRANSACTION_TYPE_LABELS[updated.type]}.`,
    );
  }

  /*----------------------------------------------
    D. SUPPRESSION DE LA TRANSACTION
  ----------------------------------------------*/

  if (original && !updated) {
    consequences.unshift("La transaction de sortie sera supprimée.");
  }

  if (original && original.total !== updated?.total) {
    consequences.push("Le budget sera actualisé.");
  }

  return {
    restoredUnitIds,
    newlyExitedUnitIds,

    consequences,

    questions: [],

    requiresConfirmation:
      Boolean(original && !updated) ||
      restoredUnitIds.length > 0 ||
      (Boolean(original) && newlyExitedUnitIds.length > 0) ||
      typeChanged,
  };
}

/*==================================================
  14. PRÉPARATION DU PLAN DE MODIFICATION
==================================================*/

/**
 * Prépare une création, modification ou suppression.
 *
 * @param {Object|null} original
 * Transaction originale, ou null pour une création.
 *
 * @param {Object|null} draft
 * Brouillon, ou null pour une suppression.
 *
 * @param {Object} state
 * État actuel de l'application.
 *
 * @param {Object} options
 * Options complémentaires de préparation.
 *
 * @returns {Object} Plan de modification.
 *
 * CAS POSSIBLES :
 *
 * original = null, draft = objet
 * => Création
 *
 * original = objet, draft = objet
 * => Modification
 *
 * original = objet, draft = null
 * => Suppression
 */

export function prepareTransactionChange(original, draft, state, options = {}) {
  validateState(state);

  if (!original && !draft) {
    throw new Error("Aucune transaction à traiter.");
  }

  /*----------------------------------------------
    A. VÉRIFICATION DES DONNÉES ORIGINALES
  ----------------------------------------------*/

  let originalTransaction = null;

  if (original) {
    const currentTransaction = findTransaction(original.id, state);

    if (!currentTransaction) {
      throw new Error("La transaction originale est introuvable.");
    }

    if (!areEqual(currentTransaction, original)) {
      throw new Error(
        "La transaction a été modifiée depuis " +
          "l'ouverture du mode édition.",
      );
    }

    originalTransaction = structuredClone(currentTransaction);
  }

  /*----------------------------------------------
    B. DÉTECTION D'UNE TRANSACTION VIDE
  ----------------------------------------------*/

  let effectiveDraft = draft;

  // Retirer le dernier article ou la dernière
  // unité d'une transaction existante revient
  // à demander sa suppression intégrale.

  if (originalTransaction && draft) {
    const emptyPurchase =
      draft.type === "purchase" &&
      Array.isArray(draft.items) &&
      draft.items.length === 0;

    const emptyExit =
      EXIT_TRANSACTION_TYPES.includes(draft.type) &&
      Array.isArray(draft.unitIds) &&
      draft.unitIds.length === 0;

    if (emptyPurchase || emptyExit) {
      effectiveDraft = null;
    }
  }

  /*----------------------------------------------
    C. VALIDATION DU BROUILLON
  ----------------------------------------------*/

  const updatedTransaction = effectiveDraft
    ? validateTransaction(effectiveDraft, state, originalTransaction)
    : null;

  if (!originalTransaction && findTransaction(updatedTransaction.id, state)) {
    throw new Error("Cet identifiant de transaction existe déjà.");
  }

  /*----------------------------------------------
    D. IDENTIFICATION DE L'OPÉRATION
  ----------------------------------------------*/

  const operation = !originalTransaction
    ? "create"
    : updatedTransaction
      ? "update"
      : "delete";

  const type = updatedTransaction?.type ?? originalTransaction.type;

  /*----------------------------------------------
    E. ANALYSE DES CONSÉQUENCES
  ----------------------------------------------*/

  const details =
    type === "purchase"
      ? preparePurchaseChange(
          originalTransaction,
          updatedTransaction,
          state,
          options,
        )
      : prepareExitChange(originalTransaction, updatedTransaction, state);

  /*----------------------------------------------
    F. CONSTRUCTION DU PLAN
  ----------------------------------------------*/

  return {
    operation,
    type,

    original: originalTransaction,
    updated: updatedTransaction,

    ...details,

    // Conserver une photographie des données
    // au moment de la préparation.
    //
    // Elle permettra de détecter un plan devenu
    // obsolète pendant une confirmation.

    snapshot: createTransactionSnapshot(state),

    // Les sessions hobby sont également surveillées
    // afin de détecter leur éventuelle modification.

    hobbySnapshot: structuredClone(state.hobbySessions ?? []),
  };
}

/*==================================================
  15. CONFIGURATION DE LA CONFIRMATION
==================================================*/

/**
 * Construit les options à transmettre à
 * requestConfirmation().
 *
 * Ce module prépare le contenu de la demande,
 * mais n'ouvre pas lui-même la modale.
 */

export function getTransactionConfirmationOptions(plan) {
  const isDeletion = plan.operation === "delete";

  const hasUnitRemoval = (plan.unitChanges?.removedUnitIds.length ?? 0) > 0;

  return {
    title: isDeletion
      ? "Supprimer cette transaction ?"
      : "Confirmer les modifications ?",

    message:
      "Vérifiez les conséquences de cette action " + "avant de poursuivre.",

    consequences: plan.consequences,

    questions: plan.questions,

    confirmLabel: isDeletion ? "Supprimer" : "Appliquer les modifications",

    cancelLabel: "Annuler",

    danger: isDeletion || hasUnitRemoval,
  };
}

/*==================================================
  16. APPLICATION DES ARBITRAGES FINANCIERS
==================================================*/

/**
 * Applique les décisions concernant une
 * transaction de sortie partiellement affectée.
 *
 * Les réponses sont validées à nouveau ici.
 *
 * La validation HTML de confirmation.js ne
 * remplace jamais la validation métier.
 */

function applyDependencyAnswers(transaction, dependency, answers) {
  const prefix = `exit-${dependency.transactionId}`;

  /*----------------------------------------------
    A. PRIX DE VENTE
  ----------------------------------------------*/

  if (dependency.requiresPriceDecision) {
    const action = answers[`${prefix}-price-action`];

    if (action === "change") {
      transaction.subtotal = parseCurrency(answers[`${prefix}-price`]);
    } else if (action !== "keep") {
      throw new Error("Un arbitrage sur le prix de vente est nécessaire.");
    }
  }

  /*----------------------------------------------
    B. FRAIS ANNEXES
  ----------------------------------------------*/

  if (dependency.requiresCostsDecision) {
    const action = answers[`${prefix}-costs-action`];

    if (action === "change") {
      transaction.additionalCosts = parseCurrency(answers[`${prefix}-costs`]);
    } else if (action === "remove") {
      transaction.additionalCosts = null;
    } else if (action !== "keep") {
      throw new Error("Un arbitrage sur les frais annexes est nécessaire.");
    }
  }

  /*----------------------------------------------
    C. RECALCUL DES MONTANTS
  ----------------------------------------------*/

  Object.assign(transaction, calculateTransactionTotals(transaction));
}

/*==================================================
  17. APPLICATION DES DÉPENDANCES
==================================================*/

/**
 * Applique les conséquences identifiées sur
 * les transactions de sortie.
 *
 * Travaille exclusivement sur la copie du state.
 */

function applyExitDependencies(analysis, answers, workingState) {
  analysis.exitDependencies.forEach((dependency) => {
    const transaction = findTransaction(dependency.transactionId, workingState);

    if (!transaction) {
      throw new Error("Une transaction dépendante est introuvable.");
    }

    // Toutes les unités sont supprimées :
    // supprimer intégralement la sortie.

    if (dependency.action === "delete") {
      workingState.transactions = workingState.transactions.filter(
        (existingTransaction) => existingTransaction.id !== transaction.id,
      );

      return;
    }

    // Certaines unités sont conservées :
    // modifier uniquement la composition de la sortie.

    transaction.unitIds = [...dependency.remainingUnitIds];

    applyDependencyAnswers(transaction, dependency, answers);
  });
}

/*==================================================
  18. APPLICATION D'UN ACHAT
==================================================*/

/**
 * Applique un plan concernant un achat
 * sur la copie de travail du state.
 */

function applyPurchaseChange(plan, answers, workingState) {
  /*----------------------------------------------
    A. TRAITEMENT DES DÉPENDANCES
  ----------------------------------------------*/

  applyExitDependencies(plan.dependencyAnalysis, answers, workingState);

  // Retirer les rattachements photographiques
  // des unités définitivement supprimées.
  //
  // Les photographies et leurs fichiers physiques
  // sont intégralement conservés.

  removeEntityPhotoLinks("unit", plan.unitChanges.removedUnitIds, workingState);

  /*----------------------------------------------
    B. SUPPRESSION DES UNITÉS
  ----------------------------------------------*/

  const removedIds = new Set(plan.unitChanges.removedUnitIds);

  workingState.units = workingState.units.filter(
    (unit) => !removedIds.has(unit.id),
  );

  /*----------------------------------------------
    C. AJOUT DES NOUVELLES UNITÉS
  ----------------------------------------------*/

  workingState.units.push(...structuredClone(plan.unitChanges.addedUnits));

  /*----------------------------------------------
    D. ACTUALISATION DE LA WISHLIST
  ----------------------------------------------*/

  updateWishlistAfterPurchase(plan.original, plan.updated, workingState);
}

/*==================================================
  19. APPLICATION D'UNE SORTIE
==================================================*/

/**
 * Actualise les statuts de possession des unités.
 *
 * Les statuts hobby ne sont jamais modifiés.
 */

function applyExitChange(plan, workingState) {
  const restoredIds = new Set(plan.restoredUnitIds);

  const exitedIds = new Set(plan.updated?.unitIds ?? []);

  workingState.units.forEach((unit) => {
    // Une unité retirée de la sortie
    // redevient possédée.

    if (restoredIds.has(unit.id)) {
      unit.ownershipStatus = "owned";
    }

    // Appliquer le nouveau statut à toutes
    // les unités de la transaction.
    //
    // Cela prend également en charge les
    // changements de type de transaction.

    if (exitedIds.has(unit.id)) {
      unit.ownershipStatus = OWNERSHIP_STATUS_BY_TYPE[plan.updated.type];
    }
  });
}

/*==================================================
  20. ACTUALISATION DE LA TRANSACTION
==================================================*/

/**
 * Ajoute, remplace ou supprime la transaction
 * principale dans la copie du state.
 */

function updateTransactionList(plan, workingState) {
  if (plan.operation === "create") {
    workingState.transactions.push(structuredClone(plan.updated));

    return;
  }

  if (plan.operation === "delete") {
    workingState.transactions = workingState.transactions.filter(
      (transaction) => transaction.id !== plan.original.id,
    );

    return;
  }

  if (plan.operation === "update") {
    const index = workingState.transactions.findIndex(
      (transaction) => transaction.id === plan.original.id,
    );

    if (index === -1) {
      throw new Error("La transaction à modifier est introuvable.");
    }

    workingState.transactions[index] = structuredClone(plan.updated);

    return;
  }

  throw new Error("L'opération demandée est invalide.");
}

/*==================================================
  21. APPLICATION DU PLAN DE MODIFICATION
==================================================*/

/**
 * Applique un plan précédemment préparé.
 *
 * @param {Object} plan - Plan de modification
 * @param {Object} decision - Décision utilisateur
 * @param {Object} state - State réel de l'application
 *
 * @returns {boolean} Modification effectuée
 *
 * IMPORTANT :
 * Les modifications sont d'abord appliquées à
 * une copie des données.
 *
 * Le state réel n'est actualisé qu'une fois
 * l'ensemble des opérations terminé avec succès.
 *
 * Cette fonction ne déclenche aucune sauvegarde.
 */

export function applyTransactionChange(plan, decision, state) {
  validateState(state);

  /*----------------------------------------------
    A. VÉRIFICATION DE LA DÉCISION
  ----------------------------------------------*/

  if (!plan) {
    throw new Error("Le plan de modification est introuvable.");
  }

  if (decision?.confirmed !== true) {
    return false;
  }

  const answers = decision.answers ?? {};

  /*----------------------------------------------
    B. VÉRIFICATION DE LA VALIDITÉ DU PLAN
  ----------------------------------------------*/

  const currentSnapshot = createTransactionSnapshot(state);

  if (
    !areEqual(currentSnapshot, plan.snapshot) ||
    !areEqual(state.hobbySessions ?? [], plan.hobbySnapshot)
  ) {
    throw new Error(
      "Les données ont changé depuis la préparation " +
        "de cette opération. Veuillez réessayer.",
    );
  }

  /*----------------------------------------------
    C. CRÉATION DE LA COPIE DE TRAVAIL
  ----------------------------------------------*/

  const workingState = createTransactionSnapshot(state);

  /*----------------------------------------------
    D. APPLICATION DES CONSÉQUENCES
  ----------------------------------------------*/

  if (plan.type === "purchase") {
    applyPurchaseChange(plan, answers, workingState);
  } else {
    applyExitChange(plan, workingState);
  }

  /*----------------------------------------------
    E. ACTUALISATION DE LA TRANSACTION
  ----------------------------------------------*/

  updateTransactionList(plan, workingState);

  /*----------------------------------------------
    F. APPLICATION DÉFINITIVE
  ----------------------------------------------*/

  // Toutes les opérations précédentes ont réussi.
  //
  // Nous pouvons maintenant remplacer les tableaux
  // concernés dans le state réel.
  //
  // Si une erreur survient avant cette étape,
  // les données originales restent inchangées.

  state.units = workingState.units;

  state.transactions = workingState.transactions;

  state.wishlist = workingState.wishlist;

  state.photos = workingState.photos;

  return true;
}
