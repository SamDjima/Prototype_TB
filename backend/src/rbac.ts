// =============================================================================
// RBAC — Définition des 7 profils et de leurs permissions.
// Matrice de référence : briefing Phase 2 v3.0, §2B (matrice complète et définitive).
// =============================================================================

export type Role =
  | 'admin'
  | 'dg'
  | 'dso'
  | 'point_focal'
  | 'referent'
  | 'charge_suivi'
  | 'bailleur';

export const ROLES: Role[] = [
  'admin',
  'dg',
  'dso',
  'point_focal',
  'referent',
  'charge_suivi',
  'bailleur',
];

// Libellés métier des rôles (briefing §7 — ROLE_LABELS).
export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Super Administrateur',
  dg: 'Directeur Général',
  dso: 'DSO · Cellule AGADEV',
  point_focal: 'Point Focal Climat',
  charge_suivi: 'Chargé de suivi',
  referent: 'Référent projet',
  bailleur: 'Bailleur FVC',
};

// Permissions atomiques du système.
export type Permission =
  // Lecture
  | 'dashboard:read'
  | 'registre:read'
  // Périmètre de lecture du registre
  | 'registre:read:all'        // tous les projets
  | 'registre:read:own'        // ses projets / projets de son entité / rattachés
  | 'registre:read:bailleur'   // uniquement les projets de son bailleur
  // Entités
  | 'entite:create'            // créer une entité (Admin, DSO uniquement)
  | 'entite:manage'            // CRUD de toute entité (Admin, DSO)
  | 'entite:edit:own'          // modifier sa propre entité (PF, CS, Référent)
  | 'entite:validate'          // valider les statuts « membre AGADEV/AND » et « accréditée »
  // Projets
  | 'projet:create'
  | 'projet:validate:tech'     // validation technique (Workflow 1 — point focal)
  | 'projet:validate:nat'      // validation nationale + attribution ID (Workflow 1 — DSO)
  | 'projet:edit:all'          // modifier tout projet (Super Admin)
  | 'projet:delete'            // supprimer un projet (traçabilité obligatoire)
  // Suivi (Workflow 2 — 6 statuts, 3 pipelines)
  | 'suivi:create'
  | 'suivi:validate:pf'        // validation niveau Point focal (pipeline CS → PF → DSO)
  | 'suivi:validate:dso'       // validation DSO
  // Administration
  | 'admin:users'              // CRUD comptes, rôles, mots de passe, historique connexion
  | 'admin:system'
  | 'admin:dashboard'          // tableau de bord admin (stats, audit log, alertes)
  | 'referentiel:manage'       // CRUD référentiels (bailleurs, partenaires, secteurs, programmes)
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
    libelle: 'Super Administrateur',
    description: 'Accès complet — toutes fonctionnalités système activées.',
    badge: 'Admin',
    permissions: [
      'dashboard:read', 'registre:read', 'registre:read:all',
      'entite:create', 'entite:manage', 'entite:edit:own', 'entite:validate',
      'projet:create', 'projet:validate:tech', 'projet:validate:nat',
      'projet:edit:all', 'projet:delete',
      'suivi:create', 'suivi:validate:pf', 'suivi:validate:dso',
      'admin:users', 'admin:system', 'admin:dashboard',
      'referentiel:manage', 'correspondance:manage', 'nno:manage',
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
    description: 'Validation nationale, publication registre, gestion des entités et référentiels.',
    badge: 'Validation',
    permissions: [
      'dashboard:read', 'registre:read', 'registre:read:all',
      // Le DSO crée et valide les entités, gère les référentiels et la validation nationale.
      'entite:create', 'entite:manage', 'entite:validate',
      'projet:create', 'projet:validate:nat', 'projet:edit:all',
      'suivi:create', 'suivi:validate:dso',
      'admin:dashboard', 'referentiel:manage', 'correspondance:manage', 'nno:manage',
    ],
  },
  point_focal: {
    libelle: 'Point Focal Climat',
    description: 'Déclaration, suivi et validation niveau point focal pour son entité.',
    badge: 'Point focal',
    permissions: [
      'dashboard:read', 'registre:read', 'registre:read:own',
      'entite:edit:own',
      'projet:create', 'projet:validate:tech',
      'suivi:create', 'suivi:validate:pf',
    ],
  },
  referent: {
    libelle: 'Référent projet',
    description: 'Déclaration et suivi des projets de son entité et des projets rattachés.',
    badge: 'Déclaration',
    permissions: [
      'dashboard:read', 'registre:read', 'registre:read:own',
      'entite:edit:own',
      'projet:create', 'suivi:create',
    ],
  },
  charge_suivi: {
    libelle: 'Chargé de suivi',
    description: 'Déclaration et saisie des rapports trimestriels des projets de son entité.',
    badge: 'Suivi',
    permissions: [
      'dashboard:read', 'registre:read', 'registre:read:own',
      'entite:edit:own',
      'projet:create', 'suivi:create',
    ],
  },
  bailleur: {
    libelle: 'Bailleur FVC',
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
