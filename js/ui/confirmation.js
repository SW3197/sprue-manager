/*==================================================
  MODULE : confirmation.js

  RESPONSABILITÉS :
  - Présenter une demande de confirmation
  - Afficher les conséquences d'une action
  - Présenter des questions d'arbitrage
  - Collecter les réponses de l'utilisateur
  - Retourner la décision au module appelant

  IMPORTANT :
  Ce module ne modifie jamais le state.
  Il n'analyse aucune dépendance.
  Il ne contient aucune règle métier.

  Il utilise modals.js pour gérer l'affichage.
==================================================*/

/*==================================================
  1. IMPORTS
==================================================*/

import { openModal, closeModal } from "./modals.js";

/*==================================================
  2. DEMANDE DE CONFIRMATION
==================================================*/

/**
 * Affiche une modale de confirmation et attend
 * la décision de l'utilisateur.
 *
 * @param {Object} options - Configuration
 * @param {string} options.title - Titre
 * @param {string} options.message - Message explicatif
 * @param {string[]} options.consequences - Conséquences
 * @param {Object[]} options.questions - Arbitrages
 * @param {string} options.confirmLabel - Texte du bouton
 * @param {string} options.cancelLabel - Texte d'annulation
 * @param {boolean} options.danger - Action destructive
 *
 * @returns {Promise<Object>} Décision de l'utilisateur
 *
 * FORMAT DU RÉSULTAT :
 *
 * {
 *   confirmed: true ou false,
 *   answers: {
 *     questionId: réponse
 *   }
 * }
 */

export function requestConfirmation({
  title = "Confirmation",
  message = "",
  consequences = [],
  questions = [],
  confirmLabel = "Confirmer",
  cancelLabel = "Annuler",
  danger = false,
} = {}) {
  // Vérifier la configuration avant d'ouvrir la modale.

  validateQuestions(questions);

  return new Promise((resolve) => {
    /*----------------------------------------------
      A. VARIABLES INTERNES
    ----------------------------------------------*/

    // Contiendra le résultat final de la demande.
    // Tant que l'utilisateur n'a pas confirmé,
    // la décision est considérée comme négative.

    let result = {
      confirmed: false,
      answers: {},
    };

    // Registre des champs de réponse.

    const questionFields = new Map();

    /*----------------------------------------------
      B. CONSTRUCTION DU FORMULAIRE
    ----------------------------------------------*/

    const form = document.createElement("form");

    form.classList.add("confirmation-form");

    /*----------------------------------------------
      C. TITRE ET MESSAGE EXPLICATIF
    ----------------------------------------------*/

    const heading = document.createElement("h2");

    heading.classList.add("confirmation-title");
    heading.textContent = title;

    form.appendChild(heading);

    if (message) {
      const description = document.createElement("p");

      description.classList.add("confirmation-message");
      description.textContent = message;

      form.appendChild(description);
    }

    /*----------------------------------------------
      D. AFFICHAGE DES CONSÉQUENCES
    ----------------------------------------------*/

    if (consequences.length > 0) {
      const consequencesSection = createConsequencesSection(consequences);

      form.appendChild(consequencesSection);
    }

    /*----------------------------------------------
      E. QUESTIONS D'ARBITRAGE
    ----------------------------------------------*/

    if (questions.length > 0) {
      const questionsSection = document.createElement("section");

      questionsSection.classList.add("confirmation-questions");

      const questionsTitle = document.createElement("h3");

      questionsTitle.textContent = "Arbitrages nécessaires";

      questionsSection.appendChild(questionsTitle);

      questions.forEach((question) => {
        const questionField = createQuestionField(question);

        questionFields.set(question.id, questionField);

        questionsSection.appendChild(questionField.container);
      });

      form.appendChild(questionsSection);
    }

    /*----------------------------------------------
      F. BOUTONS D'ACTION
    ----------------------------------------------*/

    const actions = document.createElement("div");

    actions.classList.add("confirmation-actions");

    // Bouton d'annulation.

    const cancelButton = document.createElement("button");

    cancelButton.type = "button";
    cancelButton.textContent = cancelLabel;

    cancelButton.classList.add("confirmation-cancel-btn");

    // Bouton de confirmation.

    const confirmButton = document.createElement("button");

    confirmButton.type = "submit";
    confirmButton.textContent = confirmLabel;

    confirmButton.classList.add("confirmation-confirm-btn");

    if (danger) {
      confirmButton.classList.add("danger");
    }

    actions.append(cancelButton, confirmButton);

    form.appendChild(actions);

    /*----------------------------------------------
      G. VISIBILITÉ CONDITIONNELLE DES QUESTIONS
    ----------------------------------------------*/

    /**
     * Actualise les questions selon les réponses
     * déjà renseignées.
     *
     * Une question masquée est également désactivée.
     * Elle ne bloque donc pas la validation du
     * formulaire et sa réponse n'est pas collectée.
     */

    function updateQuestionsVisibility() {
      questions.forEach((question) => {
        const field = questionFields.get(question.id);

        let visible = true;

        // Certaines questions ne sont pertinentes
        // qu'en fonction d'une réponse précédente.

        if (question.visibleWhen) {
          const { questionId, value } = question.visibleWhen;

          const dependency = questionFields.get(questionId);

          visible =
            !dependency.container.hidden &&
            dependency.getValue() === String(value);
        }

        field.container.hidden = !visible;

        field.setDisabled(!visible);
      });
    }

    form.addEventListener("change", updateQuestionsVisibility);

    form.addEventListener("input", updateQuestionsVisibility);

    updateQuestionsVisibility();

    /*----------------------------------------------
      H. ANNULATION DE LA DEMANDE
    ----------------------------------------------*/

    cancelButton.addEventListener("click", () => {
      // Aucune réponse n'est conservée lorsque
      // l'utilisateur annule la demande.

      result = {
        confirmed: false,
        answers: {},
      };

      closeModal("cancelled");
    });

    /*----------------------------------------------
      I. CONFIRMATION DE LA DEMANDE
    ----------------------------------------------*/

    form.addEventListener("submit", (event) => {
      event.preventDefault();

      // Vérifier les contraintes HTML des champs :
      // required, min, max, step, etc.

      if (!form.reportValidity()) {
        return;
      }

      const answers = Object.fromEntries(
        Array.from(questionFields.entries())
          .filter(([, field]) => !field.container.hidden)
          .map(([id, field]) => [id, field.getValue()]),
      );

      // La décision est maintenant positive.
      // Les réponses sont transmises au module appelant.

      result = {
        confirmed: true,
        answers,
      };

      closeModal("confirmed");
    });

    /*----------------------------------------------
      J. OUVERTURE DE LA MODALE
    ----------------------------------------------*/

    const modal = openModal(form, {
      // Une demande de confirmation nécessite
      // une décision explicite de l'utilisateur.

      closable: false,

      className: "confirmation-modal",

      // La Promise est résolue lors de la fermeture.
      //
      // Si la modale est fermée par le programme
      // ou remplacée, la demande est annulée.

      onClose: (reason) => {
        if (reason === "confirmed") {
          resolve(result);
        } else {
          resolve({
            confirmed: false,
            answers: {},
          });
        }
      },
    });

    modal.setAttribute("aria-label", title);
  });
}

