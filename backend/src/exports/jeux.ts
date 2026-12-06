// =============================================================================
// Jeux de données exportables (lot E).
//
// Chaque jeu renvoie un titre et des feuilles (colonnes + lignes, valeurs en français).
// Le périmètre RBAC est celui de l'écran correspondant (perimetreProjets, brouillons visibles
// de leur seul auteur…), avec une restriction de plus pour les membres d'entité : ils
// n'exportent que les projets de LEUR entité, jamais ceux de la lecture sectorielle (décision
// MOA du 06/12/2026). Les identifiants transmis par l'interface (liste filtrée à l'écran) ne
// font que RESTREINDRE ce périmètre.
// Requêtes paramétrées uniquement.
// =============================================================================
import type { PoolClient } from 'pg';
import type { AuthUser } from '../middleware/auth.js';
import { perimetreProjets } from '../acces.js';
import { hasPermission, type Permission } from '../rbac.js';
import { calculerBilan, entiteDuBilan } from '../bilan.js';
import type { Colonne, Feuille } from './classeur.js';
import { libelleCode, libSemestre, tr, type LangueExport } from './libelles.js';

export interface DemandeExport {
  ids?: string[];
  projet_id?: string;
  annee?: number;
  semestre?: number;
  bailleur?: string;  // code du bailleur filtré (tableau de bord)
  province?: string;  // province filtrée, ou « National » (tableau de bord)
  entite?: string;    // entité du bilan (lecture globale) ; imposée pour un membre d'entité
}

export interface JeuExport {
  titre: string;
  feuilles: Feuille[];
}

type Ligne = Record<string, unknown>;
type Ctx = { db: PoolClient; user: AuthUser; d: DemandeExport; L: LangueExport };

// Périmètre d'export des projets : celui de la lecture, limité à son entité pour un membre.
function perimetreExport(user: AuthUser, params: unknown[], a = 'p'): string {
  const lecture = perimetreProjets(user, params, a);
  if (hasPermission(user.role, 'registre:read:all') || !hasPermission(user.role, 'registre:read:own')) return lecture;
  params.push(user.id);
  return `(${lecture}) AND ${a}.institution_id = (SELECT institution_id FROM utilisateurs WHERE id = $${params.length}::uuid AND actif)`;
}

// Restriction facultative à une liste d'identifiants (liste filtrée de l'écran).
function filtreIds(colonne: string, ids: string[] | undefined, params: unknown[]): string {
  if (!ids) return 'TRUE';
  params.push(ids);
  return `${colonne}::text = ANY($${params.length}::text[])`;
}

const avecLibelles = (lignes: Ligne[], cles: string[]): Ligne[] =>
  lignes.map((l) => {
    const r = { ...l };
    for (const k of cles) r[k] = libelleCode(r[k]);
    return r;
  });

// --- Projets -----------------------------------------------------------------------
const COLONNES_PROJETS: Colonne[] = [
  { cle: 'code_projet', libelle: 'Code projet', largeur: 18 },
  { cle: 'nom', libelle: 'Nom du projet', largeur: 44 },
  { cle: 'entite', libelle: 'Entité', largeur: 36 },
  { cle: 'type_action', libelle: "Type d'action", traduire: true },
  { cle: 'secteur', libelle: 'Secteur', largeur: 24 },
  { cle: 'statut_projet', libelle: 'Statut du projet', traduire: true },
  { cle: 'statut_registre', libelle: 'Statut au registre', traduire: true },
  { cle: 'pipeline', libelle: 'Pipeline', traduire: true, largeur: 20 },
  { cle: 'bailleur_principal', libelle: 'Bailleur principal' },
  { cle: 'bailleurs', libelle: 'Bailleurs', largeur: 24 },
  { cle: 'provinces', libelle: 'Provinces', largeur: 36 },
  { cle: 'montant_engage', libelle: 'Montant engagé (USD)', type: 'montant', largeur: 18 },
  { cle: 'montant_approuve', libelle: 'Montant approuvé (USD)', type: 'montant', largeur: 18 },
  { cle: 'montant_decaisse', libelle: 'Montant décaissé (USD)', type: 'montant', largeur: 18 },
  { cle: 'taux_decaissement', libelle: 'Taux de décaissement (%)', type: 'pourcentage' },
  { cle: 'avancement_pct', libelle: 'Avancement (%)', type: 'pourcentage' },
  { cle: 'date_debut', libelle: 'Date de début', type: 'date' },
  { cle: 'date_fin_prevue', libelle: 'Date de fin prévue', type: 'date' },
  { cle: 'prolonge', libelle: 'Prolongé' },
  { cle: 'annee_declaration', libelle: 'Année de déclaration', type: 'entier' },
  { cle: 'etat_suivi', libelle: 'État de suivi', traduire: true },
  { cle: 'nno_requise', libelle: 'NNO requise' },
  { cle: 'nno_validee', libelle: 'NNO validée' },
  { cle: 'est_gcf', libelle: 'GCF' },
  { cle: 'est_redd', libelle: 'REDD+' },
  { cle: 'co2_evite_tco2', libelle: 'CO₂ évité (tCO₂)', type: 'nombre' },
  { cle: 'superficie_ha', libelle: 'Superficie (ha)', type: 'nombre' },
  { cle: 'beneficiaires_directs', libelle: 'Bénéficiaires directs', type: 'entier' },
  { cle: 'beneficiaires_femmes', libelle: 'Bénéficiaires femmes', type: 'entier' },
];

