/*==================================================
  MODULE : photoStorage.js

  RESPONSABILITÉS :
  - Identifier l'utilisateur authentifié.
  - Construire les chemins des fichiers.
  - Téléverser les photographies optimisées.
  - Générer des URL signées pour leur consultation.
  - Mettre temporairement ces URL en cache.
  - Supprimer les fichiers photographiques.

  Ce module :
  - Ne modifie pas le state.
  - Ne gère pas les métadonnées photographiques.
  - Ne génère aucun élément HTML.
  - Ne déclenche aucune sauvegarde du state.
==================================================*/

import { supabase } from "../supabase.js";

/*==================================================
  1. CONFIGURATION
==================================================*/

const BUCKET_NAME = "photos";

const SIGNED_URL_DURATION = 3600;

// Renouveler les URL avant leur expiration.
const CACHE_SAFETY_MARGIN = 60;

// Cache temporaire, uniquement en mémoire.
const signedUrlCache = new Map();

let cacheGeneration = 0;

/*==================================================
  2. AUTHENTIFICATION
==================================================*/

/**
 * Retourne l'utilisateur authentifié.
 *
 * Retourne null en mode invité.
 * Une erreur réseau reste une erreur.
 */
export async function getPhotoUser() {
  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();

  if (sessionError) {
    throw sessionError;
  }

  if (!session) {
    return null;
  }

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error) {
    throw error;
  }

  return user ?? null;
}

/**
 * Vérifie qu'un utilisateur est authentifié.
 *
 * @param {string} expectedUserId
 */
async function requirePhotoUser(expectedUserId) {
  const user = await getPhotoUser();

  if (!user) {
    throw new Error("Tu dois être connecté pour utiliser les photographies.");
  }

  if (expectedUserId && user.id !== expectedUserId) {
    throw new Error("Le compte utilisateur a changé pendant l'opération.");
  }

  return user;
}

/*==================================================
  3. CONSTRUCTION ET VALIDATION DES CHEMINS
==================================================*/

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Construit le chemin d'une photographie.
 *
 * Format :
 * utilisateur-uuid/photo-uuid.webp
 */
export function buildPhotoStoragePath(userId, photoId) {
  if (!UUID_PATTERN.test(userId) || !UUID_PATTERN.test(photoId)) {
    throw new Error("Les identifiants photographiques sont invalides.");
  }

  return `${userId}/${photoId}.webp`;
}

/**
 * Vérifie qu'un chemin correspond au format attendu
 * et appartient à l'utilisateur concerné.
 *
 * Cette vérification complète les politiques RLS,
 * mais ne les remplace jamais.
 */
function validateStoragePath(storagePath, userId) {
  if (typeof storagePath !== "string") {
    throw new Error("Le chemin photographique est invalide.");
  }

  const parts = storagePath.split("/");

  if (parts.length !== 2 || parts[0] !== userId) {
    throw new Error("Cette photographie n'appartient pas au compte connecté.");
  }

  const filename = parts[1];

  if (
    !filename.endsWith(".webp") ||
    !UUID_PATTERN.test(filename.slice(0, -5))
  ) {
    throw new Error("Le nom du fichier photographique est invalide.");
  }
}

/*==================================================
  4. TÉLÉVERSEMENT
==================================================*/

/**
 * Téléverse une photographie déjà optimisée.
 *
 * Aucun remplacement de fichier n'est autorisé.
 *
 * @param {Object} params
 * @param {string} params.photoId
 * @param {Blob} params.blob
 * @param {string} params.userId
 * @returns {Promise<string>} Chemin du fichier
 */
export async function uploadPhotoFile({ photoId, blob, userId }) {
  const user = await requirePhotoUser(userId);

  if (
    !(blob instanceof Blob) ||
    blob.type !== "image/webp" ||
    blob.size === 0 ||
    blob.size > 5_000_000
  ) {
    throw new Error("Le fichier photographique optimisé est invalide.");
  }

  const storagePath = buildPhotoStoragePath(user.id, photoId);

  const { error } = await supabase.storage
    .from(BUCKET_NAME)
    .upload(storagePath, blob, {
      contentType: "image/webp",
      cacheControl: "3600",
      upsert: false,
    });

  if (error) {
    console.error("Erreur de téléversement photographique :", error);

    throw error;
  }

  return storagePath;
}

/*==================================================
  5. CONSULTATION DES PHOTOGRAPHIES
==================================================*/

/**
 * Génère ou récupère une URL signée.
 *
 * Les URL ne sont jamais enregistrées dans le state.
 *
 * @param {string} storagePath
 * @returns {Promise<string>}
 */
export async function getPhotoUrl(storagePath) {
  const generation = cacheGeneration;

  const user = await requirePhotoUser();

  validateStoragePath(storagePath, user.id);

  if (generation !== cacheGeneration) {
    throw new Error("La session utilisateur a changé.");
  }

  const now = Date.now();

  const cached = signedUrlCache.get(storagePath);

  // Réutiliser une URL encore valide.
  if (cached && cached.expiresAt > now) {
    return cached.url;
  }

  // Supprimer une ancienne entrée expirée.
  signedUrlCache.delete(storagePath);

  const { data, error } = await supabase.storage
    .from(BUCKET_NAME)
    .createSignedUrl(storagePath, SIGNED_URL_DURATION);

  if (error || !data?.signedUrl) {
    console.error("Erreur de consultation photographique :", error);

    throw error ?? new Error("Impossible de charger cette photographie.");
  }

  // Ne pas alimenter le cache si le compte
  // a changé pendant la requête.
  if (generation !== cacheGeneration) {
    throw new Error("La session utilisateur a changé.");
  }

  signedUrlCache.set(storagePath, {
    url: data.signedUrl,

    expiresAt: now + (SIGNED_URL_DURATION - CACHE_SAFETY_MARGIN) * 1000,
  });

  return data.signedUrl;
}

/*==================================================
  6. SUPPRESSION DES FICHIERS
==================================================*/

/**
 * Supprime un fichier photographique.
 *
 * Attention :
 * cette fonction ne supprime pas ses métadonnées.
 *
 * Elle sera appelée par le module métier photos.js.
 */
export async function deletePhotoFile(storagePath, expectedUserId) {
  const user = await requirePhotoUser(expectedUserId);

  validateStoragePath(storagePath, user.id);

  const { error } = await supabase.storage
    .from(BUCKET_NAME)
    .remove([storagePath]);

  if (error) {
    console.error("Erreur de suppression photographique :", error);

    throw error;
  }

  signedUrlCache.delete(storagePath);
}

/*==================================================
  7. GESTION DU CACHE
==================================================*/

/**
 * Vide intégralement le cache photographique.
 *
 * Invalide également les requêtes de consultation
 * encore en cours.
 */
export function clearPhotoUrlCache() {
  cacheGeneration++;
  signedUrlCache.clear();
}

// Empêcher la réutilisation des URL mises en cache
// lors d'un changement de compte.

let currentUserId = null;

supabase.auth.onAuthStateChange((event, session) => {
  const nextUserId = session?.user?.id ?? null;

  if (event === "SIGNED_OUT" || nextUserId !== currentUserId) {
    clearPhotoUrlCache();
  }

  currentUserId = nextUserId;
});
