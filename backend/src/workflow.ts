// =============================================================================
// Moteur de workflow — Feuille de route BIS (§6, §7, §9, §11).
// Logique PURE (aucun accès base) : testable unitairement. La couche route fournit
// le contexte (statut, auteur, appartenance à l'entité, raccourci DSO, NNO).
//
// Workflow 1 — nouveau projet (statuts du registre conservés) :
//   Brouillon (saisie) ──soumettre──▶ Brouillon soumis ──valider-tech──▶ Validé tech.
//        │                    (raccourci : auteur validateur ou entité d'une seule personne)
//        └──────────soumettre──────────────────────────────────────────▶ Validé tech.
//   Validé tech. ──valider-nat──▶ [En attente NNO] ──valider-nat──▶ Validé nat. ──publier──▶ Actif
//   « rejeter » (motif ≥ 3 caractères) : retour en Brouillon (non soumis) chez l'auteur.
//
// Workflow 2 — mise à jour libre :
//   brouillon ──soumettre──▶ publiee                     (champs libres seuls)
//                       └──▶ en_attente_entite ──valider-entite──▶ en_attente_dso ──valider-dso──▶ validee
//                       └──▶ en_attente_dso    (raccourci : auteur validateur ou entité d'une personne)
//   « rejeter » : en_attente_entite / en_attente_dso → rejetee ; l'auteur corrige puis resoumet.
//
// Règles transverses : personne ne valide sa propre saisie ; le DSO ne déclare pas ;
// tout rejet est motivé ; seules les valeurs validées alimentent le registre et les KPI.
// =============================================================================
import type { Permission } from './rbac.js';

// -----------------------------------------------------------------------------
// Commun
// -----------------------------------------------------------------------------
export const MOTIF_MIN = 3;

export interface Refus {
  ok: false;
  code: 403 | 409;
  erreur: string;
}

// Acteur qui demande la transition, vu depuis l'objet traité.
export interface Acteur {
  id: string;
  permissions: (p: Permission) => boolean;
  membreEntite: boolean; // déclarant ou validateur de l'entité porteuse du projet
}

const refus = (code: 403 | 409, erreur: string): Refus => ({ ok: false, code, erreur });

// Bailleurs dont le financement exige une lettre de non-objection (NNO).
// (Liste paramétrable prévue au lot C ; FVC/GCF pour l'instant.)
export function nnoEstRequise(bailleurCode: string | null | undefined): boolean {
  return bailleurCode === 'FVC' || bailleurCode === 'GCF';
}

// =============================================================================
// Workflow 1 — nouveau projet
// =============================================================================
export type StatutRegistre = 'Brouillon' | 'Validé tech.' | 'En attente NNO' | 'Validé nat.' | 'Actif';
export type ActionProjet = 'soumettre' | 'valider-tech' | 'valider-nat' | 'publier' | 'rejeter';

export interface ContexteProjet {
  statut: StatutRegistre;
  soumis: boolean;              // date_soumission renseignée
  auteurId: string | null;      // cree_par
  raccourciDso: boolean;        // auteur validateur ou entité d'une seule personne
  nnoRequise: boolean;
  nnoValidee: boolean;
}

export interface TransitionProjet {
  ok: true;
  vers: StatutRegistre;
  soumis: boolean;                    // valeur de « soumis » après la transition
  sansValidationEntite?: boolean;     // raccourci appliqué à la soumission
  nnoManquante?: boolean;             // validation nationale bloquée en « En attente NNO »
  niveau?: 'entite' | 'national';     // niveau d'un rejet
}

