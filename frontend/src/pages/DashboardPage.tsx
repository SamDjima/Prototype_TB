import { useEffect, useMemo, useState } from 'react';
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
import { projetsApi, type Dataset, type DatasetProjet, type DatasetSuivi } from '../api/projets';
import { useAuth } from '../auth/AuthContext';
import { ROLE_LABELS } from '../auth/types';
import { formatMontant, formatNombre } from '../lib/format';

ChartJS.register(CategoryScale, LinearScale, BarElement, ArcElement, Tooltip, Legend);

const PALETTE = ['#1A5276', '#1E8449', '#D4AC0D', '#2471A3', '#5D6D7E', '#922B21', '#6C3483', '#0E6655'];
const enM = (v: number) => Math.round((v / 1_000_000) * 10) / 10;
const trimOrd = (t: string) => Number(t.slice(1));

// État global des filtres (briefing §6E).
interface Filtres {
  annee: number | null;
  trimestre: string | null;
  bailleur: string | null;   // code bailleur
  secteur: number | null;    // secteur_id
  province: string | null;   // nom province
  pipeline: string | null;   // 'actif_finance' | 'amont_non_finance'
  statut: string | null;     // statut_registre
  recherche: string;
}
const FILTRES_VIDES: Filtres = {
  annee: null, trimestre: null, bailleur: null, secteur: null,
  province: null, pipeline: null, statut: null, recherche: '',
};

// Dernier rapport de suivi par projet (dans le périmètre filtré) — évite le double comptage MRV.
function dernierParProjet(suivis: DatasetSuivi[]): DatasetSuivi[] {
  const m = new Map<string, DatasetSuivi>();
  for (const s of suivis) {
    const ord = s.annee * 10 + trimOrd(s.trimestre);
    const cur = m.get(s.projet_id);
    if (!cur || ord > cur.annee * 10 + trimOrd(cur.trimestre)) m.set(s.projet_id, s);
  }
  return [...m.values()];
}

// Calcul RÉACTIF des KPIs sur le périmètre filtré (briefing §6E — aucune valeur figée).
function calculerKPIs(projets: DatasetProjet[], suivis: DatasetSuivi[], f: Filtres) {
  const projetsFiltres = projets.filter((p) => {
    if (f.annee && p.annee_declaration !== f.annee) return false;
    if (f.bailleur && p.bailleur !== f.bailleur) return false;
    if (f.secteur && p.secteur_id !== f.secteur) return false;
    if (f.province && p.province !== f.province) return false;
    if (f.pipeline && p.pipeline !== f.pipeline) return false;
    if (f.statut && p.statut_registre !== f.statut) return false;
    if (f.recherche && !p.nom.toLowerCase().includes(f.recherche.toLowerCase())) return false;
    return true;
  });
  const ids = new Set(projetsFiltres.map((p) => p.id));
  const suivisScope = suivis.filter(
    (s) =>
      ids.has(s.projet_id) &&
      (!f.annee || s.annee === f.annee) &&
      (!f.trimestre || s.trimestre === f.trimestre),
  );
  const dernier = dernierParProjet(suivisScope);

  const totalEngage = projetsFiltres.reduce((s, p) => s + Number(p.montant_engage), 0);
  const totalApprouve = projetsFiltres.reduce((s, p) => s + Number(p.montant_approuve), 0);
  // Décaissé : somme des décaissements de période si un filtre temporel est actif,
  // sinon dernier cumul connu par projet.
  const totalDecaisse =
    f.annee || f.trimestre
      ? suivisScope.reduce((s, r) => s + Number(r.decaissement_periode), 0)
      : projetsFiltres.reduce((s, p) => s + Number(p.montant_decaisse), 0);
  const co2 = dernier.reduce((s, r) => s + Number(r.co2_evite_tco2 ?? 0), 0);
  const beneficiaires = dernier.reduce((s, r) => s + Number(r.beneficiaires_directs ?? 0), 0);

  return {
    projetsFiltres,
    suivisScope,
    nbProjets: projetsFiltres.length,
    nbActifs: projetsFiltres.filter((p) => p.pipeline === 'actif_finance').length,
    nbAmont: projetsFiltres.filter((p) => p.pipeline === 'amont_non_finance').length,
    nbFvc: projetsFiltres.filter((p) => p.est_fvc).length,
    nbRedd: projetsFiltres.filter((p) => p.est_redd).length,
    totalEngage,
    totalApprouve,
    totalDecaisse,
    taux: totalEngage > 0 ? Math.round((totalDecaisse / totalEngage) * 100) : 0,
    co2,
    beneficiaires,
  };
}

