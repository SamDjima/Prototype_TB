import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query } from '../db.js';
import { signToken, authenticate } from '../middleware/auth.js';
import { permissionsFor, RBAC, type Role } from '../rbac.js';

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().email(),
  motDePasse: z.string().min(1),
});

interface UserRow {
  id: string;
  email: string;
  role: Role;
  nom: string;
  prenom: string;
  fonction: string | null;
  mot_de_passe_hash: string;
  actif: boolean;
}

// POST /api/auth/login
authRouter.post('/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Email et mot de passe requis.' });
    return;
  }
  const { email, motDePasse } = parsed.data;

  const rows = await query<UserRow>(
    `SELECT id, email, role, nom, prenom, fonction, mot_de_passe_hash, actif
       FROM utilisateurs
      WHERE lower(email) = lower($1)
      LIMIT 1`,
    [email],
  );
  const user = rows[0];

  // Réponse uniforme pour ne pas révéler l'existence du compte.
  if (!user || !user.actif || !(await bcrypt.compare(motDePasse, user.mot_de_passe_hash))) {
    res.status(401).json({ error: 'Identifiants invalides.' });
    return;
  }

  await query(`UPDATE utilisateurs SET derniere_connexion = now() WHERE id = $1`, [user.id]);
  await query(
    `INSERT INTO historique (table_concernee, enregistrement_id, action, utilisateur_id)
     VALUES ('utilisateurs', $1::text, 'CONNEXION', $1::uuid)`,
    [user.id],
  );

  const authUser = {
    id: user.id,
    email: user.email,
    role: user.role,
    nom: user.nom,
    prenom: user.prenom,
  };
  const token = signToken(authUser);

  res.json({
    token,
    user: {
      ...authUser,
      fonction: user.fonction,
      badge: RBAC[user.role].badge,
      description: RBAC[user.role].description,
      permissions: permissionsFor(user.role),
    },
  });
});

// GET /api/auth/me — profil courant + permissions
authRouter.get('/me', authenticate, (req, res) => {
  const u = req.user!;
  res.json({
    user: {
      ...u,
      badge: RBAC[u.role].badge,
      description: RBAC[u.role].description,
      permissions: permissionsFor(u.role),
    },
  });
});
