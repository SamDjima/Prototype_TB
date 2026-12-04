// =============================================================================
// Suivi des projets — mises à jour libres, datées, sans limite de nombre (§7).
// Routes conservées sous /api/suivi pour la continuité du frontend.
// =============================================================================
import { Router } from 'express';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { pool, query } from '../db.js';
import { authenticate, requirePermission } from '../middleware/auth.js';
import { hasPermission } from '../rbac.js';
import { journaliser } from '../audit.js';
import {
  acteurWorkflow,
  chargerActeur,
  estMembreEntite,
  perimetreProjets,
  raccourciDso,
  type ActeurDb,
} from '../acces.js';
import { notifierDecision, synchroniserValidations } from '../notifications.js';
import { appliquerMiseAJour, controlerCoherence, lireValeursProjet } from '../miseAJour.js';
import { avecTransaction } from '../transaction.js';
import {
  SQL_FINANCEMENTS_JSON, SQL_LOCALISATIONS_JSON, ligneFinancementMajSchema, localisationsSchema,
} from '../financement.js';
import {
  CHAMPS_MRV,
  MOTIF_MIN,
  calculerTypeMaj,
  verifierTransitionMaj,
  type ActionMaj,
  type StatutMaj,
} from '../workflow.js';

export const suiviRouter = Router();

const dateIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const texte = (max: number) => z.string().max(max).nullable().optional();

// Valeurs proposées : liste blanche stricte (§11). Toute clé inconnue est refusée.
const valeursSchema = z
  .object({
    // Libres
    date_debut: dateIso.nullable().optional(),
    date_fin_prevue: dateIso.nullable().optional(),
    avancement_pct: z.number().min(0).max(100).optional(),
    nom: z.string().min(3).max(200).optional(),
    description: texte(4000),
    beneficiaire: texte(200),
    referent_nom: texte(160),
    referent_tel: texte(40),
    referent_email: texte(160),
    partenaire_execution: texte(160),
    programme: texte(160),
    resultats_attendus: texte(4000),
    recommandations: texte(4000),
    sources_biblio: texte(4000),
    // Soumis à validation
    // Liste COMPLÈTE des bailleurs (ajout / retrait d'un cofinanceur, principal, montants).
    financements: z.array(ligneFinancementMajSchema).max(20).optional(),
    localisations: localisationsSchema.optional(),
    statut_projet: z.enum(['Idée', 'Concept note', 'En recherche', 'Approuvé', 'En cours', 'Clôturé']).optional(),
    pipeline: z.enum(['actif_finance', 'amont_non_finance']).optional(),
    est_fvc: z.boolean().optional(),
    est_redd: z.boolean().optional(),
    secteur_id: z.number().int().positive().optional(),
    type_action: z.enum(['Adaptation', 'Atténuation', 'Transversal']).nullable().optional(),
  })
  .strict();

const mrvSchema = z
  .object({
    co2_evite_tco2: z.number().nonnegative().nullable().optional(),
    superficie_ha: z.number().nonnegative().nullable().optional(),
    beneficiaires_directs: z.number().int().nonnegative().nullable().optional(),
    beneficiaires_femmes: z.number().int().nonnegative().nullable().optional(),
  })
  .strict();

const majSchema = z.object({
  date_effet: dateIso,
  valeurs: valeursSchema.default({}),
  mrv: mrvSchema.nullable().optional(),
  narration_avancement: texte(4000),
  narration_difficultes: texte(4000),
  narration_mesures: texte(4000),
});

// Colonnes de liste (statut, période, auteur, projet).
const COLONNES_LISTE = `
  m.id, m.projet_id, p.code_projet, p.nom AS projet_nom, p.institution_id,
  to_char(m.date_effet, 'YYYY-MM-DD') AS date_effet, m.annee, m.semestre, m.type, m.statut,
  m.sans_validation_entite, m.auteur_id, ua.prenom || ' ' || ua.nom AS auteur_nom,
  to_char(m.date_soumission, 'YYYY-MM-DD') AS date_soumission,
  to_char(m.date_validation_dso, 'YYYY-MM-DD') AS date_validation_dso,
  m.motif_rejet, m.valeurs_proposees,
  (mrv.id IS NOT NULL) AS a_mrv`;
