import { Router, type RequestHandler } from 'express';
import path from 'node:path';
import { z } from 'zod';
import { pool, query } from '../db.js';
import { authenticate, requirePermission } from '../middleware/auth.js';
import { hasPermission } from '../rbac.js';
import { journaliser } from '../audit.js';
import { uploadNno, DOSSIER_NNO } from '../upload.js';
import {
  verifierTransition,
  formaterIdNational,
  nnoEstRequise,
  type ActionWorkflow,
  type StatutRegistre,
} from '../workflow.js';

export const projetsRouter = Router();

// Exécute un middleware multer en renvoyant 400 (au lieu de 500) sur erreur de filtre/taille.
const gererUpload =
  (mw: RequestHandler): RequestHandler =>
  (req, res, next) =>
    mw(req, res, (err: unknown) => {
      if (err) {
        res.status(400).json({ error: (err as Error).message });
        return;
      }
      next();
    });

interface ProjetRow {
  id: string;
  id_national: string | null;
  nom: string;
  pipeline: string;
  statut_projet: string;
  statut_registre: string;
  secteur: string;
  bailleur: string | null;
  province: string;
  montant_engage: string;
  montant_decaisse: string;
  bailleur_principal: string | null;
  partenaire_execution: string | null;
  programme: string | null;
  code_partenaire: string | null;
  nno_requise: boolean;
  nno_validee: boolean;
}

// Construit le filtre de périmètre RBAC commun (lecture du registre).
function perimetreRbac(role: string, userId: string): { where: string; params: unknown[] } {
  const params: unknown[] = [];
  let where = '';
  if (hasPermission(role as never, 'registre:read:all')) {
    // admin, dg, dso : aucun filtre.
  } else if (hasPermission(role as never, 'registre:read:bailleur')) {
    params.push(userId);
    where = `p.bailleur_id = (SELECT bailleur_id FROM utilisateurs WHERE id = $${params.length})`;
  } else if (hasPermission(role as never, 'registre:read:own')) {
    params.push(userId);
    where = `(p.referent_id = $${params.length}
      OR p.charge_suivi_id = $${params.length}
      OR p.institution_id = (SELECT institution_id FROM utilisateurs WHERE id = $${params.length}))`;
  }
  return { where, params };
}

// GET /api/projets — registre filtré selon le périmètre RBAC.
projetsRouter.get('/', authenticate, requirePermission('registre:read'), async (req, res) => {
  const user = req.user!;
  const { where, params } = perimetreRbac(user.role, user.id);
  // NB : nno_fichier_pdf et date_nno sont volontairement EXCLUS du registre (usage interne DSO).
  const sql = `
    SELECT p.id, p.id_national, p.nom, p.pipeline, p.statut_projet, p.statut_registre,
           p.type_action, p.annee_declaration,
           s.nom AS secteur, b.code AS bailleur, l.province,
           p.montant_engage, p.montant_decaisse,
           p.bailleur_principal, p.partenaire_execution, p.programme, p.code_partenaire,
           p.nno_requise, p.nno_validee
      FROM projets p
      JOIN secteurs s     ON s.id = p.secteur_id
      JOIN localisation l ON l.id = p.localisation_id
      LEFT JOIN bailleurs b ON b.id = p.bailleur_id
      ${where ? 'WHERE ' + where : ''}
      ORDER BY p.id_national NULLS LAST, p.nom`;
  const rows = await query<ProjetRow>(sql, params);
  res.json({ projets: rows, count: rows.length });
});

// GET /api/projets/kpi — agrégats du tableau de bord.
projetsRouter.get('/kpi', authenticate, requirePermission('dashboard:read'), async (_req, res) => {
  const [kpi] = await query(`SELECT * FROM v_kpi_global`);
  res.json({ kpi });
});

