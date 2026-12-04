// Sélecteur de la devise d'affichage (XAF / USD / EUR), en tête de page.
// Charge les taux en vigueur ; indique le taux appliqué et sa date.
import { useEffect } from 'react';
import { projetsApi } from '../api/projets';
import { DEVISES, definirDevise, definirTaux, deviseEffective, tauxApplique, useDevise, type Devise } from '../lib/devise';
import { formatDate } from '../lib/format';

export function SelecteurDevise() {
  const devise = useDevise();
  useEffect(() => {
    projetsApi.reference().then((r) => definirTaux(r.taux ?? [])).catch(() => {});
  }, []);
  const t = tauxApplique();
  const sansTaux = devise !== deviseEffective();
  return (
    <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 10, fontSize: 12, color: '#475569', marginBottom: 8, flexWrap: 'wrap' }}>
      {t && (
        <span title={t.source ?? undefined}>
          1 USD = {Number(t.xaf_par_unite).toLocaleString('fr-FR')} XAF au {formatDate(t.date_effet)}
          {devise === 'EUR' && ' · 1 EUR = 655,957 XAF'}
          {t.source && /démonstration/i.test(t.source) && <strong style={{ color: '#922B21' }}> (valeur de démonstration)</strong>}
        </span>
      )}
      {sansTaux && <span style={{ color: '#922B21' }}>Aucun taux en vigueur : montants affichés en USD.</span>}
      <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        Devise d'affichage
        <select value={devise} onChange={(e) => definirDevise(e.target.value as Devise)}
          style={{ padding: '4px 8px', border: '1px solid #CBD5E1', borderRadius: 6, fontSize: 12 }}>
          {DEVISES.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
      </label>
      <span style={{ fontSize: 11, color: '#94A3B8' }}>Saisie toujours en USD</span>
    </div>
  );
}
