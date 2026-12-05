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
import {
  projetsApi, type Dataset, type DatasetInstantane, type DatasetProjet, type EtatSuivi, type LigneFinancement,
  type ProvincePart,
} from '../api/projets';
import { suiviApi } from '../api/suivi';
import { nnoApi, reddApi, LIBELLE_STATUT_REDD, type SyntheseRedd } from '../api/nno';
import type { KpiNno } from '../api/projets';
import { adminApi, type AdminStats } from '../api/admin';
import { useAuth } from '../auth/AuthContext';
import { ROLE_LABELS, type Role } from '../auth/types';
import { StatutBadge } from '../components/WorkflowSteps';
import { Jauge, tauxDecaissement } from '../components/Jauge';
import { formatMontant, formatNombre } from '../lib/format';
import { estEnRetard } from '../lib/dateFin';

ChartJS.register(CategoryScale, LinearScale, BarElement, ArcElement, Tooltip, Legend);

// =============================================================================
// Tableau de bord — Feuille de route BIS §7.4, §7.5, §10.
//  • Filtre par semestre (S1 = 01/01–30/06, S2 = 01/07–31/12) en remplacement du trimestre.
//  • Semestre clos : valeurs FIGÉES à l'arrêté (instantanés) ; semestre en cours ou
//    aucun filtre : dernières valeurs VALIDÉES des projets actifs.
//  • Les KPI ne comptent que les projets intégrés au registre (Actif).
// =============================================================================

const PALETTE = ['#1A5276', '#1E8449', '#D4AC0D', '#2471A3', '#5D6D7E', '#922B21', '#6C3483', '#0E6655'];
const enM = (v: number) => Math.round((v / 1_000_000) * 10) / 10;
const ordS = (annee: number, semestre: number) => annee * 10 + semestre;
const AUJOURDHUI = new Date();
const SEM_COURANT = { annee: AUJOURDHUI.getFullYear(), semestre: AUJOURDHUI.getMonth() < 6 ? 1 : 2 };
const libS = (annee: number, semestre: number) => `S${semestre} ${annee}`;
const dateArrete = (annee: number, semestre: number) => (semestre === 1 ? `30/06/${annee}` : `31/12/${annee}`);

const PIPELINE_LABEL: Record<string, string> = {
  actif_finance: 'Actif (financé)',
  amont_non_finance: 'Amont (non financé)',
};
const ETATS: EtatSuivi[] = ['a_jour', 'a_actualiser', 'dormant'];
const ETAT_LABEL: Record<EtatSuivi, string> = { a_jour: 'À jour', a_actualiser: 'À actualiser', dormant: 'Dormant' };
const ETAT_COULEUR: Record<EtatSuivi, string> = { a_jour: '#1E8449', a_actualiser: '#D4AC0D', dormant: '#922B21' };

// État global des filtres.
interface Filtres {
  annee: number | null;
  semestre: 1 | 2 | null;
  bailleur: string | null;
  secteur: number | null;
  province: string | null;
  pipeline: string | null;
  recherche: string;
}
const FILTRES_VIDES: Filtres = {
  annee: null, semestre: null, bailleur: null, secteur: null, province: null, pipeline: null, recherche: '',
};

// Cofinancement et multi-provinces (lot B).
//  • Part : montants d'un bailleur dans le projet.
//  • Prov : province couverte et sa part (0–1) ; « National » forme une catégorie à part.
// Un filtre bailleur ne retient que la part de ce bailleur ; un filtre province pondère
// les montants par la part de la province. Les indicateurs physiques (CO2, superficie,
// bénéficiaires) ne sont pas répartis : ils restent ceux du projet.
interface Part { id: number; code: string; engage: number; approuve: number; decaisse: number }
interface Prov { nom: string; part: number }
const NATIONAL = 'National';
const CODES_GCF = ['GCF'];

function partsDe(lignes: LigneFinancement[] | null | undefined, codes: Map<number, string>): Part[] {
  return (lignes ?? []).map((l) => ({
    id: l.bailleur_id,
    code: l.bailleur_code ?? codes.get(l.bailleur_id) ?? '?',
    engage: Number(l.montant_engage), approuve: Number(l.montant_approuve), decaisse: Number(l.montant_decaisse),
  }));
}
function provsDe(national: boolean, provinces: ProvincePart[] | null | undefined, noms: Map<number, string>): Prov[] {
  if (national) return [{ nom: NATIONAL, part: 1 }];
  return (provinces ?? []).map((x) => ({ nom: x.province ?? noms.get(x.localisation_id) ?? '?', part: Number(x.part_pct) / 100 }));
}
// Attributs courants d'un projet (filtres, listes de choix).
const provincesProjet = (p: DatasetProjet) => (p.est_national ? [NATIONAL] : (p.localisations?.provinces ?? []).map((x) => x.province ?? '').filter(Boolean));
const bailleursProjet = (p: DatasetProjet) => (p.financements ?? []).map((l) => l.bailleur_code ?? '').filter(Boolean);
const texteBailleurs = (p: DatasetProjet) => bailleursProjet(p).join(', ') || '—';
const texteProvinces = (p: DatasetProjet) => (p.est_national
  ? NATIONAL
  : (p.localisations?.provinces ?? []).map((x) => (p.localisations.provinces.length > 1 ? `${x.province} (${Number(x.part_pct)} %)` : x.province)).join(', ') || '—');
