import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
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
import { adminApi, type AuditEntree, type AdminStats } from '../api/admin';
import { useAuth } from '../auth/AuthContext';
import { ROLE_LABELS, type Role } from '../auth/types';
import { STATUT_LABELS } from '../components/WorkflowSteps';
import { formatMontant, formatNombre } from '../lib/format';

ChartJS.register(CategoryScale, LinearScale, BarElement, ArcElement, Tooltip, Legend);

const PALETTE = ['#1A5276', '#1E8449', '#D4AC0D', '#2471A3', '#5D6D7E', '#922B21', '#6C3483', '#0E6655'];
const enM = (v: number) => Math.round((v / 1_000_000) * 10) / 10;
const trimOrd = (t: string) => Number(t.slice(1));
const ord = (annee: number, trim: string) => annee * 10 + trimOrd(trim);

// Période courante (le frontend peut lire l'horloge, contrairement au seed).
const NOW = new Date();
const AN_COURANT = NOW.getFullYear();
const TRIM_COURANT = `T${Math.floor(NOW.getMonth() / 3) + 1}`;
const FIN_TRIM_JOUR: Record<string, [number, number]> = { T1: [2, 31], T2: [5, 30], T3: [8, 30], T4: [11, 31] };
function echeanceTrim(annee: number, trim: string): Date {
  const [m, j] = FIN_TRIM_JOUR[trim];
  return new Date(annee, m, j);
}
const STATUTS_EN_ATTENTE = ['Brouillon', 'Validé tech.', 'En attente NNO', 'Validé nat.'];

const PIPELINE_LABEL: Record<string, string> = {
  actif_finance: 'Actif (financé)',
  amont_non_finance: 'Amont (non financé)',
};

// État global des filtres (briefing §6E).
interface Filtres {
  annee: number | null;
  trimestre: string | null;
  bailleur: string | null;
  secteur: number | null;
  province: string | null;
  pipeline: string | null;
  statut: string | null;
  recherche: string;
}
const FILTRES_VIDES: Filtres = {
  annee: null, trimestre: null, bailleur: null, secteur: null,
  province: null, pipeline: null, statut: null, recherche: '',
};

// Dernier rapport par projet — évite le double comptage des MRV cumulatifs.
function dernierParProjet(suivis: DatasetSuivi[]): DatasetSuivi[] {
  const m = new Map<string, DatasetSuivi>();
  for (const s of suivis) {
    const cur = m.get(s.projet_id);
    if (!cur || ord(s.annee, s.trimestre) > ord(cur.annee, cur.trimestre)) m.set(s.projet_id, s);
  }
  return [...m.values()];
}

// Calcul RÉACTIF des KPIs sur le périmètre filtré (briefing §6E).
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
    (s) => ids.has(s.projet_id) && (!f.annee || s.annee === f.annee) && (!f.trimestre || s.trimestre === f.trimestre),
  );
  const dernier = dernierParProjet(suivisScope);
  const totalEngage = projetsFiltres.reduce((s, p) => s + Number(p.montant_engage), 0);
  const totalApprouve = projetsFiltres.reduce((s, p) => s + Number(p.montant_approuve), 0);
  const totalDecaisse =
    f.annee || f.trimestre
      ? suivisScope.reduce((s, r) => s + Number(r.decaissement_periode), 0)
      : projetsFiltres.reduce((s, p) => s + Number(p.montant_decaisse), 0);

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
    co2: dernier.reduce((s, r) => s + Number(r.co2_evite_tco2 ?? 0), 0),
    beneficiaires: dernier.reduce((s, r) => s + Number(r.beneficiaires_directs ?? 0), 0),
  };
}
type KPIs = ReturnType<typeof calculerKPIs>;

// Décaissé d'une année donnée (somme des périodes) — pour la variation N-1.
function decaisseAnnee(suivis: DatasetSuivi[], ids: Set<string>, annee: number): number {
  return suivis.filter((s) => ids.has(s.projet_id) && s.annee === annee).reduce((a, s) => a + Number(s.decaissement_periode), 0);
}

export function DashboardPage() {
  const { user, can } = useAuth();
  const nav = useNavigate();
  const [data, setData] = useState<Dataset | null>(null);
  const [ref, setRef] = useState<{ institutions: { statut_membre_agadev: boolean }[] } | null>(null);
  const [audit, setAudit] = useState<AuditEntree[]>([]);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [f, setF] = useState<Filtres>(FILTRES_VIDES);

  useEffect(() => {
    projetsApi.dataset().then(setData).catch(() => setErreur('Impossible de charger les données (API démarrée ?).'));
    projetsApi.reference().then((r) => setRef({ institutions: r.institutions })).catch(() => {});
    if (can('admin:dashboard')) {
      adminApi.audit(50).then(setAudit).catch(() => {});
      adminApi.stats().then(setStats).catch(() => {});
    }
  }, [can]);

  const k = useMemo(() => (data ? calculerKPIs(data.projets, data.suivis, f) : null), [data, f]);
  if (!user) return null;

  const role = user.role as Role;
  const analytique = role === 'admin' || role === 'dso' || role === 'dg' || role === 'bailleur';

  const secteurs = data
    ? [...new Map(data.projets.map((p) => [p.secteur_id, p.secteur])).entries()].map(([id, nom]) => ({ id, nom }))
    : [];
  const set = <K extends keyof Filtres>(key: K, val: Filtres[K]) => setF((p) => ({ ...p, [key]: val }));
  const tags = construireTags(f, secteurs);
  const entitesNonMembres = ref ? ref.institutions.filter((i) => !i.statut_membre_agadev).length : 0;

  const ctx: Ctx = { data: data!, k: k!, f, set, reset: () => setF(FILTRES_VIDES), secteurs, audit, stats, entitesNonMembres, nav, userId: user.id };

  return (
    <>
      <div style={S.roleBar}>
        <strong style={{ color: '#1A5276' }}>{ROLE_LABELS[role] ?? role}</strong>
        <span style={{ color: '#888', fontSize: 12 }}>{user.description}</span>
      </div>
      {erreur && <div style={S.error}>{erreur}</div>}

      {data && k && (
        <>
          {/* Barre de filtres + bandeau — profils analytiques (§6) */}
          {analytique && <FiltresBar ctx={ctx} masquerBailleur={role === 'bailleur'} />}
          {analytique && tags.length > 0 && (
            <div style={S.bandeau}>
              <span>🔍 Filtres actifs :</span>
              {tags.map((t) => (
                <button key={t.key} style={S.tag} onClick={() => set(t.key, t.reset as never)}>{t.label} ✕</button>
              ))}
              <button style={S.resetAll} onClick={() => setF(FILTRES_VIDES)}>Réinitialiser ×</button>
            </div>
          )}

          {role === 'admin' && <AdminDash ctx={ctx} />}
          {role === 'dso' && <DsoDash ctx={ctx} />}
          {role === 'dg' && <DgDash ctx={ctx} />}
          {role === 'point_focal' && <PfDash ctx={ctx} />}
          {role === 'charge_suivi' && <CsDash ctx={ctx} />}
          {role === 'referent' && <ReferentDash ctx={ctx} />}
          {role === 'bailleur' && <BailleurDash ctx={ctx} />}
        </>
      )}
    </>
  );
}

