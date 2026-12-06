// =============================================================================
// Bilan semestriel (lot E, L13) : photographie d'un arrêté semestriel comparée à
// l'arrêté précédent, calculée sur les instantanés figés (instantanes_semestriels).
//
// Mêmes règles que le tableau de bord : montants par province répartis selon la part
// saisie (« National » à part), montants par bailleur = part de chaque bailleur ;
// indicateurs physiques non répartis. Consultable par Admin, DG et DSO (bilan:read), toutes
// entités ou une entité au choix ; par les membres d'une entité pour LEUR entité seulement
// (bilan:read:own, décision MOA du 06/12/2026).
// =============================================================================
import type { PoolClient } from 'pg';
import { dateArrete, libelleSemestre, semestrePrecedent, type Semestre } from './workflow.js';
import { hasPermission } from './rbac.js';
import type { AuthUser } from './middleware/auth.js';

export interface EntiteBilan { id: string; nom: string }

// Entité du bilan selon le profil : lecture globale → entité demandée (facultative) ;
// membre d'entité → toujours la sienne. Renvoie un code d'erreur si l'accès est refusé.
export async function entiteDuBilan(
  db: PoolClient, user: AuthUser, demandee: string | undefined,
): Promise<{ entite: EntiteBilan | null } | { code: number; erreur: string }> {
  if (hasPermission(user.role, 'bilan:read')) {
    if (!demandee) return { entite: null };
    const { rows: [e] } = await db.query(`SELECT id, nom FROM institutions WHERE id = $1`, [demandee]);
    return e ? { entite: { id: e.id, nom: e.nom } } : { code: 404, erreur: 'Entité introuvable.' };
  }
  if (!hasPermission(user.role, 'bilan:read:own')) return { code: 403, erreur: 'Permission refusée.' };
  const { rows: [e] } = await db.query(
    `SELECT i.id, i.nom FROM utilisateurs u JOIN institutions i ON i.id = u.institution_id
      WHERE u.id = $1 AND u.actif`,
    [user.id],
  );
  return e ? { entite: { id: e.id, nom: e.nom } } : { code: 403, erreur: 'Aucune entité rattachée à votre compte.' };
}

// Entités proposées au sélecteur (lecture globale) : celles qui ont au moins un instantané.
export async function entitesDuBilan(db: PoolClient): Promise<EntiteBilan[]> {
  const { rows } = await db.query(
    `SELECT DISTINCT ins.id, ins.nom FROM instantanes_semestriels i
       JOIN projets pr ON pr.id = i.projet_id JOIN institutions ins ON ins.id = pr.institution_id
      ORDER BY ins.nom`,
  );
  return rows.map((r) => ({ id: r.id, nom: r.nom }));
}

export interface Agregat {
  cle: string;
  nb: number;
  engage: number;
  approuve: number;
  decaisse: number;
  decaisse_precedent: number | null;
  evolution_decaisse: number | null;
}

export interface IndicateurBilan {
  indicateur: string;
  valeur: number | null;
  precedent: number | null;
  evolution: number | null;
}

export interface ProjetBilan {
  id: string;
  code_projet: string;
  nom: string;
  entite: string;
  secteur: string;
  statut_projet: string;
  pipeline: string;
  bailleurs: string;
  provinces: string;
  engage: number;
  approuve: number;
  decaisse: number;
  decaisse_precedent: number | null;
  evolution_decaisse: number | null;
  avancement: number;
  avancement_precedent: number | null;
  etat: string;
  etat_precedent: string | null;
  nb_maj_validees: number;
  corrige: boolean;
}

export interface Bilan {
  semestre: Semestre & { libelle: string; date_arrete: string };
  precedent: (Semestre & { libelle: string; date_arrete: string }) | null;
  disponibles: Semestre[];
  entite: EntiteBilan | null;
  synthese: IndicateurBilan[];
  par_secteur: Agregat[];
  par_province: Agregat[];
  par_bailleur: Agregat[];
  projets: ProjetBilan[];
}

const decrire = (s: Semestre) => ({ ...s, libelle: libelleSemestre(s), date_arrete: dateArrete(s) });
const num = (v: unknown) => Number(v) || 0;
const arrondi = (v: number) => Math.round(v * 10) / 10;

export async function semestresDisponibles(db: PoolClient): Promise<Semestre[]> {
  const { rows } = await db.query(
    `SELECT DISTINCT annee, semestre FROM instantanes_semestriels ORDER BY annee DESC, semestre DESC`,
  );
  return rows.map((r) => ({ annee: Number(r.annee), semestre: Number(r.semestre) as 1 | 2 }));
}

// Agrégats d'un arrêté : clé → {nb, montants}.
// Filtre d'entité ($3, NULL = toutes) appliqué à chaque requête.
const FILTRE_ENTITE = `($3::uuid IS NULL OR pr.institution_id = $3::uuid)`;