// GET /api/projets/graphiques — jeux de données pour les graphiques du dashboard.
projetsRouter.get('/graphiques', authenticate, requirePermission('dashboard:read'), async (_req, res) => {
  const [parSecteur, parBailleur, parTypeAction, parProvince, parAnnee] = await Promise.all([
    query(
      `SELECT s.nom, s.couleur, count(p.id) AS nb,
              COALESCE(sum(p.montant_engage),0)   AS engage,
              COALESCE(sum(p.montant_decaisse),0) AS decaisse
         FROM secteurs s LEFT JOIN projets p ON p.secteur_id = s.id
        GROUP BY s.id, s.nom, s.couleur, s.ordre
        ORDER BY s.ordre, s.nom`,
    ),
    query(
      `SELECT bailleur_code, bailleur_nom, nb_projets,
              total_engage, total_decaisse
         FROM v_portefeuille_bailleur
        WHERE nb_projets > 0
        ORDER BY total_engage DESC`,
    ),
    query(
      `SELECT type_action, count(*) AS nb
         FROM projets WHERE type_action IS NOT NULL
        GROUP BY type_action ORDER BY type_action`,
    ),
    query(
      `SELECT l.province, l.couleur, count(p.id) AS nb
         FROM localisation l LEFT JOIN projets p ON p.localisation_id = l.id
        GROUP BY l.id, l.province, l.couleur
        ORDER BY nb DESC, l.province`,
    ),
    query(
      `SELECT annee_declaration AS annee,
              COALESCE(sum(montant_engage),0)   AS engage,
              COALESCE(sum(montant_decaisse),0) AS decaisse
         FROM projets WHERE annee_declaration IS NOT NULL
        GROUP BY annee_declaration ORDER BY annee_declaration`,
    ),
  ]);
  res.json({ parSecteur, parBailleur, parTypeAction, parProvince, parAnnee });
});

// GET /api/projets/dataset — jeu de données complet (scopé RBAC) pour le calcul
// RÉACTIF des KPIs/graphiques côté client (briefing §6 : recalcul instantané aux filtres).
projetsRouter.get('/dataset', authenticate, requirePermission('dashboard:read'), async (req, res) => {
  const user = req.user!;
  const { where, params } = perimetreRbac(user.role, user.id);
  const projets = await query(
    `SELECT p.id, p.id_national, p.nom, p.pipeline, p.statut_registre, p.statut_projet, p.type_action,
            p.secteur_id, p.bailleur_id, p.localisation_id, p.annee_declaration,
            p.montant_engage, p.montant_approuve, p.montant_decaisse, p.est_fvc, p.est_redd,
            p.referent_id, p.charge_suivi_id, p.institution_id,
            s.nom AS secteur, s.couleur AS secteur_couleur, b.code AS bailleur, l.province
       FROM projets p
       JOIN secteurs s     ON s.id = p.secteur_id
       JOIN localisation l ON l.id = p.localisation_id
       LEFT JOIN bailleurs b ON b.id = p.bailleur_id
       ${where ? 'WHERE ' + where : ''}
       ORDER BY p.id_national NULLS LAST, p.nom`,
    params,
  );
  const suivis = await query(
    `SELECT st.projet_id, st.annee, st.trimestre, st.statut,
            st.decaissement_periode, st.decaissement_cumule, st.avancement_pct,
            m.co2_evite_tco2, m.superficie_ha, m.beneficiaires_directs
       FROM suivi_trimestriel st
       JOIN projets p ON p.id = st.projet_id
       LEFT JOIN indicateurs_mrv m ON m.suivi_id = st.id
       ${where ? 'WHERE ' + where : ''}
       ORDER BY st.annee, st.trimestre`,
    params,
  );
  res.json({ projets, suivis });
});

