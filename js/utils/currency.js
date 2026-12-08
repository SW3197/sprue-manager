/*==================================================
  MODULE : currency.js

  RESPONSABILITÉS :
  - Arrondir les montants financiers
  - Formater les montants en euros
  - Convertir les valeurs issues des formulaires

  Ce module est indépendant du state et du DOM.
  Il ne contient aucune règle métier propre aux
  transactions ou au budget.
==================================================*/

/*==================================================
  1. CONFIGURATION
==================================================*/

const currencyLocale = "fr-FR";
const currencyCode = "EUR";

/*==================================================
  2. ARRONDI DES MONTANTS
==================================================*/

/**
 * Arrondit un montant à deux décimales.
 *
 * @param {number} amount - Montant à arrondir
 * @returns {number} Montant arrondi
 *
 * Permet de limiter les imprécisions liées aux
 * calculs décimaux en JavaScript.
 */

export function roundCurrency(amount) {
  if (!Number.isFinite(amount)) {
    throw new TypeError("Le montant doit être un nombre valide.");
  }

  const absoluteAmount = Math.abs(amount);

  const roundedAmount =
    Math.round((absoluteAmount + Number.EPSILON) * 100) / 100;

  // Évite de retourner un zéro négatif (-0).
  if (roundedAmount === 0) {
    return 0;
  }

  return Math.sign(amount) * roundedAmount;
}

/*==================================================
  3. FORMATAGE DES MONTANTS
==================================================*/

/**
 * Transforme un montant numérique en texte
 * destiné à être affiché dans l'interface.
 *
 * @param {number|null} amount - Montant à afficher
 * @param {Object} options - Options de formatage
 * @param {boolean} options.showSign - Afficher le signe +
 * @param {string} options.emptyLabel - Texte si montant absent
 * @returns {string} Montant formaté
 *
 * IMPORTANT :
 * Cette fonction ne doit pas être utilisée pour
 * enregistrer un montant dans le state.
 */

export function formatCurrency(amount, options = {}) {
  const { showSign = false, emptyLabel = "—" } = options;

  // Un montant absent est différent d'un montant de 0 €.
  if (amount === null || amount === undefined) {
    return emptyLabel;
  }

  return roundCurrency(amount).toLocaleString(currencyLocale, {
    style: "currency",
    currency: currencyCode,
    signDisplay: showSign ? "exceptZero" : "auto",
  });
}

/*==================================================
  4. CONVERSION ET VALIDATION DES MONTANTS
==================================================*/

/**
 * Convertit une valeur numérique ou textuelle
 * en montant financier.
 *
 * @param {string|number|null} value - Valeur à convertir
 * @param {Object} options - Options de validation
 * @param {boolean} options.allowEmpty - Autoriser un montant absent
 * @param {boolean} options.allowNegative - Autoriser un montant négatif
 * @returns {number|null} Montant converti et arrondi
 *
 * Une valeur invalide déclenche une erreur.
 * Le module appelant devra gérer cette erreur.
 */

export function parseCurrency(value, options = {}) {
  const { allowEmpty = false, allowNegative = false } = options;

  // Vérifier l'absence de valeur avant la conversion.
  // Number("") retournerait 0, ce qui ferait perdre
  // la distinction entre un champ vide et un zéro.

  const isEmpty =
    value === null ||
    value === undefined ||
    (typeof value === "string" && value.trim() === "");

  if (isEmpty) {
    if (allowEmpty) {
      return null;
    }

    throw new Error("Un montant doit être renseigné.");
  }

  // Accepter uniquement les nombres et les chaînes
  // de caractères représentant un montant décimal.

  if (typeof value !== "string" && typeof value !== "number") {
    throw new TypeError("Le montant renseigné est invalide.");
  }

  const normalizedValue =
    typeof value === "string" ? value.trim().replace(",", ".") : value;

  if (
    typeof normalizedValue === "string" &&
    !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalizedValue)
  ) {
    throw new Error("Le montant renseigné est invalide.");
  }

  const amount = Number(normalizedValue);

  if (!Number.isFinite(amount)) {
    throw new Error("Le montant renseigné est invalide.");
  }

  // Les prix et les frais saisis par l'utilisateur
  // ne peuvent normalement pas être négatifs.

  if (!allowNegative && amount < 0) {
    throw new Error("Le montant ne peut pas être négatif.");
  }

  return roundCurrency(amount);
}