async function agregats(db: PoolClient, s: Semestre, entiteId: string | null) {
  const p = [s.annee, s.semestre, entiteId];
  const secteur = await db.query(
    `SELECT sc.nom AS cle, count(*)::int AS nb, sum(i.montant_engage)::float8 AS engage,
            sum(i.montant_approuve)::float8 AS approuve, sum(i.montant_decaisse)::float8 AS decaisse
       FROM instantanes_semestriels i
       JOIN projets pr ON pr.id = i.projet_id
       JOIN secteurs sc ON sc.id = pr.secteur_id
      WHERE i.annee = $1 AND i.semestre = $2 AND ${FILTRE_ENTITE}
      GROUP BY sc.nom`,
    p,
  );
  const province = await db.query(
    `SELECT cle, count(DISTINCT projet_id)::int AS nb, sum(e)::float8 AS engage,
            sum(a)::float8 AS approuve, sum(d)::float8 AS decaisse
       FROM (SELECT coalesce(lo.province, x->>'province', '?') AS cle, i.projet_id,
                    i.montant_engage * (x->>'part_pct')::numeric / 100 AS e,
                    i.montant_approuve * (x->>'part_pct')::numeric / 100 AS a,
                    i.montant_decaisse * (x->>'part_pct')::numeric / 100 AS d
               FROM instantanes_semestriels i
               JOIN projets pr ON pr.id = i.projet_id
               CROSS JOIN LATERAL jsonb_array_elements(i.localisations) x
               LEFT JOIN localisation lo ON lo.id = (x->>'localisation_id')::int
              WHERE i.annee = $1 AND i.semestre = $2 AND NOT i.est_national AND ${FILTRE_ENTITE}
             UNION ALL
             SELECT 'National', i.projet_id, i.montant_engage, i.montant_approuve, i.montant_decaisse
               FROM instantanes_semestriels i
               JOIN projets pr ON pr.id = i.projet_id
              WHERE i.annee = $1 AND i.semestre = $2 AND i.est_national AND ${FILTRE_ENTITE}) t
      GROUP BY cle`,
    p,
  );
  const bailleur = await db.query(
    `SELECT b.code || ' — ' || b.nom AS cle, count(DISTINCT i.projet_id)::int AS nb,
            sum((f->>'montant_engage')::numeric)::float8 AS engage,
            sum((f->>'montant_approuve')::numeric)::float8 AS approuve,
            sum((f->>'montant_decaisse')::numeric)::float8 AS decaisse
       FROM instantanes_semestriels i
       JOIN projets pr ON pr.id = i.projet_id
       CROSS JOIN LATERAL jsonb_array_elements(i.financements) f
       JOIN bailleurs b ON b.id = (f->>'bailleur_id')::int
      WHERE i.annee = $1 AND i.semestre = $2 AND ${FILTRE_ENTITE}
      GROUP BY b.code, b.nom`,
    p,
  );
  return { secteur: secteur.rows, province: province.rows, bailleur: bailleur.rows };
}

// Fusionne les agrégats de l'arrêté et du précédent (décaissé comparé).
function comparer(actuel: Record<string, unknown>[], avant: Record<string, unknown>[] | null): Agregat[] {
  const prec = new Map((avant ?? []).map((r) => [String(r.cle), num(r.decaisse)]));
  return actuel
    .map((r) => {
      const dp = avant ? (prec.get(String(r.cle)) ?? 0) : null;
      return {
        cle: String(r.cle), nb: num(r.nb), engage: num(r.engage), approuve: num(r.approuve), decaisse: num(r.decaisse),
        decaisse_precedent: dp, evolution_decaisse: dp === null ? null : num(r.decaisse) - dp,
      };
    })
    .sort((a, b) => b.engage - a.engage || a.cle.localeCompare(b.cle));
}

async function lignesProjets(db: PoolClient, s: Semestre, entiteId: string | null) {
  const { rows } = await db.query(
    `SELECT i.projet_id AS id, pr.code_projet, pr.nom, ins.nom AS entite, sc.nom AS secteur,
            i.statut_projet, i.pipeline, i.montant_engage::float8 AS engage,
            i.montant_approuve::float8 AS approuve, i.montant_decaisse::float8 AS decaisse,
            i.avancement_pct::float8 AS avancement, i.co2_evite_tco2::float8 AS co2,
            i.superficie_ha::float8 AS superficie, i.beneficiaires_directs AS beneficiaires,
            i.beneficiaires_femmes AS femmes, i.etat, i.nb_maj_validees, i.corrige_le IS NOT NULL AS corrige,
            (SELECT string_agg(b.code, ', ' ORDER BY (f->>'principal')::boolean DESC NULLS LAST, b.code)
               FROM jsonb_array_elements(i.financements) f JOIN bailleurs b ON b.id = (f->>'bailleur_id')::int) AS bailleurs,
            CASE WHEN i.est_national THEN 'National' ELSE
              (SELECT string_agg(coalesce(lo.province, x->>'province') || ' (' ||
                                 trim(to_char((x->>'part_pct')::numeric, 'FM990.##')) || ' %)', ', ')
                 FROM jsonb_array_elements(i.localisations) x
                 LEFT JOIN localisation lo ON lo.id = (x->>'localisation_id')::int) END AS provinces
       FROM instantanes_semestriels i
       JOIN projets pr ON pr.id = i.projet_id
       JOIN institutions ins ON ins.id = pr.institution_id
       JOIN secteurs sc ON sc.id = pr.secteur_id
      WHERE i.annee = $1 AND i.semestre = $2 AND ${FILTRE_ENTITE}
      ORDER BY pr.code_projet`,
    [s.annee, s.semestre, entiteId],
  );
  return rows;
}

