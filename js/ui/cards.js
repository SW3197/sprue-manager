/*==================================================
  MODULE : cards.js

  RESPONSABILITÉS :
  - Construire les structures communes des cartes
  - Gérer leur ouverture et leur fermeture
  - Centraliser les animations associées

  Ce module ne connaît aucune donnée métier.
  Il ne modifie jamais le state et ne déclenche
  aucune sauvegarde.

  Le contenu des cartes est fourni par les vues.
==================================================*/

/*==================================================
  1. CONFIGURATION DES ANIMATIONS
==================================================*/

const animationSettings = {
  openingDuration: 350,
  closingDuration: 300,
  easing: "ease-in-out",
};

/*==================================================
  2. CRÉATION D'UNE CARTE DÉPLIABLE
==================================================*/

/**
 * Construit une carte dépliable à partir d'un résumé
 * et d'un contenu détaillé.
 *
 * @param {Object} options - Configuration de la carte
 * @param {HTMLElement} options.summary - Élément summary
 * @param {HTMLElement} options.content - Contenu détaillé
 * @param {string} options.className - Classes CSS
 * @param {boolean} options.initiallyOpen - État initial
 * @returns {HTMLDetailsElement} Carte construite
 *
 * IMPORTANT :
 * La carte est retournée mais n'est pas ajoutée
 * automatiquement au DOM.
 * Cette responsabilité appartient à la vue appelante.
 */

export function createExpandableCard({
  summary,
  content,
  className = "",
  initiallyOpen = false,
}) {
  // Vérifier que les éléments fournis sont compatibles
  // avec la structure HTML native d'une carte details.

  if (!(summary instanceof HTMLElement) || summary.tagName !== "SUMMARY") {
    throw new TypeError("Le résumé de la carte doit être un élément summary.");
  }

  if (!(content instanceof HTMLElement)) {
    throw new TypeError("Le contenu de la carte doit être un élément HTML.");
  }

  // Création du conteneur principal.

  const card = document.createElement("details");

  card.classList.add("expandable-card");

  // Ajouter les classes spécifiques fournies par la vue.
  // Plusieurs classes peuvent être séparées par des espaces.

  const additionalClasses = className.split(/\s+/).filter(Boolean);

  card.classList.add(...additionalClasses);

  // Assemblage des éléments HTML.

  card.append(summary, content);

  // Définir l'état initial de la carte.

  card.open = initiallyOpen;

  // Activer les animations d'ouverture et de fermeture.

  setupExpandableCardAnimation(card, summary, content);

  return card;
}

/*==================================================
  3. ANIMATION DES CARTES DÉPLIABLES
==================================================*/

/**
 * Configure l'animation d'ouverture et de fermeture.
 *
 * @param {HTMLDetailsElement} card - Carte concernée
 * @param {HTMLElement} summary - Résumé de la carte
 * @param {HTMLElement} content - Contenu détaillé
 *
 * Cette fonction est interne au module.
 * Elle est appelée automatiquement lors de la
 * création d'une carte dépliable.
 */

function setupExpandableCardAnimation(card, summary, content) {
  let animation = null;

  summary.addEventListener("click", (event) => {
    /*----------------------------------------------
      A. INTERCEPTION DU COMPORTEMENT NATIF
    ----------------------------------------------*/

    // Empêcher le navigateur d'ouvrir ou de fermer
    // immédiatement la carte sans animation.

    event.preventDefault();

    // Ignorer les nouveaux clics tant qu'une
    // animation est en cours.

    if (animation) {
      return;
    }

    const isOpening = !card.open;

    /*----------------------------------------------
      B. ACCESSIBILITÉ
    ----------------------------------------------*/

    // Respecter les préférences de l'utilisateur
    // concernant la réduction des animations.

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    // Prévoir également un comportement fonctionnel
    // si le navigateur ne supporte pas card.animate().

    if (prefersReducedMotion || typeof card.animate !== "function") {
      card.open = isOpening;
      return;
    }

    /*----------------------------------------------
      C. MESURE DE LA HAUTEUR INITIALE
    ----------------------------------------------*/

    const startHeight = card.getBoundingClientRect().height;

    /*----------------------------------------------
      D. MESURE DE LA HAUTEUR CIBLE
    ----------------------------------------------*/

    // Lors d'une ouverture, rendre le contenu
    // accessible afin de pouvoir mesurer sa hauteur.

    if (isOpening) {
      card.open = true;
    }

    // Calculer la hauteur totale des bordures.

    const borderHeight = card.offsetHeight - card.clientHeight;

    // Hauteur de la carte lorsqu'elle est fermée.

    const closedHeight = summary.getBoundingClientRect().height + borderHeight;

    // Hauteur de la carte lorsqu'elle est ouverte.
    //
    // On utilise directement l'élément content,
    // sans rechercher une classe CSS spécifique
    // aux transactions.

    const openHeight = closedHeight + content.scrollHeight;

    // Déterminer la hauteur à atteindre.

    const endHeight = isOpening ? openHeight : closedHeight;

    /*----------------------------------------------
      E. LANCEMENT DE L'ANIMATION
    ----------------------------------------------*/

    // Fixer explicitement la hauteur initiale.

    card.style.height = `${startHeight}px`;

    animation = card.animate(
      [{ height: `${startHeight}px` }, { height: `${endHeight}px` }],
      {
        duration: isOpening
          ? animationSettings.openingDuration
          : animationSettings.closingDuration,

        easing: animationSettings.easing,
        fill: "forwards",
      },
    );

    /*----------------------------------------------
      F. FIN DE L'ANIMATION
    ----------------------------------------------*/

    animation.onfinish = () => {
      // Appliquer l'état définitif de la carte.

      card.open = isOpening;

      // Libérer l'animation terminée.

      animation.cancel();
      animation = null;

      // Rendre à la carte sa hauteur naturelle.
      // Son contenu pourra ainsi évoluer librement,
      // notamment lors du passage en mode édition.

      card.style.height = "";
    };
  });
}
