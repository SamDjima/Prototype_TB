// =============================================================================
// Utilitaires de formatage partagés (briefing Phase 2 v3.0, §7).
// Standard UNIQUE des montants dans toute l'application : USD, seule devise de la plateforme.
// =============================================================================

// formatMontant(57300000)       → "57 300 000 USD"
// formatMontant(57300000, true) → "57,3 M USD"
export function formatMontant(valeur: number | string | null | undefined, abrege = false): string {
  const v = Number(valeur ?? 0);
  if (abrege) return `${(v / 1_000_000).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} M USD`;
  return `${v.toLocaleString('fr-FR')} USD`;
}

// Nombre lisible (séparateurs FR), pour les indicateurs non monétaires.
export function formatNombre(valeur: number | string | null | undefined): string {
  return Number(valeur ?? 0).toLocaleString('fr-FR');
}

// formatDate('2026-03-31') → "31/03/2026" ; null/vide → "—".
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const [a, m, j] = iso.slice(0, 10).split('-');
  if (!a || !m || !j) return '—';
  return `${j}/${m}/${a}`;
}

// Messages d'erreur compréhensibles (briefing §7, Bug #4).
export const ERROR_MESSAGES: Record<string, string> = {
  permission_denied: "Vous n'avez pas les droits nécessaires pour cette action.",
  referential_used:
    'Ce référentiel est utilisé par des projets actifs. Désactivez-le plutôt que de le supprimer.',
  workflow_invalid: "Cette action n'est pas autorisée à ce stade du workflow.",
};
