import { Router, type RequestHandler } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { pool, query } from '../db.js';
import { authenticate, requirePermission } from '../middleware/auth.js';
import { hasPermission } from '../rbac.js';
import { journaliser } from '../audit.js';
import { uploadNno, DOSSIER_NNO } from '../upload.js';
import {
  acteurWorkflow,
  chargerActeur,
  estMembreEntite,
  masquerNnoInterne,
  perimetreProjets,
  raccourciDso,
  type ActeurDb,
} from '../acces.js';
import { notifierDecision, synchroniserValidations } from '../notifications.js';
import { avecTransaction } from '../transaction.js';
import {
  SQL_FINANCEMENTS_JSON, SQL_LOCALISATIONS_JSON,
  controlerFinancements, controlerLocalisations, ecrireFinancements, ecrireLocalisations,
  incoherencesFinancements, incoherencesLocalisations,
  ligneFinancementSchema, lireFinancements, localisationsSchema,
  type LigneFinancement, type Localisations,
} from '../financement.js';
import { nnoRequisePourBailleurs } from '../miseAJour.js';
import {
  MOTIF_MIN,
  libelleEtatProjet,
  verifierTransitionProjet,
  type ActionProjet,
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

// Sous-requête : le projet a-t-il fait l'objet d'une prolongation ?
const SQL_PROLONGE = `EXISTS (
  SELECT 1 FROM historique h
   WHERE h.table_concernee = 'projets' AND h.enregistrement_id = p.id::text
     AND h.action = 'MODIFICATION' AND h.details->>'motif' = 'Prolongation projet'
)`;

// Colonnes communes du registre (aucun champ NNO interne).
const COLONNES_REGISTRE = `
  p.id, p.code_projet, p.nom, p.pipeline, p.statut_projet, p.statut_registre,
  (p.date_soumission IS NOT NULL) AS soumis, p.sans_validation_entite,
  p.type_action, p.annee_declaration, p.institution_id, i.nom AS institution_nom,
  s.nom AS secteur, b.code AS bailleur, l.province,
  p.montant_engage, p.montant_approuve, p.montant_decaisse, p.avancement_pct,
  p.partenaire_execution, p.programme, p.code_partenaire,
  p.nno_requise, p.nno_validee, (p.nno_fichier_pdf IS NOT NULL) AS nno_fournie,
  p.est_gcf, p.est_redd, p.cree_par,
  to_char(p.date_debut, 'YYYY-MM-DD')      AS date_debut,
  to_char(p.date_fin_prevue, 'YYYY-MM-DD') AS date_fin_prevue,
  ${SQL_PROLONGE} AS prolonge,
  es.etat AS etat_suivi,
  p.est_national, ${SQL_FINANCEMENTS_JSON} AS financements, ${SQL_LOCALISATIONS_JSON} AS localisations`;

const JOINTURES_REGISTRE = `
  FROM projets p
  JOIN secteurs s     ON s.id = p.secteur_id
  LEFT JOIN localisation l ON l.id = p.localisation_id
  JOIN institutions i ON i.id = p.institution_id
  LEFT JOIN bailleurs b ON b.id = p.bailleur_id
  LEFT JOIN v_projets_etat_suivi es ON es.projet_id = p.id`;

// GET /api/projets — registre filtré selon le périmètre du profil.
projetsRouter.get('/', authenticate, requirePermission('registre:read'), async (req, res) => {
  const params: unknown[] = [];
  const where = perimetreProjets(req.user!, params);
  const rows = await query(
    `SELECT ${COLONNES_REGISTRE} ${JOINTURES_REGISTRE} WHERE ${where} ORDER BY p.code_projet`,
    params,
  );
  res.json({ projets: rows, count: rows.length });
});

// GET /api/projets/a-traiter — projets qui attendent une action de l'utilisateur.
projetsRouter.get('/a-traiter', authenticate, async (req, res) => {
  const user = req.user!;
  const conditions: string[] = [];
  const params: unknown[] = [user.id];
  if (hasPermission(user.role, 'projet:validate:tech')) {
    conditions.push(`(p.statut_registre = 'Brouillon' AND p.date_soumission IS NOT NULL
      AND p.cree_par IS DISTINCT FROM $1
      AND p.institution_id = (SELECT institution_id FROM utilisateurs WHERE id = $1 AND actif))`);
  }
  if (hasPermission(user.role, 'projet:validate:nat')) {
    conditions.push(`p.statut_registre IN ('Validé tech.', 'En attente NNO', 'Validé nat.')`);
  }
  if (hasPermission(user.role, 'projet:create')) {
    // Brouillons de l'auteur (dont les dossiers rejetés à corriger).
    conditions.push(`(p.statut_registre = 'Brouillon' AND p.date_soumission IS NULL AND p.cree_par = $1)`);
  }
  if (conditions.length === 0) {
    res.json({ projets: [] });
    return;
  }
  // $1 n'est transmis que s'il figure dans la requête (sinon PostgreSQL refuse le paramètre).
  const rows = await query(
    `SELECT ${COLONNES_REGISTRE}, p.motif_rejet ${JOINTURES_REGISTRE}
      WHERE ${conditions.join(' OR ')} ORDER BY p.modifie_le DESC`,
    conditions.some((c) => c.includes('$1')) ? params : [],
  );
  res.json({ projets: rows });
});

// GET /api/projets/kpi — agrégats globaux (profils à lecture globale uniquement).
projetsRouter.get('/kpi', authenticate, requirePermission('registre:read:all'), async (_req, res) => {
  const [kpi] = await query(`SELECT * FROM v_kpi_global`);
  const [nno] = await query(`SELECT * FROM v_kpi_nno`);
  res.json({ kpi, nno });
});

// GET /api/projets/nno-sources — projets dont la NNO est validée, réutilisables pour un
// dépôt direct « même périmètre » (DSO / Admin).
projetsRouter.get('/nno-sources', authenticate, requirePermission('nno:manage'), async (_req, res) => {
  const projets = await query(
    `SELECT p.id, p.code_projet, p.nom, to_char(p.date_nno, 'YYYY-MM-DD') AS date_nno, i.nom AS institution
       FROM projets p JOIN institutions i ON i.id = p.institution_id
      WHERE p.nno_validee AND p.nno_fichier_pdf IS NOT NULL
      ORDER BY p.code_projet`,
  );
  res.json({ projets });
});

// GET /api/projets/dataset — données du tableau de bord (périmètre RBAC, projets actifs).
projetsRouter.get('/dataset', authenticate, requirePermission('dashboard:read'), async (req, res) => {
  const params: unknown[] = [];
  const where = perimetreProjets(req.user!, params);
  const projets = await query(
    `SELECT p.id, p.code_projet, p.nom, p.pipeline, p.statut_registre, p.statut_projet, p.type_action,
            p.secteur_id, p.bailleur_id, p.localisation_id, p.institution_id, p.annee_declaration,
            p.montant_engage, p.montant_approuve, p.montant_decaisse, p.avancement_pct,
            p.co2_evite_tco2, p.superficie_ha, p.beneficiaires_directs, p.beneficiaires_femmes,
            p.est_gcf, p.est_redd, p.nno_requise, p.nno_validee, (p.nno_fichier_pdf IS NOT NULL) AS nno_fournie,
            (p.date_soumission IS NOT NULL) AS soumis,
            to_char(p.date_publication, 'YYYY-MM-DD') AS date_publication,
            to_char(p.date_fin_prevue, 'YYYY-MM-DD') AS date_fin_prevue, ${SQL_PROLONGE} AS prolonge,
            s.nom AS secteur, s.couleur AS secteur_couleur, b.code AS bailleur, l.province,
            es.etat AS etat_suivi, p.est_national,
            ${SQL_FINANCEMENTS_JSON} AS financements, ${SQL_LOCALISATIONS_JSON} AS localisations
       ${JOINTURES_REGISTRE}
      WHERE ${where}
      ORDER BY p.code_projet`,
    params,
  );
  // Mises à jour validées (actualisations), datées par leur validation DSO.
  const params2: unknown[] = [];
  const where2 = perimetreProjets(req.user!, params2);
  const actualisations = await query(
    `SELECT m.projet_id, m.id, to_char(m.date_validation_dso, 'YYYY-MM-DD') AS date_validation,
            date_part('year', m.date_validation_dso)::int AS annee,
            (CASE WHEN date_part('month', m.date_validation_dso) <= 6 THEN 1 ELSE 2 END) AS semestre
       FROM mises_a_jour m JOIN projets p ON p.id = m.projet_id
      WHERE m.statut = 'validee' AND ${where2}
      ORDER BY m.date_validation_dso`,
    params2,
  );
  const params3: unknown[] = [];
  const where3 = perimetreProjets(req.user!, params3);
  const instantanes = await query(
    `SELECT i.projet_id, i.annee, i.semestre, i.etat, i.nb_maj_validees,
            i.montant_engage, i.montant_approuve, i.montant_decaisse, i.avancement_pct,
            i.co2_evite_tco2, i.superficie_ha, i.beneficiaires_directs,
            i.financements, i.localisations, i.est_national
       FROM instantanes_semestriels i JOIN projets p ON p.id = i.projet_id
      WHERE ${where3}
      ORDER BY i.annee, i.semestre`,
    params3,
  );
  const [entites] = await query(
    `SELECT count(*) FILTER (WHERE candidate_accreditation)::int AS candidates,
            count(*) FILTER (WHERE statut_accreditee)::int      AS accreditees
       FROM institutions WHERE statut = 'Validée'`,
  );
  res.json({ projets, actualisations, instantanes, entites });
});

// GET /api/projets/:id — fiche projet (périmètre RBAC ; NNO interne masquée selon le profil).
projetsRouter.get('/:id', authenticate, requirePermission('registre:read'), async (req, res) => {
  const user = req.user!;
  const params: unknown[] = [];
  const where = perimetreProjets(user, params);
  params.push(req.params.id);
  const rows = await query(
    `SELECT p.*, s.nom AS secteur_nom, b.code AS bailleur_code, b.nom AS bailleur_nom,
            l.province, l.chef_lieu, i.nom AS institution_nom,
            (p.date_soumission IS NOT NULL) AS soumis,
            ua.prenom || ' ' || ua.nom AS auteur_nom,
            ua.email AS auteur_email, ua.telephone AS auteur_tel, ua.fonction AS auteur_fonction,
            ue.prenom || ' ' || ue.nom AS valide_entite_nom,
            un.prenom || ' ' || un.nom AS valide_nat_nom,
            ur.prenom || ' ' || ur.nom AS rejete_nom,
            ud.prenom || ' ' || ud.nom AS validateur_designe_nom,
            ${SQL_PROLONGE} AS prolonge,
            es.etat AS etat_suivi,
            to_char(p.date_debut, 'YYYY-MM-DD')      AS date_debut,
            to_char(p.date_fin_prevue, 'YYYY-MM-DD') AS date_fin_prevue,
            ${SQL_FINANCEMENTS_JSON} AS financements, ${SQL_LOCALISATIONS_JSON} AS localisations,
            (SELECT code_projet FROM projets src WHERE src.id = p.nno_source_projet_id) AS nno_source_code
       FROM projets p
       JOIN secteurs s      ON s.id = p.secteur_id
       LEFT JOIN localisation l  ON l.id = p.localisation_id
       JOIN institutions i  ON i.id = p.institution_id
       LEFT JOIN bailleurs b      ON b.id = p.bailleur_id
       LEFT JOIN utilisateurs ua  ON ua.id = p.cree_par
       LEFT JOIN utilisateurs ue  ON ue.id = p.valide_entite_par
       LEFT JOIN utilisateurs un  ON un.id = p.valide_nat_par
       LEFT JOIN utilisateurs ur  ON ur.id = p.rejete_par
       LEFT JOIN utilisateurs ud  ON ud.id = p.validateur_designe_id
       LEFT JOIN v_projets_etat_suivi es ON es.projet_id = p.id
      WHERE p.id = $${params.length} AND ${where}`,
    params,
  );
  if (!rows[0]) {
    res.status(404).json({ error: 'Projet introuvable ou hors de votre périmètre.' });
    return;
  }
  const acteur = await chargerActeur(pool, user);
  const membre = acteur ? estMembreEntite(acteur, rows[0].institution_id as string) : false;
  const projet = masquerNnoInterne(rows[0] as Record<string, unknown>, user.role, membre);
  // Hors entité (bailleur, consultation, lecture sectorielle d'une autre entité) : pas
  // d'historique interne du circuit (rejets). Le déclarant reste visible de tous les
  // profils, sauf de la Consultation (observateurs, lecture publique) — décision du 06/12/2026.
  if (!hasPermission(user.role, 'registre:read:all') && !membre) {
    for (const k of ['motif_rejet', 'rejete_par', 'rejete_nom', 'date_rejet', 'cree_par']) delete projet[k];
  }
  if (user.role === 'consultation') {
    for (const k of ['auteur_nom', 'auteur_email', 'auteur_tel', 'auteur_fonction']) delete projet[k];
  }
  // Mises à jour du projet : les profils sans lien avec le circuit ne voient que les publiées / validées.
  const voitCircuit = hasPermission(user.role, 'registre:read:all') || membre;
  const mises_a_jour = await query(
    `SELECT m.id, to_char(m.date_effet, 'YYYY-MM-DD') AS date_effet, m.annee, m.semestre, m.type, m.statut,
            m.sans_validation_entite, m.narration_avancement, m.narration_difficultes, m.narration_mesures,
            to_char(m.date_validation_dso, 'YYYY-MM-DD') AS date_validation_dso,
            to_char(m.date_application, 'YYYY-MM-DD') AS date_application,
            u.prenom || ' ' || u.nom AS auteur_nom
       FROM mises_a_jour m LEFT JOIN utilisateurs u ON u.id = m.auteur_id
      WHERE m.projet_id = $1 ${voitCircuit ? `AND (m.statut <> 'brouillon' OR m.auteur_id = $2)` : `AND m.statut IN ('publiee', 'validee')`}
      ORDER BY m.date_effet DESC, m.cree_le DESC`,
    voitCircuit ? [req.params.id, user.id] : [req.params.id],
  );
  const instantanes = await query(
    `SELECT id, annee, semestre, to_char(date_arrete, 'YYYY-MM-DD') AS date_arrete, etat, nb_maj_validees,
            montant_approuve, montant_decaisse, avancement_pct, co2_evite_tco2, beneficiaires_directs,
            corrige_le IS NOT NULL AS corrige
       FROM instantanes_semestriels WHERE projet_id = $1 ORDER BY annee DESC, semestre DESC`,
    [req.params.id],
  );
  res.json({ projet, mises_a_jour, instantanes, membre_entite: membre });
});

// --- Création (déclarant / validateur de l'entité ; le DSO ne déclare pas) ----------
const champsProjet = {
  nom: z.string().min(3).max(200),
  description: z.string().max(4000).optional(),
  pipeline: z.enum(['actif_finance', 'amont_non_finance']),
  statut_projet: z.enum(['Idée', 'Concept note', 'En recherche', 'Approuvé', 'En cours', 'Clôturé']),
  type_action: z.enum(['Adaptation', 'Atténuation', 'Transversal']).nullable().optional(),
  secteur_id: z.number().int().positive(),
  // Cofinancement (lot B) : une ligne par bailleur, un principal ; montants en USD.
  financements: z.array(ligneFinancementSchema).max(20),
  // Provinces et parts (%), ou « National ».
  localisations: localisationsSchema,
  est_gcf: z.boolean().optional(),
  est_redd: z.boolean().optional(),
  annee_declaration: z.number().int().min(2015).max(2100).optional(),
  date_debut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  date_fin_prevue: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  resultats_attendus: z.string().max(4000).optional(),
  recommandations: z.string().max(4000).optional(),
  sources_biblio: z.string().max(4000).optional(),
  beneficiaire: z.string().max(200).optional(),
  programme: z.string().max(160).optional(),
  code_partenaire: z.string().min(1).max(60),
  partenaire_execution: z.string().max(160).optional(),
  referent_nom: z.string().max(160).optional(),
  referent_tel: z.string().max(40).optional(),
  referent_email: z.string().max(160).optional(),
  validateur_designe_id: z.string().uuid().nullable().optional(),
};
export const creationSchema = z.object({
  code_projet: z.string().trim().min(2).max(40),
  // Toléré pour compatibilité ; doit être l'entité du déclarant.
  institution_id: z.string().uuid().optional(),
  ...champsProjet,
});
const brouillonSchema = z.object(champsProjet).partial();

type DonneesProjet = Partial<z.infer<typeof creationSchema>>;

// Colonnes de `projets` saisies directement (financements et localisations ont leurs tables).
const CHAMPS_TABLES_FILLES = new Set(['financements', 'localisations']);

export function controlerProjet(d: DonneesProjet): string | null {
  if (d.financements) {
    const e = controlerFinancements(d.financements as LigneFinancement[], d.pipeline);
    if (e) return e;
  }
  if (d.localisations) {
    const e = controlerLocalisations(d.localisations as Localisations);
    if (e) return e;
  }
  if (d.date_debut && d.date_fin_prevue && d.date_fin_prevue < d.date_debut) {
    return 'La date de fin prévisionnelle doit être postérieure à la date de début.';
  }
  return null;
}

// Toutes les incohérences d'un projet, avec la feuille concernée (import Excel, lot E).
export function incoherencesProjet(
  d: DonneesProjet, nomBailleur?: (id: number) => string,
): { feuille: 'Projets' | 'Financements' | 'Provinces'; message: string }[] {
  const out: { feuille: 'Projets' | 'Financements' | 'Provinces'; message: string }[] = [];
  if (d.financements) {
    for (const m of incoherencesFinancements(d.financements as LigneFinancement[], d.pipeline, nomBailleur)) {
      out.push({ feuille: 'Financements', message: m });
    }
  }
  if (d.localisations) {
    for (const m of incoherencesLocalisations(d.localisations as Localisations)) out.push({ feuille: 'Provinces', message: m });
  }
  if (d.date_debut && d.date_fin_prevue && d.date_fin_prevue < d.date_debut) {
    out.push({ feuille: 'Projets', message: 'La date de fin prévisionnelle doit être postérieure à la date de début.' });
  }
  return out;
}

async function controlerValidateurDesigne(client: PoolClient, id: string | null | undefined, institutionId: string): Promise<boolean> {
  if (!id) return true;
  const r = await client.query(
    `SELECT 1 FROM utilisateurs WHERE id = $1 AND institution_id = $2 AND role = 'validateur' AND actif`,
    [id, institutionId],
  );
  return (r.rowCount ?? 0) > 0;
}

export const nnoRequisePour = (client: PoolClient, lignes: LigneFinancement[]): Promise<boolean> =>
  nnoRequisePourBailleurs(client, lignes.map((l) => l.bailleur_id));

// POST /api/projets — déclare un projet (Brouillon, dans l'entité du déclarant).
projetsRouter.post('/', authenticate, requirePermission('projet:create'), async (req, res) => {
  const parsed = creationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Données invalides.', details: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  const incoherence = controlerProjet(d);
  if (incoherence) {
    res.status(400).json({ error: incoherence });
    return;
  }
  await avecTransaction(res, req.user, async (client, acteur) => {
    if (!acteur.institution_id || !estMembreEntite(acteur, acteur.institution_id)) {
      res.status(403).json({ error: 'Seuls les déclarants et validateurs d’une entité peuvent déclarer un projet.' });
      return;
    }
    if (d.institution_id && d.institution_id !== acteur.institution_id) {
      res.status(403).json({ error: 'Vous ne pouvez déclarer un projet que pour votre propre entité.' });
      return;
    }
    const inst = await client.query(`SELECT statut FROM institutions WHERE id = $1`, [acteur.institution_id]);
    if (inst.rows[0]?.statut !== 'Validée') {
      res.status(409).json({ error: 'Votre entité doit être validée par le DSO avant de déclarer un projet.' });
      return;
    }
    if (!(await controlerValidateurDesigne(client, d.validateur_designe_id, acteur.institution_id))) {
      res.status(400).json({ error: 'Le validateur désigné doit être un validateur actif de votre entité.' });
      return;
    }
    const nnoRequise = await nnoRequisePour(client, d.financements);
    const { rows } = await client.query(
      `INSERT INTO projets
        (code_projet, nom, description, pipeline, statut_projet, statut_registre, type_action,
         secteur_id, bailleur_id, institution_id, cree_par, validateur_designe_id,
         referent_nom, referent_tel, referent_email, beneficiaire,
         est_gcf, est_redd, annee_declaration,
         programme, code_partenaire, partenaire_execution, nno_requise,
         date_debut, date_fin_prevue, resultats_attendus, recommandations, sources_biblio)
       VALUES ($1,$2,$3,$4,$5,'Brouillon',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,
               $19,$20,$21,$22,$23,$24,$25,$26,$27)
       RETURNING id, code_projet, nom, statut_registre`,
      [
        d.code_projet, d.nom, d.description ?? null, d.pipeline, d.statut_projet, d.type_action ?? null,
        // Bailleur principal posé dès l'insertion (contrainte pipeline actif), puis recalculé.
        d.secteur_id, d.financements.find((l) => l.principal)?.bailleur_id ?? null, acteur.institution_id, acteur.id,
        d.validateur_designe_id ?? null,
        d.referent_nom ?? null, d.referent_tel ?? null, d.referent_email ?? null, d.beneficiaire ?? null,
        d.est_gcf ?? false, d.est_redd ?? false,
        d.annee_declaration ?? new Date().getFullYear(),
        d.programme ?? null, d.code_partenaire, d.partenaire_execution ?? null, nnoRequise,
        d.date_debut ?? null, d.date_fin_prevue ?? null,
        d.resultats_attendus ?? null, d.recommandations ?? null, d.sources_biblio ?? null,
      ],
    );
    const projet = rows[0];
    await ecrireFinancements(client, projet.id, d.financements);
    await ecrireLocalisations(client, projet.id, d.localisations);
    await journaliser(client, {
      table: 'projets', enregistrementId: projet.id, action: 'CREATION', utilisateurId: acteur.id,
      nouveauStatut: 'Brouillon',
      details: { nom: projet.nom, code_projet: projet.code_projet, financements: d.financements, localisations: d.localisations },
    });
    res.status(201).json({ projet: { ...projet, nno_requise: nnoRequise } });
  });
});

// PUT /api/projets/:id/brouillon — l'auteur corrige son brouillon (y compris après rejet).
projetsRouter.put('/:id/brouillon', authenticate, requirePermission('projet:create'), async (req, res) => {
  const parsed = brouillonSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Données invalides.', details: parsed.error.flatten() });
    return;
  }
  const d = parsed.data as Record<string, unknown>;
  await avecTransaction(res, req.user, async (client, acteur) => {
    const cur = await client.query(`SELECT * FROM projets WHERE id = $1 FOR UPDATE`, [req.params.id]);
    const p = cur.rows[0];
    if (!p || p.cree_par !== acteur.id || !estMembreEntite(acteur, p.institution_id)) {
      res.status(404).json({ error: 'Brouillon introuvable.' });
      return;
    }
    if (p.statut_registre !== 'Brouillon' || p.date_soumission) {
      res.status(409).json({ error: 'Seul un brouillon non soumis peut être modifié.' });
      return;
    }
    const fusion = { ...p, ...d } as DonneesProjet;
    const incoherence = controlerProjet({
      ...fusion,
      financements: (d.financements as LigneFinancement[] | undefined) ?? await lireFinancements(client, p.id),
      date_debut: fusion.date_debut ? String(fusion.date_debut).slice(0, 10) : null,
      date_fin_prevue: fusion.date_fin_prevue ? String(fusion.date_fin_prevue).slice(0, 10) : null,
    });
    if (incoherence) {
      res.status(400).json({ error: incoherence });
      return;
    }
    if (!(await controlerValidateurDesigne(client, d.validateur_designe_id as string | null, p.institution_id))) {
      res.status(400).json({ error: 'Le validateur désigné doit être un validateur actif de votre entité.' });
      return;
    }
    const cols = Object.keys(champsProjet).filter((c) => d[c] !== undefined && !CHAMPS_TABLES_FILLES.has(c));
    if (d.financements !== undefined) {
      d.nno_requise = await nnoRequisePour(client, d.financements as LigneFinancement[]);
      cols.push('nno_requise');
    }
    if (cols.length === 0 && d.financements === undefined && d.localisations === undefined) {
      res.status(400).json({ error: 'Aucun champ à mettre à jour.' });
      return;
    }
    const vals = cols.map((c) => d[c] ?? null);
    vals.push(p.id);
    if (cols.length > 0) {
      await client.query(`UPDATE projets SET ${cols.map((c, i) => `${c} = $${i + 1}`).join(', ')} WHERE id = $${vals.length}`, vals);
    }
    if (d.financements !== undefined) await ecrireFinancements(client, p.id, d.financements as LigneFinancement[]);
    if (d.localisations !== undefined) await ecrireLocalisations(client, p.id, d.localisations as Localisations);
    await journaliser(client, {
      table: 'projets', enregistrementId: p.id, action: 'MODIFICATION', utilisateurId: acteur.id,
      details: {
        champs: [...cols, ...[...CHAMPS_TABLES_FILLES].filter((c) => d[c] !== undefined)], origine: 'brouillon',
      },
    });
    res.json({ projet: { id: p.id } });
  });
});

