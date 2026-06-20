// =============================================================================
// Workflow 1 — Déclaration projet
// Machine à états du statut_registre : Brouillon → Validé tech. → Validé nat. → Actif
// Une transition « rejeter » renvoie au Brouillon.
// =============================================================================
import type { Permission } from './rbac.js';

export type StatutRegistre = 'Brouillon' | 'Validé tech.' | 'Validé nat.' | 'Actif';

export type ActionWorkflow = 'valider-tech' | 'valider-nat' | 'publier' | 'rejeter';

interface Transition {
  depuis: StatutRegistre;
  vers: StatutRegistre;
  permission: Permission;
  // Attribue un ID national lors de cette transition (validation nationale).
  attribueIdNational?: boolean;
}

// Table des transitions autorisées du Workflow 1.
export const TRANSITIONS: Record<ActionWorkflow, Transition> = {
  'valider-tech': {
    depuis: 'Brouillon',
    vers: 'Validé tech.',
    permission: 'projet:validate:tech',
  },
  'valider-nat': {
    depuis: 'Validé tech.',
    vers: 'Validé nat.',
    permission: 'projet:validate:nat',
    attribueIdNational: true,
  },
  publier: {
    depuis: 'Validé nat.',
    vers: 'Actif',
    permission: 'projet:validate:nat',
  },
  // « rejeter » est autorisé depuis tout statut intermédiaire ; voir validation dédiée.
  rejeter: {
    depuis: 'Validé tech.',
    vers: 'Brouillon',
    permission: 'projet:validate:tech',
  },
};

export interface VerifResultat {
  ok: boolean;
  erreur?: string;
  transition?: Transition;
}

// Vérifie qu'une action est applicable au statut courant.
export function verifierTransition(
  action: ActionWorkflow,
  statutCourant: StatutRegistre,
): VerifResultat {
  const t = TRANSITIONS[action];
  if (!t) return { ok: false, erreur: `Action inconnue : ${action}.` };

  // Le rejet est possible depuis « Validé tech. » comme « Validé nat. ».
  if (action === 'rejeter') {
    if (statutCourant !== 'Validé tech.' && statutCourant !== 'Validé nat.') {
      return {
        ok: false,
        erreur: `Rejet impossible depuis le statut « ${statutCourant} ».`,
      };
    }
    return { ok: true, transition: { ...t, depuis: statutCourant } };
  }

  if (statutCourant !== t.depuis) {
    return {
      ok: false,
      erreur: `Transition « ${action} » impossible : le projet doit être au statut « ${t.depuis} » (actuel : « ${statutCourant} »).`,
    };
  }
  return { ok: true, transition: t };
}

// Génère le prochain ID national pour une année : GAB-CLIM-AAAA-NNN.
export function formaterIdNational(annee: number, sequence: number): string {
  return `GAB-CLIM-${annee}-${String(sequence).padStart(3, '0')}`;
}

// =============================================================================
// Workflow 2 — Suivi trimestriel
// Saisie → Validé tech. → Validé DSO → Archivé (immuable)
// =============================================================================
export type StatutSuivi = 'Saisie' | 'Validé tech.' | 'Validé DSO' | 'Archivé';

export type ActionSuivi = 'valider-tech' | 'valider-dso' | 'archiver' | 'rejeter';

interface TransitionSuivi {
  depuis: StatutSuivi;
  vers: StatutSuivi;
  permission: Permission;
}

export const TRANSITIONS_SUIVI: Record<ActionSuivi, TransitionSuivi> = {
  'valider-tech': { depuis: 'Saisie', vers: 'Validé tech.', permission: 'suivi:validate:tech' },
  'valider-dso': { depuis: 'Validé tech.', vers: 'Validé DSO', permission: 'suivi:validate:dso' },
  archiver: { depuis: 'Validé DSO', vers: 'Archivé', permission: 'suivi:validate:dso' },
  rejeter: { depuis: 'Validé tech.', vers: 'Saisie', permission: 'suivi:validate:tech' },
};

export function verifierTransitionSuivi(
  action: ActionSuivi,
  statutCourant: StatutSuivi,
): { ok: boolean; erreur?: string; transition?: TransitionSuivi } {
  const t = TRANSITIONS_SUIVI[action];
  if (!t) return { ok: false, erreur: `Action inconnue : ${action}.` };

  // Un rapport archivé est immuable.
  if (statutCourant === 'Archivé') {
    return { ok: false, erreur: 'Ce rapport est archivé (immuable) et ne peut plus être modifié.' };
  }

  // Le rejet est possible depuis « Validé tech. » comme « Validé DSO ».
  if (action === 'rejeter') {
    if (statutCourant !== 'Validé tech.' && statutCourant !== 'Validé DSO') {
      return { ok: false, erreur: `Rejet impossible depuis le statut « ${statutCourant} ».` };
    }
    return { ok: true, transition: { ...t, depuis: statutCourant } };
  }

  if (statutCourant !== t.depuis) {
    return {
      ok: false,
      erreur: `Transition « ${action} » impossible : le rapport doit être au statut « ${t.depuis} » (actuel : « ${statutCourant} »).`,
    };
  }
  return { ok: true, transition: t };
}
