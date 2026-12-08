/*==================================================
  MODULE : modals.js

  RESPONSABILITÉS :
  - Construire et afficher les modales
  - Gérer leur overlay
  - Gérer les demandes de fermeture
  - Autoriser ou interdire la fermeture manuelle
  - Notifier le module appelant lors de la fermeture

  Ce module ne contient aucune logique métier.
  Il ne modifie jamais le state.

  Une seule modale peut être ouverte à la fois.
==================================================*/

/*==================================================
  1. ÉTAT INTERNE DES MODALES
==================================================*/

// Indique si l'utilisateur peut fermer manuellement
// la modale actuellement ouverte.

let currentModalClosable = true;

// Fonction éventuellement appelée à la fermeture.

let currentModalOnClose = null;

// Référence vers la modale actuellement ouverte.

let currentModal = null;

/*==================================================
  2. OUVERTURE D'UNE MODALE
==================================================*/

/**
 * Construit et affiche une modale.
 *
 * @param {string|HTMLElement} content - Contenu
 * @param {Object} options - Configuration
 * @param {boolean} options.closable - Autoriser
 * la fermeture manuelle
 * @param {string} options.className - Classes CSS
 * supplémentaires
 * @param {Function|null} options.onClose - Fonction
 * appelée lors de la fermeture
 *
 * @returns {HTMLElement} Élément de la modale
 *
 * IMPORTANT :
 * L'ouverture d'une nouvelle modale ferme
 * automatiquement la précédente.
 */

export function openModal(content, options = {}) {
  /*----------------------------------------------
    A. RÉCUPÉRATION DE LA CONFIGURATION
  ----------------------------------------------*/

  const { closable = true, className = "", onClose = null } = options;

  const modalContainer = document.getElementById("modal-container");

  if (!modalContainer) {
    throw new Error("Le conteneur des modales est introuvable.");
  }

  if (typeof content !== "string" && !(content instanceof HTMLElement)) {
    throw new TypeError("Le contenu de la modale est invalide.");
  }

  if (onClose !== null && typeof onClose !== "function") {
    throw new TypeError("L'option onClose doit être une fonction.");
  }

  /*----------------------------------------------
    B. FERMETURE DE LA MODALE PRÉCÉDENTE
  ----------------------------------------------*/

  // Notifier correctement la modale précédente
  // avant de la remplacer.

  if (currentModal) {
    closeModal("replaced");
  }

  currentModalClosable = closable;
  currentModalOnClose = onClose;

  /*----------------------------------------------
    C. CRÉATION DE L'OVERLAY
  ----------------------------------------------*/

  const modalOverlay = document.createElement("div");

  modalOverlay.classList.add("modal-overlay");

  /*----------------------------------------------
    D. CRÉATION DE LA MODALE
  ----------------------------------------------*/

  const modal = document.createElement("div");

  modal.classList.add("modal");

  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");

  // Ajouter les éventuelles classes CSS spécifiques.

  const additionalClasses = className.split(/\s+/).filter(Boolean);

  modal.classList.add(...additionalClasses);

  /*----------------------------------------------
    E. CRÉATION DU BOUTON DE FERMETURE
  ----------------------------------------------*/

  // Certaines modales nécessitent une action
  // explicite de l'utilisateur avant leur fermeture.

  if (closable) {
    const closeButton = document.createElement("button");

    closeButton.type = "button";
    closeButton.id = "close-modal-btn";
    closeButton.textContent = "X";

    closeButton.title = "Fermer";

    closeButton.setAttribute("aria-label", "Fermer la fenêtre");

    closeButton.addEventListener("click", () => {
      requestCloseModal("button");
    });

    modal.appendChild(closeButton);
  }

  /*----------------------------------------------
    F. INSERTION DU CONTENU
  ----------------------------------------------*/

  // Compatibilité avec les anciennes vues :
  // elles transmettent généralement une chaîne HTML.
  //
  // Les nouvelles vues peuvent également fournir
  // un élément HTML construit avec createElement().
  //
  // IMPORTANT :
  // Ne jamais injecter directement des données
  // utilisateur non sécurisées dans une chaîne HTML.

  if (typeof content === "string") {
    modal.insertAdjacentHTML("beforeend", content);
  } else {
    modal.appendChild(content);
  }

  /*----------------------------------------------
    G. INSERTION DANS LE DOM
  ----------------------------------------------*/

  modalOverlay.appendChild(modal);

  modalContainer.replaceChildren(modalOverlay);

  currentModal = modal;

  /*----------------------------------------------
    H. CONFIGURATION DES ÉVÉNEMENTS
  ----------------------------------------------*/

  setupModalOverlay(modalOverlay, modal);

  return modal;
}

