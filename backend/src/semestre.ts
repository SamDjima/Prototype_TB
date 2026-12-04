// =============================================================================
// Arrêté semestriel automatique (§7.4, §7.5).
//  • Au 30/06 et au 31/12, chaque projet actif est figé dans instantanes_semestriels
//    avec ses dernières valeurs validées et son état de suivi (à jour / à actualiser /
//    dormant).
//  • Rattrapage : au démarrage puis périodiquement, tout semestre clos non encore arrêté
//    l'est (coupure électrique, serveur éteint le jour J…). Les valeurs figées sont alors
//    celles connues au moment du rattrapage : l'écart est tracé dans le journal.
//  • Idempotent : contrainte UNIQUE (projet, année, semestre) + verrou consultatif.
// =============================================================================
import type { PoolClient } from 'pg';
import { pool } from './db.js';
import { journaliser } from './audit.js';
import { SQL_FINANCEMENTS_JSON, SQL_LOCALISATIONS_JSON } from './financement.js';
import {
  dateArrete, debutSemestre, etatALArrete, libelleSemestre, semestreDe, semestrePrecedent, type Semestre,
} from './workflow.js';

const VERROU_ARRETE = 7_420_001; // clé pg_advisory_xact_lock propre à l'arrêté
const RATTRAPAGE_MAX = 4;        // au plus 2 ans de semestres rattrapés d'un coup

export interface ResultatArrete {
  semestre: string;
  crees: number;
  dejaArretes: number;
}

// Arrête un semestre clos. `utilisateurId` = null pour l'arrêté automatique.
export async function executerArrete(
  client: PoolClient,
  s: Semestre,
  utilisateurId: string | null,
): Promise<ResultatArrete> {
  const debut = debutSemestre(s);
  const fin = dateArrete(s);
  const prec = semestrePrecedent(s);

  const { rows } = await client.query(
    `SELECT p.id, p.statut_projet, p.pipeline, p.montant_engage, p.montant_approuve, p.montant_decaisse,
            p.avancement_pct, p.co2_evite_tco2, p.superficie_ha, p.beneficiaires_directs, p.beneficiaires_femmes,
            (p.date_publication::date BETWEEN $1::date AND $2::date) AS integre,
            (SELECT count(*) FROM mises_a_jour m
              WHERE m.projet_id = p.id AND m.statut = 'validee'
                AND m.date_validation_dso::date BETWEEN $1::date AND $2::date)::int AS nb_maj,
            (SELECT i.etat FROM instantanes_semestriels i
              WHERE i.projet_id = p.id AND i.annee = $3 AND i.semestre = $4) AS etat_precedent,
            EXISTS (SELECT 1 FROM instantanes_semestriels i
              WHERE i.projet_id = p.id AND i.annee = $5 AND i.semestre = $6) AS deja,
            ${SQL_FINANCEMENTS_JSON} AS financements,
            (${SQL_LOCALISATIONS_JSON})->'provinces' AS localisations, p.est_national
       FROM projets p
      WHERE p.statut_registre = 'Actif'
        AND (p.date_publication IS NULL OR p.date_publication::date <= $2::date)
      FOR UPDATE OF p`,
    [debut, fin, prec.annee, prec.semestre, s.annee, s.semestre],
  );

  let crees = 0;
  let dejaArretes = 0;
  for (const p of rows) {
    if (p.deja) { dejaArretes++; continue; }
    const etat = etatALArrete({
      cloture: p.statut_projet === 'Clôturé',
      nbMajValidees: p.nb_maj,
      integreDansSemestre: Boolean(p.integre),
      etatPrecedent: p.etat_precedent ?? null,
    });
    const r = await client.query(
      `INSERT INTO instantanes_semestriels
         (projet_id, annee, semestre, date_arrete, statut_projet, pipeline,
          montant_engage, montant_approuve, montant_decaisse, avancement_pct,
          co2_evite_tco2, superficie_ha, beneficiaires_directs, beneficiaires_femmes,
          nb_maj_validees, etat, financements, localisations, est_national)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
       ON CONFLICT (projet_id, annee, semestre) DO NOTHING`,
      [p.id, s.annee, s.semestre, fin, p.statut_projet, p.pipeline,
       p.montant_engage, p.montant_approuve, p.montant_decaisse, p.avancement_pct,
       p.co2_evite_tco2, p.superficie_ha, p.beneficiaires_directs, p.beneficiaires_femmes,
       p.nb_maj, etat, JSON.stringify(p.financements), JSON.stringify(p.localisations), p.est_national],
    );
    crees += r.rowCount ?? 0;
  }

  if (crees > 0) {
    const aujourdHui = new Date().toISOString().slice(0, 10);
    await journaliser(client, {
      table: 'instantanes_semestriels',
      enregistrementId: libelleSemestre(s),
      action: 'ARRETE',
      utilisateurId,
      details: {
        semestre: libelleSemestre(s), date_arrete: fin, instantanes_crees: crees,
        declenchement: utilisateurId ? 'manuel' : 'automatique',
        // Arrêté rattrapé après coup : valeurs connues au jour de l'exécution.
        rattrapage: aujourdHui > fin ? aujourdHui : null,
      },
    });
  }
  return { semestre: libelleSemestre(s), crees, dejaArretes };
}

// Liste des semestres clos à arrêter, du plus ancien au plus récent.
async function semestresAArreter(client: PoolClient, maintenant: Date): Promise<Semestre[]> {
  const dernierClos = semestrePrecedent(semestreDe(maintenant));
  const { rows } = await client.query(
    `SELECT annee, semestre FROM instantanes_semestriels ORDER BY annee DESC, semestre DESC LIMIT 1`,
  );
  const liste: Semestre[] = [];
  let s = dernierClos;
  for (let i = 0; i < RATTRAPAGE_MAX; i++) {
    if (rows[0] && (s.annee < rows[0].annee || (s.annee === rows[0].annee && s.semestre <= rows[0].semestre))) break;
    liste.unshift(s);
    if (!rows[0]) break; // base vierge : seul le dernier semestre clos est arrêté
    s = semestrePrecedent(s);
  }
  return liste;
}

// Rattrapage automatique (planificateur). Renvoie les arrêtés effectués.
export async function rattraperArretes(maintenant = new Date()): Promise<ResultatArrete[]> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [VERROU_ARRETE]);
    const resultats: ResultatArrete[] = [];
    for (const s of await semestresAArreter(client, maintenant)) {
      resultats.push(await executerArrete(client, s, null));
    }
    await client.query('COMMIT');
    return resultats;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Arrêté forcé par l'Administrateur (semestre clos uniquement) — complète les projets manquants.
export async function forcerArrete(client: PoolClient, s: Semestre, utilisateurId: string): Promise<ResultatArrete> {
  await client.query('SELECT pg_advisory_xact_lock($1)', [VERROU_ARRETE]);
  return executerArrete(client, s, utilisateurId);
}

export function semestreEstClos(s: Semestre, maintenant = new Date()): boolean {
  return dateArrete(s) < maintenant.toISOString().slice(0, 10);
}
