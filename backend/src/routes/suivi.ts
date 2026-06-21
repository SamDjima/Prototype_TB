import { Router } from 'express';
import { z } from 'zod';
import { pool, query } from '../db.js';
import { authenticate, requirePermission } from '../middleware/auth.js';
import { hasPermission } from '../rbac.js';
import { journaliser } from '../audit.js';
import {
  verifierTransitionSuivi,
  calculerFenetreSuivi,
  type ActionSuivi,
  type StatutSuivi,
} from '../workflow.js';

export const suiviRouter = Router();

// Filtre de périmètre RBAC sur les rapports de suivi (via le projet rattaché).
function perimetreSuivi(role: string, userId: string): { where: string; params: unknown[] } {
  const params: unknown[] = [];
  let where = '';
  if (hasPermission(role as never, 'registre:read:all')) {
    // admin, dg, dso : aucun filtre.
  } else if (hasPermission(role as never, 'registre:read:bailleur')) {
    params.push(userId);
    where = `p.bailleur_id = (SELECT bailleur_id FROM utilisateurs WHERE id = $${params.length})`;
  } else if (hasPermission(role as never, 'registre:read:own')) {
    params.push(userId);
    const i = `$${params.length}`;
    where = `(p.charge_suivi_id = ${i} OR p.referent_id = ${i}
      OR p.institution_id = (SELECT institution_id FROM utilisateurs WHERE id = ${i})
      OR st.saisi_par = ${i})`;
  }
  return { where, params };
}

// GET /api/suivi — liste des rapports de suivi, filtrée RBAC.
suiviRouter.get('/', authenticate, requirePermission('registre:read'), async (req, res) => {
  const user = req.user!;
  const { where, params } = perimetreSuivi(user.role, user.id);
  const rows = await query(
    `SELECT st.id, st.annee, st.trimestre, st.statut,
            st.decaissement_periode, st.decaissement_cumule, st.avancement_pct, st.difficultes,
            p.id AS projet_id, p.nom AS projet_nom, p.id_national,
            m.co2_evite_tco2, m.superficie_ha, m.beneficiaires_directs
       FROM suivi_trimestriel st
       JOIN projets p ON p.id = st.projet_id
       LEFT JOIN indicateurs_mrv m ON m.suivi_id = st.id
       ${where ? 'WHERE ' + where : ''}
       ORDER BY st.annee DESC, st.trimestre DESC, p.nom`,
    params,
  );
  res.json({ suivis: rows, count: rows.length });
});

// GET /api/suivi/projets-suivables — projets que l'utilisateur peut suivre (pour le formulaire).
suiviRouter.get('/projets-suivables', authenticate, requirePermission('suivi:create'), async (req, res) => {
  const user = req.user!;
  // Périmètre : projets financés dont il est chargé de suivi ou rattachés à son institution.
  const rows = await query(
    `SELECT p.id, p.nom, p.id_national, p.montant_approuve, p.montant_decaisse
       FROM projets p
      WHERE p.pipeline = 'actif'
        AND (p.charge_suivi_id = $1
             OR p.institution_id = (SELECT institution_id FROM utilisateurs WHERE id = $1))
      ORDER BY p.nom`,
    [user.id],
  );
  res.json({ projets: rows });
});

// --- Création d'un rapport de suivi (statut Saisie) -------------------------
const creationSchema = z.object({
  projet_id: z.string().uuid(),
  annee: z.number().int().min(2015).max(2100),
  trimestre: z.enum(['T1', 'T2', 'T3', 'T4']),
  decaissement_periode: z.number().nonnegative(),
  avancement_pct: z.number().min(0).max(100),
  difficultes: z.string().max(4000).optional(),
  // Indicateurs MRV
  co2_evite_tco2: z.number().nonnegative().optional(),
  superficie_ha: z.number().nonnegative().optional(),
  beneficiaires_directs: z.number().int().nonnegative().optional(),
  beneficiaires_femmes: z.number().int().nonnegative().optional(),
});

