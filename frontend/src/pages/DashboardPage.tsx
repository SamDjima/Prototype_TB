import { useEffect, useState } from 'react';
import { projetsApi, type Kpi } from '../api/projets';
import { useAuth } from '../auth/AuthContext';

const fmtM = (v: string | number) => `$${(Number(v) / 1_000_000).toFixed(1)}M`;

export function DashboardPage() {
  const { user } = useAuth();
  const [kpi, setKpi] = useState<Kpi | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    projetsApi
      .kpi()
      .then(setKpi)
      .catch(() => setErreur('Impossible de charger les indicateurs (API démarrée ?).'));
  }, []);

  if (!user) return null;

  return (
    <>
      <div style={S.roleBar}>
        <strong style={{ color: '#1A5276' }}>Profil : {user.role}</strong>
        <span style={{ color: '#888', fontSize: 12 }}>{user.description}</span>
      </div>

      {erreur && <div style={S.error}>{erreur}</div>}

      {kpi && (
        <>
          <div style={S.kpiGrid}>
            <Kpicard label="Total mobilisé" value={fmtM(kpi.total_mobilise)} color="#1A5276" bg="#EBF5FB" />
            <Kpicard label="Approuvé" value={fmtM(kpi.total_approuve)} color="#1E8449" bg="#EAFAF1" />
            <Kpicard label="Décaissé" value={fmtM(kpi.total_decaisse)} color="#0E6655" bg="#E8F8F5" />
            <Kpicard label="Projets actifs" value={kpi.projets_actifs} color="#7D6608" bg="#FEF9E7" />
            <Kpicard label="Projets FVC" value={kpi.projets_fvc} color="#6C3483" bg="#F4ECF7" />
            <Kpicard label="REDD+" value={kpi.projets_redd} color="#922B21" bg="#FDEDEC" />
          </div>

          <div style={S.pipeline}>
            <div style={{ ...S.pipCard, borderLeft: '4px solid #1A5276', background: '#EBF5FB' }}>
              <div style={S.pipLabel}>Pipeline actif (financés)</div>
              <div style={{ fontSize: 24, fontWeight: 600, color: '#1A5276' }}>{kpi.projets_actifs}</div>
              <div style={S.pipSub}>{fmtM(kpi.total_mobilise)} mobilisés</div>
            </div>
            <div style={{ ...S.pipCard, borderLeft: '4px solid #D4AC0D', background: '#FEF9E7' }}>
              <div style={S.pipLabel}>Pipeline amont (non financés)</div>
              <div style={{ fontSize: 24, fontWeight: 600, color: '#7D6608' }}>{kpi.projets_amont}</div>
              <div style={S.pipSub}>Idées / concepts / en recherche</div>
            </div>
          </div>
        </>
      )}
    </>
  );
}

function Kpicard({ label, value, color, bg }: { label: string; value: string | number; color: string; bg: string }) {
  return (
    <div style={{ background: bg, borderRadius: 10, padding: '.875rem', border: `1px solid ${color}33` }}>
      <div style={{ fontSize: 11, color: '#666', marginBottom: 5 }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 600, color }}>{value}</div>
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  roleBar: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '.5rem 1rem',
    background: '#fff',
    border: '1px solid #e0e0e0',
    borderRadius: 10,
    marginBottom: '.75rem',
  },
  error: {
    padding: '10px 14px',
    background: '#FDEDEC',
    border: '1px solid #F1948A',
    color: '#922B21',
    borderRadius: 8,
    fontSize: 13,
    marginBottom: '.75rem',
  },
  kpiGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit,minmax(145px,1fr))',
    gap: 9,
    marginBottom: '.75rem',
  },
  pipeline: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 9 },
  pipCard: { borderRadius: 10, padding: '.875rem', border: '1px solid #e0e0e0' },
  pipLabel: { fontSize: 11, color: '#888', marginBottom: 4 },
  pipSub: { fontSize: 10, color: '#888', marginTop: 2 },
};
