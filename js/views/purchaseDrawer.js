/*==================================================
  MODULE : purchaseDrawer.js

  RESPONSABILITÉS :
  - Afficher le formulaire d'acquisition
  - Préremplir les articles issus de la Wishlist
  - Gérer les articles et compositions de coffrets
  - Afficher le récapitulatif financier
  - Transmettre les données au moteur métier
  - Transmettre des articles à un brouillon

  MODES DE FONCTIONNEMENT :
  - Création d'un achat direct
  - Acquisition depuis la Wishlist
  - Ajout d'articles à un achat en cours d'édition

  IMPORTANT :
  En mode édition, aucune modification du state
  ni aucune sauvegarde ne sont effectuées.
==================================================*/

/*==================================================
  1. IMPORTS
==================================================*/

import { openDrawer, closeDrawer } from "../ui/drawers.js";

import { state } from "../state.js";

import { saveState } from "../storage.js";

import { renderWishlist } from "./wishlistView.js";

import { renderTransactions } from "./transactionsView.js";

import { refreshCollection } from "../app.js";

import { gameLabels, wishTypeLabels } from "../utils/games.js";

import { getTodayDate } from "../utils/dates.js";

import { formatCurrency } from "../utils/currency.js";

import {
  calculateTransactionTotals,
  validateTransaction,
  prepareTransactionChange,
  applyTransactionChange,
} from "../modules/transactions.js";

/*==================================================
  2. OUVERTURE DU DRAWER
==================================================*/

/**
 * Ouvre le formulaire d'acquisition.
 *
 * @param {Object[]|Object} wishes
 * Souhaits à acquérir, éventuellement aucun.
 *
 * @param {Object} options
 * Configuration facultative.
 *
 * @param {Function|null} options.onConfirm
 * Callback recevant les articles en mode édition.
 *
 * Si onConfirm est fourni, le drawer transmet
 * uniquement les articles au module appelant.
 *
 * Si onConfirm est absent, le drawer enregistre
 * une nouvelle transaction d'achat.
 */