// --- Transitions du circuit (§6) ---------------------------------------------
const transitionSchema = z.object({
  action: z.enum(['soumettre', 'valider-tech', 'valider-nat', 'publier', 'rejeter']),
  motif: z.string().trim().max(1000).optional(),
  commentaire: z.string().trim().max(1000).optional(), // ancien nom du champ motif
});

projetsRouter.post('/:id/transition', authenticate, async (req, res) => {
  const parsed = transitionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Action invalide.' });
    return;
  }
  const action = parsed.data.action as ActionProjet;
  const motif = parsed.data.motif ?? parsed.data.commentaire ?? '';
  if (action === 'rejeter' && motif.length < MOTIF_MIN) {
    res.status(400).json({ error: `Un motif de rejet d’au moins ${MOTIF_MIN} caractères est obligatoire.` });
    return;
  }

  await avecTransaction(res, req.user, async (client, acteur) => {
    const { rows } = await client.query(
      `SELECT id, code_projet, nom, statut_registre, date_soumission, cree_par, institution_id,
              nno_requise, nno_validee
         FROM projets WHERE id = $1 FOR UPDATE`,
      [req.params.id],
    );
    const projet = rows[0];
    if (!projet) {
      res.status(404).json({ error: 'Projet introuvable.' });
      return;
    }
    const raccourci = action === 'soumettre' && projet.cree_par
      ? await raccourciDso(client, projet.institution_id, projet.cree_par)
      : false;
    const verif = verifierTransitionProjet(
      action,
      {
        statut: projet.statut_registre as StatutRegistre,
        soumis: projet.date_soumission !== null,
        auteurId: projet.cree_par,
        raccourciDso: raccourci,
        nnoRequise: projet.nno_requise,
        nnoValidee: projet.nno_validee,
      },
      acteurWorkflow(acteur, projet.institution_id),
    );
    if (!verif.ok) {
      res.status(verif.code).json({ error: verif.erreur });
      return;
    }

    const ancien = libelleEtatProjet(projet.statut_registre, projet.date_soumission !== null);
    const nouveau = libelleEtatProjet(verif.vers, verif.soumis);
    switch (action) {
      case 'soumettre':
        await client.query(
          `UPDATE projets SET statut_registre = $1, date_soumission = now(), sans_validation_entite = $2,
                  valide_entite_par = NULL, date_validation_entite = NULL
            WHERE id = $3`,
          [verif.vers, verif.sansValidationEntite ?? false, projet.id],
        );
        break;
      case 'valider-tech':
        await client.query(
          `UPDATE projets SET statut_registre = 'Validé tech.', valide_entite_par = $1, date_validation_entite = now()
            WHERE id = $2`,
          [acteur.id, projet.id],
        );
        break;
      case 'valider-nat':
        await client.query(
          `UPDATE projets SET statut_registre = $1,
                  valide_nat_par = CASE WHEN $4 THEN $2::uuid ELSE valide_nat_par END,
                  date_validation_nat = CASE WHEN $4 THEN now() ELSE date_validation_nat END
            WHERE id = $3`,
          // $4 calculé ici : réutiliser $1 dans une comparaison rend son type ambigu pour PostgreSQL.
          [verif.vers, acteur.id, projet.id, verif.vers === 'Validé nat.'],
        );
        break;
      case 'publier':
        await client.query(`UPDATE projets SET statut_registre = 'Actif', date_publication = now() WHERE id = $1`, [projet.id]);
        break;
      case 'rejeter':
        await client.query(
          `UPDATE projets SET statut_registre = 'Brouillon', date_soumission = NULL, sans_validation_entite = FALSE,
                  valide_entite_par = NULL, date_validation_entite = NULL,
                  rejete_par = $1, date_rejet = now(), motif_rejet = $2
            WHERE id = $3`,
          [acteur.id, motif, projet.id],
        );
        break;
    }

    await journaliser(client, {
      table: 'projets', enregistrementId: projet.id,
      action: action === 'rejeter' ? 'REJET' : action === 'soumettre' || verif.nnoManquante ? 'CHANGEMENT_STATUT' : 'VALIDATION',
      utilisateurId: acteur.id, ancienStatut: ancien, nouveauStatut: nouveau,
      details: {
        action, code_projet: projet.code_projet,
        motif: action === 'rejeter' ? motif : undefined,
        sans_validation_entite: verif.sansValidationEntite ?? undefined,
        nno_manquante: verif.nnoManquante ?? undefined,
        niveau: verif.niveau,
      },
    });

    // Information de l'auteur.
    if (action === 'rejeter' || action === 'publier') {
      const stamp = Date.now();
      await notifierDecision(client, {
        destinataireId: projet.cree_par,
        cle: `decision:projet:${projet.id}:${action}:${stamp}`,
        titre: action === 'rejeter' ? `Projet rejeté — ${projet.code_projet}` : `Projet intégré au registre — ${projet.code_projet}`,
        message: action === 'rejeter'
          ? `Votre projet « ${projet.nom} » a été renvoyé en brouillon. Motif : ${motif}`
          : `Votre projet « ${projet.nom} » est désormais actif au registre.`,
        lien: `/projets/${projet.id}`,
        projetId: projet.id,
      });
    }
    await synchroniserValidations(client);

    res.json({
      projet: { id: projet.id, statut_registre: verif.vers, soumis: verif.soumis, code_projet: projet.code_projet },
      ...(verif.sansValidationEntite ? { information: 'Dossier transmis directement au DSO (sans validation entité).' } : {}),
      ...(verif.nnoManquante
        ? { avertissement: 'Lettre de non-objection (NNO) requise : projet placé « En attente NNO » jusqu’à la validation de la NNO.' }
        : {}),
    });
  });
});