const SQL_PROJETS = `
  SELECT p.id, p.code_projet, p.nom, i.nom AS entite, p.type_action, s.nom AS secteur,
         p.statut_projet, p.statut_registre, p.date_soumission IS NOT NULL AS soumis, p.pipeline,
         b.code AS bailleur_principal,
         (SELECT string_agg(fb.code, ', ' ORDER BY f.principal DESC, fb.code)
            FROM projet_financements f JOIN bailleurs fb ON fb.id = f.bailleur_id
           WHERE f.projet_id = p.id) AS bailleurs,
         CASE WHEN p.est_national THEN 'National' ELSE
           (SELECT string_agg(lo.province || ' (' || trim(to_char(pl.part_pct, 'FM990.##')) || ' %)', ', '
                              ORDER BY pl.part_pct DESC, lo.province)
              FROM projet_localisations pl JOIN localisation lo ON lo.id = pl.localisation_id
             WHERE pl.projet_id = p.id) END AS provinces,
         p.est_national,
         p.montant_engage::float8 AS montant_engage, p.montant_approuve::float8 AS montant_approuve,
         p.montant_decaisse::float8 AS montant_decaisse,
         CASE WHEN p.montant_approuve > 0
              THEN round(100 * p.montant_decaisse / p.montant_approuve, 1)::float8 END AS taux_decaissement,
         p.avancement_pct::float8 AS avancement_pct,
         to_char(p.date_debut, 'YYYY-MM-DD') AS date_debut,
         to_char(p.date_fin_prevue, 'YYYY-MM-DD') AS date_fin_prevue,
         EXISTS (SELECT 1 FROM historique h
                  WHERE h.table_concernee = 'projets' AND h.enregistrement_id = p.id::text
                    AND h.action = 'MODIFICATION' AND h.details->>'motif' = 'Prolongation projet') AS prolonge,
         p.annee_declaration, es.etat AS etat_suivi, p.nno_requise, p.nno_validee, p.est_gcf, p.est_redd,
         p.co2_evite_tco2::float8 AS co2_evite_tco2, p.superficie_ha::float8 AS superficie_ha,
         p.beneficiaires_directs, p.beneficiaires_femmes
    FROM projets p
    JOIN secteurs s     ON s.id = p.secteur_id
    JOIN institutions i ON i.id = p.institution_id
    LEFT JOIN bailleurs b ON b.id = p.bailleur_id
    LEFT JOIN v_projets_etat_suivi es ON es.projet_id = p.id`;

async function chargerProjets(c: Ctx, ids?: string[]): Promise<Ligne[]> {
  const params: unknown[] = [];
  const where = [perimetreExport(c.user, params), filtreIds('p.id', ids, params)];
  const { rows } = await c.db.query(`${SQL_PROJETS} WHERE ${where.join(' AND ')} ORDER BY p.code_projet`, params);
  return avecLibelles(
    rows.map((r) => ({ ...r, statut_registre: r.statut_registre === 'Brouillon' && r.soumis ? 'Brouillon soumis' : r.statut_registre })),
    ['pipeline', 'etat_suivi'],
  );
}

async function financements(c: Ctx, projetIds: string[]): Promise<Feuille> {
  const { rows } = await c.db.query(
    `SELECT p.code_projet, p.nom, fb.code AS bailleur, fb.nom AS bailleur_nom, f.principal,
            f.montant_engage::float8 AS montant_engage, f.montant_approuve::float8 AS montant_approuve,
            f.montant_decaisse::float8 AS montant_decaisse
       FROM projet_financements f
       JOIN projets p ON p.id = f.projet_id
       JOIN bailleurs fb ON fb.id = f.bailleur_id
      WHERE f.projet_id = ANY($1::uuid[])
      ORDER BY p.code_projet, f.principal DESC, fb.code`,
    [projetIds],
  );
  return {
    nom: 'Financements',
    colonnes: [
      { cle: 'code_projet', libelle: 'Code projet', largeur: 18 },
      { cle: 'nom', libelle: 'Nom du projet', largeur: 44 },
      { cle: 'bailleur', libelle: 'Bailleur' },
      { cle: 'bailleur_nom', libelle: 'Nom du bailleur', largeur: 36 },
      { cle: 'principal', libelle: 'Principal' },
      { cle: 'montant_engage', libelle: 'Montant engagé (USD)', type: 'montant', largeur: 18 },
      { cle: 'montant_approuve', libelle: 'Montant approuvé (USD)', type: 'montant', largeur: 18 },
      { cle: 'montant_decaisse', libelle: 'Montant décaissé (USD)', type: 'montant', largeur: 18 },
    ],
    lignes: rows,
  };
}

async function provinces(c: Ctx, projetIds: string[]): Promise<Feuille> {
  const { rows } = await c.db.query(
    `SELECT p.code_projet, p.nom, lo.province, pl.part_pct::float8 AS part_pct
       FROM projet_localisations pl
       JOIN projets p ON p.id = pl.projet_id
       JOIN localisation lo ON lo.id = pl.localisation_id
      WHERE pl.projet_id = ANY($1::uuid[])
     UNION ALL
     SELECT p.code_projet, p.nom, 'National', 100
       FROM projets p WHERE p.id = ANY($1::uuid[]) AND p.est_national
      ORDER BY 1, 4 DESC, 3`,
    [projetIds],
  );
  return {
    nom: 'Provinces',
    colonnes: [
      { cle: 'code_projet', libelle: 'Code projet', largeur: 18 },
      { cle: 'nom', libelle: 'Nom du projet', largeur: 44 },
      { cle: 'province', libelle: 'Province', traduire: true, largeur: 22 },
      { cle: 'part_pct', libelle: 'Part (%)', type: 'pourcentage' },
    ],
    lignes: rows,
  };
}

async function jeuProjets(c: Ctx): Promise<JeuExport> {
  const projets = await chargerProjets(c, c.d.ids);
  const ids = projets.map((p) => String(p.id));
  return {
    titre: 'Registre des projets',
    feuilles: [
      { nom: 'Projets', colonnes: COLONNES_PROJETS, lignes: projets },
      await financements(c, ids),
      await provinces(c, ids),
    ],
  };
}

