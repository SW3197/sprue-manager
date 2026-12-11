import { state } from "../state.js";

/*==================================================
  1. GESTION DES SUFFIXES
==================================================*/

/**
 * Normalise un suffixe pour les comparaisons.
 *
 * Les différences de casse et les espaces
 * superflus ne permettent pas de contourner
 * la règle d'unicité.
 */
function normalizeSuffix(suffix) {
  return String(suffix ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("fr");
}

/**
 * Recherche les autres exemplaires d'une unité.
 *
 * La possession et la faction ne sont pas
 * prises en compte.
 */
function getMatchingUnits(unit, existingUnits) {
  return existingUnits.filter(
    (existingUnit) =>
      existingUnit.id !== unit.id &&
      existingUnit.name === unit.name &&
      existingUnit.game === unit.game,
  );
}

/**
 * Recherche le premier suffixe numérique
 * disponible parmi les autres exemplaires.
 */
function getAvailableNumericSuffix(matchingUnits) {
  const usedSuffixes = new Set(
    matchingUnits.map((unit) => normalizeSuffix(unit.nameSuffix)),
  );

  let number = 1;

  while (usedSuffixes.has(`(${number})`)) {
    number++;
  }

  return `(${number})`;
}

/**
 * Attribue automatiquement un suffixe
 * lors de la création d'une unité.
 */
function assignUnitSuffix(unit, existingUnits) {
  const matchingUnits = getMatchingUnits(unit, existingUnits);

  if (matchingUnits.length === 0) {
    unit.nameSuffix = "";
    return;
  }

  unit.nameSuffix = getAvailableNumericSuffix(matchingUnits);
}

/**
 * Prépare la personnalisation du suffixe
 * d'une unité sans modifier le state.
 *
 * Retourne le suffixe qui pourra être appliqué
 * ou un motif de refus.
 */
export function prepareUnitSuffixChange(unitId, requestedSuffix) {
  const unit = state.units.find((item) => item.id === unitId);

  if (!unit) {
    return {
      valid: false,
      reason: "unit-not-found",
    };
  }

  const cleanedSuffix = String(requestedSuffix ?? "")
    .trim()
    .replace(/\s+/g, " ");

  const normalizedSuffix = normalizeSuffix(cleanedSuffix);

  const matchingUnits = getMatchingUnits(unit, state.units);

  const conflictingUnit = matchingUnits.find(
    (item) => normalizeSuffix(item.nameSuffix) === normalizedSuffix,
  );

  /*----------------------------------------------
      A. SUFFIXE NON VIDE DÉJÀ UTILISÉ
    ----------------------------------------------*/

  if (cleanedSuffix && conflictingUnit) {
    return {
      valid: false,
      reason: "duplicate-suffix",
      conflictingUnitId: conflictingUnit.id,
    };
  }

  /*----------------------------------------------
      B. SUFFIXE VIDE DÉJÀ UTILISÉ

      Attribuer automatiquement un suffixe
      numérique disponible.
    ----------------------------------------------*/

  if (!cleanedSuffix && conflictingUnit) {
    return {
      valid: true,
      suffix: getAvailableNumericSuffix(matchingUnits),
      automaticallyAssigned: true,
    };
  }

  /*----------------------------------------------
      C. SUFFIXE DISPONIBLE
    ----------------------------------------------*/

  return {
    valid: true,
    suffix: cleanedSuffix,
    automaticallyAssigned: false,
  };
}

/**
 * Applique la personnalisation du suffixe.
 *
 * Vérifie à nouveau sa disponibilité avant
 * de modifier l'unité.
 *
 * Ne déclenche aucune sauvegarde.
 */
export function updateUnitSuffix(unitId, requestedSuffix) {
  const result = prepareUnitSuffixChange(unitId, requestedSuffix);

  if (!result.valid) {
    return result;
  }

  const unit = state.units.find((item) => item.id === unitId);

  unit.nameSuffix = result.suffix;

  return result;
}

export function createUnitsFromPurchase(purchase, existingUnits = []) {
  const units = [];

  purchase.items.forEach((item) => {
    if (item.type === "material") {
      return;
    }

    for (let i = 0; i < item.quantity; i++) {
      if (item.type === "unit") {
        const newUnit = {
          id: crypto.randomUUID(),
          purchaseId: purchase.id,
          purchaseItemId: item.id,
          name: item.name,
          nameSuffix: "",
          game: item.game,
          faction: item.faction,
          customFaction: item.faction ?? "",
          miniatureCount: item.miniatureCount,
          status: "boxed",
          ownershipStatus: "owned",
        };

        assignUnitSuffix(newUnit, [...existingUnits, ...units]);

        units.push(newUnit);
      }

      if (item.type === "box") {
        item.composition.forEach((containedUnit) => {
          const newUnit = {
            id: crypto.randomUUID(),
            purchaseId: purchase.id,
            purchaseItemId: item.id,
            name: containedUnit.name,
            nameSuffix: "",
            game: item.game,
            faction: containedUnit.faction,
            customFaction: containedUnit.faction ?? "",
            miniatureCount: containedUnit.miniatureCount,
            status: "boxed",
            ownershipStatus: "owned",
          };

          assignUnitSuffix(newUnit, [...existingUnits, ...units]);

          units.push(newUnit);
        });
      }
    }
  });

  return units;
}

/*==================================================
  PERSONNALISATION DES FACTIONS
==================================================*/

/**
 * Retourne la faction affichée dans la Collection.
 *
 * Une chaîne vide est une personnalisation valide.
 *
 * La faction d'origine sert uniquement de valeur
 * de secours pour les anciennes données.
 */
export function getUnitDisplayFaction(unit) {
  return unit.customFaction ?? unit.faction ?? "";
}

/**
 * Modifie la faction personnalisée d'une unité.
 *
 * La faction d'origine n'est jamais modifiée.
 *
 * Ne déclenche aucune sauvegarde.
 */
export function updateUnitFaction(unitId, requestedFaction) {
  const unit = state.units.find((item) => item.id === unitId);

  if (!unit) {
    return {
      valid: false,
      reason: "unit-not-found",
    };
  }

  unit.customFaction = String(requestedFaction ?? "").trim();

  return {
    valid: true,
    customFaction: unit.customFaction,
  };
}
