import { Router } from 'express';
import { query } from '../db.js';
import { authenticate, requirePermission } from '../middleware/auth.js';

export const adminRouter = Router();

// GET /api/admin/stats — statistiques système (vue v_admin_stats).
adminRouter.get('/stats', authenticate, requirePermission('admin:dashboard'), async (_req, res) => {
  const [stats] = await query(`SELECT * FROM v_admin_stats`);
  res.json({ stats });
});

// GET /api/admin/alertes — projets actifs sans suivi récent (vue v_projets_sans_suivi).
adminRouter.get('/alertes', authenticate, requirePermission('admin:dashboard'), async (_req, res) => {
  const rows = await query(
    `SELECT v.*, b.nom AS bailleur_nom
       FROM v_projets_sans_suivi v
       LEFT JOIN bailleurs b ON b.id = v.bailleur_id
      ORDER BY v.dernier_suivi_le NULLS FIRST`,
  );
  res.json({ alertes: rows, count: rows.length });
});

// GET /api/admin/audit — journal d'audit (historique), le plus récent d'abord.
adminRouter.get('/audit', authenticate, requirePermission('admin:dashboard'), async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  const rows = await query(
    `SELECT h.id, h.table_concernee, h.enregistrement_id, h.action,
            h.ancien_statut, h.nouveau_statut, h.details, h.cree_le,
            u.nom, u.prenom, u.email
       FROM historique h
       LEFT JOIN utilisateurs u ON u.id = h.utilisateur_id
      ORDER BY h.cree_le DESC
      LIMIT ${limit}`,
  );
  res.json({ audit: rows, count: rows.length });
});
