/*==================================================
  MODULE : photos.js

  RESPONSABILITÉS :
  - Construire les métadonnées photographiques.
  - Rechercher et trier les photographies.
  - Gérer leurs rattachements.
  - Déterminer les photographies de couverture.
  - Gérer les catégories photographiques.
  - Préparer les opérations de suppression.

  Les fichiers physiques sont exclusivement gérés
  par le service photoStorage.js.
==================================================*/

import { state } from "../state.js";

import { saveState, getPersistenceGeneration } from "../storage.js";

import { optimizeImage } from "../utils/imageProcessing.js";

import {
  buildPhotoStoragePath,
  getPhotoUser,
  uploadPhotoFile,
  deletePhotoFile,
} from "../services/photoStorage.js";

/*==================================================
  1. CONFIGURATION
==================================================*/

// Correspondance entre les types de rattachement,
// les propriétés photographiques et le state.

const LINK_TYPES = {
  unit: {
    photoProperty: "unitIds",
    stateProperty: "units",
  },

  hobbySession: {
    photoProperty: "hobbySessionIds",
    stateProperty: "hobbySessions",
  },

  event: {
    photoProperty: "eventIds",
    stateProperty: "events",
  },
};

/*==================================================
  2. FONCTIONS INTERNES
==================================================*/

/**
 * Nettoie une valeur textuelle facultative.
 */
function normalizeText(value) {
  return String(value ?? "").trim();
}

/**
 * Normalise un tableau d'identifiants.
 * Supprime notamment les doublons.
 */
function normalizeIds(ids = []) {
  if (!Array.isArray(ids)) {
    throw new Error("La liste des identifiants est invalide.");
  }

  if (ids.some((id) => typeof id !== "string" || !id.trim())) {
    throw new Error("Un identifiant de rattachement est invalide.");
  }

  return [...new Set(ids)];
}

/**
 * Retourne la configuration d'un rattachement.
 */
function getLinkConfiguration(type) {
  if (!Object.hasOwn(LINK_TYPES, type)) {
    throw new Error("Le type de rattachement photographique est invalide.");
  }

  return LINK_TYPES[type];
}

/**
 * Vérifie que les entités rattachées existent.
 */
function validateLinkedIds(type, ids) {
  const { stateProperty } = getLinkConfiguration(type);

  const existingIds = new Set(state[stateProperty].map((entity) => entity.id));

  for (const id of ids) {
    if (!existingIds.has(id)) {
      throw new Error(
        "Une entité associée à la photographie " + "n'existe plus.",
      );
    }
  }
}

/**
 * Vérifie l'existence d'une catégorie.
 * null représente la catégorie virtuelle
 * "Sans catégorie".
 */
function validateCategoryId(categoryId) {
  if (categoryId === null) {
    return;
  }

  if (!getPhotoCategoryById(categoryId)) {
    throw new Error("La catégorie photographique n'existe pas.");
  }
}

/**
 * Normalise un nom pour détecter les doublons.
 */
function normalizeCategoryName(name) {
  return normalizeText(name).replace(/\s+/g, " ").toLocaleLowerCase("fr");
}

/*==================================================
  3. CONSTRUCTION DES MÉTADONNÉES
==================================================*/

/**
 * Construit une nouvelle entité photographique.
 *
 * Cette fonction ne modifie pas le state
 * et ne téléverse aucun fichier.
 */
