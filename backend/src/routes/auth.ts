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
  qualite: string | null;
  institution_id: string | null;
  bailleur_id: number | null;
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
    `SELECT id, email, role, nom, prenom, fonction, qualite, institution_id, bailleur_id, mot_de_passe_hash, actif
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
    institution_id: user.institution_id,
    bailleur_id: user.bailleur_id,
  };
  const token = signToken(authUser);

  res.json({
    token,
    user: {
      ...authUser,
      fonction: user.fonction,
      qualite: user.qualite,
      badge: RBAC[user.role].badge,
      description: RBAC[user.role].description,
      permissions: permissionsFor(user.role),
    },
  });
});

// GET /api/auth/me — profil courant + permissions, relus en base (un compte désactivé
// ou dont le rôle a changé ne conserve pas les droits de son jeton).
authRouter.get('/me', authenticate, async (req, res) => {
  const rows = await query<UserRow>(
    `SELECT id, email, role, nom, prenom, fonction, qualite, institution_id, bailleur_id, actif
       FROM utilisateurs WHERE id = $1`,
    [req.user!.id],
  );
  const user = rows[0];
  if (!user || !user.actif) {
    res.status(401).json({ error: 'Session invalide.' });
    return;
  }
  res.json({
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      nom: user.nom,
      prenom: user.prenom,
      institution_id: user.institution_id ?? null,
      bailleur_id: user.bailleur_id ?? null,
      fonction: user.fonction ?? null,
      qualite: user.qualite ?? null,
      badge: RBAC[user.role].badge,
      description: RBAC[user.role].description,
      permissions: permissionsFor(user.role),
    },
  });
});
