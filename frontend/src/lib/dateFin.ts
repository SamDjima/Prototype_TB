// =============================================================================
// Logique de couleur de la date de fin prévisionnelle (BLOC 3). Module logique pur
// (aucun JSX). Le composant d'affichage vit dans components/DateFin.tsx.
//
//   • pas de date                              → neutre (—)
//   • date non dépassée                        → noir/gris, aucun indicateur
//   • dépassée + statut_projet = 'Clôturé'     → vert ✅ (projet terminé)
//   • dépassée + non clôturé + prolongé        → orange 🟠 « Prolongé »
//   • dépassée + non clôturé + non prolongé    → rouge 🔴 « Retard »
//
// « Finalisé » = statut_projet === 'Clôturé' uniquement (décision D2 : « Archivé »
// reste réservé aux rapports de suivi et n'existe pas pour un projet).
// =============================================================================

export type EtatDateFin = 'aucune' | 'a_venir' | 'termine' | 'retard' | 'prolonge';

export interface CouleurDateFin {
  etat: EtatDateFin;
  couleur: string;
  badge: string | null;
  badgeBg?: string;
  badgeColor?: string;
}

function estFinalise(statutProjet: string | null | undefined): boolean {
  return statutProjet === 'Clôturé';
}

export function evaluerDateFin(
  dateFin: string | null | undefined,
  statutProjet: string | null | undefined,
  prolonge: boolean,
  aujourdhui: Date = new Date(),
): CouleurDateFin {
  if (!dateFin) return { etat: 'aucune', couleur: '#333', badge: null };
  const fin = new Date(dateFin.slice(0, 10) + 'T00:00:00');
  const today = new Date(aujourdhui.getFullYear(), aujourdhui.getMonth(), aujourdhui.getDate());
  const depassee = fin < today;
  if (!depassee) return { etat: 'a_venir', couleur: '#333', badge: null };
  if (estFinalise(statutProjet)) return { etat: 'termine', couleur: '#1E8449', badge: null };
  if (prolonge) return { etat: 'prolonge', couleur: '#B9770E', badge: 'Prolongé', badgeBg: '#FDEBD0', badgeColor: '#B9770E' };
  return { etat: 'retard', couleur: '#C0392B', badge: 'Retard', badgeBg: '#FDEDEC', badgeColor: '#C0392B' };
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
