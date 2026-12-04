import { Router } from 'express';
import { query } from '../db.js';
import { authenticate, requirePermission } from '../middleware/auth.js';
import { executerMoteurNotifications } from '../notifications.js';

export const notificationsRouter = Router();

// GET /api/notifications — mes notifications (les plus récentes d'abord).
// ?non_lues=true pour ne renvoyer que les non lues ; ?limit=N (défaut 30, max 100).
notificationsRouter.get('/', authenticate, async (req, res) => {
  const user = req.user!;
  const nonLuesSeules = req.query.non_lues === 'true';
  const limit = Math.min(Number(req.query.limit) || 30, 100);

  const rows = await query(
    `SELECT id, type, titre, message, lien, projet_id, mise_a_jour_id, lu, lu_le, cree_le
       FROM notifications
      WHERE destinataire_id = $1
        ${nonLuesSeules ? 'AND lu = FALSE' : ''}
      ORDER BY lu, cree_le DESC
      LIMIT $2`,
    [user.id, limit],
  );
  res.json({ notifications: rows, count: rows.length });
});

// GET /api/notifications/compteur — nombre de notifications non lues.
notificationsRouter.get('/compteur', authenticate, async (req, res) => {
  const rows = await query<{ non_lues: string }>(
    `SELECT count(*)::int AS non_lues FROM notifications WHERE destinataire_id = $1 AND lu = FALSE`,
    [req.user!.id],
  );
  res.json({ non_lues: Number(rows[0]?.non_lues ?? 0) });
});

// POST /api/notifications/:id/lu — marque une notification comme lue (la sienne uniquement).
notificationsRouter.post('/:id/lu', authenticate, async (req, res) => {
  const rows = await query(
    `UPDATE notifications
        SET lu = TRUE, lu_le = COALESCE(lu_le, now())
      WHERE id = $1 AND destinataire_id = $2
      RETURNING id`,
    [req.params.id, req.user!.id],
  );
  if (rows.length === 0) {
    res.status(404).json({ error: 'Notification introuvable.' });
    return;
  }
  res.json({ id: rows[0].id, lu: true });
});

// POST /api/notifications/tout-lu — marque toutes mes notifications comme lues.
notificationsRouter.post('/tout-lu', authenticate, async (req, res) => {
  const rows = await query(
    `UPDATE notifications
        SET lu = TRUE, lu_le = COALESCE(lu_le, now())
      WHERE destinataire_id = $1 AND lu = FALSE
      RETURNING id`,
    [req.user!.id],
  );
  res.json({ marquees: rows.length });
});

// POST /api/notifications/run — déclenchement manuel du moteur (réservé admin).
notificationsRouter.post('/run', authenticate, requirePermission('admin:system'), async (_req, res) => {
  try {
    const creees = await executerMoteurNotifications();
    res.json({ creees });
  } catch (err) {
    console.error('[notif] Échec du déclenchement manuel :', err);
    res.status(500).json({ error: 'Échec du moteur de notifications.' });
  }
});