// --- Tableau de bord (mêmes règles de calcul que l'écran) ---------------------------
// Reprend calculerKPIs (frontend/src/pages/DashboardPage.tsx) :
//  • semestre arrêté (annee + semestre) → valeurs figées des instantanés ; sinon valeurs
//    courantes des projets actifs ;
//  • filtre bailleur → seule la part de ce bailleur est comptée ;
//  • filtre province → montants pondérés par la part de la province ; « National » à part.
// Les indicateurs physiques (CO₂, superficie, bénéficiaires) ne sont pas répartis.
interface Part { code: string; nom: string; engage: number; approuve: number; decaisse: number }
interface Prov { nom: string; part: number }
interface LigneTdb {
  p: Ligne;
  fin: Part[];
  prov: Prov[];
  poids: number;
  engage: number;
  approuve: number;
  decaisse: number;
}
type JsonFin = { bailleur_id: number; montant_engage: number; montant_approuve: number; montant_decaisse: number };
type JsonProv = { localisation_id: number; part_pct: number };

async function jeuTableauDeBord(c: Ctx): Promise<JeuExport> {
  const { annee, semestre, bailleur, province } = c.d;
  const fige = !!(annee && semestre);
  const base = (await chargerProjets(c, c.d.ids)).filter((p) => fige || p.statut_registre === 'Actif');
  const ids = base.map((p) => String(p.id));
  const parId = new Map(base.map((p) => [String(p.id), p]));

  const bailleurs = new Map(
    (await c.db.query(`SELECT id, code, nom FROM bailleurs`)).rows.map((b) => [Number(b.id), { code: b.code, nom: b.nom }]),
  );
  const nomsProv = new Map(
    (await c.db.query(`SELECT id, province FROM localisation`)).rows.map((l) => [Number(l.id), String(l.province)]),
  );
  const parts = (fin: JsonFin[]): Part[] =>
    (fin ?? []).map((l) => ({
      code: bailleurs.get(Number(l.bailleur_id))?.code ?? '?',
      nom: bailleurs.get(Number(l.bailleur_id))?.nom ?? '?',
      engage: Number(l.montant_engage), approuve: Number(l.montant_approuve), decaisse: Number(l.montant_decaisse),
    }));
  const provs = (national: boolean, liste: JsonProv[]): Prov[] =>
    national
      ? [{ nom: 'National', part: 1 }]
      : (liste ?? []).map((x) => ({ nom: nomsProv.get(Number(x.localisation_id)) ?? '?', part: Number(x.part_pct) / 100 }));

  // Valeurs de la période : instantanés de l'arrêté, ou valeurs courantes.
  const sources: { p: Ligne; fin: Part[]; prov: Prov[] }[] = [];
  if (fige) {
    const { rows } = await c.db.query(
      `SELECT projet_id, statut_projet, pipeline, montant_engage::float8 AS montant_engage,
              montant_approuve::float8 AS montant_approuve, montant_decaisse::float8 AS montant_decaisse,
              avancement_pct::float8 AS avancement_pct, co2_evite_tco2::float8 AS co2_evite_tco2,
              superficie_ha::float8 AS superficie_ha, beneficiaires_directs, beneficiaires_femmes,
              financements, localisations, est_national, etat
         FROM instantanes_semestriels
        WHERE projet_id = ANY($1::uuid[]) AND annee = $2 AND semestre = $3`,
      [ids, annee, semestre],
    );
    for (const i of rows) {
      const p = parId.get(String(i.projet_id));
      if (!p) continue;
      sources.push({
        p: {
          ...p,
          statut_projet: i.statut_projet, pipeline: libelleCode(i.pipeline), etat_suivi: libelleCode(i.etat),
          montant_engage: i.montant_engage, montant_approuve: i.montant_approuve, montant_decaisse: i.montant_decaisse,
          avancement_pct: i.avancement_pct, co2_evite_tco2: i.co2_evite_tco2, superficie_ha: i.superficie_ha,
          beneficiaires_directs: i.beneficiaires_directs, beneficiaires_femmes: i.beneficiaires_femmes,
          est_national: i.est_national,
        },
        fin: parts(i.financements),
        prov: provs(i.est_national, i.localisations),
      });
    }
  } else {
    const fin = await c.db.query(
      `SELECT projet_id, bailleur_id, montant_engage::float8 AS montant_engage,
              montant_approuve::float8 AS montant_approuve, montant_decaisse::float8 AS montant_decaisse
         FROM projet_financements WHERE projet_id = ANY($1::uuid[]) ORDER BY principal DESC`,
      [ids],
    );
    const loc = await c.db.query(
      `SELECT projet_id, localisation_id, part_pct::float8 AS part_pct
         FROM projet_localisations WHERE projet_id = ANY($1::uuid[])`,
      [ids],
    );
    for (const p of base) {
      const id = String(p.id);
      sources.push({
        p,
        fin: parts(fin.rows.filter((r) => String(r.projet_id) === id)),
        prov: provs(p.est_national === true, loc.rows.filter((r) => String(r.projet_id) === id)),
      });
    }
  }

  const lignes: LigneTdb[] = [];
  for (const s of sources) {
    const fin = bailleur ? s.fin.filter((x) => x.code === bailleur) : s.fin;
    if (bailleur && !fin.length) continue;
    const poids = province ? (s.prov.find((x) => x.nom === province)?.part ?? 0) : 1;
    if (province && poids <= 0) continue;
    const montant = (k: 'engage' | 'approuve' | 'decaisse') =>
      (bailleur ? fin.reduce((t, x) => t + x[k], 0) : Number(s.p[`montant_${k}`]) || 0) * poids;
    lignes.push({ ...s, fin, poids, engage: montant('engage'), approuve: montant('approuve'), decaisse: montant('decaisse') });
  }
  lignes.sort((a, b) => String(a.p.code_projet).localeCompare(String(b.p.code_projet)));

  const somme = (f: (l: LigneTdb) => number) => lignes.reduce((t, l) => t + (f(l) || 0), 0);
  const compte = (f: (l: LigneTdb) => boolean) => lignes.filter(f).length;
  const totalApprouve = somme((l) => l.approuve);
  const totalDecaisse = somme((l) => l.decaisse);
  const synthese: [string, number | null][] = [
    ['Projets (périmètre exporté)', lignes.length],
    ['Dont projets financés', compte((l) => l.p.pipeline === 'Actif (financé)')],
    ['Montant total engagé (USD)', somme((l) => l.engage)],
    ['Montant total approuvé (USD)', totalApprouve],
    ['Montant total décaissé (USD)', totalDecaisse],
    ['Taux de décaissement (%)', totalApprouve > 0 ? Math.round((totalDecaisse / totalApprouve) * 1000) / 10 : null],
    ['Avancement moyen (%)', lignes.length ? Math.round((somme((l) => Number(l.p.avancement_pct)) / lignes.length) * 10) / 10 : null],
    ['Projets à jour', compte((l) => (l.p.etat_suivi ?? 'À jour') === 'À jour')],
    ['Projets à actualiser', compte((l) => l.p.etat_suivi === 'À actualiser')],
    ['Projets dormants', compte((l) => l.p.etat_suivi === 'Dormant')],
    ['Projets nationaux', compte((l) => l.prov.some((x) => x.nom === 'National'))],
    ['CO₂ évité (tCO₂)', somme((l) => Number(l.p.co2_evite_tco2))],
    ['Superficie (ha)', somme((l) => Number(l.p.superficie_ha))],
    ['Bénéficiaires directs', somme((l) => Number(l.p.beneficiaires_directs))],
    ['Bénéficiaires femmes', somme((l) => Number(l.p.beneficiaires_femmes))],
  ];

  // Regroupement : nombre de projets distincts et montants cumulés par clé.
  type Agregat = { cle: string; projets: Set<string>; montant_engage: number; montant_approuve: number; montant_decaisse: number };
  const regrouper = (entrees: { cle: string; id: string; e: number; a: number; d: number }[]) => {
    const m = new Map<string, Agregat>();
    for (const x of entrees) {
      const g = m.get(x.cle) ?? { cle: x.cle, projets: new Set<string>(), montant_engage: 0, montant_approuve: 0, montant_decaisse: 0 };
      g.projets.add(x.id);
      g.montant_engage += x.e;
      g.montant_approuve += x.a;
      g.montant_decaisse += x.d;
      m.set(x.cle, g);
    }
    return [...m.values()]
      .map(({ projets: ps, ...g }) => ({ ...g, nb: ps.size }))
      .sort((a, b) => b.montant_engage - a.montant_engage || a.cle.localeCompare(b.cle));
  };
  const id = (l: LigneTdb) => String(l.p.id);
  const parSecteur = regrouper(lignes.map((l) => ({ cle: String(l.p.secteur), id: id(l), e: l.engage, a: l.approuve, d: l.decaisse })));
  // Province : part de chaque province (le filtre province ne garde que la sienne, déjà pondérée).
  const parProvince = regrouper(lignes.flatMap((l) =>
    l.prov
      .filter((x) => !province || x.nom === province)
      .map((x) => {
        const r = province ? 1 : x.part;
        return { cle: x.nom, id: id(l), e: l.engage * r, a: l.approuve * r, d: l.decaisse * r };
      })));
  // Bailleur : chaque part compte pour son bailleur (pondérée par la province filtrée).
  const parBailleur = regrouper(lignes.flatMap((l) =>
    l.fin.map((x) => ({ cle: `${x.code} — ${x.nom}`, id: id(l), e: x.engage * l.poids, a: x.approuve * l.poids, d: x.decaisse * l.poids }))));

  const montants: Colonne[] = [
    { cle: 'nb', libelle: 'Nombre de projets', type: 'entier' },
    { cle: 'montant_engage', libelle: 'Montant engagé (USD)', type: 'montant', largeur: 18 },
    { cle: 'montant_approuve', libelle: 'Montant approuvé (USD)', type: 'montant', largeur: 18 },
    { cle: 'montant_decaisse', libelle: 'Montant décaissé (USD)', type: 'montant', largeur: 18 },
  ];
  const projets = lignes.map((l) => ({
    ...l.p,
    bailleurs: l.fin.map((x) => x.code).join(', '),
    montant_engage: l.engage,
    montant_approuve: l.approuve,
    montant_decaisse: l.decaisse,
    taux_decaissement: l.approuve > 0 ? Math.round((l.decaisse / l.approuve) * 1000) / 10 : null,
  }));

  return {
    titre: 'Tableau de bord',
    feuilles: [
      {
        nom: 'Synthèse',
        colonnes: [
          { cle: 'indicateur', libelle: 'Indicateur', traduire: true, largeur: 44 },
          { cle: 'valeur', libelle: 'Valeur', type: 'nombre', largeur: 20 },
        ],
        lignes: [
          ...synthese.map(([indicateur, valeur]) => ({ indicateur, valeur })),
          { indicateur: 'Montants répartis selon les parts saisies par province et par bailleur.', valeur: null },
        ],
      },
      { nom: 'Par secteur', colonnes: [{ cle: 'cle', libelle: 'Secteur', largeur: 30 }, ...montants], lignes: parSecteur },
      { nom: 'Par province', colonnes: [{ cle: 'cle', libelle: 'Province', traduire: true, largeur: 24 }, ...montants], lignes: parProvince },
      { nom: 'Par bailleur', colonnes: [{ cle: 'cle', libelle: 'Bailleur', largeur: 40 }, ...montants], lignes: parBailleur },
      { nom: 'Projets', colonnes: COLONNES_PROJETS, lignes: projets },
    ],
  };
}