suiviRouter.post('/', authenticate, requirePermission('suivi:create'), async (req, res) => {
  const parsed = creationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Données invalides.', details: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Vérifie que le projet est dans le périmètre suivable de l'utilisateur.
    const acces = await client.query(
      `SELECT 1 FROM projets p
        WHERE p.id = $1 AND p.pipeline = 'actif'
          AND (p.charge_suivi_id = $2
               OR p.institution_id = (SELECT institution_id FROM utilisateurs WHERE id = $2))`,
      [d.projet_id, req.user!.id],
    );
    if (acces.rowCount === 0) {
      await client.query('ROLLBACK');
      res.status(403).json({ error: "Ce projet n'est pas dans votre périmètre de suivi." });
      return;
    }

    // Décaissement cumulé = cumul antérieur du projet + décaissement de la période.
    const prec = await client.query(
      `SELECT COALESCE(MAX(decaissement_cumule),0) AS cumul
         FROM suivi_trimestriel WHERE projet_id = $1`,
      [d.projet_id],
    );
    const cumule = Number(prec.rows[0].cumul) + d.decaissement_periode;

    // Fenêtre de saisie (échéance + ouverture) pour le moteur de notifications J-30/J-25/J-15.
    const { date_ouverture, date_limite } = calculerFenetreSuivi(d.annee, d.trimestre);

    const { rows } = await client.query(
      `INSERT INTO suivi_trimestriel
        (projet_id, annee, trimestre, decaissement_periode, decaissement_cumule,
         avancement_pct, difficultes, statut, saisi_par, date_ouverture, date_limite)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'Saisie',$8,$9,$10)
       RETURNING id`,
      [
        d.projet_id, d.annee, d.trimestre, d.decaissement_periode, cumule,
        d.avancement_pct, d.difficultes ?? null, req.user!.id, date_ouverture, date_limite,
      ],
    );
    const suiviId = rows[0].id;

    await client.query(
      `INSERT INTO indicateurs_mrv
        (suivi_id, projet_id, annee_mrv, co2_evite_tco2, superficie_ha,
         beneficiaires_directs, beneficiaires_femmes)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        suiviId, d.projet_id, d.annee, d.co2_evite_tco2 ?? 0, d.superficie_ha ?? 0,
        d.beneficiaires_directs ?? 0, d.beneficiaires_femmes ?? 0,
      ],
    );

    await journaliser(client, {
      table: 'suivi_trimestriel',
      enregistrementId: suiviId,
      action: 'CREATION',
      utilisateurId: req.user!.id,
      nouveauStatut: 'Saisie',
      details: { projet_id: d.projet_id, periode: `${d.trimestre} ${d.annee}` },
    });

    await client.query('COMMIT');
    res.status(201).json({ suivi: { id: suiviId, statut: 'Saisie', decaissement_cumule: cumule } });
  } catch (err) {
    await client.query('ROLLBACK');
    const e = err as { code?: string };
    if (e.code === '23505') {
      res.status(409).json({ error: 'Un rapport existe déjà pour ce projet et cette période.' });
      return;
    }
    console.error('[suivi] Échec création :', err);
    res.status(500).json({ error: 'Échec de la création du rapport.' });
  } finally {
    client.release();
  }
});

// --- Transition de workflow 2 -----------------------------------------------
const transitionSchema = z.object({
  action: z.enum(['valider-tech', 'valider-dso', 'archiver', 'rejeter']),
  commentaire: z.string().max(1000).optional(),
});

suiviRouter.post('/:id/transition', authenticate, async (req, res) => {
  const parsed = transitionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Action invalide.' });
    return;
  }
  const action = parsed.data.action as ActionSuivi;
  const user = req.user!;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `SELECT id, statut FROM suivi_trimestriel WHERE id = $1 FOR UPDATE`,
      [req.params.id],
    );
    const suivi = rows[0];
    if (!suivi) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Rapport de suivi introuvable.' });
      return;
    }

    const verif = verifierTransitionSuivi(action, suivi.statut as StatutSuivi);
    if (!verif.ok || !verif.transition) {
      await client.query('ROLLBACK');
      res.status(409).json({ error: verif.erreur });
      return;
    }
    if (!hasPermission(user.role, verif.transition.permission)) {
      await client.query('ROLLBACK');
      res.status(403).json({ error: `Permission requise : ${verif.transition.permission}.` });
      return;
    }

    const ancien = suivi.statut as string;
    const nouveau = verif.transition.vers;
    const estValidation = action !== 'rejeter';

    await client.query(
      `UPDATE suivi_trimestriel
          SET statut = $1,
              valide_par = $2::uuid,
              date_validation = CASE WHEN $3 THEN now() ELSE date_validation END
        WHERE id = $4`,
      [nouveau, user.id, estValidation, suivi.id],
    );

    // À l'archivage, l'indicateur MRV est marqué vérifié.
    if (nouveau === 'Archivé') {
      await client.query(`UPDATE indicateurs_mrv SET verifie = TRUE WHERE suivi_id = $1`, [suivi.id]);
    }

    await journaliser(client, {
      table: 'suivi_trimestriel',
      enregistrementId: suivi.id,
      action: action === 'rejeter' ? 'REJET' : 'VALIDATION',
      utilisateurId: user.id,
      ancienStatut: ancien,
      nouveauStatut: nouveau,
      details: { action, commentaire: parsed.data.commentaire ?? null },
    });

    await client.query('COMMIT');
    res.json({ suivi: { id: suivi.id, statut: nouveau } });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[suivi] Échec transition :', err);
    res.status(500).json({ error: 'Échec de la transition.' });
  } finally {
    client.release();
  }
});
