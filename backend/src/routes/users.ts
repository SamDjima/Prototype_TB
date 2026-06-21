import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { pool, query } from '../db.js';
import { authenticate, requirePermission } from '../middleware/auth.js';
import { journaliser } from '../audit.js';
import { ROLES } from '../rbac.js';

export const usersRouter = Router();

const roleEnum = z.enum(ROLES as [string, ...string[]]);

// Cohérence du lien bailleur (contrainte chk_bailleur_lien).
function lienBailleurValide(role: string, bailleurId: number | null | undefined): boolean {
  return (role === 'bailleur') === (bailleurId != null);
}

// GET /api/users — liste des comptes.
usersRouter.get('/', authenticate, requirePermission('admin:users'), async (_req, res) => {
  const rows = await query(
    `SELECT u.id, u.nom, u.prenom, u.email, u.role, u.fonction, u.actif,
            u.derniere_connexion, u.institution_id, u.bailleur_id,
            i.nom AS institution_nom, b.nom AS bailleur_nom
       FROM utilisateurs u
       LEFT JOIN institutions i ON i.id = u.institution_id
       LEFT JOIN bailleurs b ON b.id = u.bailleur_id
      ORDER BY u.nom, u.prenom`,
  );
  res.json({ utilisateurs: rows, count: rows.length });
});

// GET /api/users/:id/connexions — historique de connexion.
usersRouter.get('/:id/connexions', authenticate, requirePermission('admin:users'), async (req, res) => {
  const rows = await query(
    `SELECT id, cree_le FROM historique
      WHERE action = 'CONNEXION' AND utilisateur_id = $1::uuid
      ORDER BY cree_le DESC LIMIT 50`,
    [req.params.id],
  );
  res.json({ connexions: rows, count: rows.length });
});

const createSchema = z.object({
  nom: z.string().min(1).max(80),
  prenom: z.string().min(1).max(80),
  email: z.string().email().max(160),
  role: roleEnum,
  fonction: z.string().max(120).optional(),
  institution_id: z.string().uuid().nullable().optional(),
  bailleur_id: z.number().int().positive().nullable().optional(),
  motDePasse: z.string().min(6).max(200),
});

// POST /api/users — créer un compte.
usersRouter.post('/', authenticate, requirePermission('admin:users'), async (req, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Données invalides.', details: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  if (!lienBailleurValide(d.role, d.bailleur_id ?? null)) {
    res.status(400).json({ error: 'Le rôle « bailleur » exige un bailleur lié (et inversement).' });
    return;
  }
  const hash = await bcrypt.hash(d.motDePasse, 10);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `INSERT INTO utilisateurs (nom, prenom, email, mot_de_passe_hash, role, fonction, institution_id, bailleur_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, email`,
      [d.nom, d.prenom, d.email, hash, d.role, d.fonction ?? null, d.institution_id ?? null, d.bailleur_id ?? null],
    );
    await journaliser(client, {
      table: 'utilisateurs',
      enregistrementId: rows[0].id,
      action: 'CREATION',
      utilisateurId: req.user!.id,
      details: { email: d.email, role: d.role },
    });
    await client.query('COMMIT');
    res.status(201).json({ utilisateur: rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    if ((err as { code?: string }).code === '23505') {
      res.status(409).json({ error: 'Cet email est déjà utilisé.' });
      return;
    }
    console.error('[users] création', err);
    res.status(500).json({ error: 'Échec de la création du compte.' });
  } finally {
    client.release();
  }
});

const updateSchema = z.object({
  role: roleEnum.optional(),
  fonction: z.string().max(120).nullable().optional(),
  actif: z.boolean().optional(),
  institution_id: z.string().uuid().nullable().optional(),
  bailleur_id: z.number().int().positive().nullable().optional(),
});

// PUT /api/users/:id — modifier rôle / activation / rattachements.
usersRouter.put('/:id', authenticate, requirePermission('admin:users'), async (req, res) => {
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Données invalides.' });
    return;
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const cur = await client.query(`SELECT role, bailleur_id FROM utilisateurs WHERE id = $1 FOR UPDATE`, [req.params.id]);
    if (cur.rowCount === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Compte introuvable.' });
      return;
    }
    const d = parsed.data;
    const role = d.role ?? cur.rows[0].role;
    const bailleurId = d.bailleur_id !== undefined ? d.bailleur_id : cur.rows[0].bailleur_id;
    if (!lienBailleurValide(role, bailleurId)) {
      await client.query('ROLLBACK');
      res.status(400).json({ error: 'Le rôle « bailleur » exige un bailleur lié (et inversement).' });
      return;
    }
    const { rows } = await client.query(
      `UPDATE utilisateurs
          SET role = $1,
              fonction = COALESCE($2, fonction),
              actif = COALESCE($3, actif),
              institution_id = $4,
              bailleur_id = $5
        WHERE id = $6
        RETURNING id, role, actif`,
      [
        role,
        d.fonction ?? null,
        d.actif ?? null,
        d.institution_id !== undefined ? d.institution_id : null,
        bailleurId,
        req.params.id,
      ],
    );
    await journaliser(client, {
      table: 'utilisateurs',
      enregistrementId: String(req.params.id),
      action: 'MODIFICATION',
      utilisateurId: req.user!.id,
      details: { role, actif: rows[0].actif },
    });
    await client.query('COMMIT');
    res.json({ utilisateur: rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[users] update', err);
    res.status(500).json({ error: 'Échec de la mise à jour.' });
  } finally {
    client.release();
  }
});

// POST /api/users/:id/reset-password — réinitialise le mot de passe.
usersRouter.post('/:id/reset-password', authenticate, requirePermission('admin:users'), async (req, res) => {
  const schema = z.object({ motDePasse: z.string().min(6).max(200) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Mot de passe invalide (6 caractères minimum).' });
    return;
  }
  const hash = await bcrypt.hash(parsed.data.motDePasse, 10);
  const rows = await query(`UPDATE utilisateurs SET mot_de_passe_hash = $1 WHERE id = $2 RETURNING id`, [
    hash,
    req.params.id,
  ]);
  if (!rows[0]) {
    res.status(404).json({ error: 'Compte introuvable.' });
    return;
  }
  res.json({ reinitialise: true });
});

// DELETE /api/users/:id — supprimer un compte (interdit sur son propre compte).
usersRouter.delete('/:id', authenticate, requirePermission('admin:users'), async (req, res) => {
  if (req.params.id === req.user!.id) {
    res.status(400).json({ error: 'Vous ne pouvez pas supprimer votre propre compte.' });
    return;
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const rows = await client.query(`DELETE FROM utilisateurs WHERE id = $1 RETURNING email`, [req.params.id]);
    if (rows.rowCount === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Compte introuvable.' });
      return;
    }
    await journaliser(client, {
      table: 'utilisateurs',
      enregistrementId: String(req.params.id),
      action: 'SUPPRESSION',
      utilisateurId: req.user!.id,
      details: { email: rows.rows[0].email },
    });
    await client.query('COMMIT');
    res.json({ supprime: true });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[users] delete', err);
    res.status(500).json({ error: 'Échec de la suppression.' });
  } finally {
    client.release();
  }
});