// --- Fiche projet --------------------------------------------------------------------
async function jeuProjet(c: Ctx): Promise<JeuExport | null> {
  const id = c.d.projet_id;
  if (!id) return null;
  const [projet] = await chargerProjets(c, [id]);
  if (!projet) return null;
  const { rows: [plus] } = await c.db.query(
    `SELECT p.description, p.beneficiaire, p.partenaire_execution, p.programme, p.code_partenaire,
            p.resultats_attendus, p.referent_nom, to_char(p.date_publication, 'YYYY-MM-DD') AS date_publication
       FROM projets p WHERE p.id = $1`,
    [id],
  );
  const champs: [string, unknown, boolean?][] = [
    ...COLONNES_PROJETS.map((col) => [col.libelle, projet[col.cle], col.traduire] as [string, unknown, boolean?]),
    ['Description', plus.description],
    ['Bénéficiaire', plus.beneficiaire],
    ["Partenaire d'exécution", plus.partenaire_execution],
    ['Programme', plus.programme],
    ['Code partenaire', plus.code_partenaire],
    ['Résultats attendus', plus.resultats_attendus],
    ['Référent', plus.referent_nom],
    ['Date de publication', plus.date_publication],
  ];
  const fiche = champs.map(([champ, v, traduire]) => ({
    champ,
    valeur: typeof v === 'boolean' ? tr(v ? 'Oui' : 'Non', c.L) : traduire && typeof v === 'string' ? tr(v, c.L) : v,
  }));

  const majs = await c.db.query(
    `SELECT to_char(m.date_effet, 'YYYY-MM-DD') AS date_effet, m.semestre AS sem, m.annee AS an,
            m.type, m.statut, ua.prenom || ' ' || ua.nom AS auteur,
            to_char(m.date_soumission, 'YYYY-MM-DD') AS date_soumission,
            to_char(m.date_validation_dso, 'YYYY-MM-DD') AS date_validation_dso, m.motif_rejet
       FROM mises_a_jour m LEFT JOIN utilisateurs ua ON ua.id = m.auteur_id
      WHERE m.projet_id = $1 AND (m.statut <> 'brouillon' OR m.auteur_id = $2)
      ORDER BY m.date_effet DESC, m.cree_le DESC`,
    [id, c.user.id],
  );
  const inst = await c.db.query(
    `SELECT annee, semestre AS sem, annee AS an, to_char(date_arrete, 'YYYY-MM-DD') AS date_arrete,
            statut_projet, pipeline, montant_engage::float8 AS montant_engage,
            montant_approuve::float8 AS montant_approuve, montant_decaisse::float8 AS montant_decaisse,
            avancement_pct::float8 AS avancement_pct, nb_maj_validees, etat,
            to_char(corrige_le, 'YYYY-MM-DD') AS corrige_le, motif_correction
       FROM instantanes_semestriels WHERE projet_id = $1 ORDER BY annee DESC, semestre DESC`,
    [id],
  );

  return {
    titre: `${tr('Fiche projet', c.L)} — ${projet.code_projet}`,
    feuilles: [
      {
        nom: 'Fiche',
        colonnes: [
          { cle: 'champ', libelle: 'Champ', traduire: true, largeur: 30 },
          { cle: 'valeur', libelle: 'Valeur', largeur: 80 },
        ],
        lignes: fiche,
      },
      await financements(c, [id]),
      await provinces(c, [id]),
      { nom: 'Mises à jour', colonnes: COLONNES_MAJ.slice(3), lignes: avecLibellesMaj(majs.rows, c.L) },
      {
        nom: 'Instantanés',
        colonnes: [
          { cle: 'semestre', libelle: 'Semestre' },
          { cle: 'date_arrete', libelle: "Date d'arrêté", type: 'date' },
          { cle: 'statut_projet', libelle: 'Statut du projet', traduire: true },
          { cle: 'pipeline', libelle: 'Pipeline', traduire: true, largeur: 20 },
          { cle: 'montant_engage', libelle: 'Montant engagé (USD)', type: 'montant', largeur: 18 },
          { cle: 'montant_approuve', libelle: 'Montant approuvé (USD)', type: 'montant', largeur: 18 },
          { cle: 'montant_decaisse', libelle: 'Montant décaissé (USD)', type: 'montant', largeur: 18 },
          { cle: 'avancement_pct', libelle: 'Avancement (%)', type: 'pourcentage' },
          { cle: 'nb_maj_validees', libelle: 'Mises à jour validées', type: 'entier' },
          { cle: 'etat', libelle: 'État de suivi', traduire: true },
          { cle: 'corrige_le', libelle: 'Corrigé le', type: 'date' },
          { cle: 'motif_correction', libelle: 'Motif de correction', largeur: 40 },
        ],
        lignes: avecLibelles(avecSemestre(inst.rows, c.L), ['pipeline', 'etat']),
      },
    ],
  };
}