const JOINTURES_LISTE = `
  FROM mises_a_jour m
  JOIN projets p ON p.id = m.projet_id
  LEFT JOIN utilisateurs ua ON ua.id = m.auteur_id
  LEFT JOIN indicateurs_mrv mrv ON mrv.mise_a_jour_id = m.id`;

// Les brouillons ne sont visibles que de leur auteur.
const visibiliteBrouillon = (idx: number) => `(m.statut <> 'brouillon' OR m.auteur_id = $${idx}::uuid)`;

// GET /api/suivi — mises à jour du périmètre (?statut=, ?projet_id=).
suiviRouter.get('/', authenticate, requirePermission('registre:read'), async (req, res) => {
  const user = req.user!;
  const params: unknown[] = [];
  const conds = [perimetreProjets(user, params)];
  params.push(user.id);
  conds.push(visibiliteBrouillon(params.length));
  // Bailleur / Consultation : uniquement ce qui est publié ou validé.
  if (!hasPermission(user.role, 'registre:read:all') && !hasPermission(user.role, 'registre:read:own')) {
    conds.push(`m.statut IN ('publiee', 'validee')`);
  }
  if (typeof req.query.statut === 'string') {
    params.push(req.query.statut);
    conds.push(`m.statut::text = $${params.length}`);
  }
  if (typeof req.query.projet_id === 'string' && /^[0-9a-f-]{36}$/i.test(req.query.projet_id)) {
    params.push(req.query.projet_id);
    conds.push(`m.projet_id = $${params.length}`);
  }
  const rows = await query(
    `SELECT ${COLONNES_LISTE} ${JOINTURES_LISTE}
      WHERE ${conds.join(' AND ')}
      ORDER BY m.date_effet DESC, m.cree_le DESC`,
    params,
  );
  res.json({ mises_a_jour: rows, count: rows.length });
});

// GET /api/suivi/a-traiter — mises à jour qui attendent MON action (validation) ou mes brouillons / rejets.
suiviRouter.get('/a-traiter', authenticate, async (req, res) => {
  const user = req.user!;
  const conds: string[] = [];
  if (hasPermission(user.role, 'suivi:validate:entite')) {
    conds.push(`(m.statut = 'en_attente_entite' AND m.auteur_id IS DISTINCT FROM $1
      AND p.institution_id = (SELECT institution_id FROM utilisateurs WHERE id = $1 AND actif))`);
  }
  if (hasPermission(user.role, 'suivi:validate:dso')) conds.push(`m.statut = 'en_attente_dso'`);
  if (hasPermission(user.role, 'suivi:create')) conds.push(`(m.statut IN ('brouillon', 'rejetee') AND m.auteur_id = $1)`);
  if (conds.length === 0) {
    res.json({ mises_a_jour: [] });
    return;
  }
  const rows = await query(
    `SELECT ${COLONNES_LISTE} ${JOINTURES_LISTE} WHERE ${conds.join(' OR ')} ORDER BY m.modifie_le DESC`,
    conds.some((c) => c.includes('$1')) ? [user.id] : [],
  );
  res.json({ mises_a_jour: rows });
});

// GET /api/suivi/projets-suivables — projets actifs de mon entité, avec leurs valeurs validées.
suiviRouter.get('/projets-suivables', authenticate, requirePermission('suivi:create'), async (req, res) => {
  const rows = await query(
    `SELECT p.id, p.nom, p.code_projet, p.statut_projet, p.pipeline, p.type_action,
            p.secteur_id, p.localisation_id, p.bailleur_id, b.code AS bailleur_code, p.est_fvc, p.est_redd,
            ${SQL_FINANCEMENTS_JSON} AS financements, ${SQL_LOCALISATIONS_JSON} AS localisations,
            p.montant_engage, p.montant_approuve, p.montant_decaisse, p.avancement_pct,
            p.co2_evite_tco2, p.superficie_ha, p.beneficiaires_directs, p.beneficiaires_femmes,
            p.description, p.beneficiaire, p.referent_nom, p.referent_tel, p.referent_email,
            p.partenaire_execution, p.programme, p.resultats_attendus, p.recommandations, p.sources_biblio,
            p.nno_requise, p.nno_validee,
            to_char(p.date_debut, 'YYYY-MM-DD')      AS date_debut,
            to_char(p.date_fin_prevue, 'YYYY-MM-DD') AS date_fin_prevue
       FROM projets p
       LEFT JOIN bailleurs b ON b.id = p.bailleur_id
      WHERE p.statut_registre = 'Actif'
        AND p.institution_id = (SELECT institution_id FROM utilisateurs
                                 WHERE id = $1 AND actif AND role IN ('declarant', 'validateur'))
      ORDER BY p.code_projet`,
    [req.user!.id],
  );
  res.json({ projets: rows });
});

