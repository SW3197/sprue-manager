/*==================================================
  MODULE : exitCard.js

  RESPONSABILITÉS :
  - Construire une carte de transaction de sortie
  - Afficher les unités concernées
  - Afficher les informations financières
  - Permettre la modification du type de sortie
  - Permettre la modification de la date
  - Permettre la modification des unités
  - Permettre la modification des prix et frais
  - Permettre la modification de la note
  - Demander la confirmation des conséquences
  - Enregistrer les modifications validées

  TYPES DE SORTIE :
  - Vente
  - Don
  - Perte

  IMPORTANT :
  Ce module ne modifie jamais directement
  les données du state.

  Les modifications sont effectuées dans
  un brouillon puis transmises à transactions.js.
==================================================*/

/*==================================================
  1. IMPORTS
==================================================*/

import { state } from "../state.js";

import { saveState } from "../storage.js";

import { createExpandableCard } from "../ui/cards.js";

import { setupEditMode } from "../ui/editMode.js";

import { requestConfirmation } from "../ui/confirmation.js";

import { openUnitSelectionDrawer } from "./unitSelectionDrawer.js";

import { renderTransactions } from "./transactionsView.js";

import { refreshCollection } from "../app.js";

import { gameLabels } from "../utils/games.js";

import { formatCurrency } from "../utils/currency.js";

import { formatDate, getTodayDate } from "../utils/dates.js";

import {
  EXIT_TRANSACTION_TYPES,
  TRANSACTION_TYPE_LABELS,
  calculateTransactionTotals,
  prepareTransactionChange,
  getTransactionConfirmationOptions,
  applyTransactionChange,
} from "../modules/transactions.js";

/*==================================================
  2. CONSTANTES D'AFFICHAGE
==================================================*/

const EXIT_TYPE_ICONS = {
  sale: "💰",
  donation: "🎁",
  loss: "📦",
};

/*==================================================
  3. FONCTIONS UTILITAIRES INTERNES
==================================================*/

/**
 * Construit un élément HTML avec ses classes
 * et son éventuel contenu textuel.
 */

function createElement(tag, className = "", text = "") {
  const element = document.createElement(tag);

  if (className) {
    element.className = className;
  }

  element.textContent = text;

  return element;
}

/**
 * Retourne le nom complet d'une unité.
 */

function getUnitName(unit) {
  return [unit.name, unit.nameSuffix].filter(Boolean).join(" ");
}

/**
 * Construit le libellé du nombre de figurines.
 */

function getMiniatureLabel(count) {
  return `${count} figurine${count > 1 ? "s" : ""}`;
}

/**
 * Construit une ligne d'information financière.
 */

function createFinancialRow(label, amount, { showSign = false } = {}) {
  const row = createElement("div", "transaction-additional-costs");

  const labelElement = createElement("span", "", label);

  const amountElement = createElement(
    "strong",
    "",
    formatCurrency(amount, { showSign }),
  );

  row.append(labelElement, amountElement);

  return row;
}

/*==================================================
  4. CONSTRUCTION DE LA CARTE
==================================================*/

/**
 * Construit une carte de transaction de sortie.
 *
 * @param {Object} transaction
 * Transaction originale issue du state.
 *
 * @returns {HTMLElement}
 * Carte prête à être insérée dans la vue.
 */