export async function calculerBilan(
  db: PoolClient, demande: Semestre | null, entite: EntiteBilan | null = null,
): Promise<Bilan | null> {
  const eid = entite?.id ?? null;
  const disponibles = await semestresDisponibles(db);
  const s = demande ?? disponibles[0];
  if (!s || !disponibles.some((d) => d.annee === s.annee && d.semestre === s.semestre)) return null;
  const sp = semestrePrecedent(s);
  const aPrecedent = disponibles.some((d) => d.annee === sp.annee && d.semestre === sp.semestre);

  const [lignes, lignesAvant, ag, agAvant] = await Promise.all([
    lignesProjets(db, s, eid),
    aPrecedent ? lignesProjets(db, sp, eid) : Promise.resolve([]),
    agregats(db, s, eid),
    aPrecedent ? agregats(db, sp, eid) : Promise.resolve(null),
  ]);

  const avant = new Map(lignesAvant.map((l) => [String(l.id), l]));
  const projets: ProjetBilan[] = lignes.map((l) => {
    const a = avant.get(String(l.id));
    return {
      id: String(l.id), code_projet: l.code_projet, nom: l.nom, entite: l.entite, secteur: l.secteur,
      statut_projet: l.statut_projet, pipeline: l.pipeline, bailleurs: l.bailleurs ?? '', provinces: l.provinces ?? '',
      engage: num(l.engage), approuve: num(l.approuve), decaisse: num(l.decaisse),
      decaisse_precedent: aPrecedent ? (a ? num(a.decaisse) : 0) : null,
      evolution_decaisse: aPrecedent ? num(l.decaisse) - (a ? num(a.decaisse) : 0) : null,
      avancement: num(l.avancement), avancement_precedent: a ? num(a.avancement) : null,
      etat: l.etat, etat_precedent: a ? a.etat : null, nb_maj_validees: num(l.nb_maj_validees), corrige: !!l.corrige,
    };
  });

  // Indicateurs de synthèse d'un ensemble de lignes d'instantanés.
  const indicateurs = (ls: Record<string, unknown>[]) => {
    const somme = (k: string) => ls.reduce((t, l) => t + num(l[k]), 0);
    const compte = (f: (l: Record<string, unknown>) => boolean) => ls.filter(f).length;
    const approuve = somme('approuve');
    return [
      ['Projets suivis', ls.length],
      ['Dont projets financés', compte((l) => l.pipeline === 'actif_finance')],
      ['Montant total engagé (USD)', somme('engage')],
      ['Montant total approuvé (USD)', approuve],
      ['Montant total décaissé (USD)', somme('decaisse')],
      ['Taux de décaissement (%)', approuve > 0 ? arrondi((somme('decaisse') / approuve) * 100) : null],
      ['Avancement moyen (%)', ls.length ? arrondi(somme('avancement') / ls.length) : null],
      ['Projets à jour', compte((l) => l.etat === 'a_jour')],
      ['Projets à actualiser', compte((l) => l.etat === 'a_actualiser')],
      ['Projets dormants', compte((l) => l.etat === 'dormant')],
      ['Mises à jour validées dans le semestre', somme('nb_maj_validees')],
      ['CO₂ évité (tCO₂)', somme('co2')],
      ['Superficie (ha)', somme('superficie')],
      ['Bénéficiaires directs', somme('beneficiaires')],
      ['Bénéficiaires femmes', somme('femmes')],
    ] as [string, number | null][];
  };
  const prec = aPrecedent ? new Map(indicateurs(lignesAvant)) : null;
  const synthese = indicateurs(lignes).map(([indicateur, valeur]) => {
    const p = prec ? (prec.get(indicateur) ?? null) : null;
    return { indicateur, valeur, precedent: p, evolution: valeur !== null && p !== null ? arrondi(valeur - p) : null };
  });

  return {
    semestre: decrire(s),
    precedent: aPrecedent ? decrire(sp) : null,
    disponibles,
    entite,
    synthese,
    par_secteur: comparer(ag.secteur, agAvant?.secteur ?? null),
    par_province: comparer(ag.province, agAvant?.province ?? null),
    par_bailleur: comparer(ag.bailleur, agAvant?.bailleur ?? null),
    projets,
  };
}
