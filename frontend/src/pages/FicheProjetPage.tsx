import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { projetsApi, type ProjetDetail, type SuiviHisto } from '../api/projets';
import { WorkflowSteps, StatutBadge, STATUT_LABELS, ETAPES_PROJET } from '../components/WorkflowSteps';
import { formatMontant, formatNombre } from '../lib/format';

export function FicheProjetPage() {
  const { id } = useParams<{ id: string }>();
  const nav = useNavigate();
  const [projet, setProjet] = useState<ProjetDetail | null>(null);
  const [suivis, setSuivis] = useState<SuiviHisto[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    projetsApi
      .fiche(id)
      .then((d) => { setProjet(d.projet); setSuivis(d.suivis); })
      .catch((e) => setErreur(e?.response?.data?.error ?? 'Projet introuvable.'));
  }, [id]);

  if (erreur) {
    return (
      <div style={S.card}>
        <div style={S.error}>{erreur}</div>
        <button style={S.retour} onClick={() => nav('/registre')}>← Retour au registre</button>
      </div>
    );
  }
  if (!projet) return <div style={{ color: '#888', padding: '1rem' }}>Chargement de la fiche…</div>;

  const engage = Number(projet.montant_engage);
  const decaisse = Number(projet.montant_decaisse);
  const taux = engage > 0 ? Math.round((decaisse / engage) * 100) : 0;
  const nom = (p?: string | null, n?: string | null) => [p, n].filter(Boolean).join(' ') || '—';

  return (
    <>
      <button style={S.retour} onClick={() => nav('/registre')}>← Retour au registre</button>

      {/* En-tête */}
      <div style={S.entete}>
        <div>
          <div style={{ fontSize: 11, color: '#888' }}>{projet.id_national ?? 'Sans identifiant national'}</div>
          <h2 style={{ margin: '2px 0', fontSize: 18, color: '#1A5276' }}>{projet.nom}</h2>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
            <StatutBadge statut={projet.statut_registre} />
            <span style={S.chip}>{projet.secteur_nom}</span>
            <span style={S.chip}>{projet.province}</span>
            <span style={S.chip}>{projet.pipeline === 'actif_finance' ? 'Actif (financé)' : 'Amont (non financé)'}</span>
            {projet.est_fvc && <span style={{ ...S.chip, background: '#F4ECF7', color: '#6C3483' }}>FVC</span>}
            {projet.est_redd && <span style={{ ...S.chip, background: '#FDEDEC', color: '#922B21' }}>REDD+</span>}
            {projet.nno_requise && (
              <span style={{ ...S.chip, background: '#FDEBD0', color: '#B9770E' }}>
                NNO {projet.nno_validee ? '✓ validée' : 'requise'}
              </span>
            )}
          </div>
        </div>
        <div style={{ minWidth: 220 }}>
          <div style={{ fontSize: 11, color: '#888', marginBottom: 4 }}>Workflow de déclaration</div>
          <WorkflowSteps statut={projet.statut_registre} etapes={ETAPES_PROJET} />
        </div>
      </div>

      {projet.description && <div style={S.desc}>{projet.description}</div>}

      <div style={S.cols}>
        {/* Identification */}
        <div style={S.card}>
          <div style={S.titre}>Identification</div>
          <Ligne k="ID national" v={projet.id_national ?? '—'} />
          <Ligne k="Bailleur" v={projet.bailleur_nom ?? projet.bailleur_principal ?? '—'} />
          <Ligne k="Institution déclarante" v={projet.institution_nom} />
          <Ligne k="Référent" v={nom(projet.referent_prenom, projet.referent_nom)} />
          <Ligne k="Chargé de suivi" v={nom(projet.cs_prenom, projet.cs_nom)} />
          <Ligne k="Type d'action" v={projet.type_action ?? '—'} />
          <Ligne k="Programme" v={projet.programme ?? '—'} />
          <Ligne k="Partenaire d'exécution" v={projet.partenaire_execution ?? '—'} />
          <Ligne k="Code partenaire" v={projet.code_partenaire ?? '—'} />
        </div>

        {/* Financement */}
        <div style={S.card}>
          <div style={S.titre}>Financement</div>
          <Ligne k="Engagé" v={formatMontant(projet.montant_engage)} />
          <Ligne k="Approuvé" v={formatMontant(projet.montant_approuve)} />
          <Ligne k="Décaissé" v={formatMontant(projet.montant_decaisse)} />
          <Ligne k="Taux de décaissement" v={`${taux}%`} />
          <div style={{ margin: '8px 0' }}>
            <div style={S.barreFond}><div style={{ ...S.barre, width: `${Math.min(100, taux)}%` }} /></div>
          </div>
          <div style={S.titre}>Rôles des entités</div>
          <Ligne k="Exécution" v={projet.entite_execution_nom ?? '—'} />
          <Ligne k="Supervision" v={projet.entite_supervision_nom ?? '—'} />
          <Ligne k="Bénéficiaire" v={projet.entite_beneficiaire_nom ?? '—'} />
          <Ligne k="Responsable risques" v={projet.entite_responsable_risques_nom ?? '—'} />
        </div>
      </div>

      {/* Historique de suivi */}
      <div style={S.card}>
        <div style={S.titre}>Historique du suivi trimestriel · {suivis.length}</div>
        <table style={S.table}>
          <thead><tr>{['Période', 'Statut', 'Décaissé (période)', 'Cumulé', 'Avanc.', 'CO₂ (t)', 'Bénéf.'].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
          <tbody>
            {suivis.map((s) => (
              <tr key={s.id}>
                <td style={S.td}>{s.trimestre} {s.annee}</td>
                <td style={S.td}><span style={S.miniBadge}>{STATUT_LABELS[s.statut] ?? s.statut}</span></td>
                <td style={S.td}>{formatMontant(s.decaissement_periode, true)}</td>
                <td style={S.td}>{formatMontant(s.decaissement_cumule, true)}</td>
                <td style={S.td}>{Number(s.avancement_pct)}%</td>
                <td style={S.td}>{formatNombre(s.co2_evite_tco2 ?? 0)}</td>
                <td style={S.td}>{formatNombre(s.beneficiaires_directs ?? 0)}</td>
              </tr>
            ))}
            {suivis.length === 0 && <tr><td style={S.td} colSpan={7}>Aucun rapport de suivi pour ce projet.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Ligne({ k, v }: { k: string; v: string }) {
  return (
    <div style={S.ligne}>
      <span style={{ color: '#888' }}>{k}</span>
      <span style={{ fontWeight: 500, color: '#333', textAlign: 'right' }}>{v}</span>
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  retour: { background: 'transparent', border: 'none', color: '#1A5276', cursor: 'pointer', fontSize: 12, fontWeight: 600, marginBottom: 10, padding: 0 },
  entete: { display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', background: '#fff', border: '1px solid #e0e0e0', borderRadius: 12, padding: '1rem 1.2rem', marginBottom: '.6rem' },
  chip: { fontSize: 10, padding: '2px 9px', borderRadius: 12, fontWeight: 600, background: '#EBF5FB', color: '#1A5276' },
  desc: { background: '#fff', border: '1px solid #e0e0e0', borderRadius: 10, padding: '10px 14px', fontSize: 13, color: '#555', marginBottom: '.6rem', lineHeight: 1.5 },
  cols: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: '.6rem' },
  card: { background: '#fff', border: '1px solid #e0e0e0', borderRadius: 12, padding: '1rem 1.2rem' },
  titre: { fontSize: 12, fontWeight: 700, color: '#1A5276', margin: '4px 0 8px', paddingBottom: 5, borderBottom: '2px solid #AED6F1' },
  ligne: { display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 12, padding: '4px 0', borderBottom: '1px solid #f2f5f7' },
  barreFond: { background: '#eee', borderRadius: 6, height: 10, overflow: 'hidden' },
  barre: { height: '100%', background: '#1E8449' },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 12 },
  th: { padding: '8px 9px', textAlign: 'left', fontWeight: 600, color: '#666', borderBottom: '1px solid #e0e0e0', background: '#f9f9f9', fontSize: 11, whiteSpace: 'nowrap' },
  td: { padding: '8px 9px', borderBottom: '1px solid #f0f0f0' },
  miniBadge: { fontSize: 10, padding: '2px 8px', borderRadius: 12, fontWeight: 600, background: '#F2F3F4', color: '#5D6D7E', whiteSpace: 'nowrap' },
  error: { padding: '10px 14px', background: '#FDEDEC', border: '1px solid #F1948A', color: '#922B21', borderRadius: 8, fontSize: 13, marginBottom: 10 },
};
