// Étapes des deux workflows.
export const ETAPES_PROJET = ['Brouillon', 'Validé tech.', 'Validé nat.', 'Actif'];
export const ETAPES_SUIVI = ['Saisie', 'Validé tech.', 'Validé DSO', 'Archivé'];

export function etapeIndex(statut: string, etapes: string[] = ETAPES_PROJET): number {
  // « En attente NNO » est un blocage au niveau de la validation technique (avant nat.).
  if (statut === 'En attente NNO') return etapes.indexOf('Validé tech.') + 1;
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

const COULEURS: Record<string, { bg: string; fg: string }> = {
  Brouillon: { bg: '#F2F3F4', fg: '#5D6D7E' },
  'Validé tech.': { bg: '#FCF3CF', fg: '#7D6608' },
  'En attente NNO': { bg: '#FDEBD0', fg: '#B9770E' },
  'Validé nat.': { bg: '#D6EAF8', fg: '#1A5276' },
  Actif: { bg: '#D5F5E3', fg: '#1E8449' },
  'En cours': { bg: '#D5F5E3', fg: '#1E8449' },
  Approuvé: { bg: '#D6EAF8', fg: '#1A5276' },
  'En recherche': { bg: '#FCF3CF', fg: '#7D6608' },
  // Workflow 2 — suivi
  Saisie: { bg: '#F2F3F4', fg: '#5D6D7E' },
  'Validé DSO': { bg: '#F4ECF7', fg: '#6C3483' },
  Archivé: { bg: '#D5F5E3', fg: '#1E8449' },
};

export function StatutBadge({ statut }: { statut: string }) {
  const c = COULEURS[statut] ?? { bg: '#F2F3F4', fg: '#5D6D7E' };
  return (
    <span
      style={{
        fontSize: 10,
        padding: '2px 8px',
        borderRadius: 20,
        fontWeight: 600,
        background: c.bg,
        color: c.fg,
        whiteSpace: 'nowrap',
      }}
    >
      {statut}
    </span>
  );
}