export function verifierTransitionProjet(
  action: ActionProjet,
  ctx: ContexteProjet,
  acteur: Acteur,
): TransitionProjet | Refus {
  const estAuteur = ctx.auteurId !== null && ctx.auteurId === acteur.id;
  const enSaisie = ctx.statut === 'Brouillon' && !ctx.soumis;
  const soumisEntite = ctx.statut === 'Brouillon' && ctx.soumis;

  switch (action) {
    case 'soumettre': {
      if (!acteur.permissions('projet:create')) return refus(403, 'Votre profil ne peut pas soumettre de projet.');
      if (!enSaisie) return refus(409, `Soumission impossible : le projet est « ${libelleEtatProjet(ctx.statut, ctx.soumis)} ».`);
      if (!estAuteur) return refus(403, 'Seul l’auteur du brouillon peut le soumettre.');
      if (ctx.raccourciDso) return { ok: true, vers: 'Validé tech.', soumis: true, sansValidationEntite: true };
      return { ok: true, vers: 'Brouillon', soumis: true };
    }
    case 'valider-tech': {
      if (!acteur.permissions('projet:validate:tech')) return refus(403, 'Validation réservée aux validateurs de l’entité.');
      if (!acteur.membreEntite) return refus(403, 'Ce projet n’appartient pas à votre entité.');
      if (!soumisEntite) return refus(409, `Validation entité impossible : le projet est « ${libelleEtatProjet(ctx.statut, ctx.soumis)} ».`);
      if (estAuteur) return refus(403, 'Vous ne pouvez pas valider votre propre saisie.');
      return { ok: true, vers: 'Validé tech.', soumis: true };
    }
    case 'valider-nat': {
      if (!acteur.permissions('projet:validate:nat')) return refus(403, 'La validation nationale est réservée au DSO.');
      if (ctx.statut !== 'Validé tech.' && ctx.statut !== 'En attente NNO') {
        return refus(409, `Validation nationale impossible depuis « ${libelleEtatProjet(ctx.statut, ctx.soumis)} ».`);
      }
      if (ctx.nnoRequise && !ctx.nnoValidee) return { ok: true, vers: 'En attente NNO', soumis: true, nnoManquante: true };
      return { ok: true, vers: 'Validé nat.', soumis: true };
    }
    case 'publier': {
      if (!acteur.permissions('projet:validate:nat')) return refus(403, 'L’intégration au registre est réservée au DSO.');
      if (ctx.statut !== 'Validé nat.') return refus(409, 'Seul un projet « Validé nat. » peut être intégré au registre.');
      return { ok: true, vers: 'Actif', soumis: true };
    }
    case 'rejeter': {
      if (soumisEntite) {
        if (!acteur.permissions('projet:validate:tech')) return refus(403, 'Rejet réservé aux validateurs de l’entité à ce stade.');
        if (!acteur.membreEntite) return refus(403, 'Ce projet n’appartient pas à votre entité.');
        if (estAuteur) return refus(403, 'Vous ne pouvez pas rejeter votre propre saisie.');
        return { ok: true, vers: 'Brouillon', soumis: false, niveau: 'entite' };
      }
      if (ctx.statut === 'Validé tech.' || ctx.statut === 'En attente NNO' || ctx.statut === 'Validé nat.') {
        if (!acteur.permissions('projet:validate:nat')) return refus(403, 'Rejet réservé au DSO à ce stade.');
        return { ok: true, vers: 'Brouillon', soumis: false, niveau: 'national' };
      }
      return refus(409, `Rejet impossible depuis « ${libelleEtatProjet(ctx.statut, ctx.soumis)} ».`);
    }
    default:
      return refus(409, `Action inconnue : ${action as string}.`);
  }
}

// Libellé affiché d'un état de projet (le « Brouillon soumis » est un état à part entière).
export function libelleEtatProjet(statut: StatutRegistre, soumis: boolean): string {
  if (statut === 'Brouillon') return soumis ? 'Soumis à l’entité' : 'Brouillon';
  return statut;
}

// =============================================================================
// Workflow 2 — mise à jour libre
// =============================================================================
import {
  calculerLignes, financementsEgaux, localisationsEgales,
  type LigneFinancement, type LigneFinancementMaj, type Localisations,
} from './financement.js';

export type StatutMaj = 'brouillon' | 'publiee' | 'en_attente_entite' | 'en_attente_dso' | 'validee' | 'rejetee';
export type ActionMaj = 'soumettre' | 'valider-entite' | 'valider-dso' | 'rejeter';