const estFvcProjet = (p: DatasetProjet) => p.est_fvc || bailleursProjet(p).some((c) => CODES_GCF.includes(c));

// Ligne de calcul : un projet et ses valeurs pour la période retenue.
interface Ligne {
  p: DatasetProjet;
  fin: Part[];   // parts par bailleur retenues (toutes, ou celle du bailleur filtré)
  prov: Prov[];  // provinces couvertes à la période
  poids: number; // pondération province (1 sans filtre province)
  engage: number;
  approuve: number;
  decaisse: number;
  avancement: number;
  co2: number;
  superficie: number;
  beneficiaires: number;
  etat: EtatSuivi | null;
}

// Semestre de référence : celui choisi, ou S2 (sinon S1) de l'année choisie.
function semestreCible(f: Filtres, data: Dataset): { annee: number; semestre: number } | null {
  if (!f.annee) return null;
  if (f.semestre) return { annee: f.annee, semestre: f.semestre };
  const dispo = new Set(data.instantanes.filter((i) => i.annee === f.annee).map((i) => i.semestre));
  if (dispo.has(2)) return { annee: f.annee, semestre: 2 };
  if (dispo.has(1) && !(f.annee === SEM_COURANT.annee && SEM_COURANT.semestre === 2)) return { annee: f.annee, semestre: 1 };
  return null; // année en cours sans arrêté pertinent → valeurs courantes
}

