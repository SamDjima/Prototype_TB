import { Router } from 'express';
import { query } from '../db.js';
import { authenticate } from '../middleware/auth.js';

export const referenceRouter = Router();

// GET /api/reference — données de référence pour les listes déroulantes des formulaires.
// Toutes les listes filtrent les entrées « actif » et respectent l'ordre d'affichage.
referenceRouter.get('/', authenticate, async (_req, res) => {
  const [secteurs, bailleurs, provinces, programmes, partenaires, institutions, taux] = await Promise.all([
    query(`SELECT id, code, nom, couleur FROM secteurs WHERE actif ORDER BY ordre, nom`),
    query(`SELECT id, code, nom, type FROM bailleurs WHERE actif ORDER BY ordre, nom`),
    query(`SELECT id, province, code, chef_lieu FROM localisation ORDER BY province`),
    query(`SELECT id, code, nom FROM programmes WHERE actif ORDER BY ordre, nom`),
    query(`SELECT id, code, nom, type FROM partenaires_execution WHERE actif ORDER BY ordre, nom`),
    // Entités : utilisées comme porteur et comme rôles « qui fait quoi ».
    query(`SELECT id, nom, type, categorie, ministere_tutelle, statut_membre_agadev, statut_accreditee
             FROM institutions WHERE statut = 'Validée' ORDER BY nom`),
    // Taux en vigueur (XAF par unité) pour la conversion d'affichage.
    query(`SELECT DISTINCT ON (devise) devise, xaf_par_unite::float8 AS xaf_par_unite,
                  to_char(date_effet, 'YYYY-MM-DD') AS date_effet, source
             FROM taux_change WHERE date_effet <= CURRENT_DATE
            ORDER BY devise, date_effet DESC`),
  ]);
  res.json({ secteurs, bailleurs, provinces, programmes, partenaires, institutions, taux });
});
