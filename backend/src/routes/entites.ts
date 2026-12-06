import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { pool, query } from '../db.js';
import { authenticate, requirePermission } from '../middleware/auth.js';
import { hasPermission } from '../rbac.js';
import { journaliser } from '../audit.js';
import { uploadLogo, urlLogo } from '../upload.js';

export const entitesRouter = Router();

const CATEGORIES = [
  'Autorité Nationale de Coordination',
  'Ministère sectoriel',
  'Bailleur de fonds',
  "Agence d'exécution",
  'ONG',
  'Secteur privé',
  'Autre',
] as const;

// Dérive le `type` (legacy, NOT NULL) à partir de la catégorie AND.
const TYPE_PAR_CATEGORIE: Record<string, string> = {
  'Autorité Nationale de Coordination': 'Agence publique',
  'Ministère sectoriel': 'Ministère',
  'Bailleur de fonds': 'Secteur privé',
  "Agence d'exécution": 'Agence publique',
  ONG: 'ONG',
  'Secteur privé': 'Secteur privé',
  Autre: 'Secteur privé',
};

// Exécute un middleware multer en renvoyant 400 (au lieu de 500) sur erreur de filtre/taille.
const gererUpload =
  (mw: RequestHandler): RequestHandler =>
  (req, res, next) =>
    mw(req, res, (err: unknown) => {
      if (err) {
        res.status(400).json({ error: (err as Error).message });
        return;
      }
      next();
    });

// GET /api/entites — liste des entités (gestion, sous-onglet Administration → Entités).
// Périmètre : Admin/DSO (entite:manage) voient toutes les entités ; les autres profils
// autorisés (membres de l'entité, entite:edit:own) ne voient que leur propre entité.
entitesRouter.get('/', authenticate, async (req, res) => {
  const user = req.user!;
  const peutTout = hasPermission(user.role, 'entite:manage');
  // nb_membres : déclarants / validateurs actifs (avertissement si l'entité n'en a aucun).
  const cols = `i.id, i.nom, i.type, i.categorie, i.statut, i.statut_membre_and, i.statut_accreditee,
                i.candidate_accreditation, i.lecture_sectorielle, i.logo_url, i.ministere_tutelle,
                (SELECT count(*) FROM utilisateurs u
                  WHERE u.institution_id = i.id AND u.actif AND u.role IN ('declarant', 'validateur'))::int AS nb_membres,
                (SELECT count(*) FROM projets p WHERE p.institution_id = i.id)::int AS nb_projets,
                COALESCE((SELECT array_agg(s.secteur_id ORDER BY s.secteur_id) FROM institution_secteurs s
                           WHERE s.institution_id = i.id), '{}') AS secteurs_lecture`;
  if (peutTout) {
    const rows = await query(`SELECT ${cols} FROM institutions i ORDER BY i.nom`);
    res.json({ entites: rows, count: rows.length });
    return;
  }
  // Restreint à l'entité de rattachement de l'utilisateur.
  const rows = await query(
    `SELECT ${cols} FROM institutions i
       WHERE i.id = (SELECT institution_id FROM utilisateurs WHERE id = $1)
       ORDER BY i.nom`,
    [user.id],
  );
  res.json({ entites: rows, count: rows.length });
});

// GET /api/entites/:id — fiche détaillée.
entitesRouter.get('/:id', authenticate, async (req, res) => {
  const rows = await query(`SELECT * FROM institutions WHERE id = $1`, [req.params.id]);
  if (!rows[0]) {
    res.status(404).json({ error: 'Entité introuvable.' });
    return;
  }
  res.json({ entite: rows[0] });
});

// Chaîne vide → champ absent (blocs facultatifs du formulaire).
const vide = <T extends z.ZodTypeAny>(t: T) =>
  z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), t.optional());

const entiteSchema = z.object({
  nom: z.string().min(2).max(160),
  categorie: z.enum(CATEGORIES),
  ministere_tutelle: z.string().max(160).optional(),
  telephone: z.string().max(40).optional(),
  adresse: z.string().max(1000).optional(),
  // Contacts de l'entité (noms de colonnes historiques conservés) :
  //   referent_technique_* = Déclarant (obligatoire) ; point_focal_* = Validateur (facultatif :
  //   une entité peut ne compter qu'une personne — mais s'il est renseigné, il l'est entièrement).
  referent_technique_nom: z.string().min(1).max(160),
  referent_technique_prenom: z.string().min(1).max(160),
  referent_technique_email: z.string().email().max(160),
  referent_technique_tel: z.string().min(1).max(40),
  point_focal_nom: vide(z.string().min(1).max(160)),
  point_focal_prenom: vide(z.string().min(1).max(160)),
  point_focal_email: vide(z.string().email().max(160)),
  point_focal_tel: vide(z.string().min(1).max(40)),
}).refine(
  (d) => {
    const n = [d.point_focal_nom, d.point_focal_prenom, d.point_focal_email, d.point_focal_tel].filter(Boolean).length;
    return n === 0 || n === 4;
  },
  { message: 'Validateur : renseignez nom, prénom, email et téléphone, ou laissez le bloc vide.', path: ['point_focal_nom'] },
);

