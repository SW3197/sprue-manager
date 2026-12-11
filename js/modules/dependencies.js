/*==================================================
  MODULE : dependencies.js

  RESPONSABILITÉS :
  - Identifier les relations entre les entités
  - Retrouver les unités issues des achats
  - Retrouver les transactions de sortie associées
  - Analyser les conséquences d'une suppression
  - Identifier les situations nécessitant un arbitrage

  IMPORTANT :
  Ce module est exclusivement consacré à l'analyse.

  Il ne modifie jamais le state.
  Il ne supprime aucune donnée.
  Il ne déclenche aucune sauvegarde.
  Il ne génère aucun élément HTML.

  L'application des modifications relève
  du module transactions.js.
==================================================*/

/*==================================================
  1. CONFIGURATION
==================================================*/

// Types de transactions correspondant à une
// sortie d'unités de la collection.

const exitTransactionTypes = ["sale", "donation", "loss"];

/*==================================================
  2. VALIDATION DES PARAMÈTRES
==================================================*/

/**
 * Vérifie que les données nécessaires à l'analyse
 * sont disponibles.
 *
 * @param {Object} state - État à analyser
 *
 * Cette fonction est interne au module.
 */

function validateState(state) {
  if (
    !state ||
    !Array.isArray(state.units) ||
    !Array.isArray(state.transactions)
  ) {
    throw new TypeError("Les données nécessaires à l'analyse sont invalides.");
  }
}

/**
 * Vérifie la validité d'un identifiant.
 *
 * @param {string} id - Identifiant à vérifier
 */

function validateId(id) {
  if (typeof id !== "string" || id.trim() === "") {
    throw new TypeError("L'identifiant fourni est invalide.");
  }
}

/**
 * Vérifie et déduplique un tableau d'identifiants.
 *
 * @param {string[]} ids - Identifiants
 * @returns {string[]} Identifiants uniques
 */

function normalizeIds(ids) {
  if (!Array.isArray(ids)) {
    throw new TypeError(
      "Les identifiants doivent être fournis dans un tableau.",
    );
  }

  ids.forEach(validateId);

  return [...new Set(ids)];
}

/*==================================================
  3. RECHERCHE DES UNITÉS ASSOCIÉES AUX ACHATS
==================================================*/

/**
 * Retrouve toutes les unités issues d'un achat.
 *
 * @param {string} purchaseId - Identifiant de l'achat
 * @param {Object} state - État à analyser
 * @returns {Object[]} Copies des unités concernées
 *
 * Les unités vendues, données ou perdues sont
 * également incluses.
 */

export function getUnitsByPurchase(purchaseId, state) {
  validateState(state);
  validateId(purchaseId);

  const units = state.units.filter((unit) => unit.purchaseId === purchaseId);

  return structuredClone(units);
}

/**
 * Retrouve toutes les unités issues d'un article.
 *
 * @param {string} purchaseId - Identifiant de l'achat
 * @param {string} purchaseItemId - Identifiant de l'article
 * @param {Object} state - État à analyser
 * @returns {Object[]} Copies des unités concernées
 *
 * Pour un coffret, toutes les unités internes
 * de tous ses exemplaires sont retournées.
 *
 * Pour du matériel hobby, le résultat est
 * normalement un tableau vide.
 */

export function getUnitsByPurchaseItem(purchaseId, purchaseItemId, state) {
  validateState(state);
  validateId(purchaseId);
  validateId(purchaseItemId);

  const units = state.units.filter(
    (unit) =>
      unit.purchaseId === purchaseId && unit.purchaseItemId === purchaseItemId,
  );

  return structuredClone(units);
}

/*==================================================
  4. RECHERCHE DES TRANSACTIONS DE SORTIE
==================================================*/

/**
 * Retrouve les transactions de sortie contenant
 * au moins une des unités recherchées.
 *
 * @param {string[]} unitIds - Identifiants des unités
 * @param {Object} state - État à analyser
 * @returns {Object[]} Copies des transactions
 *
 * Chaque transaction n'apparaît qu'une seule fois,
 * même si plusieurs de ses unités sont concernées.
 */

