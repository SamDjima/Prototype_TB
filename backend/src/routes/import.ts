// =============================================================================
// Import Excel des projets (lot E, L8) — décision MOA du 06/12/2026 :
//  • déclarant / validateur : projets de SON entité, créés en brouillon non soumis
//    (circuit de validation habituel ensuite) ;
//  • Administrateur : reprise initiale, toutes entités, projets intégrés « Actif »,
//    motif obligatoire ; chaque projet et l'import lui-même sont journalisés.
//
// GET  /api/import/modele    — classeur modèle (listes autorisées du profil)
// POST /api/import/analyser  — analyse à blanc (aucune écriture), erreurs par ligne
// POST /api/import/executer  — nouvelle analyse côté serveur puis création en UNE
//                              transaction : tout ou rien.
// =============================================================================
import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import path from 'node:path';
import { z } from 'zod';
import { pool } from '../db.js';
import { authenticate, requirePermission, type AuthUser } from '../middleware/auth.js';
import { hasPermission } from '../rbac.js';
import { chargerActeur, estMembreEntite, type ActeurDb } from '../acces.js';
import { avecTransaction } from '../transaction.js';
import { journaliser } from '../audit.js';
import { MOTIF_MIN } from '../workflow.js';
import { ecrireFinancements, ecrireLocalisations } from '../financement.js';
import { nnoRequisePour } from './projets.js';
import { analyserClasseur, chargerReferentiels, genererModele, type Referentiels } from '../import/excel.js';
import type { LangueExport } from '../exports/libelles.js';

export const importRouter = Router();

// Classeur en mémoire (jamais écrit sur disque), 2 Mo au plus.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (path.extname(file.originalname).toLowerCase() === '.xlsx') cb(null, true);
    else cb(new Error('Format invalide : déposez un classeur Excel (.xlsx).'));
  },
});
const recevoir: RequestHandler = (req, res, next) =>
  upload.single('fichier')(req, res, (err: unknown) => {
    if (err) {
      const e = err as { code?: string; message?: string };
      res.status(400).json({ error: e.code === 'LIMIT_FILE_SIZE' ? 'Fichier trop volumineux (2 Mo au plus).' : e.message });
      return;
    }
    // Signature ZIP (un .xlsx est une archive) : contrôle du type réel, pas seulement de l'extension.
    if (!req.file || req.file.buffer.subarray(0, 4).toString('latin1') !== 'PK\u0003\u0004') {
      res.status(400).json({ error: 'Format invalide : déposez un classeur Excel (.xlsx).' });
      return;
    }
    next();
  });

const langueDe = (v: unknown): LangueExport => (v === 'en' ? 'en' : 'fr');
const estReprise = (user: Pick<AuthUser, 'role'>) => hasPermission(user.role, 'projet:edit:all');

// Mode et entité imposée selon le profil ; message d'erreur si le profil ne peut pas importer.
async function contexte(acteur: ActeurDb, client: import('pg').PoolClient):
  Promise<{ reprise: boolean; entite: { id: string; nom: string } | null; refs: Referentiels } | { erreur: string; code: number }> {
  if (estReprise(acteur)) return { reprise: true, entite: null, refs: await chargerReferentiels(client, null) };
  if (!acteur.institution_id || !estMembreEntite(acteur, acteur.institution_id)) {
    return { erreur: 'Seuls les déclarants et validateurs d’une entité peuvent importer des projets.', code: 403 };
  }
  const { rows: [inst] } = await client.query(`SELECT nom, statut FROM institutions WHERE id = $1`, [acteur.institution_id]);
  if (inst?.statut !== 'Validée') return { erreur: 'Votre entité doit être validée par le DSO avant de déclarer un projet.', code: 409 };
  return { reprise: false, entite: { id: acteur.institution_id, nom: inst.nom }, refs: await chargerReferentiels(client, acteur.institution_id) };
}

importRouter.get('/modele', authenticate, requirePermission('projet:import'), async (req, res) => {
  const client = await pool.connect();
  try {
    const acteur = await chargerActeur(client, req.user!);
    if (!acteur) { res.status(401).json({ error: 'Compte inactif ou introuvable.' }); return; }
    const ctx = await contexte(acteur, client);
    if ('erreur' in ctx) { res.status(ctx.code).json({ error: ctx.erreur }); return; }
    const L = langueDe(req.query.langue);
    const contenu = await genererModele(ctx.refs, L);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${L === 'en' ? 'Project-import-template' : 'Modele-import-projets'}.xlsx"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(contenu);
  } finally {
    client.release();
  }
});

