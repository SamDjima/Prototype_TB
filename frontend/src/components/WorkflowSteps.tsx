// Étapes des deux circuits (Feuille de route BIS §6, §7).
// Projet : Brouillon (soumis à l'entité) → Validé tech. → [En attente NNO] → Validé nat. → Actif.
export const ETAPES_PROJET = ['Brouillon', 'Validé tech.', 'Validé nat.', 'Actif'];
// Mise à jour : brouillon → validation entité → validation DSO → validée.
export const ETAPES_MAJ = ['brouillon', 'en_attente_entite', 'en_attente_dso', 'validee'];

// Libellés des statuts de mise à jour et des états de suivi.
export const STATUT_LABELS: Record<string, string> = {
  brouillon: 'Brouillon',
  publiee: 'Publiée (champs libres)',
  en_attente_entite: 'En attente — entité',
  en_attente_dso: 'En attente — DSO',
  validee: 'Validée',
  rejetee: 'Rejetée',
  a_jour: 'À jour',
  a_actualiser: 'À actualiser',
  dormant: 'Dormant',
  soumis_entite: "Soumis à l'entité",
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
  Clôturé: { bg: '#F1F5F9', fg: '#334155', border: '#CBD5E1' },
  soumis_entite: { bg: '#FEF3C7', fg: '#92400E', border: '#FDE68A' },
  // Mises à jour
  brouillon: { bg: '#F8FAFC', fg: '#475569', border: '#CBD5E1' },
  publiee: { bg: '#ECFDF5', fg: '#047857', border: '#A7F3D0' },
  en_attente_entite: { bg: '#FEF3C7', fg: '#92400E', border: '#FDE68A' },
  en_attente_dso: { bg: '#E0F2FE', fg: '#0369A1', border: '#BAE6FD' },
  validee: { bg: '#DCFCE7', fg: '#15803D', border: '#BBF7D0' },
  rejetee: { bg: '#FEE2E2', fg: '#991B1B', border: '#FECACA' },
  // États de suivi (arrêté semestriel)
  a_jour: { bg: '#DCFCE7', fg: '#15803D', border: '#BBF7D0' },
  a_actualiser: { bg: '#FEF3C7', fg: '#92400E', border: '#FDE68A' },
  dormant: { bg: '#FEE2E2', fg: '#991B1B', border: '#FECACA' },
};

export function StatutBadge({ statut, libelle }: { statut: string; libelle?: string }) {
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
      {libelle ?? STATUT_LABELS[statut] ?? statut}
    </span>
  );
}
