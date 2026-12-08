/*==================================================
  MODULE : dates.js

  RESPONSABILITÉS :
  - Obtenir la date locale du jour
  - Vérifier et convertir les dates
  - Formater les dates pour l'affichage
  - Comparer les dates
  - Trier chronologiquement des données

  CONVENTIONS :
  - Date connue : "YYYY-MM-DD"
  - Date inconnue : null

  Ce module est indépendant du state et du DOM.
==================================================*/

/*==================================================
  1. DATE DU JOUR
==================================================*/

/**
 * Retourne la date locale du jour au format YYYY-MM-DD.
 *
 * @returns {string} Date du jour
 *
 * Utilise le fuseau horaire local de l'utilisateur,
 * et non le fuseau horaire UTC.
 */

export function getTodayDate() {
  const today = new Date();

  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

/*==================================================
  2. VALIDATION DES DATES
==================================================*/

/**
 * Vérifie qu'une date respecte le format YYYY-MM-DD
 * et correspond à une véritable date du calendrier.
 *
 * @param {string} value - Date à vérifier
 * @returns {boolean} Validité de la date
 */

export function isValidDate(value) {
  if (typeof value !== "string") {
    return false;
  }

  // Vérification du format attendu.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  // Vérification de l'existence réelle de la date.
  const date = new Date(`${value}T00:00:00.000Z`);

  if (Number.isNaN(date.getTime())) {
    return false;
  }

  // JavaScript peut corriger automatiquement certaines
  // dates impossibles. Cette comparaison les détecte.
  return (
    value.slice(0, 4) !== "0000" && date.toISOString().slice(0, 10) === value
  );
}

/*==================================================
  3. CONVERSION DES DATES
==================================================*/

/**
 * Valide une date issue d'un formulaire.
 *
 * @param {string|null} value - Date saisie
 * @param {Object} options - Options de validation
 * @param {boolean} options.allowEmpty - Autoriser
 * une date inconnue
 * @returns {string|null} Date validée
 *
 * Une date invalide déclenche une erreur.
 */

export function parseDate(value, options = {}) {
  const { allowEmpty = false } = options;

  const normalizedValue = typeof value === "string" ? value.trim() : value;

  const isEmpty =
    normalizedValue === null ||
    normalizedValue === undefined ||
    normalizedValue === "";

  // Une date inconnue est représentée par null.
  if (isEmpty) {
    if (allowEmpty) {
      return null;
    }

    throw new Error("Une date doit être renseignée.");
  }

  if (!isValidDate(normalizedValue)) {
    throw new Error("La date renseignée est invalide.");
  }

  return normalizedValue;
}

/*==================================================
  4. FORMATAGE DES DATES
==================================================*/

/**
 * Transforme une date en texte destiné à l'affichage.
 *
 * @param {string|null} value - Date à afficher
 * @param {Object} options - Options de formatage
 * @param {string} options.emptyLabel - Texte affiché
 * lorsque la date est inconnue
 * @returns {string} Date formatée
 *
 * Cette fonction ne modifie pas la date d'origine.
 */

export function formatDate(value, options = {}) {
  const { emptyLabel = "Date inconnue" } = options;

  if (value === null || value === undefined || value === "") {
    return emptyLabel;
  }

  // Une donnée invalide ne doit pas être confondue
  // avec une date volontairement inconnue.
  if (!isValidDate(value)) {
    return "Date invalide";
  }

  const [year, month, day] = value.split("-");

  return `${day}/${month}/${year}`;
}

/*==================================================
  5. COMPARAISON DES DATES
==================================================*/

/**
 * Compare deux dates connues.
 *
 * @param {string} dateA - Première date
 * @param {string} dateB - Deuxième date
 * @returns {number}
 * -1 : dateA précède dateB
 *  0 : les dates sont identiques
 *  1 : dateA est postérieure à dateB
 *
 * Les dates inconnues ne peuvent pas être comparées
 * chronologiquement par cette fonction.
 */

export function compareDates(dateA, dateB) {
  if (!isValidDate(dateA) || !isValidDate(dateB)) {
    throw new Error("Impossible de comparer des dates invalides ou inconnues.");
  }

  if (dateA === dateB) {
    return 0;
  }

  return dateA < dateB ? -1 : 1;
}

/*==================================================
  6. TRI CHRONOLOGIQUE
==================================================*/

/**
 * Trie un tableau d'objets selon leur date.
 *
 * @param {Object[]} items - Tableau à trier
 * @param {Object} options - Options de tri
 * @param {string} options.direction - "asc" ou "desc"
 * @param {string} options.dateKey - Propriété contenant la date
 * @param {string} options.createdAtKey - Propriété
 * utilisée pour départager les dates identiques
 * @returns {Object[]} Nouveau tableau trié
 *
 * RÈGLES :
 * - Les dates inconnues ou invalides restent à la fin.
 * - Les dates identiques sont départagées par createdAt.
 * - Le tableau d'origine n'est jamais modifié.
 */

export function sortByDate(items, options = {}) {
  const {
    direction = "desc",
    dateKey = "date",
    createdAtKey = "createdAt",
  } = options;

  if (direction !== "asc" && direction !== "desc") {
    throw new Error("Le sens de tri doit être asc ou desc.");
  }

  const multiplier = direction === "asc" ? 1 : -1;

  // Création d'une copie pour ne pas modifier
  // directement l'ordre des données dans le state.

  return [...items].sort((a, b) => {
    const dateA = a[dateKey];
    const dateB = b[dateKey];

    const hasDateA = isValidDate(dateA);
    const hasDateB = isValidDate(dateB);

    // Les dates inconnues restent toujours à la fin,
    // indépendamment du sens de tri sélectionné.

    if (!hasDateA && hasDateB) {
      return 1;
    }

    if (hasDateA && !hasDateB) {
      return -1;
    }

    // Comparaison des dates lorsqu'elles sont connues.

    if (hasDateA && hasDateB) {
      const comparison = compareDates(dateA, dateB);

      if (comparison !== 0) {
        return comparison * multiplier;
      }
    }

    // Départager les dates identiques ou inconnues
    // grâce à la date de création de l'enregistrement.

    const createdA = Date.parse(a[createdAtKey] ?? "");
    const createdB = Date.parse(b[createdAtKey] ?? "");

    const hasCreatedA = Number.isFinite(createdA);
    const hasCreatedB = Number.isFinite(createdB);

    if (hasCreatedA && !hasCreatedB) {
      return -1;
    }

    if (!hasCreatedA && hasCreatedB) {
      return 1;
    }

    if (!hasCreatedA && !hasCreatedB) {
      return 0;
    }

    return (createdA - createdB) * multiplier;
  });
}