export function DashboardPage() {
  const { user, can } = useAuth();
  const [data, setData] = useState<Dataset | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [f, setF] = useState<Filtres>(FILTRES_VIDES);

  const estBailleur = user?.role === 'bailleur';

  useEffect(() => {
    projetsApi
      .dataset()
      .then(setData)
      .catch(() => setErreur('Impossible de charger les données (API démarrée ?).'));
  }, []);

  const k = useMemo(
    () => (data ? calculerKPIs(data.projets, data.suivis, f) : null),
    [data, f],
  );

  if (!user) return null;

  // Référentiels disponibles (déduits du dataset, donc déjà scopés RBAC).
  const annees = data ? [...new Set(data.projets.map((p) => p.annee_declaration).filter(Boolean))].sort() : [];
  const secteurs = data
    ? [...new Map(data.projets.map((p) => [p.secteur_id, p.secteur])).entries()].map(([id, nom]) => ({ id, nom }))
    : [];
  const bailleursDispo = data ? [...new Set(data.projets.map((p) => p.bailleur).filter(Boolean))] as string[] : [];
  const provinces = data ? [...new Set(data.projets.map((p) => p.province))].sort() : [];

  const set = <K extends keyof Filtres>(key: K, val: Filtres[K]) => setF((p) => ({ ...p, [key]: val }));
  const tags = construireTags(f, secteurs);
  const filtresActifs = tags.length > 0;

  // Zone « actions requises » (admin/DSO) — masquée si tout est à jour (briefing §4A/§4C).
  const enAttente = data
    ? data.projets.filter((p) => ['Brouillon', 'Validé tech.', 'En attente NNO', 'Validé nat.'].includes(p.statut_registre)).length
    : 0;
  const rapportsADso = data ? data.suivis.filter((s) => s.statut === 'soumis_dso').length : 0;
  const montreActions = can('registre:read:all') && (enAttente > 0 || rapportsADso > 0);

  return (
    <>
      <div style={S.roleBar}>
        <strong style={{ color: '#1A5276' }}>{ROLE_LABELS[user.role] ?? user.role}</strong>
        <span style={{ color: '#888', fontSize: 12 }}>{user.description}</span>
      </div>

      {erreur && <div style={S.error}>{erreur}</div>}

      {montreActions && (
        <div style={S.actions}>
          <strong style={{ color: '#922B21' }}>Actions requises</strong>
          {enAttente > 0 && <span style={S.actionTag}>{enAttente} projet(s) en attente de validation</span>}
          {rapportsADso > 0 && <span style={S.actionTag}>{rapportsADso} rapport(s) « soumis DSO » à valider</span>}
        </div>
      )}

      {/* Barre de filtres — recalcul instantané, pas de bouton « Appliquer » */}
      <div style={S.filtres}>
        <Select label="Année" value={f.annee ?? ''} onChange={(v) => set('annee', v ? Number(v) : null)}
          options={annees.map((a) => ({ value: String(a), label: String(a) }))} />
        <Select label="Trimestre" value={f.trimestre ?? ''} onChange={(v) => set('trimestre', v || null)}
          options={['T1', 'T2', 'T3', 'T4'].map((t) => ({ value: t, label: t }))} />
        <Select label="Secteur" value={f.secteur ?? ''} onChange={(v) => set('secteur', v ? Number(v) : null)}
          options={secteurs.map((s) => ({ value: String(s.id), label: s.nom }))} />
        {!estBailleur && (
          <Select label="Bailleur" value={f.bailleur ?? ''} onChange={(v) => set('bailleur', v || null)}
            options={bailleursDispo.map((b) => ({ value: b, label: b }))} />
        )}
        <Select label="Province" value={f.province ?? ''} onChange={(v) => set('province', v || null)}
          options={provinces.map((p) => ({ value: p, label: p }))} />
        <Select label="Pipeline" value={f.pipeline ?? ''} onChange={(v) => set('pipeline', v || null)}
          options={[
            { value: 'actif_finance', label: 'Actif (financé)' },
            { value: 'amont_non_finance', label: 'Amont (non financé)' },
          ]} />
        <div style={{ flex: 1, minWidth: 140 }}>
          <label style={S.flabel}>Recherche</label>
          <input style={S.input} value={f.recherche} placeholder="Nom du projet…"
            onChange={(e) => set('recherche', e.target.value)} />
        </div>
      </div>

      {/* Bandeau « filtres actifs » avec tags supprimables (briefing §6D) */}
      {filtresActifs && (
        <div style={S.bandeau}>
          <span>🔍 Filtres actifs :</span>
          {tags.map((t) => (
            <button key={t.key} style={S.tag} onClick={() => set(t.key, t.reset as never)}>
              {t.label} ✕
            </button>
          ))}
          <button style={S.resetAll} onClick={() => setF(FILTRES_VIDES)}>Réinitialiser ×</button>
        </div>
      )}

      {k && (
        <>
          <div style={S.kpiGrid}>
            <Kpi label="Total mobilisé" value={formatMontant(k.totalEngage, true)} color="#1A5276" bg="#EBF5FB" />
            <Kpi label="Approuvé" value={formatMontant(k.totalApprouve, true)} color="#1E8449" bg="#EAFAF1" />
            <Kpi label="Décaissé" value={formatMontant(k.totalDecaisse, true)} color="#0E6655" bg="#E8F8F5" />
            <Kpi label="Taux décaissement" value={`${k.taux}%`} color="#B9770E" bg="#FEF9E7" />
            <Kpi label="CO₂ évité (t)" value={formatNombre(k.co2)} color="#6C3483" bg="#F4ECF7" />
            <Kpi label="Bénéficiaires" value={formatNombre(k.beneficiaires)} color="#1A5276" bg="#EBF5FB" />
          </div>

          <div style={S.kpiGrid}>
            <Kpi label="Projets (périmètre)" value={k.nbProjets} color="#5D6D7E" bg="#F2F3F4" />
            <Kpi label="Projets actifs" value={k.nbActifs} color="#1E8449" bg="#EAFAF1" />
            <Kpi label="Pipeline amont" value={k.nbAmont} color="#B9770E" bg="#FEF9E7" />
            <Kpi label="Projets FVC" value={k.nbFvc} color="#6C3483" bg="#F4ECF7" />
            <Kpi label="Initiatives REDD+" value={k.nbRedd} color="#922B21" bg="#FDEDEC" />
          </div>

          {k.nbProjets === 0 ? (
            <div style={S.vide}>Aucun projet ne correspond aux filtres sélectionnés.</div>
          ) : (
            <Graphiques k={k} perimetre={resumePerimetre(f, secteurs)} />
          )}
        </>
      )}
    </>
  );
}

