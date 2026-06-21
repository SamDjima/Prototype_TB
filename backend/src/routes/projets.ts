import { Router } from 'express';
import { z } from 'zod';
import { pool, query } from '../db.js';
import { authenticate, requirePermission } from '../middleware/auth.js';
import { hasPermission } from '../rbac.js';
import { journaliser } from '../audit.js';
import {
  verifierTransition,
  formaterIdNational,
  nnoEstRequise,
  type ActionWorkflow,
  type StatutRegistre,
} from '../workflow.js';

export const projetsRouter = Router();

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

// GET /api/projets/:id — détail d'un projet.
projetsRouter.get('/:id', authenticate, requirePermission('registre:read'), async (req, res) => {
  const rows = await query(
    `SELECT p.*, s.nom AS secteur_nom, b.code AS bailleur_code,
            l.province, i.nom AS institution_nom
       FROM projets p
       JOIN secteurs s     ON s.id = p.secteur_id
       JOIN localisation l ON l.id = p.localisation_id
       JOIN institutions i ON i.id = p.institution_id
       LEFT JOIN bailleurs b ON b.id = p.bailleur_id
      WHERE p.id = $1`,
    [req.params.id],
  );
  if (!rows[0]) {
    res.status(404).json({ error: 'Projet introuvable.' });
    return;
  }
  const projet = rows[0] as Record<string, unknown>;
  // Les champs NNO internes ne sont visibles que des profils habilités (DSO/admin).
  if (!hasPermission(req.user!.role, 'nno:manage')) {
    delete projet.nno_fichier_pdf;
    delete projet.date_nno;
  }
  res.json({ projet });
});

// --- Création (Workflow 1, étape Brouillon) --------------------------------
const creationSchema = z.object({
  nom: z.string().min(3).max(200),
  description: z.string().max(4000).optional(),
  pipeline: z.enum(['actif', 'amont']),
  statut_projet: z.enum(['Idée', 'Concept note', 'En recherche', 'Approuvé', 'En cours', 'Clôturé']),
  type_action: z.enum(['Adaptation', 'Mitigation', 'Mixte']).nullable().optional(),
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
  if (d.pipeline === 'actif' && !d.bailleur_id) {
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
