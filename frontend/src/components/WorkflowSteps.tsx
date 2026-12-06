// Étapes des deux circuits (Feuille de route BIS §6, §7).
// Projet : Brouillon (soumis à l'entité) → Validé tech. → [En attente NNO] → Validé nat. → Actif.
import { t } from '../i18n';
export const ETAPES_PROJET = ['Brouillon', 'Validé tech.', 'Validé nat.', 'Actif'];
// Mise à jour : brouillon → validation entité → validation DSO → validée.
export const ETAPES_MAJ = ['brouillon', 'en_attente_entite', 'en_attente_dso', 'validee'];

// Libellés des statuts de mise à jour et des états de suivi.
export const STATUT_LABELS: Record<string, string> = {
  brouillon: t('Brouillon'),
  publiee: t('Publiée (champs libres)'),
  en_attente_entite: t('En attente — entité'),
  en_attente_dso: t('En attente — DSO'),
  validee: t('Validée'),
  rejetee: t('Rejetée'),
  a_jour: t('À jour'),
  a_actualiser: t('À actualiser'),
  dormant: t('Dormant'),
  soumis_entite: t("Soumis à l'entité"),
};

export function etapeIndex(statut: string, etapes: string[] = ETAPES_PROJET): number {
  // « En attente NNO » (WF1) : blocage au niveau de la validation technique (avant nat.).
  if (statut === 'En attente NNO') return etapes.indexOf('Validé tech.') + 1;
  // Mise à jour rejetée : retour à l'auteur ; publiée : hors circuit (terminée).
  if (statut === 'rejetee') return 1;
  if (statut === 'publiee') return etapes.length;
  const i = etapes.indexOf(statut);
  return i < 0 ? 0 : i + 1;
}

export function WorkflowSteps({ statut, etapes = ETAPES_PROJET }: { statut: string; etapes?: string[] }) {
  const n = etapeIndex(statut, etapes);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 3 }} role="img" aria-label={`Étape ${n} sur ${etapes.length}`}>
      {etapes.map((e, i) => {
        const done = i < n;
        const active = i === n - 1;
        return (
          <div key={e} style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
            {i > 0 && <div style={{ width: 12, height: 3, borderRadius: 3, background: i < n ? '#34D399' : '#E6ECEA' }} />}
            <div
              title={e}
              style={{
                width: 22, height: 22, borderRadius: '50%', display: 'grid', placeItems: 'center',
                fontSize: 10, fontWeight: 800,
                background: done ? (active ? '#0E7490' : '#10B981') : '#F2F4F7',
                color: done ? '#fff' : '#98A2B3',
                boxShadow: active ? '0 0 0 4px rgba(14,116,144,.15)' : 'none',
              }}
            >
              {done && !active ? '✓' : i + 1}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Pilules de statut : fond doux, point de couleur, sans bordure.
const COULEURS: Record<string, { bg: string; fg: string; point: string }> = {
  Brouillon: { bg: '#F2F4F7', fg: '#475467', point: '#98A2B3' },
  'Validé tech.': { bg: '#FEF0C7', fg: '#93370D', point: '#F79009' },
  'En attente NNO': { bg: '#FFEAD5', fg: '#9C2A10', point: '#EF6820' },
  'Validé nat.': { bg: '#DFF6FB', fg: '#0E7490', point: '#06AED4' },
  Actif: { bg: '#DCFAE6', fg: '#067647', point: '#17B26A' },
  'En cours': { bg: '#DCFAE6', fg: '#067647', point: '#17B26A' },
  Approuvé: { bg: '#DFF6FB', fg: '#0E7490', point: '#06AED4' },
  'En recherche': { bg: '#FEF0C7', fg: '#93370D', point: '#F79009' },
  Clôturé: { bg: '#F2F4F7', fg: '#344054', point: '#667085' },
  soumis_entite: { bg: '#FEF0C7', fg: '#93370D', point: '#F79009' },
  // Mises à jour
  brouillon: { bg: '#F2F4F7', fg: '#475467', point: '#98A2B3' },
  publiee: { bg: '#ECFDF3', fg: '#067647', point: '#17B26A' },
  en_attente_entite: { bg: '#FEF0C7', fg: '#93370D', point: '#F79009' },
  en_attente_dso: { bg: '#DFF6FB', fg: '#0E7490', point: '#06AED4' },
  validee: { bg: '#DCFAE6', fg: '#067647', point: '#17B26A' },
  rejetee: { bg: '#FEE4E2', fg: '#B42318', point: '#F04438' },
  // États de suivi (arrêté semestriel)
  a_jour: { bg: '#DCFAE6', fg: '#067647', point: '#17B26A' },
  a_actualiser: { bg: '#FEF0C7', fg: '#93370D', point: '#F79009' },
  dormant: { bg: '#FEE4E2', fg: '#B42318', point: '#F04438' },
};

export function StatutBadge({ statut, libelle }: { statut: string; libelle?: string }) {
  const c = COULEURS[statut] ?? { bg: '#F2F4F7', fg: '#475467', point: '#98A2B3' };
  return (
    <span
      style={{
        fontSize: 11, padding: '3px 10px 3px 8px', borderRadius: 999, fontWeight: 700,
        background: c.bg, color: c.fg, whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 6,
      }}
    >
      <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: '50%', background: c.point, flexShrink: 0 }} />
      {libelle ?? STATUT_LABELS[statut] ?? t(statut)}
    </span>
  );
}