export function getExitTransactionsByUnitIds(unitIds, state) {
  validateState(state);

  const searchedIds = new Set(normalizeIds(unitIds));

  const transactions = state.transactions.filter((transaction) => {
    // Ignorer les transactions d'achat.

    if (!exitTransactionTypes.includes(transaction.type)) {
      return false;
    }

    if (!Array.isArray(transaction.unitIds)) {
      return false;
    }

    // Vérifier si au moins une unité est concernée.

    return transaction.unitIds.some((unitId) => searchedIds.has(unitId));
  });

  return structuredClone(transactions);
}

/*==================================================
  4 BIS. RECHERCHE DES PHOTOGRAPHIES ASSOCIÉES
==================================================*/

/**
 * Retrouve les photographies associées à au moins
 * une des unités recherchées.
 *
 * @param {string[]} unitIds - Identifiants des unités
 * @param {Object} state - État à analyser
 * @returns {Object[]} Copies des photographies
 *
 * Chaque photographie n'apparaît qu'une seule fois,
 * même si plusieurs de ses unités sont concernées.
 */

export function getPhotosByUnitIds(unitIds, state) {
  validateState(state);

  const searchedIds = new Set(normalizeIds(unitIds));

  const photos = (state.photos ?? []).filter(
    (photo) =>
      Array.isArray(photo.unitIds) &&
      photo.unitIds.some((unitId) => searchedIds.has(unitId)),
  );

  return structuredClone(photos);
}

/**
 * Analyse les conséquences de la suppression
 * d'unités sur une photographie.
 *
 * La photographie est toujours conservée.
 * Seuls les rattachements concernés sont retirés.
 */

function analyzePhotoDependency(photo, removedIds) {
  const removedUnitIds = photo.unitIds.filter((unitId) =>
    removedIds.has(unitId),
  );

  const remainingUnitIds = photo.unitIds.filter(
    (unitId) => !removedIds.has(unitId),
  );

  return {
    photoId: photo.id,

    title: photo.title ?? "",

    action: "unlink",

    removedUnitIds,
    remainingUnitIds,

    becomesUnlinked:
      remainingUnitIds.length === 0 &&
      (photo.hobbySessionIds ?? []).length === 0 &&
      (photo.eventIds ?? []).length === 0,
  };
}

/*==================================================
  5. ANALYSE D'UNE TRANSACTION DE SORTIE
==================================================*/

/**
 * Analyse les conséquences de la suppression
 * d'unités sur une transaction de sortie.
 *
 * @param {Object} transaction - Transaction concernée
 * @param {Set<string>} removedIds - Unités à supprimer
 * @returns {Object} Rapport de dépendance
 *
 * Cette fonction est interne au module.
 */

function analyzeExitTransaction(transaction, removedIds) {
  /*----------------------------------------------
    A. IDENTIFICATION DES UNITÉS CONCERNÉES
  ----------------------------------------------*/

  const removedUnitIds = transaction.unitIds.filter((unitId) =>
    removedIds.has(unitId),
  );

  const remainingUnitIds = transaction.unitIds.filter(
    (unitId) => !removedIds.has(unitId),
  );

  /*----------------------------------------------
    B. IDENTIFICATION DE L'ACTION NÉCESSAIRE
  ----------------------------------------------*/

  // Si aucune unité ne reste dans la transaction,
  // celle-ci devra être intégralement supprimée.
  //
  // Sinon, seules les unités concernées devront
  // être retirées de cette transaction.

  const action = remainingUnitIds.length === 0 ? "delete" : "update";

  /*----------------------------------------------
    C. IDENTIFICATION DES ARBITRAGES FINANCIERS
  ----------------------------------------------*/

  // Le prix d'une vente est global.
  //
  // Si une partie seulement des unités disparaît,
  // il est impossible de déterminer automatiquement
  // la part du prix correspondant à ces unités.
  //
  // Une décision explicite sera donc nécessaire.

  const requiresPriceDecision =
    action === "update" && transaction.type === "sale";

  // Les frais annexes peuvent également concerner
  // plusieurs unités sans répartition individuelle.
  //
  // Lors d'une suppression partielle, des frais
  // non nuls nécessitent un arbitrage.

  const requiresCostsDecision =
    action === "update" &&
    transaction.type !== "loss" &&
    Number.isFinite(transaction.additionalCosts) &&
    transaction.additionalCosts !== 0;

  /*----------------------------------------------
    D. CONSTRUCTION DU RAPPORT
  ----------------------------------------------*/

  return {
    transactionId: transaction.id,
    type: transaction.type,
    date: transaction.date ?? null,

    action,

    removedUnitIds,
    remainingUnitIds,

    subtotal: transaction.subtotal ?? null,
    additionalCosts: transaction.additionalCosts ?? null,
    total: transaction.total ?? null,

    requiresPriceDecision,
    requiresCostsDecision,
  };
}

