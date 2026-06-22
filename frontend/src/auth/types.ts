// Miroir de backend/src/rbac.ts (briefing Phase 2 v3.0, §2B).
export type Role =
  | 'admin'
  | 'dg'
  | 'dso'
  | 'point_focal'
  | 'referent'
  | 'charge_suivi'
  | 'bailleur';

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Super Administrateur',
  dg: 'Directeur Général',
  dso: 'DSO · Cellule AGADEV',
  point_focal: 'Point Focal Climat',
  charge_suivi: 'Chargé de suivi',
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
  | 'projet:delete'
  | 'suivi:create'
  | 'suivi:validate:pf'
  | 'suivi:validate:dso'
  | 'admin:users'
  | 'admin:system'
  | 'admin:dashboard'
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
  badge: string;
  description: string;
  permissions: Permission[];
}