// --- Mises à jour --------------------------------------------------------------------
const COLONNES_MAJ: Colonne[] = [
  { cle: 'code_projet', libelle: 'Code projet', largeur: 18 },
  { cle: 'projet_nom', libelle: 'Nom du projet', largeur: 44 },
  { cle: 'entite', libelle: 'Entité', largeur: 36 },
  { cle: 'date_effet', libelle: "Date d'effet", type: 'date' },
  { cle: 'semestre', libelle: 'Semestre' },
  { cle: 'type', libelle: 'Type', traduire: true, largeur: 22 },
  { cle: 'statut', libelle: 'Statut', traduire: true, largeur: 24 },
  { cle: 'auteur', libelle: 'Auteur', largeur: 24 },
  { cle: 'date_soumission', libelle: 'Date de soumission', type: 'date' },
  { cle: 'date_validation_dso', libelle: 'Validée par le DSO le', type: 'date' },
  { cle: 'motif_rejet', libelle: 'Motif de rejet', largeur: 40 },
];

// Colonne « semestre » calculée à partir de sem / an dans la langue de l'export.
const avecSemestre = (lignes: Ligne[], L: LangueExport): Ligne[] =>
  lignes.map((l) => ({ ...l, semestre: libSemestre(Number(l.sem), Number(l.an), L) }));

