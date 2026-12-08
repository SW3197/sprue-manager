/*==================================================
  MODULE : exitDrawer.js

  RESPONSABILITÉS :
  - Afficher le formulaire de sortie de collection
  - Gérer le type de sortie
  - Gérer la date et les informations financières
  - Intégrer le composant de sélection des unités
  - Transmettre les données au moteur métier
  - Déclencher la sauvegarde et le rendu

  TYPES DE SORTIE :
  - Vente
  - Don
  - Perte

  IMPORTANT :
  Les règles métier sont centralisées
  dans transactions.js.

  Ce module ne modifie directement ni les unités
  ni les transactions du state.
==================================================*/

/*==================================================
  1. IMPORTS
==================================================*/

import { openDrawer, closeDrawer } from "../ui/drawers.js";

import { state } from "../state.js";

import { saveState } from "../storage.js";

import { renderTransactions } from "./transactionsView.js";

import { refreshCollection } from "../app.js";

import { createUnitSelector } from "./unitSelectionDrawer.js";

import { getTodayDate } from "../utils/dates.js";

import { formatCurrency } from "../utils/currency.js";

import {
  EXIT_TRANSACTION_TYPES,
  calculateTransactionTotals,
  prepareTransactionChange,
  applyTransactionChange,
} from "../modules/transactions.js";

/*==================================================
  2. OUVERTURE DU DRAWER
==================================================*/

/**
 * Ouvre le formulaire de création d'une sortie.
 *
 * @param {Object} options - Configuration facultative
 *
 * @param {string[]} options.selectedUnitIds
 * Identifiants des unités présélectionnées.
 *
 * @param {string} options.initialType
 * Type de sortie sélectionné à l'ouverture.
 *
 * Par défaut, le formulaire s'ouvre sur une vente
 * sans aucune unité présélectionnée.
 */

