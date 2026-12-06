// =============================================================================
// Contrôle d'accès aux données (complète le RBAC de rbac.ts).
//  • périmètre de LECTURE des projets selon le profil (§8 « Voir le registre ») ;
//  • appartenance à l'entité pour les actions d'ÉCRITURE (relue en base, jamais
//    déduite du seul jeton : un compte déplacé ou désactivé perd ses droits aussitôt) ;
//  • raccourci vers le DSO (auteur validateur ou entité d'une seule personne) ;
//  • masquage des champs NNO internes.
// =============================================================================
import type { PoolClient, QueryResultRow } from 'pg';
import { hasPermission, type Permission, type Role } from './rbac.js';
import type { AuthUser } from './middleware/auth.js';
import type { Acteur } from './workflow.js';

type Executeur = { query: PoolClient['query'] };

export const ROLES_MEMBRES: Role[] = ['declarant', 'validateur'];

export interface ActeurDb {
  id: string;
  role: Role;
  institution_id: string | null;
  actif: boolean;
}

// Relit l'acteur en base (institution et statut actif à jour).
export async function chargerActeur(db: Executeur, user: AuthUser): Promise<ActeurDb | null> {
  const { rows } = await db.query<ActeurDb & QueryResultRow>(
    `SELECT id, role, institution_id, actif FROM utilisateurs WHERE id = $1`,
    [user.id],
  );
  const a = rows[0];
  return a && a.actif ? a : null;
}

export function estMembreEntite(acteur: ActeurDb, institutionId: string | null): boolean {
  return ROLES_MEMBRES.includes(acteur.role) && !!institutionId && acteur.institution_id === institutionId;
}

// Vue « workflow » de l'acteur pour un objet rattaché à l'entité institutionId.
export function acteurWorkflow(acteur: ActeurDb, institutionId: string | null): Acteur {
  return {
    id: acteur.id,
    permissions: (p: Permission) => hasPermission(acteur.role, p),
    membreEntite: estMembreEntite(acteur, institutionId),
  };
}

// Raccourci vers le DSO (§6, §7.1, §9) : l'auteur est validateur, ou l'entité ne
// compte qu'une seule personne active (déclarant ou validateur).
export async function raccourciDso(db: Executeur, institutionId: string, auteurId: string): Promise<boolean> {
  const { rows } = await db.query<{ role_auteur: Role | null; membres: string } & QueryResultRow>(
    `SELECT (SELECT role FROM utilisateurs WHERE id = $2) AS role_auteur,
            (SELECT count(*) FROM utilisateurs
              WHERE institution_id = $1 AND actif AND role IN ('declarant', 'validateur')) AS membres`,
    [institutionId, auteurId],
  );
  const r = rows[0];
  return r.role_auteur === 'validateur' || Number(r.membres) <= 1;
}

// -----------------------------------------------------------------------------
// Périmètre de lecture des projets — renvoie une condition SQL (alias `a`) et
// ajoute ses paramètres à `params`.
//   • tous (Admin, DSO, DG)  : tout le registre, sauf les brouillons non soumis d'autrui ;
//   • bailleur               : projets actifs qu'il finance ou cofinance ;
//   • consultation           : projets actifs (registre en lecture seule) ;
//   • membres d'entité       : projets de leur entité (brouillons d'autrui exclus)
//                              + option « lecture sectorielle » (projets actifs de leurs secteurs).
// -----------------------------------------------------------------------------
export function perimetreProjets(user: Pick<AuthUser, 'id' | 'role'>, params: unknown[], a = 'p'): string {
  // Le paramètre « moi » n'est ajouté que s'il est utilisé : PostgreSQL refuse un
  // paramètre déclaré mais absent de la requête (type indéterminable).
  if (hasPermission(user.role, 'registre:read:public') && !hasPermission(user.role, 'registre:read:all')) {
    return `${a}.statut_registre = 'Actif'`;
  }
  if (!['registre:read:all', 'registre:read:bailleur', 'registre:read:own'].some((x) => hasPermission(user.role, x as Permission))) {
    return 'FALSE';
  }
  params.push(user.id);
  const me = `$${params.length}::uuid`;
  const sansBrouillonsAutrui = `NOT (${a}.statut_registre = 'Brouillon' AND ${a}.date_soumission IS NULL
                                     AND ${a}.cree_par IS DISTINCT FROM ${me})`;
  if (hasPermission(user.role, 'registre:read:all')) return sansBrouillonsAutrui;
  if (hasPermission(user.role, 'registre:read:bailleur')) {
    // Projets qu'il finance ou COFINANCE (lot B, §9).
    return `(${a}.statut_registre = 'Actif'
             AND EXISTS (SELECT 1 FROM projet_financements pf
                          WHERE pf.projet_id = ${a}.id
                            AND pf.bailleur_id = (SELECT bailleur_id FROM utilisateurs WHERE id = ${me})))`;
  }
  if (hasPermission(user.role, 'registre:read:own')) {
    return `((${a}.institution_id = (SELECT institution_id FROM utilisateurs WHERE id = ${me} AND actif)
              AND ${sansBrouillonsAutrui})
             OR (${a}.statut_registre = 'Actif' AND ${a}.secteur_id IN (
                   SELECT s.secteur_id
                     FROM institution_secteurs s
                     JOIN institutions i ON i.id = s.institution_id AND i.lecture_sectorielle
                     JOIN utilisateurs u ON u.institution_id = i.id
                    WHERE u.id = ${me} AND u.actif)))`;
  }
  return 'FALSE';
}

// Champs NNO internes : visibles du DSO, de l'Administrateur, du DG (signataire, décision
// du 06/12/2026) et des membres de l'entité du projet. L'état NNO (requise, fournie,
// validée) reste visible de tous.
export function masquerNnoInterne<T extends Record<string, unknown>>(
  projet: T,
  role: Role,
  membre: boolean,
): T {
  const out: Record<string, unknown> = { ...projet, nno_fournie: Boolean(projet.nno_fichier_pdf) };
  if (!hasPermission(role, 'nno:manage') && !hasPermission(role, 'nno:read') && !membre) {
    delete out.nno_fichier_pdf;
    delete out.date_nno;
    delete out.nno_depose_par;
    delete out.nno_depose_le;
    delete out.nno_validee_par;
    delete out.nno_validee_le;
    delete out.nno_reference;
    delete out.nno_source_projet_id;
    delete out.nno_source_code;
  }
  return out as T;
}
