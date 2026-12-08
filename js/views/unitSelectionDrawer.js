/*==================================================
  MODULE : unitSelectionDrawer.js

  RESPONSABILITÉS :
  - Construire un composant de sélection d'unités
  - Permettre la recherche parmi les unités
  - Gérer la sélection multiple
  - Afficher le récapitulatif de la sélection
  - Ouvrir un drawer autonome de sélection
  - Transmettre la sélection au module appelant

  IMPORTANT :
  Ce module ne modifie jamais le state.
  Il ne déclenche aucune sauvegarde.
  Il ne détermine pas les unités éligibles.

  Les unités disponibles sont fournies
  par le module appelant.
==================================================*/

/*==================================================
  1. IMPORTS
==================================================*/

import { openDrawer, closeDrawer } from "../ui/drawers.js";

import { gameLabels } from "../utils/games.js";

/*==================================================
  2. FONCTIONS UTILITAIRES INTERNES
==================================================*/

/**
 * Normalise un texte pour faciliter la recherche.
 *
 * La recherche est insensible :
 * - Aux majuscules et minuscules
 * - Aux accents
 * - Aux espaces superflus
 */

function normalizeSearch(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * Retourne le nom complet d'une unité,
 * en tenant compte de son éventuel suffixe.
 */

function getUnitName(unit) {
  return [unit.name, unit.nameSuffix].filter(Boolean).join(" ");
}

/**
 * Retourne le nombre de figurines d'une unité.
 */

function getMiniatureCount(unit) {
  const count = Number(unit.miniatureCount);

  return Number.isFinite(count) && count > 0 ? count : 0;
}

/**
 * Construit le libellé complet d'une unité.
 */

function getUnitLabel(unit) {
  const count = getMiniatureCount(unit);

  return `${getUnitName(unit)} — ` + `${count} figurine${count > 1 ? "s" : ""}`;
}

/**
 * Construit le texte utilisé pour la recherche.
 *
 * Le code du jeu et son libellé complet
 * sont tous les deux pris en compte.
 */

function getSearchableText(unit) {
  return normalizeSearch(
    [unit.name, unit.nameSuffix, unit.game, gameLabels[unit.game], unit.faction]
      .filter(Boolean)
      .join(" "),
  );
}

/*==================================================
  3. CRÉATION DU COMPOSANT DE SÉLECTION
==================================================*/

/**
 * Construit un composant autonome de sélection.
 *
 * @param {Object} options - Configuration
 * @param {Object[]} options.units - Unités disponibles
 * @param {string[]} options.selectedUnitIds
 * Identifiants présélectionnés
 * @param {Function|null} options.onChange
 * Fonction appelée lorsque la sélection change
 * @param {string} options.title
 * Titre de la liste des unités
 * @param {string} options.summaryTitle
 * Titre du récapitulatif
 *
 * @returns {Object} Contrôleur du sélecteur
 *
 * Le composant peut être intégré dans un formulaire
 * existant : il ne contient pas son propre formulaire.
 */

export function createUnitSelector({
  units = [],
  selectedUnitIds = [],
  onChange = null,
  title = "Unités concernées",
  summaryTitle = "Récapitulatif de la sélection",
} = {}) {
  /*----------------------------------------------
    A. VALIDATION DE LA CONFIGURATION
  ----------------------------------------------*/

  if (!Array.isArray(units)) {
    throw new TypeError("Les unités doivent être fournies dans un tableau.");
  }

  if (!Array.isArray(selectedUnitIds)) {
    throw new TypeError("La sélection doit être fournie dans un tableau.");
  }

  if (onChange !== null && typeof onChange !== "function") {
    throw new TypeError("La fonction onChange est invalide.");
  }

  /*----------------------------------------------
    B. DONNÉES INTERNES
  ----------------------------------------------*/

  // Travailler sur une copie indépendante
  // des unités fournies par le module appelant.

  const availableUnits = structuredClone(units);

  // Associer chaque identifiant à son unité.
  //
  // Une Map facilite la recherche d'une unité
  // à partir de son identifiant.

  const unitsById = new Map();

  availableUnits.forEach((unit) => {
    if (typeof unit.id !== "string" || !unit.id.trim()) {
      throw new Error("Une unité possède un identifiant invalide.");
    }

    if (unitsById.has(unit.id)) {
      throw new Error("Plusieurs unités possèdent le même identifiant.");
    }

    unitsById.set(unit.id, unit);
  });

  // Vérifier que les unités présélectionnées
  // font bien partie des unités disponibles.

  selectedUnitIds.forEach((unitId) => {
    if (!unitsById.has(unitId)) {
      throw new Error("Une unité présélectionnée est indisponible.");
    }
  });

  // Un Set empêche la sélection multiple
  // d'un même identifiant.

  const selection = new Set(selectedUnitIds);

  // État de verrouillage du composant.

  let disabled = false;

  /*================================================
    4. CONSTRUCTION DE L'INTERFACE
  ================================================*/

  const container = document.createElement("section");

  container.classList.add("unit-selector");

  /*----------------------------------------------
    A. TITRE
  ----------------------------------------------*/

  const heading = document.createElement("h3");

  heading.classList.add("unit-selector-title");
  heading.textContent = title;

  /*----------------------------------------------
    B. CHAMP DE RECHERCHE
  ----------------------------------------------*/

  const searchInput = document.createElement("input");

  searchInput.type = "search";

  searchInput.classList.add("unit-selector-search");

  searchInput.placeholder = "Rechercher une unité...";

  searchInput.autocomplete = "off";

  searchInput.setAttribute("aria-label", "Rechercher une unité");

  /*----------------------------------------------
    C. LISTE DES UNITÉS DISPONIBLES
  ----------------------------------------------*/

  const unitsList = document.createElement("div");

  unitsList.classList.add("unit-selector-list");

  /*----------------------------------------------
    D. RÉCAPITULATIF
  ----------------------------------------------*/

  const summaryHeading = document.createElement("h3");

  summaryHeading.textContent = summaryTitle;

  summaryHeading.classList.add("unit-selector-summary-title");

  const summary = document.createElement("div");

  summary.classList.add("unit-selector-summary");

  // Les compteurs disposent de leur propre élément
  // pour annoncer les changements de sélection.

  const counters = document.createElement("p");

  counters.classList.add("unit-selector-counters");

  counters.setAttribute("aria-live", "polite");

  const selectedUnitsList = document.createElement("div");

  selectedUnitsList.classList.add("unit-selector-selected-list");

  summary.append(counters, selectedUnitsList);

  /*----------------------------------------------
    E. ASSEMBLAGE DU COMPOSANT
  ----------------------------------------------*/

  container.append(heading, searchInput, unitsList, summaryHeading, summary);

  /*================================================
    5. RÉCUPÉRATION DE LA SÉLECTION
  ================================================*/

  /**
   * Retourne les identifiants sélectionnés.
   *
   * Un nouveau tableau est retourné à chaque appel.
   */

  function getSelectedUnitIds() {
    return [...selection];
  }

  /**
   * Retourne une copie des unités sélectionnées.
   */

  function getSelectedUnits() {
    const selectedUnits = getSelectedUnitIds().map((unitId) =>
      unitsById.get(unitId),
    );

    return structuredClone(selectedUnits);
  }

  /**
   * Retourne les indicateurs de sélection.
   */

  function getSelectionSummary() {
    const selectedUnits = getSelectedUnits();

    const miniatureCount = selectedUnits.reduce(
      (total, unit) => total + getMiniatureCount(unit),
      0,
    );

    return {
      unitCount: selectedUnits.length,
      miniatureCount,
    };
  }

  /*================================================
    6. AFFICHAGE DES UNITÉS DISPONIBLES
  ================================================*/

  /**
   * Reconstruit la liste des unités en tenant
   * compte de la recherche actuelle.
   *
   * La recherche ne modifie jamais la sélection.
   */

  function renderAvailableUnits() {
    unitsList.replaceChildren();

    const normalizedSearch = normalizeSearch(searchInput.value);

    /*--------------------------------------------
      A. FILTRAGE DES UNITÉS
    --------------------------------------------*/

    const searchTerms = normalizedSearch.split(" ").filter(Boolean);

    const filteredUnits = availableUnits.filter((unit) => {
      const searchableText = getSearchableText(unit);

      // Tous les termes recherchés doivent
      // être présents, indépendamment de leur ordre.

      return searchTerms.every((term) => searchableText.includes(term));
    });

    /*--------------------------------------------
      B. GESTION DES LISTES VIDES
    --------------------------------------------*/

    if (filteredUnits.length === 0) {
      const emptyMessage = document.createElement("p");

      emptyMessage.classList.add("unit-selector-empty");

      emptyMessage.textContent =
        availableUnits.length === 0
          ? "Aucune unité disponible."
          : "Aucune unité ne correspond à la recherche.";

      unitsList.appendChild(emptyMessage);

      return;
    }

    /*--------------------------------------------
      C. CONSTRUCTION DES LIGNES
    --------------------------------------------*/

    filteredUnits.forEach((unit) => {
      const row = document.createElement("label");

      row.classList.add("unit-selector-row", "exit-unit-row");

      // Case à cocher.

      const checkbox = document.createElement("input");

      checkbox.type = "checkbox";
      checkbox.value = unit.id;

      checkbox.checked = selection.has(unit.id);

      checkbox.disabled = disabled;

      // Informations de l'unité.

      const unitInfo = document.createElement("span");

      unitInfo.classList.add("unit-selector-unit-info");

      const unitName = document.createElement("span");

      unitName.textContent = getUnitLabel(unit);

      unitInfo.appendChild(unitName);

      // Informations complémentaires :
      // jeu et faction.

      const details = [gameLabels[unit.game] ?? unit.game, unit.faction]
        .filter(Boolean)
        .join(" — ");

      if (details) {
        const unitDetails = document.createElement("small");

        unitDetails.classList.add("unit-selector-unit-details");

        unitDetails.textContent = details;

        unitInfo.appendChild(unitDetails);
      }

      /*------------------------------------------
        D. MODIFICATION DE LA SÉLECTION
      ------------------------------------------*/

      checkbox.addEventListener("change", () => {
        if (disabled) {
          checkbox.checked = selection.has(unit.id);

          return;
        }

        if (checkbox.checked) {
          selection.add(unit.id);
        } else {
          selection.delete(unit.id);
        }

        // Ne pas reconstruire la liste entière :
        // la case à cocher est déjà actualisée.
        //
        // Cela permet notamment de conserver
        // le focus clavier sur cette case.

        renderSelectionSummary();

        notifyChange();
      });

      row.append(checkbox, unitInfo);

      unitsList.appendChild(row);
    });
  }

  /*================================================
    7. AFFICHAGE DU RÉCAPITULATIF
  ================================================*/

  /**
   * Actualise les compteurs et la liste
   * des unités sélectionnées.
   *
   * Les unités sélectionnées restent affichées
   * même si elles sont masquées par la recherche.
   */

  function renderSelectionSummary() {
    selectedUnitsList.replaceChildren();

    const selectedUnits = getSelectedUnits();

    const { unitCount, miniatureCount } = getSelectionSummary();

    /*--------------------------------------------
      A. COMPTEURS
    --------------------------------------------*/

    counters.textContent =
      `${unitCount} unité${unitCount > 1 ? "s" : ""}` +
      " — " +
      `${miniatureCount} figurine` +
      `${miniatureCount > 1 ? "s" : ""}`;

    /*--------------------------------------------
      B. SÉLECTION VIDE
    --------------------------------------------*/

    if (selectedUnits.length === 0) {
      const emptyMessage = document.createElement("p");

      emptyMessage.classList.add("unit-selector-empty");

      emptyMessage.textContent = "Aucune unité sélectionnée.";

      selectedUnitsList.appendChild(emptyMessage);

      return;
    }

    /*--------------------------------------------
      C. UNITÉS SÉLECTIONNÉES
    --------------------------------------------*/

    selectedUnits.forEach((unit) => {
      const row = document.createElement("div");

      row.classList.add("unit-selector-selection-row", "exit-selection-row");

      const unitInfo = document.createElement("span");

      unitInfo.textContent = getUnitLabel(unit);

      // Bouton de retrait de la sélection.

      const removeButton = document.createElement("button");

      removeButton.type = "button";
      removeButton.textContent = "×";

      removeButton.disabled = disabled;

      removeButton.classList.add("unit-selector-remove-btn");

      removeButton.title = "Retirer de la sélection";

      removeButton.setAttribute(
        "aria-label",
        `Retirer ${getUnitName(unit)} de la sélection`,
      );

      removeButton.addEventListener("click", () => {
        deselectUnit(unit.id);
      });

      row.append(unitInfo, removeButton);

      selectedUnitsList.appendChild(row);
    });
  }

  /*================================================
    8. NOTIFICATION DES MODIFICATIONS
  ================================================*/

  /**
   * Informe le module appelant que la sélection
   * a été modifiée.
   *
   * Les données transmises sont indépendantes
   * de la sélection interne du composant.
   */

  function notifyChange() {
    if (typeof onChange !== "function") {
      return;
    }

    onChange({
      unitIds: getSelectedUnitIds(),
      units: getSelectedUnits(),

      ...getSelectionSummary(),
    });
  }

  /*================================================
    9. MODIFICATION PROGRAMMATIQUE
       DE LA SÉLECTION
  ================================================*/

  /**
   * Sélectionne une unité par son identifiant.
   */

  function selectUnit(unitId) {
    if (disabled || selection.has(unitId)) {
      return false;
    }

    if (!unitsById.has(unitId)) {
      throw new Error("Cette unité n'est pas disponible.");
    }

    selection.add(unitId);

    renderAvailableUnits();
    renderSelectionSummary();

    notifyChange();

    return true;
  }

  /**
   * Retire une unité de la sélection.
   *
   * Cette opération ne supprime pas l'unité
   * de la collection.
   */

  function deselectUnit(unitId) {
    if (disabled || !selection.has(unitId)) {
      return false;
    }

    selection.delete(unitId);

    renderAvailableUnits();
    renderSelectionSummary();

    notifyChange();

    return true;
  }

  /**
   * Remplace intégralement la sélection.
   *
   * Tous les identifiants sont vérifiés avant
   * de modifier la sélection existante.
   */

  function setSelectedUnitIds(unitIds) {
    if (disabled) {
      return false;
    }

    if (!Array.isArray(unitIds)) {
      throw new TypeError("La sélection doit être un tableau.");
    }

    unitIds.forEach((unitId) => {
      if (!unitsById.has(unitId)) {
        throw new Error("Une unité sélectionnée est indisponible.");
      }
    });

    selection.clear();

    unitIds.forEach((unitId) => {
      selection.add(unitId);
    });

    renderAvailableUnits();
    renderSelectionSummary();

    notifyChange();

    return true;
  }

  /**
   * Vide intégralement la sélection.
   */

  function clearSelection() {
    return setSelectedUnitIds([]);
  }

  /*================================================
    10. ACTIVATION ET DÉSACTIVATION
  ================================================*/

  /**
   * Verrouille ou déverrouille le composant.
   *
   * Utile pendant un enregistrement asynchrone.
   */

  function setDisabled(value) {
    disabled = Boolean(value);

    searchInput.disabled = disabled;

    container.classList.toggle("disabled", disabled);

    renderAvailableUnits();
    renderSelectionSummary();
  }

  /*================================================
    11. ÉVÉNEMENTS ET INITIALISATION
  ================================================*/

  searchInput.addEventListener("input", renderAvailableUnits);

  // Affichage initial des unités et de la sélection.
  //
  // onChange n'est pas appelé lors de l'initialisation.

  renderAvailableUnits();
  renderSelectionSummary();

  /*================================================
    12. CONTRÔLEUR PUBLIC
  ================================================*/

  return {
    container,

    getSelectedUnitIds,
    getSelectedUnits,
    getSelectionSummary,

    selectUnit,
    deselectUnit,
    setSelectedUnitIds,
    clearSelection,

    setDisabled,
  };
}

/*==================================================
  13. DRAWER AUTONOME DE SÉLECTION
==================================================*/

/**
 * Ouvre un drawer contenant le sélecteur commun.
 *
 * @param {Object} options - Configuration
 * @param {Object[]} options.units - Unités disponibles
 * @param {string[]} options.selectedUnitIds
 * Identifiants présélectionnés
 * @param {string} options.title - Titre du drawer
 * @param {string} options.confirmLabel
 * Texte du bouton de validation
 * @param {boolean} options.allowEmpty
 * Autoriser une sélection vide
 * @param {Function} options.onConfirm
 * Fonction recevant les identifiants sélectionnés
 *
 * CONTRAT DE onConfirm :
 * - Fonction synchrone
 * - Reçoit un tableau d'identifiants
 * - Retourne false pour maintenir le drawer ouvert
 * - Sinon, le drawer est fermé
 *
 * La validation de ce drawer ne déclenche
 * aucune sauvegarde par elle-même.
 */

export function openUnitSelectionDrawer({
  units = [],
  selectedUnitIds = [],
  title = "Sélectionner des unités",
  confirmLabel = "Valider la sélection",
  allowEmpty = false,
  onConfirm,
} = {}) {
  /*----------------------------------------------
    A. VALIDATION DE LA CONFIGURATION
  ----------------------------------------------*/

  if (typeof onConfirm !== "function") {
    throw new TypeError("La fonction onConfirm est obligatoire.");
  }

  /*----------------------------------------------
    B. CONSTRUCTION DU CONTENU
  ----------------------------------------------*/

  const content = document.createElement("div");

  content.classList.add("unit-selection-drawer-content");

  const heading = document.createElement("h2");

  heading.textContent = title;

  /*----------------------------------------------
    C. BOUTONS D'ACTION
  ----------------------------------------------*/

  const actions = document.createElement("div");

  actions.classList.add("unit-selection-drawer-actions");

  const cancelButton = document.createElement("button");

  cancelButton.type = "button";
  cancelButton.textContent = "Annuler";

  cancelButton.classList.add("unit-selection-cancel-btn");

  const confirmButton = document.createElement("button");

  confirmButton.type = "button";
  confirmButton.textContent = confirmLabel;

  confirmButton.classList.add("unit-selection-confirm-btn");

  actions.append(cancelButton, confirmButton);

  /*----------------------------------------------
    D. MESSAGE D'ERREUR
  ----------------------------------------------*/

  const errorMessage = document.createElement("p");

  errorMessage.classList.add("unit-selection-error");

  errorMessage.setAttribute("role", "alert");

  errorMessage.hidden = true;

  /*----------------------------------------------
    E. CRÉATION DU SÉLECTEUR
  ----------------------------------------------*/

  const selector = createUnitSelector({
    units,
    selectedUnitIds,

    title: "Unités disponibles",

    onChange: ({ unitCount }) => {
      confirmButton.disabled = !allowEmpty && unitCount === 0;

      errorMessage.hidden = true;
    },
  });

  confirmButton.disabled =
    !allowEmpty && selector.getSelectedUnitIds().length === 0;

  /*----------------------------------------------
    F. ANNULATION
  ----------------------------------------------*/

  // La sélection interne est abandonnée.
  // Le module appelant n'est pas notifié.

  cancelButton.addEventListener("click", () => {
    closeDrawer();
  });

  /*----------------------------------------------
    G. VALIDATION DE LA SÉLECTION
  ----------------------------------------------*/

  confirmButton.addEventListener("click", () => {
    const unitIds = selector.getSelectedUnitIds();

    if (!allowEmpty && unitIds.length === 0) {
      return;
    }

    try {
      const result = onConfirm(unitIds);

      // Ce drawer transmet une sélection locale.
      // Il n'est pas destiné à gérer une sauvegarde
      // ou une confirmation asynchrone.

      if (result && typeof result.then === "function") {
        throw new Error("onConfirm doit être une fonction synchrone.");
      }

      if (result === false) {
        return;
      }

      // Ne pas fermer un éventuel nouveau drawer
      // ouvert par le module appelant.

      if (content.isConnected) {
        closeDrawer();
      }
    } catch (error) {
      errorMessage.textContent = error.message || "Une erreur est survenue.";

      errorMessage.hidden = false;
    }
  });

  /*----------------------------------------------
    H. ASSEMBLAGE DU CONTENU
  ----------------------------------------------*/

  content.append(heading, selector.container, errorMessage, actions);

  /*----------------------------------------------
    I. OUVERTURE DU DRAWER
  ----------------------------------------------*/

  // L'infrastructure actuelle des drawers accepte
  // uniquement une chaîne HTML.
  //
  // Nous créons donc un conteneur temporaire,
  // puis nous y insérons notre composant DOM.
  //
  // Cela permet de conserver tous les événements
  // associés aux éléments du composant, sans
  // modifier drawers.js.

  openDrawer(
    '<div id="unit-selection-drawer-root"></div>',
    "unit-selection-drawer",
  );

  const root = document.getElementById("unit-selection-drawer-root");

  root.appendChild(content);

  return selector;
}
