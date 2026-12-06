// =============================================================================
// RBAC — 7 profils et matrice des droits (Feuille de route BIS §5 et §8).
// SOURCE DE VÉRITÉ : toute modification est reportée dans le même commit dans
// frontend/src/auth/types.ts (miroir).
//
// Le RBAC dit « quel type d'action » ; le périmètre (son entité, ses projets
// financés…) est contrôlé à chaque requête par acces.ts.
// =============================================================================

export type Role =
  | 'admin'
  | 'dg'
  | 'dso'
  | 'declarant'
  | 'validateur'
  | 'bailleur'
  | 'consultation';

export const ROLES: Role[] = ['admin', 'dg', 'dso', 'declarant', 'validateur', 'bailleur', 'consultation'];

// Rôles membres d'une entité (circuit de validation).
export const ROLES_ENTITE: Role[] = ['declarant', 'validateur'];

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Administrateur',
  dg: 'DG AND',
  dso: 'DSO · AND',
  declarant: 'Déclarant',
  validateur: 'Validateur',
  bailleur: 'Bailleur',
  consultation: 'Consultation',
};

export type Permission =
  // Lecture et restitution
  | 'dashboard:read'           // tableau de bord, KPI, filtres
  | 'registre:read'
  | 'registre:read:all'        // tout le registre (Admin, DSO, DG)
  | 'registre:read:own'        // projets de son entité (+ lecture sectorielle en option)
  | 'registre:read:bailleur'   // projets actifs qu'il finance
  | 'registre:read:public'     // projets actifs, lecture seule (Consultation)
  | 'registre:export'          // exports CSV / Excel / PDF (membres d'entité : projets de LEUR entité)
  | 'bilan:read'               // bilan semestriel, toutes entités (Admin, DG, DSO — décision MOA du 06/12/2026)
  | 'bilan:read:own'           // bilan semestriel de SON entité (membres d'entité — décision MOA du 06/12/2026)
  // Entités
  | 'entite:create'
  | 'entite:manage'            // modifier / supprimer toute entité
  | 'entite:edit:own'          // modifier sa propre entité (→ revalidation DSO)
  | 'entite:validate'          // valider une entité, statuts membre / candidate / accréditée
  // Projets — nouveau
  | 'projet:create'            // déclarer un projet (son entité)
  | 'projet:import'            // import Excel : entité → brouillons ; Admin → reprise « Actif » (lot E)
  | 'projet:validate:tech'     // validation au niveau de l'entité (validateurs)
  | 'projet:validate:nat'      // validation nationale et intégration au registre (DSO seul)
  | 'projet:edit:all'          // correction exceptionnelle documentée (Administrateur)
  | 'projet:edit:dates'        // dates hors circuit
  | 'projet:delete'
  // Projets — suivi
  | 'suivi:create'             // mettre à jour un projet (son entité)
  | 'suivi:validate:entite'    // valider une mise à jour au niveau de l'entité
  | 'suivi:validate:dso'       // valider une mise à jour au niveau national
  | 'instantane:correct'       // corriger un instantané figé (sur erreur documentée)
  // NNO
  | 'nno:request'              // demander la NNO d'un projet de son entité (lot C) ; ouvrir la lettre
  | 'nno:manage'               // instruire, soumettre à la signature du DG, intégrer la lettre signée, refuser
  | 'nno:read'                 // lire toutes les demandes de NNO et leurs pièces, sans action (DG)
  | 'nno:sign'                 // signer la lettre de non-objection (DG seul — décision MOA du 06/12/2026)
  // REDD+
  | 'redd:manage'              // tenir les 4 éléments REDD+ et le registre des paiements aux résultats
  // Administration
  | 'admin:users'
  | 'admin:system'
  | 'admin:dashboard'          // statistiques, alertes, journal d'audit (lecture)
  | 'audit:export'             // exporter le journal d'audit (Administrateur seul — décision MOA du 06/12/2026)
  | 'admin:entites'            // accès à l'onglet « Entités » de l'Administration
  | 'referentiel:manage'
  | 'correspondance:manage';

