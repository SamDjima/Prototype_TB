import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { authenticate, requirePermission } from '../middleware/auth.js';
import { journaliser } from '../audit.js';
import { avecTransaction } from '../transaction.js';

export const referentielsRouter = Router();

// Référentiel = table + colonnes éditables + schéma de validation.
// Les noms de table/colonnes proviennent d'une config statique (pas d'injection).
interface RefConfig {
  table: string;
  cols: string[];
  schema: z.ZodObject<z.ZodRawShape>;
}

const couleur = z.string().regex(/^#[0-9A-Fa-f]{6}$/);

const CONFIGS: RefConfig[] = [
  {
    table: 'bailleurs',
    cols: ['code', 'nom', 'type', 'pays_siege', 'couleur', 'ordre', 'actif'],
    schema: z.object({
      code: z.string().min(1).max(20),
      nom: z.string().min(1).max(120),
      type: z.enum(['Multilatéral', 'Bilatéral', 'Fonds vertical', 'Agence ONU', 'Privé']).optional(),
      pays_siege: z.string().max(80).optional(),
      couleur: couleur.optional(),
      ordre: z.number().int().optional(),
      actif: z.boolean().optional(),
    }),
  },
  {
    table: 'secteurs',
    cols: ['code', 'nom', 'couleur', 'ordre', 'actif'],
    schema: z.object({
      code: z.string().min(1).max(20),
      nom: z.string().min(1).max(80),
      couleur: couleur.optional(),
      ordre: z.number().int().optional(),
      actif: z.boolean().optional(),
    }),
  },
  {
    table: 'programmes',
    cols: ['code', 'nom', 'description', 'actif', 'ordre'],
    schema: z.object({
      code: z.string().max(30).optional(),
      nom: z.string().min(1).max(160),
      description: z.string().max(2000).optional(),
      actif: z.boolean().optional(),
      ordre: z.number().int().optional(),
    }),
  },
  {
    table: 'partenaires_execution',
    cols: ['code', 'nom', 'type', 'actif', 'ordre'],
    schema: z.object({
      code: z.string().max(30).optional(),
      nom: z.string().min(1).max(160),
      type: z.string().max(60).optional(),
      actif: z.boolean().optional(),
      ordre: z.number().int().optional(),
    }),
  },
];

const PERM = 'referentiel:manage' as const;

for (const cfg of CONFIGS) {
  const base = `/${cfg.table}`;

  // Liste (toutes les entrées, y compris inactives).
  referentielsRouter.get(base, authenticate, requirePermission(PERM), async (_req, res) => {
    const rows = await query(`SELECT * FROM ${cfg.table} ORDER BY ordre, nom`);
    res.json({ items: rows });
  });

  // Création.
  referentielsRouter.post(base, authenticate, requirePermission(PERM), async (req, res) => {
    const parsed = cfg.schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Données invalides.', details: parsed.error.flatten() });
      return;
    }
    const d = parsed.data as Record<string, unknown>;
    const cols = cfg.cols.filter((c) => d[c] !== undefined);
    const vals = cols.map((c) => d[c]);
    const ph = cols.map((_, i) => `$${i + 1}`).join(',');
    try {
      const rows = await query(`INSERT INTO ${cfg.table} (${cols.join(',')}) VALUES (${ph}) RETURNING *`, vals);
      res.status(201).json({ item: rows[0] });
    } catch (e) {
      if ((e as { code?: string }).code === '23505') {
        res.status(409).json({ error: 'Doublon : code ou nom déjà existant.' });
        return;
      }
      throw e;
    }
  });

  // Mise à jour partielle.
  referentielsRouter.put(`${base}/:id`, authenticate, requirePermission(PERM), async (req, res) => {
    const parsed = cfg.schema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Données invalides.' });
      return;
    }
    const d = parsed.data as Record<string, unknown>;
    const cols = cfg.cols.filter((c) => d[c] !== undefined);
    if (cols.length === 0) {
      res.status(400).json({ error: 'Aucun champ à mettre à jour.' });
      return;
    }
    const set = cols.map((c, i) => `${c} = $${i + 1}`).join(', ');
    const vals = cols.map((c) => d[c]);
    try {
      const rows = await query(
        `UPDATE ${cfg.table} SET ${set} WHERE id = $${cols.length + 1} RETURNING *`,
        [...vals, req.params.id],
      );
      if (!rows[0]) {
        res.status(404).json({ error: 'Entrée introuvable.' });
        return;
      }
      res.json({ item: rows[0] });
    } catch (e) {
      if ((e as { code?: string }).code === '23505') {
        res.status(409).json({ error: 'Doublon : code ou nom déjà existant.' });
        return;
      }
      throw e;
    }
  });

  // Colonne de projets référençant ce référentiel (pour le contrôle avant suppression).
  const fkColonne: Record<string, string | undefined> = {
    bailleurs: 'bailleur_id',
    secteurs: 'secteur_id',
  };

  // Suppression (refusée et expliquée si l'entrée est associée à des projets — jamais d'erreur 500).
  referentielsRouter.delete(`${base}/:id`, authenticate, requirePermission(PERM), async (req, res) => {
    const col = fkColonne[cfg.table];
    if (col) {
      const c = await query<{ n: string }>(`SELECT count(*) AS n FROM projets WHERE ${col} = $1`, [req.params.id]);
      const n = Number(c[0]?.n ?? 0);
      if (n > 0) {
        res.status(409).json({ error: `Ce référentiel est associé à ${n} projet(s) et ne peut pas être supprimé — désactivez-le plutôt.` });
        return;
      }
    }
    try {
      const rows = await query(`DELETE FROM ${cfg.table} WHERE id = $1 RETURNING id`, [req.params.id]);
      if (!rows[0]) {
        res.status(404).json({ error: 'Entrée introuvable.' });
        return;
      }
      res.json({ supprime: true });
    } catch (e) {
      if ((e as { code?: string }).code === '23503') {
        res.status(409).json({ error: 'Entrée référencée ailleurs : suppression impossible (désactivez-la plutôt).' });
        return;
      }
      throw e;
    }
  });
}