/*==================================================
  3. CONSTRUCTION DE LA LISTE DES CONSÉQUENCES
==================================================*/

/**
 * Construit une section présentant les conséquences
 * de l'action envisagée.
 *
 * @param {string[]} consequences - Conséquences
 * @returns {HTMLElement} Section construite
 */

function createConsequencesSection(consequences) {
  const section = document.createElement("section");

  section.classList.add("confirmation-consequences");

  const title = document.createElement("h3");

  title.textContent = "Conséquences";

  const list = document.createElement("ul");

  consequences.forEach((consequence) => {
    const item = document.createElement("li");

    // textContent évite d'interpréter les noms
    // ou les notes utilisateur comme du HTML.

    item.textContent = consequence;

    list.appendChild(item);
  });

  section.append(title, list);

  return section;
}

/*==================================================
  4. CONSTRUCTION DES QUESTIONS D'ARBITRAGE
==================================================*/

/**
 * Construit une question et ses champs de réponse.
 *
 * TYPES DE QUESTIONS DISPONIBLES :
 * - radio : choix unique parmi plusieurs options
 * - select : liste déroulante
 * - number : saisie numérique
 * - text : saisie textuelle
 *
 * @param {Object} question - Configuration
 * @returns {Object} Contrôleur de la question
 *
 * Les réponses sont retournées sous forme de chaînes.
 * Leur conversion relève du module métier.
 */

