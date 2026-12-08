/*==================================================
  MODULE : purchaseCard.js

  RESPONSABILITÉS :
  - Construire une carte de transaction d'achat
  - Afficher les articles et unités associés
  - Permettre la modification des prix
  - Permettre la modification du statut cadeau
  - Permettre la modification de la date
  - Permettre la modification des frais et notes
  - Ajouter et retirer des articles du brouillon
  - Identifier les unités à supprimer
  - Demander la confirmation des conséquences
  - Enregistrer les modifications validées

  IMPORTANT :
  Les modifications effectuées en mode édition
  concernent uniquement le brouillon.

  Les règles métier et les modifications du state
  sont déléguées à transactions.js.
==================================================*/

/*==================================================
  1. IMPORTS
==================================================*/

import { state } from "../state.js";

import { saveState } from "../storage.js";

import { createExpandableCard } from "../ui/cards.js";

import { setupEditMode } from "../ui/editMode.js";

import { requestConfirmation } from "../ui/confirmation.js";

import { openPurchaseDrawer } from "./purchaseDrawer.js";

import { renderTransactions } from "./transactionsView.js";

import { renderWishlist } from "./wishlistView.js";

import { refreshCollection } from "../app.js";

import { gameLabels } from "../utils/games.js";

import { formatCurrency } from "../utils/currency.js";

import { formatDate, getTodayDate } from "../utils/dates.js";

import {
  calculatePurchaseItemTotal,
  calculateTransactionTotals,
  prepareTransactionChange,
  getTransactionConfirmationOptions,
  applyTransactionChange,
} from "../modules/transactions.js";

/*==================================================
  2. FONCTIONS UTILITAIRES INTERNES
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
 * Construit une signature permettant de comparer
 * une unité réelle et une unité issue d'un article.
 *
 * Cette signature doit rester cohérente avec
 * celle utilisée dans transactions.js.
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
 * Construit un bouton de retrait.
 *
 * Ce bouton modifie uniquement le brouillon.
 */

function createRemoveButton(label, onClick) {
  const button = createElement("button", "transaction-remove-item-btn", "×");

  button.type = "button";
  button.title = label;

  button.setAttribute("aria-label", label);

  button.addEventListener("click", onClick);

  return button;
}

/**
 * Construit une ligne d'information financière.
 */

function createFinancialRow(label, amount) {
  const row = createElement("div", "transaction-additional-costs");

  const labelElement = createElement("span", "", label);

  const amountElement = createElement("strong", "", formatCurrency(amount));

  row.append(labelElement, amountElement);

  return row;
}

/*==================================================
  3. CONSTRUCTION DE LA CARTE
==================================================*/

/**
 * Construit une carte de transaction d'achat.
 *
 * @param {Object} transaction
 * Transaction originale issue du state.
 *
 * @returns {HTMLElement}
 * Carte prête à être insérée dans la vue.
 */

