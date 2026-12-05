// =============================================================================
// REDD+ détaillé — lot C (L4), décisions du 05/12/2026.
//   • 4 éléments (stratégie, niveau de référence, SNSF, SIG) : statut, %, date, commentaire ;
//   • registre des paiements basés sur les résultats (source, période, tCO2, montant USD).
// Lecture : tableau de bord (dashboard:read). Saisie : DSO / Admin (redd:manage), journalisée.
// =============================================================================
import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { authenticate, requirePermission } from '../middleware/auth.js';
import { avecTransaction } from '../transaction.js';
import { journaliser } from '../audit.js';
import { ErreurMetier } from '../miseAJour.js';

export const reddRouter = Router();

const SQL_PAIEMENTS = `
  SELECT r.id, r.source, r.bailleur_id, b.code AS bailleur_code, to_char(r.periode_debut, 'YYYY-MM-DD') AS periode_debut,
         to_char(r.periode_fin, 'YYYY-MM-DD') AS periode_fin, r.tco2::float8 AS tco2, r.montant_usd::float8 AS montant_usd,
         to_char(r.date_paiement, 'YYYY-MM-DD') AS date_paiement, r.reference, r.projet_id, p.code_projet, r.commentaire
    FROM redd_paiements r
    LEFT JOIN bailleurs b ON b.id = r.bailleur_id
    LEFT JOIN projets p ON p.id = r.projet_id`;

// --- GET /api/redd — éléments, paiements et totaux ---------------------------------------
reddRouter.get('/', authenticate, requirePermission('dashboard:read'), async (_req, res) => {
  const [elements, paiements, totaux] = await Promise.all([
    query(
      `SELECT e.id, e.code, e.libelle, e.description, e.statut, e.avancement_pct::float8 AS avancement_pct,
              to_char(e.date_statut, 'YYYY-MM-DD') AS date_statut, e.commentaire, e.maj_le,
              u.prenom || ' ' || u.nom AS maj_par
         FROM redd_elements e LEFT JOIN utilisateurs u ON u.id = e.maj_par ORDER BY e.id`,
    ),
    query(`${SQL_PAIEMENTS} ORDER BY r.periode_debut DESC, r.id DESC`),
    query(
      `SELECT count(*)::int AS nb, COALESCE(sum(tco2), 0)::float8 AS tco2, COALESCE(sum(montant_usd), 0)::float8 AS montant_usd
         FROM redd_paiements`,
    ),
  ]);
  res.json({ elements, paiements, totaux: totaux[0] });
});

// --- PUT /api/redd/elements/:id — avancement d'un élément ----------------------------------
const elementSchema = z
  .object({
    statut: z.enum(['non_demarre', 'en_cours', 'finalise', 'soumis_ccnucc']),
    avancement_pct: z.coerce.number().min(0).max(100),
    date_statut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    commentaire: z.string().trim().max(2000).nullable().optional(),
  })
  .superRefine((d, ctx) => {
    const ok =
      d.statut === 'non_demarre' ? d.avancement_pct === 0
      : d.statut === 'en_cours' ? d.avancement_pct >= 1 && d.avancement_pct <= 99
      : d.avancement_pct === 100;
    if (!ok) {
      ctx.addIssue({
        code: 'custom', path: ['avancement_pct'],
        message: 'Non démarré = 0 % ; en cours = 1 à 99 % ; finalisé ou soumis à la CCNUCC = 100 %.',
      });
    }
  });

reddRouter.put('/elements/:id', authenticate, requirePermission('redd:manage'), async (req, res) => {
  const id = Number(req.params.id);
  const parsed = elementSchema.safeParse(req.body);
  if (!Number.isInteger(id) || id < 1 || id > 4) {
    res.status(404).json({ error: 'Élément REDD+ introuvable.' });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message ?? 'Données invalides.', details: parsed.error.flatten(),
    });
    return;
  }
  const d = parsed.data;
  await avecTransaction(res, req.user, async (client, acteur) => {
    const avant = await client.query(
      `SELECT code, statut, avancement_pct::float8 AS avancement_pct FROM redd_elements WHERE id = $1 FOR UPDATE`, [id],
    );
    if (!avant.rows[0]) throw new ErreurMetier(404, 'Élément REDD+ introuvable.');
    await client.query(
      `UPDATE redd_elements SET statut = $1, avancement_pct = $2, date_statut = $3, commentaire = $4,
              maj_par = $5, maj_le = now() WHERE id = $6`,
      [d.statut, d.avancement_pct, d.date_statut ?? null, d.commentaire || null, acteur.id, id],
    );
    await journaliser(client, {
      table: 'redd_elements', enregistrementId: String(id), action: 'MODIFICATION', utilisateurId: acteur.id,
      ancienStatut: avant.rows[0].statut, nouveauStatut: d.statut,
      details: { code: avant.rows[0].code, avant_pct: avant.rows[0].avancement_pct, apres_pct: d.avancement_pct },
    });
    res.json({ ok: true });
  }, 'REDD+');
});