export function createPhotoMetadata({
  photoId = crypto.randomUUID(),
  userId,

  title = "",
  description = "",
  categoryId = null,

  unitIds = [],
  hobbySessionIds = [],
  eventIds = [],

  width,
  height,
  sizeBytes,
}) {
  const normalizedUnitIds = normalizeIds(unitIds);

  const normalizedSessionIds = normalizeIds(hobbySessionIds);

  const normalizedEventIds = normalizeIds(eventIds);

  validateLinkedIds("unit", normalizedUnitIds);

  validateLinkedIds("hobbySession", normalizedSessionIds);

  validateLinkedIds("event", normalizedEventIds);

  validateCategoryId(categoryId);

  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    !Number.isInteger(sizeBytes) ||
    width <= 0 ||
    height <= 0 ||
    sizeBytes <= 0
  ) {
    throw new Error(
      "Les caractéristiques de la photographie " + "sont invalides.",
    );
  }

  return {
    id: photoId,

    storagePath: buildPhotoStoragePath(userId, photoId),

    title: normalizeText(title),
    description: normalizeText(description),
    categoryId,

    uploadedAt: new Date().toISOString(),

    unitIds: normalizedUnitIds,
    hobbySessionIds: normalizedSessionIds,
    eventIds: normalizedEventIds,

    width,
    height,
    sizeBytes,
  };
}

/*==================================================
  4. CONSULTATION DES PHOTOGRAPHIES
==================================================*/

/**
 * Recherche une photographie par son identifiant.
 */
export function getPhotoById(photoId) {
  return state.photos.find((photo) => photo.id === photoId) ?? null;
}

/**
 * Trie les photographies de la plus récente
 * à la plus ancienne, sans modifier le state.
 */
export function sortPhotosByDate(photos = []) {
  return [...photos].sort((a, b) => {
    const dateA = Date.parse(a.uploadedAt);
    const dateB = Date.parse(b.uploadedAt);

    const validDateA = Number.isFinite(dateA);
    const validDateB = Number.isFinite(dateB);

    // Les dates invalides sont placées à la fin.
    if (!validDateA && !validDateB) {
      return 0;
    }

    if (!validDateA) {
      return 1;
    }

    if (!validDateB) {
      return -1;
    }

    return dateB - dateA;
  });
}

/**
 * Retourne toutes les photographies.
 */
export function getAllPhotos() {
  return sortPhotosByDate(state.photos);
}

/**
 * Retourne les photographies associées
 * à une entité donnée.
 */
export function getPhotosByLink(type, entityId) {
  const { photoProperty } = getLinkConfiguration(type);

  const photos = state.photos.filter((photo) =>
    (photo[photoProperty] ?? []).includes(entityId),
  );

  return sortPhotosByDate(photos);
}

/**
 * Retourne les photographies d'une unité.
 */
export function getPhotosByUnitId(unitId) {
  return getPhotosByLink("unit", unitId);
}

/**
 * Retourne les photographies d'une session hobby.
 */
export function getPhotosByHobbySessionId(sessionId) {
  return getPhotosByLink("hobbySession", sessionId);
}

/**
 * Retourne les photographies d'un événement.
 */
export function getPhotosByEventId(eventId) {
  return getPhotosByLink("event", eventId);
}

/**
 * Retourne les photographies d'une catégorie.
 *
 * null permet de consulter les photographies
 * sans catégorie.
 */
export function getPhotosByCategoryId(categoryId) {
  const photos = state.photos.filter(
    (photo) => (photo.categoryId ?? null) === categoryId,
  );

  return sortPhotosByDate(photos);
}

/**
 * Retourne la photographie de couverture d'une unité.
 *
 * La photographie la plus récemment ajoutée
 * est automatiquement sélectionnée.
 */
export function getUnitCoverPhoto(unitId) {
  return getPhotosByUnitId(unitId)[0] ?? null;
}

/*==================================================
  5. MODIFICATION DES MÉTADONNÉES
==================================================*/

/**
 * Modifie les informations descriptives.
 *
 * Ne modifie jamais :
 * - L'identifiant.
 * - Le chemin du fichier.
 * - La date de téléversement.
 * - Les caractéristiques techniques.
 * - Les rattachements.
 *
 * Ne déclenche aucune sauvegarde.
 */