// =============================================================================
// Corrections exceptionnelles (Administrateur, sur erreur documentée — §9)
// =============================================================================
const EDITABLES_ADMIN = [
  'code_projet', 'nom', 'description', 'statut_projet', 'pipeline', 'type_action', 'secteur_id', 'avancement_pct',
  'date_debut', 'date_fin_prevue', 'programme', 'code_partenaire', 'partenaire_execution',
  'resultats_attendus', 'recommandations', 'sources_biblio', 'est_gcf', 'est_redd',
];
const editSchema = z.object({
  motif: z.string().trim().min(MOTIF_MIN).max(1000),
  code_projet: z.string().trim().min(2).max(40).optional(),
  nom: z.string().min(3).max(200).optional(),
  description: z.string().max(4000).nullable().optional(),
  statut_projet: z.enum(['Idée', 'Concept note', 'En recherche', 'Approuvé', 'En cours', 'Clôturé']).optional(),
  pipeline: z.enum(['actif_finance', 'amont_non_finance']).optional(),
  type_action: z.enum(['Adaptation', 'Atténuation', 'Transversal']).nullable().optional(),
  secteur_id: z.number().int().positive().optional(),
  financements: z.array(ligneFinancementSchema).max(20).optional(),
  localisations: localisationsSchema.optional(),
  avancement_pct: z.number().min(0).max(100).optional(),
  date_debut: z.string().nullable().optional(),
  date_fin_prevue: z.string().nullable().optional(),
  programme: z.string().max(160).nullable().optional(),
  code_partenaire: z.string().max(60).nullable().optional(),
  partenaire_execution: z.string().max(160).nullable().optional(),
  resultats_attendus: z.string().max(4000).nullable().optional(),
  recommandations: z.string().max(4000).nullable().optional(),
  sources_biblio: z.string().max(4000).nullable().optional(),
  est_gcf: z.boolean().optional(),
  est_redd: z.boolean().optional(),
});
projetsRouter.put('/:id', authenticate, requirePermission('projet:edit:all'), async (req, res) => {
  const parsed = editSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: `Données invalides (un motif de correction d’au moins ${MOTIF_MIN} caractères est obligatoire).`, details: parsed.error.flatten() });
    return;
  }
  const d = parsed.data as Record<string, unknown>;
  const cols = EDITABLES_ADMIN.filter((c) => d[c] !== undefined);
  if (cols.length === 0 && d.financements === undefined && d.localisations === undefined) {
    res.status(400).json({ error: 'Aucun champ à mettre à jour.' });
    return;
  }
  await avecTransaction(res, req.user, async (client, acteur) => {
    const cur = await client.query(`SELECT * FROM projets WHERE id = $1 FOR UPDATE`, [req.params.id]);
    if (!cur.rows[0]) {
      res.status(404).json({ error: 'Projet introuvable.' });
      return;
    }
    const lignes = d.financements as LigneFinancement[] | undefined;
    const incoherence = controlerProjet({
      pipeline: (d.pipeline ?? cur.rows[0].pipeline) as DonneesProjet['pipeline'],
      financements: lignes ?? await lireFinancements(client, String(req.params.id)),
      localisations: d.localisations as Localisations | undefined,
    });
    if (incoherence) {
      res.status(400).json({ error: incoherence });
      return;
    }
    const avant: Record<string, unknown> = Object.fromEntries(cols.map((c) => [c, cur.rows[0][c]]));
    const vals = cols.map((c) => d[c]);
    if (lignes) {
      avant.financements = await lireFinancements(client, String(req.params.id));
      cols.push('nno_requise');
      vals.push(await nnoRequisePour(client, lignes));
    }
    vals.push(req.params.id);
    if (cols.length > 0) {
      await client.query(`UPDATE projets SET ${cols.map((c, i) => `${c} = $${i + 1}`).join(', ')} WHERE id = $${vals.length}`, vals);
    }
    if (lignes) await ecrireFinancements(client, String(req.params.id), lignes);
    if (d.localisations) await ecrireLocalisations(client, String(req.params.id), d.localisations as Localisations);
    await journaliser(client, {
      table: 'projets', enregistrementId: String(req.params.id), action: 'CORRECTION', utilisateurId: acteur.id,
      details: {
        motif: d.motif, champs: cols, avant,
        apres: { ...Object.fromEntries(cols.map((c, i) => [c, vals[i]])), financements: lignes, localisations: d.localisations },
      },
    });
    res.json({ projet: { id: req.params.id } });
  });
});