export function createPurchaseCard(transaction) {
  /*----------------------------------------------
    A. DONNÉES DE RÉFÉRENCE
  ----------------------------------------------*/

  const original = structuredClone(transaction);

  // Identifiants des unités explicitement retirées
  // pendant l'édition.
  //
  // Cet ensemble n'est jamais enregistré.

  const removedUnitIds = new Set();

  // Prix temporairement mémorisés lorsque
  // l'utilisateur coche la case "Cadeau".

  const previousPrices = new Map();

  // Association temporaire des unités réelles
  // aux lignes de composition des coffrets.

  const boxUnitMappings = new Map();

  let previousDate = original.date || getTodayDate();

  let wasEditing = false;

  let isDeleting = false;

  /*----------------------------------------------
    B. STRUCTURE DE LA CARTE
  ----------------------------------------------*/

  const summary = createElement("summary", "transaction-summary");

  const typeElement = createElement("span", "transaction-type", "🛒 Achat");

  const dateElement = createElement("span", "transaction-date");

  const amountElement = createElement("span", "transaction-amount");

  summary.append(typeElement, dateElement, amountElement);

  const content = createElement("div", "transaction-content");

  const card = createExpandableCard({
    summary,
    content,

    className: "transaction-card transaction-purchase",
  });

  /*----------------------------------------------
    C. ZONES DU CONTENU
  ----------------------------------------------*/

  const fieldsContainer = createElement("div", "transaction-edit-fields");

  const itemsContainer = createElement("div", "transaction-items");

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
    itemsContainer,
    financialContainer,
    noteContainer,
    errorMessage,
    actions,
  );

  /*================================================
    4. GESTION DES ERREURS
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
    5. RÉCUPÉRATION DES UNITÉS ASSOCIÉES
  ================================================*/

  /**
   * Retourne les unités réelles provenant
   * d'un article de cet achat.
   *
   * Les unités vendues, données ou perdues
   * sont également prises en compte.
   */

  function getOriginalItemUnits(itemId) {
    return state.units.filter(
      (unit) =>
        unit.purchaseId === original.id && unit.purchaseItemId === itemId,
    );
  }

  /**
   * Retourne les unités qui restent présentes
   * dans le brouillon.
   */

  function getRemainingItemUnits(itemId) {
    return getOriginalItemUnits(itemId).filter(
      (unit) => !removedUnitIds.has(unit.id),
    );
  }

  /*================================================
    6. ASSOCIATION DES UNITÉS AUX COFFRETS
  ================================================*/

  /**
   * Associe chaque ligne de composition d'un
   * coffret aux unités réelles correspondantes.
   *
   * Exemple :
   *
   * Coffret acheté en deux exemplaires :
   * - 1 Capitaine
   * - 1 Escouade
   *
   * Résultat :
   * - Capitaine : [id1, id3]
   * - Escouade : [id2, id4]
   *
   * Les identifiants sont conservés pendant
   * toute la durée de l'édition.
   */

  function initializeBoxMappings() {
    boxUnitMappings.clear();

    original.items
      .filter((item) => item.type === "box")
      .forEach((item) => {
        const itemUnits = getOriginalItemUnits(item.id);

        const composition = item.composition ?? [];

        const usedIds = new Set();

        const mappings = composition.map(() => []);

        let complete = true;

        // Reproduire l'ordre de création des
        // unités utilisé dans units.js :
        // exemplaire, puis ligne de composition.

        for (let copyIndex = 0; copyIndex < item.quantity; copyIndex++) {
          composition.forEach((containedUnit, compositionIndex) => {
            const signature = getUnitSignature({
              ...containedUnit,
              game: item.game,
            });

            const matchingUnit = itemUnits.find(
              (unit) =>
                !usedIds.has(unit.id) && getUnitSignature(unit) === signature,
            );

            if (!matchingUnit) {
              complete = false;

              return;
            }

            usedIds.add(matchingUnit.id);

            mappings[compositionIndex].push(matchingUnit.id);
          });
        }

        // Une incohérence entre la composition
        // et les unités réelles doit empêcher
        // une suppression ciblée ambiguë.

        if (usedIds.size !== itemUnits.length) {
          complete = false;
        }

        boxUnitMappings.set(item.id, {
          complete,
          rows: mappings,
        });
      });
  }

  /*================================================
    7. MODIFICATION D'ARTICLES ET D'UNITÉS
  ================================================*/

  /**
   * Retire intégralement un article du brouillon.
   *
   * Toutes les unités associées seront proposées
   * à la suppression lors de l'enregistrement.
   */

  function removeArticle(itemId, controller) {
    controller.updateDraft((draft) => {
      getOriginalItemUnits(itemId).forEach((unit) => {
        removedUnitIds.add(unit.id);
      });

      draft.items = draft.items.filter((item) => item.id !== itemId);

      boxUnitMappings.delete(itemId);
    });
  }

  /**
   * Retire un exemplaire précis d'une unité
   * achetée individuellement.
   *
   * L'identifiant permet de distinguer deux
   * unités portant le même nom.
   */

  function removeIndividualUnit(itemId, unitId, controller) {
    controller.updateDraft((draft) => {
      const item = draft.items.find((entry) => entry.id === itemId);

      if (!item || item.type !== "unit") {
        return;
      }

      if (unitId) {
        if (removedUnitIds.has(unitId)) {
          return;
        }

        removedUnitIds.add(unitId);
      }

      item.quantity -= 1;

      if (item.quantity <= 0) {
        draft.items = draft.items.filter((entry) => entry.id !== itemId);
      }
    });
  }

  /**
   * Retire une ligne de composition d'un coffret.
   *
   * La modification concerne tous les exemplaires
   * de cet article.
   *
   * Si la dernière ligne est retirée,
   * l'article entier est retiré du brouillon.
   */

  function removeBoxCompositionRow(itemId, compositionIndex, controller) {
    const mapping = boxUnitMappings.get(itemId);

    if (mapping && !mapping.complete) {
      showError(
        new Error(
          "La composition du coffret ne correspond pas " +
            "aux unités enregistrées. La suppression " +
            "ciblée est impossible.",
        ),
      );

      return;
    }

    controller.updateDraft((draft) => {
      const item = draft.items.find((entry) => entry.id === itemId);

      if (!item || item.type !== "box" || !item.composition[compositionIndex]) {
        return;
      }

      // Identifier précisément les unités
      // correspondantes dans tous les exemplaires.

      const affectedIds = mapping?.rows[compositionIndex] ?? [];

      affectedIds.forEach((unitId) => {
        removedUnitIds.add(unitId);
      });

      item.composition.splice(compositionIndex, 1);

      // Maintenir la correspondance avec les
      // indices de la composition du brouillon.

      if (mapping) {
        mapping.rows.splice(compositionIndex, 1);
      }

      if (item.composition.length === 0) {
        draft.items = draft.items.filter((entry) => entry.id !== itemId);

        boxUnitMappings.delete(itemId);
      }
    });
  }

  /**
   * Ajoute une ligne à la composition d'un coffret.
   *
   * La nouvelle unité sera créée pour chaque
   * exemplaire du coffret lors de l'enregistrement.
   */

  function addBoxCompositionRow(itemId, unit, controller) {
    const mapping = boxUnitMappings.get(itemId);

    if (mapping && !mapping.complete) {
      showError(new Error("La composition du coffret est incohérente."));

      return;
    }

    controller.updateDraft((draft) => {
      const item = draft.items.find((entry) => entry.id === itemId);

      if (!item || item.type !== "box") {
        return;
      }

      item.composition.push({
        name: unit.name,
        faction: unit.faction,
        miniatureCount: unit.miniatureCount,
      });

      // La nouvelle ligne ne correspond encore
      // à aucune unité réelle dans le state.

      if (mapping) {
        mapping.rows.push([]);
      }
    });
  }

  /*================================================
    8. ACTUALISATION DES MONTANTS
  ================================================*/

  /**
   * Actualise le montant de la carte repliée.
   *
   * Les montants affichés pendant l'édition
   * correspondent au brouillon.
   */

  function updateSummary(data) {
    dateElement.textContent = formatDate(data.date);

    try {
      const totals = calculateTransactionTotals(data);

      amountElement.textContent = formatCurrency(totals.total);
    } catch {
      // Une saisie financière temporairement
      // invalide ne doit pas interrompre le rendu.

      amountElement.textContent = "—";
    }
  }

  /**
   * Actualise le prix affiché pour un article.
   */

  function updateItemPrice(element, item) {
    if (item.isGift) {
      element.textContent = "Cadeau";

      return;
    }

    try {
      element.textContent = formatCurrency(calculatePurchaseItemTotal(item));
    } catch {
      element.textContent = "—";
    }
  }

  /*================================================
    9. ÉDITEUR DE PRIX D'UN ARTICLE
  ================================================*/

  /**
   * Construit les champs de modification
   * du prix unitaire et du statut cadeau.
   */

  function createPriceEditor(item, controller, onPriceChange) {
    const editor = createElement("div", "transaction-price-editor");

    const priceLabel = document.createElement("label");

    priceLabel.textContent = "Prix unitaire (€)";

    const priceInput = document.createElement("input");

    priceInput.type = "number";

    priceInput.min = "0";
    priceInput.step = "0.01";

    priceInput.required = true;

    priceInput.value = item.unitPrice ?? "";

    priceInput.disabled = Boolean(item.isGift);

    priceLabel.appendChild(priceInput);

    /*--------------------------------------------
      A. CASE CADEAU
    --------------------------------------------*/

    const giftLabel = document.createElement("label");

    giftLabel.classList.add("transaction-gift-label");

    const giftCheckbox = document.createElement("input");

    giftCheckbox.type = "checkbox";

    giftCheckbox.checked = Boolean(item.isGift);

    giftLabel.append(giftCheckbox, " Cadeau");

    /*--------------------------------------------
      B. MODIFICATION DU PRIX
    --------------------------------------------*/

    priceInput.addEventListener("input", () => {
      const changed = controller.updateDraft(
        (draft) => {
          const draftItem = draft.items.find((entry) => entry.id === item.id);

          draftItem.unitPrice = priceInput.value;
        },
        { refresh: false },
      );

      if (changed) {
        clearError();

        onPriceChange();
      }
    });

    /*--------------------------------------------
      C. MODIFICATION DU STATUT CADEAU
    --------------------------------------------*/

    giftCheckbox.addEventListener("change", () => {
      const changed = controller.updateDraft(
        (draft) => {
          const draftItem = draft.items.find((entry) => entry.id === item.id);

          if (giftCheckbox.checked) {
            previousPrices.set(item.id, draftItem.unitPrice);

            draftItem.isGift = true;
            draftItem.unitPrice = 0;
          } else {
            draftItem.isGift = false;

            draftItem.unitPrice = previousPrices.get(item.id) ?? 0;
          }

          priceInput.value = draftItem.unitPrice;

          priceInput.disabled = draftItem.isGift;
        },
        { refresh: false },
      );

      if (changed) {
        clearError();

        onPriceChange();
      }
    });

    editor.append(priceLabel, giftLabel);

    return editor;
  }

  /*================================================
    10. EN-TÊTE COMMUN DES ARTICLES
  ================================================*/

  /**
   * Construit le nom, la quantité, le prix
   * et les actions d'un article.
   */

  function createArticleHeader(
    item,
    isEditing,
    controller,
    displayName = item.name,
  ) {
    const header = createElement("div", "transaction-box-header");

    const title = createElement("div", "transaction-box-title");

    const name = createElement("strong", "", displayName);

    title.appendChild(name);

    if (item.quantity > 1) {
      title.appendChild(
        createElement("span", "transaction-box-quantity", `× ${item.quantity}`),
      );
    }

    const articleActions = createElement("div", "transaction-item-actions");

    const price = createElement("span", "transaction-unit-price");

    updateItemPrice(price, item);

    articleActions.appendChild(price);

    if (isEditing) {
      const priceEditor = createPriceEditor(item, controller, () => {
        updateItemPrice(price, item);

        updateSummary(controller.getDraft());

        renderFinancialDetails(controller.getDraft(), true, controller);
      });

      const removeButton = createRemoveButton(
        `Retirer l'article ${item.name}`,
        () => removeArticle(item.id, controller),
      );

      articleActions.append(priceEditor, removeButton);
    }

    header.append(title, articleActions);

    return header;
  }

  /*================================================
    11. AFFICHAGE D'UNE UNITÉ
  ================================================*/

  /**
   * Construit une ligne représentant une unité.
   */

  function createUnitRow(unit, onRemove = null) {
    const row = createElement("div", "transaction-unit");

    const info = createElement("div", "transaction-unit-info");

    const name = createElement("strong", "", getUnitName(unit));

    const details = createElement(
      "span",
      "",
      getMiniatureLabel(unit.miniatureCount),
    );

    info.append(name, details);

    row.appendChild(info);

    if (unit.pending) {
      info.appendChild(
        createElement("span", "transaction-pending-unit", "Nouvelle unité"),
      );
    }

    if (onRemove) {
      row.appendChild(
        createRemoveButton(`Retirer ${getUnitName(unit)}`, onRemove),
      );
    }

    return row;
  }

  /*================================================
    12. ARTICLES DE TYPE UNITÉ
  ================================================*/

  /**
   * Affiche un article acheté individuellement.
   *
   * Une unité unique est directement intégrée
   * à l'affichage de l'article.
   *
   * Si plusieurs exemplaires ont été achetés,
   * chacun est affiché avec son propre suffixe.
   */

  function renderUnitArticle(item, isEditing, controller) {
    const article = createElement(
      "div",
      "transaction-article transaction-unit-article",
    );

    const units = getRemainingItemUnits(item.id);

    const originalItem = original.items.find((entry) => entry.id === item.id);

    const metadata = [gameLabels[item.game] ?? item.game, item.faction]
      .filter(Boolean)
      .join(" — ");

    /*--------------------------------------------
    A. ARTICLE CORRESPONDANT À UNE UNITÉ UNIQUE
  --------------------------------------------*/

    if (item.quantity === 1 && units.length === 1) {
      const unit = units[0];

      // Utiliser le nom réel de l'unité,
      // en conservant son éventuel suffixe.

      article.appendChild(
        createArticleHeader(item, isEditing, controller, getUnitName(unit)),
      );

      if (metadata) {
        article.appendChild(
          createElement("p", "transaction-article-details", metadata),
        );
      }

      article.appendChild(
        createElement(
          "p",
          "transaction-article-details",
          getMiniatureLabel(unit.miniatureCount),
        ),
      );

      return article;
    }

    /*--------------------------------------------
    B. NOUVELLE UNITÉ UNIQUE DU BROUILLON
  --------------------------------------------*/

    if (
      isEditing &&
      !originalItem &&
      item.quantity === 1 &&
      units.length === 0
    ) {
      article.appendChild(createArticleHeader(item, isEditing, controller));

      if (metadata) {
        article.appendChild(
          createElement("p", "transaction-article-details", metadata),
        );
      }

      article.append(
        createElement(
          "p",
          "transaction-article-details",
          getMiniatureLabel(item.miniatureCount),
        ),

        createElement("p", "transaction-pending-unit", "Nouvelle unité"),
      );

      return article;
    }

    /*--------------------------------------------
    C. ARTICLE COMPORTANT PLUSIEURS UNITÉS
  --------------------------------------------*/

    article.appendChild(createArticleHeader(item, isEditing, controller));

    if (metadata) {
      article.appendChild(
        createElement("p", "transaction-article-details", metadata),
      );
    }

    const unitsContainer = createElement("div", "transaction-article-units");

    // Afficher individuellement les unités réelles.

    units.forEach((unit) => {
      const row = createUnitRow(
        unit,

        isEditing
          ? () => removeIndividualUnit(item.id, unit.id, controller)
          : null,
      );

      unitsContainer.appendChild(row);
    });

    /*--------------------------------------------
    D. NOUVELLES UNITÉS DU BROUILLON
  --------------------------------------------*/

    if (isEditing && !originalItem) {
      for (let index = 0; index < item.quantity; index++) {
        const pendingUnit = {
          name: item.name,
          miniatureCount: item.miniatureCount,
          pending: true,
        };

        unitsContainer.appendChild(
          createUnitRow(pendingUnit, () =>
            removeIndividualUnit(item.id, null, controller),
          ),
        );
      }

      /*--------------------------------------------
    E. CONTRÔLE DE COHÉRENCE
  --------------------------------------------*/
    } else if (units.length !== item.quantity) {
      unitsContainer.appendChild(
        createElement(
          "p",
          "transaction-error",
          "Le nombre d'unités associées ne correspond " +
            "pas à la quantité enregistrée.",
        ),
      );
    }

    article.appendChild(unitsContainer);

    return article;
  }

  /*================================================
    13. ARTICLES DE TYPE COFFRET
  ================================================*/

  /**
   * Construit le formulaire d'ajout d'une unité
   * à la composition d'un coffret.
   *
   * La validation de ce formulaire modifie
   * uniquement le brouillon de la transaction.
   */

  function createBoxCompositionEditor(item, controller) {
    const container = createElement("div", "transaction-composition-editor");

    const addButton = createElement(
      "button",
      "transaction-add-item-btn",
      "+ Ajouter une unité",
    );

    addButton.type = "button";

    const fields = createElement("div", "transaction-composition-fields");

    fields.hidden = true;

    /*--------------------------------------------
    A. CHAMPS DE SAISIE
  --------------------------------------------*/

    const nameLabel = createElement("label", "", "Nom de l'unité");

    const name = document.createElement("input");

    name.type = "text";

    nameLabel.appendChild(name);

    const factionLabel = createElement("label", "", "Faction");

    const faction = document.createElement("input");

    faction.type = "text";

    factionLabel.appendChild(faction);

    const countLabel = createElement("label", "", "Nombre de figurines");

    const miniatureCount = document.createElement("input");

    miniatureCount.type = "number";
    miniatureCount.min = "1";
    miniatureCount.step = "1";
    miniatureCount.value = "1";
    miniatureCount.required = true;

    countLabel.appendChild(miniatureCount);

    /*--------------------------------------------
    B. BOUTONS D'ACTION
  --------------------------------------------*/

    const actions = createElement("div", "transaction-composition-actions");

    const confirmButton = createElement(
      "button",
      "transaction-add-item-btn",
      "Ajouter",
    );

    confirmButton.type = "button";

    const cancelButton = createElement("button", "", "Annuler");

    cancelButton.type = "button";

    actions.append(confirmButton, cancelButton);

    /*--------------------------------------------
    C. OUVERTURE ET ANNULATION
  --------------------------------------------*/

    addButton.addEventListener("click", () => {
      fields.hidden = false;
      addButton.hidden = true;

      name.focus();
    });

    cancelButton.addEventListener("click", () => {
      name.value = "";
      faction.value = "";
      miniatureCount.value = "1";

      name.setCustomValidity("");

      fields.hidden = true;
      addButton.hidden = false;
    });

    /*--------------------------------------------
    D. VALIDATION DE LA NOUVELLE UNITÉ
  --------------------------------------------*/

    name.addEventListener("input", () => {
      name.setCustomValidity("");
    });

    confirmButton.addEventListener("click", () => {
      name.setCustomValidity(
        name.value.trim() ? "" : "Renseigne le nom de l'unité.",
      );

      if (!name.reportValidity()) {
        return;
      }

      if (!miniatureCount.reportValidity()) {
        return;
      }

      addBoxCompositionRow(
        item.id,
        {
          name: name.value.trim(),
          faction: faction.value.trim() || null,
          miniatureCount: miniatureCount.valueAsNumber,
        },
        controller,
      );
    });

    /*--------------------------------------------
    E. ASSEMBLAGE DU FORMULAIRE
  --------------------------------------------*/

    fields.append(nameLabel, factionLabel, countLabel, actions);

    container.append(addButton, fields);

    return container;
  }

  /**
   * Affiche un coffret et les unités associées.
   */

  function renderBoxArticle(item, isEditing, controller) {
    const article = createElement("div", "transaction-article transaction-box");

    article.appendChild(createArticleHeader(item, isEditing, controller));

    const game = gameLabels[item.game] ?? item.game;

    if (game) {
      article.appendChild(
        createElement("p", "transaction-article-details", game),
      );
    }

    const boxUnits = createElement("div", "transaction-box-units");

    /*--------------------------------------------
      A. MODE CONSULTATION
    --------------------------------------------*/

    if (!isEditing) {
      getOriginalItemUnits(item.id).forEach((unit) => {
        boxUnits.appendChild(createUnitRow(unit));
      });

      article.appendChild(boxUnits);

      return article;
    }

    /*--------------------------------------------
      B. MODE ÉDITION
    --------------------------------------------*/

    boxUnits.appendChild(
      createElement("h4", "", "Composition d'un exemplaire"),
    );

    if (item.quantity > 1) {
      boxUnits.appendChild(
        createElement(
          "p",
          "transaction-composition-description",
          `Les modifications concernent les ` +
            `${item.quantity} exemplaires du coffret.`,
        ),
      );
    }

    const mapping = boxUnitMappings.get(item.id);

    if (mapping && !mapping.complete) {
      boxUnits.appendChild(
        createElement(
          "p",
          "transaction-error",
          "Composition incohérente : retrait ciblé indisponible.",
        ),
      );
    }

    /*--------------------------------------------
      C. LIGNES DE COMPOSITION
    --------------------------------------------*/

    (item.composition ?? []).forEach((containedUnit, index) => {
      const row = createElement("div", "transaction-composition-row");

      const canRemove = !mapping || mapping.complete;

      const unitRow = createUnitRow(
        containedUnit,

        canRemove
          ? () => removeBoxCompositionRow(item.id, index, controller)
          : null,
      );

      row.appendChild(unitRow);

      const affectedIds = mapping?.rows[index] ?? [];

      const affectedUnits = affectedIds
        .map((unitId) => state.units.find((unit) => unit.id === unitId))
        .filter(Boolean);

      // Afficher les unités réelles concernées
      // afin de rendre la suppression explicite.

      if (affectedUnits.length > 0) {
        row.appendChild(
          createElement(
            "p",
            "transaction-composition-units",
            affectedUnits.map(getUnitName).join(" · "),
          ),
        );
      } else if (!mapping || (mapping.complete && affectedIds.length === 0)) {
        row.appendChild(
          createElement(
            "p",
            "transaction-pending-unit",
            `${item.quantity} nouvelle(s) unité(s)`,
          ),
        );
      }

      boxUnits.appendChild(row);
    });

    /*--------------------------------------------
    D. AJOUT D'UNE LIGNE DE COMPOSITION
  --------------------------------------------*/

    if (!mapping || mapping.complete) {
      boxUnits.appendChild(createBoxCompositionEditor(item, controller));
    }

    article.appendChild(boxUnits);

    return article;
  }

  /*================================================
    14. ARTICLES DE TYPE MATÉRIEL HOBBY
  ================================================*/

  /**
   * Le matériel hobby ne génère aucune unité
   * dans la collection.
   */

  function renderMaterialArticle(item, isEditing, controller) {
    const article = createElement(
      "div",
      "transaction-article transaction-material",
    );

    article.appendChild(createArticleHeader(item, isEditing, controller));

    article.appendChild(
      createElement("p", "transaction-article-details", "Matériel hobby"),
    );

    return article;
  }

  /*================================================
    15. AFFICHAGE DE TOUS LES ARTICLES
  ================================================*/

  function renderItems(data, isEditing, controller) {
    itemsContainer.replaceChildren();

    itemsContainer.appendChild(createElement("h3", "", "Articles achetés"));

    data.items.forEach((item) => {
      let article;

      if (item.type === "unit") {
        article = renderUnitArticle(item, isEditing, controller);
      } else if (item.type === "box") {
        article = renderBoxArticle(item, isEditing, controller);
      } else if (item.type === "material") {
        article = renderMaterialArticle(item, isEditing, controller);
      }

      if (article) {
        itemsContainer.appendChild(article);
      }
    });

    /*--------------------------------------------
      A. TRANSACTION VIDE
    --------------------------------------------*/

    if (data.items.length === 0) {
      itemsContainer.appendChild(
        createElement(
          "p",
          "transaction-empty-message",
          "Aucun article restant. Enregistrer cette " +
            "modification proposera la suppression de l'achat.",
        ),
      );
    }

    /*--------------------------------------------
      B. AJOUT D'ARTICLES AU BROUILLON
    --------------------------------------------*/

    if (isEditing) {
      const addButton = createElement(
        "button",
        "transaction-add-item-btn",
        "+ Ajouter un article",
      );

      addButton.type = "button";

      addButton.addEventListener("click", () => {
        if (controller.isSaving()) {
          return;
        }

        openPurchaseDrawer([], {
          onConfirm: (items) => {
            if (!card.isConnected) {
              return false;
            }

            return controller.updateDraft((draft) => {
              draft.items.push(...items);
            });
          },
        });
      });

      itemsContainer.appendChild(addButton);
    }
  }

  /*================================================
    16. MODIFICATION DE LA DATE
  ================================================*/

  function renderDateFields(data, isEditing, controller) {
    fieldsContainer.replaceChildren();

    fieldsContainer.hidden = !isEditing;

    if (!isEditing) {
      return;
    }

    const dateLabel = document.createElement("label");

    dateLabel.textContent = "Date d'achat";

    const dateInput = document.createElement("input");

    dateInput.type = "date";

    dateInput.value = data.date ?? "";

    dateInput.disabled = !data.date;

    dateInput.required = Boolean(data.date);

    dateLabel.appendChild(dateInput);

    const unknownLabel = document.createElement("label");

    const unknownCheckbox = document.createElement("input");

    unknownCheckbox.type = "checkbox";

    unknownCheckbox.checked = !data.date;

    unknownLabel.append(unknownCheckbox, " Date inconnue");

    /*--------------------------------------------
      A. MODIFICATION DE LA DATE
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
      B. DATE INCONNUE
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

    fieldsContainer.append(dateLabel, unknownLabel);
  }

  /*================================================
    17. AFFICHAGE FINANCIER
  ================================================*/

  function renderFinancialDetails(data, isEditing, controller) {
    financialContainer.replaceChildren();

    let totals;

    try {
      totals = calculateTransactionTotals(data);
    } catch {
      totals = {
        subtotal: null,
        additionalCosts: null,
        total: null,
      };
    }

    const subtotalRow = createFinancialRow(
      "Sous-total des articles",
      totals.subtotal,
    );

    const totalRow = createFinancialRow("Total de l'achat", totals.total);

    totalRow.classList.add("transaction-total-row");

    financialContainer.appendChild(subtotalRow);

    /*--------------------------------------------
      A. FRAIS EN CONSULTATION
    --------------------------------------------*/

    if (!isEditing) {
      if ((data.additionalCosts ?? 0) !== 0) {
        financialContainer.appendChild(
          createFinancialRow("Frais annexes", data.additionalCosts),
        );
      }

      /*--------------------------------------------
      B. FRAIS EN ÉDITION
    --------------------------------------------*/
    } else {
      const costsLabel = document.createElement("label");

      costsLabel.classList.add("transaction-costs-editor");

      costsLabel.textContent = "Frais annexes (€)";

      const costsInput = document.createElement("input");

      costsInput.type = "number";

      costsInput.min = "0";
      costsInput.step = "0.01";

      costsInput.value = data.additionalCosts ?? 0;

      costsInput.addEventListener("input", () => {
        const changed = controller.updateDraft(
          (draft) => {
            draft.additionalCosts = costsInput.value;
          },
          { refresh: false },
        );

        if (!changed) {
          return;
        }

        clearError();

        const draft = controller.getDraft();

        updateSummary(draft);

        // Actualiser uniquement le montant.
        // Ne pas reconstruire le champ en cours
        // de saisie afin de préserver le focus.

        try {
          const totals = calculateTransactionTotals(draft);

          totalRow.querySelector("strong").textContent = formatCurrency(
            totals.total,
          );
        } catch {
          totalRow.querySelector("strong").textContent = "—";
        }
      });

      costsLabel.appendChild(costsInput);

      financialContainer.appendChild(costsLabel);
    }

    financialContainer.appendChild(totalRow);
  }

  /*================================================
    18. AFFICHAGE ET MODIFICATION DE LA NOTE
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
        controller.updateDraft(
          (draft) => {
            draft.note = textarea.value;
          },
          { refresh: false },
        );

        clearError();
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
    19. APPLICATION D'UNE MODIFICATION
  ================================================*/

  /**
   * Prépare une modification ou une suppression,
   * demande les confirmations nécessaires,
   * puis applique le plan validé.
   */

  async function commitChange(originalData, draft, explicitRemovedIds = []) {
    const plan = prepareTransactionChange(originalData, draft, state, {
      removedUnitIds: explicitRemovedIds,
    });

    let decision = {
      confirmed: true,
      answers: {},
    };

    /*--------------------------------------------
      A. CONFIRMATION DES CONSÉQUENCES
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
      B. APPLICATION DU PLAN
    --------------------------------------------*/

    const applied = applyTransactionChange(plan, decision, state);

    if (!applied) {
      return false;
    }

    /*--------------------------------------------
      C. SAUVEGARDE ET RENDU
    --------------------------------------------*/

    saveState();

    renderWishlist(true);

    refreshCollection();

    renderTransactions();

    return true;
  }

  /*================================================
    20. BOUTON DE SUPPRESSION DE L'ACHAT
  ================================================*/

  const deleteButton = createElement("button", "transaction-delete-btn", "🗑");

  deleteButton.type = "button";

  deleteButton.title = "Supprimer la transaction";

  deleteButton.setAttribute("aria-label", "Supprimer la transaction");

  /*================================================
    21. CONFIGURATION DU MODE ÉDITION
  ================================================*/

  const controller = setupEditMode({
    card,

    data: original,

    /*--------------------------------------------
      A. AFFICHAGE DE LA CARTE
    --------------------------------------------*/

    onRender: ({ data, isEditing, controller }) => {
      clearError();

      // Initialiser les données temporaires
      // uniquement lors de l'entrée en édition.

      if (isEditing && !wasEditing) {
        removedUnitIds.clear();

        previousPrices.clear();

        previousDate = data.date || getTodayDate();

        initializeBoxMappings();
      }

      // Abandonner les données temporaires
      // lorsque l'utilisateur quitte l'édition.

      if (!isEditing) {
        removedUnitIds.clear();

        previousPrices.clear();

        boxUnitMappings.clear();
      }

      wasEditing = isEditing;

      updateSummary(data);

      renderDateFields(data, isEditing, controller);

      renderItems(data, isEditing, controller);

      renderFinancialDetails(data, isEditing, controller);

      renderNote(data, isEditing, controller);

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

      // La carte n'est pas un formulaire HTML.
      // Vérifier explicitement les champs visibles
      // avant de transmettre le brouillon.

      if (draft.items.length > 0) {
        const fields = content.querySelectorAll("input, select, textarea");

        for (const field of fields) {
          if (!field.reportValidity()) {
            return false;
          }
        }
      }

      // Désactiver les interactions pendant
      // l'éventuelle confirmation asynchrone.

      const controls = Array.from(
        content.querySelectorAll("input, select, textarea, button"),
      ).filter((element) => !element.disabled);

      controls.forEach((element) => {
        element.disabled = true;
      });

      try {
        return await commitChange(original, draft, [...removedUnitIds]);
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
    22. SUPPRESSION INTÉGRALE DE L'ACHAT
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
    23. RETOUR DE LA CARTE
  ================================================*/

  return card;
}