function Graphiques({ k, perimetre }: { k: ReturnType<typeof calculerKPIs>; perimetre: string }) {
  const { projetsFiltres, suivisScope } = k;

  // Agrégations recalculées sur le périmètre filtré.
  const parSecteur = regroupe(projetsFiltres, (p) => p.secteur, () => 1);
  const secteurCouleur = new Map(projetsFiltres.map((p) => [p.secteur, p.secteur_couleur]));
  const parBailleur = regroupe(projetsFiltres.filter((p) => p.bailleur), (p) => p.bailleur as string, (p) => enM(Number(p.montant_engage)));
  const parProvince = regroupe(projetsFiltres, (p) => p.province, () => 1);
  const parType = regroupe(projetsFiltres.filter((p) => p.type_action), (p) => p.type_action as string, () => 1);

  const annees = [...new Set([...projetsFiltres.map((p) => p.annee_declaration).filter(Boolean) as number[],
    ...suivisScope.map((s) => s.annee)])].sort();
  const engageParAn = annees.map((a) => enM(projetsFiltres.filter((p) => p.annee_declaration === a).reduce((s, p) => s + Number(p.montant_engage), 0)));
  const decaisseParAn = annees.map((a) => enM(suivisScope.filter((s) => s.annee === a).reduce((s, r) => s + Number(r.decaissement_periode), 0)));

  return (
    <div style={S.charts}>
      <Card titre={`Financement par année (M$) · ${perimetre}`}>
        <Bar data={{
          labels: annees.map(String),
          datasets: [
            { label: 'Engagé', data: engageParAn, backgroundColor: '#1A5276' },
            { label: 'Décaissé', data: decaisseParAn, backgroundColor: '#1E8449' },
          ],
        }} options={optBar} />
      </Card>

      <Card titre={`Répartition par secteur · ${perimetre}`}>
        <Doughnut data={{
          labels: parSecteur.map((d) => d.cle),
          datasets: [{
            data: parSecteur.map((d) => d.val),
            backgroundColor: parSecteur.map((d) => secteurCouleur.get(d.cle) ?? '#1A5276'),
            borderWidth: 2, borderColor: '#fff',
          }],
        }} options={optDoughnut} />
      </Card>

      <Card titre={`Financement par bailleur (M$) · ${perimetre}`}>
        <Bar data={{
          labels: parBailleur.map((d) => d.cle),
          datasets: [{ label: 'Engagé', data: parBailleur.map((d) => d.val), backgroundColor: '#1A5276' }],
        }} options={optBar} />
      </Card>

      <Card titre="Par type d'action">
        <Doughnut data={{
          labels: parType.map((d) => d.cle),
          datasets: [{
            data: parType.map((d) => d.val),
            backgroundColor: ['#1E8449', '#1A5276', '#5D6D7E', '#D4AC0D'],
            borderWidth: 2, borderColor: '#fff',
          }],
        }} options={optDoughnut} />
      </Card>

      <Card titre="Projets par province" large>
        <Bar data={{
          labels: parProvince.map((d) => d.cle),
          datasets: [{
            label: 'Projets',
            data: parProvince.map((d) => d.val),
            backgroundColor: parProvince.map((_, i) => PALETTE[i % PALETTE.length]),
          }],
        }} options={optBarH} />
      </Card>
    </div>
  );
}

