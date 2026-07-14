// Composant d'affichage de la date de fin prévisionnelle (BLOC 3) :
// date formatée (JJ/MM/AAAA) + icône couleur + badge éventuel « Retard » / « Prolongé ».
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
  const icone = e.etat === 'termine' ? '✅ ' : e.etat === 'retard' ? '🔴 ' : e.etat === 'prolonge' ? '🟠 ' : '';
  const gras = e.etat === 'retard' || e.etat === 'prolonge';
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
      <span style={{ color: e.couleur, fontWeight: gras ? 700 : 400 }}>
        {icone}
        {formatDate(date)}
      </span>
      {e.badge && (
        <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 7px', borderRadius: 10, background: e.badgeBg, color: e.badgeColor }}>
          {e.badge}
        </span>
      )}
    </span>
  );
}
