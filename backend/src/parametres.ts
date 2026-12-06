// =============================================================================
// Paramètres simples modifiables sans déploiement (table parametres — lot C).
// Chaque clé connue a son schéma de validation : aucune clé libre n'est acceptée.
// =============================================================================
import type { PoolClient } from 'pg';
import { z } from 'zod';

type Executeur = Pick<PoolClient, 'query'>;

export const PARAMETRES_CONNUS = {
  nno_delai_instruction_jours: z.coerce.number().int().min(1).max(180),
  nno_delai_signature_jours: z.coerce.number().int().min(1).max(180),
  delai_validation_entite_jours: z.coerce.number().int().min(1).max(180),
  delai_validation_dso_jours: z.coerce.number().int().min(1).max(180),
  delai_escalade_jours: z.coerce.number().int().min(1).max(180),
} as const;
export type CleParametre = keyof typeof PARAMETRES_CONNUS;

export const DEFAUTS: Record<CleParametre, number> = {
  nno_delai_instruction_jours: 15,
  nno_delai_signature_jours: 7,
  delai_validation_entite_jours: 15,
  delai_validation_dso_jours: 15,
  delai_escalade_jours: 7,
};

// Valeur entière d'un paramètre ; valeur par défaut si absente ou invalide.
export async function lireParametreEntier(db: Executeur, cle: CleParametre): Promise<number> {
  const { rows } = await db.query(`SELECT valeur FROM parametres WHERE cle = $1`, [cle]);
  const v = PARAMETRES_CONNUS[cle].safeParse(rows[0]?.valeur);
  return v.success ? v.data : DEFAUTS[cle];
}