// GET /api/projets/:id — détail d'un projet.
projetsRouter.get('/:id', authenticate, requirePermission('registre:read'), async (req, res) => {
  // Le périmètre RBAC s'applique aussi à la fiche détaillée (bailleur strict, référent/PF/CS « own »).
  const { where, params } = perimetreRbac(req.user!.role, req.user!.id);
  params.push(req.params.id);
  const idIdx = params.length;
  const rows = await query(
    `SELECT p.*, s.nom AS secteur_nom, b.code AS bailleur_code, b.nom AS bailleur_nom,
            l.province, l.chef_lieu, i.nom AS institution_nom,
            ur.prenom AS referent_prenom, ur.nom AS referent_nom,
            uc.prenom AS cs_prenom, uc.nom AS cs_nom,
            iex.nom  AS entite_execution_nom,
            isu.nom  AS entite_supervision_nom,
            ibe.nom  AS entite_beneficiaire_nom,
            iri.nom  AS entite_responsable_risques_nom
       FROM projets p
       JOIN secteurs s      ON s.id = p.secteur_id
       JOIN localisation l  ON l.id = p.localisation_id
       JOIN institutions i  ON i.id = p.institution_id
       LEFT JOIN bailleurs b      ON b.id = p.bailleur_id
       LEFT JOIN utilisateurs ur  ON ur.id = p.referent_id
       LEFT JOIN utilisateurs uc  ON uc.id = p.charge_suivi_id
       LEFT JOIN institutions iex ON iex.id = p.entite_execution_id
       LEFT JOIN institutions isu ON isu.id = p.entite_supervision_id
       LEFT JOIN institutions ibe ON ibe.id = p.entite_beneficiaire_id
       LEFT JOIN institutions iri ON iri.id = p.entite_responsable_risques_id
      WHERE p.id = $${idIdx}${where ? ' AND ' + where : ''}`,
    params,
  );
  if (!rows[0]) {
    res.status(404).json({ error: 'Projet introuvable ou hors de votre périmètre.' });
    return;
  }
  const projet = rows[0] as Record<string, unknown>;
  // Les champs NNO internes ne sont visibles que des profils habilités (DSO/admin).
  if (!hasPermission(req.user!.role, 'nno:manage')) {
    delete projet.nno_fichier_pdf;
    delete projet.date_nno;
  }
  // Historique des rapports de suivi (pour la fiche détaillée).
  const suivis = await query(
    `SELECT st.id, st.annee, st.trimestre, st.statut,
            st.decaissement_periode, st.decaissement_cumule, st.avancement_pct,
            st.date_soumission, st.date_validation_dso, st.date_archivage,
            m.co2_evite_tco2, m.beneficiaires_directs
       FROM suivi_trimestriel st
       LEFT JOIN indicateurs_mrv m ON m.suivi_id = st.id
      WHERE st.projet_id = $1
      ORDER BY st.annee, st.trimestre`,
    [req.params.id],
  );
  res.json({ projet, suivis });
});

// --- Création (Workflow 1, étape Brouillon) --------------------------------
const creationSchema = z.object({
  nom: z.string().min(3).max(200),
  description: z.string().max(4000).optional(),
  pipeline: z.enum(['actif_finance', 'amont_non_finance']),
  statut_projet: z.enum(['Idée', 'Concept note', 'En recherche', 'Approuvé', 'En cours', 'Clôturé']),
  type_action: z.enum(['Adaptation', 'Atténuation', 'Transversal']).nullable().optional(),
  secteur_id: z.number().int().positive(),
  bailleur_id: z.number().int().positive().nullable().optional(),
  localisation_id: z.number().int().positive(),
  institution_id: z.string().uuid(),
  est_fvc: z.boolean().optional(),
  est_redd: z.boolean().optional(),
  montant_engage: z.number().nonnegative().optional(),
  montant_approuve: z.number().nonnegative().optional(),
  montant_decaisse: z.number().nonnegative().optional(),
  annee_declaration: z.number().int().min(2015).max(2100).optional(),
  // Financement / partenariat (saisis par le porteur ; listes prédéfinies + « Autre »)
  programme: z.string().max(160).optional(),
  code_partenaire: z.string().max(60).optional(),
  partenaire_execution: z.string().max(160).optional(),
  bailleur_principal: z.string().max(160).optional(),
  // Rôles d'entités « qui fait quoi »
  entite_execution_id: z.string().uuid().nullable().optional(),
  entite_supervision_id: z.string().uuid().nullable().optional(),
  entite_beneficiaire_id: z.string().uuid().nullable().optional(),
  entite_responsable_risques_id: z.string().uuid().nullable().optional(),
});