// Calcul RÉACTIF des KPI sur le périmètre filtré.
// bailleurId : profil Bailleur — seule sa propre part est comptée.
function calculerKPIs(data: Dataset, f: Filtres, bailleurId: number | null) {
  const filtreProjet = (p: DatasetProjet) => {
    if (f.secteur && p.secteur_id !== f.secteur) return false;
    if (f.pipeline && p.pipeline !== f.pipeline) return false;
    if (f.recherche && !p.nom.toLowerCase().includes(f.recherche.toLowerCase())) return false;
    return true;
  };
  const cible = semestreCible(f, data);
  const instCible = cible ? data.instantanes.filter((i) => i.annee === cible.annee && i.semestre === cible.semestre) : [];
  // Semestre clos ET arrêté disponible → valeurs figées ; sinon valeurs courantes validées.
  const fige = instCible.length > 0;
  const parId = new Map(data.projets.map((p) => [p.id, p]));
  // Libellés des bailleurs et provinces (les instantanés ne stockent parfois que les identifiants).
  const codes = new Map(data.projets.flatMap((p) => (p.financements ?? []).map((l) => [l.bailleur_id, l.bailleur_code ?? ''] as const)));
  const noms = new Map(data.projets.flatMap((p) => (p.localisations?.provinces ?? []).map((x) => [x.localisation_id, x.province ?? ''] as const)));
  const retenue = (x: Part) => (f.bailleur ? x.code === f.bailleur : bailleurId ? x.id === bailleurId : true);

  // Construit la ligne d'un projet à partir de ses parts et provinces (courantes ou figées) ;
  // null si le projet sort du périmètre bailleur / province.
  const construire = (
    p: DatasetProjet, parts: Part[], prov: Prov[], v: Omit<Ligne, 'p' | 'fin' | 'prov' | 'poids' | 'engage' | 'approuve' | 'decaisse'>,
    totaux: { engage: number; approuve: number; decaisse: number },
  ): Ligne | null => {
    const fin = parts.filter(retenue);
    if ((f.bailleur || bailleurId) && !fin.length) return null;
    const poids = f.province ? (prov.find((x) => x.nom === f.province)?.part ?? 0) : 1;
    if (f.province && poids <= 0) return null;
    const sommePart = (k: 'engage' | 'approuve' | 'decaisse') =>
      ((f.bailleur || bailleurId) ? fin.reduce((t, x) => t + x[k], 0) : totaux[k]) * poids;
    return { p, fin, prov, poids, engage: sommePart('engage'), approuve: sommePart('approuve'), decaisse: sommePart('decaisse'), ...v };
  };

  // Ligne d'un instantané figé (parts et provinces de l'arrêté) ; null hors périmètre.
  // Sert aussi à l'évolution aux arrêtés et à la variation du décaissé.
  const ligneInstantane = (i: DatasetInstantane): Ligne | null => {
    const p = parId.get(i.projet_id);
    if (!p || !filtreProjet(p)) return null;
    return construire(p, partsDe(i.financements, codes), provsDe(i.est_national, i.localisations, noms), {
      avancement: Number(i.avancement_pct), co2: Number(i.co2_evite_tco2), superficie: Number(i.superficie_ha),
      beneficiaires: Number(i.beneficiaires_directs), etat: i.etat,
    }, { engage: Number(i.montant_engage), approuve: Number(i.montant_approuve), decaisse: Number(i.montant_decaisse) });
  };

  let lignes: Ligne[];
  if (fige) {
    lignes = instCible.map(ligneInstantane).filter((l): l is Ligne => !!l);
  } else {
    lignes = data.projets
      .filter((p) => p.statut_registre === 'Actif' && filtreProjet(p))
      .map((p) => construire(p, partsDe(p.financements, codes), provsDe(p.est_national, p.localisations?.provinces, noms), {
        avancement: Number(p.avancement_pct), co2: Number(p.co2_evite_tco2), superficie: Number(p.superficie_ha),
        beneficiaires: Number(p.beneficiaires_directs), etat: p.etat_suivi,
      }, { engage: Number(p.montant_engage), approuve: Number(p.montant_approuve), decaisse: Number(p.montant_decaisse) }))
      .filter((l): l is Ligne => !!l);
  }
  const ids = new Set(lignes.map((l) => l.p.id));
  const somme = (k: 'engage' | 'approuve' | 'decaisse' | 'co2' | 'superficie' | 'beneficiaires') => lignes.reduce((s, l) => s + l[k], 0);
  const totalEngage = somme('engage');
  const totalApprouve = somme('approuve');
  const totalDecaisse = somme('decaisse');

  // Actualisations (mises à jour validées) de la période de suivi.
  const semSuivi = cible ?? (f.annee ? null : SEM_COURANT);
  const actualisations = data.actualisations.filter((a) =>
    ids.has(a.projet_id)
    && (semSuivi ? a.annee === semSuivi.annee && a.semestre === semSuivi.semestre : a.annee === f.annee));
  const projetsActualises = new Set(actualisations.map((a) => a.projet_id)).size;
  const parEtat = Object.fromEntries(ETATS.map((e) => [e, lignes.filter((l) => (l.etat ?? 'a_jour') === e).length])) as Record<EtatSuivi, number>;

  return {
    lignes,
    ligneInstantane,
    ids,
    fige,
    cible,
    periode: fige && cible
      ? `Valeurs figées à l'arrêté du ${dateArrete(cible.annee, cible.semestre)}`
      : 'Dernières valeurs validées (projets actifs)',
    semSuivi,
    nbProjets: lignes.length,
    nbActifs: lignes.filter((l) => l.p.pipeline === 'actif_finance').length,
    nbAmont: lignes.filter((l) => l.p.pipeline === 'amont_non_finance').length,
    nbFvc: lignes.filter((l) => l.p.est_fvc || l.fin.some((x) => CODES_GCF.includes(x.code)) || estFvcProjet(l.p)).length,
    nbRedd: lignes.filter((l) => l.p.est_redd).length,
    totalEngage,
    totalApprouve,
    totalDecaisse,
    taux: totalApprouve > 0 ? Math.round((totalDecaisse / totalApprouve) * 100) : 0,
    co2: somme('co2'),
    superficie: somme('superficie'),
    beneficiaires: somme('beneficiaires'),
    nbActualisations: actualisations.length,
    projetsActualises,
    pctActualises: lignes.length ? Math.round((projetsActualises / lignes.length) * 100) : 0,
    parEtat,
  };
}
type KPIs = ReturnType<typeof calculerKPIs>;

// KPI GCF (§10) : notes conceptuelles, NNO délivrées / en attente, entités candidates.
function calculerFvc(data: Dataset) {
  const estFvc = estFvcProjet;
  const nno = data.projets.filter((p) => p.nno_requise && !(p.statut_registre === 'Brouillon' && !p.soumis));
  return {
    notesConceptuelles: data.projets.filter((p) => p.statut_registre === 'Actif' && estFvc(p) && p.statut_projet === 'Concept note').length,
    nnoDelivrees: nno.filter((p) => p.nno_validee).length,
    nnoEnAttente: nno.filter((p) => !p.nno_validee).length,
    candidates: data.entites.candidates,
    accreditees: data.entites.accreditees,
  };
}

// Évolution semestre par semestre (instantanés figés), pour la comparaison S1 / S2.
// Les montants suivent les règles du périmètre (part du bailleur, pondération province).
function evolutionSemestres(data: Dataset, ligneInstantane: (i: DatasetInstantane) => Ligne | null) {
  const cles = [...new Set(data.instantanes.map((i) => ordS(i.annee, i.semestre)))].sort();
  return cles.map((o) => {
    const annee = Math.floor(o / 10);
    const semestre = o % 10;
    const inst = data.instantanes.filter((i) => i.annee === annee && i.semestre === semestre)
      .map((i) => ({ i, l: ligneInstantane(i) }))
      .filter((x): x is { i: DatasetInstantane; l: Ligne } => !!x.l);
    return {
      label: libS(annee, semestre),
      approuve: inst.reduce((s, x) => s + x.l.approuve, 0),
      decaisse: inst.reduce((s, x) => s + x.l.decaisse, 0),
      majValidees: inst.reduce((s, x) => s + x.i.nb_maj_validees, 0),
      etats: Object.fromEntries(ETATS.map((e) => [e, inst.filter((x) => x.i.etat === e).length])) as Record<EtatSuivi, number>,
      nb: inst.length,
    };
  });
}