/*==================================================
  3. DEMANDE DE FERMETURE
==================================================*/

/**
 * Demande la fermeture de la modale actuelle.
 *
 * @param {string} reason - Origine de la demande
 * @returns {boolean} Fermeture effectuée
 *
 * Contrairement à closeModal(), cette fonction
 * respecte l'option closable.
 *
 * Elle doit notamment être utilisée par :
 * - Le bouton de fermeture
 * - Le clic sur l'overlay
 * - Le raccourci clavier Échap
 */

export function requestCloseModal(reason = "dismissed") {
  if (!currentModal || !currentModalClosable) {
    return false;
  }

  return closeModal(reason);
}

/*==================================================
  4. FERMETURE DIRECTE
==================================================*/

/**
 * Ferme directement la modale actuelle.
 *
 * @param {string} reason - Motif de la fermeture
 * @returns {boolean} Fermeture effectuée
 *
 * IMPORTANT :
 * Cette fonction ne tient pas compte de closable.
 *
 * Elle permet notamment de fermer une modale
 * après la validation d'un formulaire ou après
 * une décision explicite de l'utilisateur.
 */

export function closeModal(reason = "programmatic") {
  if (!currentModal) {
    return false;
  }

  /*----------------------------------------------
    A. RÉCUPÉRATION DE LA FONCTION DE RAPPEL
  ----------------------------------------------*/

  const onClose = currentModalOnClose;

  /*----------------------------------------------
    B. SUPPRESSION DE LA MODALE
  ----------------------------------------------*/

  const modalContainer = document.getElementById("modal-container");

  if (modalContainer) {
    modalContainer.replaceChildren();
  }

  /*----------------------------------------------
    C. RÉINITIALISATION DE L'ÉTAT INTERNE
  ----------------------------------------------*/

  // Réinitialiser les variables avant d'appeler
  // onClose, car cette fonction pourrait elle-même
  // provoquer l'ouverture d'une nouvelle modale.

  currentModal = null;
  currentModalClosable = true;
  currentModalOnClose = null;

  /*----------------------------------------------
    D. NOTIFICATION DU MODULE APPELANT
  ----------------------------------------------*/

  // La fonction de rappel ne sera exécutée
  // qu'une seule fois pour chaque fermeture.

  if (typeof onClose === "function") {
    onClose(reason);
  }

  return true;
}

/*==================================================
  5. GESTION DE L'OVERLAY
==================================================*/

/**
 * Configure les événements liés à l'overlay.
 *
 * @param {HTMLElement} modalOverlay - Overlay
 * @param {HTMLElement} modal - Modale concernée
 *
 * Cette fonction est interne au module.
 */

function setupModalOverlay(modalOverlay, modal) {
  // Un clic en dehors de la modale constitue
  // une demande de fermeture manuelle.

  modalOverlay.addEventListener("click", (event) => {
    if (event.target === modalOverlay) {
      requestCloseModal("overlay");
    }
  });

  // Empêcher les clics réalisés dans la modale
  // de se propager jusqu'à l'overlay.

  modal.addEventListener("click", (event) => {
    event.stopPropagation();
  });
}