export function updatePhotoMetadata(photoId, changes = {}) {
  const photo = getPhotoById(photoId);

  if (!photo) {
    throw new Error("La photographie n'existe pas.");
  }

  // Valider avant toute modification.
  if (Object.hasOwn(changes, "categoryId")) {
    validateCategoryId(changes.categoryId);
  }

  if (Object.hasOwn(changes, "title")) {
    photo.title = normalizeText(changes.title);
  }

  if (Object.hasOwn(changes, "description")) {
    photo.description = normalizeText(changes.description);
  }

  if (Object.hasOwn(changes, "categoryId")) {
    photo.categoryId = changes.categoryId;
  }

  return photo;
}

/*==================================================
  6. GESTION DES RATTACHEMENTS
==================================================*/

/**
 * Remplace les rattachements d'un type donné.
 *
 * Un tableau vide est autorisé.
 * La photographie est conservée.
 */
export function setPhotoLinks(photoId, type, entityIds) {
  const photo = getPhotoById(photoId);

  if (!photo) {
    throw new Error("La photographie n'existe pas.");
  }

  const { photoProperty } = getLinkConfiguration(type);

  const normalizedIds = normalizeIds(entityIds);

  validateLinkedIds(type, normalizedIds);

  photo[photoProperty] = normalizedIds;

  return photo;
}

/**
 * Ajoute un rattachement sans supprimer
 * les rattachements existants.
 */
export function addPhotoLink(photoId, type, entityId) {
  const photo = getPhotoById(photoId);

  if (!photo) {
    throw new Error("La photographie n'existe pas.");
  }

  const { photoProperty } = getLinkConfiguration(type);

  return setPhotoLinks(photoId, type, [
    ...(photo[photoProperty] ?? []),
    entityId,
  ]);
}

/**
 * Retire un rattachement individuel.
 *
 * Ne supprime jamais la photographie.
 */
export function removePhotoLink(photoId, type, entityId) {
  const photo = getPhotoById(photoId);

  if (!photo) {
    throw new Error("La photographie n'existe pas.");
  }

  const { photoProperty } = getLinkConfiguration(type);

  photo[photoProperty] = (photo[photoProperty] ?? []).filter(
    (id) => id !== entityId,
  );

  return photo;
}

/**
 * Retire des rattachements dans toutes
 * les photographies concernées.
 *
 * Utilisé notamment lors de la suppression
 * définitive d'une unité ou d'une session.
 *
 * Le paramètre targetState permet de travailler
 * sur une copie indépendante du state.
 *
 * Retourne les identifiants des photographies
 * effectivement modifiées.
 */
export function removeEntityPhotoLinks(type, entityIds, targetState = state) {
  const { photoProperty } = getLinkConfiguration(type);

  const removedIds = new Set(normalizeIds(entityIds));

  const affectedPhotoIds = [];

  for (const photo of targetState.photos ?? []) {
    const previousIds = photo[photoProperty] ?? [];

    const nextIds = previousIds.filter((id) => !removedIds.has(id));

    if (nextIds.length !== previousIds.length) {
      photo[photoProperty] = nextIds;

      affectedPhotoIds.push(photo.id);
    }
  }

  return affectedPhotoIds;
}

/*==================================================
  7. GESTION DES CATÉGORIES
==================================================*/

/**
 * Recherche une catégorie par son identifiant.
 */
export function getPhotoCategoryById(categoryId) {
  return (
    state.photoCategories.find((category) => category.id === categoryId) ?? null
  );
}

/**
 * Retourne les catégories par ordre alphabétique.
 *
 * La catégorie virtuelle "Sans catégorie"
 * n'est pas enregistrée dans le state.
 */
export function getPhotoCategories() {
  return [...state.photoCategories].sort((a, b) =>
    a.name.localeCompare(b.name, "fr", {
      sensitivity: "base",
    }),
  );
}

/**
 * Vérifie la validité et l'unicité d'un nom.
 */
function validateCategoryName(name, excludedCategoryId = null) {
  const normalizedName = normalizeCategoryName(name);

  if (!normalizedName) {
    throw new Error("Le nom de la catégorie est obligatoire.");
  }

  if (normalizedName === "sans catégorie") {
    throw new Error("Ce nom est réservé à la catégorie " + "Sans catégorie.");
  }

  const duplicate = state.photoCategories.some(
    (category) =>
      category.id !== excludedCategoryId &&
      normalizeCategoryName(category.name) === normalizedName,
  );

  if (duplicate) {
    throw new Error("Une catégorie porte déjà ce nom.");
  }
}