// PATCH /api/projets/:id/dates — dates hors circuit (§8 : membres de l'entité, DSO, Admin).
const datesSchema = z
  .object({
    date_debut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    date_fin_prevue: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  })
  .refine((d) => d.date_debut !== undefined || d.date_fin_prevue !== undefined, {
    message: 'Au moins une date doit être fournie.',
  });
projetsRouter.patch('/:id/dates', authenticate, requirePermission('projet:edit:dates'), async (req, res) => {
  const parsed = datesSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Données invalides.', details: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  await avecTransaction(res, req.user, async (client, acteur) => {
    const rows = await client.query(
      `SELECT id, institution_id, to_char(date_debut, 'YYYY-MM-DD') AS date_debut,
              to_char(date_fin_prevue, 'YYYY-MM-DD') AS date_fin_prevue
         FROM projets WHERE id = $1 FOR UPDATE`,
      [req.params.id],
    );
    const projet = rows.rows[0];
    const global = hasPermission(acteur.role, 'registre:read:all');
    if (!projet || (!global && !estMembreEntite(acteur, projet.institution_id))) {
      res.status(404).json({ error: 'Projet introuvable ou hors de votre entité.' });
      return;
    }
    const nouveauDebut = d.date_debut !== undefined ? d.date_debut || null : projet.date_debut;
    const nouvelleFin = d.date_fin_prevue !== undefined ? d.date_fin_prevue || null : projet.date_fin_prevue;
    if (nouveauDebut && nouvelleFin && nouvelleFin < nouveauDebut) {
      res.status(400).json({ error: 'La date de fin prévisionnelle doit être postérieure à la date de début.' });
      return;
    }
    await client.query(`UPDATE projets SET date_debut = $1, date_fin_prevue = $2 WHERE id = $3`, [nouveauDebut, nouvelleFin, projet.id]);
    if (d.date_debut !== undefined) {
      await journaliser(client, {
        table: 'projets', enregistrementId: projet.id, action: 'MODIFICATION', utilisateurId: acteur.id,
        details: { motif: 'Ajustement date de début', champ: 'date_debut', ancienne_date: projet.date_debut, nouvelle_date: nouveauDebut },
      });
    }
    if (d.date_fin_prevue !== undefined) {
      await journaliser(client, {
        table: 'projets', enregistrementId: projet.id, action: 'MODIFICATION', utilisateurId: acteur.id,
        details: { motif: 'Prolongation projet', champ: 'date_fin_prevue', ancienne_date: projet.date_fin_prevue, nouvelle_date: nouvelleFin },
      });
    }
    res.json({ projet: { id: projet.id, date_debut: nouveauDebut, date_fin_prevue: nouvelleFin } });
  });
});

