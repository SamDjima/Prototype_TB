// GET /api/bilan?annee=&semestre=&entite= — bilan semestriel (lot E, L13).
// Administrateur, DG, DSO (bilan:read) : toutes entités, ou une entité au choix.
// Membres d'entité (bilan:read:own) : bilan de LEUR entité seulement (paramètre ignoré).
// Sans semestre : dernier arrêté disponible.
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { authenticate } from '../middleware/auth.js';
import { hasPermission } from '../rbac.js';
import { calculerBilan, entiteDuBilan, entitesDuBilan } from '../bilan.js';

export const bilanRouter = Router();

const schema = z.object({
  annee: z.coerce.number().int().min(2015).max(2100).optional(),
  semestre: z.coerce.number().int().min(1).max(2).optional(),
  entite: z.string().uuid().optional(),
});

bilanRouter.get('/', authenticate, async (req, res) => {
  const user = req.user!;
  if (!hasPermission(user.role, 'bilan:read') && !hasPermission(user.role, 'bilan:read:own')) {
    res.status(403).json({ error: 'Permission refusée.' });
    return;
  }
  const q = schema.safeParse(req.query);
  if (!q.success || (q.data.annee === undefined) !== (q.data.semestre === undefined)) {
    res.status(400).json({ error: 'Semestre invalide.' });
    return;
  }
  const client = await pool.connect();
  try {
    const demande = q.data.annee && q.data.semestre ? { annee: q.data.annee, semestre: q.data.semestre as 1 | 2 } : null;
    const e = await entiteDuBilan(client, user, q.data.entite);
    if ('code' in e) {
      res.status(e.code).json({ error: e.erreur });
      return;
    }
    const bilan = await calculerBilan(client, demande, e.entite);
    if (!bilan) {
      res.status(404).json({ error: 'Aucun arrêté semestriel pour cette période.' });
      return;
    }
    // Sélecteur d'entité : lecture globale seulement.
    const entites = hasPermission(user.role, 'bilan:read') ? await entitesDuBilan(client) : null;
    res.json({ ...bilan, entites });
  } finally {
    client.release();
  }
});