function createQuestionField(question) {
  const {
    id,
    label,
    description = "",
    type = "radio",
    options = [],
    defaultValue = "",
    required = true,
    min,
    max,
    step,
    placeholder = "",
  } = question;

  /*----------------------------------------------
    A. CONTENEUR DE LA QUESTION
  ----------------------------------------------*/

  const container = document.createElement("fieldset");

  container.classList.add("confirmation-question");

  const legend = document.createElement("legend");

  legend.textContent = label;

  container.appendChild(legend);

  if (description) {
    const descriptionElement = document.createElement("p");

    descriptionElement.classList.add("confirmation-question-description");

    descriptionElement.textContent = description;

    container.appendChild(descriptionElement);
  }

  const fields = [];

  /*----------------------------------------------
    B. QUESTION À CHOIX UNIQUE
  ----------------------------------------------*/

  if (type === "radio") {
    options.forEach((option) => {
      const optionLabel = document.createElement("label");

      optionLabel.classList.add("confirmation-option");

      const input = document.createElement("input");

      input.type = "radio";
      input.name = `confirmation-${id}`;
      input.value = String(option.value);
      input.required = required;

      input.checked = String(option.value) === String(defaultValue);

      const optionText = document.createElement("span");

      optionText.textContent = option.label;

      optionLabel.append(input, optionText);

      container.appendChild(optionLabel);

      fields.push(input);
    });
  }

  /*----------------------------------------------
    C. LISTE DÉROULANTE
  ----------------------------------------------*/

  if (type === "select") {
    const select = document.createElement("select");

    select.name = `confirmation-${id}`;
    select.required = required;

    // Permettre l'absence de choix initial.

    const emptyOption = document.createElement("option");

    emptyOption.value = "";
    emptyOption.textContent = "Sélectionner une réponse";

    select.appendChild(emptyOption);

    options.forEach((option) => {
      const optionElement = document.createElement("option");

      optionElement.value = String(option.value);
      optionElement.textContent = option.label;

      select.appendChild(optionElement);
    });

    select.value = String(defaultValue);

    select.setAttribute("aria-label", label);

    container.appendChild(select);

    fields.push(select);
  }

  /*----------------------------------------------
    D. SAISIE NUMÉRIQUE OU TEXTUELLE
  ----------------------------------------------*/

  if (type === "number" || type === "text") {
    const input = document.createElement("input");

    input.type = type;
    input.name = `confirmation-${id}`;

    input.required = required;
    input.value = String(defaultValue);
    input.placeholder = placeholder;

    input.setAttribute("aria-label", label);

    // Les contraintes numériques sont facultatives.
    // Elles sont définies par le module appelant.

    if (type === "number") {
      if (min !== undefined) input.min = String(min);
      if (max !== undefined) input.max = String(max);
      if (step !== undefined) input.step = String(step);
    }

    container.appendChild(input);

    fields.push(input);
  }

  /*----------------------------------------------
    E. RÉCUPÉRATION DE LA RÉPONSE
  ----------------------------------------------*/

  function getValue() {
    if (type === "radio") {
      const checkedField = fields.find((field) => field.checked);

      return checkedField?.value ?? "";
    }

    return fields[0]?.value ?? "";
  }

  /*----------------------------------------------
    F. ACTIVATION OU DÉSACTIVATION DES CHAMPS
  ----------------------------------------------*/

  function setDisabled(disabled) {
    fields.forEach((field) => {
      field.disabled = disabled;
    });
  }

  /*----------------------------------------------
    G. CONTRÔLEUR DE LA QUESTION
  ----------------------------------------------*/

  return {
    container,
    getValue,
    setDisabled,
  };
}

/*==================================================
  5. VALIDATION DE LA CONFIGURATION
==================================================*/

/**
 * Vérifie que les questions fournies sont cohérentes.
 *
 * Cette validation concerne la configuration de
 * l'interface, pas les réponses de l'utilisateur.
 *
 * Elle permet notamment de détecter :
 * - Les identifiants manquants ou dupliqués
 * - Les types de questions non supportés
 * - Les listes d'options vides
 * - Les dépendances entre questions invalides
 */

function validateQuestions(questions) {
  if (!Array.isArray(questions)) {
    throw new TypeError("Les questions doivent être fournies dans un tableau.");
  }

  const knownIds = new Set();

  const supportedTypes = ["radio", "select", "number", "text"];

  questions.forEach((question) => {
    const { id, label, type = "radio", options, visibleWhen } = question;

    if (typeof id !== "string" || id.trim() === "" || knownIds.has(id)) {
      throw new Error("Identifiant de question manquant ou dupliqué.");
    }

    if (typeof label !== "string" || !label.trim()) {
      throw new Error(`La question ${id} doit posséder un intitulé.`);
    }

    if (!supportedTypes.includes(type)) {
      throw new Error(`Type de question non supporté : ${type}`);
    }

    if (
      (type === "radio" || type === "select") &&
      (!Array.isArray(options) || options.length === 0)
    ) {
      throw new Error(`La question ${id} doit posséder des options.`);
    }

    // Une question conditionnelle doit dépendre
    // d'une question déclarée précédemment.
    //
    // Cette règle évite les dépendances circulaires
    // et garantit l'ordre de mise à jour.

    if (visibleWhen && !knownIds.has(visibleWhen.questionId)) {
      throw new Error(`Dépendance invalide pour la question ${id}.`);
    }

    knownIds.add(id);
  });
}