// Provinces / zones géographiques — CRUD (Mod 23 ; DSO + Admin via referentiel:manage).
// Alimente dynamiquement le sélecteur « Province » du formulaire de déclaration.
const provinceSchema = z.object({
  province: z.string().min(1).max(60),
  code: z.string().min(1).max(10),
  chef_lieu: z.string().min(1).max(60),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  couleur: couleur.optional(),
});
const PROV_COLS = ['province', 'code', 'chef_lieu', 'latitude', 'longitude', 'couleur'];

referentielsRouter.get('/provinces', authenticate, requirePermission(PERM), async (_req, res) => {
  const rows = await query(`SELECT id, province, code, chef_lieu, latitude, longitude, couleur FROM localisation ORDER BY province`);
  res.json({ items: rows });
});

referentielsRouter.post('/provinces', authenticate, requirePermission(PERM), async (req, res) => {
  const parsed = provinceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Données invalides.', details: parsed.error.flatten() });
    return;
  }
  const d = parsed.data as Record<string, unknown>;
  const cols = PROV_COLS.filter((c) => d[c] !== undefined);
  const vals = cols.map((c) => d[c]);
  const ph = cols.map((_, i) => `$${i + 1}`).join(',');
  try {
    const rows = await query(`INSERT INTO localisation (${cols.join(',')}) VALUES (${ph}) RETURNING *`, vals);
    res.status(201).json({ item: rows[0] });
  } catch (e) {
    if ((e as { code?: string }).code === '23505') {
      res.status(409).json({ error: 'Doublon : province ou code déjà existant.' });
      return;
    }
    throw e;
  }
});