// POST /api/projets — déclare un nouveau projet au statut Brouillon.
projetsRouter.post('/', authenticate, requirePermission('projet:create'), async (req, res) => {
  const parsed = creationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Données invalides.', details: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;

  // Cohérence métier : un projet « actif » exige un bailleur.
  if (d.pipeline === 'actif_finance' && !d.bailleur_id) {
    res.status(400).json({ error: 'Un projet du pipeline actif (financé) doit avoir un bailleur.' });
    return;
  }
  const engage = d.montant_engage ?? 0;
  const approuve = d.montant_approuve ?? 0;
  const decaisse = d.montant_decaisse ?? 0;
  if (!(decaisse <= approuve && approuve <= engage)) {
    res.status(400).json({ error: 'Les montants doivent vérifier : décaissé ≤ approuvé ≤ engagé.' });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // NNO requise si le bailleur est GCF/FVC (déterminé d'après son code).
    let nnoRequise = false;
    if (d.bailleur_id) {
      const b = await client.query(`SELECT code FROM bailleurs WHERE id = $1`, [d.bailleur_id]);
      nnoRequise = nnoEstRequise(b.rows[0]?.code);
    }

    const { rows } = await client.query(
      `INSERT INTO projets
        (nom, description, pipeline, statut_projet, statut_registre, type_action,
         secteur_id, bailleur_id, localisation_id, institution_id, referent_id,
         est_fvc, est_redd, montant_engage, montant_approuve, montant_decaisse, annee_declaration,
         programme, code_partenaire, partenaire_execution, bailleur_principal, nno_requise,
         entite_execution_id, entite_supervision_id, entite_beneficiaire_id, entite_responsable_risques_id)
       VALUES ($1,$2,$3,$4,'Brouillon',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,
               $17,$18,$19,$20,$21,$22,$23,$24,$25)
       RETURNING id, nom, statut_registre`,
      [
        d.nom, d.description ?? null, d.pipeline, d.statut_projet, d.type_action ?? null,
        d.secteur_id, d.bailleur_id ?? null, d.localisation_id, d.institution_id, req.user!.id,
        d.est_fvc ?? false, d.est_redd ?? false, engage, approuve, decaisse,
        d.annee_declaration ?? new Date().getFullYear(),
        d.programme ?? null, d.code_partenaire ?? null, d.partenaire_execution ?? null,
        d.bailleur_principal ?? null, nnoRequise,
        d.entite_execution_id ?? null, d.entite_supervision_id ?? null,
        d.entite_beneficiaire_id ?? null, d.entite_responsable_risques_id ?? null,
      ],
    );
    const projet = rows[0];
    await journaliser(client, {
      table: 'projets',
      enregistrementId: projet.id,
      action: 'CREATION',
      utilisateurId: req.user!.id,
      nouveauStatut: 'Brouillon',
      details: { nom: projet.nom },
    });
    await client.query('COMMIT');
    res.status(201).json({ projet });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[projets] Échec création :', err);
    res.status(500).json({ error: 'Échec de la création du projet.' });
  } finally {
    client.release();
  }
});

// --- Transitions de workflow ------------------------------------------------
const transitionSchema = z.object({
  action: z.enum(['valider-tech', 'valider-nat', 'publier', 'rejeter']),
  commentaire: z.string().max(1000).optional(),
});