/**
 * Crée une catégorie photographique.
 */
export function createPhotoCategory(name) {
  const cleanedName = normalizeText(name);

  validateCategoryName(cleanedName);

  const category = {
    id: crypto.randomUUID(),
    name: cleanedName,
  };

  state.photoCategories.push(category);

  return category;
}

/**
 * Renomme une catégorie existante.
 */
export function renamePhotoCategory(categoryId, name) {
  const category = getPhotoCategoryById(categoryId);

  if (!category) {
    throw new Error("La catégorie photographique n'existe pas.");
  }

  const cleanedName = normalizeText(name);

  validateCategoryName(cleanedName, categoryId);

  category.name = cleanedName;

  return category;
}

/**
 * Supprime une catégorie.
 *
 * Les photographies sont conservées et
 * deviennent des photographies sans catégorie.
 */
export function deletePhotoCategory(categoryId) {
  const category = getPhotoCategoryById(categoryId);

  if (!category) {
    throw new Error("La catégorie photographique n'existe pas.");
  }

  const affectedPhotoIds = [];

  for (const photo of state.photos) {
    if (photo.categoryId === categoryId) {
      photo.categoryId = null;

      affectedPhotoIds.push(photo.id);
    }
  }

  state.photoCategories = state.photoCategories.filter(
    (item) => item.id !== categoryId,
  );

  return affectedPhotoIds;
}

/*==================================================
  8. AJOUT COMPLET D'UNE PHOTOGRAPHIE
==================================================*/

/**
 * Vérifie que le contexte de données et le compte
 * correspondent toujours à l'opération initiale.
 */
async function verifyPhotoContext(userId, generation) {
  const user = await getPhotoUser();

  if (user?.id !== userId || generation !== getPersistenceGeneration()) {
    throw new Error(
      "Le contexte utilisateur a changé " +
        "pendant l'opération photographique.",
    );
  }
}

/**
 * Tente de supprimer un fichier téléversé
 * dont les métadonnées n'ont pas été enregistrées.
 *
 * Cette opération peut échouer, notamment
 * si l'utilisateur s'est déconnecté.
 */
async function cleanupUploadedPhoto(storagePath, userId) {
  try {
    await deletePhotoFile(storagePath, userId);

    return true;
  } catch (error) {
    console.error(
      "Impossible de nettoyer le fichier photographique :",
      storagePath,
      error,
    );

    return false;
  }
}

/**
 * Optimise, téléverse et enregistre une photographie.
 *
 * Les rattachements sont facultatifs.
 *
 * @param {Object} params
 * @param {File} params.file
 * @returns {Promise<Object>}
 */
