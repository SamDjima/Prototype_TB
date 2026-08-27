// Étapes des deux workflows.
// Workflow 1 (déclaration projet) : statut_registre (inchangé, logique NNO conservée).
export const ETAPES_PROJET = ['Brouillon', 'Validé tech.', 'Validé nat.', 'Actif'];
// Workflow 2 (suivi trimestriel) : 6 statuts techniques, 3 pipelines de validation.
export const ETAPES_SUIVI = ['brouillon', 'soumis_point_focal', 'soumis_dso', 'valide_dso', 'archive'];

// Libellés lisibles des statuts (techniques) de suivi.
export const STATUT_LABELS: Record<string, string> = {
  brouillon: 'Brouillon',
  soumis_point_focal: 'Soumis — Point focal',
  soumis_dso: 'Soumis — DSO',
  valide_dso: 'Validé DSO',
  rejete: 'Rejeté',
  archive: 'Archivé',
};

export function etapeIndex(statut: string, etapes: string[] = ETAPES_PROJET): number {
  // « En attente NNO » (WF1) : blocage au niveau de la validation technique (avant nat.).
  if (statut === 'En attente NNO') return etapes.indexOf('Validé tech.') + 1;
  // « rejete » (WF2) : le rapport revient à l'auteur (étape 1).
  if (statut === 'rejete') return 1;
  const i = etapes.indexOf(statut);
  return i < 0 ? 0 : i + 1;
}

export function WorkflowSteps({ statut, etapes = ETAPES_PROJET }: { statut: string; etapes?: string[] }) {
  const ETAPES = etapes;
  const n = etapeIndex(statut, etapes);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
      {ETAPES.map((_, i) => {
        const done = i < n;
        const active = i === n - 1;
        return (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            {i > 0 && (
              <div style={{ width: 10, height: 2, background: i < n ? '#1E8449' : '#e0e0e0' }} />
            )}
            <div
              style={{
                width: 20,
                height: 20,
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 9,
                fontWeight: 600,
                background: done ? (active ? '#1A5276' : '#1E8449') : '#f0f0f0',
                color: done ? '#fff' : '#aaa',
                border: done ? 'none' : '1px solid #e0e0e0',
              }}
              title={ETAPES[i]}
            >
              {i + 1}
            </div>
          </div>
        );
      })}
    </div>
  );
}

const COULEURS: Record<string, { bg: string; fg: string; border: string }> = {
  Brouillon: { bg: '#F8FAFC', fg: '#475569', border: '#CBD5E1' },
  'Validé tech.': { bg: '#FEF3C7', fg: '#92400E', border: '#FDE68A' },
  'En attente NNO': { bg: '#FFEDD5', fg: '#9A3412', border: '#FED7AA' },
  'Validé nat.': { bg: '#E0F2FE', fg: '#0369A1', border: '#BAE6FD' },
  Actif: { bg: '#DCFCE7', fg: '#15803D', border: '#BBF7D0' },
  'En cours': { bg: '#DCFCE7', fg: '#15803D', border: '#BBF7D0' },
  Approuvé: { bg: '#E0F2FE', fg: '#0369A1', border: '#BAE6FD' },
  'En recherche': { bg: '#FEF3C7', fg: '#92400E', border: '#FDE68A' },
  // Workflow 2 — suivi (statuts techniques)
  brouillon: { bg: '#F8FAFC', fg: '#475569', border: '#CBD5E1' },
  soumis_point_focal: { bg: '#FEF3C7', fg: '#92400E', border: '#FDE68A' },
  soumis_dso: { bg: '#E0F2FE', fg: '#0369A1', border: '#BAE6FD' },
  valide_dso: { bg: '#F3E8FF', fg: '#6B21A8', border: '#E9D5FF' },
  rejete: { bg: '#FEE2E2', fg: '#991B1B', border: '#FECACA' },
  archive: { bg: '#DCFCE7', fg: '#15803D', border: '#BBF7D0' },
};

export function StatutBadge({ statut }: { statut: string }) {
  const c = COULEURS[statut] ?? { bg: '#F8FAFC', fg: '#475569', border: '#CBD5E1' };
  return (
    <span
      style={{
        fontSize: 11,
        padding: '2px 8px',
        borderRadius: 6,
        fontWeight: 600,
        background: c.bg,
        color: c.fg,
        border: `1px solid ${c.border}`,
        whiteSpace: 'nowrap',
        display: 'inline-flex',
        alignItems: 'center',
      }}
    >
      {STATUT_LABELS[statut] ?? statut}
    </span>
  );
}
