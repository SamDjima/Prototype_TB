import { Router } from 'express';
import { query } from '../db.js';
import { authenticate } from '../middleware/auth.js';

export const referenceRouter = Router();

// GET /api/reference — données de référence pour les listes déroulantes des formulaires.
referenceRouter.get('/', authenticate, async (_req, res) => {
  const [secteurs, bailleurs, provinces, institutions] = await Promise.all([
    query(`SELECT id, code, nom, couleur FROM secteurs ORDER BY ordre, nom`),
    query(`SELECT id, code, nom FROM bailleurs ORDER BY nom`),
    query(`SELECT id, province, code, chef_lieu FROM localisation ORDER BY province`),
    query(`SELECT id, nom, type FROM institutions WHERE statut = 'Validée' ORDER BY nom`),
  ]);
  res.json({ secteurs, bailleurs, provinces, institutions });
});
