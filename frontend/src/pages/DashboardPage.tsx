import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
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
import { reddApi, LIBELLE_STATUT_REDD, type SyntheseRedd } from '../api/nno';
import type { KpiNno } from '../api/projets';
import { useAuth } from '../auth/AuthContext';
import { ROLE_LABELS, type Role } from '../auth/types';
import { StatutBadge } from '../components/WorkflowSteps';
import { Jauge, tauxDecaissement } from '../components/Jauge';
import { Icone, type NomIcone } from '../components/Icones';
import { useTaches } from '../components/tachesContexte';
import { formatNombre } from '../lib/format';
import '../styles/accueil.css';
import { t, locale } from '../i18n';

ChartJS.register(CategoryScale, LinearScale, BarElement, ArcElement, Tooltip, Legend);

// =============================================================================
// Tableau de bord — Feuille de route BIS §7.4, §7.5, §10.
//  • Filtre par semestre (S1 = 01/01–30/06, S2 = 01/07–31/12) en remplacement du trimestre.
//  • Semestre clos : valeurs FIGÉES à l'arrêté (instantanés) ; semestre en cours ou
//    aucun filtre : dernières valeurs VALIDÉES des projets actifs.
//  • Les KPI ne comptent que les projets intégrés au registre (Actif).
// =============================================================================

const PALETTE = ['#0E7490', '#10B981', '#F5B83D', '#3B82F6', '#8B5CF6', '#E35D6A', '#14B8A6', '#64748B'];
const enM = (v: number) => Math.round((v / 1_000_000) * 10) / 10;
const ordS = (annee: number, semestre: number) => annee * 10 + semestre;
const AUJOURDHUI = new Date();
const SEM_COURANT = { annee: AUJOURDHUI.getFullYear(), semestre: AUJOURDHUI.getMonth() < 6 ? 1 : 2 };
const libS = (annee: number, semestre: number) => `S${semestre} ${annee}`;
const dateArrete = (annee: number, semestre: number) => (semestre === 1 ? `30/06/${annee}` : `31/12/${annee}`);