// POST /api/projets/:id/transition — fait avancer (ou rejette) le workflow 1.
projetsRouter.post('/:id/transition', authenticate, async (req, res) => {
  const parsed = transitionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Action invalide.' });
    return;
  }
  const action = parsed.data.action as ActionWorkflow;
  const user = req.user!;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Verrouille la ligne le temps de la transition.
    const { rows } = await client.query(
      `SELECT id, id_national, statut_registre, annee_declaration,
              nno_requise, nno_validee, code_partenaire, bailleur_principal
         FROM projets WHERE id = $1 FOR UPDATE`,
      [req.params.id],
    );
    const projet = rows[0];
    if (!projet) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Projet introuvable.' });
      return;
    }

    const verif = verifierTransition(action, projet.statut_registre as StatutRegistre, {
      nnoRequise: projet.nno_requise,
      nnoValidee: projet.nno_validee,
    });
    if (!verif.ok || !verif.transition) {
      await client.query('ROLLBACK');
      res.status(409).json({ error: verif.erreur });
      return;
    }

    // Contrôle de permission propre à l'action.
    if (!hasPermission(user.role, verif.transition.permission)) {
      await client.query('ROLLBACK');
      res.status(403).json({ error: `Permission requise : ${verif.transition.permission}.` });
      return;
    }

    const ancien = projet.statut_registre as string;
    const nouveau = verif.transition.vers;
    let idNational: string | null = projet.id_national;

    // Attribution de l'ID national lors de la validation nationale.
    if (verif.transition.attribueIdNational && !idNational) {
      const annee = projet.annee_declaration ?? new Date().getFullYear();
      const prefixe = `GAB-CLIM-${annee}-`;
      const seqRows = await client.query(
        `SELECT COALESCE(MAX(CAST(split_part(id_national,'-',4) AS INTEGER)),0)+1 AS prochain
           FROM projets WHERE id_national LIKE $1`,
        [prefixe + '%'],
      );
      idNational = formaterIdNational(annee, seqRows.rows[0].prochain);
    }

    await client.query(
      `UPDATE projets SET statut_registre = $1, id_national = $2 WHERE id = $3`,
      [nouveau, idNational, projet.id],
    );

    // À la validation nationale effective : créer la correspondance ID national ↔ code partenaire.
    if (verif.transition.attribueIdNational && idNational && projet.code_partenaire) {
      await client.query(
        `INSERT INTO correspondances_codes (id_national, code_partenaire, organisme, gere_par_dso)
         VALUES ($1, $2, $3, TRUE)
         ON CONFLICT (id_national, code_partenaire) DO NOTHING`,
        [idNational, projet.code_partenaire, projet.bailleur_principal ?? null],
      );
    }

    await journaliser(client, {
      table: 'projets',
      enregistrementId: projet.id,
      action: action === 'rejeter' ? 'REJET' : verif.nnoManquante ? 'CHANGEMENT_STATUT' : 'VALIDATION',
      utilisateurId: user.id,
      ancienStatut: ancien,
      nouveauStatut: nouveau,
      details: {
        action,
        commentaire: parsed.data.commentaire ?? null,
        id_national: idNational,
        nno_manquante: verif.nnoManquante ?? false,
      },
    });
    await client.query('COMMIT');
    res.json({
      projet: { id: projet.id, statut_registre: nouveau, id_national: idNational },
      ...(verif.nnoManquante
        ? { avertissement: 'Lettre de non-objection (NNO) requise avant la validation nationale : projet placé « En attente NNO ».' }
        : {}),
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[projets] Échec transition :', err);
    res.status(500).json({ error: 'Échec de la transition.' });
  } finally {
    client.release();
  }
});

// =============================================================================
// Administration du registre (Phase 4)
// =============================================================================

