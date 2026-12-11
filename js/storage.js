/*==================================================
  MODULE : storage.js

  RESPONSABILITÉS :
  - Sauvegarder et charger le state local.
  - Sauvegarder et charger le state distant.
  - Sérialiser les sauvegardes cloud.
  - Invalider les opérations devenues obsolètes.
==================================================*/

import { state } from "./state.js";
import { supabase } from "./supabase.js";

import {
  normalizeUnits,
  normalizeCollectionFilters,
} from "./utils/stateNormalization.js";

/*==================================================
  1. CONFIGURATION
==================================================*/

const STORAGE_KEY = "sprue-manager-state";

let cloudSaveQueue = Promise.resolve();

// Change lorsque le contexte de données est remplacé
// ou que la session utilisateur change.
let persistenceGeneration = 0;

let currentUserId = null;

/*==================================================
  2. CONTEXTE DE PERSISTANCE
==================================================*/

export function getPersistenceGeneration() {
  return persistenceGeneration;
}

supabase.auth.onAuthStateChange((event, session) => {
  const nextUserId = session?.user?.id ?? null;

  if (event === "SIGNED_OUT" || nextUserId !== currentUserId) {
    persistenceGeneration++;
  }

  currentUserId = nextUserId;
});

/*==================================================
  3. CONSTRUCTION DES DONNÉES
==================================================*/

/**
 * Construit un instantané indépendant du state.
 *
 * Les filtres d'affichage ne sont pas sauvegardés
 * dans Supabase.
 */
function createCloudSnapshot() {
  return structuredClone({
    units: state.units,
    transactions: state.transactions,
    wishlist: state.wishlist,
    hobbySessions: state.hobbySessions,
    goals: state.goals,
    events: state.events,
    photos: state.photos,
    photoCategories: state.photoCategories,
  });
}

/**
 * Applique des données précédemment sauvegardées.
 *
 * Invalide les opérations associées à l'ancien state.
 */
function applyStoredData(data) {
  persistenceGeneration++;

  state.units = normalizeUnits(data.units ?? []);

  state.transactions = data.transactions ?? [];
  state.wishlist = data.wishlist ?? [];
  state.hobbySessions = data.hobbySessions ?? [];
  state.goals = data.goals ?? [];
  state.events = data.events ?? [];

  state.photos = data.photos ?? [];
  state.photoCategories = data.photoCategories ?? [];
}

/*==================================================
  4. SAUVEGARDE LOCALE
==================================================*/

export function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));

  return saveStateToCloud();
}

/*==================================================
  5. CHARGEMENT LOCAL
==================================================*/

export function loadState() {
  const savedState = localStorage.getItem(STORAGE_KEY);

  if (!savedState) {
    return;
  }

  const parsedState = JSON.parse(savedState);

  applyStoredData(parsedState);

  state.filters = normalizeCollectionFilters(parsedState.filters);

  state.filters.ownershipStatus = "owned";
}

/*==================================================
  6. EXÉCUTION D'UNE SAUVEGARDE CLOUD
==================================================*/

/**
 * Sauvegarde un instantané pour un utilisateur donné.
 *
 * Cette fonction est exclusivement appelée
 * depuis la file d'attente.
 */
async function persistCloudSnapshot({
  snapshot,
  generation,
  sessionRequest,
  expectedUserId,
}) {
  try {
    const {
      data: { session },
      error: sessionError,
    } = await sessionRequest;

    if (sessionError) {
      return {
        status: "error",
        error: sessionError,
      };
    }

    if (generation !== persistenceGeneration) {
      return { status: "cancelled" };
    }

    const userId = session?.user?.id ?? null;

    if (expectedUserId && userId !== expectedUserId) {
      return { status: "cancelled" };
    }

    if (!userId) {
      return { status: "guest" };
    }

    // Vérifier l'identité réelle avant l'écriture.
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError) {
      return {
        status: "error",
        error: userError,
      };
    }

    if (user?.id !== userId || generation !== persistenceGeneration) {
      return { status: "cancelled" };
    }

    const { error } = await supabase.from("app_state").upsert({
      user_id: userId,
      data: snapshot,
      updated_at: new Date().toISOString(),
    });

    if (error) {
      console.error("Erreur de sauvegarde cloud :", error);

      return {
        status: "error",
        error,
      };
    }

    return { status: "saved" };
  } catch (error) {
    console.error("Erreur de sauvegarde cloud :", error);

    return {
      status: "error",
      error,
    };
  }
}

/*==================================================
  7. FILE D'ATTENTE DES SAUVEGARDES
==================================================*/

export function saveStateToCloud(expectedUserId = null) {
  // Capturer les données immédiatement,
  // avant d'attendre les sauvegardes précédentes.
  const snapshot = createCloudSnapshot();

  const generation = persistenceGeneration;

  // Demander la session dès la création
  // de l'opération de sauvegarde.
  const sessionRequest = supabase.auth.getSession().catch((error) => ({
    data: { session: null },
    error,
  }));

  cloudSaveQueue = cloudSaveQueue
    .catch((error) => {
      console.error("Erreur de sauvegarde précédente :", error);
    })
    .then(() =>
      persistCloudSnapshot({
        snapshot,
        generation,
        sessionRequest,
        expectedUserId,
      }),
    );

  return cloudSaveQueue;
}

/*==================================================
  8. CHARGEMENT CLOUD
==================================================*/

export async function loadStateFromCloud() {
  try {
    const generation = persistenceGeneration;

    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return "error";
    }

    const { data, error } = await supabase
      .from("app_state")
      .select("data, updated_at")
      .eq("user_id", user.id)
      .maybeSingle();

    if (error) {
      console.error("Erreur de chargement cloud :", error);

      return "error";
    }

    if (generation !== persistenceGeneration) {
      return "error";
    }

    if (!data) {
      return "empty";
    }

    applyStoredData(data.data);

    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));

    return "loaded";
  } catch (error) {
    console.error("Erreur de chargement cloud :", error);

    return "error";
  }
}

/*==================================================
  9. RÉINITIALISATION LOCALE
==================================================*/

export function clearLocalState() {
  persistenceGeneration++;

  localStorage.removeItem(STORAGE_KEY);

  state.units = [];
  state.transactions = [];
  state.wishlist = [];
  state.hobbySessions = [];
  state.goals = [];
  state.events = [];

  state.photos = [];
  state.photoCategories = [];

  state.filters = normalizeCollectionFilters();
}