// DELETE /api/projets/:id — suppression (Administrateur, motif obligatoire).
projetsRouter.delete('/:id', authenticate, requirePermission('projet:delete'), async (req, res) => {
  const parsed = z.object({ commentaire: z.string().trim().min(MOTIF_MIN).max(1000) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: `Un commentaire de traçabilité (≥ ${MOTIF_MIN} caractères) est obligatoire.` });
    return;
  }
  await avecTransaction(res, req.user, async (client, acteur) => {
    const rows = await client.query(`DELETE FROM projets WHERE id = $1 RETURNING nom, code_projet`, [req.params.id]);
    if (rows.rowCount === 0) {
      res.status(404).json({ error: 'Projet introuvable.' });
      return;
    }
    await journaliser(client, {
      table: 'projets', enregistrementId: String(req.params.id), action: 'SUPPRESSION', utilisateurId: acteur.id,
      details: { nom: rows.rows[0].nom, code_projet: rows.rows[0].code_projet, commentaire: parsed.data.commentaire },
    });
    res.json({ supprime: true });
  });
});

// =============================================================================
// NNO — lettre du projet (lot C : l'entité DEMANDE la NNO via /api/nno ; seul le DSO
// téléverse la lettre signée, en accordant la demande ou ici en secours).
// =============================================================================
// Lecture du PDF : DSO / Admin (nno:manage), DG (nno:read) ou membre de l'entité du projet (nno:request).
// Écriture : DSO / Admin uniquement.
async function accesNno(
  client: PoolClient,
  acteur: ActeurDb,
  projetId: string,
  ecriture: boolean,
): Promise<{ projet: Record<string, unknown> } | { code: number; erreur: string }> {
  const r = await client.query(
    `SELECT id, code_projet, institution_id, nno_fichier_pdf, nno_validee, nno_requise
       FROM projets WHERE id = $1 ${ecriture ? 'FOR UPDATE' : ''}`,
    [projetId],
  );
  const projet = r.rows[0];
  if (!projet) return { code: 404, erreur: 'Projet introuvable.' };
  if (hasPermission(acteur.role, 'nno:manage')) return { projet };
  if (!ecriture && hasPermission(acteur.role, 'nno:read')) return { projet };
  if (!ecriture && hasPermission(acteur.role, 'nno:request') && estMembreEntite(acteur, projet.institution_id)) {
    return { projet };
  }
  if (ecriture) return { code: 403, erreur: 'La lettre NNO est téléversée par le DSO : passez par une demande de NNO.' };
  return { code: 403, erreur: 'Accès à la lettre NNO non autorisé.' };
}