// PUT /api/projets/:id — modifier tout projet (Super Admin).
const EDITABLES = [
  'nom', 'description', 'statut_projet', 'type_action', 'secteur_id', 'bailleur_id',
  'localisation_id', 'montant_engage', 'montant_approuve', 'montant_decaisse',
  'date_debut', 'date_fin_prevue', 'programme', 'code_partenaire', 'partenaire_execution', 'bailleur_principal',
];
const editSchema = z.object({
  nom: z.string().min(3).max(200).optional(),
  description: z.string().max(4000).nullable().optional(),
  statut_projet: z.enum(['Idée', 'Concept note', 'En recherche', 'Approuvé', 'En cours', 'Clôturé']).optional(),
  type_action: z.enum(['Adaptation', 'Atténuation', 'Transversal']).nullable().optional(),
  secteur_id: z.number().int().positive().optional(),
  bailleur_id: z.number().int().positive().nullable().optional(),
  localisation_id: z.number().int().positive().optional(),
  montant_engage: z.number().nonnegative().optional(),
  montant_approuve: z.number().nonnegative().optional(),
  montant_decaisse: z.number().nonnegative().optional(),
  date_debut: z.string().nullable().optional(),
  date_fin_prevue: z.string().nullable().optional(),
  programme: z.string().max(160).nullable().optional(),
  code_partenaire: z.string().max(60).nullable().optional(),
  partenaire_execution: z.string().max(160).nullable().optional(),
  bailleur_principal: z.string().max(160).nullable().optional(),
});
projetsRouter.put('/:id', authenticate, requirePermission('projet:edit:all'), async (req, res) => {
  const parsed = editSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Données invalides.', details: parsed.error.flatten() });
    return;
  }
  const d = parsed.data as Record<string, unknown>;
  const cols = EDITABLES.filter((c) => d[c] !== undefined);
  if (cols.length === 0) {
    res.status(400).json({ error: 'Aucun champ à mettre à jour.' });
    return;
  }
  const set = cols.map((c, i) => `${c} = $${i + 1}`).join(', ');
  const vals = cols.map((c) => d[c]);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const rows = await client.query(
      `UPDATE projets SET ${set} WHERE id = $${cols.length + 1} RETURNING id, nom`,
      [...vals, req.params.id],
    );
    if (rows.rowCount === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Projet introuvable.' });
      return;
    }
    await journaliser(client, {
      table: 'projets',
      enregistrementId: String(req.params.id),
      action: 'MODIFICATION',
      utilisateurId: req.user!.id,
      details: { champs: cols },
    });
    await client.query('COMMIT');
    res.json({ projet: rows.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    if ((err as { code?: string }).code === '23514') {
      res.status(400).json({ error: 'Contrainte violée (cohérence montants ou dates).' });
      return;
    }
    console.error('[projets] Échec édition :', err);
    res.status(500).json({ error: 'Échec de la mise à jour.' });
  } finally {
    client.release();
  }
});

// DELETE /api/projets/:id — supprimer un projet (commentaire de traçabilité obligatoire).
projetsRouter.delete('/:id', authenticate, requirePermission('projet:delete'), async (req, res) => {
  const parsed = z.object({ commentaire: z.string().min(3).max(1000) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Un commentaire de traçabilité (≥ 3 caractères) est obligatoire.' });
    return;
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const rows = await client.query(`DELETE FROM projets WHERE id = $1 RETURNING nom, id_national`, [req.params.id]);
    if (rows.rowCount === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Projet introuvable.' });
      return;
    }
    await journaliser(client, {
      table: 'projets',
      enregistrementId: String(req.params.id),
      action: 'SUPPRESSION',
      utilisateurId: req.user!.id,
      details: { nom: rows.rows[0].nom, id_national: rows.rows[0].id_national, commentaire: parsed.data.commentaire },
    });
    await client.query('COMMIT');
    res.json({ supprime: true });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[projets] Échec suppression :', err);
    res.status(500).json({ error: 'Échec de la suppression.' });
  } finally {
    client.release();
  }
});

// POST /api/projets/:id/nno — attacher/remplacer la lettre NNO (PDF, interne DSO).
projetsRouter.post(
  '/:id/nno',
  authenticate,
  requirePermission('nno:manage'),
  gererUpload(uploadNno.single('nno')),
  async (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Aucun fichier reçu (champ « nno »).' });
      return;
    }
    const rows = await query(
      `UPDATE projets SET nno_fichier_pdf = $1, date_nno = CURRENT_DATE WHERE id = $2 RETURNING id`,
      [req.file.filename, req.params.id],
    );
    if (!rows[0]) {
      res.status(404).json({ error: 'Projet introuvable.' });
      return;
    }
    res.json({ nno_fichier: req.file.filename });
  },
);