const PIPELINE_LABEL: Record<string, string> = {
  actif_finance: t('Actif (financé)'),
  amont_non_finance: t('Amont (non financé)'),
};
const ETATS: EtatSuivi[] = ['a_jour', 'a_actualiser', 'dormant'];
const ETAT_LABEL: Record<EtatSuivi, string> = { a_jour: t('À jour'), a_actualiser: t('À actualiser'), dormant: t('Dormant') };
const ETAT_COULEUR: Record<EtatSuivi, string> = { a_jour: '#10B981', a_actualiser: '#F5B83D', dormant: '#E35D6A' };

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
const estGcfProjet = (p: DatasetProjet) => p.est_gcf || bailleursProjet(p).some((c) => CODES_GCF.includes(c));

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
      ((f.bailleur || bailleurId) ? fin.reduce((tx, x) => tx + x[k], 0) : totaux[k]) * poids;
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
      ? t("Valeurs figées à l'arrêté du {v1}", { v1: dateArrete(cible.annee, cible.semestre) })
      : t('Dernières valeurs validées (projets actifs)'),
    semSuivi,
    nbProjets: lignes.length,
    nbActifs: lignes.filter((l) => l.p.pipeline === 'actif_finance').length,
    nbAmont: lignes.filter((l) => l.p.pipeline === 'amont_non_finance').length,
    nbGcf: lignes.filter((l) => l.p.est_gcf || l.fin.some((x) => CODES_GCF.includes(x.code)) || estGcfProjet(l.p)).length,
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
function calculerGcf(data: Dataset) {
  const estGcf = estGcfProjet;
  const nno = data.projets.filter((p) => p.nno_requise && !(p.statut_registre === 'Brouillon' && !p.soumis));
  return {
    notesConceptuelles: data.projets.filter((p) => p.statut_registre === 'Actif' && estGcf(p) && p.statut_projet === 'Concept note').length,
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
  const [erreur, setErreur] = useState<string | null>(null);
  const [f, setF] = useState<Filtres>(FILTRES_VIDES);
  const [kpiNno, setKpiNno] = useState<KpiNno | null>(null);
  const [redd, setRedd] = useState<SyntheseRedd | null>(null);
  // Booléen primitif : `can` est recréé à chaque rendu (ne pas le mettre en dépendance).
  const lectureGlobale = can('registre:read:all');

  useEffect(() => {
    projetsApi.dataset().then(setData).catch(() => setErreur(t('Impossible de charger les données (API démarrée ?).')));
    // Lot C : délais NNO (lecture globale) et REDD+.
    if (lectureGlobale) projetsApi.kpiNno().then(setKpiNno).catch(() => {});
    reddApi.synthese().then(setRedd).catch(() => {});
  }, [lectureGlobale]);

  const bailleurId = user?.role === 'bailleur' ? (user.bailleur_id ?? null) : null;
  const k = useMemo(() => (data ? calculerKPIs(data, f, bailleurId) : null), [data, f, bailleurId]);
  if (!user) return null;

  const role = user.role as Role;
  const membreEntite = role === 'declarant' || role === 'validateur';
  const secteurs = data
    ? [...new Map(data.projets.map((p) => [p.secteur_id, p.secteur])).entries()].map(([id, nom]) => ({ id, nom }))
    : [];
  const set = <K extends keyof Filtres>(key: K, val: Filtres[K]) => setF((p) => ({ ...p, [key]: val }));
  const ctx: Ctx = { data: data!, k: k!, f, set, secteurs, nav };
  const reinitialiser = () => setF(FILTRES_VIDES);

  return (
    <div className="tb">
      <Hero ctx={data && k ? ctx : null} role={role} />
      {erreur && <div className="tb-erreur"><Icone nom="alerte" /> {erreur}</div>}
      {!data && !erreur && <Squelette />}

      {data && k && (
        <>
          <FiltresBar ctx={ctx} masquerBailleur={role === 'bailleur'} reinitialiser={reinitialiser} />

          <BandeImpact ctx={ctx} role={role} />

          {(lectureGlobale || redd) && (
            <div className={`tb-duo${lectureGlobale && redd ? '' : ' tb-duo-seul'}`}>
              {lectureGlobale && <CarteGcf data={data} nno={kpiNno} nav={nav} />}
              {redd && <CarteRedd redd={redd} />}
            </div>
          )}

          <CarteSuivi ctx={ctx} />

          {membreEntite && <MesProjets ctx={ctx} institutionId={user.institution_id ?? null} />}

          <Apparition className="tb-section">
            <EnTete icone="tendance" titre={t('Analyses')} sous={resumePerimetre(ctx)} droite={<ExportBoutons ctx={ctx} />} />
            {k.nbProjets === 0
              ? <Vide />
              : <Graphiques ctx={ctx} charts={role === 'bailleur' ? ['semestres', 'etats', 'secteur', 'type', 'province'] : ['semestres', 'etats', 'secteur', 'bailleur', 'type', 'province']} />}
          </Apparition>
        </>
      )}
    </div>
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
// En-tête d'accueil : salutation, file « À traiter », financement et taux
// =====================================================================
function Hero({ ctx, role }: { ctx: Ctx | null; role: Role }) {
  const { user } = useAuth();
  const { total, critiques, ouvrir } = useTaches();
  const heure = new Date().getHours();
  const salut = heure >= 18 ? t('Bonsoir') : t('Bonjour');
  const date = new Date().toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const k = ctx?.k;
  const variation = ctx ? variationDecaisse(ctx) : undefined;

  return (
    <motion.section className="tb-hero" initial={{ y: 10, opacity: 0.6 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.4 }}>
      <IllustrationForet />
      <div className="tb-hero-haut">
        <div className="tb-hero-accueil">
          <div className="tb-hero-date">{date}</div>
          <h1 className="tb-hero-titre">{salut}, {user?.prenom}</h1>
          <p className="tb-hero-sous">
            <span className="tb-hero-role">{ROLE_LABELS[role] ?? role}</span>
            {user?.description && <span>{t(user.description)}</span>}
          </p>
        </div>
        <button className={`tb-hero-taches${total ? (critiques ? ' tb-hero-taches-rouge' : '') : ' tb-hero-taches-ok'}`} onClick={() => ouvrir()}>
          <span className="tb-hero-taches-icone"><Icone nom={total ? 'taches' : 'coche'} taille={20} /></span>
          <span className="tb-hero-taches-texte">
            <strong>{total ? (total > 1 ? t('{total} actions en attente', { total }) : t('1 action en attente')) : t('Tout est à jour')}</strong>
            <span>{total ? (critiques ? t('dont {critiques} à corriger en priorité', { critiques }) : t('Voir le détail')) : t('Aucune action ne vous attend')}</span>
          </span>
          {total > 0 && <Icone nom="fleche" taille={16} />}
        </button>
      </div>

      <div className="tb-hero-finance">
        <Chiffre etiquette={t('Total mobilisé')} detail={t('montants engagés')} valeur={k?.totalEngage} />
        <Chiffre etiquette={t('Approuvé')} detail={t('par les bailleurs')} valeur={k?.totalApprouve} />
        <Chiffre etiquette={t('Décaissé')} detail={variation ?? t('cumul à date')} valeur={k?.totalDecaisse} accent={variation?.startsWith('↑') ? 'hausse' : variation?.startsWith('↓') ? 'baisse' : undefined} />
        <div className="tb-hero-taux">
          <Anneau pct={k?.taux ?? 0} taille={88} epaisseur={9} couleur="url(#tb-dg-taux)" fond="rgba(255,255,255,.14)" degrade>
            <span className="tb-hero-taux-valeur">{k ? `${k.taux}%` : '—'}</span>
          </Anneau>
          <div>
            <div className="tb-chiffre-etiquette">{t('Taux de décaissement')}</div>
            <div className="tb-chiffre-detail">{t('décaissé / approuvé')}</div>
          </div>
        </div>
      </div>
      {k && (
        <div className={`tb-hero-periode${k.fige ? ' tb-hero-periode-fige' : ''}`}>
          <Icone nom={k.fige ? 'cadenas' : 'calendrier'} taille={13} /> {k.periode} {t('· montants en USD')}
        </div>
      )}
    </motion.section>
  );
}

// Montant en millions : grand chiffre + unité discrète.
function Chiffre({ etiquette, detail, valeur, accent }: { etiquette: string; detail: string; valeur?: number; accent?: 'hausse' | 'baisse' }) {
  const m = valeur === undefined ? '—' : (valeur / 1_000_000).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return (
    <div className="tb-chiffre">
      <div className="tb-chiffre-etiquette">{etiquette}</div>
      <div className="tb-chiffre-valeur">{m}<span className="tb-chiffre-unite">M USD</span></div>
      <div className={`tb-chiffre-detail${accent ? ` tb-${accent}` : ''}`}>{detail}</div>
    </div>
  );
}

// =====================================================================
// Projets et impact : une seule bande, indicateurs cliquables pour filtrer
// =====================================================================
function BandeImpact({ ctx, role }: { ctx: Ctx; role: Role }) {
  const { k, set } = ctx;
  const items: { icone: NomIcone; teinte: string; valeur: string | number; libelle: string; onClick?: () => void }[] = [
    { icone: 'dossier', teinte: 'vert', valeur: k.nbProjets, libelle: t('Projets actifs au registre') },
    { icone: 'pieces', teinte: 'bleu', valeur: k.nbActifs, libelle: t('Pipeline financé'), onClick: () => set('pipeline', 'actif_finance') },
    { icone: 'sablier', teinte: 'ambre', valeur: k.nbAmont, libelle: t('Pipeline non financé'), onClick: () => set('pipeline', 'amont_non_finance') },
    { icone: 'globe', teinte: 'violet', valeur: k.nbGcf, libelle: t('Projets GCF'), onClick: role === 'bailleur' ? undefined : () => set('bailleur', 'GCF') },
    { icone: 'arbre', teinte: 'foret', valeur: k.nbRedd, libelle: t('Initiatives REDD+') },
    { icone: 'feuille', teinte: 'menthe', valeur: formatNombre(k.co2), libelle: t('CO₂ évité (tCO₂e)') },
    { icone: 'personnes', teinte: 'ciel', valeur: formatNombre(k.beneficiaires), libelle: t('Bénéficiaires directs') },
  ];
  return (
    <Apparition className="tb-carte tb-impact">
      <EnTete icone="feuille" titre={t('Projets et impact')} sous={t('Les indicateurs marqués d’un entonnoir filtrent le tableau de bord')} />
      <div className="tb-impact-grille">
        {items.map((it) => {
          const contenu = (
            <>
              <span className={`tb-tuile-icone tb-t-${it.teinte}`}><Icone nom={it.icone} taille={20} /></span>
              <span className="tb-tuile-valeur">{it.valeur}</span>
              <span className="tb-tuile-libelle">{it.libelle}{it.onClick && <Icone nom="filtre" taille={11} className="tb-tuile-filtre" />}</span>
            </>
          );
          return it.onClick
            ? <button key={it.libelle} className="tb-tuile tb-tuile-active" onClick={it.onClick} title={`Filtrer : ${it.libelle}`}>{contenu}</button>
            : <div key={it.libelle} className="tb-tuile">{contenu}</div>;
        })}
      </div>
    </Apparition>
  );
}

// =====================================================================
// GCF et NNO (lecture globale)
// =====================================================================
function CarteGcf({ data, nno, nav }: { data: Dataset; nno: KpiNno | null; nav: ReturnType<typeof useNavigate> }) {
  const v = calculerGcf(data);
  const totalNno = v.nnoDelivrees + v.nnoEnAttente;
  const pct = totalNno ? Math.round((v.nnoDelivrees / totalNno) * 100) : 0;
  const lignes: { icone: NomIcone; libelle: string; valeur: string | number; ton: string; aide?: string }[] = nno ? [
    { icone: 'nno', libelle: t('Demandes à instruire'), valeur: nno.demandes_a_instruire, ton: 'bleu' },
    { icone: 'declarer', libelle: t('Compléments attendus des entités'), valeur: nno.demandes_complement, ton: 'ambre' },
    { icone: 'alerte', libelle: t('Demandes en retard'), valeur: nno.demandes_en_retard, ton: nno.demandes_en_retard ? 'rouge' : 'gris', aide: t('échéance d’instruction dépassée') },
    { icone: 'horloge', libelle: t('Délai moyen d’instruction'), valeur: nno.delai_moyen_instruction_jours === null ? '—' : `${nno.delai_moyen_instruction_jours} j`, ton: 'gris', aide: t('du dépôt à la décision') },
  ] : [];
  return (
    <Apparition className="tb-carte">
      <EnTete icone="globe" titre={t('Fonds Vert pour le Climat (GCF) et NNO')} />
      <div className="tb-gcf">
        <div className="tb-gcf-anneau">
          <Anneau pct={pct} taille={132} epaisseur={12} couleur="#7C3AED" fond="#F1ECFE">
            <span className="tb-anneau-grand">{v.nnoDelivrees}<small>/{totalNno}</small></span>
            <span className="tb-anneau-petit">{t('NNO délivrées')}</span>
          </Anneau>
          <div className="tb-gcf-legende">
            <span><i style={{ background: '#7C3AED' }} />{v.nnoDelivrees} {t('délivrée(s)')}</span>
            <span><i style={{ background: '#E9DFFD' }} />{v.nnoEnAttente} {t('en attente')}{nno?.nno_sans_demande ? t(' · {nno_sans_demande} sans demande', { nno_sans_demande: nno.nno_sans_demande }) : ''}</span>
          </div>
        </div>
        <div className="tb-gcf-droite">
          <div className="tb-mini-duo">
            <div className="tb-mini"><span className="tb-mini-valeur">{v.notesConceptuelles}</span><span className="tb-mini-libelle">{t('Notes conceptuelles GCF')}</span></div>
            <div className="tb-mini"><span className="tb-mini-valeur">{v.candidates}</span><span className="tb-mini-libelle">{t('Entités candidates ·')} {v.accreditees} {t('accréditée(s)')}</span></div>
          </div>
          {lignes.length > 0 && (
            <div className="tb-liste">
              {lignes.map((l) => (
                <button key={l.libelle} className="tb-liste-ligne" onClick={() => nav('/nno')}>
                  <span className={`tb-liste-icone tb-l-${l.ton}`}><Icone nom={l.icone} taille={16} /></span>
                  <span className="tb-liste-texte">{l.libelle}{l.aide && <small>{l.aide}</small>}</span>
                  <span className={`tb-liste-valeur tb-l-${l.ton}-texte`}>{l.valeur}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </Apparition>
  );
}

// =====================================================================
// REDD+ (lot C) : avancement des 4 éléments (paiements aux résultats : non traités pour le moment)
// =====================================================================
const COULEUR_REDD: Record<string, string> = { non_demarre: '#98A2B3', en_cours: '#10B981', finalise: '#0E7490', soumis_ccnucc: '#0E7490' };
function CarteRedd({ redd }: { redd: SyntheseRedd }) {
  return (
    <Apparition className="tb-carte">
      <EnTete icone="arbre" titre={t('REDD+ — état de préparation')} sous={t('Les 4 éléments du cadre de Varsovie')} />
      <div className="tb-redd">
        {redd.elements.map((el) => {
          const pct = Math.round(el.avancement_pct);
          return (
            <div key={el.id} className="tb-redd-element">
              <Anneau pct={pct} taille={64} epaisseur={7} couleur={COULEUR_REDD[el.statut] ?? '#10B981'} fond="#EEF2F1">
                <span className="tb-anneau-moyen">{pct}%</span>
              </Anneau>
              <div className="tb-redd-texte">
                <div className="tb-redd-libelle">{t(el.libelle)}</div>
                <span className={`tb-puce tb-puce-${el.statut}`}>{LIBELLE_STATUT_REDD[el.statut]}</span>
              </div>
            </div>
          );
        })}
      </div>
    </Apparition>
  );
}

// =====================================================================
// Suivi des projets (§7.5) et projets dormants
// =====================================================================
function CarteSuivi({ ctx }: { ctx: Ctx }) {
  const { k, nav } = ctx;
  const libSem = k.semSuivi ? libS(k.semSuivi.annee, k.semSuivi.semestre) : `année ${ctx.f.annee}`;
  const dormants = k.lignes.filter((l) => l.etat === 'dormant');
  const totalEtats = ETATS.reduce((s, e) => s + k.parEtat[e], 0) || 1;
  const reduit = useReducedMotion();
  return (
    <Apparition className="tb-carte">
      <EnTete icone="maj" titre={t('Suivi des projets · {libSem}', { libSem })} sous={t('Actualisation semestrielle des projets du périmètre')} />
      <div className="tb-suivi">
        <div className="tb-suivi-anneau">
          <Anneau pct={k.pctActualises} taille={104} epaisseur={10} couleur="#10B981" fond="#E7F6EF">
            <span className="tb-anneau-grand">{k.pctActualises}%</span>
          </Anneau>
          <div>
            <div className="tb-suivi-titre">{t('Projets actualisés')}</div>
            <div className="tb-suivi-texte">{k.projetsActualises} {t('projet(s) ·')} {k.nbActualisations} {t('mise(s) à jour validée(s)')}</div>
          </div>
        </div>
        <div className="tb-suivi-etats">
          <div className="tb-segments" role="img" aria-label={ETATS.map((e) => `${ETAT_LABEL[e]} : ${k.parEtat[e]}`).join(', ')}>
            {ETATS.map((e) => k.parEtat[e] > 0 && (
              <motion.span key={e} className="tb-segment" style={{ background: ETAT_COULEUR[e] }}
                initial={reduit ? false : { width: 0 }} animate={{ width: `${(k.parEtat[e] / totalEtats) * 100}%` }}
                transition={{ duration: 0.8, ease: [0.2, 0.8, 0.2, 1] }} />
            ))}
          </div>
          <div className="tb-segments-legende">
            {ETATS.map((e) => (
              <div key={e} className="tb-segment-cle">
                <i style={{ background: ETAT_COULEUR[e] }} />
                <span className="tb-segment-valeur">{k.parEtat[e]}</span>
                <span>{ETAT_LABEL[e]}</span>
              </div>
            ))}
          </div>
          {dormants.length > 0 && (
            <div className="tb-dormants">
              <div className="tb-dormants-titre"><Icone nom="lune" taille={14} /> {t('Projets dormants')}</div>
              {dormants.map((l) => (
                <button key={l.p.id} className="tb-dormant" onClick={() => nav(`/projets/${l.p.id}`)}>
                  <span className="tb-code">{l.p.code_projet}</span>
                  <span className="tb-dormant-nom">{l.p.nom}<small>{l.p.secteur} · {texteBailleurs(l.p)}</small></span>
                  <span className="tb-dormant-pct">{Math.round(l.avancement)}%</span>
                  <Icone nom="chevronD" taille={14} />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </Apparition>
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
    <Apparition className="tb-carte">
      <EnTete icone="batiment" titre={t('Projets de mon entité')} droite={(
        <div className="tb-actions">
          <button className="tb-bouton tb-bouton-plein" onClick={() => nav('/declarer')}><Icone nom="plus" taille={14} /> {t('Déclarer un projet')}</button>
          <button className="tb-bouton" onClick={() => nav('/registre')}>{t('Voir le registre')}</button>
        </div>
      )} />
      <div className="tb-table-cadre">
        <table className="tb-table">
          <thead><tr>{[t('Projet'), t('Statut'), t('Suivi'), t('Décaissement'), t('Avancement')].map((h) => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>
            {projets.map((p) => (
              <tr key={p.id} onClick={() => nav(`/projets/${p.id}`)}>
                <td><span className="tb-code">{p.code_projet}</span> {p.nom}</td>
                <td>
                  {p.statut_registre === 'Brouillon' && p.soumis
                    ? <StatutBadge statut="soumis_entite" libelle={t("Soumis à l'entité")} />
                    : <StatutBadge statut={p.statut_registre} />}
                </td>
                <td>{p.statut_registre === 'Actif' && p.etat_suivi ? <StatutBadge statut={p.etat_suivi} /> : '—'}</td>
                <td><Jauge pct={tauxDecaissement(p.montant_decaisse, p.montant_approuve)} /></td>
                <td><Barre pct={Math.round(Number(p.avancement_pct))} /></td>
              </tr>
            ))}
            {projets.length === 0 && <tr><td colSpan={5}>{t('Aucun projet pour votre entité.')}</td></tr>}
          </tbody>
        </table>
      </div>
    </Apparition>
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
      <ChartCard key="semestres" titre={t('Comparaison des arrêtés semestriels (M$)')} span={2}>
        <Bar data={{ labels: evo.map((e) => e.label), datasets: [
          { label: t('Approuvé'), data: evo.map((e) => enM(e.approuve)), backgroundColor: '#0E7490' },
          { label: t('Décaissé (cumul)'), data: evo.map((e) => enM(e.decaisse)), backgroundColor: '#34D399' }] }} options={optBar} />
      </ChartCard>
    ),
    etats: (
      <ChartCard key="etats" titre={t('État de suivi aux arrêtés (projets)')}>
        <Bar data={{ labels: evo.map((e) => e.label), datasets: ETATS.map((et) => ({
          label: ETAT_LABEL[et], data: evo.map((e) => e.etats[et]), backgroundColor: ETAT_COULEUR[et] })) }} options={optBarEmpile} />
      </ChartCard>
    ),
    secteur: (
      <ChartCard key="secteur" titre={t('Répartition par secteur · {suffixe}', { suffixe })}>
        <Doughnut data={{ labels: parSecteur.map((d) => t(d.cle)), datasets: [{ data: parSecteur.map((d) => d.val), backgroundColor: parSecteur.map((d) => secteurCouleur.get(d.cle) ?? '#0E7490'), borderWidth: 3, borderColor: '#fff' }] }} options={optDoughnut} />
      </ChartCard>
    ),
    bailleur: (
      <ChartCard key="bailleur" titre={t('Financement par bailleur (M$) · {suffixe}', { suffixe })}>
        <Bar data={{ labels: parBailleur.map((d) => d.cle), datasets: [{ label: t('Engagé'), data: parBailleur.map((d) => d.val), backgroundColor: '#0E7490' }] }} options={optBar} />
      </ChartCard>
    ),
    type: (
      <ChartCard key="type" titre={t("Par type d'action · {suffixe}", { suffixe })}>
        <Doughnut data={{ labels: parType.map((d) => t(d.cle)), datasets: [{ data: parType.map((d) => d.val), backgroundColor: ['#10B981', '#0E7490', '#8B5CF6', '#F5B83D'], borderWidth: 3, borderColor: '#fff' }] }} options={optDoughnut} />
      </ChartCard>
    ),
    province: (
      <ChartCard key="province" titre={t('Projets par province (multi-provinces comptés dans chacune) · {suffixe}', { suffixe })} span={charts.includes('bailleur') ? 2 : 3}>
        <Bar data={{ labels: parProvince.map((d) => t(d.cle)), datasets: [{ label: t('Projets'), data: parProvince.map((d) => d.val), backgroundColor: parProvince.map((_, i) => PALETTE[i % PALETTE.length]) }] }} options={optBarH} />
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
  if (inst.length === 0 || avant === 0) return t("— (pas d'arrêté {v1})", { v1: libS(prec.annee, prec.semestre) });
  const pct = Math.round(((k.totalDecaisse - avant) / avant) * 100);
  return `${pct >= 0 ? '↑ +' : '↓ '}${pct}% vs ${libS(prec.annee, prec.semestre)}`;
}

function construireTags(f: Filtres, secteurs: { id: number; nom: string }[]) {
  const tx: { key: keyof Filtres; label: string; reset: unknown }[] = [];
  if (f.annee) tx.push({ key: 'annee', label: String(f.annee), reset: null });
  if (f.semestre) tx.push({ key: 'semestre', label: `S${f.semestre}`, reset: null });
  if (f.secteur) tx.push({ key: 'secteur', label: secteurs.find((s) => s.id === f.secteur)?.nom ?? t('Secteur'), reset: null });
  if (f.bailleur) tx.push({ key: 'bailleur', label: f.bailleur, reset: null });
  if (f.province) tx.push({ key: 'province', label: f.province, reset: null });
  if (f.pipeline) tx.push({ key: 'pipeline', label: PIPELINE_LABEL[f.pipeline], reset: null });
  if (f.recherche) tx.push({ key: 'recherche', label: `« ${f.recherche} »`, reset: '' });
  return tx;
}

function resumePerimetre(ctx: Ctx): string {
  const { f, secteurs } = ctx;
  const parts = [f.annee && (f.semestre ? libS(f.annee, f.semestre) : String(f.annee)), f.secteur && secteurs.find((s) => s.id === f.secteur)?.nom, f.bailleur, f.province].filter(Boolean);
  return parts.length ? parts.join(' · ') : t('Vue globale');
}

// =====================================================================
// Sous-composants UI
// =====================================================================
function FiltresBar({ ctx, masquerBailleur, reinitialiser }: { ctx: Ctx; masquerBailleur: boolean; reinitialiser: () => void }) {
  const { data, f, set, secteurs } = ctx;
  const annees = [...new Set([
    ...data.instantanes.map((i) => i.annee),
    ...data.actualisations.map((a) => a.annee),
    SEM_COURANT.annee,
  ])].sort();
  const bailleurs = [...new Set(data.projets.flatMap(bailleursProjet))].sort();
  const provinces = [...new Set(data.projets.flatMap(provincesProjet))].sort();
  const tags = construireTags(f, secteurs);
  return (
    <div className="tb-filtres no-print">
      <div className="tb-filtres-ligne">
        <label className="tb-recherche">
          <Icone nom="recherche" taille={16} />
          <input value={f.recherche} placeholder={t('Rechercher un projet…')} aria-label={t('Rechercher un projet')} onChange={(e) => set('recherche', e.target.value)} />
        </label>
        <Sel label={t('Année')} value={f.annee ?? ''} onChange={(v) => set('annee', v ? Number(v) : null)} options={annees.map((a) => ({ value: String(a), label: String(a) }))} />
        <Sel label={t('Semestre')} value={f.semestre ?? ''} onChange={(v) => set('semestre', v ? (Number(v) as 1 | 2) : null)}
          options={[{ value: '1', label: t('S1 (janv.–juin)') }, { value: '2', label: t('S2 (juil.–déc.)') }]} />
        <Sel label={t('Secteur')} value={f.secteur ?? ''} onChange={(v) => set('secteur', v ? Number(v) : null)} options={secteurs.map((s) => ({ value: String(s.id), label: s.nom }))} />
        {!masquerBailleur && <Sel label={t('Bailleur')} value={f.bailleur ?? ''} onChange={(v) => set('bailleur', v || null)} options={bailleurs.map((b) => ({ value: b, label: b }))} />}
        <Sel label={t('Province')} value={f.province ?? ''} onChange={(v) => set('province', v || null)} options={provinces.map((p) => ({ value: p, label: p }))} />
        <Sel label={t('Pipeline')} value={f.pipeline ?? ''} onChange={(v) => set('pipeline', v || null)} options={[{ value: 'actif_finance', label: t('Actif') }, { value: 'amont_non_finance', label: t('Amont') }]} />
      </div>
      {tags.length > 0 && (
        <div className="tb-tags">
          <Icone nom="filtre" taille={13} />
          {tags.map((tx) => (
            <button key={tx.key} className="tb-tag" onClick={() => set(tx.key, tx.reset as never)} aria-label={t('Retirer le filtre {label}', { label: tx.label })}>
              {tx.label} <Icone nom="croix" taille={12} />
            </button>
          ))}
          <button className="tb-tag-reset" onClick={reinitialiser}>{t('Tout effacer')}</button>
        </div>
      )}
    </div>
  );
}

function Sel({ label, value, onChange, options }: { label: string; value: string | number; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  const actif = value !== '' && value !== null;
  return (
    <label className={`tb-select${actif ? ' tb-select-actif' : ''}`}>
      <span className="tb-select-libelle">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{t('Tout')}</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <Icone nom="chevron" taille={14} />
    </label>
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
    <div className="tb-actions no-print">
      <button className="tb-bouton" onClick={exporterCsv}><Icone nom="telecharger" taille={14} /> {t('Excel / CSV')}</button>
      <button className="tb-bouton" onClick={() => window.print()}><Icone nom="imprimer" taille={14} /> {t('PDF')}</button>
    </div>
  );
}

// Apparition douce : le contenu reste lisible dès le premier rendu (pas d'opacité nulle).
function Apparition({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <motion.section className={className} initial={{ y: 14, opacity: 0.55 }} whileInView={{ y: 0, opacity: 1 }}
      viewport={{ once: true, margin: '0px 0px -40px 0px' }} transition={{ duration: 0.45, ease: [0.2, 0.8, 0.2, 1] }}>
      {children}
    </motion.section>
  );
}

function EnTete({ icone, titre, sous, droite }: { icone: NomIcone; titre: string; sous?: string; droite?: ReactNode }) {
  return (
    <div className="tb-entete">
      <div className="tb-entete-gauche">
        <span className="tb-entete-icone"><Icone nom={icone} taille={17} /></span>
        <div>
          <h2 className="tb-entete-titre">{titre}</h2>
          {sous && <div className="tb-entete-sous">{sous}</div>}
        </div>
      </div>
      {droite}
    </div>
  );
}

// Anneau de progression SVG ; la valeur est toujours affichée en texte au centre.
function Anneau({ pct, taille, epaisseur, couleur, fond, degrade, children }: {
  pct: number; taille: number; epaisseur: number; couleur: string; fond: string; degrade?: boolean; children?: ReactNode;
}) {
  const reduit = useReducedMotion();
  const r = (taille - epaisseur) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, pct));
  return (
    <div className="tb-anneau" style={{ width: taille, height: taille }} role="img" aria-label={`${Math.round(p)} %`}>
      <svg width={taille} height={taille} viewBox={`0 0 ${taille} ${taille}`} aria-hidden="true">
        {degrade && (
          <defs>
            <linearGradient id="tb-dg-taux" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#6EE7B7" /><stop offset="1" stopColor="#FDE68A" />
            </linearGradient>
          </defs>
        )}
        <circle cx={taille / 2} cy={taille / 2} r={r} stroke={fond} strokeWidth={epaisseur} fill="none" />
        <motion.circle cx={taille / 2} cy={taille / 2} r={r} stroke={couleur} strokeWidth={epaisseur} fill="none"
          strokeLinecap="round" strokeDasharray={c} transform={`rotate(-90 ${taille / 2} ${taille / 2})`}
          initial={reduit ? false : { strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - p / 100) }}
          transition={{ duration: 1.1, ease: [0.2, 0.8, 0.2, 1] }} />
      </svg>
      <div className="tb-anneau-centre">{children}</div>
    </div>
  );
}

function Barre({ pct }: { pct: number }) {
  return (
    <div className="tb-barre">
      <div className="tb-barre-piste"><div className="tb-barre-plein" style={{ width: `${Math.min(100, pct)}%` }} /></div>
      <span>{pct}%</span>
    </div>
  );
}
function Vide() {
  return (
    <div className="tb-vide">
      <Icone nom="recherche" taille={28} />
      <div>{t('Aucun projet ne correspond aux filtres sélectionnés.')}</div>
    </div>
  );
}
function Squelette() {
  return (
    <div className="tb-squelette" aria-busy="true" aria-label={t('Chargement du tableau de bord')}>
      <div className="tb-os tb-os-barre" />
      <div className="tb-os tb-os-bande" />
      <div className="tb-duo"><div className="tb-os tb-os-carte" /><div className="tb-os tb-os-carte" /></div>
    </div>
  );
}
function ChartCard({ titre, span, children }: { titre: string; span?: 2 | 3; children: ReactNode }) {
  const cls = span === 3 ? ' chart-span3' : span === 2 ? ' chart-span2' : '';
  return (
    <div className={`chart-card tb-graphe${cls}`}>
      <div className="tb-graphe-titre">{titre}</div>
      <div style={{ height: span ? 320 : 240 }}>{children}</div>
    </div>
  );
}

// Illustration vectorielle de l'en-tête : forêt gabonaise stylisée (canopée, fleuve, soleil).
function IllustrationForet() {
  const arbresFond: [number, number, number][] = [[250, 150, 15], [282, 146, 18], [318, 150, 14], [352, 142, 20], [392, 148, 16], [428, 140, 19], [470, 146, 15], [505, 138, 18], [545, 144, 16], [580, 140, 19]];
  const arbresAvant: [number, number, number][] = [[300, 178, 22], [345, 182, 18], [410, 174, 26], [470, 180, 20], [530, 172, 24], [590, 178, 21]];
  return (
    <svg className="tb-hero-illu" viewBox="0 0 640 230" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">
      <defs>
        <radialGradient id="tb-soleil" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#FEF3C7" stopOpacity=".95" /><stop offset="1" stopColor="#FDE68A" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="tb-fleuve" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#7DD3FC" stopOpacity="0" /><stop offset=".5" stopColor="#7DD3FC" stopOpacity=".55" /><stop offset="1" stopColor="#7DD3FC" stopOpacity=".15" />
        </linearGradient>
      </defs>
      <circle cx="300" cy="78" r="64" fill="url(#tb-soleil)" />
      <circle cx="300" cy="78" r="20" fill="#FDE68A" opacity=".85" />
      {[0, 1, 2].map((i) => <circle key={i} cx="130" cy="70" r={36 + i * 22} fill="none" stroke="#fff" strokeOpacity={0.09 - i * 0.02} strokeDasharray="2 6" />)}
      <path d="M180 170C260 120 330 128 400 140S540 120 640 104V230H180Z" fill="#fff" fillOpacity=".06" />
      {arbresFond.map(([x, y, s]) => (
        <g key={`f${x}`} opacity=".5">
          <path d={`M${x} ${y - s * 2.2}L${x + s * 0.9} ${y}H${x - s * 0.9}Z`} fill="#34D399" fillOpacity=".55" />
          <path d={`M${x} ${y}v8`} stroke="#A7F3D0" strokeOpacity=".5" strokeWidth="2" />
        </g>
      ))}
      <path d="M220 196C300 168 380 176 450 182S580 170 640 160V230H220Z" fill="#10B981" fillOpacity=".22" />
      <path d="M200 214C300 196 360 210 430 204S560 188 640 196" stroke="url(#tb-fleuve)" strokeWidth="7" fill="none" strokeLinecap="round" />
      {arbresAvant.map(([x, y, s]) => (
        <g key={`a${x}`}>
          <path d={`M${x} ${y + 4}v${s * 0.9}`} stroke="#064E3B" strokeOpacity=".55" strokeWidth="3" strokeLinecap="round" />
          <circle cx={x} cy={y - s * 0.3} r={s} fill="#34D399" fillOpacity=".38" />
          <circle cx={x - s * 0.45} cy={y + s * 0.15} r={s * 0.7} fill="#10B981" fillOpacity=".42" />
          <circle cx={x + s * 0.5} cy={y + s * 0.1} r={s * 0.65} fill="#6EE7B7" fillOpacity=".3" />
        </g>
      ))}
    </svg>
  );
}

// Graphiques : style doux (grilles légères, barres arrondies), commun à toute l'application.
ChartJS.defaults.color = '#667085';
ChartJS.defaults.borderColor = '#EEF2F1';
ChartJS.defaults.font.family = getComputedStyle(document.documentElement).getPropertyValue('--font-sans') || 'system-ui';
ChartJS.defaults.elements.bar.borderRadius = 6;
ChartJS.defaults.plugins.tooltip.backgroundColor = '#0A2A2F';
ChartJS.defaults.plugins.tooltip.padding = 10;
ChartJS.defaults.plugins.tooltip.cornerRadius = 10;
const legende = { position: 'bottom' as const, labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, pointStyle: 'circle' as const, font: { size: 11 } } };
const optBar: ChartOptions<'bar'> = { responsive: true, maintainAspectRatio: false, plugins: { legend: legende }, scales: { x: { grid: { display: false } }, y: { beginAtZero: true, border: { display: false } } } };
const optBarH: ChartOptions<'bar'> = { indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true, ticks: { precision: 0 }, border: { display: false } }, y: { grid: { display: false } } } };
const optBarEmpile: ChartOptions<'bar'> = { responsive: true, maintainAspectRatio: false, plugins: { legend: legende }, scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 }, border: { display: false } } } };
const optDoughnut: ChartOptions<'doughnut'> = { responsive: true, maintainAspectRatio: false, cutout: '68%', plugins: { legend: legende } };