function colonnesEntite(d: z.infer<typeof entiteSchema>): { cols: string[]; vals: unknown[] } {
  const type = TYPE_PAR_CATEGORIE[d.categorie] ?? 'Secteur privé';
  // Contact principal : le Validateur s'il existe, sinon le Déclarant.
  const aValidateur = !!d.point_focal_email;
  const referentPrincipal = aValidateur
    ? `${d.point_focal_prenom} ${d.point_focal_nom}`.trim()
    : `${d.referent_technique_prenom} ${d.referent_technique_nom}`.trim();
  const emailPrincipal = aValidateur ? d.point_focal_email : d.referent_technique_email;
  return {
    cols: [
      'nom', 'type', 'categorie', 'ministere_tutelle', 'email', 'telephone', 'referent_principal',
      'referent_technique_nom', 'referent_technique_prenom', 'referent_technique_email', 'referent_technique_tel',
      'point_focal_nom', 'point_focal_prenom', 'point_focal_email', 'point_focal_tel', 'adresse',
    ],
    vals: [
      d.nom, type, d.categorie, d.ministere_tutelle ?? null, emailPrincipal, d.telephone ?? null, referentPrincipal,
      d.referent_technique_nom, d.referent_technique_prenom, d.referent_technique_email, d.referent_technique_tel,
      d.point_focal_nom ?? null, d.point_focal_prenom ?? null, d.point_focal_email ?? null, d.point_focal_tel ?? null, d.adresse ?? null,
    ],
  };
}

// POST /api/entites — créer une entité (statut « En attente » de validation DSO).
entitesRouter.post('/', authenticate, requirePermission('entite:create'), async (req, res) => {
  const parsed = entiteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Données invalides.', details: parsed.error.flatten() });
    return;
  }
  const { cols, vals } = colonnesEntite(parsed.data);
  const placeholders = cols.map((_, i) => `$${i + 1}`).join(',');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `INSERT INTO institutions (${cols.join(',')}, statut)
       VALUES (${placeholders}, 'En attente') RETURNING id, nom`,
      vals,
    );
    await journaliser(client, {
      table: 'institutions',
      enregistrementId: rows[0].id,
      action: 'CREATION',
      utilisateurId: req.user!.id,
      nouveauStatut: 'En attente',
      details: { nom: rows[0].nom, categorie: parsed.data.categorie },
    });
    await client.query('COMMIT');
    res.status(201).json({ entite: rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    if ((err as { code?: string }).code === '23505') {
      res.status(409).json({ error: 'Une entité portant ce nom existe déjà.' });
      return;
    }
    console.error('[entites] Échec création :', err);
    res.status(500).json({ error: "Échec de la création de l'entité." });
  } finally {
    client.release();
  }
});

// PUT /api/entites/:id — modifier une entité.
// Admin/DSO (entite:manage) : toute entité, sans re-validation.
// Membres de l'entité (entite:edit:own) : leur entité uniquement ; la modification repasse
// l'entité en statut « En attente » pour revalidation DSO (Mod 19, version légère).
entitesRouter.put('/:id', authenticate, async (req, res) => {
  const user = req.user!;
  const peutTout = hasPermission(user.role, 'entite:manage');
  const peutSienne = hasPermission(user.role, 'entite:edit:own');
  if (!peutTout && !peutSienne) {
    res.status(403).json({ error: "Vous n'avez pas les droits nécessaires pour cette action." });
    return;
  }
  if (!peutTout) {
    // Restreint à sa propre entité.
    const m = await query(`SELECT institution_id FROM utilisateurs WHERE id = $1`, [user.id]);
    if (!m[0] || m[0].institution_id !== req.params.id) {
      res.status(403).json({ error: 'Vous ne pouvez modifier que votre propre entité.' });
      return;
    }
  }
  const parsed = entiteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Données invalides.', details: parsed.error.flatten() });
    return;
  }
  const { cols, vals } = colonnesEntite(parsed.data);
  // Édition par le titulaire (non DSO/Admin) → repasse en « En attente » de validation DSO.
  const setSupp = peutTout ? '' : ", statut = 'En attente'";
  const set = cols.map((c, i) => `${c} = $${i + 1}`).join(', ');
  const rows = await query(
    `UPDATE institutions SET ${set}${setSupp} WHERE id = $${cols.length + 1} RETURNING id, nom, statut`,
    [...vals, req.params.id],
  );
  if (!rows[0]) {
    res.status(404).json({ error: 'Entité introuvable.' });
    return;
  }
  res.json({ entite: rows[0], revalidationRequise: !peutTout });
});

