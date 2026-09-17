import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { hasPermission, type Permission, type Role } from '../rbac.js';

export interface AuthUser {
  id: string;
  email: string;
  role: Role;
  nom: string;
  prenom: string;
  institution_id?: string | null;
  bailleur_id?: number | null;
}

// Augmente Request avec l'utilisateur authentifié.
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export interface JwtPayload extends AuthUser {
  iat?: number;
  exp?: number;
}

export function signToken(user: AuthUser): string {
  return jwt.sign(user, config.jwt.secret, {
    expiresIn: config.jwt.expiresIn as jwt.SignOptions['expiresIn'],
  });
}

// Vérifie le jeton JWT (Bearer) et attache req.user.
export function authenticate(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Jeton d’authentification manquant.' });
    return;
  }
  const token = header.slice('Bearer '.length);
  try {
    const payload = jwt.verify(token, config.jwt.secret) as JwtPayload;
    req.user = {
      id: payload.id,
      email: payload.email,
      role: payload.role,
      nom: payload.nom,
      prenom: payload.prenom,
      institution_id: payload.institution_id ?? null,
      bailleur_id: payload.bailleur_id ?? null,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Jeton invalide ou expiré.' });
  }
}

// Garde par rôle : seul(s) le(s) rôle(s) listé(s) peuvent passer.
export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Non authentifié.' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: 'Accès refusé pour ce profil.' });
      return;
    }
    next();
  };
}

// Garde par permission RBAC fine.
export function requirePermission(permission: Permission) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Non authentifié.' });
      return;
    }
    if (!hasPermission(req.user.role, permission)) {
      res.status(403).json({ error: `Permission requise : ${permission}.` });
      return;
    }
    next();
  };
}