// --- Helpers d'agrégation ---------------------------------------------------
function regroupe<T>(items: T[], cle: (x: T) => string, val: (x: T) => number): { cle: string; val: number }[] {
  const m = new Map<string, number>();
  for (const it of items) m.set(cle(it), (m.get(cle(it)) ?? 0) + val(it));
  return [...m.entries()].map(([cle, val]) => ({ cle, val })).sort((a, b) => b.val - a.val);
}

function construireTags(f: Filtres, secteurs: { id: number; nom: string }[]) {
  const t: { key: keyof Filtres; label: string; reset: unknown }[] = [];
  if (f.annee) t.push({ key: 'annee', label: String(f.annee), reset: null });
  if (f.trimestre) t.push({ key: 'trimestre', label: f.trimestre, reset: null });
  if (f.secteur) t.push({ key: 'secteur', label: secteurs.find((s) => s.id === f.secteur)?.nom ?? 'Secteur', reset: null });
  if (f.bailleur) t.push({ key: 'bailleur', label: f.bailleur, reset: null });
  if (f.province) t.push({ key: 'province', label: f.province, reset: null });
  if (f.pipeline) t.push({ key: 'pipeline', label: f.pipeline === 'actif_finance' ? 'Actif' : 'Amont', reset: null });
  if (f.statut) t.push({ key: 'statut', label: f.statut, reset: null });
  if (f.recherche) t.push({ key: 'recherche', label: `« ${f.recherche} »`, reset: '' });
  return t;
}