export function createExitCard(transaction) {
  /*----------------------------------------------
    A. DONNÉES DE RÉFÉRENCE
  ----------------------------------------------*/

  const original = structuredClone(transaction);

  const originalUnitIds = new Set(original.unitIds);

  // Conserver les valeurs financières lors
  // des changements temporaires de type.
  //
  // Ces valeurs ne sont jamais enregistrées
  // directement dans le state.

  let previousPrice = original.subtotal ?? "";

  let previousCosts = original.additionalCosts ?? "";

  let previousDate = original.date || getTodayDate();

  let wasEditing = false;

  let isDeleting = false;

  /*----------------------------------------------
    B. STRUCTURE DE LA CARTE
  ----------------------------------------------*/

  const summary = createElement("summary", "transaction-summary");

  const typeElement = createElement("span", "transaction-type");

  const dateElement = createElement("span", "transaction-date");

  const amountElement = createElement("span", "transaction-amount");

  summary.append(typeElement, dateElement, amountElement);

  const content = createElement("div", "transaction-content");

  const card = createExpandableCard({
    summary,
    content,

    className: `transaction-card transaction-${original.type}`,
  });

  /*----------------------------------------------
    C. ZONES DU CONTENU
  ----------------------------------------------*/

  const fieldsContainer = createElement("div", "transaction-edit-fields");

  const unitsContainer = createElement("div", "transaction-units");

  const financialContainer = createElement(
    "div",
    "transaction-financial-details",
  );

  const noteContainer = createElement("div", "transaction-note-container");

  const errorMessage = createElement("p", "transaction-error");

  errorMessage.hidden = true;

  errorMessage.setAttribute("role", "alert");

  const actions = createElement("div", "transaction-actions");

  content.append(
    fieldsContainer,
    unitsContainer,
    financialContainer,
    noteContainer,
    errorMessage,
    actions,
  );

  /*================================================
    5. GESTION DES ERREURS
  ================================================*/

  function showError(error) {
    errorMessage.textContent = error.message || String(error);

    errorMessage.hidden = false;
  }

  function clearError() {
    errorMessage.textContent = "";

    errorMessage.hidden = true;
  }

  /*================================================
    6. ACTUALISATION DU RÉSUMÉ DE LA CARTE
  ================================================*/

  /**
   * Actualise le type, la date, la couleur
   * et le montant de la carte.
   *
   * En mode édition, ces informations
   * correspondent au brouillon.
   */

  function updateSummary(data) {
    const typeLabel = TRANSACTION_TYPE_LABELS[data.type];

    const typeIcon = EXIT_TYPE_ICONS[data.type] ?? "";

    typeElement.textContent = `${typeIcon} ${typeLabel}`.trim();

    dateElement.textContent = formatDate(data.date);

    // Retirer les anciennes classes de type
    // avant d'appliquer celle du type actuel.

    EXIT_TRANSACTION_TYPES.forEach((type) => {
      card.classList.remove(`transaction-${type}`);
    });

    card.classList.add(`transaction-${data.type}`);

    try {
      const totals = calculateTransactionTotals(data);

      amountElement.textContent = formatCurrency(totals.total, {
        showSign: true,
      });
    } catch {
      // Une saisie financière temporairement
      // incomplète ne doit pas bloquer le rendu.

      amountElement.textContent = "—";
    }
  }

  /*================================================
    7. MODIFICATION DU TYPE DE SORTIE
  ================================================*/

  /**
   * Modifie le type de sortie dans le brouillon.
   *
   * Les données incompatibles avec le nouveau
   * type sont neutralisées.
   *
   * Les anciennes saisies restent mémorisées
   * temporairement pour permettre un retour
   * au type précédent pendant l'édition.
   */

  function changeExitType(newType, controller) {
    if (!EXIT_TRANSACTION_TYPES.includes(newType)) {
      return;
    }

    controller.updateDraft((draft) => {
      if (draft.type === newType) {
        return;
      }

      // Mémoriser les informations financières
      // disponibles avant le changement.

      if (draft.type === "sale") {
        previousPrice = draft.subtotal ?? "";
      }

      if (draft.type !== "loss") {
        previousCosts = draft.additionalCosts ?? "";
      }

      draft.type = newType;

      /*------------------------------------------
        A. VENTE
      ------------------------------------------*/

      if (newType === "sale") {
        draft.subtotal = previousPrice;

        draft.additionalCosts = previousCosts;
      }

      /*------------------------------------------
        B. DON
      ------------------------------------------*/

      if (newType === "donation") {
        draft.subtotal = null;

        draft.additionalCosts = previousCosts;
      }

      /*------------------------------------------
        C. PERTE
      ------------------------------------------*/

      if (newType === "loss") {
        draft.subtotal = null;

        draft.additionalCosts = null;
      }

      // Le total sera recalculé par le moteur
      // métier lors de la validation définitive.
    });
  }

  /*================================================
    8. CHAMPS DE MODIFICATION DU TYPE ET DE LA DATE
  ================================================*/

  function renderEditFields(data, isEditing, controller) {
    fieldsContainer.replaceChildren();

    fieldsContainer.hidden = !isEditing;

    if (!isEditing) {
      return;
    }

    /*--------------------------------------------
      A. TYPE DE SORTIE
    --------------------------------------------*/

    const typeLabel = document.createElement("label");

    typeLabel.textContent = "Type de sortie";

    const typeSelect = document.createElement("select");

    typeSelect.required = true;

    EXIT_TRANSACTION_TYPES.forEach((type) => {
      const option = document.createElement("option");

      option.value = type;

      option.textContent = TRANSACTION_TYPE_LABELS[type];

      typeSelect.appendChild(option);
    });

    // Préremplir le type après la création
    // de toutes les options.

    typeSelect.value = data.type;

    typeSelect.addEventListener("change", () => {
      changeExitType(typeSelect.value, controller);
    });

    typeLabel.appendChild(typeSelect);

    /*--------------------------------------------
      B. DATE DE SORTIE
    --------------------------------------------*/

    const dateLabel = document.createElement("label");

    dateLabel.textContent = "Date de sortie";

    const dateInput = document.createElement("input");

    dateInput.type = "date";

    dateInput.value = data.date ?? "";

    dateInput.disabled = data.date === null || data.date === undefined;

    dateInput.required = !dateInput.disabled;

    dateLabel.appendChild(dateInput);

    /*--------------------------------------------
      C. DATE INCONNUE
    --------------------------------------------*/

    const unknownLabel = document.createElement("label");

    const unknownCheckbox = document.createElement("input");

    unknownCheckbox.type = "checkbox";

    unknownCheckbox.checked = dateInput.disabled;

    unknownLabel.append(unknownCheckbox, " Date inconnue");

    /*--------------------------------------------
      D. MODIFICATION DE LA DATE
    --------------------------------------------*/

    dateInput.addEventListener("input", () => {
      const changed = controller.updateDraft(
        (draft) => {
          draft.date = dateInput.value;

          if (dateInput.value) {
            previousDate = dateInput.value;
          }
        },
        { refresh: false },
      );

      if (changed) {
        clearError();

        updateSummary(controller.getDraft());
      }
    });

    /*--------------------------------------------
      E. BASCULE DATE CONNUE / INCONNUE
    --------------------------------------------*/

    unknownCheckbox.addEventListener("change", () => {
      const changed = controller.updateDraft(
        (draft) => {
          if (unknownCheckbox.checked) {
            previousDate = dateInput.value || previousDate;

            draft.date = null;

            dateInput.value = "";
            dateInput.disabled = true;
            dateInput.required = false;
          } else {
            draft.date = previousDate || getTodayDate();

            dateInput.value = draft.date;

            dateInput.disabled = false;
            dateInput.required = true;
          }
        },
        { refresh: false },
      );

      if (changed) {
        clearError();

        updateSummary(controller.getDraft());
      }
    });

    fieldsContainer.append(typeLabel, dateLabel, unknownLabel);
  }

  /*================================================
    9. UNITÉS DISPONIBLES POUR LA MODIFICATION
  ================================================*/

  /**
   * Retourne les unités pouvant être sélectionnées
   * lors de la modification de cette sortie.
   *
   * Deux catégories sont autorisées :
   *
   * - Les unités actuellement possédées
   * - Les unités de la transaction originale
   *
   * Les unités appartenant à une autre sortie
   * ne sont pas proposées.
   */

  function getAvailableUnits() {
    return state.units.filter(
      (unit) =>
        unit.ownershipStatus === "owned" || originalUnitIds.has(unit.id),
    );
  }

  /*================================================
    10. MODIFICATION DE LA SÉLECTION
  ================================================*/

  /**
   * Ouvre le drawer commun de sélection.
   *
   * Le drawer reçoit les unités disponibles
   * et la sélection actuelle du brouillon.
   *
   * Sa validation ne modifie pas le state.
   */

  function editUnitSelection(controller) {
    if (!controller.isEditing() || controller.isSaving()) {
      return;
    }

    clearError();

    const draft = controller.getDraft();

    try {
      openUnitSelectionDrawer({
        units: getAvailableUnits(),

        selectedUnitIds: [...draft.unitIds],

        title: "Modifier les unités concernées",

        confirmLabel: "Valider la sélection",

        // Une sélection vide est autorisée.
        //
        // Elle entraînera une proposition
        // de suppression de la transaction
        // lors de l'enregistrement.

        allowEmpty: true,

        onConfirm: (unitIds) => {
          if (!card.isConnected) {
            return false;
          }

          return controller.updateDraft((currentDraft) => {
            currentDraft.unitIds = [...unitIds];
          });
        },
      });
    } catch (error) {
      showError(error);
    }
  }

  /*================================================
    11. RETRAIT DIRECT D'UNE UNITÉ
  ================================================*/

  /**
   * Retire une unité de la transaction en édition.
   *
   * L'unité ne réintégrera la collection possédée
   * qu'après validation définitive.
   */

  function removeUnitFromDraft(unitId, controller) {
    controller.updateDraft((draft) => {
      draft.unitIds = draft.unitIds.filter((id) => id !== unitId);
    });
  }

  /*================================================
    12. AFFICHAGE D'UNE UNITÉ
  ================================================*/

  function createUnitRow(unit, isEditing, controller) {
    const row = createElement("div", "transaction-unit");

    const info = createElement("div", "transaction-unit-info");

    const name = createElement("strong", "", getUnitName(unit));

    const details = [gameLabels[unit.game] ?? unit.game, unit.faction]
      .filter(Boolean)
      .join(" — ");

    info.appendChild(name);

    if (details) {
      info.appendChild(createElement("span", "", details));
    }

    const unitActions = createElement("div", "transaction-item-actions");

    const miniatureCount = createElement(
      "span",
      "transaction-unit-count",
      getMiniatureLabel(unit.miniatureCount),
    );

    unitActions.appendChild(miniatureCount);

    /*--------------------------------------------
      A. UNITÉ NOUVELLEMENT SÉLECTIONNÉE
    --------------------------------------------*/

    if (isEditing && !originalUnitIds.has(unit.id)) {
      info.appendChild(
        createElement(
          "span",
          "transaction-pending-unit",
          "Nouvelle unité concernée",
        ),
      );
    }

    /*--------------------------------------------
      B. BOUTON DE RETRAIT
    --------------------------------------------*/

    if (isEditing) {
      const removeButton = createElement(
        "button",
        "transaction-remove-item-btn",
        "×",
      );

      removeButton.type = "button";

      removeButton.title = `Retirer ${getUnitName(unit)} de la sortie`;

      removeButton.setAttribute("aria-label", removeButton.title);

      removeButton.addEventListener("click", () => {
        removeUnitFromDraft(unit.id, controller);
      });

      unitActions.appendChild(removeButton);
    }

    row.append(info, unitActions);

    return row;
  }

  /*================================================
    13. AFFICHAGE DES UNITÉS CONCERNÉES
  ================================================*/

  function renderUnits(data, isEditing, controller) {
    unitsContainer.replaceChildren();

    unitsContainer.appendChild(createElement("h3", "", "Unités concernées"));

    // Retrouver les unités à partir de leurs
    // identifiants, indépendamment de leur statut.

    const units = data.unitIds
      .map((unitId) => state.units.find((unit) => unit.id === unitId))
      .filter(Boolean);

    /*--------------------------------------------
      A. LISTE DES UNITÉS
    --------------------------------------------*/

    units.forEach((unit) => {
      unitsContainer.appendChild(createUnitRow(unit, isEditing, controller));
    });

    /*--------------------------------------------
      B. RÉCAPITULATIF
    --------------------------------------------*/

    const miniatureCount = units.reduce(
      (total, unit) => total + (Number(unit.miniatureCount) || 0),

      0,
    );

    const counters = createElement(
      "p",
      "transaction-unit-counters",

      `${units.length} unité` +
        `${units.length > 1 ? "s" : ""}` +
        ` — ${getMiniatureLabel(miniatureCount)}`,
    );

    unitsContainer.appendChild(counters);

    /*--------------------------------------------
      C. DÉTECTION DES UNITÉS MANQUANTES
    --------------------------------------------*/

    if (units.length !== data.unitIds.length) {
      unitsContainer.appendChild(
        createElement(
          "p",
          "transaction-error",
          "Certaines unités référencées par cette " +
            "transaction sont introuvables.",
        ),
      );
    }

    /*--------------------------------------------
      D. TRANSACTION VIDE
    --------------------------------------------*/

    if (data.unitIds.length === 0) {
      unitsContainer.appendChild(
        createElement(
          "p",
          "transaction-empty-message",
          "Aucune unité restante. Enregistrer cette " +
            "modification proposera la suppression " +
            "de la transaction.",
        ),
      );
    }

    /*--------------------------------------------
      E. MODIFICATION DE LA SÉLECTION
    --------------------------------------------*/

    if (isEditing) {
      const editSelectionButton = createElement(
        "button",
        "transaction-add-item-btn",
        "Modifier la sélection",
      );

      editSelectionButton.type = "button";

      editSelectionButton.addEventListener("click", () => {
        editUnitSelection(controller);
      });

      unitsContainer.appendChild(editSelectionButton);
    }
  }

  /*================================================
    14. AFFICHAGE FINANCIER EN CONSULTATION
  ================================================*/

  function renderReadOnlyFinancialDetails(data) {
    // Une perte ne génère aucun flux financier.

    if (data.type === "loss") {
      return;
    }

    let totals;

    try {
      totals = calculateTransactionTotals(data);
    } catch (error) {
      financialContainer.appendChild(
        createElement(
          "p",
          "transaction-error",
          "Les informations financières " + "de cette sortie sont invalides.",
        ),
      );

      return;
    }

    /*--------------------------------------------
      A. PRIX DE VENTE
    --------------------------------------------*/

    if (data.type === "sale") {
      financialContainer.appendChild(
        createFinancialRow("Prix de vente global", totals.subtotal),
      );
    }

    /*--------------------------------------------
      B. FRAIS ANNEXES
    --------------------------------------------*/

    if (totals.additionalCosts !== null) {
      financialContainer.appendChild(
        createFinancialRow("Frais annexes", totals.additionalCosts),
      );
    }

    /*--------------------------------------------
      C. BILAN FINANCIER
    --------------------------------------------*/

    if (totals.total !== null) {
      const totalRow = createFinancialRow("Bilan financier", totals.total, {
        showSign: true,
      });

      totalRow.classList.add("transaction-total-row");

      financialContainer.appendChild(totalRow);
    }
  }

  /*================================================
    15. AFFICHAGE FINANCIER EN ÉDITION
  ================================================*/

  function renderEditableFinancialDetails(data, controller) {
    // Aucun champ financier pour une perte.

    if (data.type === "loss") {
      return;
    }

    const fields = createElement("div", "transaction-edit-fields");

    const totalRow = createFinancialRow("Bilan financier", null, {
      showSign: true,
    });

    totalRow.classList.add("transaction-total-row");

    const totalAmount = totalRow.querySelector("strong");

    /*--------------------------------------------
      A. ACTUALISATION DU BILAN FINANCIER
    --------------------------------------------*/

    function updateFinancialTotal() {
      const draft = controller.getDraft();

      if (!draft) {
        return;
      }

      try {
        const totals = calculateTransactionTotals(draft);

        totalAmount.textContent = formatCurrency(totals.total, {
          showSign: true,
        });
      } catch {
        totalAmount.textContent = "—";
      }

      updateSummary(draft);
    }

    /*--------------------------------------------
      B. PRIX DE VENTE GLOBAL
    --------------------------------------------*/

    if (data.type === "sale") {
      const priceLabel = document.createElement("label");

      priceLabel.textContent = "Prix de vente global (€)";

      const priceInput = document.createElement("input");

      priceInput.type = "number";

      priceInput.min = "0";
      priceInput.step = "0.01";

      priceInput.required = true;

      // L'opérateur ?? permet de conserver
      // un montant explicitement égal à zéro.

      priceInput.value = data.subtotal ?? "";

      priceInput.addEventListener("input", () => {
        const changed = controller.updateDraft(
          (draft) => {
            draft.subtotal = priceInput.value;

            previousPrice = priceInput.value;
          },
          { refresh: false },
        );

        if (changed) {
          clearError();

          updateFinancialTotal();
        }
      });

      priceLabel.appendChild(priceInput);

      fields.appendChild(priceLabel);
    }

    /*--------------------------------------------
      C. FRAIS ANNEXES
    --------------------------------------------*/

    const costsLabel = document.createElement("label");

    costsLabel.textContent = "Frais annexes (€)";

    const costsInput = document.createElement("input");

    costsInput.type = "number";

    costsInput.min = "0";
    costsInput.step = "0.01";

    costsInput.placeholder = "Facultatif";

    costsInput.value = data.additionalCosts ?? "";

    costsInput.addEventListener("input", () => {
      const changed = controller.updateDraft(
        (draft) => {
          draft.additionalCosts =
            costsInput.value === "" ? null : costsInput.value;

          previousCosts = costsInput.value;
        },
        { refresh: false },
      );

      if (changed) {
        clearError();

        updateFinancialTotal();
      }
    });

    costsLabel.appendChild(costsInput);

    fields.appendChild(costsLabel);

    /*--------------------------------------------
      D. ASSEMBLAGE ET INITIALISATION
    --------------------------------------------*/

    financialContainer.append(fields, totalRow);

    updateFinancialTotal();
  }

  /*================================================
    16. AFFICHAGE DES INFORMATIONS FINANCIÈRES
  ================================================*/

  function renderFinancialDetails(data, isEditing, controller) {
    financialContainer.replaceChildren();

    if (isEditing) {
      renderEditableFinancialDetails(data, controller);
    } else {
      renderReadOnlyFinancialDetails(data);
    }
  }

  /*================================================
    17. AFFICHAGE ET MODIFICATION DE LA NOTE
  ================================================*/

  function renderNote(data, isEditing, controller) {
    noteContainer.replaceChildren();

    if (isEditing) {
      const label = document.createElement("label");

      label.textContent = "Note (facultative)";

      const textarea = document.createElement("textarea");

      textarea.rows = 3;

      textarea.value = data.note ?? "";

      textarea.addEventListener("input", () => {
        const changed = controller.updateDraft(
          (draft) => {
            draft.note = textarea.value;
          },
          { refresh: false },
        );

        if (changed) {
          clearError();
        }
      });

      label.appendChild(textarea);

      noteContainer.appendChild(label);
    } else if (data.note) {
      noteContainer.append(
        createElement("h3", "", "Note"),

        createElement("p", "transaction-note", data.note),
      );
    }
  }

  /*================================================
    18. APPLICATION D'UNE MODIFICATION
  ================================================*/

  /**
   * Prépare une modification ou une suppression.
   *
   * Demande une confirmation lorsque nécessaire,
   * puis applique les changements validés.
   */

  async function commitChange(originalData, draft) {
    /*--------------------------------------------
      A. PRÉPARATION DU PLAN
    --------------------------------------------*/

    const plan = prepareTransactionChange(originalData, draft, state);

    let decision = {
      confirmed: true,
      answers: {},
    };

    /*--------------------------------------------
      B. CONFIRMATION DES CONSÉQUENCES
    --------------------------------------------*/

    if (plan.requiresConfirmation) {
      decision = await requestConfirmation(
        getTransactionConfirmationOptions(plan),
      );
    }

    if (!decision.confirmed) {
      return false;
    }

    /*--------------------------------------------
      C. APPLICATION DU PLAN
    --------------------------------------------*/

    const applied = applyTransactionChange(plan, decision, state);

    if (!applied) {
      return false;
    }

    /*--------------------------------------------
      D. SAUVEGARDE ET RENDU
    --------------------------------------------*/

    saveState();

    refreshCollection();

    renderTransactions();

    return true;
  }

  /*================================================
    19. BOUTON DE SUPPRESSION DE LA SORTIE
  ================================================*/

  const deleteButton = createElement("button", "transaction-delete-btn", "🗑");

  deleteButton.type = "button";

  deleteButton.title = "Supprimer la transaction";

  deleteButton.setAttribute("aria-label", "Supprimer la transaction");

  /*================================================
    20. CONFIGURATION DU MODE ÉDITION
  ================================================*/

  const controller = setupEditMode({
    card,

    data: original,

    /*--------------------------------------------
      A. AFFICHAGE DE LA CARTE
    --------------------------------------------*/

    onRender: ({ data, isEditing, controller }) => {
      clearError();

      // Réinitialiser les valeurs temporaires
      // lors de chaque entrée en mode édition.

      if (isEditing && !wasEditing) {
        previousPrice = data.subtotal ?? "";

        previousCosts = data.additionalCosts ?? "";

        previousDate = data.date || getTodayDate();
      }

      wasEditing = isEditing;

      updateSummary(data);

      renderEditFields(data, isEditing, controller);

      renderUnits(data, isEditing, controller);

      renderFinancialDetails(data, isEditing, controller);

      renderNote(data, isEditing, controller);

      // La suppression intégrale est disponible
      // uniquement en mode consultation.

      deleteButton.hidden = isEditing;

      controller.editButton.classList.add("transaction-edit-btn");

      controller.cancelButton.classList.add("transaction-cancel-btn");

      actions.replaceChildren(
        controller.editButton,
        controller.cancelButton,
        deleteButton,
      );
    },

    /*--------------------------------------------
      B. ENREGISTREMENT DU BROUILLON
    --------------------------------------------*/

    onSave: async ({ original, draft }) => {
      clearError();

      // Une transaction vide sera proposée
      // à la suppression.
      //
      // Dans ce cas, il n'est pas nécessaire
      // de valider les autres champs.

      if (draft.unitIds.length > 0) {
        const fields = content.querySelectorAll("input, select, textarea");

        for (const field of fields) {
          if (!field.reportValidity()) {
            return false;
          }
        }
      }

      // Verrouiller les interactions pendant
      // l'éventuelle confirmation asynchrone.

      const controls = Array.from(
        content.querySelectorAll("input, select, textarea, button"),
      ).filter((element) => !element.disabled);

      controls.forEach((element) => {
        element.disabled = true;
      });

      try {
        return await commitChange(original, draft);
      } finally {
        controls.forEach((element) => {
          element.disabled = false;
        });
      }
    },

    /*--------------------------------------------
      C. ERREUR D'ENREGISTREMENT
    --------------------------------------------*/

    onError: (error) => {
      showError(error);
    },
  });

  /*================================================
    21. SUPPRESSION INTÉGRALE DE LA SORTIE
  ================================================*/

  deleteButton.addEventListener("click", async () => {
    if (isDeleting || controller.isEditing() || controller.isSaving()) {
      return;
    }

    clearError();

    isDeleting = true;

    deleteButton.disabled = true;

    controller.editButton.disabled = true;

    try {
      // Un brouillon null représente
      // une demande de suppression intégrale.
      //
      // Le moteur métier préparera notamment
      // la réintégration des unités concernées
      // dans la collection possédée.

      await commitChange(original, null);
    } catch (error) {
      showError(error);
    } finally {
      isDeleting = false;

      deleteButton.disabled = false;

      controller.editButton.disabled = false;
    }
  });

  /*================================================
    22. RETOUR DE LA CARTE
  ================================================*/

  return card;
}
