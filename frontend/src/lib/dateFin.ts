// =============================================================================
// Logique de couleur de la date de fin prévisionnelle (BLOC 3). Module logique pur
// (aucun JSX). Le composant d'affichage vit dans components/DateFin.tsx.
//
// `couleur` = couleur du TEXTE de la date de fin (liste + fiche).
// `badge`   = pastille informative RÉSERVÉE À LA FICHE (icône + libellé) ; null en
//             l'absence de date. La vue liste n'affiche jamais le badge.
//
// Ordre de priorité (Clôturé l'emporte toujours, même si la date est future) :
//   1. pas de date               → neutre, pas de badge
//   2. statut_projet = 'Clôturé' → vert, badge « ✅ Clôturé »           (texte vert)
//   3. date non dépassée         → « ✅ Dans les temps »                (texte standard)
//   4. dépassée + prolongé       → orange, badge « 🟠 Prolongé »        (texte orange)
//   5. dépassée + non prolongé   → rouge, badge « 🔴 Retard »           (texte rouge)
//
// « Finalisé » = statut_projet === 'Clôturé' uniquement (décision D2 : « Archivé »
// reste réservé aux rapports de suivi et n'existe pas pour un projet).
// =============================================================================
import { t } from '../i18n';

export type EtatDateFin = 'aucune' | 'a_venir' | 'termine' | 'retard' | 'prolonge';

export interface BadgeDateFin {
  label: string;
  icone: string;
  bg: string;
  color: string;
}

export interface CouleurDateFin {
  etat: EtatDateFin;
  couleur: string;           // couleur du texte de la date de fin
  badge: BadgeDateFin | null; // pastille pour la fiche uniquement
}

const VERT = '#079455';
const ORANGE = '#DC6803';
const ROUGE = '#C0392B';
const STANDARD = '#333';

function estFinalise(statutProjet: string | null | undefined): boolean {
  return statutProjet === 'Clôturé';
}

export function evaluerDateFin(
  dateFin: string | null | undefined,
  statutProjet: string | null | undefined,
  prolonge: boolean,
  aujourdhui: Date = new Date(),
): CouleurDateFin {
  if (!dateFin) return { etat: 'aucune', couleur: STANDARD, badge: null };

  // Clôturé : prioritaire, quel que soit l'état de la date.
  if (estFinalise(statutProjet)) {
    return { etat: 'termine', couleur: VERT, badge: { label: t('Clôturé'), icone: '✅', bg: '#EAFAF1', color: VERT } };
  }

  const fin = new Date(dateFin.slice(0, 10) + 'T00:00:00');
  const today = new Date(aujourdhui.getFullYear(), aujourdhui.getMonth(), aujourdhui.getDate());
  const depassee = fin < today;

  // Date non dépassée : texte standard en liste, badge « Dans les temps » en fiche.
  if (!depassee) {
    return { etat: 'a_venir', couleur: STANDARD, badge: { label: t('Dans les temps'), icone: '✅', bg: '#EAFAF1', color: VERT } };
  }
  if (prolonge) {
    return { etat: 'prolonge', couleur: ORANGE, badge: { label: t('Prolongé'), icone: '🟠', bg: '#FDEBD0', color: ORANGE } };
  }
  return { etat: 'retard', couleur: ROUGE, badge: { label: t('Retard'), icone: '🔴', bg: '#FDEDEC', color: ROUGE } };
}

// Compte « en retard » pour les Tâches en attente (rouge uniquement — D6).
export function estEnRetard(
  dateFin: string | null | undefined,
  statutProjet: string | null | undefined,
  prolonge: boolean,
  aujourdhui: Date = new Date(),
): boolean {
  return evaluerDateFin(dateFin, statutProjet, prolonge, aujourdhui).etat === 'retard';
}