function resumePerimetre(f: Filtres, secteurs: { id: number; nom: string }[]): string {
  const parts = [
    f.annee && String(f.annee),
    f.trimestre,
    f.secteur && secteurs.find((s) => s.id === f.secteur)?.nom,
    f.bailleur,
    f.province,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Vue globale';
}

// --- Sous-composants UI -----------------------------------------------------
function Select({ label, value, onChange, options }: {
  label: string; value: string | number; onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div style={{ minWidth: 120 }}>
      <label style={S.flabel}>{label}</label>
      <select style={S.input} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Tout</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

function Card({ titre, large, children }: { titre: string; large?: boolean; children: React.ReactNode }) {
  return (
    <div style={{ ...S.chartCard, gridColumn: large ? '1 / -1' : undefined }}>
      <div style={S.chartTitle}>{titre}</div>
      <div style={{ height: 240 }}>{children}</div>
    </div>
  );
}

function Kpi({ label, value, color, bg }: { label: string; value: string | number; color: string; bg: string }) {
  return (
    <div style={{ background: bg, borderRadius: 10, padding: '.8rem', border: `1px solid ${color}33` }}>
      <div style={{ fontSize: 11, color: '#666', marginBottom: 5 }}>{label}</div>
      <div style={{ fontSize: 19, fontWeight: 600, color }}>{value}</div>
    </div>
  );
}

const optBar: ChartOptions<'bar'> = {
  responsive: true, maintainAspectRatio: false,
  plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } } },
  scales: { y: { beginAtZero: true } },
};
const optBarH: ChartOptions<'bar'> = {
  indexAxis: 'y', responsive: true, maintainAspectRatio: false,
  plugins: { legend: { display: false } },
  scales: { x: { beginAtZero: true, ticks: { precision: 0 } } },
};
const optDoughnut: ChartOptions<'doughnut'> = {
  responsive: true, maintainAspectRatio: false, cutout: '58%',
  plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } } },
};

const S: Record<string, React.CSSProperties> = {
  roleBar: { display: 'flex', alignItems: 'center', gap: 10, padding: '.5rem 1rem', background: '#fff', border: '1px solid #e0e0e0', borderRadius: 10, marginBottom: '.75rem' },
  error: { padding: '10px 14px', background: '#FDEDEC', border: '1px solid #F1948A', color: '#922B21', borderRadius: 8, fontSize: 13, marginBottom: '.75rem' },
  actions: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 14px', background: '#FDEDEC', border: '1px solid #F1948A', borderRadius: 10, marginBottom: '.75rem' },
  actionTag: { fontSize: 12, color: '#922B21', background: '#fff', borderRadius: 16, padding: '3px 10px', border: '1px solid #F1948A' },
  filtres: { display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', background: '#fff', border: '1px solid #e0e0e0', borderRadius: 10, padding: '10px 14px', marginBottom: '.6rem' },
  flabel: { display: 'block', fontSize: 10, color: '#888', marginBottom: 3, fontWeight: 600 },
  input: { padding: '6px 9px', borderRadius: 8, border: '1px solid #ddd', fontSize: 12, fontFamily: 'inherit', width: '100%' },
  bandeau: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', background: '#EBF5FB', border: '1px solid #AED6F1', borderRadius: 10, padding: '8px 12px', marginBottom: '.75rem', fontSize: 12, color: '#1A5276' },
  tag: { fontSize: 11, background: '#fff', border: '1px solid #1A5276', color: '#1A5276', borderRadius: 16, padding: '2px 10px', cursor: 'pointer' },
  resetAll: { fontSize: 11, background: '#1A5276', border: 'none', color: '#fff', borderRadius: 16, padding: '3px 12px', cursor: 'pointer', marginLeft: 'auto' },
  kpiGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(145px,1fr))', gap: 9, marginBottom: '.75rem' },
  vide: { padding: '2rem', textAlign: 'center', color: '#888', background: '#fff', border: '1px dashed #ccc', borderRadius: 12 },
  charts: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 9 },
  chartCard: { background: '#fff', border: '1px solid #e0e0e0', borderRadius: 12, padding: '.875rem 1.125rem' },
  chartTitle: { fontSize: 12, fontWeight: 600, color: '#555', marginBottom: 8 },
};