export function openExitDrawer({
  selectedUnitIds = [],
  initialType = "sale",
} = {}) {
  /*----------------------------------------------
    A. VALIDATION DE LA CONFIGURATION
  ----------------------------------------------*/

  if (!EXIT_TRANSACTION_TYPES.includes(initialType)) {
    throw new Error("Le type de sortie initial est invalide.");
  }

  if (!Array.isArray(selectedUnitIds)) {
    throw new TypeError(
      "Les unités présélectionnées doivent être fournies dans un tableau.",
    );
  }

  /*----------------------------------------------
    B. UNITÉS DISPONIBLES
  ----------------------------------------------*/

  // Seules les unités actuellement possédées
  // peuvent faire l'objet d'une nouvelle sortie.

  const availableUnits = state.units.filter(
    (unit) => unit.ownershipStatus === "owned",
  );

  const availableUnitIds = new Set(availableUnits.map((unit) => unit.id));

  // Vérifier la disponibilité des unités
  // présélectionnées avant d'ouvrir le drawer.

  if (selectedUnitIds.some((unitId) => !availableUnitIds.has(unitId))) {
    throw new Error(
      "Certaines unités présélectionnées ne sont plus disponibles.",
    );
  }

  const today = getTodayDate();

  /*================================================
    3. CONSTRUCTION DU FORMULAIRE
  ================================================*/

  openDrawer(`
    <h2>Enregistrer une sortie</h2>

    <form id="exit-form">

      <fieldset>

        <legend>Type de sortie</legend>

        <label>
          <input
            type="radio"
            name="exit-type"
            value="sale"
            ${initialType === "sale" ? "checked" : ""}
          >
          Vente
        </label>

        <label>
          <input
            type="radio"
            name="exit-type"
            value="donation"
            ${initialType === "donation" ? "checked" : ""}
          >
          Don
        </label>

        <label>
          <input
            type="radio"
            name="exit-type"
            value="loss"
            ${initialType === "loss" ? "checked" : ""}
          >
          Perte
        </label>

      </fieldset>

      <label for="exit-date">
        Date de sortie
      </label>

      <input
        type="date"
        id="exit-date"
        value="${today}"
        required
      >

      <label>
        <input
          type="checkbox"
          id="exit-date-unknown"
        >
        Date inconnue
      </label>

      <div id="exit-unit-selector-container"></div>

      <div id="exit-financial-fields">

        <div id="exit-price-field">

          <label for="exit-price">
            Prix de vente global (€)
          </label>

          <input
            type="number"
            id="exit-price"
            min="0"
            step="0.01"
            required
          >

        </div>

        <div id="exit-costs-field">

          <label for="exit-costs">
            Frais annexes (€)
          </label>

          <input
            type="number"
            id="exit-costs"
            min="0"
            step="0.01"
            placeholder="0.00"
          >

        </div>

        <div id="exit-financial-summary">

          Bilan financier :

          <strong id="exit-total">
            —
          </strong>

        </div>

      </div>

      <label for="exit-note">
        Note (facultative)
      </label>

      <textarea
        id="exit-note"
        rows="3"
      ></textarea>

      <p
        id="exit-error"
        class="exit-error"
        role="alert"
        hidden
      ></p>

      <button
        type="submit"
        id="exit-submit-btn"
      >
        Enregistrer la sortie
      </button>

    </form>
  `);

  /*================================================
    4. RÉFÉRENCES AUX ÉLÉMENTS DU FORMULAIRE
  ================================================*/

  const exitForm = document.getElementById("exit-form");

  const exitTypeInputs = exitForm.querySelectorAll('input[name="exit-type"]');

  const exitDate = document.getElementById("exit-date");

  const exitDateUnknown = document.getElementById("exit-date-unknown");

  const selectorContainer = document.getElementById(
    "exit-unit-selector-container",
  );

  const exitFinancialFields = document.getElementById("exit-financial-fields");

  const exitPriceField = document.getElementById("exit-price-field");

  const exitPrice = document.getElementById("exit-price");

  const exitCosts = document.getElementById("exit-costs");

  const exitTotal = document.getElementById("exit-total");

  const exitNote = document.getElementById("exit-note");

  const exitSubmitBtn = document.getElementById("exit-submit-btn");

  const errorMessage = document.getElementById("exit-error");

  // Protection contre les doubles validations.

  let isSubmitting = false;

  /*================================================
    5. GESTION DES MESSAGES D'ERREUR
  ================================================*/

  function showError(message) {
    errorMessage.textContent = message;
    errorMessage.hidden = false;
  }

  function clearError() {
    errorMessage.textContent = "";
    errorMessage.hidden = true;
  }

  /*================================================
    6. SÉLECTION DES UNITÉS
  ================================================*/

  // Utiliser le composant commun de sélection.
  //
  // Toute la gestion de la recherche, des cases
  // à cocher et du récapitulatif est déléguée
  // à unitSelectionDrawer.js.

  const selector = createUnitSelector({
    units: availableUnits,

    selectedUnitIds,

    title: "Unités concernées",

    onChange: () => {
      clearError();
      updateSubmitButton();
    },
  });

  selectorContainer.appendChild(selector.container);

  /**
   * Empêche la validation d'une sortie vide.
   */

  function updateSubmitButton() {
    exitSubmitBtn.disabled =
      isSubmitting || selector.getSelectedUnitIds().length === 0;
  }

  /*================================================
    7. GESTION DE LA DATE
  ================================================*/

  // Conserver la dernière date renseignée
  // pour pouvoir la restaurer si l'utilisateur
  // décoche la case "Date inconnue".

  let previousDate = exitDate.value;

  exitDateUnknown.addEventListener("change", () => {
    if (exitDateUnknown.checked) {
      previousDate = exitDate.value;

      exitDate.value = "";
      exitDate.disabled = true;
      exitDate.required = false;
    } else {
      exitDate.disabled = false;
      exitDate.required = true;

      exitDate.value = previousDate || today;
    }

    clearError();
  });

  /*================================================
    8. GESTION DU TYPE DE SORTIE
  ================================================*/

  /**
   * Retourne le type de sortie sélectionné.
   */

  function getExitType() {
    return exitForm.querySelector('input[name="exit-type"]:checked').value;
  }

  /**
   * Actualise les champs financiers disponibles
   * en fonction du type de sortie.
   *
   * Vente :
   * - Prix global obligatoire
   * - Frais annexes facultatifs
   *
   * Don :
   * - Aucun prix de vente
   * - Frais annexes facultatifs
   *
   * Perte :
   * - Aucune information financière
   */

  function updateExitFinancialFields() {
    const type = getExitType();

    const isSale = type === "sale";
    const isLoss = type === "loss";

    // Masquer toutes les informations financières
    // lorsqu'il s'agit d'une perte.

    exitFinancialFields.hidden = isLoss;

    // Le prix de vente n'est disponible
    // que pour une vente.

    exitPriceField.hidden = !isSale;

    exitPrice.disabled = !isSale;
    exitPrice.required = isSale;

    // Les frais annexes sont disponibles
    // pour les ventes et les dons.

    exitCosts.disabled = isLoss;

    // Les valeurs saisies sont conservées
    // lors des changements temporaires de type.
    //
    // Seules les valeurs compatibles avec
    // le type final seront enregistrées.

    updateExitTotal();
  }

  /*================================================
    9. RÉCAPITULATIF FINANCIER
  ================================================*/

  /**
   * Actualise le bilan financier de la sortie.
   *
   * Le calcul est effectué par transactions.js.
   *
   * Pendant la saisie, le récapitulatif peut
   * rester incomplet si le prix ou les frais
   * ne sont pas encore valides.
   */

  function updateExitTotal() {
    const type = getExitType();

    try {
      const totals = calculateTransactionTotals({
        type,

        subtotal: type === "sale" ? exitPrice.value : null,

        additionalCosts: type !== "loss" ? exitCosts.value : null,
      });

      exitTotal.textContent = formatCurrency(totals.total, { showSign: true });
    } catch {
      // Une saisie temporairement incomplète
      // ne doit pas provoquer d'erreur visible
      // à chaque frappe.
      //
      // La validation définitive interviendra
      // lors de l'enregistrement.

      exitTotal.textContent = "—";
    }
  }

  /*================================================
    10. COLLECTE DES DONNÉES
  ================================================*/

  /**
   * Construit la transaction à partir du formulaire.
   *
   * Les montants définitifs, leur normalisation
   * et leur validation sont pris en charge
   * par le moteur métier.
   */

  function collectExitTransaction() {
    const type = getExitType();

    return {
      id: crypto.randomUUID(),

      type,

      date: exitDateUnknown.checked ? null : exitDate.value,

      createdAt: new Date().toISOString(),

      unitIds: selector.getSelectedUnitIds(),

      subtotal: type === "sale" ? exitPrice.value : null,

      additionalCosts: type !== "loss" ? exitCosts.value : null,

      note: exitNote.value.trim(),
    };
  }

  /*================================================
    11. VALIDATION DU FORMULAIRE
  ================================================*/

  exitForm.addEventListener("submit", (event) => {
    event.preventDefault();

    if (isSubmitting) {
      return;
    }

    clearError();

    if (!exitForm.reportValidity()) {
      return;
    }

    isSubmitting = true;

    updateSubmitButton();

    selector.setDisabled(true);

    try {
      /*----------------------------------------
          A. COLLECTE DE LA TRANSACTION
        ----------------------------------------*/

      const transaction = collectExitTransaction();

      /*----------------------------------------
          B. PRÉPARATION DU PLAN
        ----------------------------------------*/

      // Le moteur métier vérifie notamment :
      //
      // - La présence d'au moins une unité
      // - L'existence des unités sélectionnées
      // - Leur statut de possession
      // - L'absence de sortie concurrente
      // - La cohérence chronologique
      // - La validité des montants financiers

      const plan = prepareTransactionChange(null, transaction, state);

      /*----------------------------------------
          C. APPLICATION DU PLAN
        ----------------------------------------*/

      // Comme pour un nouvel achat,
      // le bouton d'enregistrement constitue
      // la confirmation utilisateur.
      //
      // Aucune modale supplémentaire
      // n'est nécessaire pour une création.

      const applied = applyTransactionChange(
        plan,
        {
          confirmed: true,
          answers: {},
        },
        state,
      );

      if (!applied) {
        return;
      }
    } catch (error) {
      // En cas d'erreur, conserver le formulaire
      // et l'intégralité des informations saisies.

      showError(error.message || "Impossible d'enregistrer la sortie.");

      return;
    } finally {
      isSubmitting = false;

      selector.setDisabled(false);

      updateSubmitButton();
    }

    /*------------------------------------------
        D. SAUVEGARDE ET ACTUALISATION DES VUES
      ------------------------------------------*/

    // La transaction a été appliquée avec succès.
    //
    // Fermer le drawer avant le rendu afin
    // d'éviter une nouvelle validation accidentelle.

    closeDrawer();

    saveState();

    renderTransactions();

    refreshCollection();
  });

  /*================================================
    12. ÉVÉNEMENTS DU FORMULAIRE
  ================================================*/

  exitTypeInputs.forEach((input) => {
    input.addEventListener("change", () => {
      clearError();

      updateExitFinancialFields();
    });
  });

  exitPrice.addEventListener("input", updateExitTotal);

  exitCosts.addEventListener("input", updateExitTotal);

  exitForm.addEventListener("input", clearError);

  /*================================================
    13. INITIALISATION
  ================================================*/

  updateExitFinancialFields();

  updateSubmitButton();
}