// GET /api/suivi/:id — détail d'une mise à jour (L10) : valeurs avant / après, circuit, historique.
suiviRouter.get('/:id', authenticate, requirePermission('registre:read'), async (req, res) => {
  const user = req.user!;
  const params: unknown[] = [];
  const where = perimetreProjets(user, params);
  params.push(req.params.id);
  const idIdx = params.length;
  params.push(user.id);
  const rows = await query(
    `SELECT m.*, to_char(m.date_effet, 'YYYY-MM-DD') AS date_effet,
            p.code_projet, p.nom AS projet_nom, p.institution_id, p.statut_registre,
            i.nom AS institution_nom,
            ua.prenom || ' ' || ua.nom AS auteur_nom,
            ue.prenom || ' ' || ue.nom AS valide_entite_nom,
            ud.prenom || ' ' || ud.nom AS valide_dso_nom,
            ur.prenom || ' ' || ur.nom AS rejete_nom,
            mrv.co2_evite_tco2 AS mrv_co2_evite_tco2, mrv.superficie_ha AS mrv_superficie_ha,
            mrv.beneficiaires_directs AS mrv_beneficiaires_directs, mrv.beneficiaires_femmes AS mrv_beneficiaires_femmes,
            mrv.verifie AS mrv_verifie
       FROM mises_a_jour m
       JOIN projets p ON p.id = m.projet_id
       JOIN institutions i ON i.id = p.institution_id
       LEFT JOIN utilisateurs ua ON ua.id = m.auteur_id
       LEFT JOIN utilisateurs ue ON ue.id = m.valide_entite_par
       LEFT JOIN utilisateurs ud ON ud.id = m.valide_dso_par
       LEFT JOIN utilisateurs ur ON ur.id = m.rejete_par
       LEFT JOIN indicateurs_mrv mrv ON mrv.mise_a_jour_id = m.id
      WHERE m.id = $${idIdx} AND ${where} AND ${visibiliteBrouillon(idIdx + 1)}`,
    params,
  );
  const maj = rows[0];
  if (!maj) {
    res.status(404).json({ error: 'Mise à jour introuvable ou hors de votre périmètre.' });
    return;
  }
  const acteur = await chargerActeur(pool, user);
  const membre = acteur ? estMembreEntite(acteur, maj.institution_id as string) : false;
  const voitCircuit = hasPermission(user.role, 'registre:read:all') || membre;
  if (!voitCircuit && !['publiee', 'validee'].includes(maj.statut as string)) {
    res.status(404).json({ error: 'Mise à jour introuvable ou hors de votre périmètre.' });
    return;
  }
  // Valeurs validées actuelles du projet : référence « avant » tant que la mise à jour n'est pas appliquée.
  const client = await pool.connect();
  let courant: Record<string, unknown>;
  try {
    courant = await lireValeursProjet(client, maj.projet_id as string);
  } finally {
    client.release();
  }
  const historique = voitCircuit
    ? await query(
        `SELECT h.action, h.ancien_statut, h.nouveau_statut, h.details, h.cree_le, u.prenom, u.nom
           FROM historique h LEFT JOIN utilisateurs u ON u.id = h.utilisateur_id
          WHERE h.table_concernee = 'mises_a_jour' AND h.enregistrement_id = $1
          ORDER BY h.cree_le`,
        [req.params.id],
      )
    : [];
  res.json({ mise_a_jour: maj, valeurs_actuelles: courant, historique, membre_entite: membre });
});