/*==================================================
  6. ANALYSE DE LA SUPPRESSION D'UNITÉS
==================================================*/

/**
 * Analyse les conséquences de la suppression
 * définitive d'une ou plusieurs unités.
 *
 * @param {string[]} unitIds - Unités à supprimer
 * @param {Object} state - État à analyser
 * @returns {Object} Rapport complet des dépendances
 *
 * ATTENTION :
 * Il s'agit d'une suppression définitive des données,
 * et non d'une vente, d'un don ou d'une perte.
 *
 * Aucune donnée n'est modifiée par cette fonction.
 */

export function analyzeUnitRemoval(unitIds, state) {
  validateState(state);

  /*----------------------------------------------
    A. IDENTIFICATION DES UNITÉS
  ----------------------------------------------*/

  const normalizedIds = normalizeIds(unitIds);

  const requestedIds = new Set(normalizedIds);

  const units = state.units.filter((unit) => requestedIds.has(unit.id));

  const existingIds = new Set(units.map((unit) => unit.id));

  // Signaler les identifiants introuvables.
  //
  // Le module transactions.js pourra ainsi refuser
  // une modification basée sur des données obsolètes
  // ou incohérentes.

  const missingUnitIds = normalizedIds.filter(
    (unitId) => !existingIds.has(unitId),
  );

  /*----------------------------------------------
    B. ANALYSE DES TRANSACTIONS DE SORTIE
  ----------------------------------------------*/

  const exitTransactions = getExitTransactionsByUnitIds(
    [...existingIds],
    state,
  );

  const exitDependencies = exitTransactions.map((transaction) =>
    analyzeExitTransaction(transaction, existingIds),
  );

  /*----------------------------------------------
    C. ANALYSE DES SESSIONS HOBBY
  ----------------------------------------------*/

  // POINT D'EXTENSION :
  //
  // Les sessions hobby de la V2 ne disposent pas
  // encore d'une structure relationnelle validée.
  //
  // Lors du chantier Sessions hobby, nous ajouterons
  // ici l'analyse des interventions liées aux unités.
  //
  // Aucune structure de données hypothétique
  // n'est utilisée pour le moment.

  const hobbyDependencies = [];

  const hobbyAnalysisComplete = false;

  /*----------------------------------------------
  C BIS. ANALYSE DES PHOTOGRAPHIES
----------------------------------------------*/

  const photos = getPhotosByUnitIds([...existingIds], state);

  const photoDependencies = photos.map((photo) =>
    analyzePhotoDependency(photo, existingIds),
  );

  /*----------------------------------------------
    D. IDENTIFICATION DES ARBITRAGES
  ----------------------------------------------*/

  const requiresArbitration = exitDependencies.some(
    (dependency) =>
      dependency.requiresPriceDecision || dependency.requiresCostsDecision,
  );

  /*----------------------------------------------
    E. CALCUL DES INDICATEURS
  ----------------------------------------------*/

  const miniatureCount = units.reduce((total, unit) => {
    const count = unit.miniatureCount;

    return total + (Number.isFinite(count) ? count : 0);
  }, 0);

  const exitTransactionsToDelete = exitDependencies.filter(
    (dependency) => dependency.action === "delete",
  ).length;

  const photosToUpdate = photoDependencies.length;

  const photoLinksToRemove = photoDependencies.reduce(
    (total, dependency) => total + dependency.removedUnitIds.length,
    0,
  );

  const photosBecomingUnlinked = photoDependencies.filter(
    (dependency) => dependency.becomesUnlinked,
  ).length;

  const exitTransactionsToUpdate = exitDependencies.filter(
    (dependency) => dependency.action === "update",
  ).length;

  /*----------------------------------------------
    F. CONSTRUCTION DU RAPPORT FINAL
  ----------------------------------------------*/

  return {
    requestedUnitIds: normalizedIds,

    unitIds: [...existingIds],

    // Retourner des copies indépendantes pour éviter
    // toute modification accidentelle du state.

    units: structuredClone(units),

    missingUnitIds,

    exitDependencies,

    hobbyDependencies,
    hobbyAnalysisComplete,

    photoDependencies,

    requiresArbitration,

    summary: {
      unitCount: units.length,
      miniatureCount,

      exitTransactionsToDelete,
      exitTransactionsToUpdate,

      photosToUpdate,
      photoLinksToRemove,
      photosBecomingUnlinked,
    },
  };
}