importRouter.post('/analyser', authenticate, requirePermission('projet:import'), recevoir, async (req, res) => {
  const client = await pool.connect();
  try {
    const acteur = await chargerActeur(client, req.user!);
    if (!acteur) { res.status(401).json({ error: 'Compte inactif ou introuvable.' }); return; }
    const ctx = await contexte(acteur, client);
    if ('erreur' in ctx) { res.status(ctx.code).json({ error: ctx.erreur }); return; }
    const a = await analyserClasseur(req.file!.buffer, ctx.refs, { entiteImposee: ctx.entite, db: client, langue: langueDe(req.body?.langue) });
    res.json({
      mode: ctx.reprise ? 'reprise' : 'brouillon',
      lignes: a.lignes,
      erreurs: a.erreurs,
      avertissements: a.avertissements,
      projets: a.projets.map((p) => ({
        ligne: p.ligne, code_projet: p.code_projet, nom: p.nom, entite: p.entite_nom,
        nb_bailleurs: p.donnees.financements.length,
        montant_engage: p.donnees.financements.reduce((s, l) => s + l.montant_engage, 0),
        national: p.donnees.localisations.est_national,
        nb_provinces: p.donnees.localisations.provinces.length,
        nno_requise: p.nno_requise,
      })),
    });
  } finally {
    client.release();
  }
});

const executionSchema = z.object({ motif: z.string().trim().max(1000).optional(), langue: z.string().optional() });

importRouter.post('/executer', authenticate, requirePermission('projet:import'), recevoir, async (req, res) => {
  const corps = executionSchema.safeParse(req.body ?? {});
  if (!corps.success) { res.status(400).json({ error: 'Demande invalide.' }); return; }
  const motif = corps.data.motif ?? '';
  if (estReprise(req.user!) && motif.length < MOTIF_MIN) {
    res.status(400).json({ error: 'Motif obligatoire pour une reprise par l’Administrateur.' });
    return;
  }
  const fichier = req.file!;
  await avecTransaction(res, req.user, async (client, acteur) => {
    const ctx = await contexte(acteur, client);
    if ('erreur' in ctx) { res.status(ctx.code).json({ error: ctx.erreur }); return; }
    // Le fichier est analysé de nouveau : le résultat de l'analyse à blanc n'est pas repris du client.
    const a = await analyserClasseur(fichier.buffer, ctx.refs, { entiteImposee: ctx.entite, db: client, langue: langueDe(corps.data.langue) });
    if (a.erreurs.length || a.projets.length === 0) {
      res.status(400).json({ error: 'Le fichier contient des erreurs : aucun projet n’a été importé.', erreurs: a.erreurs });
      return;
    }
    const statut = ctx.reprise ? 'Actif' : 'Brouillon';
    const crees: { id: string; code_projet: string; nom: string }[] = [];
    for (const p of a.projets) {
      const d = p.donnees;
      const nnoRequise = await nnoRequisePour(client, d.financements);
      const { rows: [projet] } = await client.query(
        `INSERT INTO projets
          (code_projet, nom, description, pipeline, statut_projet, statut_registre, type_action,
           secteur_id, bailleur_id, institution_id, cree_par,
           referent_nom, referent_tel, referent_email, beneficiaire,
           est_gcf, est_redd, annee_declaration,
           programme, code_partenaire, partenaire_execution, nno_requise,
           date_debut, date_fin_prevue, resultats_attendus,
           date_soumission, valide_nat_par, date_validation_nat, date_publication)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,
                 CASE WHEN $26 THEN now() END, CASE WHEN $26 THEN $11::uuid END,
                 CASE WHEN $26 THEN now() END, CASE WHEN $26 THEN now() END)
         RETURNING id, code_projet, nom`,
        [
          d.code_projet, d.nom, d.description ?? null, d.pipeline, d.statut_projet, statut, d.type_action ?? null,
          d.secteur_id, d.financements.find((l) => l.principal)?.bailleur_id ?? null, p.entite_id, acteur.id,
          d.referent_nom ?? null, d.referent_tel ?? null, d.referent_email ?? null, d.beneficiaire ?? null,
          d.est_gcf ?? false, d.est_redd ?? false, d.annee_declaration ?? new Date().getFullYear(),
          d.programme ?? null, d.code_partenaire, d.partenaire_execution ?? null, nnoRequise,
          d.date_debut ?? null, d.date_fin_prevue ?? null, d.resultats_attendus ?? null,
          ctx.reprise,
        ],
      );
      await ecrireFinancements(client, projet.id, d.financements);
      await ecrireLocalisations(client, projet.id, d.localisations);
      await journaliser(client, {
        table: 'projets', enregistrementId: projet.id, action: 'CREATION', utilisateurId: acteur.id,
        nouveauStatut: statut,
        details: {
          import: true, mode: ctx.reprise ? 'reprise' : 'brouillon', motif: ctx.reprise ? motif : null,
          nom: projet.nom, code_projet: projet.code_projet, financements: d.financements, localisations: d.localisations,
        },
      });
      crees.push(projet);
    }
    await journaliser(client, {
      table: 'projets', enregistrementId: null, action: 'IMPORT', utilisateurId: acteur.id,
      nouveauStatut: statut,
      details: {
        mode: ctx.reprise ? 'reprise' : 'brouillon', motif: ctx.reprise ? motif : null,
        fichier: fichier.originalname.slice(0, 120), nb_projets: crees.length, codes: crees.map((c) => c.code_projet),
        entite: ctx.entite?.nom ?? null,
      },
    });
    res.status(201).json({ mode: ctx.reprise ? 'reprise' : 'brouillon', projets: crees, avertissements: a.avertissements });
  }, 'import');
});
