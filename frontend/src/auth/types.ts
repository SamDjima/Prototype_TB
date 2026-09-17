// Miroir de backend/src/rbac.ts — 6 rôles (« charge_suivi » supprimé).
export type Role =
  | 'admin'
  | 'dg'
  | 'dso'
  | 'point_focal'
  | 'referent'
  | 'bailleur';

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Super Administrateur',
  dg: 'Directeur Général',
  dso: 'DSO · Cellule AGADEV',
  point_focal: 'Point Focal Climat',
  referent: 'Référent projet',
  bailleur: 'Bailleur FVC',
};

export type Permission =
  | 'dashboard:read'
  | 'registre:read'
  | 'registre:read:all'
  | 'registre:read:own'
  | 'registre:read:bailleur'
  | 'entite:create'
  | 'entite:manage'
  | 'entite:edit:own'
  | 'entite:validate'
  | 'projet:create'
  | 'projet:validate:tech'
  | 'projet:validate:nat'
  | 'projet:edit:all'
  | 'projet:edit:dates'
  | 'projet:delete'
  | 'suivi:create'
  | 'suivi:validate:pf'
  | 'suivi:validate:dso'
  | 'admin:users'
  | 'admin:system'
  | 'admin:dashboard'
  | 'admin:entites'
  | 'referentiel:manage'
  | 'correspondance:manage'
  | 'nno:manage';

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: Role;
  nom: string;
  prenom: string;
  fonction?: string | null;
  institution_id?: string | null;
  bailleur_id?: number | null;
  badge: string;
  description: string;
  permissions: Permission[];
}
