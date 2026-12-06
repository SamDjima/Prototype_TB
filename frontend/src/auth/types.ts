// Miroir de backend/src/rbac.ts — 7 profils (Feuille de route BIS §5 et §8).
// Toute modification est reportée dans le même commit des deux côtés.
// Les permissions effectives sont renvoyées par l'API à la connexion ; ce fichier
// ne sert qu'au typage et aux libellés. Le contrôle réel reste côté serveur.
import { t } from '../i18n';
export type Role =
  | 'admin'
  | 'dg'
  | 'dso'
  | 'declarant'
  | 'validateur'
  | 'bailleur'
  | 'consultation';

export const ROLES: Role[] = ['admin', 'dg', 'dso', 'declarant', 'validateur', 'bailleur', 'consultation'];
export const ROLES_ENTITE: Role[] = ['declarant', 'validateur'];

export const ROLE_LABELS: Record<Role, string> = {
  admin: t('Administrateur'),
  dg: t('DG AND'),
  dso: t('DSO · AND'),
  declarant: t('Déclarant'),
  validateur: t('Validateur'),
  bailleur: t('Bailleur'),
  consultation: t('Consultation'),
};

// Qualité d'un membre d'entité (§5.1) — libellé, sans effet sur les droits.
export const QUALITES = ['Point focal', 'Référent projet', 'Technique', 'Opérationnel'] as const;
export type Qualite = (typeof QUALITES)[number];

export type Permission =
  | 'dashboard:read'
  | 'registre:read'
  | 'registre:read:all'
  | 'registre:read:own'
  | 'registre:read:bailleur'
  | 'registre:read:public'
  | 'registre:export'          // exports CSV / Excel / PDF — Admin, DG, DSO, membres d'entité (leur entité)
  | 'bilan:read'               // bilan semestriel, toutes entités — Admin, DG et DSO (rbac.ts)
  | 'bilan:read:own'           // bilan semestriel de SON entité — membres d'entité (rbac.ts)
  | 'entite:create'
  | 'entite:manage'
  | 'entite:edit:own'
  | 'entite:validate'
  | 'projet:create'
  | 'projet:import'            // import Excel — entité (brouillons) et Admin (reprise « Actif »)
  | 'projet:validate:tech'
  | 'projet:validate:nat'
  | 'projet:edit:all'
  | 'projet:edit:dates'
  | 'projet:delete'
  | 'suivi:create'
  | 'suivi:validate:entite'
  | 'suivi:validate:dso'
  | 'instantane:correct'
  | 'nno:request'
  | 'nno:manage'
  | 'nno:read'                 // toutes les demandes, lecture seule (DG)
  | 'nno:sign'                 // signature de la lettre (DG seul)
  | 'redd:manage'
  | 'admin:users'
  | 'admin:system'
  | 'admin:dashboard'
  | 'audit:export'             // export du journal d'audit (Administrateur seul)
  | 'admin:entites'
  | 'referentiel:manage'
  | 'correspondance:manage';

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: Role;
  nom: string;
  prenom: string;
  fonction?: string | null;
  qualite?: Qualite | null;
  institution_id?: string | null;
  bailleur_id?: number | null;
  badge: string;
  description: string;
  permissions: Permission[];
}