const supprimerFichierNno = (nom: unknown) => {
  if (typeof nom !== 'string' || !nom) return;
  const chemin = path.join(DOSSIER_NNO, path.basename(nom));
  fs.promises.unlink(chemin).catch(() => {});
};

// POST /api/projets/:id/nno — dépôt direct d'une lettre NNO par le DSO (« secours »).
// Décision MOA du 06/12/2026 : réservé aux NNO DÉJÀ obtenues, avec motif obligatoire :
//   • origine « anterieure »     : lettre signée avant la plateforme (PDF, date de signature,
//                                  référence facultative) ;
//   • origine « meme_perimetre » : NNO validée d'un autre projet du même périmètre, réutilisée
//                                  (sa lettre est recopiée si aucun PDF n'est joint).
// Tout nouveau projet sans NNO suit le circuit de demande avec signature du DG : le dépôt
// direct est refusé tant qu'une demande de NNO est en cours sur le projet.
const depotDirectSchema = z.object({
  origine: z.enum(['anterieure', 'meme_perimetre']),
  motif: z.string().trim().min(MOTIF_MIN).max(1000),
  date_nno: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  reference: z.string().trim().max(120).optional(),
  projet_source_id: z.string().uuid().optional(),
});

projetsRouter.post('/:id/nno', authenticate, gererUpload(uploadNno.single('nno')), async (req, res) => {
  const fichier = req.file;
  let conserver = false;
  try {
    const parsed = depotDirectSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: 'Dépôt direct : précisez l’origine de la NNO (lettre antérieure ou projet du même périmètre) et le motif.',
        details: parsed.error.flatten(),
      });
      return;
    }
    const d = parsed.data;
    if (d.origine === 'anterieure') {
      if (!fichier) {
        res.status(400).json({ error: 'Joignez la lettre NNO signée (PDF, champ « nno »).' });
        return;
      }
      if (!d.date_nno || Number.isNaN(Date.parse(d.date_nno)) || d.date_nno > new Date().toISOString().slice(0, 10)) {
        res.status(400).json({ error: 'Indiquez la date de signature de la lettre (au plus tard aujourd’hui).' });
        return;
      }
    }
    if (d.origine === 'meme_perimetre' && !d.projet_source_id) {
      res.status(400).json({ error: 'Choisissez le projet dont la NNO est reprise.' });
      return;
    }
    if (fichier) {
      // Contrôle du type réel (signature %PDF-), pas seulement de l'extension ou du type déclaré.
      const entete = Buffer.alloc(5);
      const fd = await fs.promises.open(fichier.path, 'r');
      await fd.read(entete, 0, 5, 0);
      await fd.close();
      if (entete.toString('latin1') !== '%PDF-') {
        res.status(400).json({ error: 'Le fichier transmis n’est pas un PDF valide.' });
        return;
      }
    }
    await avecTransaction(res, req.user, async (client, acteur) => {
      const acces = await accesNno(client, acteur, String(req.params.id), true);
      if ('code' in acces) {
        res.status(acces.code).json({ error: acces.erreur });
        return;
      }
      const projet = acces.projet;
      const ouverte = await client.query(
        `SELECT numero FROM demandes_nno
          WHERE projet_id = $1 AND statut IN ('soumise', 'en_instruction', 'complement_demande', 'a_signer', 'signee')`,
        [projet.id],
      );
      if (ouverte.rows[0]) {
        res.status(409).json({ error: 'Une demande de NNO est en cours sur ce projet : elle suit le circuit avec signature du DG.' });
        return;
      }
      let nomFichier = fichier?.filename ?? null;
      let dateNno = d.date_nno ?? null;
      let source: { id: string; code_projet: string } | null = null;
      if (d.origine === 'meme_perimetre') {
        const s = await client.query(
          `SELECT id, code_projet, nno_fichier_pdf, to_char(date_nno, 'YYYY-MM-DD') AS date_nno
             FROM projets WHERE id = $1 AND nno_validee AND nno_fichier_pdf IS NOT NULL`,
          [d.projet_source_id],
        );
        const sp = s.rows[0];
        if (!sp || sp.id === projet.id) {
          res.status(400).json({ error: 'Le projet source doit être un autre projet dont la NNO est validée.' });
          return;
        }
        source = { id: sp.id, code_projet: sp.code_projet };
        dateNno = dateNno ?? sp.date_nno;
        if (!nomFichier) {
          // Copie de la lettre du projet source : chaque projet garde son propre fichier.
          nomFichier = `nno-reprise-${sp.code_projet.replace(/[^A-Za-z0-9-]/g, '')}-${Date.now()}.pdf`;
          await fs.promises.copyFile(path.join(DOSSIER_NNO, path.basename(sp.nno_fichier_pdf)), path.join(DOSSIER_NNO, nomFichier));
        }
      }
      const ancien = projet.nno_fichier_pdf;
      await client.query(
        `UPDATE projets SET nno_fichier_pdf = $1, date_nno = COALESCE($2::date, CURRENT_DATE), nno_depose_par = $3,
                nno_depose_le = now(), nno_validee = FALSE, nno_validee_par = NULL, nno_validee_le = NULL,
                nno_origine = $4, nno_reference = $5, nno_source_projet_id = $6
          WHERE id = $7`,
        [nomFichier, dateNno, acteur.id, d.origine, d.reference || null, source?.id ?? null, projet.id],
      );
      await journaliser(client, {
        table: 'projets', enregistrementId: String(projet.id), action: 'MODIFICATION', utilisateurId: acteur.id,
        details: {
          nno: ancien ? 'remplacement_direct' : 'depot_direct', code_projet: projet.code_projet,
          origine: d.origine, motif: d.motif, reference: d.reference || undefined, date_nno: dateNno,
          projet_source: source?.code_projet,
        },
      });
      conserver = true;
      if (ancien !== nomFichier) supprimerFichierNno(ancien);
      await synchroniserValidations(client);
      res.json({ nno_fichier: nomFichier });
    });
  } finally {
    if (fichier && !conserver) supprimerFichierNno(fichier.filename);
  }
});

