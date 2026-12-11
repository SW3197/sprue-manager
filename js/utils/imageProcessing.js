/*==================================================
  MODULE : imageProcessing.js

  RESPONSABILITÉS :
  - Décoder une image sélectionnée par l'utilisateur.
  - Redimensionner l'image si nécessaire.
  - Convertir et compresser l'image au format WebP.
  - Retourner le fichier optimisé et ses dimensions.

  Ce module :
  - Ne modifie pas le state.
  - Ne communique pas avec Supabase.
  - Ne déclenche aucune sauvegarde.
  - Ne gère aucun élément de l'interface utilisateur.
==================================================*/

/*==================================================
  1. CONFIGURATION
==================================================*/

// Dimension maximale du côté le plus long.
const MAX_DIMENSION = 1920;

// Qualité de compression WebP.
const WEBP_QUALITY = 0.85;

// Taille maximale autorisée après optimisation.
// Correspond à la limite du bucket Supabase.
const MAX_OUTPUT_SIZE = 5_000_000;

const OUTPUT_MIME_TYPE = "image/webp";

/*==================================================
  2. DÉCODAGE DE L'IMAGE
==================================================*/

/**
 * Charge une image depuis un fichier local.
 *
 * L'URL temporaire est libérée après utilisation.
 *
 * @param {File} file
 * @returns {Promise<HTMLImageElement>}
 */
function loadImage(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();

    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(image);
    };

    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);

      reject(
        new Error(
          "Impossible de lire cette image. " +
            "Son format est peut-être incompatible.",
        ),
      );
    };

    image.src = objectUrl;
  });
}

/*==================================================
  3. CALCUL DES DIMENSIONS
==================================================*/

/**
 * Calcule les dimensions de l'image optimisée
 * en conservant ses proportions.
 *
 * Une petite image n'est jamais agrandie.
 *
 * @param {number} width
 * @param {number} height
 * @returns {Object}
 */
function calculateDimensions(width, height) {
  const longestSide = Math.max(width, height);

  const scale = Math.min(1, MAX_DIMENSION / longestSide);

  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/*==================================================
  4. CONVERSION AU FORMAT WEBP
==================================================*/

/**
 * Convertit le contenu d'un canvas en fichier WebP.
 *
 * @param {HTMLCanvasElement} canvas
 * @returns {Promise<Blob>}
 */
function canvasToWebp(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("La compression de l'image a échoué."));

          return;
        }

        // Certains navigateurs peuvent retourner
        // un autre format si WebP est indisponible.
        if (blob.type !== OUTPUT_MIME_TYPE) {
          reject(
            new Error(
              "Ce navigateur ne permet pas " + "la conversion au format WebP.",
            ),
          );

          return;
        }

        resolve(blob);
      },
      OUTPUT_MIME_TYPE,
      WEBP_QUALITY,
    );
  });
}

/*==================================================
  5. OPTIMISATION COMPLÈTE
==================================================*/

/**
 * Optimise une photographie avant son stockage.
 *
 * @param {File} file - Fichier original.
 * @returns {Promise<Object>}
 */
export async function optimizeImage(file) {
  /*----------------------------------------------
    A. VALIDATION DU FICHIER
  ----------------------------------------------*/

  if (!(file instanceof File) || file.size === 0) {
    throw new Error("Le fichier sélectionné est invalide.");
  }

  /*----------------------------------------------
    B. CHARGEMENT DE L'IMAGE
  ----------------------------------------------*/

  const image = await loadImage(file);

  const originalWidth = image.naturalWidth;
  const originalHeight = image.naturalHeight;

  if (!originalWidth || !originalHeight) {
    throw new Error("Les dimensions de l'image sont invalides.");
  }

  /*----------------------------------------------
    C. CALCUL DES DIMENSIONS FINALES
  ----------------------------------------------*/

  const { width, height } = calculateDimensions(originalWidth, originalHeight);

  /*----------------------------------------------
    D. CRÉATION DU CANVAS
  ----------------------------------------------*/

  const canvas = document.createElement("canvas");

  canvas.width = width;
  canvas.height = height;

  try {
    const context = canvas.getContext("2d");

    if (!context) {
      throw new Error("Impossible d'initialiser le traitement de l'image.");
    }

    /*--------------------------------------------
      E. REDIMENSIONNEMENT
    --------------------------------------------*/

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";

    context.drawImage(image, 0, 0, width, height);

    /*--------------------------------------------
      F. COMPRESSION
    --------------------------------------------*/

    const blob = await canvasToWebp(canvas);

    if (blob.size > MAX_OUTPUT_SIZE) {
      throw new Error("L'image reste trop volumineuse après optimisation.");
    }

    /*--------------------------------------------
      G. RÉSULTAT
    --------------------------------------------*/

    return {
      blob,
      width,
      height,
      sizeBytes: blob.size,
      mimeType: blob.type,
    };
  } finally {
    // Libérer les ressources du canvas,
    // même en cas d'échec du traitement.
    canvas.width = 0;
    canvas.height = 0;
  }
}
