/*==================================================
  MODULE : editMode.js

  RESPONSABILITÉS :
  - Gérer le cycle de vie du mode édition
  - Créer et conserver un brouillon indépendant
  - Gérer les boutons Modifier, Enregistrer et Annuler
  - Transmettre le brouillon pour validation
  - Gérer les erreurs d'enregistrement

  IMPORTANT :
  Ce module ne modifie jamais directement le state.
  Il ne contient aucune règle métier.

  La validation et l'enregistrement définitif
  relèvent du module appelant.
==================================================*/

/*==================================================
  1. CONFIGURATION DU MODE ÉDITION
==================================================*/

/**
 * Configure le mode édition d'une carte.
 *
 * @param {Object} options - Configuration
 * @param {HTMLElement} options.card - Carte concernée
 * @param {Object} options.data - Données originales
 * @param {Function} options.onRender - Fonction d'affichage
 * @param {Function} options.onSave - Fonction d'enregistrement
 * @param {Function} options.onError - Gestion des erreurs
 *
 * @returns {Object} Contrôleur du mode édition
 *
 * CONTRAT DE onSave :
 * - true : enregistrement réussi
 * - false : enregistrement refusé ou annulé
 * - Erreur : enregistrement impossible
 *
 * CONTRAT DE onRender :
 * Reçoit les données à afficher, l'état du mode
 * édition et le contrôleur.
 */

