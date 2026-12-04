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
import { ActionsIcones } from '../components/ActionsIcones';
import { Jauge, tauxDecaissement } from '../components/Jauge';
import { formatMontant, formatNombre } from '../lib/format';
import { estEnRetard } from '../lib/dateFin';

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
          {role === 'validateur' && <PfDash ctx={ctx} />}
          {role === 'declarant' && <ReferentDash ctx={ctx} />}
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
  const enRetard = projetsEnRetard(data);
  const variation = variationDecaisse(ctx);

  return (
    <>
      {(enAttente > 0 || sansSuivi.length > 0 || entitesNonMembres > 0 || enRetard.length > 0) && (
        <ZoneRouge titre="Tâches en attente">
          {enAttente > 0 && <Tache label={`${enAttente} projet(s) en attente de validation`} action="Voir les projets →" onClick={() => nav('/registre')} />}
          {enRetard.length > 0 && <Tache label={`${enRetard.length} projet(s) en retard`} action="Voir le registre →" onClick={() => nav('/registre')} />}
          {sansSuivi.length > 0 && <Tache label={`${sansSuivi.length} projet(s) actif(s) sans suivi récent`} action="Voir les alertes →" onClick={() => nav('/suivi')} />}
          {entitesNonMembres > 0 && <Tache label={`${entitesNonMembres} entité(s) non membre(s) AGADEV/AND`} action="Gérer les entités →" onClick={() => nav('/admin')} />}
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
      {k.nbProjets === 0 ? <Vide /> : <Graphiques k={k} suffixe={resumePerimetre(ctx)} charts={['annee', 'secteur', 'bailleur', 'type', 'province']} provinceSpan={3} />}

      <div style={{ fontSize: 11, color: '#888', marginTop: 8 }}>
        Le journal d'audit est désormais dans <LienBouton onClick={() => nav('/admin')}>Administration → Journal d'audit</LienBouton>.
      </div>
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
  const enRetard = projetsEnRetard(data);
  const enCours = data.suivis.filter((s) => ['brouillon', 'soumis_point_focal', 'soumis_dso'].includes(s.statut)).length;
  const archives = data.suivis.filter((s) => s.statut === 'archive').length;
  const projById = new Map(data.projets.map((p) => [p.id, p]));

  return (
    <>
      {(aValiderDso.length > 0 || sansId.length > 0 || ctx.entitesNonMembres > 0 || enRetard.length > 0) && (
        <ZoneRouge titre="Mes actions requises">
          {aValiderDso.length > 0 && <Tache label={`${aValiderDso.length} rapport(s) « soumis DSO » à valider`} action="Aller au suivi →" onClick={() => nav('/suivi')} />}
          {enRetard.length > 0 && <Tache label={`${enRetard.length} projet(s) en retard`} action="Aller au registre →" onClick={() => nav('/registre')} />}
          {sansId.length > 0 && <Tache label={`${sansId.length} projet(s) en attente d'identifiant national`} action="Aller au registre →" onClick={() => nav('/registre')} />}
          {ctx.entitesNonMembres > 0 && <Tache label={`${ctx.entitesNonMembres} entité(s) en attente de validation`} action="Gérer les entités →" onClick={() => nav('/admin')} />}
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
                <td style={S.td}>
                  <ActionsIcones
                    onVoir={() => nav(`/projets/${s.projet_id}`)}
                    onModifier={() => nav('/suivi')}
                    peutModifier={pret}
                    titreModifier="Valider le rapport"
                  />
                </td>
              </tr>
            );
          })}
          {aValiderDso.length + enAttentePf.length === 0 && <tr><td style={S.td} colSpan={4}>File vide — rien à valider.</td></tr>}
        </tbody>
      </table>

      <SectionTitre>Graphiques</SectionTitre>
      {k.nbProjets === 0 ? <Vide /> : <Graphiques k={k} suffixe={resumePerimetre(ctx)} charts={['annee', 'secteur', 'bailleur', 'type', 'province']} provinceSpan={3} />}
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
      {k.nbProjets === 0 ? <Vide /> : <Graphiques k={k} suffixe={resumePerimetre(ctx)} charts={['annee', 'secteur', 'bailleur', 'type', 'province']} provinceSpan={3} />}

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
  const { data, k, nav } = ctx;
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
                <td style={S.td}><Jauge pct={tauxDecaissement(p.montant_decaisse, p.montant_approuve)} /></td>
                <td style={S.td}>{d ? `${d.trimestre} ${d.annee}` : '—'}</td>
              </tr>
            );
          })}
          {data.projets.length === 0 && <tr><td style={S.td} colSpan={4}>Aucun projet dans votre périmètre.</td></tr>}
        </tbody>
      </table>
      <SectionTitre>Graphiques · Mon entité</SectionTitre>
      {k.nbProjets === 0 ? <Vide /> : <Graphiques k={k} suffixe="Mon entité" charts={['annee', 'secteur', 'province']} provinceSpan={2} />}
      <Raccourcis nav={nav} />
      <span style={{ fontSize: 11, color: '#888' }}>{projById.size} projet(s) dans votre périmètre.</span>
    </>
  );
}