// Champs d'une mise à jour (§11). Une seule source de vérité, partagée par les routes.
// Libres : publiés dès la soumission, tracés au journal.
export const CHAMPS_LIBRES = [
  'date_debut', 'date_fin_prevue', 'avancement_pct',
  'nom', 'description', 'beneficiaire', 'referent_nom', 'referent_tel', 'referent_email',
  'partenaire_execution', 'programme', 'resultats_attendus', 'recommandations', 'sources_biblio',
] as const;
// Soumis à validation (entité puis DSO) : alimentent les KPI ou une obligation réglementaire.
//  • financements : liste complète des bailleurs (lot B) ; le décaissement de la période
//    de chaque ligne s'ajoute à son cumul ;
//  • localisations : provinces et parts (%), ou « National » ;
//  • les MRV sont portés par indicateurs_mrv.
export const CHAMPS_VALIDES = [
  'financements', 'localisations',
  'statut_projet', 'pipeline', 'est_fvc', 'est_redd',
  'secteur_id', 'type_action',
] as const;
export const CHAMPS_MRV = ['co2_evite_tco2', 'superficie_ha', 'beneficiaires_directs', 'beneficiaires_femmes'] as const;

export type ChampLibre = (typeof CHAMPS_LIBRES)[number];
export type ChampValide = (typeof CHAMPS_VALIDES)[number];
export type ChampMrv = (typeof CHAMPS_MRV)[number];

const egal = (a: unknown, b: unknown): boolean => {
  if (a === null || a === undefined || a === '') return b === null || b === undefined || b === '';
  if (typeof a === 'number' || typeof b === 'number') return Number(a) === Number(b);
  return String(a).slice(0, 10) === String(b).slice(0, 10) || String(a) === String(b);
};

// Une mise à jour est « soumise » dès qu'un champ validé (ou un MRV) change réellement.
export function calculerTypeMaj(
  proposees: Record<string, unknown>,
  mrv: Partial<Record<ChampMrv, number | null>> | null,
  courant: Record<string, unknown>,
): 'libre' | 'soumise' {
  for (const c of CHAMPS_VALIDES) {
    if (!(c in proposees) || proposees[c] === undefined) continue;
    if (c === 'financements') {
      const propose = proposees[c] as LigneFinancementMaj[];
      const actuel = (courant.financements ?? []) as LigneFinancement[];
      if (!financementsEgaux(calculerLignes(propose, actuel), actuel)) return 'soumise';
      continue;
    }
    if (c === 'localisations') {
      if (!localisationsEgales(proposees[c] as Localisations, courant.localisations as Localisations)) return 'soumise';
      continue;
    }
    if (!egal(proposees[c], courant[c])) return 'soumise';
  }
  for (const c of CHAMPS_MRV) {
    const v = mrv?.[c];
    if (v !== undefined && v !== null && !egal(v, courant[c])) return 'soumise';
  }
  return 'libre';
}

export interface ContexteMaj {
  statut: StatutMaj;
  auteurId: string | null;
  type: 'libre' | 'soumise';     // type calculé (utile à la soumission)
  raccourciDso: boolean;          // auteur validateur ou entité d'une seule personne
}

export interface TransitionMaj {
  ok: true;
  vers: StatutMaj;
  sansValidationEntite?: boolean;
  appliquer?: boolean;           // valeurs à appliquer au projet (publiee / validee)
  niveau?: 'entite' | 'national';
}