// DELETE /api/entites/:id — supprimer une entité (refusé si référencée par un projet).
entitesRouter.delete('/:id', authenticate, requirePermission('entite:manage'), async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const rows = await client.query(`DELETE FROM institutions WHERE id = $1 RETURNING nom`, [req.params.id]);
    if (rows.rowCount === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Entité introuvable.' });
      return;
    }
    await journaliser(client, {
      table: 'institutions',
      enregistrementId: String(req.params.id),
      action: 'SUPPRESSION',
      utilisateurId: req.user!.id,
      details: { nom: rows.rows[0].nom },
    });
    await client.query('COMMIT');
    res.json({ supprime: true });
  } catch (err) {
    await client.query('ROLLBACK');
    if ((err as { code?: string }).code === '23503') {
      res.status(409).json({ error: 'Entité référencée par un projet : suppression impossible.' });
      return;
    }
    console.error('[entites] Échec suppression :', err);
    res.status(500).json({ error: 'Échec de la suppression.' });
  } finally {
    client.release();
  }
});

// POST /api/entites/:id/logo — upload du logo (PNG/JPG ≤ 2 Mo).
entitesRouter.post(
  '/:id/logo',
  authenticate,
  requirePermission('entite:create'),
  gererUpload(uploadLogo.single('logo')),
  async (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Aucun fichier reçu (champ « logo »).' });
      return;
    }
    const url = urlLogo(req.file.filename);
    const rows = await query(`UPDATE institutions SET logo_url = $1 WHERE id = $2 RETURNING id`, [
      url,
      req.params.id,
    ]);
    if (!rows[0]) {
      res.status(404).json({ error: 'Entité introuvable.' });
      return;
    }
    res.json({ logo_url: url });
  },
);

// POST /api/entites/:id/statut — DSO/Admin valide (ou remet en attente) l'entité.
// Une entité éditée par un membre de l'entité repasse en « En attente » et disparaît du
// registre (les vues filtrent statut = 'Validée') tant que le DSO ne l'a pas revalidée.
const statutSchema = z.object({ statut: z.enum(['Validée', 'En attente']) });
entitesRouter.post('/:id/statut', authenticate, requirePermission('entite:validate'), async (req, res) => {
  const parsed = statutSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Statut invalide (attendu : « Validée » ou « En attente »).' });
    return;
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const actuel = await client.query(`SELECT statut FROM institutions WHERE id = $1 FOR UPDATE`, [req.params.id]);
    if (!actuel.rows[0]) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Entité introuvable.' });
      return;
    }
    const ancien = actuel.rows[0].statut as string;
    const { rows } = await client.query(
      `UPDATE institutions SET statut = $1 WHERE id = $2 RETURNING id, nom, statut`,
      [parsed.data.statut, req.params.id],
    );
    await journaliser(client, {
      table: 'institutions',
      enregistrementId: rows[0].id,
      action: 'VALIDATION',
      utilisateurId: req.user!.id,
      ancienStatut: ancien,
      nouveauStatut: parsed.data.statut,
      details: { nom: rows[0].nom },
    });
    await client.query('COMMIT');
    res.json({ entite: rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[entites] Échec validation du statut :', err);
    res.status(500).json({ error: 'Échec de la validation du statut.' });
  } finally {
    client.release();
  }
});