// =====================================================================
// 4G — Référent projet (initie désormais le suivi ; dashboard linéaire, Mod 18)
// =====================================================================
function ReferentDash({ ctx }: { ctx: Ctx }) {
  const { data, k, nav } = ctx;
  const mesProjets = data.projets; // déjà scopé RBAC (referent_id ou entité)
  const actifs = mesProjets.filter((p) => p.pipeline === 'actif_finance');
  const limite = echeanceTrim(AN_COURANT, TRIM_COURANT);
  const joursRestants = Math.ceil((limite.getTime() - NOW.getTime()) / 86_400_000);

  // Statut du rapport du trimestre courant par projet financé.
  const statutCourant = (pid: string): { label: string; couleur: string; retard: number } => {
    const s = data.suivis.find((x) => x.projet_id === pid && x.annee === AN_COURANT && x.trimestre === TRIM_COURANT);
    if (s && s.statut !== 'brouillon' && s.statut !== 'rejete') return { label: '✅ Soumis', couleur: '#1E8449', retard: 0 };
    const retard = Math.max(0, Math.ceil((NOW.getTime() - limite.getTime()) / 86_400_000));
    if (retard > 0) return { label: '🔴 En retard', couleur: '#922B21', retard };
    return { label: '🟡 À initier', couleur: '#B9770E', retard: 0 };
  };
  const enRetard = actifs.map((p) => ({ p, st: statutCourant(p.id) })).filter((x) => x.st.retard > 0);
  const soumis = actifs.filter((p) => statutCourant(p.id).label === '✅ Soumis').length;

  return (
    <>
      {enRetard.length > 0 && (
        <ZoneRouge titre="Alertes retard">
          {enRetard.map(({ p, st }) => (
            <Tache key={p.id} label={`${p.nom} — ${TRIM_COURANT} ${AN_COURANT} · ${st.retard} j de retard`} action="Initier le suivi →" onClick={() => nav('/suivi')} />
          ))}
        </ZoneRouge>
      )}

      <SectionTitre>Mes projets</SectionTitre>
      <table style={S.table}>
        <thead><tr>{['Code projet', 'Projet', 'Statut', 'Progression', 'Suivi trim.', ''].map((h, i) => <th key={i} style={S.th}>{h}</th>)}</tr></thead>
        <tbody>
          {mesProjets.map((p) => {
            const st = p.pipeline === 'actif_finance' ? statutCourant(p.id) : null;
            return (
              <tr key={p.id}>
                <td style={S.td}>{p.code_projet}</td>
                <td style={S.td}>{p.nom}</td>
                <td style={S.td}><span style={S.miniBadge}>{p.statut_registre}</span></td>
                <td style={S.td}><Jauge pct={tauxDecaissement(p.montant_decaisse, p.montant_approuve)} /></td>
                <td style={S.td}>{st ? <span style={{ ...S.miniBadge, color: st.couleur }}>{st.label}</span> : <span style={{ color: '#aaa', fontSize: 11 }}>—</span>}</td>
                <td style={S.td}>
                  <ActionsIcones onVoir={() => nav(`/projets/${p.id}`)} onModifier={() => nav('/suivi')} titreModifier="Initier / saisir le suivi" />
                </td>
              </tr>
            );
          })}
          {mesProjets.length === 0 && <tr><td style={S.td} colSpan={6}>Aucun projet dans votre périmètre.</td></tr>}
        </tbody>
      </table>

      <SectionTitre>Graphiques · Mes projets</SectionTitre>
      {k.nbProjets === 0 ? <Vide /> : <Graphiques k={k} suffixe="Mes projets" charts={['annee', 'progression']} />}

      <SectionTitre>Prochaine échéance de suivi</SectionTitre>
      <div style={S.echeance}>
        📅 {TRIM_COURANT} {AN_COURANT} — Clôture le {limite.toLocaleDateString('fr-FR')} ({joursRestants > 0 ? `dans ${joursRestants} jours` : 'échéance dépassée'})
        <div style={{ marginTop: 8 }}><Barre pct={actifs.length ? Math.round((soumis / actifs.length) * 100) : 0} libelle={`${soumis} / ${actifs.length} rapports soumis`} /></div>
      </div>
      <Raccourcis nav={nav} />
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
      <SectionTitre right={<button className="no-print" style={S.exportBtn} onClick={() => window.print()}>Télécharger rapport PDF</button>}>Mes projets financés</SectionTitre>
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

      <SectionTitre>Graphiques · Mes projets</SectionTitre>
      {k.nbProjets === 0 ? <Vide /> : <Graphiques k={k} suffixe="Mes projets" charts={['annee', 'province', 'type']} />}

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
// Chaque profil reçoit le même composant, mais la liste `charts` et le `suffixe`
// de titre varient. Les données proviennent de `k` (dérivé du dataset scopé RBAC),
// donc un profil ne voit jamais que son propre périmètre.
type ChartKey = 'annee' | 'secteur' | 'bailleur' | 'type' | 'province' | 'progression';

function Graphiques({ k, suffixe, charts, provinceSpan }: { k: KPIs; suffixe: string; charts: ChartKey[]; provinceSpan?: 2 | 3 }) {
  const { projetsFiltres, suivisScope } = k;
  const parSecteur = regroupe(projetsFiltres, (p) => p.secteur, () => 1);
  const secteurCouleur = new Map(projetsFiltres.map((p) => [p.secteur, p.secteur_couleur]));
  const parBailleur = regroupe(projetsFiltres.filter((p) => p.bailleur), (p) => p.bailleur as string, (p) => enM(Number(p.montant_engage)));
  const parProvince = regroupe(projetsFiltres, (p) => p.province, () => 1);
  const parType = regroupe(projetsFiltres.filter((p) => p.type_action), (p) => p.type_action as string, () => 1);
  const annees = [...new Set([...(projetsFiltres.map((p) => p.annee_declaration).filter(Boolean) as number[]), ...suivisScope.map((s) => s.annee)])].sort();
  const engageParAn = annees.map((a) => enM(projetsFiltres.filter((p) => p.annee_declaration === a).reduce((s, p) => s + Number(p.montant_engage), 0)));
  const decaisseParAn = annees.map((a) => enM(suivisScope.filter((s) => s.annee === a).reduce((s, r) => s + Number(r.decaissement_periode), 0)));
  // Avancement % du dernier rapport, par projet (graphique « Progression » du Référent).
  const dernierAvanc = new Map(dernierParProjet(suivisScope).map((s) => [s.projet_id, Number(s.avancement_pct)]));
  const progression = projetsFiltres.map((p) => ({ nom: p.nom, pct: dernierAvanc.get(p.id) ?? 0 }));

  const cartes: Record<ChartKey, React.ReactNode> = {
    annee: (
      <ChartCard key="annee" titre={`Financement par année (M$) · ${suffixe}`}>
        <Bar data={{ labels: annees.map(String), datasets: [
          { label: 'Engagé', data: engageParAn, backgroundColor: '#1A5276' },
          { label: 'Décaissé', data: decaisseParAn, backgroundColor: '#1E8449' }] }} options={optBar} />
      </ChartCard>
    ),
    secteur: (
      <ChartCard key="secteur" titre={`Répartition par secteur · ${suffixe}`}>
        <Doughnut data={{ labels: parSecteur.map((d) => d.cle), datasets: [{ data: parSecteur.map((d) => d.val), backgroundColor: parSecteur.map((d) => secteurCouleur.get(d.cle) ?? '#1A5276'), borderWidth: 2, borderColor: '#fff' }] }} options={optDoughnut} />
      </ChartCard>
    ),
    bailleur: (
      <ChartCard key="bailleur" titre={`Financement par bailleur (M$) · ${suffixe}`}>
        <Bar data={{ labels: parBailleur.map((d) => d.cle), datasets: [{ label: 'Engagé', data: parBailleur.map((d) => d.val), backgroundColor: '#1A5276' }] }} options={optBar} />
      </ChartCard>
    ),
    type: (
      <ChartCard key="type" titre={`Par type d'action · ${suffixe}`}>
        <Doughnut data={{ labels: parType.map((d) => d.cle), datasets: [{ data: parType.map((d) => d.val), backgroundColor: ['#1E8449', '#1A5276', '#5D6D7E', '#D4AC0D'], borderWidth: 2, borderColor: '#fff' }] }} options={optDoughnut} />
      </ChartCard>
    ),
    province: (
      <ChartCard key="province" titre={`Projets par province · ${suffixe}`} span={provinceSpan}>
        <Bar data={{ labels: parProvince.map((d) => d.cle), datasets: [{ label: 'Projets', data: parProvince.map((d) => d.val), backgroundColor: parProvince.map((_, i) => PALETTE[i % PALETTE.length]) }] }} options={optBarH} />
      </ChartCard>
    ),
    progression: (
      <ChartCard key="progression" titre={`Progression de mes projets (%) · ${suffixe}`} span={2}>
        <Bar data={{ labels: progression.map((d) => d.nom), datasets: [{ label: 'Avancement', data: progression.map((d) => d.pct), backgroundColor: progression.map((_, i) => PALETTE[i % PALETTE.length]) }] }} options={optBarHpct} />
      </ChartCard>
    ),
  };

  return <div className="charts-grid">{charts.map((c) => cartes[c])}</div>;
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

// Projets « en retard » (BLOC 3) : date de fin dépassée, non clôturés, non prolongés (rouge).
function projetsEnRetard(data: Dataset): DatasetProjet[] {
  return data.projets.filter((p) => estEnRetard(p.date_fin_prevue, p.statut_projet, p.prolonge));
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
    const cols = ['code_projet', 'nom', 'secteur', 'bailleur', 'province', 'pipeline', 'statut_registre', 'montant_engage', 'montant_decaisse'];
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
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#991B1B', fontWeight: 700, fontSize: 13 }}>
        <span>⚠️</span> {titre}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>{children}</div>
    </div>
  );
}
function Tache({ label, action, onClick }: { label: string; action: string; onClick: () => void }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '4px 0' }}>
      <span style={{ fontSize: 12, color: '#991B1B', fontWeight: 500 }}>{label}</span>
      <button style={S.tacheBtn} onClick={onClick}>{action}</button>
    </div>
  );
}
function SectionTitre({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div style={S.sectionTitre}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ width: 3, height: 14, background: '#1A5276', borderRadius: 2, display: 'inline-block' }} />
        <span>{children}</span>
      </div>
      {right}
    </div>
  );
}
function Barre({ pct, libelle }: { pct: number; libelle?: string }) {
  return (
    <div>
      <div style={{ background: '#E2E8F0', borderRadius: 999, height: 6, overflow: 'hidden', minWidth: 80 }}>
        <div style={{ width: `${Math.min(100, pct)}%`, height: '100%', background: '#15803D', borderRadius: 999, transition: 'width 0.3s ease' }} />
      </div>
      <div style={{ fontSize: 10, color: '#64748B', marginTop: 3, fontVariantNumeric: 'tabular-nums' }}>{libelle ?? `${pct}%`}</div>
    </div>
  );
}
function Synth({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.85)', fontWeight: 500 }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 700, color: '#fff', fontVariantNumeric: 'tabular-nums' }}>{value}</div>
    </div>
  );
}
function Vide() {
  return <div style={S.vide}>Aucun projet ne correspond aux filtres sélectionnés.</div>;
}
function LienBouton({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return <button style={S.lien} onClick={onClick}>{children}</button>;
}
function ChartCard({ titre, large, span, children }: { titre: string; large?: boolean; span?: 2 | 3; children: React.ReactNode }) {
  const cls = span === 3 ? ' chart-span3' : span === 2 ? ' chart-span2' : '';
  return (
    <div className={`chart-card${cls}`} style={{ ...S.chartCard, gridColumn: large ? '1 / -1' : undefined }}>
      <div style={S.chartTitle}>{titre}</div>
      <div style={{ height: span ? 340 : 240 }}>{children}</div>
    </div>
  );
}
function Kpi({ label, value, color, bg, sous, onClick }: { label: string; value: string | number; color: string; bg?: string; sous?: string; onClick?: () => void }) {
  return (
    <div
      onClick={onClick}
      className={onClick ? 'interactive-card' : ''}
      style={{
        background: bg ?? '#FFFFFF',
        borderRadius: 10,
        padding: '0.85rem 1rem',
        border: '1px solid #E2E8F0',
        borderLeft: `4px solid ${color}`,
        cursor: onClick ? 'pointer' : 'default',
        boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
      }}
    >
      <div style={{ fontSize: 11, color: '#64748B', fontWeight: 600, marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.3px' }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 700, color: '#0F172A', fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      {sous && <div style={{ fontSize: 11, color: '#64748B', marginTop: 3 }}>{sous}</div>}
    </div>
  );
}

const optBar: ChartOptions<'bar'> = { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } } }, scales: { y: { beginAtZero: true } } };
const optBarH: ChartOptions<'bar'> = { indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true, ticks: { precision: 0 } } } };
const optBarHpct: ChartOptions<'bar'> = { indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true, max: 100, ticks: { callback: (v) => `${v}%` } } } };
const optDoughnut: ChartOptions<'doughnut'> = { responsive: true, maintainAspectRatio: false, cutout: '58%', plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } } } };

