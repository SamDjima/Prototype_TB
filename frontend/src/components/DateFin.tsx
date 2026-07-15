// Composant d'affichage de la date de fin prévisionnelle pour la FICHE détaillée
// (BLOC 3 / Ajustement 4) : date formatée (JJ/MM/AAAA) en texte coloré + badge
// informatif « 🔴 Retard » / « 🟠 Prolongé » / « ✅ Dans les temps » / « ✅ Clôturé ».
// La vue liste n'utilise PAS ce composant (elle n'affiche que le texte coloré).
import { formatDate } from '../lib/format';
import { evaluerDateFin } from '../lib/dateFin';

export function DateFin({
  date,
  statutProjet,
  prolonge,
}: {
  date: string | null | undefined;
  statutProjet: string | null | undefined;
  prolonge: boolean;
}) {
  const e = evaluerDateFin(date, statutProjet, prolonge);
  const gras = e.etat === 'retard' || e.etat === 'prolonge';
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
      <span style={{ color: e.couleur, fontWeight: gras ? 700 : 400 }}>{formatDate(date)}</span>
      {e.badge && (
        <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 7px', borderRadius: 10, background: e.badge.bg, color: e.badge.color }}>
          {e.badge.icone} {e.badge.label}
        </span>
      )}
    </span>
  );
}