const avecLibellesMaj = (lignes: Ligne[], L: LangueExport): Ligne[] =>
  avecLibelles(avecSemestre(lignes, L), ['statut']).map((l) => ({
    ...l,
    type: l.type === 'soumise' ? 'Soumise à validation' : l.type === 'libre' ? 'Libre' : null,
  }));

async function jeuMisesAJour(c: Ctx): Promise<JeuExport> {
  const params: unknown[] = [];
  const where = [perimetreExport(c.user, params)];
  params.push(c.user.id);
  where.push(`(m.statut <> 'brouillon' OR m.auteur_id = $${params.length}::uuid)`);
  where.push(filtreIds('m.id', c.d.ids, params));
  const { rows } = await c.db.query(
    `SELECT p.code_projet, p.nom AS projet_nom, i.nom AS entite,
            to_char(m.date_effet, 'YYYY-MM-DD') AS date_effet, m.semestre AS sem, m.annee AS an,
            m.type, m.statut, ua.prenom || ' ' || ua.nom AS auteur,
            to_char(m.date_soumission, 'YYYY-MM-DD') AS date_soumission,
            to_char(m.date_validation_dso, 'YYYY-MM-DD') AS date_validation_dso, m.motif_rejet
       FROM mises_a_jour m
       JOIN projets p ON p.id = m.projet_id
       JOIN institutions i ON i.id = p.institution_id
       LEFT JOIN utilisateurs ua ON ua.id = m.auteur_id
      WHERE ${where.join(' AND ')}
      ORDER BY m.date_effet DESC, m.cree_le DESC`,
    params,
  );
  return { titre: 'Mises à jour des projets', feuilles: [{ nom: 'Mises à jour', colonnes: COLONNES_MAJ, lignes: avecLibellesMaj(rows, c.L) }] };
}

// --- Entités -------------------------------------------------------------------------
// Sans entite:manage (DG) : entités validées seulement et sans coordonnées, comme l'onglet
// Entités du registre ; l'Administrateur et le DSO ont la liste complète de l'administration.
async function jeuEntites(c: Ctx): Promise<JeuExport> {
  const params: unknown[] = [];
  const gestion = hasPermission(c.user.role, 'entite:manage');
  const { rows } = await c.db.query(
    `SELECT i.nom, i.categorie, i.type, i.ministere_tutelle, i.statut, i.statut_membre_and,
            i.statut_accreditee, i.candidate_accreditation, i.email, i.telephone, i.referent_principal,
            NULLIF(trim(coalesce(i.point_focal_prenom, '') || ' ' || coalesce(i.point_focal_nom, '')), '') AS point_focal,
            (SELECT count(*) FROM utilisateurs u
              WHERE u.institution_id = i.id AND u.actif AND u.role IN ('declarant', 'validateur'))::int AS nb_membres,
            (SELECT count(*) FROM projets p WHERE p.institution_id = i.id)::int AS nb_projets,
            (SELECT count(*) FROM projets p WHERE p.institution_id = i.id AND p.statut_registre = 'Actif')::int AS nb_actifs,
            (SELECT coalesce(sum(p.montant_engage), 0) FROM projets p
              WHERE p.institution_id = i.id AND p.statut_registre = 'Actif')::float8 AS montant_engage
       FROM institutions i
      WHERE ${filtreIds('i.id', c.d.ids, params)} ${gestion ? '' : "AND i.statut = 'Validée'"}
      ORDER BY i.nom`,
    params,
  );
  return {
    titre: 'Registre des entités',
    feuilles: [
      {
        nom: 'Entités',
        colonnes: ([
          { cle: 'nom', libelle: 'Nom', largeur: 40 },
          { cle: 'categorie', libelle: 'Catégorie', traduire: true, largeur: 30 },
          { cle: 'type', libelle: 'Type', traduire: true },
          { cle: 'ministere_tutelle', libelle: 'Ministère de tutelle', largeur: 30 },
          { cle: 'statut', libelle: 'Statut', traduire: true },
          { cle: 'statut_membre_and', libelle: 'Membre AND' },
          { cle: 'statut_accreditee', libelle: 'Accréditée' },
          { cle: 'candidate_accreditation', libelle: "Candidate à l'accréditation" },
          { cle: 'email', libelle: 'E-mail', largeur: 28 },
          { cle: 'telephone', libelle: 'Téléphone' },
          { cle: 'referent_principal', libelle: 'Référent principal', largeur: 24 },
          { cle: 'point_focal', libelle: 'Point focal', largeur: 24 },
          { cle: 'nb_membres', libelle: 'Membres actifs', type: 'entier' },
          { cle: 'nb_projets', libelle: 'Projets déclarés', type: 'entier' },
          { cle: 'nb_actifs', libelle: 'Projets actifs', type: 'entier' },
          { cle: 'montant_engage', libelle: 'Montant engagé (USD)', type: 'montant', largeur: 18 },
        ] satisfies Colonne[]).filter((col) => gestion || !CONTACTS.includes(col.cle)),
        lignes: rows,
      },
    ],
  };
}
const CONTACTS = ['email', 'telephone', 'referent_principal', 'point_focal'];

