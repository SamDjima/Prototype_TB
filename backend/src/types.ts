// Types partagés côté backend.

export type action_historique =
  | 'CREATION'
  | 'MODIFICATION'
  | 'CHANGEMENT_STATUT'
  | 'VALIDATION'
  | 'REJET'
  | 'SUPPRESSION'
  | 'CONNEXION';
