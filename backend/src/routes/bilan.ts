// GET /api/bilan?annee=&semestre= — bilan semestriel (lot E, L13), réservé à bilan:read
// (Administrateur, DG, DSO). Sans paramètre : dernier arrêté disponible.
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { authenticate, requirePermission } from '../middleware/auth.js';
import { calculerBilan } from '../bilan.js';

export const bilanRouter = Router();

const schema = z.object({
  annee: z.coerce.number().int().min(2015).max(2100).optional(),
  semestre: z.coerce.number().int().min(1).max(2).optional(),
});

bilanRouter.get('/', authenticate, requirePermission('bilan:read'), async (req, res) => {
  const q = schema.safeParse(req.query);
  if (!q.success || (q.data.annee === undefined) !== (q.data.semestre === undefined)) {
    res.status(400).json({ error: 'Semestre invalide.' });
    return;
  }
  const client = await pool.connect();
  try {
    const demande = q.data.annee && q.data.semestre ? { annee: q.data.annee, semestre: q.data.semestre as 1 | 2 } : null;
    const bilan = await calculerBilan(client, demande);
    if (!bilan) {
      res.status(404).json({ error: 'Aucun arrêté semestriel pour cette période.' });
      return;
    }
    res.json(bilan);
  } finally {
    client.release();
  }
});