// --- Création / modification d'un brouillon ---------------------------------
async function enregistrerMrv(client: PoolClient, majId: string, projetId: string, mrv: Record<string, unknown> | null | undefined) {
  const vide = !mrv || CHAMPS_MRV.every((c) => mrv[c] === undefined || mrv[c] === null);
  if (vide) {
    await client.query(`DELETE FROM indicateurs_mrv WHERE mise_a_jour_id = $1`, [majId]);
    return;
  }
  await client.query(
    `INSERT INTO indicateurs_mrv (mise_a_jour_id, projet_id, co2_evite_tco2, superficie_ha, beneficiaires_directs, beneficiaires_femmes)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (mise_a_jour_id) DO UPDATE SET
       co2_evite_tco2 = EXCLUDED.co2_evite_tco2, superficie_ha = EXCLUDED.superficie_ha,
       beneficiaires_directs = EXCLUDED.beneficiaires_directs, beneficiaires_femmes = EXCLUDED.beneficiaires_femmes`,
    [majId, projetId, mrv!.co2_evite_tco2 ?? null, mrv!.superficie_ha ?? null,
     mrv!.beneficiaires_directs ?? null, mrv!.beneficiaires_femmes ?? null],
  );
}

// Le projet doit être actif et appartenir à l'entité de l'acteur.
async function projetModifiable(client: PoolClient, acteur: ActeurDb, projetId: string): Promise<string | null> {
  const r = await client.query(`SELECT institution_id, statut_registre FROM projets WHERE id = $1`, [projetId]);
  const p = r.rows[0];
  if (!p || !estMembreEntite(acteur, p.institution_id)) return 'Ce projet n’appartient pas à votre entité.';
  if (p.statut_registre !== 'Actif') return 'Seul un projet intégré au registre (Actif) peut être mis à jour.';
  return null;
}

