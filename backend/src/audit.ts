import type { PoolClient } from 'pg';
import type { action_historique } from './types.js';

// Insère une entrée dans le journal d'audit (historique).
// Accepte un client de transaction pour rester atomique avec l'opération métier.
export async function journaliser(
  client: PoolClient,
  params: {
    table: string;
    enregistrementId: string | null;
    action: action_historique;
    utilisateurId: string | null;
    ancienStatut?: string | null;
    nouveauStatut?: string | null;
    details?: Record<string, unknown> | null;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO historique
       (table_concernee, enregistrement_id, action, utilisateur_id, ancien_statut, nouveau_statut, details)
     VALUES ($1, $2, $3, $4::uuid, $5, $6, $7)`,
    [
      params.table,
      params.enregistrementId,
      params.action,
      params.utilisateurId,
      params.ancienStatut ?? null,
      params.nouveauStatut ?? null,
      params.details ? JSON.stringify(params.details) : null,
    ],
  );
}