// --- Demandes de NNO -----------------------------------------------------------------
// DSO / Admin (nno:manage) et DG (nno:read) : toutes ; membres d'entité : celles de leur entité.
async function jeuDemandesNno(c: Ctx): Promise<JeuExport> {
  const params: unknown[] = [];
  let perimetre = 'FALSE';
  if (hasPermission(c.user.role, 'nno:manage') || hasPermission(c.user.role, 'nno:read')) {
    perimetre = 'TRUE';
  } else if (hasPermission(c.user.role, 'nno:request')) {
    params.push(c.user.id);
    perimetre = `p.institution_id = (SELECT institution_id FROM utilisateurs WHERE id = $${params.length}::uuid AND actif)`;
  }
  const { rows } = await c.db.query(
    `SELECT d.numero, p.code_projet, p.nom AS projet_nom, i.nom AS entite, d.objet,
            d.montant_demande::float8 AS montant_demande, d.entite_accreditee, d.statut,
            to_char(d.soumise_le, 'YYYY-MM-DD') AS soumise_le, to_char(d.echeance, 'YYYY-MM-DD') AS echeance,
            to_char(d.signature_demandee_le, 'YYYY-MM-DD') AS signature_demandee_le,
            to_char(d.echeance_signature, 'YYYY-MM-DD') AS echeance_signature,
            ((d.statut IN ('soumise', 'en_instruction') AND d.echeance < CURRENT_DATE)
             OR (d.statut = 'a_signer' AND d.echeance_signature < CURRENT_DATE)) AS en_retard,
            sig.prenom || ' ' || sig.nom AS signataire, to_char(d.signe_le, 'YYYY-MM-DD') AS signe_le,
            to_char(d.decide_le, 'YYYY-MM-DD') AS decide_le, d.motif,
            dem.prenom || ' ' || dem.nom AS demandeur, ins.prenom || ' ' || ins.nom AS instructeur
       FROM demandes_nno d
       JOIN projets p ON p.id = d.projet_id
       LEFT JOIN institutions i ON i.id = p.institution_id
       LEFT JOIN utilisateurs dem ON dem.id = d.demandeur_id
       LEFT JOIN utilisateurs ins ON ins.id = d.instruit_par
       LEFT JOIN utilisateurs sig ON sig.id = d.signe_par
      WHERE ${perimetre} AND ${filtreIds('d.id', c.d.ids, params)}
      ORDER BY d.soumise_le DESC`,
    params,
  );
  return {
    titre: 'Demandes de NNO',
    feuilles: [
      {
        nom: 'Demandes',
        colonnes: [
          { cle: 'numero', libelle: 'Numéro', largeur: 16 },
          { cle: 'code_projet', libelle: 'Code projet', largeur: 18 },
          { cle: 'projet_nom', libelle: 'Nom du projet', largeur: 40 },
          { cle: 'entite', libelle: 'Entité', largeur: 32 },
          { cle: 'objet', libelle: 'Objet', largeur: 40 },
          { cle: 'montant_demande', libelle: 'Montant demandé (USD)', type: 'montant', largeur: 18 },
          { cle: 'entite_accreditee', libelle: 'Entité accréditée', largeur: 28 },
          { cle: 'statut', libelle: 'Statut', traduire: true, largeur: 22 },
          { cle: 'soumise_le', libelle: 'Soumise le', type: 'date' },
          { cle: 'echeance', libelle: "Échéance d'instruction", type: 'date' },
          { cle: 'signature_demandee_le', libelle: 'Soumise à la signature le', type: 'date' },
          { cle: 'echeance_signature', libelle: 'Échéance de signature', type: 'date' },
          { cle: 'en_retard', libelle: 'En retard' },
          { cle: 'signataire', libelle: 'Signée par', largeur: 24 },
          { cle: 'signe_le', libelle: 'Signée le', type: 'date' },
          { cle: 'decide_le', libelle: 'Décidée le', type: 'date' },
          { cle: 'motif', libelle: 'Motif', largeur: 40 },
          { cle: 'demandeur', libelle: 'Demandeur', largeur: 24 },
          { cle: 'instructeur', libelle: 'Instructeur', largeur: 24 },
        ],
        lignes: avecLibelles(rows, ['statut']),
      },
    ],
  };
}

// --- Journal d'audit -----------------------------------------------------------------
async function jeuAudit(c: Ctx): Promise<JeuExport> {
  const params: unknown[] = [];
  const { rows } = await c.db.query(
    `SELECT to_char(h.cree_le, 'YYYY-MM-DD HH24:MI:SS') AS date,
            NULLIF(trim(coalesce(u.prenom, '') || ' ' || coalesce(u.nom, '')), '') AS utilisateur, u.email,
            h.action, h.table_concernee, h.enregistrement_id, h.ancien_statut, h.nouveau_statut,
            h.details::text AS details
       FROM historique h LEFT JOIN utilisateurs u ON u.id = h.utilisateur_id
      WHERE ${filtreIds('h.id', c.d.ids, params)}
      ORDER BY h.cree_le DESC
      LIMIT 50000`,
    params,
  );
  return {
    titre: "Journal d'audit",
    feuilles: [
      {
        nom: 'Journal',
        colonnes: [
          { cle: 'date', libelle: 'Date', largeur: 20 },
          { cle: 'utilisateur', libelle: 'Utilisateur', largeur: 24 },
          { cle: 'email', libelle: 'E-mail', largeur: 28 },
          { cle: 'action', libelle: 'Action', largeur: 20 },
          { cle: 'table_concernee', libelle: 'Table' },
          { cle: 'enregistrement_id', libelle: 'Enregistrement', largeur: 38 },
          { cle: 'ancien_statut', libelle: 'Ancien statut' },
          { cle: 'nouveau_statut', libelle: 'Nouveau statut' },
          { cle: 'details', libelle: 'Détails', largeur: 80 },
        ],
        lignes: rows,
      },
    ],
  };
}