// DELETE /api/projets/:id/nno — retire la lettre NNO (avant validation pour l'entité).
projetsRouter.delete('/:id/nno', authenticate, async (req, res) => {
  await avecTransaction(res, req.user, async (client, acteur) => {
    const acces = await accesNno(client, acteur, String(req.params.id), true);
    if ('code' in acces) {
      res.status(acces.code).json({ error: acces.erreur });
      return;
    }
    if (!acces.projet.nno_fichier_pdf) {
      res.status(404).json({ error: 'Aucune lettre NNO attachée.' });
      return;
    }
    await client.query(
      `UPDATE projets SET nno_fichier_pdf = NULL, date_nno = NULL, nno_depose_par = NULL, nno_depose_le = NULL,
              nno_validee = FALSE, nno_validee_par = NULL, nno_validee_le = NULL,
              nno_origine = NULL, nno_reference = NULL, nno_source_projet_id = NULL
        WHERE id = $1`,
      [acces.projet.id],
    );
    await journaliser(client, {
      table: 'projets', enregistrementId: String(acces.projet.id), action: 'MODIFICATION', utilisateurId: acteur.id,
      details: { nno: 'suppression', code_projet: acces.projet.code_projet },
    });
    supprimerFichierNno(acces.projet.nno_fichier_pdf);
    res.json({ supprime: true });
  });
});

