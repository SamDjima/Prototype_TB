// =============================================================================
// Workflow 1 — Déclaration / enregistrement projet
// Machine à états du statut_registre :
//   Brouillon → Validé tech. → [En attente NNO] → Validé nat. → Actif
//
// Étape 1 — Déclaration (porteur / agent d'exécution) : saisie code_partenaire
//           (facultatif), partenaire_execution, bailleur_principal, programme.
//           Statut : Brouillon.
// Étape 2 — Validation technique (ministère / point focal) : vérification des
//           données. Peut soumettre au DSO même sans NNO. Statut : Validé tech.
// Étape 3 — Validation nationale (DSO) :
//   • bailleur = GCF/FVC : NNO OBLIGATOIRE. Sans NNO validée → « En attente NNO »
//     (bloqué). Avec NNO : le DSO attache le PDF, attribue l'ID national
//     (GAB-CLIM-AAAA-NNN) et crée la correspondance ID national ↔ code partenaire.
//   • bailleur ≠ GCF/FVC : validation directe + attribution de l'ID national.
//   Statut : Validé nat.
// Étape 4 — Publication : projet visible au registre. Statut : Actif.
//
// Une transition « rejeter » renvoie au Brouillon.
// =============================================================================
import type { Permission, Role } from './rbac.js';

export type StatutRegistre =
  | 'Brouillon'
  | 'Validé tech.'
  | 'En attente NNO'
  | 'Validé nat.'
  | 'Actif';

export type ActionWorkflow = 'valider-tech' | 'valider-nat' | 'publier' | 'rejeter';

interface Transition {
  depuis: StatutRegistre;
  vers: StatutRegistre;
  permission: Permission;
  // Attribue un ID national lors de cette transition (validation nationale effective).
  attribueIdNational?: boolean;
}

// Table des transitions nominales du Workflow 1.
// NB : « valider-nat » a un comportement conditionnel (NNO) géré dans
// verifierTransition ; l'entrée ci-dessous décrit le chemin nominal.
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

// Contexte NNO passé par la couche route lors de la validation nationale.
export interface ContexteNno {
  nnoRequise?: boolean; // true si bailleur = GCF/FVC
  nnoValidee?: boolean; // true si la lettre de non-objection est attachée et validée par le DSO
}

export interface VerifResultat {
  ok: boolean;
  erreur?: string;
  transition?: Transition;
  // true lorsque la validation est bloquée en « En attente NNO » faute de NNO.
  nnoManquante?: boolean;
}

// Le NNO (avis de non-objection) est obligatoire pour les financements GCF/FVC.
export function nnoEstRequise(bailleurCode: string | null | undefined): boolean {
  return bailleurCode === 'FVC' || bailleurCode === 'GCF';
}

