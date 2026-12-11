/*==================================================
  MODULE : stateNormalization.js

  RESPONSABILITÉS :
  - Assurer la compatibilité des données existantes
    avec les évolutions du modèle de données.
  - Initialiser les nouvelles propriétés manquantes.
  - Préserver les personnalisations existantes.

  Ce module ne déclenche aucune sauvegarde.
==================================================*/

/**
 * Normalise les unités enregistrées avant
 * l'introduction de customFaction.
 *
 * Une faction personnalisée vide est volontaire
 * et doit être conservée.
 */
export function normalizeUnits(units = []) {
  return units.map((unit) => ({
    ...unit,
    customFaction: unit.customFaction ?? unit.faction ?? "",
  }));
}

/**
 * Normalise les filtres de la Collection.
 */
export function normalizeCollectionFilters(filters = {}) {
  return {
    game: filters?.game ?? "all",
    status: filters?.status ?? "all",
    ownershipStatus: filters?.ownershipStatus ?? "owned",
  };
}