// GET /api/projets/:id/nno — télécharge le PDF (jamais servi statiquement, jamais au registre).
projetsRouter.get('/:id/nno', authenticate, async (req, res) => {
  const client = await pool.connect();
  try {
    const acteur = await chargerActeur(client, req.user!);
    if (!acteur) {
      res.status(401).json({ error: 'Compte inactif ou introuvable.' });
      return;
    }
    const acces = await accesNno(client, acteur, String(req.params.id), false);
    if ('code' in acces) {
      res.status(acces.code).json({ error: acces.erreur });
      return;
    }
    const fichier = acces.projet.nno_fichier_pdf as string | null;
    if (!fichier) {
      res.status(404).json({ error: 'Aucune lettre NNO attachée.' });
      return;
    }
    res.sendFile(path.join(DOSSIER_NNO, path.basename(fichier)));
  } finally {
    client.release();
  }
});

// POST /api/projets/:id/nno/validation — le DSO valide (ou invalide) la NNO déposée.
projetsRouter.post('/:id/nno/validation', authenticate, requirePermission('nno:manage'), async (req, res) => {
  const parsed = z.object({ valide: z.boolean() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Champ « valide » (booléen) requis.' });
    return;
  }
  await avecTransaction(res, req.user, async (client, acteur) => {
    const cur = await client.query(`SELECT id, code_projet, nno_fichier_pdf FROM projets WHERE id = $1 FOR UPDATE`, [req.params.id]);
    const p = cur.rows[0];
    if (!p) {
      res.status(404).json({ error: 'Projet introuvable.' });
      return;
    }
    if (parsed.data.valide && !p.nno_fichier_pdf) {
      res.status(409).json({ error: 'Aucune lettre NNO déposée : rien à valider.' });
      return;
    }
    await client.query(
      `UPDATE projets SET nno_validee = $1,
              nno_validee_par = CASE WHEN $1 THEN $2::uuid ELSE NULL END,
              nno_validee_le  = CASE WHEN $1 THEN now() ELSE NULL END
        WHERE id = $3`,
      [parsed.data.valide, acteur.id, p.id],
    );
    await journaliser(client, {
      table: 'projets', enregistrementId: p.id, action: parsed.data.valide ? 'VALIDATION' : 'MODIFICATION',
      utilisateurId: acteur.id, details: { nno: parsed.data.valide ? 'validation' : 'invalidation', code_projet: p.code_projet },
    });
    res.json({ projet: { id: p.id, nno_validee: parsed.data.valide } });
  });
});

// --- Correspondances de codes (table gérée par le DSO) ----------------------
projetsRouter.get('/:id/correspondances', authenticate, requirePermission('registre:read'), async (req, res) => {
  const params: unknown[] = [];
  const where = perimetreProjets(req.user!, params);
  params.push(req.params.id);
  const p = await query<{ code_projet: string }>(
    `SELECT p.code_projet FROM projets p WHERE p.id = $${params.length} AND ${where}`,
    params,
  );
  if (!p[0]) {
    res.status(404).json({ error: 'Projet introuvable.' });
    return;
  }
  const rows = await query(
    `SELECT id, code_projet, code_partenaire, organisme, gere_par_dso, cree_le
       FROM correspondances_codes WHERE code_projet = $1 ORDER BY id`,
    [p[0].code_projet],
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
  const p = await query<{ code_projet: string }>(`SELECT code_projet FROM projets WHERE id = $1`, [req.params.id]);
  if (!p[0]) {
    res.status(404).json({ error: 'Projet introuvable.' });
    return;
  }
  try {
    const rows = await query(
      `INSERT INTO correspondances_codes (code_projet, code_partenaire, organisme, gere_par_dso)
       VALUES ($1, $2, $3, TRUE) RETURNING id, code_projet, code_partenaire, organisme`,
      [p[0].code_projet, parsed.data.code_partenaire, parsed.data.organisme ?? null],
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