// POST /api/projets/:id/nno/validation — valider/rejeter la NNO.
projetsRouter.post('/:id/nno/validation', authenticate, requirePermission('nno:manage'), async (req, res) => {
  const parsed = z.object({ valide: z.boolean() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Champ « valide » (booléen) requis.' });
    return;
  }
  const rows = await query(`UPDATE projets SET nno_validee = $1 WHERE id = $2 RETURNING id, nno_validee`, [
    parsed.data.valide,
    req.params.id,
  ]);
  if (!rows[0]) {
    res.status(404).json({ error: 'Projet introuvable.' });
    return;
  }
  res.json({ projet: rows[0] });
});

// GET /api/projets/:id/nno — télécharge le PDF NNO (interne, jamais public).
projetsRouter.get('/:id/nno', authenticate, requirePermission('nno:manage'), async (req, res) => {
  const rows = await query<{ nno_fichier_pdf: string | null }>(
    `SELECT nno_fichier_pdf FROM projets WHERE id = $1`,
    [req.params.id],
  );
  const fichier = rows[0]?.nno_fichier_pdf;
  if (!fichier) {
    res.status(404).json({ error: 'Aucune lettre NNO attachée.' });
    return;
  }
  res.sendFile(path.join(DOSSIER_NNO, fichier));
});

// --- Correspondances de codes (table gérée par le DSO) ----------------------
projetsRouter.get('/:id/correspondances', authenticate, requirePermission('registre:read'), async (req, res) => {
  const p = await query<{ id_national: string | null }>(`SELECT id_national FROM projets WHERE id = $1`, [req.params.id]);
  if (!p[0]) {
    res.status(404).json({ error: 'Projet introuvable.' });
    return;
  }
  const rows = await query(
    `SELECT id, id_national, code_partenaire, organisme, gere_par_dso, cree_le
       FROM correspondances_codes WHERE id_national = $1 ORDER BY id`,
    [p[0].id_national],
  );
  res.json({ correspondances: rows });
});

projetsRouter.post('/:id/correspondances', authenticate, requirePermission('correspondance:manage'), async (req, res) => {
  const parsed = z
    .object({ code_partenaire: z.string().min(1).max(60), organisme: z.string().max(160).optional() })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Code partenaire requis.' });
    return;
  }
  const p = await query<{ id_national: string | null }>(`SELECT id_national FROM projets WHERE id = $1`, [req.params.id]);
  if (!p[0]?.id_national) {
    res.status(409).json({ error: "Le projet n'a pas encore d'ID national." });
    return;
  }
  try {
    const rows = await query(
      `INSERT INTO correspondances_codes (id_national, code_partenaire, organisme, gere_par_dso)
       VALUES ($1, $2, $3, TRUE) RETURNING id, id_national, code_partenaire, organisme`,
      [p[0].id_national, parsed.data.code_partenaire, parsed.data.organisme ?? null],
    );
    res.status(201).json({ correspondance: rows[0] });
  } catch (e) {
    if ((e as { code?: string }).code === '23505') {
      res.status(409).json({ error: 'Cette correspondance existe déjà.' });
      return;
    }
    throw e;
  }
});

projetsRouter.delete('/:id/correspondances/:cid', authenticate, requirePermission('correspondance:manage'), async (req, res) => {
  const rows = await query(`DELETE FROM correspondances_codes WHERE id = $1 RETURNING id`, [req.params.cid]);
  if (!rows[0]) {
    res.status(404).json({ error: 'Correspondance introuvable.' });
    return;
  }
  res.json({ supprime: true });
});
