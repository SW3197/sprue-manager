/*==================================================
  ÉTAT GLOBAL DE L'APPLICATION

  Contient les données métier de Sprue Manager
  ainsi que les filtres de la Collection.
==================================================*/

export const state = {
  units: [],
  transactions: [],
  wishlist: [],
  hobbySessions: [],
  goals: [],
  events: [],

  // Métadonnées des photographies.
  // Les fichiers sont stockés dans Supabase Storage.
  photos: [],

  // Catégories personnalisables de la Photothèque.
  // "Sans catégorie" est représentée par categoryId: null.
  photoCategories: [],

  filters: {
    game: "all",
    status: "all",
    ownershipStatus: "owned",
  },
};
