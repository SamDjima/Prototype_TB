// =============================================================================
// RBAC — Définition des 7 profils et de leurs permissions.
// Reflète la matrice du prototype Phase 1 (sélecteur de profil).
// =============================================================================

export type Role =
  | 'admin'
  | 'dg'
  | 'dso'
  | 'minist'
  | 'referent'
  | 'suivi'
  | 'bailleur';

export const ROLES: Role[] = ['admin', 'dg', 'dso', 'minist', 'referent', 'suivi', 'bailleur'];

// Permissions atomiques du système.
export type Permission =
  // Lecture
  | 'dashboard:read'
  | 'registre:read'
  // Périmètre de lecture du registre
  | 'registre:read:all'        // tous les projets
  | 'registre:read:own'        // ses propres projets / institution
  | 'registre:read:bailleur'   // uniquement les projets de son bailleur
  // Saisie
  | 'institution:create'
  | 'projet:create'
  | 'suivi:create'
  // Validation (workflows)
  | 'projet:validate:tech'     // validation technique (Workflow 1)
  | 'projet:validate:nat'      // validation nationale + attribution ID (Workflow 1)
  | 'suivi:validate:tech'      // validation technique (Workflow 2)
  | 'suivi:validate:dso'       // validation DSO (Workflow 2)
  // Administration
  | 'admin:users'              // CRUD comptes, rôles, mots de passe, historique connexion
  | 'admin:system'
  // Administration — gestion fine (module Admin)
  | 'admin:dashboard'          // tableau de bord admin (stats, audit log, alertes)
  | 'entite:manage'            // CRUD entités (institutions/partenaires)
  | 'entite:validate'          // validation/refus du statut « membre AGADEV/AND » (DSO)
  | 'referentiel:manage'       // CRUD référentiels (bailleurs, partenaires, secteurs, programmes)
  | 'projet:edit:all'          // modifier tout projet (Super Admin)
  | 'projet:delete'            // supprimer un projet (traçabilité obligatoire)
  | 'correspondance:manage'    // gérer la table de correspondance des codes
  | 'nno:manage';              // attacher/valider/rejeter les lettres NNO (PDF, usage interne)

interface RoleDefinition {
  libelle: string;
  description: string;
  badge: string;
  permissions: Permission[];
}

export const RBAC: Record<Role, RoleDefinition> = {
  admin: {
    libelle: 'Super Admin · IT AGADEV',
    description: 'Accès complet — toutes fonctionnalités système activées.',
    badge: 'Admin',
    permissions: [
      'dashboard:read', 'registre:read', 'registre:read:all',
      'institution:create', 'projet:create', 'suivi:create',
      'projet:validate:tech', 'projet:validate:nat',
      'suivi:validate:tech', 'suivi:validate:dso',
      'admin:users', 'admin:system',
      // Module Administration — accès complet
      'admin:dashboard', 'entite:manage', 'entite:validate', 'referentiel:manage',
      'projet:edit:all', 'projet:delete', 'correspondance:manage', 'nno:manage',
    ],
  },
  dg: {
    libelle: 'Directeur Général',
    description: 'Vision globale complète — lecture seule, aucune saisie.',
    badge: 'Lecture',
    permissions: ['dashboard:read', 'registre:read', 'registre:read:all'],
  },
  dso: {
    libelle: 'DSO · Cellule AGADEV',
    description: 'Validation nationale, publication registre, attribution ID unique.',
    badge: 'Validation',
    permissions: [
      'dashboard:read', 'registre:read', 'registre:read:all',
      'projet:validate:nat', 'suivi:validate:dso',
      // Le DSO pilote la validation nationale : NNO, correspondances, membres, supervision.
      'admin:dashboard', 'entite:validate', 'correspondance:manage', 'nno:manage',
    ],
  },
  minist: {
    libelle: 'Point focal · Ministère',
    description: 'Enregistrement institution, déclaration et validation technique des projets.',
    badge: 'Technique',
    permissions: [
      'dashboard:read', 'registre:read', 'registre:read:own',
      'institution:create', 'projet:create',
      'projet:validate:tech', 'suivi:validate:tech',
    ],
  },
  referent: {
    libelle: 'Référent projet',
    description: 'Enregistrement institution et déclaration de projets uniquement.',
    badge: 'Déclaration',
    permissions: [
      'dashboard:read', 'registre:read', 'registre:read:own',
      'institution:create', 'projet:create',
    ],
  },
  suivi: {
    libelle: 'Chargé de suivi',
    description: 'Saisie des mises à jour trimestrielles de ses projets assignés.',
    badge: 'Suivi',
    permissions: [
      'dashboard:read', 'registre:read', 'registre:read:own',
      'suivi:create',
    ],
  },
  bailleur: {
    libelle: 'Bailleur',
    description: 'Lecture seule de ses projets financés uniquement.',
    badge: 'Lecture',
    permissions: ['dashboard:read', 'registre:read', 'registre:read:bailleur'],
  },
};

export function hasPermission(role: Role, permission: Permission): boolean {
  return RBAC[role]?.permissions.includes(permission) ?? false;
}

export function permissionsFor(role: Role): Permission[] {
  return RBAC[role]?.permissions ?? [];
}
