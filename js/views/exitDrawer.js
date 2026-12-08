import { openDrawer, closeDrawer } from "../ui/drawers.js";
import { state } from "../state.js";
import { gameLabels } from "../utils/games.js";
import { saveState } from "../storage.js";
import { renderTransactions } from "./transactionsView.js";
import { renderCollection } from "./collectionView.js";

export function openExitDrawer() {
  const today = new Date().toLocaleDateString("en-CA");
  const availableUnits = state.units.filter(
    (unit) => unit.ownershipStatus === "owned",
  );
  const selectedUnitIds = [];

  openDrawer(`
        <h2>Enregistrer une sortie</h2>

        <form id="exit-form">

        <fieldset>
        <legend>Type de sortie</legend>

        <label>
          <input type="radio" name="exit-type"
                 value="sale" checked>
          Vente
        </label>

        <label>
          <input type="radio" name="exit-type"
                 value="donation">
          Don
        </label>

        <label>
          <input type="radio" name="exit-type"
                 value="loss">
          Perte
        </label>
      </fieldset>

      <label for="exit-date">Date de sortie</label>
      <input type="date" id="exit-date"
             value="${today}" required>

      <label>
        <input type="checkbox" id="exit-date-unknown">
        Date inconnue
      </label>

      <h3>Unités concernées</h3>

      <input
        type="search"
        id="exit-units-search"
        placeholder="Rechercher une unité..."
        >

    <div id="exit-units-list"></div>

    <h3>Récapitulatif de la sélection</h3>

    <div id="exit-selection-summary"></div>

    <div id="exit-financial-fields">

  <div id="exit-price-field">
    <label for="exit-price">Prix de vente global (€)</label>
    <input
      type="number"
      id="exit-price"
      min="0"
      step="0.01"
      required
    >
  </div>

  <div id="exit-costs-field">
    <label for="exit-costs">Frais annexes (€)</label>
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
    <strong id="exit-total">0,00 €</strong>
  </div>

    </div>

    <label for="exit-note">Note (facultative)</label>
    <textarea id="exit-note" rows="3"></textarea>

    <button type="submit" id="exit-submit-btn">
        Enregistrer la sortie
    </button>

        </form>

    `);

  const exitDate = document.getElementById("exit-date");
  const exitDateUnknown = document.getElementById("exit-date-unknown");

  exitDateUnknown.addEventListener("change", () => {
    if (exitDateUnknown.checked) {
      exitDate.value = "";
      exitDate.disabled = true;
      exitDate.required = false;
    } else {
      exitDate.disabled = false;
      exitDate.required = true;
      exitDate.value = today;
    }
  });

  const exitUnitsList = document.getElementById("exit-units-list");

  function normalizeSearch(text) {
    return text
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  }

  function renderAvailableUnits(search = "") {
    exitUnitsList.innerHTML = "";

    const normalizedSearch = normalizeSearch(search);

    const filteredUnits = availableUnits.filter((unit) => {
      const searchableText = normalizeSearch(
        [
          unit.name,
          unit.nameSuffix,
          unit.game,
          gameLabels[unit.game],
          unit.faction,
        ].join(" "),
      );

      return searchableText.includes(normalizedSearch);
    });

    if (filteredUnits.length === 0) {
      exitUnitsList.textContent = "Aucune unité disponible.";
      return;
    }

    filteredUnits.forEach((unit) => {
      const unitRow = document.createElement("label");
      unitRow.classList.add("exit-unit-row");

      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.value = unit.id;
      checkbox.checked = selectedUnitIds.includes(unit.id);

      const unitInfo = document.createElement("span");
      unitInfo.textContent = `${unit.name} ${unit.nameSuffix || ""} — ${unit.miniatureCount} figurine(s)`;

      checkbox.addEventListener("change", () => {
        if (checkbox.checked) {
          selectedUnitIds.push(unit.id);
        } else {
          const index = selectedUnitIds.indexOf(unit.id);

          if (index !== -1) {
            selectedUnitIds.splice(index, 1);
          }
        }

        renderSelectionSummary();
      });

      unitRow.append(checkbox, unitInfo);
      exitUnitsList.appendChild(unitRow);
    });
  }

  function renderSelectionSummary() {
    const summary = document.getElementById("exit-selection-summary");

    summary.innerHTML = "";

    const selectedUnits = availableUnits.filter((unit) =>
      selectedUnitIds.includes(unit.id),
    );

    const totalMiniatures = selectedUnits.reduce(
      (total, unit) => total + Number(unit.miniatureCount || 0),
      0,
    );

    const counters = document.createElement("p");

    counters.textContent = `${selectedUnits.length} unité(s) — ${totalMiniatures} figurine(s)`;

    summary.appendChild(counters);

    selectedUnits.forEach((unit) => {
      const row = document.createElement("div");
      row.classList.add("exit-selection-row");

      const unitInfo = document.createElement("span");
      unitInfo.textContent = `${unit.name} ${unit.nameSuffix || ""} — ${unit.miniatureCount} figurine(s)`;

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.textContent = "×";
      removeBtn.setAttribute(
        "aria-label",
        `Retirer ${unit.name} ${unit.nameSuffix || ""}`,
      );

      removeBtn.addEventListener("click", () => {
        const index = selectedUnitIds.indexOf(unit.id);

        if (index !== -1) {
          selectedUnitIds.splice(index, 1);
        }

        renderAvailableUnits(exitUnitsSearch.value);
        renderSelectionSummary();
      });

      row.append(unitInfo, removeBtn);
      summary.appendChild(row);
    });
  }

  const exitUnitsSearch = document.getElementById("exit-units-search");

  exitUnitsSearch.addEventListener("input", () => {
    renderAvailableUnits(exitUnitsSearch.value);
  });

  renderAvailableUnits();
  renderSelectionSummary();

  const exitTypeInputs = document.querySelectorAll('input[name="exit-type"]');

  const exitFinancialFields = document.getElementById("exit-financial-fields");

  const exitPriceField = document.getElementById("exit-price-field");
  const exitPrice = document.getElementById("exit-price");
  const exitCosts = document.getElementById("exit-costs");
  const exitTotal = document.getElementById("exit-total");

  function updateExitTotal() {
    const type = document.querySelector(
      'input[name="exit-type"]:checked',
    ).value;

    const price = type === "sale" ? Number(exitPrice.value || 0) : 0;

    const costs = type !== "loss" ? Number(exitCosts.value || 0) : 0;

    const total = Math.round((price - costs) * 100) / 100;

    exitTotal.textContent = total.toLocaleString("fr-FR", {
      style: "currency",
      currency: "EUR",
    });
  }

  function updateExitFinancialFields() {
    const type = document.querySelector(
      'input[name="exit-type"]:checked',
    ).value;

    const isSale = type === "sale";
    const isLoss = type === "loss";

    exitFinancialFields.hidden = isLoss;
    exitPriceField.hidden = !isSale;

    exitPrice.disabled = !isSale;
    exitPrice.required = isSale;

    exitCosts.disabled = isLoss;

    updateExitTotal();
  }

  exitTypeInputs.forEach((input) => {
    input.addEventListener("change", updateExitFinancialFields);
  });

  exitPrice.addEventListener("input", updateExitTotal);
  exitCosts.addEventListener("input", updateExitTotal);

  updateExitFinancialFields();

  const exitForm = document.getElementById("exit-form");
  const exitNote = document.getElementById("exit-note");

  exitForm.addEventListener("submit", (event) => {
    event.preventDefault();

    if (selectedUnitIds.length === 0) {
      alert("Sélectionnez au moins une unité.");
      return;
    }

    const type = document.querySelector(
      'input[name="exit-type"]:checked',
    ).value;

    const date = exitDateUnknown.checked ? null : exitDate.value;

    const selectedUnits = state.units.filter((unit) =>
      selectedUnitIds.includes(unit.id),
    );

    if (
      selectedUnits.length !== selectedUnitIds.length ||
      selectedUnits.some((unit) => unit.ownershipStatus !== "owned")
    ) {
      alert("Certaines unités ne sont plus disponibles.");
      return;
    }

    if (date !== null) {
      const invalidUnit = selectedUnits.find((unit) => {
        const purchase = state.transactions.find(
          (transaction) => transaction.id === unit.purchaseId,
        );

        return purchase?.date && purchase.date > date;
      });

      if (invalidUnit) {
        alert(
          `La date de sortie ne peut pas précéder la date d'achat de ${invalidUnit.name}.`,
        );
        return;
      }
    }

    const subtotal = type === "sale" ? Number(exitPrice.value) : null;

    const additionalCosts =
      type !== "loss" && exitCosts.value !== ""
        ? Number(exitCosts.value)
        : null;

    const total =
      subtotal === null && additionalCosts === null
        ? null
        : Math.round(((subtotal ?? 0) - (additionalCosts ?? 0)) * 100) / 100;

    const transaction = {
      id: crypto.randomUUID(),
      type,
      date,
      createdAt: new Date().toISOString(),
      unitIds: [...selectedUnitIds],
      subtotal,
      additionalCosts,
      total,
      note: exitNote.value.trim(),
    };

    const ownershipStatusByType = {
      sale: "sold",
      donation: "donated",
      loss: "lost",
    };

    state.transactions.push(transaction);

    selectedUnits.forEach((unit) => {
      unit.ownershipStatus = ownershipStatusByType[type];
    });

    saveState();

    renderTransactions();
    renderCollection();

    closeDrawer();
  });
}