export function openPurchaseDrawer(wishes = [], options = {}) {
  const { onConfirm = null } = options;

  if (onConfirm !== null && typeof onConfirm !== "function") {
    throw new TypeError("La fonction onConfirm est invalide.");
  }

  const isEditingTransaction = typeof onConfirm === "function";

  const selectedWishes = Array.isArray(wishes)
    ? wishes
    : wishes
      ? [wishes]
      : [];

  const today = getTodayDate();

  /*================================================
    3. CONSTRUCTION DU FORMULAIRE
  ================================================*/

  openDrawer(
    `
      <h2>
        ${
          isEditingTransaction ? "Ajouter des articles" : "Enregistrer un achat"
        }
      </h2>

      <form id="purchase-form">

        ${
          !isEditingTransaction
            ? `
              <label for="purchase-date">
                Date d'achat
              </label>

              <input
                type="date"
                id="purchase-date"
                name="date"
                value="${today}"
                required
              >

              <label class="purchase-unknown-date">
                <input
                  type="checkbox"
                  id="purchase-date-unknown"
                  name="dateUnknown"
                >
                Date d'achat inconnue
              </label>
            `
            : ""
        }

        <div id="purchase-items-container">
          <h3>Articles achetés</h3>
        </div>

        <button
          type="button"
          id="add-purchase-item-btn"
        >
          + Ajouter un article
        </button>

        ${
          !isEditingTransaction
            ? `
              <div class="purchase-additional-costs">

                <h3>Frais annexes</h3>

                <label for="purchase-additional-costs">
                  Montant des frais annexes (€)
                </label>

                <input
                  type="number"
                  id="purchase-additional-costs"
                  name="additionalCosts"
                  min="0"
                  step="0.01"
                  value="0"
                  required
                >

              </div>
            `
            : ""
        }

        <div class="purchase-summary">

          <h3>Récapitulatif financier</h3>

          <p>
            Sous-total des articles :
            <strong id="purchase-subtotal">
              0,00 €
            </strong>
          </p>

          ${
            !isEditingTransaction
              ? `
                <p>
                  Frais annexes :
                  <strong id="purchase-fees-total">
                    0,00 €
                  </strong>
                </p>

                <p>
                  Total de l'achat :
                  <strong id="purchase-grand-total">
                    0,00 €
                  </strong>
                </p>
              `
              : ""
          }

        </div>

        ${
          !isEditingTransaction
            ? `
              <label for="purchase-note">
                Note (facultative)
              </label>

              <textarea
                id="purchase-note"
                name="note"
                rows="3"
              ></textarea>
            `
            : ""
        }

        <p
          id="purchase-error"
          class="purchase-error"
          role="alert"
          hidden
        ></p>

        <button
          type="submit"
          id="validate-purchase-btn"
        >
          ${
            isEditingTransaction
              ? "Ajouter à la transaction"
              : "Valider l'achat"
          }
        </button>

      </form>
    `,
    "drawer-wide",
  );

  /*================================================
    4. RÉFÉRENCES AUX ÉLÉMENTS DU FORMULAIRE
  ================================================*/

  const purchaseForm = document.getElementById("purchase-form");

  const itemsContainer = document.getElementById("purchase-items-container");

  const purchaseDate = document.getElementById("purchase-date");

  const dateUnknownCheckbox = document.getElementById("purchase-date-unknown");

  const additionalCostsInput = document.getElementById(
    "purchase-additional-costs",
  );

  const purchaseNote = document.getElementById("purchase-note");

  const addPurchaseItemBtn = document.getElementById("add-purchase-item-btn");

  const validatePurchaseBtn = document.getElementById("validate-purchase-btn");

  const errorMessage = document.getElementById("purchase-error");

  const subtotalElement = document.getElementById("purchase-subtotal");

  const feesElement = document.getElementById("purchase-fees-total");

  const totalElement = document.getElementById("purchase-grand-total");

  // Compteur permettant de créer des identifiants
  // HTML uniques pour chaque article.

  let purchaseItemIndex = 0;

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
    6. CONSTRUCTION D'UN ARTICLE
  ================================================*/

  /**
   * Ajoute un article au formulaire.
   *
   * Si un souhait est fourni, les informations
   * disponibles sont utilisées pour préremplir
   * les différents champs.
   */

  function addPurchaseItem(wish = null) {
    wish = wish ?? {
      id: null,
      type: "unit",
      name: "",
      quantity: 1,
      estimatedPrice: null,
      game: null,
      faction: null,
    };

    const itemIndex = purchaseItemIndex++;

    const article = document.createElement("div");

    article.classList.add("purchase-item");

    article.dataset.itemIndex = itemIndex;
    article.dataset.wishId = wish.id ?? "";

    /*--------------------------------------------
      A. BOUTON DE RETRAIT DE L'ARTICLE
    --------------------------------------------*/

    const removeArticleButton = document.createElement("button");

    removeArticleButton.type = "button";

    removeArticleButton.classList.add("purchase-remove-item-btn");

    removeArticleButton.textContent = "Retirer cet article";

    removeArticleButton.addEventListener("click", () => {
      article.remove();

      clearError();
      updatePurchaseSummary();
    });

    /*--------------------------------------------
      B. NOM DU PRODUIT
    --------------------------------------------*/

    const nameLabel = document.createElement("label");

    nameLabel.htmlFor = `purchase-item-name-${itemIndex}`;

    nameLabel.textContent = "Nom du produit";

    const name = document.createElement("input");

    name.type = "text";

    name.id = `purchase-item-name-${itemIndex}`;

    name.name = "name";
    name.value = wish.name ?? "";
    name.required = true;

    /*--------------------------------------------
      C. TYPE DE PRODUIT
    --------------------------------------------*/

    const typeLabel = document.createElement("label");

    typeLabel.htmlFor = `purchase-item-type-${itemIndex}`;

    typeLabel.textContent = "Type de produit";

    const type = document.createElement("select");

    type.id = `purchase-item-type-${itemIndex}`;

    type.name = "type";
    type.required = true;

    Object.entries(wishTypeLabels).forEach(([value, label]) => {
      const option = document.createElement("option");

      option.value = value;
      option.textContent = label;

      type.appendChild(option);
    });

    type.value = wish.type ?? "unit";

    /*--------------------------------------------
      D. JEU
    --------------------------------------------*/

    const gameLabel = document.createElement("label");

    gameLabel.htmlFor = `purchase-item-game-${itemIndex}`;

    gameLabel.textContent = "Jeu";

    const game = document.createElement("select");

    game.id = `purchase-item-game-${itemIndex}`;

    game.name = "game";
    game.required = true;

    const emptyGameOption = document.createElement("option");

    emptyGameOption.value = "";

    emptyGameOption.textContent = "Sélectionner un jeu";

    game.appendChild(emptyGameOption);

    Object.entries(gameLabels).forEach(([value, label]) => {
      const option = document.createElement("option");

      option.value = value;
      option.textContent = label;

      game.appendChild(option);
    });

    game.value = wish.game ?? "";

    /*--------------------------------------------
      E. FACTION
    --------------------------------------------*/

    const factionLabel = document.createElement("label");

    factionLabel.htmlFor = `purchase-item-faction-${itemIndex}`;

    factionLabel.textContent = "Faction";

    const faction = document.createElement("input");

    faction.type = "text";

    faction.id = `purchase-item-faction-${itemIndex}`;

    faction.name = "faction";

    faction.value = wish.faction ?? "";

    faction.placeholder = "Ex. : Stormcast Eternals";

    /*--------------------------------------------
      F. QUANTITÉ
    --------------------------------------------*/

    const quantityLabel = document.createElement("label");

    quantityLabel.htmlFor = `purchase-item-quantity-${itemIndex}`;

    quantityLabel.textContent = "Quantité achetée";

    const quantity = document.createElement("input");

    quantity.type = "number";

    quantity.id = `purchase-item-quantity-${itemIndex}`;

    quantity.name = "quantity";

    quantity.min = "1";
    quantity.step = "1";
    quantity.value = wish.quantity ?? 1;
    quantity.required = true;

    // Un achat issu de la Wishlist ne doit pas
    // dépasser la quantité souhaitée.

    if (wish.id != null) {
      quantity.max = String(wish.quantity);
    }

    /*--------------------------------------------
      G. PRIX UNITAIRE
    --------------------------------------------*/

    const priceLabel = document.createElement("label");

    priceLabel.htmlFor = `purchase-item-price-${itemIndex}`;

    priceLabel.textContent = "Prix unitaire payé (€)";

    const price = document.createElement("input");

    price.type = "number";

    price.id = `purchase-item-price-${itemIndex}`;

    price.name = "unitPrice";

    price.min = "0";
    price.step = "0.01";

    price.value = wish.estimatedPrice ?? "";

    price.required = true;

    /*--------------------------------------------
      H. ARTICLE REÇU EN CADEAU
    --------------------------------------------*/

    const giftLabel = document.createElement("label");

    const giftCheckbox = document.createElement("input");

    giftCheckbox.type = "checkbox";
    giftCheckbox.name = "isGift";

    giftLabel.append(giftCheckbox, " Article offert");

    // Mémoriser le prix saisi pour pouvoir
    // le restaurer si la case est décochée.

    let previousPrice = price.value;

    giftCheckbox.addEventListener("change", () => {
      if (giftCheckbox.checked) {
        previousPrice = price.value;

        price.value = "0";
        price.disabled = true;
      } else {
        price.value = previousPrice;
        price.disabled = false;
      }

      updatePurchaseSummary();
    });

    /*--------------------------------------------
      I. CONSTRUCTION DES GROUPES DE CHAMPS
    --------------------------------------------*/

    function createFieldGroup(label, input) {
      const group = document.createElement("div");

      group.classList.add("purchase-field-group");

      group.append(label, input);

      return group;
    }

    article.append(
      createFieldGroup(nameLabel, name),
      createFieldGroup(typeLabel, type),
      createFieldGroup(quantityLabel, quantity),
      createFieldGroup(priceLabel, price),
      giftLabel,
    );

    /*--------------------------------------------
      J. CHAMPS SPÉCIFIQUES AU TYPE D'ARTICLE
    --------------------------------------------*/

    const specificFields = document.createElement("div");

    specificFields.classList.add("purchase-item-specific-fields");

    article.appendChild(specificFields);

    // Construire une seule fois les champs
    // spécifiques afin de préserver les saisies
    // lors d'un changement temporaire de type.

    const gameGroup = createFieldGroup(gameLabel, game);

    const factionGroup = createFieldGroup(factionLabel, faction);

    /*--------------------------------------------
      K. NOMBRE DE FIGURINES D'UNE UNITÉ
    --------------------------------------------*/

    const miniatureCountLabel = document.createElement("label");

    miniatureCountLabel.htmlFor = `purchase-single-miniature-count-${itemIndex}`;

    miniatureCountLabel.textContent = "Nombre de figurines dans l'unité";

    const miniatureCount = document.createElement("input");

    miniatureCount.type = "number";

    miniatureCount.id = `purchase-single-miniature-count-${itemIndex}`;

    miniatureCount.name = "miniatureCount";

    miniatureCount.min = "1";
    miniatureCount.step = "1";

    miniatureCount.value = wish.miniatureCount ?? "1";

    miniatureCount.required = true;

    const miniatureCountGroup = createFieldGroup(
      miniatureCountLabel,
      miniatureCount,
    );

    miniatureCountGroup.classList.add("purchase-miniature-count-group");

    /*--------------------------------------------
      L. COMPOSITION DU COFFRET
    --------------------------------------------*/

    const composition = document.createElement("div");

    composition.classList.add("purchase-box-composition");

    const compositionTitle = document.createElement("h4");

    compositionTitle.textContent = "Composition du coffret";

    const compositionDescription = document.createElement("p");

    compositionDescription.textContent =
      "Renseigne les unités contenues dans un exemplaire de ce coffret.";

    const unitsContainer = document.createElement("div");

    unitsContainer.id = `purchase-box-units-${itemIndex}`;

    unitsContainer.classList.add("purchase-box-units");

    let unitIndex = 0;

    /**
     * Ajoute une unité à la composition
     * d'un exemplaire du coffret.
     */

    function addUnitRow(unit = {}) {
      const index = unitIndex++;

      const fieldId = `${itemIndex}-${index}`;

      const unitRow = document.createElement("div");

      unitRow.classList.add("purchase-unit-row");

      unitRow.innerHTML = `
        <label for="purchase-unit-name-${fieldId}">
          Nom de l'unité
        </label>

        <input
          type="text"
          id="purchase-unit-name-${fieldId}"
          name="unitName"
          required
        >

        <label for="purchase-unit-faction-${fieldId}">
          Faction
        </label>

        <input
          type="text"
          id="purchase-unit-faction-${fieldId}"
          name="unitFaction"
          placeholder="Ex. : Stormcast Eternals"
        >

        <label for="purchase-miniature-count-${fieldId}">
          Nombre de figurines
        </label>

        <input
          type="number"
          id="purchase-miniature-count-${fieldId}"
          name="miniatureCount"
          min="1"
          step="1"
          value="1"
          required
        >
      `;

      // Préremplir les informations disponibles
      // sans injecter de texte utilisateur
      // directement dans le HTML.

      unitRow.querySelector('[name="unitName"]').value = unit.name ?? "";

      unitRow.querySelector('[name="unitFaction"]').value = unit.faction ?? "";

      unitRow.querySelector('[name="miniatureCount"]').value =
        unit.miniatureCount ?? "1";

      // La première unité ne peut pas être retirée.
      // Un coffret doit contenir au moins une unité.

      if (index > 0) {
        const removeButton = document.createElement("button");

        removeButton.type = "button";

        removeButton.textContent = "Retirer cette unité";

        removeButton.addEventListener("click", () => {
          unitRow.remove();
        });

        unitRow.appendChild(removeButton);
      }

      unitsContainer.appendChild(unitRow);
    }

    // Préremplir la composition si elle existe
    // déjà dans le souhait.

    if (Array.isArray(wish.composition) && wish.composition.length > 0) {
      wish.composition.forEach((unit) => {
        addUnitRow(unit);
      });
    } else {
      addUnitRow();
    }

    const addUnitButton = document.createElement("button");

    addUnitButton.type = "button";

    addUnitButton.textContent = "+ Ajouter une unité";

    addUnitButton.addEventListener("click", () => addUnitRow());

    composition.append(
      compositionTitle,
      compositionDescription,
      unitsContainer,
      addUnitButton,
    );

    /*--------------------------------------------
      M. AFFICHAGE DES CHAMPS SPÉCIFIQUES
    --------------------------------------------*/

    function updateSpecificFields() {
      // Les éléments sont retirés du DOM,
      // mais leurs références et valeurs
      // sont conservées.

      specificFields.replaceChildren();

      const isUnit = type.value === "unit";
      const isBox = type.value === "box";

      if (isUnit || isBox) {
        specificFields.appendChild(gameGroup);
      }

      if (isUnit) {
        specificFields.append(factionGroup, miniatureCountGroup);
      }

      if (isBox) {
        specificFields.appendChild(composition);
      }

      // Le matériel hobby ne nécessite
      // aucun champ spécifique.

      clearError();
      updatePurchaseSummary();
    }

    type.addEventListener("change", updateSpecificFields);

    /*--------------------------------------------
      N. ASSEMBLAGE FINAL DE L'ARTICLE
    --------------------------------------------*/

    article.appendChild(removeArticleButton);

    itemsContainer.appendChild(article);

    updateSpecificFields();
  }

  /*================================================
    7. COLLECTE DES ARTICLES DU FORMULAIRE
  ================================================*/

  /**
   * Transforme les articles affichés dans
   * le formulaire en objets JavaScript.
   *
   * Les données collectées seront ensuite
   * normalisées et validées par transactions.js.
   */

  function collectPurchaseItems() {
    const articles = purchaseForm.querySelectorAll(".purchase-item");

    return Array.from(articles).map((article) => {
      const type = article.querySelector('[name="type"]').value;

      const isGift = article.querySelector('[name="isGift"]').checked;

      return {
        id: crypto.randomUUID(),

        wishId: article.dataset.wishId || null,

        type,

        name: article.querySelector('[name="name"]').value.trim(),

        game: article.querySelector('[name="game"]')?.value || null,

        faction:
          article.querySelector('[name="faction"]')?.value.trim() || null,

        miniatureCount:
          type === "unit"
            ? (article.querySelector(
                '.purchase-miniature-count-group [name="miniatureCount"]',
              )?.valueAsNumber ?? null)
            : null,

        composition: Array.from(
          article.querySelectorAll(".purchase-unit-row"),
        ).map((unitRow) => ({
          name: unitRow.querySelector('[name="unitName"]').value.trim(),

          faction:
            unitRow.querySelector('[name="unitFaction"]').value.trim() || null,

          miniatureCount: unitRow.querySelector('[name="miniatureCount"]')
            .valueAsNumber,
        })),

        quantity: article.querySelector('[name="quantity"]').valueAsNumber,

        unitPrice: isGift
          ? 0
          : article.querySelector('[name="unitPrice"]').valueAsNumber,

        isGift,
      };
    });
  }

  /*================================================
    8. RÉCAPITULATIF FINANCIER
  ================================================*/

  /**
   * Actualise les montants affichés dans le drawer.
   *
   * Les calculs financiers sont délégués
   * au module transactions.js.
   *
   * Pendant la saisie, certains champs peuvent
   * être temporairement vides ou invalides.
   * Le récapitulatif reste donc indicatif.
   */

  function updatePurchaseSummary() {
    const articles = itemsContainer.querySelectorAll(".purchase-item");

    const items = Array.from(articles).map((article) => {
      const quantity = article.querySelector('[name="quantity"]').valueAsNumber;

      const unitPrice =
        article.querySelector('[name="unitPrice"]').valueAsNumber;

      const isGift = article.querySelector('[name="isGift"]').checked;

      return {
        quantity: Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 1,

        unitPrice: Number.isFinite(unitPrice) && unitPrice >= 0 ? unitPrice : 0,

        isGift,
      };
    });

    const enteredCosts = additionalCostsInput?.valueAsNumber ?? 0;

    const additionalCosts =
      Number.isFinite(enteredCosts) && enteredCosts >= 0 ? enteredCosts : 0;

    const totals = calculateTransactionTotals({
      type: "purchase",
      items,
      additionalCosts,
    });

    subtotalElement.textContent = formatCurrency(totals.subtotal);

    if (feesElement) {
      feesElement.textContent = formatCurrency(totals.additionalCosts);
    }

    if (totalElement) {
      totalElement.textContent = formatCurrency(totals.total);
    }

    return totals;
  }

  /*================================================
    9. GESTION DE LA DATE D'ACHAT
  ================================================*/

  if (!isEditingTransaction) {
    let previousDate = purchaseDate.value;

    dateUnknownCheckbox.addEventListener("change", () => {
      if (dateUnknownCheckbox.checked) {
        previousDate = purchaseDate.value;

        purchaseDate.value = "";
        purchaseDate.disabled = true;
        purchaseDate.required = false;
      } else {
        purchaseDate.disabled = false;
        purchaseDate.required = true;

        purchaseDate.value = previousDate || today;
      }
    });
  }

  /*================================================
    10. VALIDATION DU FORMULAIRE
  ================================================*/

  purchaseForm.addEventListener("submit", (event) => {
    event.preventDefault();

    if (isSubmitting) {
      return;
    }

    clearError();

    if (!purchaseForm.reportValidity()) {
      return;
    }

    isSubmitting = true;
    validatePurchaseBtn.disabled = true;

    try {
      /*----------------------------------------
          A. COLLECTE DES ARTICLES
        ----------------------------------------*/

      const purchaseItems = collectPurchaseItems();

      if (purchaseItems.length === 0) {
        throw new Error("Ajoute au moins un article avant de valider.");
      }

      /*----------------------------------------
          B. MODE ÉDITION D'UNE TRANSACTION
        ----------------------------------------*/

      if (isEditingTransaction) {
        // Utiliser le moteur métier pour valider
        // et normaliser les nouveaux articles.
        //
        // Cette transaction temporaire ne sera
        // jamais enregistrée dans le state.

        const validatedPurchase = validateTransaction(
          {
            type: "purchase",
            date: null,
            items: purchaseItems,
            additionalCosts: 0,
          },
          state,
        );

        // Transmettre uniquement les articles
        // validés au module appelant.

        const result = onConfirm(structuredClone(validatedPurchase.items));

        if (result && typeof result.then === "function") {
          throw new Error("onConfirm doit être une fonction synchrone.");
        }

        if (result === false) {
          return;
        }

        // Ne pas fermer un autre drawer
        // éventuellement ouvert par le callback.

        if (purchaseForm.isConnected) {
          closeDrawer();
        }

        return;
      }

      /*----------------------------------------
          C. MODE CRÉATION D'UN ACHAT
        ----------------------------------------*/

      const purchase = {
        id: crypto.randomUUID(),

        type: "purchase",

        date: dateUnknownCheckbox.checked ? null : purchaseDate.value,

        createdAt: new Date().toISOString(),

        items: purchaseItems,

        additionalCosts: additionalCostsInput.value,

        note: purchaseNote.value.trim(),
      };

      /*----------------------------------------
          D. PRÉPARATION DU PLAN
        ----------------------------------------*/

      const plan = prepareTransactionChange(null, purchase, state);

      // La création d'un achat ne nécessite
      // pas de confirmation supplémentaire.
      //
      // Le bouton de validation du formulaire
      // constitue la confirmation utilisateur.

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
      // Les erreurs de validation métier
      // sont présentées dans le formulaire.

      showError(error.message || "Impossible de valider l'achat.");

      return;
    } finally {
      isSubmitting = false;
      validatePurchaseBtn.disabled = false;
    }

    /*------------------------------------------
        E. SAUVEGARDE ET ACTUALISATION DES VUES
      ------------------------------------------*/

    // Cette partie n'est atteinte que lors
    // de la création effective d'un achat.
    //
    // Le mode édition a déjà quitté la fonction
    // sans modifier le state.

    // Fermer le formulaire après application
    // du plan pour empêcher un double achat
    // en cas d'erreur pendant le rendu.

    closeDrawer();

    saveState();

    renderWishlist(true);

    renderTransactions();

    refreshCollection();
  });

  /*================================================
    11. ÉVÉNEMENTS DU FORMULAIRE
  ================================================*/

  addPurchaseItemBtn.addEventListener("click", () => {
    addPurchaseItem();
  });

  purchaseForm.addEventListener("input", () => {
    clearError();
    updatePurchaseSummary();
  });

  /*================================================
    12. INITIALISATION DES ARTICLES
  ================================================*/

  selectedWishes.forEach((wish) => {
    addPurchaseItem(wish);
  });

  // Pour un achat direct ou un ajout d'articles
  // sans souhait présélectionné, afficher
  // immédiatement un premier article vide.

  if (selectedWishes.length === 0) {
    addPurchaseItem();
  }

  updatePurchaseSummary();
}
