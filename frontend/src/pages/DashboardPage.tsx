import { useEffect, useState } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  ArcElement,
  Tooltip,
  Legend,
  type ChartOptions,
} from 'chart.js';
import { Bar, Doughnut } from 'react-chartjs-2';
import { projetsApi, type Kpi, type Graphiques } from '../api/projets';
import { useAuth } from '../auth/AuthContext';

ChartJS.register(CategoryScale, LinearScale, BarElement, ArcElement, Tooltip, Legend);

const fmtM = (v: string | number) => `$${(Number(v) / 1_000_000).toFixed(1)}M`;
const enM = (v: string | number) => Math.round((Number(v) / 1_000_000) * 10) / 10;
const PALETTE = ['#1A5276', '#1E8449', '#D4AC0D', '#2471A3', '#5D6D7E', '#922B21', '#6C3483', '#0E6655'];

export function DashboardPage() {
  const { user } = useAuth();
  const [kpi, setKpi] = useState<Kpi | null>(null);
  const [graph, setGraph] = useState<Graphiques | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    projetsApi.kpi().then(setKpi).catch(() => setErreur('Impossible de charger les indicateurs (API démarrée ?).'));
    projetsApi.graphiques().then(setGraph).catch(() => {});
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

      {graph && (
        <div style={S.charts}>
          <ChartCard titre="Financement par année (M$)">
            <Bar
              data={{
                labels: graph.parAnnee.map((a) => String(a.annee)),
                datasets: [
                  { label: 'Engagé', data: graph.parAnnee.map((a) => enM(a.engage)), backgroundColor: '#1A5276' },
                  { label: 'Décaissé', data: graph.parAnnee.map((a) => enM(a.decaisse)), backgroundColor: '#1E8449' },
                ],
              }}
              options={optBar}
            />
          </ChartCard>

          <ChartCard titre="Répartition par secteur (nb projets)">
            <Doughnut
              data={{
                labels: graph.parSecteur.map((s) => s.nom),
                datasets: [
                  {
                    data: graph.parSecteur.map((s) => Number(s.nb)),
                    backgroundColor: graph.parSecteur.map((s) => s.couleur),
                    borderWidth: 2,
                    borderColor: '#fff',
                  },
                ],
              }}
              options={optDoughnut}
            />
          </ChartCard>

          <ChartCard titre="Financement par bailleur (M$)">
            <Bar
              data={{
                labels: graph.parBailleur.map((b) => b.bailleur_code),
                datasets: [
                  { label: 'Engagé', data: graph.parBailleur.map((b) => enM(b.total_engage)), backgroundColor: '#1A5276' },
                  { label: 'Décaissé', data: graph.parBailleur.map((b) => enM(b.total_decaisse)), backgroundColor: '#1E8449' },
                ],
              }}
              options={optBar}
            />
          </ChartCard>

          <ChartCard titre="Par type d'action">
            <Doughnut
              data={{
                labels: graph.parTypeAction.map((t) => t.type_action),
                datasets: [
                  {
                    data: graph.parTypeAction.map((t) => Number(t.nb)),
                    backgroundColor: ['#1E8449', '#1A5276', '#5D6D7E'],
                    borderWidth: 2,
                    borderColor: '#fff',
                  },
                ],
              }}
              options={optDoughnut}
            />
          </ChartCard>

          <ChartCard titre="Projets par province" large>
            <Bar
              data={{
                labels: graph.parProvince.map((p) => p.province),
                datasets: [
                  {
                    label: 'Projets',
                    data: graph.parProvince.map((p) => Number(p.nb)),
                    backgroundColor: graph.parProvince.map((p, i) => p.couleur ?? PALETTE[i % PALETTE.length]),
                  },
                ],
              }}
              options={optBarH}
            />
          </ChartCard>
        </div>
      )}
    </>
  );
}

function ChartCard({ titre, large, children }: { titre: string; large?: boolean; children: React.ReactNode }) {
  return (
    <div style={{ ...S.chartCard, gridColumn: large ? '1 / -1' : undefined }}>
      <div style={S.chartTitle}>{titre}</div>
      <div style={{ height: 240 }}>{children}</div>
    </div>
  );
}

const optBar: ChartOptions<'bar'> = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } } },
  scales: { y: { beginAtZero: true } },
};
const optBarH: ChartOptions<'bar'> = {
  indexAxis: 'y',
  responsive: true,
  maintainAspectRatio: false,
  plugins: { legend: { display: false } },
  scales: { x: { beginAtZero: true, ticks: { precision: 0 } } },
};
const optDoughnut: ChartOptions<'doughnut'> = {
  responsive: true,
  maintainAspectRatio: false,
  cutout: '58%',
  plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } } },
};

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
  pipeline: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 9, marginBottom: '.75rem' },
  pipCard: { borderRadius: 10, padding: '.875rem', border: '1px solid #e0e0e0' },
  pipLabel: { fontSize: 11, color: '#888', marginBottom: 4 },
  pipSub: { fontSize: 10, color: '#888', marginTop: 2 },
  charts: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 9 },
  chartCard: { background: '#fff', border: '1px solid #e0e0e0', borderRadius: 12, padding: '.875rem 1.125rem' },
  chartTitle: { fontSize: 12, fontWeight: 600, color: '#555', marginBottom: 8 },
};
