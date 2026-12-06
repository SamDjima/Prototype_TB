// Types partagés côté backend.

// Miroir de l'énuméré SQL action_historique (db/schema.sql).
export type action_historique =
  | 'CREATION'
  | 'MODIFICATION'
  | 'CHANGEMENT_STATUT'
  | 'VALIDATION'
  | 'REJET'
  | 'SUPPRESSION'
  | 'CONNEXION'
  | 'PUBLICATION'
  | 'CORRECTION'
  | 'ARRETE'
  | 'EXPORT'
  | 'IMPORT';