// --- Bilan semestriel (lot E, L13) ---------------------------------------------------
async function jeuBilan(c: Ctx): Promise<JeuExport | null> {
  const { annee, semestre } = c.d;
  // Entité : au choix (lecture globale) ou imposée (membre d'entité : la sienne).
  const e = await entiteDuBilan(c.db, c.user, c.d.entite);
  if ('code' in e) return null;
  const b = await calculerBilan(c.db, annee && semestre ? { annee, semestre: semestre as 1 | 2 } : null, e.entite);
  if (!b) return null;
  const lib = (x: { semestre: number; annee: number }) => libSemestre(x.semestre, x.annee, c.L);
  const comp = b.precedent ? ` / ${lib(b.precedent)}` : ''; // « S1 2026 / S2 2025 », comme à l'écran
  const montants: Colonne[] = [
    { cle: 'nb', libelle: 'Nombre de projets', type: 'entier' },
    { cle: 'engage', libelle: 'Montant engagé (USD)', type: 'montant', largeur: 18 },
    { cle: 'approuve', libelle: 'Montant approuvé (USD)', type: 'montant', largeur: 18 },
    { cle: 'decaisse', libelle: 'Montant décaissé (USD)', type: 'montant', largeur: 18 },
    { cle: 'decaisse_precedent', libelle: 'Décaissé au semestre précédent (USD)', type: 'montant', largeur: 20 },
    { cle: 'evolution_decaisse', libelle: 'Évolution du décaissé (USD)', type: 'montant', largeur: 18 },
  ];
  const projets: Colonne[] = [
    { cle: 'code_projet', libelle: 'Code projet', largeur: 18 },
    { cle: 'nom', libelle: 'Nom du projet', largeur: 44 },
    { cle: 'entite', libelle: 'Entité', largeur: 32 },
    { cle: 'secteur', libelle: 'Secteur', largeur: 24 },
    { cle: 'statut_projet', libelle: 'Statut du projet', traduire: true },
    { cle: 'pipeline', libelle: 'Pipeline', traduire: true, largeur: 20 },
    { cle: 'bailleurs', libelle: 'Bailleurs', largeur: 20 },
    { cle: 'provinces', libelle: 'Provinces', largeur: 30 },
    { cle: 'engage', libelle: 'Montant engagé (USD)', type: 'montant', largeur: 18 },
    { cle: 'approuve', libelle: 'Montant approuvé (USD)', type: 'montant', largeur: 18 },
    { cle: 'decaisse', libelle: 'Montant décaissé (USD)', type: 'montant', largeur: 18 },
    { cle: 'decaisse_precedent', libelle: 'Décaissé au semestre précédent (USD)', type: 'montant', largeur: 20 },
    { cle: 'evolution_decaisse', libelle: 'Évolution du décaissé (USD)', type: 'montant', largeur: 18 },
    { cle: 'avancement', libelle: 'Avancement (%)', type: 'pourcentage' },
    { cle: 'avancement_precedent', libelle: 'Avancement précédent (%)', type: 'pourcentage' },
    { cle: 'etat', libelle: 'État de suivi', traduire: true },
    { cle: 'etat_precedent', libelle: 'État précédent', traduire: true },
    { cle: 'nb_maj_validees', libelle: 'Mises à jour validées', type: 'entier' },
    { cle: 'corrige', libelle: 'Instantané corrigé' },
  ];
  const lignesProjets = avecLibelles(b.projets as unknown as Ligne[], ['pipeline', 'etat', 'etat_precedent']);
  return {
    titre: `${tr('Bilan semestriel', c.L)} — ${lib(b.semestre)}${comp}${b.entite ? ` — ${b.entite.nom}` : ''}`,
    feuilles: [
      {
        nom: 'Synthèse',
        colonnes: [
          { cle: 'indicateur', libelle: 'Indicateur', traduire: true, largeur: 44 },
          { cle: 'valeur', libelle: 'Valeur', type: 'nombre', largeur: 20 },
          { cle: 'precedent', libelle: 'Semestre précédent', type: 'nombre', largeur: 20 },
          { cle: 'evolution', libelle: 'Évolution', type: 'nombre', largeur: 16 },
        ],
        lignes: [
          ...b.synthese.map((x) => ({ ...x })),
          { indicateur: 'Montants répartis selon les parts saisies par province et par bailleur.' },
        ],
      },
      { nom: 'Par secteur', colonnes: [{ cle: 'cle', libelle: 'Secteur', largeur: 30 }, ...montants], lignes: b.par_secteur as unknown as Ligne[] },
      { nom: 'Par province', colonnes: [{ cle: 'cle', libelle: 'Province', traduire: true, largeur: 24 }, ...montants], lignes: b.par_province as unknown as Ligne[] },
      { nom: 'Par bailleur', colonnes: [{ cle: 'cle', libelle: 'Bailleur', largeur: 40 }, ...montants], lignes: b.par_bailleur as unknown as Ligne[] },
      { nom: 'Projets', colonnes: projets, lignes: lignesProjets },
      {
        nom: 'Dormants et à actualiser',
        colonnes: projets.filter((col) => ['code_projet', 'nom', 'entite', 'secteur', 'etat', 'etat_precedent', 'avancement', 'decaisse'].includes(col.cle)),
        lignes: lignesProjets.filter((l) => l.etat !== 'À jour'),
      },
    ],
  };
}

// --- Registre des jeux ---------------------------------------------------------------
// permission : droits supplémentaires (l'un d'eux suffit) exigés en plus de registre:export.
// Entités : lecture globale (Admin, DG, DSO) ; journal d'audit : Administrateur seul ;
// bilan : toutes entités ou la sienne (décisions MOA du 06/12/2026) ; demandes de NNO :
// périmètre appliqué dans le jeu (toutes, ou celles de son entité).
const AUCUNE: readonly Permission[] = [];
export const JEUX = {
  projets: { charger: jeuProjets, permission: AUCUNE },
  tableau_de_bord: { charger: jeuTableauDeBord, permission: AUCUNE },
  projet: { charger: jeuProjet, permission: AUCUNE },
  mises_a_jour: { charger: jeuMisesAJour, permission: AUCUNE },
  entites: { charger: jeuEntites, permission: ['registre:read:all'] as readonly Permission[] },
  demandes_nno: { charger: jeuDemandesNno, permission: AUCUNE },
  audit: { charger: jeuAudit, permission: ['audit:export'] as readonly Permission[] },
  bilan: { charger: jeuBilan, permission: ['bilan:read', 'bilan:read:own'] as readonly Permission[] },
} as const;

export type NomJeu = keyof typeof JEUX;

export async function chargerJeu(
  nom: NomJeu,
  db: PoolClient,
  user: AuthUser,
  d: DemandeExport,
  L: LangueExport,
): Promise<JeuExport | null> {
  return JEUX[nom].charger({ db, user, d, L });
}