interface Ctx {
  data: Dataset;
  k: KPIs;
  f: Filtres;
  set: <K extends keyof Filtres>(k: K, v: Filtres[K]) => void;
  reset: () => void;
  secteurs: { id: number; nom: string }[];
  audit: AuditEntree[];
  stats: AdminStats | null;
  entitesNonMembres: number;
  nav: ReturnType<typeof useNavigate>;
  userId: string;
}

// =====================================================================
// 4A — Super Administrateur
// =====================================================================
function AdminDash({ ctx }: { ctx: Ctx }) {
  const { data, k, set, nav, entitesNonMembres } = ctx;
  const enAttente = data.projets.filter((p) => STATUTS_EN_ATTENTE.includes(p.statut_registre)).length;
  const sansSuivi = projetsSansSuiviRecent(data);
  const variation = variationDecaisse(ctx);

  return (
    <>
      {(enAttente > 0 || sansSuivi.length > 0 || entitesNonMembres > 0) && (
        <ZoneRouge titre="Tâches en attente">
          {enAttente > 0 && <Tache label={`${enAttente} projet(s) en attente de validation`} action="Voir les projets →" onClick={() => nav('/registre')} />}
          {sansSuivi.length > 0 && <Tache label={`${sansSuivi.length} projet(s) actif(s) sans suivi récent`} action="Voir les alertes →" onClick={() => nav('/suivi')} />}
          {entitesNonMembres > 0 && <Tache label={`${entitesNonMembres} entité(s) non membre(s) AGADEV/AND`} action="Gérer les entités →" onClick={() => nav('/entites')} />}
          {sansSuivi.length > 0 && (
            <div style={{ marginTop: 8, fontSize: 11, color: '#922B21' }}>
              Alertes actives : {sansSuivi.slice(0, 5).map((p) => p.nom).join(' · ')}
            </div>
          )}
        </ZoneRouge>
      )}

      <SectionTitre>KPIs financiers</SectionTitre>
      <div style={S.kpiGrid}>
        <Kpi label="Total mobilisé" value={formatMontant(k.totalEngage, true)} color="#1A5276" bg="#EBF5FB" />
        <Kpi label="Approuvé" value={formatMontant(k.totalApprouve, true)} color="#1E8449" bg="#EAFAF1" />
        <Kpi label="Décaissé" value={formatMontant(k.totalDecaisse, true)} color="#0E6655" bg="#E8F8F5" sous={variation} />
        <Kpi label="Taux décaissement" value={`${k.taux}%`} color="#B9770E" bg="#FEF9E7" />
      </div>

      <SectionTitre>KPIs projets (cliquer pour filtrer)</SectionTitre>
      <div style={S.kpiGrid}>
        <Kpi label="Projets actifs" value={k.nbActifs} color="#1E8449" bg="#EAFAF1" onClick={() => set('pipeline', 'actif_finance')} />
        <Kpi label="Projets FVC" value={k.nbFvc} color="#6C3483" bg="#F4ECF7" onClick={() => set('bailleur', 'FVC')} />
        <Kpi label="Initiatives REDD+" value={k.nbRedd} color="#922B21" bg="#FDEDEC" />
        <Kpi label="Pipeline financé" value={k.nbActifs} color="#1A5276" bg="#EBF5FB" onClick={() => set('pipeline', 'actif_finance')} />
        <Kpi label="Pipeline non financé" value={k.nbAmont} color="#B9770E" bg="#FEF9E7" onClick={() => set('pipeline', 'amont_non_finance')} />
      </div>

      <SectionTitre right={<ExportBoutons ctx={ctx} />}>Graphiques</SectionTitre>
      {k.nbProjets === 0 ? <Vide /> : <Graphiques k={k} perimetre={resumePerimetre(ctx)} />}

      <SectionTitre right={<LienBouton onClick={() => nav('/admin')}>Voir le journal complet →</LienBouton>}>Activité récente</SectionTitre>
      <JournalCompact audit={ctx.audit} />
    </>
  );
}