export async function addPhoto({
  file,

  title = "",
  description = "",
  categoryId = null,

  unitIds = [],
  hobbySessionIds = [],
  eventIds = [],
}) {
  /*----------------------------------------------
    A. VÉRIFICATION DU COMPTE
  ----------------------------------------------*/

  const generation = getPersistenceGeneration();

  const user = await getPhotoUser();

  if (!user) {
    throw new Error("Connecte-toi pour ajouter une photographie.");
  }

  const userId = user.id;

  if (generation !== getPersistenceGeneration()) {
    throw new Error("Le contexte utilisateur a changé.");
  }

  const photoId = crypto.randomUUID();

  /*----------------------------------------------
    B. OPTIMISATION DU FICHIER
  ----------------------------------------------*/

  const optimizedImage = await optimizeImage(file);

  await verifyPhotoContext(userId, generation);

  /*----------------------------------------------
    C. PRÉPARATION DES MÉTADONNÉES
  ----------------------------------------------*/

  const photo = createPhotoMetadata({
    photoId,
    userId,

    title,
    description,
    categoryId,

    unitIds,
    hobbySessionIds,
    eventIds,

    width: optimizedImage.width,
    height: optimizedImage.height,
    sizeBytes: optimizedImage.sizeBytes,
  });

  /*----------------------------------------------
    D. TÉLÉVERSEMENT DU FICHIER
  ----------------------------------------------*/

  await uploadPhotoFile({
    photoId,
    userId,
    blob: optimizedImage.blob,
  });

  /*----------------------------------------------
    E. VÉRIFICATION APRÈS TÉLÉVERSEMENT
  ----------------------------------------------*/

  try {
    await verifyPhotoContext(userId, generation);

    // Une entité peut avoir été supprimée
    // pendant le téléversement.

    validateLinkedIds("unit", photo.unitIds);

    validateLinkedIds("hobbySession", photo.hobbySessionIds);

    validateLinkedIds("event", photo.eventIds);

    validateCategoryId(photo.categoryId);
  } catch (error) {
    const cleaned = await cleanupUploadedPhoto(photo.storagePath, userId);

    if (!cleaned) {
      throw new Error(
        "L'ajout a été interrompu et le fichier " +
          "téléversé n'a pas pu être nettoyé.",
        { cause: error },
      );
    }

    throw error;
  }

  /*----------------------------------------------
    F. AJOUT DES MÉTADONNÉES
  ----------------------------------------------*/

  photo.uploadedAt = new Date().toISOString();

  state.photos.push(photo);

  let saveRequest;

  try {
    // La sauvegarde locale est synchrone.
    // La sauvegarde cloud retourne une Promise.
    saveRequest = saveState();
  } catch (error) {
    // Retirer uniquement la photographie concernée.
    state.photos = state.photos.filter((item) => item.id !== photo.id);

    // Rétablir le state local si possible.
    try {
      await saveState();
    } catch (rollbackError) {
      console.error("Échec de restauration du state :", rollbackError);
    }

    const cleaned = await cleanupUploadedPhoto(photo.storagePath, userId);

    throw new Error(
      cleaned
        ? "Impossible d'enregistrer la photographie."
        : "Échec de sauvegarde et de nettoyage du fichier.",
      { cause: error },
    );
  }

  /*----------------------------------------------
    G. CONFIRMATION DE LA SAUVEGARDE CLOUD
  ----------------------------------------------*/

  let saveResult;

  try {
    saveResult = await saveRequest;
  } catch (error) {
    saveResult = {
      status: "error",
      error,
    };
  }

  // Ne pas actualiser l'interface d'un autre compte.
  if (generation !== getPersistenceGeneration()) {
    return {
      status: "interrupted",
      photoId,
    };
  }

  if (saveResult.status === "saved") {
    return {
      status: "saved",
      photo,
    };
  }

  // En cas d'incertitude, conserver le fichier
  // et les métadonnées locales.
  return {
    status: "pending",
    photo,
    error: saveResult.error ?? null,
  };
}

/*==================================================
  9. NOUVELLE TENTATIVE DE SAUVEGARDE
==================================================*/

/**
 * Retente la sauvegarde des métadonnées
 * sans téléverser une seconde fois le fichier.
 */
export async function retryPhotoSave(photoId) {
  const generation = getPersistenceGeneration();

  const photo = getPhotoById(photoId);

  if (!photo) {
    throw new Error("La photographie n'existe plus.");
  }

  const user = await getPhotoUser();

  if (!user) {
    throw new Error("Connecte-toi pour sauvegarder la photographie.");
  }

  if (generation !== getPersistenceGeneration()) {
    return { status: "interrupted" };
  }

  if (photo.storagePath !== buildPhotoStoragePath(user.id, photo.id)) {
    throw new Error(
      "Cette photographie n'appartient pas " + "au compte connecté.",
    );
  }

  const result = await saveState();

  if (generation !== getPersistenceGeneration()) {
    return { status: "interrupted" };
  }

  return {
    status: result.status === "saved" ? "saved" : "pending",

    photo,
    error: result.error ?? null,
  };
}
