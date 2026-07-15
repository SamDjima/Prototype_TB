// =============================================================================
// RBAC — Définition des 7 profils et de leurs permissions.
// Matrice de référence : briefing Phase 2 v3.0, §2B (matrice complète et définitive).
// =============================================================================

// 6 rôles (le rôle « charge_suivi » a été supprimé : le Référent projet initie le suivi).
export type Role =
  | 'admin'
  | 'dg'
  | 'dso'
  | 'point_focal'
  | 'referent'
  | 'bailleur';

export const ROLES: Role[] = ['admin', 'dg', 'dso', 'point_focal', 'referent', 'bailleur'];

// Libellés métier des rôles.
export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Super Administrateur',
  dg: 'Directeur Général',
  dso: 'DSO · Cellule AGADEV',
  point_focal: 'Point Focal Climat',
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
  | 'projet:edit:dates'        // modifier date_debut / date_fin_prevue hors workflow (Admin, DSO, PF, Référent)
  | 'projet:delete'            // supprimer un projet (traçabilité obligatoire)
  // Suivi (Workflow 2 — 6 statuts, 3 pipelines)
  | 'suivi:create'
  | 'suivi:validate:pf'        // validation niveau Point focal (pipeline CS → PF → DSO)
  | 'suivi:validate:dso'       // validation DSO
  // Administration
  | 'admin:users'              // CRUD comptes, rôles, mots de passe, historique connexion
  | 'admin:system'
  | 'admin:dashboard'          // tableau de bord admin (stats, audit log, alertes)
  | 'admin:entites'            // accès au sous-onglet « Entités » d'Administration (Admin, DSO, Point focal)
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
      'projet:edit:all', 'projet:edit:dates', 'projet:delete',
      'suivi:create', 'suivi:validate:pf', 'suivi:validate:dso',
      'admin:users', 'admin:system', 'admin:dashboard', 'admin:entites',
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
      'projet:create', 'projet:validate:nat', 'projet:edit:all', 'projet:edit:dates',
      'suivi:create', 'suivi:validate:dso',
      'admin:dashboard', 'admin:entites', 'referentiel:manage', 'correspondance:manage', 'nno:manage',
    ],
  },
  point_focal: {
    libelle: 'Point Focal Climat',
    description: 'Déclaration, suivi et validation niveau point focal pour son entité.',
    badge: 'Point focal',
    permissions: [
      'dashboard:read', 'registre:read', 'registre:read:own',
      'entite:edit:own', 'admin:entites',
      'projet:create', 'projet:validate:tech', 'projet:edit:dates',
      'suivi:create', 'suivi:validate:pf',
    ],
  },
  referent: {
    libelle: 'Référent projet',
    description: 'Déclaration des projets de son entité et initiation du suivi trimestriel (→ Point focal → DSO).',
    badge: 'Référent',
    permissions: [
      'dashboard:read', 'registre:read', 'registre:read:own',
      'entite:edit:own',
      'projet:create', 'projet:edit:dates', 'suivi:create',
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