/*==================================================
  7. ANALYSE DE LA SUPPRESSION D'UN ACHAT
==================================================*/

/**
 * Analyse les conséquences de la suppression
 * intégrale d'une transaction d'achat.
 *
 * @param {string} purchaseId - Identifiant de l'achat
 * @param {Object} state - État à analyser
 * @returns {Object} Rapport des dépendances
 */

export function analyzePurchaseRemoval(purchaseId, state) {
  validateState(state);
  validateId(purchaseId);

  /*----------------------------------------------
    A. RECHERCHE DE L'ACHAT
  ----------------------------------------------*/

  const purchase = state.transactions.find(
    (transaction) =>
      transaction.id === purchaseId && transaction.type === "purchase",
  );

  if (!purchase) {
    throw new Error("La transaction d'achat est introuvable.");
  }

  /*----------------------------------------------
    B. RECHERCHE DES UNITÉS ASSOCIÉES
  ----------------------------------------------*/

  const units = getUnitsByPurchase(purchaseId, state);

  const unitIds = units.map((unit) => unit.id);

  /*----------------------------------------------
    C. ANALYSE DES DÉPENDANCES
  ----------------------------------------------*/

  const analysis = analyzeUnitRemoval(unitIds, state);

  /*----------------------------------------------
    D. CONSTRUCTION DU RAPPORT
  ----------------------------------------------*/

  return {
    ...analysis,

    scope: "purchase",

    purchaseId,

    purchase: structuredClone(purchase),
  };
}

/*==================================================
  8. ANALYSE DE LA SUPPRESSION D'UN ARTICLE
==================================================*/

/**
 * Analyse les conséquences de la suppression
 * intégrale d'un article d'une transaction d'achat.
 *
 * @param {string} purchaseId - Identifiant de l'achat
 * @param {string} purchaseItemId - Identifiant de l'article
 * @param {Object} state - État à analyser
 * @returns {Object} Rapport des dépendances
 */

export function analyzePurchaseItemRemoval(purchaseId, purchaseItemId, state) {
  validateState(state);
  validateId(purchaseId);
  validateId(purchaseItemId);

  /*----------------------------------------------
    A. RECHERCHE DE L'ACHAT
  ----------------------------------------------*/

  const purchase = state.transactions.find(
    (transaction) =>
      transaction.id === purchaseId && transaction.type === "purchase",
  );

  if (!purchase) {
    throw new Error("La transaction d'achat est introuvable.");
  }

  /*----------------------------------------------
    B. RECHERCHE DE L'ARTICLE
  ----------------------------------------------*/

  const item = purchase.items.find(
    (purchaseItem) => purchaseItem.id === purchaseItemId,
  );

  if (!item) {
    throw new Error("L'article de la transaction est introuvable.");
  }

  /*----------------------------------------------
    C. RECHERCHE DES UNITÉS ASSOCIÉES
  ----------------------------------------------*/

  const units = getUnitsByPurchaseItem(purchaseId, purchaseItemId, state);

  const unitIds = units.map((unit) => unit.id);

  /*----------------------------------------------
    D. ANALYSE DES DÉPENDANCES
  ----------------------------------------------*/

  const analysis = analyzeUnitRemoval(unitIds, state);

  /*----------------------------------------------
    E. CONSTRUCTION DU RAPPORT
  ----------------------------------------------*/

  return {
    ...analysis,

    scope: "purchaseItem",

    purchaseId,
    purchaseItemId,

    item: structuredClone(item),

    // Si l'article est le dernier de l'achat,
    // sa suppression entraînera normalement
    // la suppression de la transaction entière.

    removesLastItem: purchase.items.length === 1,
  };
}