// POST /api/entites/:id/validation — DSO : « membre permanent », « candidate à l'accréditation »,
// « accréditée ». Candidate et accréditée sont exclusifs : accréditer retire la candidature.
const validationSchema = z.object({
  membre: z.boolean().optional(),
  candidate: z.boolean().optional(),
  accreditee: z.boolean().optional(),
});
entitesRouter.post('/:id/validation', authenticate, requirePermission('entite:validate'), async (req, res) => {
  const parsed = validationSchema.safeParse(req.body);
  if (
    !parsed.success ||
    (parsed.data.membre === undefined && parsed.data.accreditee === undefined && parsed.data.candidate === undefined)
  ) {
    res.status(400).json({ error: 'Indiquez « membre », « candidate » et/ou « accreditee » (booléen).' });
    return;
  }
  if (parsed.data.candidate && parsed.data.accreditee) {
    res.status(400).json({ error: 'Une entité ne peut pas être à la fois candidate et accréditée.' });
    return;
  }
  const sets: string[] = [];
  const params: unknown[] = [];
  if (parsed.data.membre !== undefined) {
    params.push(parsed.data.membre);
    sets.push(`statut_membre_and = $${params.length}`);
    sets.push(`date_validation_membre = ${parsed.data.membre ? 'CURRENT_DATE' : 'NULL'}`);
  }
  if (parsed.data.accreditee !== undefined) {
    params.push(parsed.data.accreditee);
    sets.push(`statut_accreditee = $${params.length}`);
    sets.push(`date_accreditation = ${parsed.data.accreditee ? 'CURRENT_DATE' : 'NULL'}`);
    if (parsed.data.accreditee) sets.push('candidate_accreditation = FALSE', 'date_candidature = NULL');
  }
  if (parsed.data.candidate !== undefined) {
    params.push(parsed.data.candidate);
    sets.push(`candidate_accreditation = $${params.length}`);
    sets.push(`date_candidature = ${parsed.data.candidate ? 'CURRENT_DATE' : 'NULL'}`);
    if (parsed.data.candidate) sets.push('statut_accreditee = FALSE', 'date_accreditation = NULL');
  }
  params.push(req.params.id);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `UPDATE institutions SET ${sets.join(', ')} WHERE id = $${params.length}
       RETURNING id, nom, statut_membre_and, statut_accreditee, candidate_accreditation`,
      params,
    );
    if (!rows[0]) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Entité introuvable.' });
      return;
    }
    await journaliser(client, {
      table: 'institutions',
      enregistrementId: rows[0].id,
      action: 'VALIDATION',
      utilisateurId: req.user!.id,
      details: {
        membre: parsed.data.membre ?? null,
        candidate: parsed.data.candidate ?? null,
        accreditee: parsed.data.accreditee ?? null,
      },
    });
    await client.query('COMMIT');
    res.json({ entite: rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[entites] Échec validation :', err);
    res.status(500).json({ error: 'Échec de la validation.' });
  } finally {
    client.release();
  }
});

// PUT /api/entites/:id/lecture-sectorielle — option §5.1 (DSO / Admin) : l'entité lit tous
// les projets actifs des secteurs choisis, sans aucun droit de validation.
const lectureSchema = z.object({
  active: z.boolean(),
  secteur_ids: z.array(z.number().int().positive()).max(50).default([]),
});
entitesRouter.put('/:id/lecture-sectorielle', authenticate, requirePermission('entite:validate'), async (req, res) => {
  const parsed = lectureSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Données invalides.', details: parsed.error.flatten() });
    return;
  }
  const { active, secteur_ids } = parsed.data;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await client.query(`UPDATE institutions SET lecture_sectorielle = $1 WHERE id = $2 RETURNING id`, [active, req.params.id]);
    if (r.rowCount === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Entité introuvable.' });
      return;
    }
    await client.query(`DELETE FROM institution_secteurs WHERE institution_id = $1`, [req.params.id]);
    if (active && secteur_ids.length > 0) {
      await client.query(
        `INSERT INTO institution_secteurs (institution_id, secteur_id) SELECT $1, unnest($2::int[])`,
        [req.params.id, secteur_ids],
      );
    }
    await journaliser(client, {
      table: 'institutions', enregistrementId: String(req.params.id), action: 'MODIFICATION', utilisateurId: req.user!.id,
      details: { lecture_sectorielle: active, secteur_ids: active ? secteur_ids : [] },
    });
    await client.query('COMMIT');
    res.json({ entite: { id: req.params.id, lecture_sectorielle: active, secteurs_lecture: active ? secteur_ids : [] } });
  } catch (err) {
    await client.query('ROLLBACK');
    if ((err as { code?: string }).code === '23503') {
      res.status(400).json({ error: 'Secteur inconnu.' });
      return;
    }
    console.error('[entites] Échec lecture sectorielle :', err);
    res.status(500).json({ error: 'Échec de la mise à jour.' });
  } finally {
    client.release();
  }
});