const S: Record<string, React.CSSProperties> = {
  roleBar: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
    padding: '0.65rem 1rem', background: '#FFFFFF', border: '1px solid #E2E8F0',
    borderRadius: 10, marginBottom: '0.85rem', boxShadow: '0 1px 2px rgba(0,0,0,0.02)',
  },
  error: { padding: '10px 14px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', borderRadius: 8, fontSize: 13, marginBottom: '.75rem' },
  zoneRouge: { background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 10, padding: '12px 16px', marginBottom: '.85rem' },
  tacheBtn: { fontSize: 11, fontWeight: 600, background: '#DC2626', color: '#fff', border: 'none', borderRadius: 6, padding: '4px 10px', cursor: 'pointer', whiteSpace: 'nowrap' },
  filtres: {
    display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end',
    background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 10,
    padding: '12px 14px', marginBottom: '0.75rem', boxShadow: '0 1px 2px rgba(0,0,0,0.02)',
  },
  flabel: { display: 'block', fontSize: 11, color: '#64748B', marginBottom: 4, fontWeight: 600 },
  input: { padding: '7px 10px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', fontSize: 12, fontFamily: 'inherit', width: '100%' },
  bandeau: {
    display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center',
    background: '#F0F9FF', border: '1px solid #BAE6FD', borderRadius: 8,
    padding: '8px 12px', marginBottom: '0.85rem', fontSize: 12, color: '#0369A1',
  },
  tag: {
    fontSize: 11, fontWeight: 600, background: '#FFFFFF', border: '1px solid #7DD3FC',
    color: '#0369A1', borderRadius: 16, padding: '3px 10px', cursor: 'pointer',
  },
  resetAll: {
    fontSize: 11, fontWeight: 600, background: '#0284C7', border: 'none',
    color: '#FFFFFF', borderRadius: 16, padding: '4px 12px', cursor: 'pointer', marginLeft: 'auto',
  },
  sectionTitre: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
    fontSize: 13, fontWeight: 700, color: '#0F172A', margin: '18px 0 10px',
    paddingBottom: 6, borderBottom: '1px solid #E2E8F0',
  },
  sousTitre: { fontSize: 12, fontWeight: 600, color: '#475569', margin: '10px 0 6px' },
  kpiGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 10, marginBottom: '.75rem' },
  synthese: {
    display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))', gap: 14,
    background: 'linear-gradient(135deg,#1A5276 0%,#1E8449 100%)', borderRadius: 12,
    padding: '1.25rem 1.5rem', marginBottom: '.75rem', boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
  },
  chartCard: { background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 10, padding: '1rem 1.25rem', boxShadow: '0 1px 3px rgba(0,0,0,0.02)' },
  chartTitle: { fontSize: 12, fontWeight: 600, color: '#334155', marginBottom: 10 },
  card: { background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 10, padding: '.85rem 1.1rem', boxShadow: '0 1px 3px rgba(0,0,0,0.02)' },
  table: {
    width: '100%', borderCollapse: 'collapse', fontSize: 12, background: '#FFFFFF',
    border: '1px solid #E2E8F0', borderRadius: 8, overflow: 'hidden', marginBottom: '.75rem',
    boxShadow: '0 1px 2px rgba(0,0,0,0.02)',
  },
  th: {
    padding: '10px 12px', textAlign: 'left', fontWeight: 600, color: '#475569',
    borderBottom: '1px solid #E2E8F0', background: '#F8FAFC', fontSize: 11,
    textTransform: 'uppercase', letterSpacing: '0.3px',
  },
  td: { padding: '10px 12px', borderBottom: '1px solid #F1F5F9', verticalAlign: 'middle', color: '#0F172A' },
  miniBadge: { fontSize: 10, padding: '2px 8px', borderRadius: 6, fontWeight: 600, background: '#F1F5F9', color: '#475569', whiteSpace: 'nowrap' },
  cartes: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(230px,1fr))', gap: 12, marginBottom: '.75rem' },
  carte: { background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 10, padding: '1.1rem', boxShadow: '0 1px 3px rgba(0,0,0,0.02)' },
  echeance: { background: '#FEF3C7', border: '1px solid #FDE68A', borderRadius: 10, padding: '12px 16px', fontSize: 13, color: '#92400E' },
  auditLigne: { fontSize: 12, padding: '8px 0', borderBottom: '1px solid #F1F5F9' },
  raccourci: {
    fontSize: 12, fontWeight: 600, background: '#1A5276', color: '#fff',
    border: '1px solid #1A5276', borderRadius: 8, padding: '8px 14px', cursor: 'pointer',
  },
  lien: { fontSize: 11, background: 'transparent', border: 'none', color: '#0369A1', cursor: 'pointer', fontWeight: 600, textDecoration: 'underline' },
  exportBtn: {
    fontSize: 11, fontWeight: 600, background: '#FFFFFF', border: '1px solid #CBD5E1',
    color: '#0F172A', borderRadius: 6, padding: '5px 12px', cursor: 'pointer',
  },
  vide: { padding: '2.5rem', textAlign: 'center', color: '#94a3b8', background: '#FFFFFF', border: '1px dashed #CBD5E1', borderRadius: 10 },
};
