export type Role = 'admin' | 'dg' | 'dso' | 'minist' | 'referent' | 'suivi' | 'bailleur';

export type Permission =
  | 'dashboard:read'
  | 'registre:read'
  | 'registre:read:all'
  | 'registre:read:own'
  | 'registre:read:bailleur'
  | 'institution:create'
  | 'projet:create'
  | 'suivi:create'
  | 'projet:validate:tech'
  | 'projet:validate:nat'
  | 'suivi:validate:tech'
  | 'suivi:validate:dso'
  | 'admin:users'
  | 'admin:system'
  // Module Administration — gestion fine (miroir de backend/src/rbac.ts)
  | 'admin:dashboard'
  | 'entite:manage'
  | 'entite:validate'
  | 'referentiel:manage'
  | 'projet:edit:all'
  | 'projet:delete'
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