// POST /api/suivi — nouvelle mise à jour (brouillon).
suiviRouter.post('/', authenticate, requirePermission('suivi:create'), async (req, res) => {
  const parsed = majSchema.extend({ projet_id: z.string().uuid() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Données invalides.', details: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  await avecTransaction(res, req.user, async (client, acteur) => {
    const refus = await projetModifiable(client, acteur, d.projet_id);
    if (refus) {
      res.status(403).json({ error: refus });
      return;
    }
    const { rows } = await client.query(
      `INSERT INTO mises_a_jour
         (projet_id, date_effet, valeurs_proposees, narration_avancement, narration_difficultes, narration_mesures, auteur_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [d.projet_id, d.date_effet, JSON.stringify(d.valeurs), d.narration_avancement ?? null,
       d.narration_difficultes ?? null, d.narration_mesures ?? null, acteur.id],
    );
    const id = rows[0].id as string;
    await enregistrerMrv(client, id, d.projet_id, d.mrv);
    await journaliser(client, {
      table: 'mises_a_jour', enregistrementId: id, action: 'CREATION', utilisateurId: acteur.id,
      nouveauStatut: 'brouillon', details: { projet_id: d.projet_id, date_effet: d.date_effet },
    });
    res.status(201).json({ mise_a_jour: { id, statut: 'brouillon' } });
  }, 'suivi');
});

// PUT /api/suivi/:id — l'auteur modifie son brouillon (une mise à jour rejetée repasse en brouillon).
suiviRouter.put('/:id', authenticate, requirePermission('suivi:create'), async (req, res) => {
  const parsed = majSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Données invalides.', details: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  await avecTransaction(res, req.user, async (client, acteur) => {
    const cur = await client.query(`SELECT id, projet_id, statut, auteur_id FROM mises_a_jour WHERE id = $1 FOR UPDATE`, [req.params.id]);
    const m = cur.rows[0];
    if (!m || m.auteur_id !== acteur.id) {
      res.status(404).json({ error: 'Mise à jour introuvable.' });
      return;
    }
    if (m.statut !== 'brouillon' && m.statut !== 'rejetee') {
      res.status(409).json({ error: 'Seul un brouillon ou une mise à jour rejetée peut être modifié.' });
      return;
    }
    const refus = await projetModifiable(client, acteur, m.projet_id);
    if (refus) {
      res.status(403).json({ error: refus });
      return;
    }
    await client.query(
      `UPDATE mises_a_jour SET date_effet = $1, valeurs_proposees = $2, narration_avancement = $3,
              narration_difficultes = $4, narration_mesures = $5, statut = 'brouillon', type = NULL
        WHERE id = $6`,
      [d.date_effet, JSON.stringify(d.valeurs), d.narration_avancement ?? null, d.narration_difficultes ?? null,
       d.narration_mesures ?? null, m.id],
    );
    await enregistrerMrv(client, m.id, m.projet_id, d.mrv);
    await journaliser(client, {
      table: 'mises_a_jour', enregistrementId: m.id, action: 'MODIFICATION', utilisateurId: acteur.id,
      ancienStatut: m.statut, nouveauStatut: 'brouillon', details: { date_effet: d.date_effet },
    });
    res.json({ mise_a_jour: { id: m.id, statut: 'brouillon' } });
  }, 'suivi');
});

// DELETE /api/suivi/:id — l'auteur abandonne son brouillon.
suiviRouter.delete('/:id', authenticate, requirePermission('suivi:create'), async (req, res) => {
  await avecTransaction(res, req.user, async (client, acteur) => {
    const r = await client.query(
      `DELETE FROM mises_a_jour WHERE id = $1 AND auteur_id = $2 AND statut IN ('brouillon', 'rejetee') RETURNING projet_id`,
      [req.params.id, acteur.id],
    );
    if (!r.rows[0]) {
      res.status(404).json({ error: 'Brouillon introuvable.' });
      return;
    }
    await journaliser(client, {
      table: 'mises_a_jour', enregistrementId: String(req.params.id), action: 'SUPPRESSION', utilisateurId: acteur.id,
      details: { projet_id: r.rows[0].projet_id },
    });
    res.json({ supprime: true });
  }, 'suivi');
});

// --- Transitions du circuit (§7.2) ------------------------------------------
const transitionSchema = z.object({
  action: z.enum(['soumettre', 'valider-entite', 'valider-dso', 'rejeter']),
  motif: z.string().trim().max(1000).optional(),
});

suiviRouter.post('/:id/transition', authenticate, async (req, res) => {
  const parsed = transitionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Action invalide.' });
    return;
  }
  const action = parsed.data.action as ActionMaj;
  const motif = parsed.data.motif ?? '';
  if (action === 'rejeter' && motif.length < MOTIF_MIN) {
    res.status(400).json({ error: `Un motif de rejet d’au moins ${MOTIF_MIN} caractères est obligatoire.` });
    return;
  }

  await avecTransaction(res, req.user, async (client, acteur) => {
    const cur = await client.query(
      `SELECT m.id, m.projet_id, m.statut, m.auteur_id, m.valeurs_proposees, p.institution_id, p.code_projet, p.nom
         FROM mises_a_jour m JOIN projets p ON p.id = m.projet_id
        WHERE m.id = $1 FOR UPDATE OF m`,
      [req.params.id],
    );
    const maj = cur.rows[0];
    if (!maj) {
      res.status(404).json({ error: 'Mise à jour introuvable.' });
      return;
    }

    // Type (libre / soumise) recalculé à la soumission au regard des valeurs validées actuelles.
    const courant = await lireValeursProjet(client, maj.projet_id);
    const mrvRow = await client.query(
      `SELECT ${CHAMPS_MRV.join(', ')} FROM indicateurs_mrv WHERE mise_a_jour_id = $1`,
      [maj.id],
    );
    const mrv = mrvRow.rows[0] ?? null;
    const type = calculerTypeMaj(maj.valeurs_proposees ?? {}, mrv, courant);
    const raccourci = action === 'soumettre' && maj.auteur_id ? await raccourciDso(client, maj.institution_id, maj.auteur_id) : false;

    if (action === 'soumettre') {
      if ((await projetModifiable(client, acteur, maj.projet_id)) !== null) {
        res.status(403).json({ error: 'Ce projet n’est plus modifiable par votre entité.' });
        return;
      }
      const incoherence = controlerCoherence(type === 'soumise' ? maj.valeurs_proposees ?? {} : {}, mrv, courant);
      if (incoherence) {
        res.status(400).json({ error: incoherence });
        return;
      }
    }

    const verif = verifierTransitionMaj(
      action,
      { statut: maj.statut as StatutMaj, auteurId: maj.auteur_id, type, raccourciDso: raccourci },
      acteurWorkflow(acteur, maj.institution_id),
    );
    if (!verif.ok) {
      res.status(verif.code).json({ error: verif.erreur });
      return;
    }

    switch (action) {
      case 'soumettre':
        await client.query(
          `UPDATE mises_a_jour SET statut = $1, type = $2, sans_validation_entite = $3, date_soumission = now(),
                  valide_entite_par = NULL, date_validation_entite = NULL,
                  rejete_par = NULL, date_rejet = NULL, motif_rejet = NULL
            WHERE id = $4`,
          [verif.vers, type, verif.sansValidationEntite ?? false, maj.id],
        );
        break;
      case 'valider-entite':
        await client.query(
          `UPDATE mises_a_jour SET statut = 'en_attente_dso', valide_entite_par = $1, date_validation_entite = now() WHERE id = $2`,
          [acteur.id, maj.id],
        );
        break;
      case 'valider-dso':
        await client.query(
          `UPDATE mises_a_jour SET statut = 'validee', valide_dso_par = $1, date_validation_dso = now() WHERE id = $2`,
          [acteur.id, maj.id],
        );
        break;
      case 'rejeter':
        await client.query(
          `UPDATE mises_a_jour SET statut = 'rejetee', rejete_par = $1, date_rejet = now(), motif_rejet = $2 WHERE id = $3`,
          [acteur.id, motif, maj.id],
        );
        break;
    }

    // Application au projet : publication (champs libres) ou validation (tout).
    if (verif.appliquer) {
      await appliquerMiseAJour(client, { id: maj.id, projet_id: maj.projet_id, valeurs_proposees: maj.valeurs_proposees ?? {} },
        verif.vers === 'validee', acteur.id);
    }

    await journaliser(client, {
      table: 'mises_a_jour', enregistrementId: maj.id,
      action: action === 'rejeter' ? 'REJET' : verif.vers === 'publiee' ? 'PUBLICATION' : action === 'soumettre' ? 'CHANGEMENT_STATUT' : 'VALIDATION',
      utilisateurId: acteur.id, ancienStatut: maj.statut, nouveauStatut: verif.vers,
      details: {
        action, type, code_projet: maj.code_projet,
        motif: action === 'rejeter' ? motif : undefined,
        sans_validation_entite: verif.sansValidationEntite ?? undefined,
        niveau: verif.niveau,
      },
    });

    if (action === 'rejeter' || verif.vers === 'validee') {
      await notifierDecision(client, {
        destinataireId: maj.auteur_id,
        cle: `decision:maj:${maj.id}:${verif.vers}:${Date.now()}`,
        titre: action === 'rejeter' ? `Mise à jour rejetée — ${maj.code_projet}` : `Mise à jour validée — ${maj.code_projet}`,
        message: action === 'rejeter'
          ? `Votre mise à jour du projet « ${maj.nom} » vous est renvoyée. Motif : ${motif}`
          : `Votre mise à jour du projet « ${maj.nom} » a été validée : le registre est à jour.`,
        lien: `/suivi/${maj.id}`,
        projetId: maj.projet_id,
        miseAJourId: maj.id,
      });
    }
    await synchroniserValidations(client);

    res.json({
      mise_a_jour: { id: maj.id, statut: verif.vers, type },
      ...(verif.vers === 'publiee' ? { information: 'Champs libres uniquement : mise à jour publiée sans validation.' } : {}),
      ...(verif.sansValidationEntite ? { information: 'Mise à jour transmise directement au DSO (sans validation entité).' } : {}),
    });
  }, 'suivi');
});