// =====================================================================
// 4C — DSO
// =====================================================================
function DsoDash({ ctx }: { ctx: Ctx }) {
  const { data, k, nav } = ctx;
  const aValiderDso = data.suivis.filter((s) => s.statut === 'soumis_dso');
  const enAttentePf = data.suivis.filter((s) => s.statut === 'soumis_point_focal');
  const sansId = data.projets.filter((p) => ['Validé tech.', 'En attente NNO'].includes(p.statut_registre));
  const enCours = data.suivis.filter((s) => ['brouillon', 'soumis_point_focal', 'soumis_dso'].includes(s.statut)).length;
  const archives = data.suivis.filter((s) => s.statut === 'archive').length;
  const projById = new Map(data.projets.map((p) => [p.id, p]));

  return (
    <>
      {(aValiderDso.length > 0 || sansId.length > 0 || ctx.entitesNonMembres > 0) && (
        <ZoneRouge titre="Mes actions requises">
          {aValiderDso.length > 0 && <Tache label={`${aValiderDso.length} rapport(s) « soumis DSO » à valider`} action="Aller au suivi →" onClick={() => nav('/suivi')} />}
          {sansId.length > 0 && <Tache label={`${sansId.length} projet(s) en attente d'identifiant national`} action="Aller au registre →" onClick={() => nav('/registre')} />}
          {ctx.entitesNonMembres > 0 && <Tache label={`${ctx.entitesNonMembres} entité(s) en attente de validation`} action="Gérer les entités →" onClick={() => nav('/entites')} />}
        </ZoneRouge>
      )}

      <SectionTitre>KPIs</SectionTitre>
      <div style={S.kpiGrid}>
        <Kpi label="Projets actifs" value={k.nbActifs} color="#1E8449" bg="#EAFAF1" />
        <Kpi label="Rapports archivés" value={archives} color="#0E6655" bg="#E8F8F5" />
        <Kpi label="Rapports en cours" value={enCours} color="#B9770E" bg="#FEF9E7" />
        <Kpi label="Pipeline (projets)" value={k.nbProjets} color="#5D6D7E" bg="#F2F3F4" />
        <Kpi label="Actions au journal (récentes)" value={ctx.audit.length} color="#1A5276" bg="#EBF5FB" />
      </div>

      <SectionTitre>File d'attente de validation</SectionTitre>
      <table style={S.table}>
        <thead><tr>{['Projet', 'Période', 'Statut', 'Action'].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
        <tbody>
          {[...aValiderDso, ...enAttentePf].map((s, i) => {
            const p = projById.get(s.projet_id);
            const pret = s.statut === 'soumis_dso';
            return (
              <tr key={i}>
                <td style={S.td}>{p?.nom ?? '—'}</td>
                <td style={S.td}>{s.trimestre} {s.annee}</td>
                <td style={S.td}>
                  <span style={{ ...S.miniBadge, background: pret ? '#D5F5E3' : '#F2F3F4', color: pret ? '#1E8449' : '#5D6D7E' }}>
                    {pret ? 'Prêt à valider DSO' : 'En attente PF'}
                  </span>
                </td>
                <td style={S.td}>{pret ? <LienBouton onClick={() => nav('/suivi')}>Valider →</LienBouton> : <span style={{ color: '#aaa', fontSize: 11 }}>—</span>}</td>
              </tr>
            );
          })}
          {aValiderDso.length + enAttentePf.length === 0 && <tr><td style={S.td} colSpan={4}>File vide — rien à valider.</td></tr>}
        </tbody>
      </table>
    </>
  );
}

// =====================================================================
// 4B — Directeur Général (lecture seule)
// =====================================================================
function DgDash({ ctx }: { ctx: Ctx }) {
  const { data, k, nav } = ctx;
  const provinces = new Set(k.projetsFiltres.map((p) => p.province)).size;
  const sansSuivi = projetsSansSuiviRecent(data).length;
  const enAttenteDso = data.suivis.filter((s) => s.statut === 'soumis_dso').length;

  return (
    <>
      <SectionTitre right={<LienBouton onClick={() => window.print()}>Exporter rapport PDF →</LienBouton>}>Résumé exécutif</SectionTitre>
      <div style={S.synthese}>
        <Synth label="Total mobilisé" value={formatMontant(k.totalEngage, true)} />
        <Synth label="Décaissé" value={`${k.taux}%`} />
        <Synth label="Projets" value={k.nbProjets} />
        <Synth label="Provinces" value={provinces} />
        <Synth label="Projets FVC" value={k.nbFvc} />
        <Synth label="REDD+" value={k.nbRedd} />
      </div>

      <SectionTitre>Graphiques stratégiques</SectionTitre>
      {k.nbProjets === 0 ? <Vide /> : <Graphiques k={k} perimetre={resumePerimetre(ctx)} />}

      <SectionTitre>Signaux d'attention</SectionTitre>
      <div style={S.kpiGrid}>
        <Kpi label="Projets sans suivi récent" value={sansSuivi} color="#B9770E" bg="#FEF9E7" />
        <Kpi label="Rapports en attente DSO" value={enAttenteDso} color="#922B21" bg="#FDEDEC" />
        <Kpi label="Entités non membres" value={ctx.entitesNonMembres} color="#5D6D7E" bg="#F2F3F4" />
      </div>
      <div style={{ fontSize: 11, color: '#888', marginTop: 6 }}>
        Lecture seule — pour information. <LienBouton onClick={() => nav('/registre')}>Voir tous les projets →</LienBouton>
      </div>
    </>
  );
}

// =====================================================================
// 4D — Point Focal
// =====================================================================
function PfDash({ ctx }: { ctx: Ctx }) {
  const { data, nav } = ctx;
  const aReviser = data.suivis.filter((s) => s.statut === 'soumis_point_focal');
  const brouillons = data.suivis.filter((s) => s.statut === 'brouillon').length;
  const projById = new Map(data.projets.map((p) => [p.id, p]));
  const dernier = dernierParProjet(data.suivis);
  const dernierMap = new Map(dernier.map((s) => [s.projet_id, s]));

  return (
    <>
      {(aReviser.length > 0 || brouillons > 0) && (
        <ZoneRouge titre="Mes actions requises">
          {aReviser.length > 0 && <Tache label={`${aReviser.length} rapport(s) « soumis Point focal » à réviser`} action="Aller au suivi →" onClick={() => nav('/suivi')} />}
          {brouillons > 0 && <Tache label={`${brouillons} rapport(s) brouillon en attente de soumission`} action="Aller au suivi →" onClick={() => nav('/suivi')} />}
        </ZoneRouge>
      )}

      <SectionTitre>Mes projets en cours (mon entité)</SectionTitre>
      <table style={S.table}>
        <thead><tr>{['Projet', 'Statut', 'Progression', 'Dernier suivi'].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
        <tbody>
          {data.projets.map((p) => {
            const d = dernierMap.get(p.id);
            return (
              <tr key={p.id}>
                <td style={S.td}>{p.nom}</td>
                <td style={S.td}><span style={S.miniBadge}>{p.statut_registre}</span></td>
                <td style={S.td}><Barre pct={d ? Number(d.avancement_pct) : 0} /></td>
                <td style={S.td}>{d ? `${d.trimestre} ${d.annee}` : '—'}</td>
              </tr>
            );
          })}
          {data.projets.length === 0 && <tr><td style={S.td} colSpan={4}>Aucun projet dans votre périmètre.</td></tr>}
        </tbody>
      </table>
      <Raccourcis nav={nav} />
      <span style={{ fontSize: 11, color: '#888' }}>{projById.size} projet(s) dans votre périmètre.</span>
    </>
  );
}

// =====================================================================
// 4E — Chargé de suivi
// =====================================================================
function CsDash({ ctx }: { ctx: Ctx }) {
  const { data, nav, userId } = ctx;
  const mesProjets = data.projets.filter((p) => p.charge_suivi_id === userId || p.pipeline === 'actif_finance');
  const dernier = new Map(dernierParProjet(data.suivis).map((s) => [s.projet_id, s]));
  const limite = echeanceTrim(AN_COURANT, TRIM_COURANT);
  const joursRestants = Math.ceil((limite.getTime() - NOW.getTime()) / 86_400_000);

  // Statut du rapport du trimestre courant par projet.
  const statutCourant = (pid: string): { label: string; couleur: string; retard: number } => {
    const s = data.suivis.find((x) => x.projet_id === pid && x.annee === AN_COURANT && x.trimestre === TRIM_COURANT);
    if (s && s.statut !== 'brouillon' && s.statut !== 'rejete') return { label: '✅ Soumis', couleur: '#1E8449', retard: 0 };
    const retard = Math.max(0, Math.ceil((NOW.getTime() - limite.getTime()) / 86_400_000));
    if (retard > 0) return { label: '🔴 En retard', couleur: '#922B21', retard };
    return { label: '🟡 À remplir', couleur: '#B9770E', retard: 0 };
  };
  const enRetard = mesProjets.map((p) => ({ p, st: statutCourant(p.id) })).filter((x) => x.st.retard > 0);
  const soumis = mesProjets.filter((p) => statutCourant(p.id).label === '✅ Soumis').length;

  return (
    <>
      {enRetard.length > 0 && (
        <ZoneRouge titre="Alertes retard">
          {enRetard.map(({ p, st }) => (
            <Tache key={p.id} label={`${p.nom} — ${TRIM_COURANT} ${AN_COURANT} · ${st.retard} j de retard`} action="Saisir maintenant →" onClick={() => nav('/suivi')} />
          ))}
        </ZoneRouge>
      )}

      <SectionTitre>Mes projets assignés</SectionTitre>
      <table style={S.table}>
        <thead><tr>{['Projet', 'Trimestre courant', 'Statut rapport', 'Action'].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
        <tbody>
          {mesProjets.map((p) => {
            const st = statutCourant(p.id);
            const d = dernier.get(p.id);
            return (
              <tr key={p.id}>
                <td style={S.td}>{p.nom}<div style={{ fontSize: 10, color: '#888' }}>dernier : {d ? `${d.trimestre} ${d.annee}` : '—'}</div></td>
                <td style={S.td}>{TRIM_COURANT} {AN_COURANT}</td>
                <td style={S.td}><span style={{ ...S.miniBadge, color: st.couleur }}>{st.label}</span></td>
                <td style={S.td}><LienBouton onClick={() => nav('/suivi')}>Saisir →</LienBouton></td>
              </tr>
            );
          })}
          {mesProjets.length === 0 && <tr><td style={S.td} colSpan={4}>Aucun projet assigné.</td></tr>}
        </tbody>
      </table>

      <SectionTitre>Prochaine échéance</SectionTitre>
      <div style={S.echeance}>
        📅 {TRIM_COURANT} {AN_COURANT} — Clôture le {limite.toLocaleDateString('fr-FR')} ({joursRestants > 0 ? `dans ${joursRestants} jours` : 'échéance dépassée'})
        <div style={{ marginTop: 8 }}><Barre pct={mesProjets.length ? Math.round((soumis / mesProjets.length) * 100) : 0} libelle={`${soumis} / ${mesProjets.length} rapports soumis`} /></div>
      </div>
    </>
  );
}

// =====================================================================
// 4G — Référent projet
// =====================================================================
function ReferentDash({ ctx }: { ctx: Ctx }) {
  const { data, nav, userId } = ctx;
  const designe = data.projets.filter((p) => p.referent_id === userId);
  const designeIds = new Set(designe.map((p) => p.id));
  const monEntite = data.projets.filter((p) => !designeIds.has(p.id));
  const dernier = new Map(dernierParProjet(data.suivis).map((s) => [s.projet_id, s]));

  const Tableau = ({ titre, projets }: { titre: string; projets: DatasetProjet[] }) => (
    <>
      <div style={S.sousTitre}>{titre}</div>
      <table style={S.table}>
        <thead><tr>{['ID national', 'Nom', 'Statut', 'Avancement'].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
        <tbody>
          {projets.map((p) => {
            const d = dernier.get(p.id);
            return (
              <tr key={p.id}>
                <td style={S.td}>{p.id_national ?? '—'}</td>
                <td style={S.td}>{p.nom}</td>
                <td style={S.td}><span style={S.miniBadge}>{p.statut_registre}</span></td>
                <td style={S.td}><Barre pct={d ? Number(d.avancement_pct) : 0} /></td>
              </tr>
            );
          })}
          {projets.length === 0 && <tr><td style={S.td} colSpan={4}>Aucun projet.</td></tr>}
        </tbody>
      </table>
    </>
  );

  return (
    <>
      <SectionTitre>Mes projets</SectionTitre>
      <Tableau titre="Projets de mon entité" projets={monEntite} />
      <Tableau titre="Projets où je suis référent désigné" projets={designe} />
      <Raccourcis nav={nav} />
      <div style={{ fontSize: 11, color: '#888' }}>Vous n'avez pas accès au suivi des projets des autres entités.</div>
    </>
  );
}

// =====================================================================
// 4F — Bailleur FVC (lecture seule, périmètre strict)
// =====================================================================
function BailleurDash({ ctx }: { ctx: Ctx }) {
  const { k, data, nav } = ctx;
  const dernier = new Map(dernierParProjet(k.suivisScope).map((s) => [s.projet_id, s]));
  const provinces = new Set(k.projetsFiltres.map((p) => p.province)).size;

  return (
    <>
      <SectionTitre>Mes projets financés</SectionTitre>
      <div style={S.cartes}>
        {k.projetsFiltres.map((p) => (
          <div key={p.id} style={S.carte}>
            <div style={{ fontWeight: 600, fontSize: 13, color: '#1A5276' }}>{p.nom}</div>
            <div style={{ fontSize: 12, color: '#666', margin: '6px 0' }}>{formatMontant(p.montant_engage, true)} engagés</div>
            <span style={S.miniBadge}>{p.statut_registre}</span>
            <div style={{ marginTop: 8 }}><LienBouton onClick={() => nav(`/projets/${p.id}`)}>Détails →</LienBouton></div>
          </div>
        ))}
        {k.projetsFiltres.length === 0 && <Vide />}
      </div>

      <SectionTitre>Indicateurs agrégés (vos projets)</SectionTitre>
      <div style={S.kpiGrid}>
        <Kpi label="Total engagé" value={formatMontant(k.totalEngage, true)} color="#1A5276" bg="#EBF5FB" />
        <Kpi label="CO₂ évité cumulé (t)" value={formatNombre(k.co2)} color="#6C3483" bg="#F4ECF7" />
        <Kpi label="Provinces couvertes" value={provinces} color="#1E8449" bg="#EAFAF1" />
      </div>

      <SectionTitre>Derniers rapports de suivi</SectionTitre>
      <table style={S.table}>
        <thead><tr>{['Projet', 'Période', 'Avancement', 'Statut'].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
        <tbody>
          {[...dernier.values()].map((s) => {
            const p = data.projets.find((x) => x.id === s.projet_id);
            return (
              <tr key={s.projet_id}>
                <td style={S.td}>{p?.nom ?? '—'}</td>
                <td style={S.td}>{s.trimestre} {s.annee}</td>
                <td style={S.td}><Barre pct={Number(s.avancement_pct)} /></td>
                <td style={S.td}><span style={S.miniBadge}>{STATUT_LABELS[s.statut] ?? s.statut}</span></td>
              </tr>
            );
          })}
          {dernier.size === 0 && <tr><td style={S.td} colSpan={4}>Aucun rapport.</td></tr>}
        </tbody>
      </table>
    </>
  );
}

// =====================================================================
// Graphiques réactifs (partagés)
// =====================================================================
function Graphiques({ k, perimetre }: { k: KPIs; perimetre: string }) {
  const { projetsFiltres, suivisScope } = k;
  const parSecteur = regroupe(projetsFiltres, (p) => p.secteur, () => 1);
  const secteurCouleur = new Map(projetsFiltres.map((p) => [p.secteur, p.secteur_couleur]));
  const parBailleur = regroupe(projetsFiltres.filter((p) => p.bailleur), (p) => p.bailleur as string, (p) => enM(Number(p.montant_engage)));
  const parProvince = regroupe(projetsFiltres, (p) => p.province, () => 1);
  const parType = regroupe(projetsFiltres.filter((p) => p.type_action), (p) => p.type_action as string, () => 1);
  const annees = [...new Set([...(projetsFiltres.map((p) => p.annee_declaration).filter(Boolean) as number[]), ...suivisScope.map((s) => s.annee)])].sort();
  const engageParAn = annees.map((a) => enM(projetsFiltres.filter((p) => p.annee_declaration === a).reduce((s, p) => s + Number(p.montant_engage), 0)));
  const decaisseParAn = annees.map((a) => enM(suivisScope.filter((s) => s.annee === a).reduce((s, r) => s + Number(r.decaissement_periode), 0)));

  return (
    <div style={S.charts}>
      <ChartCard titre={`Financement par année (M$) · ${perimetre}`}>
        <Bar data={{ labels: annees.map(String), datasets: [
          { label: 'Engagé', data: engageParAn, backgroundColor: '#1A5276' },
          { label: 'Décaissé', data: decaisseParAn, backgroundColor: '#1E8449' }] }} options={optBar} />
      </ChartCard>
      <ChartCard titre={`Répartition par secteur · ${perimetre}`}>
        <Doughnut data={{ labels: parSecteur.map((d) => d.cle), datasets: [{ data: parSecteur.map((d) => d.val), backgroundColor: parSecteur.map((d) => secteurCouleur.get(d.cle) ?? '#1A5276'), borderWidth: 2, borderColor: '#fff' }] }} options={optDoughnut} />
      </ChartCard>
      <ChartCard titre={`Financement par bailleur (M$) · ${perimetre}`}>
        <Bar data={{ labels: parBailleur.map((d) => d.cle), datasets: [{ label: 'Engagé', data: parBailleur.map((d) => d.val), backgroundColor: '#1A5276' }] }} options={optBar} />
      </ChartCard>
      <ChartCard titre="Par type d'action">
        <Doughnut data={{ labels: parType.map((d) => d.cle), datasets: [{ data: parType.map((d) => d.val), backgroundColor: ['#1E8449', '#1A5276', '#5D6D7E', '#D4AC0D'], borderWidth: 2, borderColor: '#fff' }] }} options={optDoughnut} />
      </ChartCard>
      <ChartCard titre="Projets par province" large>
        <Bar data={{ labels: parProvince.map((d) => d.cle), datasets: [{ label: 'Projets', data: parProvince.map((d) => d.val), backgroundColor: parProvince.map((_, i) => PALETTE[i % PALETTE.length]) }] }} options={optBarH} />
      </ChartCard>
    </div>
  );
}

// =====================================================================
// Helpers de calcul
// =====================================================================
function regroupe<T>(items: T[], cle: (x: T) => string, val: (x: T) => number): { cle: string; val: number }[] {
  const m = new Map<string, number>();
  for (const it of items) m.set(cle(it), (m.get(cle(it)) ?? 0) + val(it));
  return [...m.entries()].map(([cle, val]) => ({ cle, val })).sort((a, b) => b.val - a.val);
}

// Projets actifs publiés dont le dernier rapport est antérieur au trimestre précédent.
function projetsSansSuiviRecent(data: Dataset): DatasetProjet[] {
  const seuil = ord(AN_COURANT, TRIM_COURANT) - 1;
  const dernier = new Map<string, number>();
  for (const s of data.suivis) {
    const o = ord(s.annee, s.trimestre);
    dernier.set(s.projet_id, Math.max(dernier.get(s.projet_id) ?? 0, o));
  }
  return data.projets.filter(
    (p) => p.pipeline === 'actif_finance' && p.statut_registre === 'Actif' && (dernier.get(p.id) ?? 0) < seuil,
  );
}

function variationDecaisse(ctx: Ctx): string | undefined {
  const { data, f } = ctx;
  if (!f.annee) return undefined;
  const ids = new Set(ctx.k.projetsFiltres.map((p) => p.id));
  const prev = decaisseAnnee(data.suivis, ids, f.annee - 1);
  const cur = decaisseAnnee(data.suivis, ids, f.annee);
  if (prev === 0) return '— (pas de N-1)';
  const pct = Math.round(((cur - prev) / prev) * 100);
  return `${pct >= 0 ? '↑ +' : '↓ '}${pct}% vs ${f.annee - 1}`;
}

function construireTags(f: Filtres, secteurs: { id: number; nom: string }[]) {
  const t: { key: keyof Filtres; label: string; reset: unknown }[] = [];
  if (f.annee) t.push({ key: 'annee', label: String(f.annee), reset: null });
  if (f.trimestre) t.push({ key: 'trimestre', label: f.trimestre, reset: null });
  if (f.secteur) t.push({ key: 'secteur', label: secteurs.find((s) => s.id === f.secteur)?.nom ?? 'Secteur', reset: null });
  if (f.bailleur) t.push({ key: 'bailleur', label: f.bailleur, reset: null });
  if (f.province) t.push({ key: 'province', label: f.province, reset: null });
  if (f.pipeline) t.push({ key: 'pipeline', label: PIPELINE_LABEL[f.pipeline], reset: null });
  if (f.statut) t.push({ key: 'statut', label: f.statut, reset: null });
  if (f.recherche) t.push({ key: 'recherche', label: `« ${f.recherche} »`, reset: '' });
  return t;
}

function resumePerimetre(ctx: Ctx): string {
  const { f, secteurs } = ctx;
  const parts = [f.annee && String(f.annee), f.trimestre, f.secteur && secteurs.find((s) => s.id === f.secteur)?.nom, f.bailleur, f.province].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Vue globale';
}

// =====================================================================
// Sous-composants UI
// =====================================================================
function FiltresBar({ ctx, masquerBailleur }: { ctx: Ctx; masquerBailleur: boolean }) {
  const { data, f, set, secteurs } = ctx;
  const annees = [...new Set(data.projets.map((p) => p.annee_declaration).filter(Boolean))].sort() as number[];
  const bailleurs = [...new Set(data.projets.map((p) => p.bailleur).filter(Boolean))] as string[];
  const provinces = [...new Set(data.projets.map((p) => p.province))].sort();
  return (
    <div style={S.filtres}>
      <Sel label="Année" value={f.annee ?? ''} onChange={(v) => set('annee', v ? Number(v) : null)} options={annees.map((a) => ({ value: String(a), label: String(a) }))} />
      <Sel label="Trimestre" value={f.trimestre ?? ''} onChange={(v) => set('trimestre', v || null)} options={['T1', 'T2', 'T3', 'T4'].map((t) => ({ value: t, label: t }))} />
      <Sel label="Secteur" value={f.secteur ?? ''} onChange={(v) => set('secteur', v ? Number(v) : null)} options={secteurs.map((s) => ({ value: String(s.id), label: s.nom }))} />
      {!masquerBailleur && <Sel label="Bailleur" value={f.bailleur ?? ''} onChange={(v) => set('bailleur', v || null)} options={bailleurs.map((b) => ({ value: b, label: b }))} />}
      <Sel label="Province" value={f.province ?? ''} onChange={(v) => set('province', v || null)} options={provinces.map((p) => ({ value: p, label: p }))} />
      <Sel label="Pipeline" value={f.pipeline ?? ''} onChange={(v) => set('pipeline', v || null)} options={[{ value: 'actif_finance', label: 'Actif' }, { value: 'amont_non_finance', label: 'Amont' }]} />
      <div style={{ flex: 1, minWidth: 130 }}>
        <label style={S.flabel}>Recherche</label>
        <input style={S.input} value={f.recherche} placeholder="Nom du projet…" onChange={(e) => set('recherche', e.target.value)} />
      </div>
    </div>
  );
}

function Sel({ label, value, onChange, options }: { label: string; value: string | number; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return (
    <div style={{ minWidth: 110 }}>
      <label style={S.flabel}>{label}</label>
      <select style={S.input} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Tout</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

function ExportBoutons({ ctx }: { ctx: Ctx }) {
  const exporterCsv = () => {
    const cols = ['id_national', 'nom', 'secteur', 'bailleur', 'province', 'pipeline', 'statut_registre', 'montant_engage', 'montant_decaisse'];
    const lignes = [cols.join(';'), ...ctx.k.projetsFiltres.map((p) => cols.map((c) => `"${String((p as unknown as Record<string, unknown>)[c] ?? '').replace(/"/g, '""')}"`).join(';'))];
    const blob = new Blob(['﻿' + lignes.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'agadev-projets.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div className="no-print" style={{ display: 'flex', gap: 6 }}>
      <button style={S.exportBtn} onClick={exporterCsv}>Exporter Excel/CSV</button>
      <button style={S.exportBtn} onClick={() => window.print()}>Exporter PDF</button>
    </div>
  );
}

function JournalCompact({ audit }: { audit: AuditEntree[] }) {
  if (!audit.length) return <div style={{ fontSize: 12, color: '#888' }}>Aucune activité récente.</div>;
  return (
    <div style={S.card}>
      {audit.slice(0, 5).map((a) => (
        <div key={a.id} style={S.auditLigne}>
          <span style={{ fontWeight: 600, color: '#1A5276' }}>{a.prenom ?? ''} {a.nom ?? 'Système'}</span>
          <span style={{ color: '#555' }}> · {a.action} · {a.table_concernee}</span>
          <span style={{ color: '#aaa', float: 'right' }}>{new Date(a.cree_le).toLocaleString('fr-FR')}</span>
        </div>
      ))}
    </div>
  );
}

function Raccourcis({ nav }: { nav: ReturnType<typeof useNavigate> }) {
  return (
    <div style={{ display: 'flex', gap: 8, margin: '10px 0' }}>
      <button style={S.raccourci} onClick={() => nav('/declarer')}>+ Déclarer un projet</button>
      <button style={{ ...S.raccourci, background: '#fff', color: '#1A5276' }} onClick={() => nav('/registre')}>Voir mes projets</button>
    </div>
  );
}

function ZoneRouge({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <div style={S.zoneRouge}>
      <strong style={{ color: '#922B21' }}>{titre}</strong>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>{children}</div>
    </div>
  );
}
function Tache({ label, action, onClick }: { label: string; action: string; onClick: () => void }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
      <span style={{ fontSize: 12, color: '#922B21' }}>{label}</span>
      <button style={S.tacheBtn} onClick={onClick}>{action}</button>
    </div>
  );
}
function SectionTitre({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div style={S.sectionTitre}>
      <span>{children}</span>
      {right}
    </div>
  );
}
function Barre({ pct, libelle }: { pct: number; libelle?: string }) {
  return (
    <div>
      <div style={{ background: '#eee', borderRadius: 6, height: 8, overflow: 'hidden', minWidth: 80 }}>
        <div style={{ width: `${Math.min(100, pct)}%`, height: '100%', background: '#1E8449' }} />
      </div>
      <div style={{ fontSize: 10, color: '#888', marginTop: 2 }}>{libelle ?? `${pct}%`}</div>
    </div>
  );
}
function Synth({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <div style={{ fontSize: 11, color: 'rgba(255,255,255,.8)' }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 700, color: '#fff' }}>{value}</div>
    </div>
  );
}
function Vide() {
  return <div style={S.vide}>Aucun projet ne correspond aux filtres sélectionnés.</div>;
}
function LienBouton({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return <button style={S.lien} onClick={onClick}>{children}</button>;
}
function ChartCard({ titre, large, children }: { titre: string; large?: boolean; children: React.ReactNode }) {
  return (
    <div className="chart-card" style={{ ...S.chartCard, gridColumn: large ? '1 / -1' : undefined }}>
      <div style={S.chartTitle}>{titre}</div>
      <div style={{ height: 240 }}>{children}</div>
    </div>
  );
}
function Kpi({ label, value, color, bg, sous, onClick }: { label: string; value: string | number; color: string; bg: string; sous?: string; onClick?: () => void }) {
  return (
    <div onClick={onClick} style={{ background: bg, borderRadius: 10, padding: '.8rem', border: `1px solid ${color}33`, cursor: onClick ? 'pointer' : 'default' }}>
      <div style={{ fontSize: 11, color: '#666', marginBottom: 5 }}>{label}</div>
      <div style={{ fontSize: 19, fontWeight: 600, color }}>{value}</div>
      {sous && <div style={{ fontSize: 10, color: '#888', marginTop: 3 }}>{sous}</div>}
    </div>
  );
}

const optBar: ChartOptions<'bar'> = { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } } }, scales: { y: { beginAtZero: true } } };
const optBarH: ChartOptions<'bar'> = { indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true, ticks: { precision: 0 } } } };
const optDoughnut: ChartOptions<'doughnut'> = { responsive: true, maintainAspectRatio: false, cutout: '58%', plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } } } };

const S: Record<string, React.CSSProperties> = {
  roleBar: { display: 'flex', alignItems: 'center', gap: 10, padding: '.5rem 1rem', background: '#fff', border: '1px solid #e0e0e0', borderRadius: 10, marginBottom: '.75rem' },
  error: { padding: '10px 14px', background: '#FDEDEC', border: '1px solid #F1948A', color: '#922B21', borderRadius: 8, fontSize: 13, marginBottom: '.75rem' },
  zoneRouge: { background: '#FDEDEC', border: '1px solid #F1948A', borderRadius: 10, padding: '12px 14px', marginBottom: '.75rem' },
  tacheBtn: { fontSize: 11, background: '#922B21', color: '#fff', border: 'none', borderRadius: 16, padding: '4px 12px', cursor: 'pointer', whiteSpace: 'nowrap' },
  filtres: { display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', background: '#fff', border: '1px solid #e0e0e0', borderRadius: 10, padding: '10px 14px', marginBottom: '.6rem' },
  flabel: { display: 'block', fontSize: 10, color: '#888', marginBottom: 3, fontWeight: 600 },
  input: { padding: '6px 9px', borderRadius: 8, border: '1px solid #ddd', fontSize: 12, fontFamily: 'inherit', width: '100%' },
  bandeau: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', background: '#EBF5FB', border: '1px solid #AED6F1', borderRadius: 10, padding: '8px 12px', marginBottom: '.75rem', fontSize: 12, color: '#1A5276' },
  tag: { fontSize: 11, background: '#fff', border: '1px solid #1A5276', color: '#1A5276', borderRadius: 16, padding: '2px 10px', cursor: 'pointer' },
  resetAll: { fontSize: 11, background: '#1A5276', border: 'none', color: '#fff', borderRadius: 16, padding: '3px 12px', cursor: 'pointer', marginLeft: 'auto' },
  sectionTitre: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13, fontWeight: 700, color: '#1A5276', margin: '14px 0 8px', paddingBottom: 5, borderBottom: '2px solid #AED6F1' },
  sousTitre: { fontSize: 12, fontWeight: 600, color: '#555', margin: '10px 0 6px' },
  kpiGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(145px,1fr))', gap: 9, marginBottom: '.5rem' },
  synthese: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(120px,1fr))', gap: 12, background: 'linear-gradient(135deg,#1A5276,#1E8449)', borderRadius: 12, padding: '1rem 1.2rem', marginBottom: '.5rem' },
  charts: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 9 },
  chartCard: { background: '#fff', border: '1px solid #e0e0e0', borderRadius: 12, padding: '.875rem 1.125rem' },
  chartTitle: { fontSize: 12, fontWeight: 600, color: '#555', marginBottom: 8 },
  card: { background: '#fff', border: '1px solid #e0e0e0', borderRadius: 12, padding: '.75rem 1rem' },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 12, background: '#fff', border: '1px solid #e0e0e0', borderRadius: 8, overflow: 'hidden', marginBottom: '.5rem' },
  th: { padding: '8px 9px', textAlign: 'left', fontWeight: 600, color: '#666', borderBottom: '1px solid #e0e0e0', background: '#f9f9f9', fontSize: 11 },
  td: { padding: '8px 9px', borderBottom: '1px solid #f0f0f0', verticalAlign: 'middle' },
  miniBadge: { fontSize: 10, padding: '2px 8px', borderRadius: 12, fontWeight: 600, background: '#F2F3F4', color: '#5D6D7E', whiteSpace: 'nowrap' },
  cartes: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(220px,1fr))', gap: 10, marginBottom: '.5rem' },
  carte: { background: '#fff', border: '1px solid #e0e0e0', borderRadius: 12, padding: '1rem' },
  echeance: { background: '#FEF9E7', border: '1px solid #F9E79F', borderRadius: 10, padding: '12px 14px', fontSize: 13, color: '#7D6608' },
  auditLigne: { fontSize: 12, padding: '6px 0', borderBottom: '1px solid #f2f2f2' },
  raccourci: { fontSize: 12, fontWeight: 600, background: '#1A5276', color: '#fff', border: '1px solid #1A5276', borderRadius: 8, padding: '8px 14px', cursor: 'pointer' },
  lien: { fontSize: 11, background: 'transparent', border: 'none', color: '#1A5276', cursor: 'pointer', fontWeight: 600, textDecoration: 'underline' },
  exportBtn: { fontSize: 11, background: '#fff', border: '1px solid #1A5276', color: '#1A5276', borderRadius: 8, padding: '4px 10px', cursor: 'pointer' },
  vide: { padding: '2rem', textAlign: 'center', color: '#888', background: '#fff', border: '1px dashed #ccc', borderRadius: 12 },
};