export function DashboardPage() {
  const { user, can } = useAuth();
  const nav = useNavigate();
  const [data, setData] = useState<Dataset | null>(null);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [taches, setTaches] = useState<{ projets: number; rejetes: number; maj: number; majRejetees: number } | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [f, setF] = useState<Filtres>(FILTRES_VIDES);
  const [kpiNno, setKpiNno] = useState<KpiNno | null>(null);
  const [redd, setRedd] = useState<SyntheseRedd | null>(null);
  const [complementsNno, setComplementsNno] = useState(0);

  useEffect(() => {
    projetsApi.dataset().then(setData).catch(() => setErreur('Impossible de charger les données (API démarrée ?).'));
    if (can('admin:dashboard')) adminApi.stats().then(setStats).catch(() => {});
    // Lot C : délais NNO (lecture globale), compléments attendus de l'entité, REDD+.
    if (can('registre:read:all')) projetsApi.kpiNno().then(setKpiNno).catch(() => {});
    if (can('nno:request') && !can('nno:manage')) {
      nnoApi.liste().then((l) => setComplementsNno(l.filter((d) => d.statut === 'complement_demande').length)).catch(() => {});
    }
    reddApi.synthese().then(setRedd).catch(() => {});
    // Ce qui attend l'utilisateur (validation, brouillons, rejets).
    Promise.all([projetsApi.aTraiter(), suiviApi.aTraiter()])
      .then(([p, m]) => setTaches({
        projets: p.filter((x) => !x.motif_rejet || x.soumis).length,
        rejetes: p.filter((x) => x.motif_rejet && !x.soumis).length,
        maj: m.filter((x) => x.statut !== 'rejetee').length,
        majRejetees: m.filter((x) => x.statut === 'rejetee').length,
      }))
      .catch(() => {});
  }, [can]);

  const bailleurId = user?.role === 'bailleur' ? (user.bailleur_id ?? null) : null;
  const k = useMemo(() => (data ? calculerKPIs(data, f, bailleurId) : null), [data, f, bailleurId]);
  if (!user) return null;

  const role = user.role as Role;
  const membreEntite = role === 'declarant' || role === 'validateur';
  const secteurs = data
    ? [...new Map(data.projets.map((p) => [p.secteur_id, p.secteur])).entries()].map(([id, nom]) => ({ id, nom }))
    : [];
  const set = <K extends keyof Filtres>(key: K, val: Filtres[K]) => setF((p) => ({ ...p, [key]: val }));
  const tags = construireTags(f, secteurs);
  const ctx: Ctx = { data: data!, k: k!, f, set, secteurs, nav };

  return (
    <>
      <div style={S.roleBar}>
        <strong style={{ color: '#1A5276' }}>{ROLE_LABELS[role] ?? role}</strong>
        <span style={{ color: '#888', fontSize: 12 }}>{user.description}</span>
      </div>
      {erreur && <div style={S.error}>{erreur}</div>}

      {data && k && (
        <>
          <Taches role={role} taches={taches} stats={stats} data={data} nav={nav} nno={kpiNno} complementsNno={complementsNno} />

          <FiltresBar ctx={ctx} masquerBailleur={role === 'bailleur'} />
          {tags.length > 0 && (
            <div style={S.bandeau}>
              <span>🔍 Filtres actifs :</span>
              {tags.map((t) => (
                <button key={t.key} style={S.tag} onClick={() => set(t.key, t.reset as never)}>{t.label} ✕</button>
              ))}
              <button style={S.resetAll} onClick={() => setF(FILTRES_VIDES)}>Réinitialiser ×</button>
            </div>
          )}
          <div style={{ fontSize: 11, color: k.fige ? '#6C3483' : '#64748B', marginBottom: 8, fontWeight: 600 }}>
            {k.fige ? '🔒 ' : ''}{k.periode}
          </div>

          <SectionTitre>Financement (USD)</SectionTitre>
          <div style={S.kpiGrid}>
            <Kpi label="Total mobilisé (engagé)" value={formatMontant(k.totalEngage, true)} color="#1A5276" bg="#EBF5FB" />
            <Kpi label="Approuvé" value={formatMontant(k.totalApprouve, true)} color="#1E8449" bg="#EAFAF1" />
            <Kpi label="Décaissé (cumul)" value={formatMontant(k.totalDecaisse, true)} color="#0E6655" bg="#E8F8F5" sous={variationDecaisse(ctx)} />
            <Kpi label="Taux de décaissement" value={`${k.taux}%`} color="#B9770E" bg="#FEF9E7" sous="décaissé / approuvé" />
          </div>

          <SectionTitre>Projets et résultats (cliquer pour filtrer)</SectionTitre>
          <div style={S.kpiGrid}>
            <Kpi label="Projets actifs au registre" value={k.nbProjets} color="#1E8449" bg="#EAFAF1" />
            <Kpi label="Pipeline financé" value={k.nbActifs} color="#1A5276" bg="#EBF5FB" onClick={() => set('pipeline', 'actif_finance')} />
            <Kpi label="Pipeline non financé" value={k.nbAmont} color="#B9770E" bg="#FEF9E7" onClick={() => set('pipeline', 'amont_non_finance')} />
            <Kpi label="Projets GCF" value={k.nbFvc} color="#6C3483" bg="#F4ECF7" onClick={role === 'bailleur' ? undefined : () => set('bailleur', 'GCF')} />
            <Kpi label="Initiatives REDD+" value={k.nbRedd} color="#922B21" bg="#FDEDEC" />
            <Kpi label="CO₂ évité (tCO₂e)" value={formatNombre(k.co2)} color="#0E6655" />
            <Kpi label="Bénéficiaires directs" value={formatNombre(k.beneficiaires)} color="#2471A3" />
          </div>

          {can('registre:read:all') && <BlocFvc data={data} nno={kpiNno} nav={nav} />}

          {redd && <BlocRedd redd={redd} />}

          <BlocSuivi ctx={ctx} />

          {membreEntite && <MesProjets ctx={ctx} institutionId={user.institution_id ?? null} />}

          <SectionTitre right={<ExportBoutons ctx={ctx} />}>Graphiques</SectionTitre>
          {k.nbProjets === 0
            ? <Vide />
            : <Graphiques ctx={ctx} charts={role === 'bailleur' ? ['semestres', 'etats', 'secteur', 'type', 'province'] : ['semestres', 'etats', 'secteur', 'bailleur', 'type', 'province']} />}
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
  secteurs: { id: number; nom: string }[];
  nav: ReturnType<typeof useNavigate>;
}

// =====================================================================
// Tâches en attente (selon le profil)
// =====================================================================
function Taches({ role, taches, stats, data, nav, nno, complementsNno }: {
  role: Role; taches: { projets: number; rejetes: number; maj: number; majRejetees: number } | null;
  stats: AdminStats | null; data: Dataset; nav: ReturnType<typeof useNavigate>;
  nno: KpiNno | null; complementsNno: number;
}) {
  const enRetard = data.projets.filter((p) => p.statut_registre === 'Actif' && estEnRetard(p.date_fin_prevue, p.statut_projet, p.prolonge));
  const dormants = data.projets.filter((p) => p.statut_registre === 'Actif' && p.etat_suivi === 'dormant');
  const lignes: React.ReactNode[] = [];
  if (taches?.projets) lignes.push(<Tache key="p" label={`${taches.projets} projet(s) attendent votre action`} action="Voir →" onClick={() => nav('/registre')} />);
  if (taches?.rejetes) lignes.push(<Tache key="r" label={`${taches.rejetes} projet(s) rejeté(s) à corriger`} action="Voir →" onClick={() => nav('/registre')} />);
  if (taches?.maj) lignes.push(<Tache key="m" label={`${taches.maj} mise(s) à jour à traiter`} action="Ouvrir →" onClick={() => nav('/suivi')} />);
  if (taches?.majRejetees) lignes.push(<Tache key="mr" label={`${taches.majRejetees} mise(s) à jour rejetée(s) à corriger`} action="Ouvrir →" onClick={() => nav('/suivi')} />);
  if (role !== 'bailleur' && dormants.length) lignes.push(<Tache key="d" label={`${dormants.length} projet(s) dormant(s) (2 semestres sans mise à jour validée)`} action="Voir →" onClick={() => nav('/registre')} />);
  if (role !== 'bailleur' && enRetard.length) lignes.push(<Tache key="t" label={`${enRetard.length} projet(s) en retard (date de fin dépassée)`} action="Voir →" onClick={() => nav('/registre')} />);
  if (stats?.entites_sans_membre) lignes.push(<Tache key="e" label={`${stats.entites_sans_membre} entité(s) sans déclarant ni validateur actif`} action="Gérer →" onClick={() => nav('/admin')} />);
  if (nno?.demandes_a_instruire && role === 'dso') {
    lignes.push(<Tache key="n" action="Instruire →" onClick={() => nav('/nno')}
      label={`${nno.demandes_a_instruire} demande(s) de NNO à instruire${nno.demandes_en_retard ? ` — dont ${nno.demandes_en_retard} en retard` : ''}`} />);
  }
  if (complementsNno) lignes.push(<Tache key="nc" label={`${complementsNno} demande(s) de NNO à compléter (complément demandé par le DSO)`} action="Compléter →" onClick={() => nav('/nno')} />);
  if (lignes.length === 0) return null;
  return <ZoneRouge titre="À traiter">{lignes}</ZoneRouge>;
}

// =====================================================================
// KPI GCF (lecture globale)
// =====================================================================
function BlocFvc({ data, nno, nav }: { data: Dataset; nno: KpiNno | null; nav: ReturnType<typeof useNavigate> }) {
  const v = calculerFvc(data);
  return (
    <>
      <SectionTitre>Fonds Vert pour le Climat (GCF) et NNO</SectionTitre>
      <div style={S.kpiGrid}>
        <Kpi label="Notes conceptuelles GCF" value={v.notesConceptuelles} color="#6C3483" bg="#F4ECF7" />
        <Kpi label="NNO délivrées" value={v.nnoDelivrees} color="#1E8449" bg="#EAFAF1" />
        <Kpi label="NNO en attente" value={v.nnoEnAttente} color="#B9770E" bg="#FEF9E7"
          sous={nno?.nno_sans_demande ? `dont ${nno.nno_sans_demande} sans demande déposée` : undefined} />
        <Kpi label="Entités candidates à l'accréditation" value={v.candidates} color="#2471A3" bg="#EBF5FB" sous={`${v.accreditees} accréditée(s)`} />
      </div>
      {nno && (
        <div style={S.kpiGrid}>
          <Kpi label="Demandes de NNO à instruire" value={nno.demandes_a_instruire} color="#1A5276" bg="#EBF5FB" onClick={() => nav('/nno')} />
          <Kpi label="Compléments attendus des entités" value={nno.demandes_complement} color="#9A3412" bg="#FFF7ED" onClick={() => nav('/nno')} />
          <Kpi label="Demandes en retard" value={nno.demandes_en_retard} color="#991B1B" bg={nno.demandes_en_retard ? '#FEF2F2' : undefined}
            sous="échéance d’instruction dépassée" onClick={() => nav('/nno')} />
          <Kpi label="Délai moyen d’instruction" value={nno.delai_moyen_instruction_jours === null ? '—' : `${nno.delai_moyen_instruction_jours} j`}
            color="#0F172A" sous="du dépôt à la décision" />
        </div>
      )}
    </>
  );
}

// =====================================================================
// REDD+ (lot C) : avancement des 4 éléments et paiements basés sur les résultats
// =====================================================================
function BlocRedd({ redd }: { redd: SyntheseRedd }) {
  return (
    <>
      <SectionTitre>REDD+ — préparation et paiements aux résultats</SectionTitre>
      <div style={S.kpiGrid}>
        {redd.elements.map((el) => (
          <div key={el.id} style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 10, padding: '12px 14px' }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#0F172A', minHeight: 32 }}>{el.libelle}</div>
            <div style={{ fontSize: 11, color: '#64748B', margin: '4px 0 6px' }}>{LIBELLE_STATUT_REDD[el.statut]}</div>
            <Barre pct={Math.round(el.avancement_pct)} />
          </div>
        ))}
      </div>
      <div style={S.kpiGrid}>
        <Kpi label="Réductions rémunérées (tCO₂)" value={formatNombre(redd.totaux.tco2)} color="#0E6655" bg="#E8F8F5" />
        <Kpi label="Paiements aux résultats (USD)" value={formatMontant(redd.totaux.montant_usd, true)} color="#1E8449" bg="#EAFAF1"
          sous={`${redd.totaux.nb} paiement(s)`} />
        <Kpi label="Prix moyen (USD / tCO₂)" value={redd.totaux.tco2 ? (redd.totaux.montant_usd / redd.totaux.tco2).toLocaleString('fr-FR', { maximumFractionDigits: 2 }) : '—'}
          color="#0F172A" />
      </div>
    </>
  );
}

// =====================================================================
// Indicateurs de suivi (§7.5) et projets dormants
// =====================================================================
function BlocSuivi({ ctx }: { ctx: Ctx }) {
  const { k, nav } = ctx;
  const libSem = k.semSuivi ? libS(k.semSuivi.annee, k.semSuivi.semestre) : `année ${ctx.f.annee}`;
  const dormants = k.lignes.filter((l) => l.etat === 'dormant');
  return (
    <>
      <SectionTitre>Suivi des projets · {libSem}</SectionTitre>
      <div style={S.kpiGrid}>
        <Kpi label="Mises à jour validées" value={k.nbActualisations} color="#1A5276" sous={`${k.projetsActualises} projet(s) actualisé(s)`} />
        <Kpi label="Projets actualisés" value={`${k.pctActualises}%`} color="#1E8449" sous="des projets du périmètre" />
        {ETATS.map((e) => (
          <Kpi key={e} label={ETAT_LABEL[e]} value={k.parEtat[e]} color={ETAT_COULEUR[e]} />
        ))}
      </div>
      {dormants.length > 0 && (
        <table style={S.table}>
          <thead><tr>{['Projet dormant', 'Secteur', 'Bailleur', 'Avancement'].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
          <tbody>
            {dormants.map((l) => (
              <tr key={l.p.id} style={{ cursor: 'pointer' }} onClick={() => nav(`/projets/${l.p.id}`)}>
                <td style={S.td}><strong>{l.p.code_projet}</strong> — {l.p.nom}</td>
                <td style={S.td}>{l.p.secteur}</td>
                <td style={S.td}>{texteBailleurs(l.p)}</td>
                <td style={S.td}><Barre pct={Math.round(l.avancement)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

// =====================================================================
// Membres d'entité : mes projets (circuit et suivi)
// =====================================================================
// Les projets lus via l'option « lecture sectorielle » (autres entités) en sont exclus.
function MesProjets({ ctx, institutionId }: { ctx: Ctx; institutionId: string | null }) {
  const { data, nav } = ctx;
  const projets = data.projets
    .filter((p) => p.institution_id === institutionId)
    .sort((a, b) => a.code_projet.localeCompare(b.code_projet));
  return (
    <>
      <SectionTitre right={<Raccourcis nav={nav} />}>Projets de mon entité</SectionTitre>
      <table style={S.table}>
        <thead><tr>{['Projet', 'Statut', 'Suivi', 'Décaissement', 'Avancement'].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
        <tbody>
          {projets.map((p) => (
            <tr key={p.id} style={{ cursor: 'pointer' }} onClick={() => nav(`/projets/${p.id}`)}>
              <td style={S.td}><strong>{p.code_projet}</strong> — {p.nom}</td>
              <td style={S.td}>
                {p.statut_registre === 'Brouillon' && p.soumis
                  ? <StatutBadge statut="soumis_entite" libelle="Soumis à l'entité" />
                  : <StatutBadge statut={p.statut_registre} />}
              </td>
              <td style={S.td}>{p.statut_registre === 'Actif' && p.etat_suivi ? <StatutBadge statut={p.etat_suivi} /> : '—'}</td>
              <td style={S.td}><Jauge pct={tauxDecaissement(p.montant_decaisse, p.montant_approuve)} /></td>
              <td style={S.td}><Barre pct={Math.round(Number(p.avancement_pct))} /></td>
            </tr>
          ))}
          {projets.length === 0 && <tr><td style={S.td} colSpan={5}>Aucun projet pour votre entité.</td></tr>}
        </tbody>
      </table>
    </>
  );
}

// =====================================================================
// Graphiques réactifs (partagés) — données issues du périmètre RBAC
// =====================================================================
type ChartKey = 'semestres' | 'etats' | 'secteur' | 'bailleur' | 'type' | 'province';

function Graphiques({ ctx, charts }: { ctx: Ctx; charts: ChartKey[] }) {
  const { k, data } = ctx;
  const suffixe = resumePerimetre(ctx);
  const projets = k.lignes.map((l) => l.p);
  const parSecteur = regroupe(projets, (p) => p.secteur, () => 1);
  const secteurCouleur = new Map(projets.map((p) => [p.secteur, p.secteur_couleur]));
  // Engagé par bailleur : chaque part compte pour son bailleur (pondérée par la province filtrée).
  const parBailleur = regroupe(k.lignes.flatMap((l) => l.fin.map((x) => ({ x, poids: l.poids }))),
    ({ x }) => x.code, ({ x, poids }) => x.engage * poids).map((d) => ({ ...d, val: enM(d.val) }));
  // Un projet compte dans chacune de ses provinces ; « National » à part.
  const parProvince = regroupe(k.lignes.flatMap((l) => l.prov.filter((x) => !ctx.f.province || x.nom === ctx.f.province)),
    (x) => x.nom, () => 1);
  const parType = regroupe(projets.filter((p) => p.type_action), (p) => p.type_action as string, () => 1);
  // Évolution aux arrêtés : mêmes filtres et mêmes parts (bailleur, province) que les KPI.
  const evo = evolutionSemestres(data, k.ligneInstantane);

  const cartes: Record<ChartKey, React.ReactNode> = {
    semestres: (
      <ChartCard key="semestres" titre="Comparaison des arrêtés semestriels (M$)" span={2}>
        <Bar data={{ labels: evo.map((e) => e.label), datasets: [
          { label: 'Approuvé', data: evo.map((e) => enM(e.approuve)), backgroundColor: '#1A5276' },
          { label: 'Décaissé (cumul)', data: evo.map((e) => enM(e.decaisse)), backgroundColor: '#1E8449' }] }} options={optBar} />
      </ChartCard>
    ),
    etats: (
      <ChartCard key="etats" titre="État de suivi aux arrêtés (projets)">
        <Bar data={{ labels: evo.map((e) => e.label), datasets: ETATS.map((et) => ({
          label: ETAT_LABEL[et], data: evo.map((e) => e.etats[et]), backgroundColor: ETAT_COULEUR[et] })) }} options={optBarEmpile} />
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
      <ChartCard key="province" titre={`Projets par province (multi-provinces comptés dans chacune) · ${suffixe}`} span={charts.includes('bailleur') ? 3 : 2}>
        <Bar data={{ labels: parProvince.map((d) => d.cle), datasets: [{ label: 'Projets', data: parProvince.map((d) => d.val), backgroundColor: parProvince.map((_, i) => PALETTE[i % PALETTE.length]) }] }} options={optBarH} />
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

// Variation du cumul décaissé par rapport à l'arrêté précédent (semestre clos uniquement).
function variationDecaisse(ctx: Ctx): string | undefined {
  const { k, data } = ctx;
  if (!k.fige || !k.cible) return undefined;
  const prec = k.cible.semestre === 2 ? { annee: k.cible.annee, semestre: 1 } : { annee: k.cible.annee - 1, semestre: 2 };
  const inst = data.instantanes.filter((i) => i.annee === prec.annee && i.semestre === prec.semestre && k.ids.has(i.projet_id))
    .map(k.ligneInstantane).filter((l): l is Ligne => !!l);
  const avant = inst.reduce((s, l) => s + l.decaisse, 0);
  if (inst.length === 0 || avant === 0) return `— (pas d'arrêté ${libS(prec.annee, prec.semestre)})`;
  const pct = Math.round(((k.totalDecaisse - avant) / avant) * 100);
  return `${pct >= 0 ? '↑ +' : '↓ '}${pct}% vs ${libS(prec.annee, prec.semestre)}`;
}

function construireTags(f: Filtres, secteurs: { id: number; nom: string }[]) {
  const t: { key: keyof Filtres; label: string; reset: unknown }[] = [];
  if (f.annee) t.push({ key: 'annee', label: String(f.annee), reset: null });
  if (f.semestre) t.push({ key: 'semestre', label: `S${f.semestre}`, reset: null });
  if (f.secteur) t.push({ key: 'secteur', label: secteurs.find((s) => s.id === f.secteur)?.nom ?? 'Secteur', reset: null });
  if (f.bailleur) t.push({ key: 'bailleur', label: f.bailleur, reset: null });
  if (f.province) t.push({ key: 'province', label: f.province, reset: null });
  if (f.pipeline) t.push({ key: 'pipeline', label: PIPELINE_LABEL[f.pipeline], reset: null });
  if (f.recherche) t.push({ key: 'recherche', label: `« ${f.recherche} »`, reset: '' });
  return t;
}

function resumePerimetre(ctx: Ctx): string {
  const { f, secteurs } = ctx;
  const parts = [f.annee && (f.semestre ? libS(f.annee, f.semestre) : String(f.annee)), f.secteur && secteurs.find((s) => s.id === f.secteur)?.nom, f.bailleur, f.province].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Vue globale';
}

// =====================================================================
// Sous-composants UI
// =====================================================================
function FiltresBar({ ctx, masquerBailleur }: { ctx: Ctx; masquerBailleur: boolean }) {
  const { data, f, set, secteurs } = ctx;
  const annees = [...new Set([
    ...data.instantanes.map((i) => i.annee),
    ...data.actualisations.map((a) => a.annee),
    SEM_COURANT.annee,
  ])].sort();
  const bailleurs = [...new Set(data.projets.flatMap(bailleursProjet))].sort();
  const provinces = [...new Set(data.projets.flatMap(provincesProjet))].sort();
  return (
    <div style={S.filtres}>
      <Sel label="Année" value={f.annee ?? ''} onChange={(v) => set('annee', v ? Number(v) : null)} options={annees.map((a) => ({ value: String(a), label: String(a) }))} />
      <Sel label="Semestre" value={f.semestre ?? ''} onChange={(v) => set('semestre', v ? (Number(v) as 1 | 2) : null)}
        options={[{ value: '1', label: 'S1 (janv.–juin)' }, { value: '2', label: 'S2 (juil.–déc.)' }]} />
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
    // Montants = valeurs du périmètre filtré (part du bailleur, pondération province).
    const cols: [string, (l: Ligne) => unknown][] = [
      ['code_projet', (l) => l.p.code_projet], ['nom', (l) => l.p.nom], ['secteur', (l) => l.p.secteur],
      ['bailleurs', (l) => texteBailleurs(l.p)], ['provinces', (l) => texteProvinces(l.p)], ['pipeline', (l) => l.p.pipeline],
      ['statut_registre', (l) => l.p.statut_registre], ['montant_engage_usd', (l) => l.engage],
      ['montant_approuve_usd', (l) => l.approuve], ['montant_decaisse_usd', (l) => l.decaisse],
    ];
    const lignes = [cols.map(([c]) => c).join(';'), ...ctx.k.lignes.map((l) => cols.map(([, v]) => `"${String(v(l) ?? '').replace(/"/g, '""')}"`).join(';'))];
    const blob = new Blob(['﻿' + lignes.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'and-projets.csv';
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
function Vide() {
  return <div style={S.vide}>Aucun projet ne correspond aux filtres sélectionnés.</div>;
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
const optBarEmpile: ChartOptions<'bar'> = { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } } }, scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } } } };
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