// --- Paiements basés sur les résultats : POST / PUT / DELETE -------------------------------
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const paiementSchema = z
  .object({
    source: z.string().trim().min(2).max(160),
    bailleur_id: z.coerce.number().int().positive().nullable().optional(),
    periode_debut: date,
    periode_fin: date,
    tco2: z.coerce.number().positive().max(1e12),
    montant_usd: z.coerce.number().nonnegative().max(1e13),
    date_paiement: date.nullable().optional(),
    reference: z.string().trim().max(120).nullable().optional(),
    projet_id: z.string().uuid().nullable().optional(),
    commentaire: z.string().trim().max(2000).nullable().optional(),
  })
  .refine((d) => d.periode_fin >= d.periode_debut, {
    path: ['periode_fin'], message: 'La fin de période doit suivre son début.',
  });

const valeursPaiement = (d: z.infer<typeof paiementSchema>) => [
  d.source, d.bailleur_id ?? null, d.periode_debut, d.periode_fin, d.tco2, d.montant_usd,
  d.date_paiement ?? null, d.reference || null, d.projet_id ?? null, d.commentaire || null,
];

function lirePaiement(body: unknown, res: import('express').Response) {
  const parsed = paiementSchema.safeParse(body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message ?? 'Données invalides.', details: parsed.error.flatten(),
    });
    return null;
  }
  return parsed.data;
}

// Violation de clé étrangère (bailleur / projet inexistant) → 400 lisible.
function fkInvalide(e: unknown): never {
  if ((e as { code?: string }).code === '23503') throw new ErreurMetier(400, 'Bailleur ou projet inexistant.');
  throw e;
}

reddRouter.post('/paiements', authenticate, requirePermission('redd:manage'), async (req, res) => {
  const d = lirePaiement(req.body, res);
  if (!d) return;
  await avecTransaction(res, req.user, async (client, acteur) => {
    const { rows } = await client
      .query(
        `INSERT INTO redd_paiements (source, bailleur_id, periode_debut, periode_fin, tco2, montant_usd, date_paiement,
                                     reference, projet_id, commentaire, saisi_par)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
        [...valeursPaiement(d), acteur.id],
      )
      .catch(fkInvalide);
    await journaliser(client, {
      table: 'redd_paiements', enregistrementId: String(rows[0].id), action: 'CREATION', utilisateurId: acteur.id,
      details: { source: d.source, tco2: d.tco2, montant_usd: d.montant_usd },
    });
    const r = await client.query(`${SQL_PAIEMENTS} WHERE r.id = $1`, [rows[0].id]);
    res.status(201).json({ paiement: r.rows[0] });
  }, 'REDD+');
});

reddRouter.put('/paiements/:id', authenticate, requirePermission('redd:manage'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    res.status(404).json({ error: 'Paiement introuvable.' });
    return;
  }
  const d = lirePaiement(req.body, res);
  if (!d) return;
  await avecTransaction(res, req.user, async (client, acteur) => {
    const avant = await client.query(`${SQL_PAIEMENTS} WHERE r.id = $1`, [id]);
    if (!avant.rows[0]) throw new ErreurMetier(404, 'Paiement introuvable.');
    await client
      .query(
        `UPDATE redd_paiements SET source = $1, bailleur_id = $2, periode_debut = $3, periode_fin = $4, tco2 = $5,
                montant_usd = $6, date_paiement = $7, reference = $8, projet_id = $9, commentaire = $10
          WHERE id = $11`,
        [...valeursPaiement(d), id],
      )
      .catch(fkInvalide);
    await journaliser(client, {
      table: 'redd_paiements', enregistrementId: String(id), action: 'MODIFICATION', utilisateurId: acteur.id,
      details: {
        avant: { source: avant.rows[0].source, tco2: avant.rows[0].tco2, montant_usd: avant.rows[0].montant_usd },
        apres: { source: d.source, tco2: d.tco2, montant_usd: d.montant_usd },
      },
    });
    const r = await client.query(`${SQL_PAIEMENTS} WHERE r.id = $1`, [id]);
    res.json({ paiement: r.rows[0] });
  }, 'REDD+');
});

reddRouter.delete('/paiements/:id', authenticate, requirePermission('redd:manage'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    res.status(404).json({ error: 'Paiement introuvable.' });
    return;
  }
  await avecTransaction(res, req.user, async (client, acteur) => {
    const { rows } = await client.query(
      `DELETE FROM redd_paiements WHERE id = $1 RETURNING source, tco2::float8 AS tco2, montant_usd::float8 AS montant_usd`,
      [id],
    );
    if (!rows[0]) throw new ErreurMetier(404, 'Paiement introuvable.');
    await journaliser(client, {
      table: 'redd_paiements', enregistrementId: String(id), action: 'SUPPRESSION', utilisateurId: acteur.id,
      details: rows[0],
    });
    res.json({ supprime: true });
  }, 'REDD+');
});