// Vérifie qu'une action est applicable au statut courant.
// `contexte` ne sert qu'à la validation nationale (logique NNO).
export function verifierTransition(
  action: ActionWorkflow,
  statutCourant: StatutRegistre,
  contexte: ContexteNno = {},
): VerifResultat {
  const t = TRANSITIONS[action];
  if (!t) return { ok: false, erreur: `Action inconnue : ${action}.` };

  // Le rejet ramène au Brouillon depuis tout statut intermédiaire.
  if (action === 'rejeter') {
    const rejetable: StatutRegistre[] = ['Validé tech.', 'En attente NNO', 'Validé nat.'];
    if (!rejetable.includes(statutCourant)) {
      return { ok: false, erreur: `Rejet impossible depuis le statut « ${statutCourant} ».` };
    }
    return { ok: true, transition: { ...t, depuis: statutCourant } };
  }

  // Validation nationale (DSO) : logique NNO conditionnelle.
  if (action === 'valider-nat') {
    if (statutCourant !== 'Validé tech.' && statutCourant !== 'En attente NNO') {
      return {
        ok: false,
        erreur: `Validation nationale impossible : le projet doit être « Validé tech. » ou « En attente NNO » (actuel : « ${statutCourant} »).`,
      };
    }
    // Bailleur GCF/FVC sans NNO validée → blocage « En attente NNO » (pas d'ID national).
    if (contexte.nnoRequise && !contexte.nnoValidee) {
      return {
        ok: true,
        nnoManquante: true,
        transition: {
          depuis: statutCourant,
          vers: 'En attente NNO',
          permission: 'projet:validate:nat',
          attribueIdNational: false,
        },
      };
    }
    // Sinon : validation nationale effective + attribution de l'ID national.
    return {
      ok: true,
      transition: {
        depuis: statutCourant,
        vers: 'Validé nat.',
        permission: 'projet:validate:nat',
        attribueIdNational: true,
      },
    };
  }

  // Transitions simples (valider-tech, publier).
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
// Workflow 2 — Suivi trimestriel (modèle 6 statuts, 3 pipelines de validation)
//   Pipeline A (Chargé de suivi) : brouillon → soumis_point_focal → soumis_dso → valide_dso → archive
//   Pipeline B (Point focal)     : brouillon → soumis_dso → valide_dso → archive
//   Pipeline C (Référent projet) : brouillon → soumis_dso → valide_dso → archive
//   « rejete » renvoie le rapport à l'auteur (avec commentaire) ; « archive » est immuable.
// =============================================================================
export type StatutSuivi =
  | 'brouillon'
  | 'soumis_point_focal'
  | 'soumis_dso'
  | 'valide_dso'
  | 'rejete'
  | 'archive';

export type ActionSuivi = 'soumettre' | 'valider-pf' | 'valider-dso' | 'rejeter' | 'archiver';

// Statut cible lors de la soumission initiale, selon le rôle de l'auteur.
// Nouveau circuit (rôle « chargé de suivi » supprimé) :
//   Référent initie → soumis_point_focal → PF valide → soumis_dso → DSO valide.
//   Le Point focal peut aussi initier directement au niveau DSO ; Admin/DSO de même.
export function getNextStatus(role: Role): StatutSuivi | null {
  if (role === 'referent') return 'soumis_point_focal';
  if (role === 'point_focal') return 'soumis_dso';
  if (role === 'admin' || role === 'dso') return 'soumis_dso';
  return null;
}

export interface VerifResultatSuivi {
  ok: boolean;
  erreur?: string;
  vers?: StatutSuivi;
  permission?: Permission;
}

// Vérifie qu'une action de workflow est applicable au statut courant.
// `role` n'est requis que pour l'action « soumettre » (routage CS/PF/Référent).
export function verifierTransitionSuivi(
  action: ActionSuivi,
  statutCourant: StatutSuivi,
  role?: Role,
): VerifResultatSuivi {
  // Un rapport archivé est immuable.
  if (statutCourant === 'archive') {
    return { ok: false, erreur: 'Ce rapport est archivé (immuable) et ne peut plus être modifié.' };
  }

  switch (action) {
    case 'soumettre': {
      if (statutCourant !== 'brouillon' && statutCourant !== 'rejete') {
        return { ok: false, erreur: `Soumission impossible depuis « ${statutCourant} ».` };
      }
      const vers = role ? getNextStatus(role) : null;
      if (!vers) return { ok: false, erreur: 'Ce rôle ne peut pas soumettre de rapport.' };
      return { ok: true, vers, permission: 'suivi:create' };
    }
    case 'valider-pf': {
      if (statutCourant !== 'soumis_point_focal') {
        return { ok: false, erreur: `Validation Point focal impossible depuis « ${statutCourant} ».` };
      }
      return { ok: true, vers: 'soumis_dso', permission: 'suivi:validate:pf' };
    }
    case 'valider-dso': {
      if (statutCourant !== 'soumis_dso') {
        return { ok: false, erreur: `Validation DSO impossible depuis « ${statutCourant} ».` };
      }
      return { ok: true, vers: 'valide_dso', permission: 'suivi:validate:dso' };
    }
    case 'rejeter': {
      if (statutCourant === 'soumis_point_focal') {
        return { ok: true, vers: 'rejete', permission: 'suivi:validate:pf' };
      }
      if (statutCourant === 'soumis_dso') {
        return { ok: true, vers: 'rejete', permission: 'suivi:validate:dso' };
      }
      return { ok: false, erreur: `Rejet impossible depuis « ${statutCourant} ».` };
    }
    case 'archiver': {
      if (statutCourant !== 'valide_dso') {
        return { ok: false, erreur: `Archivage impossible depuis « ${statutCourant} » (doit être « valide_dso »).` };
      }
      return { ok: true, vers: 'archive', permission: 'suivi:validate:dso' };
    }
    default:
      return { ok: false, erreur: `Action inconnue : ${action}.` };
  }
}

// Jalons de notification : nombre de jours avant l'échéance (date_limite).
export const JALONS_NOTIFICATION = [30, 25, 15] as const;
export type Jalon = (typeof JALONS_NOTIFICATION)[number];

// Calcule la fenêtre de saisie d'un rapport trimestriel.
// date_limite = dernier jour du trimestre (31/03, 30/06, 30/09, 31/12).
// date_ouverture = date_limite − 30 jours (cohérent avec le jalon J-30).
export function calculerFenetreSuivi(
  annee: number,
  trimestre: 'T1' | 'T2' | 'T3' | 'T4',
): { date_ouverture: string; date_limite: string } {
  const finTrimestre: Record<typeof trimestre, [number, number]> = {
    T1: [3, 31],
    T2: [6, 30],
    T3: [9, 30],
    T4: [12, 31],
  };
  const [mois, jour] = finTrimestre[trimestre];
  // Construction en UTC pour éviter tout décalage de fuseau.
  const limite = new Date(Date.UTC(annee, mois - 1, jour));
  const ouverture = new Date(limite);
  ouverture.setUTCDate(ouverture.getUTCDate() - 30);
  const iso = (d: Date): string => d.toISOString().slice(0, 10); // AAAA-MM-JJ
  return { date_ouverture: iso(ouverture), date_limite: iso(limite) };
}