referentielsRouter.put('/provinces/:id', authenticate, requirePermission(PERM), async (req, res) => {
  const parsed = provinceSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Données invalides.' });
    return;
  }
  const d = parsed.data as Record<string, unknown>;
  const cols = PROV_COLS.filter((c) => d[c] !== undefined);
  if (cols.length === 0) {
    res.status(400).json({ error: 'Aucun champ à mettre à jour.' });
    return;
  }
  const set = cols.map((c, i) => `${c} = $${i + 1}`).join(', ');
  const vals = cols.map((c) => d[c]);
  try {
    const rows = await query(`UPDATE localisation SET ${set} WHERE id = $${cols.length + 1} RETURNING *`, [...vals, req.params.id]);
    if (!rows[0]) {
      res.status(404).json({ error: 'Province introuvable.' });
      return;
    }
    res.json({ item: rows[0] });
  } catch (e) {
    if ((e as { code?: string }).code === '23505') {
      res.status(409).json({ error: 'Doublon : province ou code déjà existant.' });
      return;
    }
    throw e;
  }
});

referentielsRouter.delete('/provinces/:id', authenticate, requirePermission(PERM), async (req, res) => {
  const c = await query<{ n: string }>(`SELECT count(*) AS n FROM projets WHERE localisation_id = $1`, [req.params.id]);
  const n = Number(c[0]?.n ?? 0);
  if (n > 0) {
    res.status(409).json({ error: `Cette province est associée à ${n} projet(s) et ne peut pas être supprimée.` });
    return;
  }
  try {
    const rows = await query(`DELETE FROM localisation WHERE id = $1 RETURNING id`, [req.params.id]);
    if (!rows[0]) {
      res.status(404).json({ error: 'Province introuvable.' });
      return;
    }
    res.json({ supprime: true });
  } catch (e) {
    if ((e as { code?: string }).code === '23503') {
      res.status(409).json({ error: 'Province référencée par des projets : suppression impossible.' });
      return;
    }
    throw e;
  }
});

// =============================================================================
// Taux de change d'affichage (lot B). Les montants restent saisis et stockés en USD ;
// ces taux ne servent qu'à l'affichage en XAF ou en EUR. EUR/XAF est une parité fixe
// (655,957) : seul le taux USD/XAF est saisi. Historique conservé (pas de suppression).
// =============================================================================
const tauxSchema = z.object({
  devise: z.literal('USD'),
  xaf_par_unite: z.number().positive().max(100000),
  date_effet: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  source: z.string().trim().min(3).max(200),
});

referentielsRouter.get('/taux', authenticate, requirePermission(PERM), async (_req, res) => {
  const rows = await query(
    `SELECT t.id, t.devise, t.xaf_par_unite::float8 AS xaf_par_unite, to_char(t.date_effet, 'YYYY-MM-DD') AS date_effet,
            t.source, u.prenom || ' ' || u.nom AS saisi_par_nom, t.cree_le
       FROM taux_change t LEFT JOIN utilisateurs u ON u.id = t.saisi_par
      ORDER BY t.devise, t.date_effet DESC`,
  );
  res.json({ items: rows });
});

referentielsRouter.post('/taux', authenticate, requirePermission(PERM), async (req, res) => {
  const parsed = tauxSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Taux invalide : devise USD, taux positif, date AAAA-MM-JJ et source obligatoires.' });
    return;
  }
  const d = parsed.data;
  await avecTransaction(res, req.user, async (client, acteur) => {
    const r = await client.query(
      `INSERT INTO taux_change (devise, xaf_par_unite, date_effet, source, saisi_par)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (devise, date_effet) DO NOTHING
       RETURNING id`,
      [d.devise, d.xaf_par_unite, d.date_effet, d.source, acteur.id],
    );
    if (!r.rows[0]) {
      res.status(409).json({ error: 'Un taux existe déjà pour cette date.' });
      return;
    }
    await journaliser(client, {
      table: 'taux_change', enregistrementId: String(r.rows[0].id), action: 'CREATION', utilisateurId: acteur.id,
      details: d,
    });
    res.status(201).json({ taux: { id: r.rows[0].id, ...d } });
  });
});
