import { useCallback, useEffect, useState } from 'react';
import { projetsApi, type ProjetListe, type ActionWorkflow } from '../api/projets';
import { useAuth } from '../auth/AuthContext';
import { WorkflowSteps, StatutBadge } from '../components/WorkflowSteps';

interface ActionDispo {
  action: ActionWorkflow;
  label: string;
  couleur: string;
}

// Détermine les actions de workflow disponibles pour une ligne, selon statut + permissions.
function actionsDisponibles(
  statut: string,
  can: (p: 'projet:validate:tech' | 'projet:validate:nat') => boolean,
): ActionDispo[] {
  const a: ActionDispo[] = [];
  if (statut === 'Brouillon' && can('projet:validate:tech')) {
    a.push({ action: 'valider-tech', label: 'Valider tech.', couleur: '#1A5276' });
  }
  if (statut === 'Validé tech.' && can('projet:validate:nat')) {
    a.push({ action: 'valider-nat', label: 'Valider nat. + ID', couleur: '#6C3483' });
  }
  if (statut === 'Validé nat.' && can('projet:validate:nat')) {
    a.push({ action: 'publier', label: 'Publier', couleur: '#1E8449' });
  }
  if ((statut === 'Validé tech.' || statut === 'Validé nat.') &&
      (can('projet:validate:tech') || can('projet:validate:nat'))) {
    a.push({ action: 'rejeter', label: 'Rejeter', couleur: '#922B21' });
  }
  return a;
}

export function RegistrePage() {
  const { can } = useAuth();
  const [projets, setProjets] = useState<ProjetListe[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState<string | null>(null);

  const charger = useCallback(() => {
    projetsApi
      .liste()
      .then((d) => setProjets(d.projets))
      .catch(() => setErreur('Impossible de charger le registre.'));
  }, []);

  useEffect(() => charger(), [charger]);

  async function agir(p: ProjetListe, action: ActionWorkflow) {
    setErreur(null);
    setEnCours(p.id + action);
    try {
      await projetsApi.transition(p.id, action);
      charger();
    } catch (e) {
      const err = e as { response?: { data?: { error?: string } } };
      setErreur(err.response?.data?.error ?? 'Action refusée.');
    } finally {
      setEnCours(null);
    }
  }

  const canValider = (p: 'projet:validate:tech' | 'projet:validate:nat') => can(p);
  const colonneActions = projets.some((p) => actionsDisponibles(p.statut_registre, canValider).length);

  return (
    <div style={S.card}>
      <div style={S.cardTitle}>Registre des projets · {projets.length} visible(s)</div>
      {erreur && <div style={S.error}>{erreur}</div>}
      <table style={S.table}>
        <thead>
          <tr>
            {['ID national', 'Projet', 'Secteur', 'Province', 'Bailleur', 'Statut projet', 'Progression', 'Registre'].map(
              (h) => (
                <th key={h} style={S.th}>
                  {h}
                </th>
              ),
            )}
            {colonneActions && <th style={S.th}>Actions</th>}
          </tr>
        </thead>
        <tbody>
          {projets.map((p) => {
            const actions = actionsDisponibles(p.statut_registre, canValider);
            return (
              <tr key={p.id}>
                <td style={S.td}>
                  <span style={S.pid}>{p.id_national ?? '—'}</span>
                </td>
                <td style={S.td}>{p.nom}</td>
                <td style={S.td}>{p.secteur}</td>
                <td style={S.td}>{p.province}</td>
                <td style={S.td}>{p.bailleur ?? '—'}</td>
                <td style={S.td}>
                  <StatutBadge statut={p.statut_projet} />
                </td>
                <td style={S.td}>
                  <WorkflowSteps statut={p.statut_registre} />
                </td>
                <td style={S.td}>
                  <StatutBadge statut={p.statut_registre} />
                </td>
                {colonneActions && (
                  <td style={S.td}>
                    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                      {actions.map((act) => (
                        <button
                          key={act.action}
                          disabled={enCours === p.id + act.action}
                          onClick={() => agir(p, act.action)}
                          style={{ ...S.actionBtn, background: act.couleur }}
                        >
                          {enCours === p.id + act.action ? '…' : act.label}
                        </button>
                      ))}
                    </div>
                  </td>
                )}
              </tr>
            );
          })}
          {projets.length === 0 && (
            <tr>
              <td style={S.td} colSpan={9}>
                Aucun projet visible pour ce profil.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  card: {
    background: '#fff',
    border: '1px solid #e0e0e0',
    borderRadius: 12,
    padding: '.875rem 1.125rem',
    overflowX: 'auto',
  },
  cardTitle: { fontSize: 13, fontWeight: 600, color: '#555', marginBottom: 10 },
  error: {
    padding: '8px 12px',
    background: '#FDEDEC',
    border: '1px solid #F1948A',
    color: '#922B21',
    borderRadius: 8,
    fontSize: 12,
    marginBottom: 10,
  },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 12 },
  th: {
    padding: '8px 9px',
    textAlign: 'left',
    fontWeight: 600,
    color: '#666',
    borderBottom: '1px solid #e0e0e0',
    background: '#f9f9f9',
    fontSize: 11,
    whiteSpace: 'nowrap',
  },
  td: { padding: '8px 9px', borderBottom: '1px solid #f0f0f0', verticalAlign: 'middle' },
  pid: {
    fontSize: 10,
    fontFamily: 'monospace',
    color: '#1A5276',
    fontWeight: 600,
    background: '#EBF5FB',
    padding: '2px 5px',
    borderRadius: 4,
  },
  actionBtn: {
    fontSize: 10,
    padding: '4px 8px',
    borderRadius: 6,
    border: 'none',
    color: '#fff',
    cursor: 'pointer',
    fontWeight: 600,
  },
};