export function setupEditMode({
  card,
  data,
  onRender,
  onSave,
  onError = (error) => alert(error.message),
}) {
  /*----------------------------------------------
    A. VALIDATION DE LA CONFIGURATION
  ----------------------------------------------*/

  if (!(card instanceof HTMLElement)) {
    throw new TypeError("La carte fournie est invalide.");
  }

  if (!data || typeof data !== "object") {
    throw new TypeError("Les données fournies sont invalides.");
  }

  if (typeof onRender !== "function") {
    throw new TypeError("La fonction onRender est obligatoire.");
  }

  if (typeof onSave !== "function") {
    throw new TypeError("La fonction onSave est obligatoire.");
  }

  /*----------------------------------------------
    B. VARIABLES INTERNES
  ----------------------------------------------*/

  // Copie des données de référence.
  // Le module ne travaille jamais directement
  // sur l'objet original du state.

  let originalData = structuredClone(data);

  // Le brouillon n'existe que pendant l'édition.

  let draft = null;

  // Indique si la carte est en mode édition.

  let editing = false;

  // Empêche plusieurs enregistrements simultanés.

  let saving = false;

  /*================================================
    2. CRÉATION DES BOUTONS
  ================================================*/

  const editButton = document.createElement("button");

  editButton.type = "button";
  editButton.classList.add("edit-mode-edit-btn");

  const cancelButton = document.createElement("button");

  cancelButton.type = "button";
  cancelButton.classList.add("edit-mode-cancel-btn");

  cancelButton.textContent = "✕";
  cancelButton.title = "Annuler les modifications";
  cancelButton.setAttribute("aria-label", "Annuler les modifications");

  cancelButton.hidden = true;

  /*================================================
    3. MISE À JOUR DE L'INTERFACE
  ================================================*/

  /**
   * Actualise les boutons selon l'état de la carte.
   *
   * Le même bouton permet de passer du mode
   * consultation au mode édition, puis d'enregistrer.
   */

  function updateControls() {
    card.classList.toggle("editing", editing);
    card.classList.toggle("saving", saving);

    if (saving) {
      editButton.textContent = "…";
      editButton.title = "Enregistrement en cours";
    } else if (editing) {
      editButton.textContent = "✓";
      editButton.title = "Enregistrer les modifications";
    } else {
      editButton.textContent = "✎";
      editButton.title = "Modifier";
    }

    editButton.setAttribute("aria-label", editButton.title);

    cancelButton.hidden = !editing;

    // Pendant un enregistrement, empêcher
    // toute nouvelle action sur ces boutons.

    editButton.disabled = saving;
    cancelButton.disabled = saving;

    card.setAttribute("aria-busy", String(saving));
  }

  /**
   * Demande au module appelant de reconstruire
   * le contenu de la carte.
   *
   * En consultation, les données transmises sont
   * une copie des données de référence.
   *
   * En édition, les données transmises sont
   * celles du brouillon.
   */

  function render() {
    updateControls();

    const currentData = editing ? draft : structuredClone(originalData);

    onRender({
      data: currentData,
      isEditing: editing,
      controller,
    });
  }

  /*================================================
    4. ENTRÉE EN MODE ÉDITION
  ================================================*/

  /**
   * Crée un nouveau brouillon indépendant.
   *
   * Toute modification effectuée sur ce brouillon
   * reste sans conséquence sur les données du state.
   */

  function startEditing() {
    if (editing || saving) {
      return;
    }

    draft = structuredClone(originalData);

    editing = true;

    render();
  }

  /*================================================
    5. ANNULATION DES MODIFICATIONS
  ================================================*/

  /**
   * Abandonne intégralement le brouillon.
   *
   * Aucun enregistrement n'est déclenché.
   * Les données originales restent inchangées.
   */

  function cancelEditing() {
    if (!editing || saving) {
      return;
    }

    draft = null;

    editing = false;

    render();
  }

  /*================================================
    6. ENREGISTREMENT DES MODIFICATIONS
  ================================================*/

  /**
   * Transmet une copie du brouillon à onSave.
   *
   * Cette fonction est asynchrone afin de permettre
   * au module appelant d'attendre, par exemple,
   * la réponse à une modale de confirmation.
   *
   * Si onSave retourne false ou déclenche une erreur,
   * le brouillon reste disponible.
   */

  async function saveEditing() {
    if (!editing || saving) {
      return false;
    }

    saving = true;

    updateControls();

    let savedData;

    try {
      /*------------------------------------------
        A. PRÉPARATION DES DONNÉES
      ------------------------------------------*/

      // Transmettre des copies indépendantes pour
      // protéger le brouillon et les données de référence.

      const draftToSave = structuredClone(draft);
      const originalToSave = structuredClone(originalData);

      /*------------------------------------------
        B. DEMANDE D'ENREGISTREMENT
      ------------------------------------------*/

      const result = await onSave({
        draft: draftToSave,
        original: originalToSave,
      });

      /*------------------------------------------
        C. ENREGISTREMENT REFUSÉ OU ANNULÉ
      ------------------------------------------*/

      if (result === false) {
        return false;
      }

      if (result !== true) {
        throw new Error("La fonction onSave doit retourner true ou false.");
      }

      /*------------------------------------------
        D. ENREGISTREMENT VALIDÉ
      ------------------------------------------*/

      // Le module appelant peut avoir normalisé
      // les données transmises avant de les enregistrer.

      savedData = draftToSave;
    } catch (error) {
      /*------------------------------------------
        E. GESTION DES ERREURS
      ------------------------------------------*/

      // Ne pas supprimer le brouillon :
      // l'utilisateur doit pouvoir corriger sa saisie.

      onError(error);

      return false;
    } finally {
      // Réactiver les boutons, quel que soit
      // le résultat de la demande d'enregistrement.

      saving = false;

      updateControls();
    }

    /*--------------------------------------------
      F. FIN DU MODE ÉDITION
    --------------------------------------------*/

    originalData = savedData;

    draft = null;

    editing = false;

    // Certaines vues reconstruisent intégralement
    // leurs cartes après un enregistrement.
    //
    // Ne pas reconstruire une ancienne carte si
    // celle-ci a déjà été retirée du DOM.

    if (card.isConnected) {
      render();
    }

    return true;
  }

  /*================================================
    7. ACCÈS AU BROUILLON
  ================================================*/

  /**
   * Retourne le brouillon actuellement utilisé.
   *
   * @returns {Object|null}
   *
   * ATTENTION :
   * Il s'agit du véritable brouillon, pas d'une copie.
   * Le module appelant peut donc le modifier directement.
   */

  function getDraft() {
    return draft;
  }

  /**
   * Modifie le brouillon à partir d'une fonction.
   *
   * @param {Function} updater - Fonction de modification
   * @param {Object} options - Options d'affichage
   * @param {boolean} options.refresh - Actualiser la carte
   * @returns {boolean} Modification effectuée
   *
   * refresh = false permet notamment de modifier
   * une valeur pendant la saisie sans reconstruire
   * le formulaire à chaque caractère.
   */

  function updateDraft(updater, { refresh = true } = {}) {
    if (!editing || saving || !draft) {
      return false;
    }

    if (typeof updater !== "function") {
      throw new TypeError("La modification doit être une fonction.");
    }

    updater(draft);

    if (refresh) {
      render();
    }

    return true;
  }

  /*================================================
    8. ÉTAT DU MODE ÉDITION
  ================================================*/

  function isEditing() {
    return editing;
  }

  function isSaving() {
    return saving;
  }

  /*================================================
    9. ÉVÉNEMENTS DES BOUTONS
  ================================================*/

  editButton.addEventListener("click", () => {
    if (editing) {
      saveEditing();
    } else {
      startEditing();
    }
  });

  cancelButton.addEventListener("click", cancelEditing);

  /*================================================
    10. CONTRÔLEUR PUBLIC
  ================================================*/

  // Le contrôleur rassemble les éléments et les
  // fonctions accessibles au module appelant.
  //
  // Les variables internes restent privées.

  const controller = {
    editButton,
    cancelButton,

    startEditing,
    cancelEditing,
    saveEditing,

    getDraft,
    updateDraft,

    isEditing,
    isSaving,

    render,
  };

  /*================================================
    11. INITIALISATION
  ================================================*/

  // Premier affichage en mode consultation.

  render();

  return controller;
}