export function verifierTransitionMaj(
  action: ActionMaj,
  ctx: ContexteMaj,
  acteur: Acteur,
): TransitionMaj | Refus {
  const estAuteur = ctx.auteurId !== null && ctx.auteurId === acteur.id;
  switch (action) {
    case 'soumettre': {
      if (!acteur.permissions('suivi:create')) return refus(403, 'Votre profil ne peut pas mettre à jour de projet.');
      if (ctx.statut !== 'brouillon' && ctx.statut !== 'rejetee') return refus(409, `Soumission impossible depuis « ${ctx.statut} ».`);
      if (!estAuteur) return refus(403, 'Seul l’auteur de la mise à jour peut la soumettre.');
      if (ctx.type === 'libre') return { ok: true, vers: 'publiee', appliquer: true };
      if (ctx.raccourciDso) return { ok: true, vers: 'en_attente_dso', sansValidationEntite: true };
      return { ok: true, vers: 'en_attente_entite' };
    }
    case 'valider-entite': {
      if (!acteur.permissions('suivi:validate:entite')) return refus(403, 'Validation réservée aux validateurs de l’entité.');
      if (!acteur.membreEntite) return refus(403, 'Ce projet n’appartient pas à votre entité.');
      if (ctx.statut !== 'en_attente_entite') return refus(409, 'Cette mise à jour n’attend plus la validation de l’entité (déjà traitée).');
      if (estAuteur) return refus(403, 'Vous ne pouvez pas valider votre propre saisie.');
      return { ok: true, vers: 'en_attente_dso' };
    }
    case 'valider-dso': {
      if (!acteur.permissions('suivi:validate:dso')) return refus(403, 'Validation nationale réservée au DSO.');
      if (ctx.statut !== 'en_attente_dso') return refus(409, 'Cette mise à jour n’attend pas la validation du DSO (déjà traitée).');
      if (estAuteur) return refus(403, 'Vous ne pouvez pas valider votre propre saisie.');
      return { ok: true, vers: 'validee', appliquer: true };
    }
    case 'rejeter': {
      if (ctx.statut === 'en_attente_entite') {
        if (!acteur.permissions('suivi:validate:entite')) return refus(403, 'Rejet réservé aux validateurs de l’entité à ce stade.');
        if (!acteur.membreEntite) return refus(403, 'Ce projet n’appartient pas à votre entité.');
        if (estAuteur) return refus(403, 'Vous ne pouvez pas rejeter votre propre saisie.');
        return { ok: true, vers: 'rejetee', niveau: 'entite' };
      }
      if (ctx.statut === 'en_attente_dso') {
        if (!acteur.permissions('suivi:validate:dso')) return refus(403, 'Rejet réservé au DSO à ce stade.');
        return { ok: true, vers: 'rejetee', niveau: 'national' };
      }
      return refus(409, 'Cette mise à jour n’est pas en attente de validation (déjà traitée).');
    }
    default:
      return refus(409, `Action inconnue : ${action as string}.`);
  }
}

// =============================================================================
// Semestres (§7.4)
// =============================================================================
export interface Semestre {
  annee: number;
  semestre: 1 | 2;
}

export const semestreDe = (d: Date): Semestre => ({
  annee: d.getUTCFullYear(),
  semestre: d.getUTCMonth() < 6 ? 1 : 2,
});

export const dateArrete = (s: Semestre): string => (s.semestre === 1 ? `${s.annee}-06-30` : `${s.annee}-12-31`);
export const debutSemestre = (s: Semestre): string => (s.semestre === 1 ? `${s.annee}-01-01` : `${s.annee}-07-01`);
export const semestrePrecedent = (s: Semestre): Semestre =>
  s.semestre === 2 ? { annee: s.annee, semestre: 1 } : { annee: s.annee - 1, semestre: 2 };
export const libelleSemestre = (s: Semestre): string => `S${s.semestre} ${s.annee}`;

// Nombre de jours avant l'arrêté où part le rappel d'actualisation.
export const JOURS_RAPPEL_ARRETE = 30;

// État d'un projet à l'arrêté (§7.5) : un projet clôturé ou intégré / mis à jour dans le
// semestre est à jour ; sinon « à actualiser », puis « dormant » au 2e semestre consécutif.
export function etatALArrete(params: {
  cloture: boolean;
  nbMajValidees: number;
  integreDansSemestre: boolean;
  etatPrecedent: 'a_jour' | 'a_actualiser' | 'dormant' | null;
}): 'a_jour' | 'a_actualiser' | 'dormant' {
  if (params.cloture || params.nbMajValidees > 0 || params.integreDansSemestre) return 'a_jour';
  if (params.etatPrecedent === 'a_actualiser' || params.etatPrecedent === 'dormant') return 'dormant';
  return 'a_actualiser';
}
