import { Router } from 'express';
import { query } from '../db.js';
import { authenticate, requirePermission } from '../middleware/auth.js';

export const adminRouter = Router();

// GET /api/admin/stats — statistiques système (vue v_admin_stats).
adminRouter.get('/stats', authenticate, requirePermission('admin:dashboard'), async (_req, res) => {
  const [stats] = await query(`SELECT * FROM v_admin_stats`);
  res.json({ stats });
});

// GET /api/admin/alertes — projets à actualiser ou dormants (§7.5, vue v_projets_etat_suivi).
adminRouter.get('/alertes', authenticate, requirePermission('admin:dashboard'), async (_req, res) => {
  const rows = await query(
    `SELECT v.projet_id AS id, v.code_projet, v.nom, v.etat, v.derniere_validation,
            v.dernier_arrete_annee, v.dernier_arrete_semestre, b.nom AS bailleur_nom, i.nom AS institution_nom
       FROM v_projets_etat_suivi v
       LEFT JOIN bailleurs b ON b.id = v.bailleur_id
       LEFT JOIN institutions i ON i.id = v.institution_id
      WHERE v.etat IN ('a_actualiser', 'dormant')
      ORDER BY v.etat DESC, v.derniere_validation NULLS FIRST`,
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