interface RoleDefinition {
  libelle: string;
  description: string;
  badge: string;
  permissions: Permission[];
}

// Socles communs.
const LECTURE_GLOBALE: Permission[] = [
  'dashboard:read', 'registre:read', 'registre:read:all', 'bilan:read',
];
// Exports (CSV / Excel / PDF) : Administrateur, DG, DSO et membres d'entité (décision MOA du
// 06/12/2026). Un membre n'exporte que les projets de SON entité (pas la lecture sectorielle) :
// le périmètre est réappliqué par exports/jeux.ts. Bailleur et Consultation : pas d'export.
const MEMBRE_ENTITE: Permission[] = [
  'dashboard:read', 'registre:read', 'registre:read:own', 'registre:export', 'bilan:read:own',
  'entite:edit:own', 'admin:entites',
  'projet:create', 'projet:import', 'projet:edit:dates', 'suivi:create', 'nno:request',
];

export const RBAC: Record<Role, RoleDefinition> = {
  admin: {
    libelle: 'Administrateur',
    description: 'Service informatique AND — accès total, corrections exceptionnelles documentées.',
    badge: 'Admin',
    permissions: [
      ...LECTURE_GLOBALE, 'registre:export',
      'entite:create', 'entite:manage', 'entite:validate',
      'projet:edit:all', 'projet:edit:dates', 'projet:delete', 'projet:import',
      'instantane:correct', 'nno:manage', 'redd:manage',
      'admin:users', 'admin:system', 'admin:dashboard', 'audit:export', 'admin:entites',
      'referentiel:manage', 'correspondance:manage',
    ],
  },
  dg: {
    libelle: 'DG AND',
    description: 'Direction AND — vue globale, filtres et KPI, bilans semestriels ; signe les lettres de non-objection.',
    badge: 'Direction',
    permissions: [...LECTURE_GLOBALE, 'registre:export', 'nno:read', 'nno:sign'],
  },
  dso: {
    libelle: 'DSO · AND',
    description: 'NNO, validation nationale obligatoire, intégration au registre. Ne déclare pas de projet.',
    badge: 'Validation',
    permissions: [
      ...LECTURE_GLOBALE, 'registre:export',
      'entite:create', 'entite:manage', 'entite:validate',
      'projet:validate:nat', 'projet:edit:dates',
      'suivi:validate:dso', 'nno:manage', 'redd:manage',
      'admin:dashboard', 'admin:entites', 'referentiel:manage', 'correspondance:manage',
    ],
  },
  declarant: {
    libelle: 'Déclarant',
    description: 'Point focal ou référent projet de l’entité : déclare et met à jour les projets de son entité.',
    badge: 'Déclarant',
    permissions: [...MEMBRE_ENTITE],
  },
  validateur: {
    libelle: 'Validateur',
    description: 'Double contrôle interne de l’entité ; peut aussi déclarer et mettre à jour (envoi direct au DSO).',
    badge: 'Validateur',
    permissions: [...MEMBRE_ENTITE, 'projet:validate:tech', 'suivi:validate:entite'],
  },
  bailleur: {
    libelle: 'Bailleur',
    description: 'Lecture des projets qu’il finance : registre et KPI.',
    badge: 'Lecture',
    permissions: ['dashboard:read', 'registre:read', 'registre:read:bailleur'],
  },
  consultation: {
    libelle: 'Consultation',
    description: 'Partenaires et observateurs : registre en lecture seule.',
    badge: 'Lecture',
    permissions: ['registre:read', 'registre:read:public'],
  },
};

export function hasPermission(role: Role, permission: Permission): boolean {
  return RBAC[role]?.permissions.includes(permission) ?? false;
}

export function permissionsFor(role: Role): Permission[] {
  return RBAC[role]?.permissions ?? [];
}
