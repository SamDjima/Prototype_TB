// =============================================================================
// Exports (lot E) : POST /api/exports — fichier Excel (.xlsx) ou CSV d'un jeu de données,
// POST /api/exports/journal — trace d'une impression PDF faite par le navigateur.
//
// Réservés aux profils disposant de registre:export : Administrateur, DG, DSO et membres
// d'entité (ces derniers pour les seuls projets de leur entité — décision MOA du 06/12/2026).
// Chaque export est journalisé (action EXPORT) avec le jeu, le format, le nombre de lignes et
// les filtres décrits par l'interface.
// =============================================================================
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { authenticate, requirePermission } from '../middleware/auth.js';
import { journaliser } from '../audit.js';
import { hasPermission } from '../rbac.js';
import { versCsv, versXlsx } from '../exports/classeur.js';
import { chargerJeu, JEUX, type NomJeu } from '../exports/jeux.js';
import { tr } from '../exports/libelles.js';

export const exportsRouter = Router();

const NOMS_JEUX = Object.keys(JEUX) as [NomJeu, ...NomJeu[]];

const exportSchema = z.object({
  jeu: z.enum(NOMS_JEUX),
  format: z.enum(['xlsx', 'csv']),
  langue: z.enum(['fr', 'en']).default('fr'),
  // Identifiants de la liste filtrée à l'écran (restreignent le périmètre, ne l'étendent pas).
  ids: z.array(z.string().regex(/^[0-9a-zA-Z-]{1,40}$/)).max(20000).optional(),
  projet_id: z.string().uuid().optional(),
  annee: z.number().int().min(2015).max(2100).optional(),
  semestre: z.number().int().min(1).max(2).optional(),
  entite: z.string().uuid().optional(),   // bilan d'une entité (imposée pour un membre d'entité)
  bailleur: z.string().trim().min(1).max(20).optional(),
  province: z.string().trim().min(1).max(60).optional(),
  // Description lisible des filtres, reprise dans la feuille « Informations ».
  filtres: z.string().trim().max(1000).optional(),
});

const journalSchema = z.object({
  jeu: z.string().trim().min(1).max(40),
  titre: z.string().trim().min(1).max(200),
  filtres: z.string().trim().max(1000).optional(),
  nb_lignes: z.number().int().min(0).optional(),
});

// Nom de fichier sûr : lettres, chiffres, tirets.
const nomFichier = (titre: string, ext: string) =>
  `${titre.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '')}` +
  `_${new Date().toISOString().slice(0, 10)}.${ext}`;

exportsRouter.post('/', authenticate, requirePermission('registre:export'), async (req, res) => {
  const parsed = exportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Demande d’export invalide.', details: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  const user = req.user!;
  const exigees = JEUX[d.jeu].permission;
  if (exigees.length > 0 && !exigees.some((p) => hasPermission(user.role, p))) {
    res.status(403).json({ error: 'Permission refusée pour cet export.' });
    return;
  }

  const client = await pool.connect();
  try {
    const { rows: [auteur] } = await client.query(
      `SELECT prenom || ' ' || nom || ' <' || email || '>' AS libelle FROM utilisateurs WHERE id = $1`,
      [user.id],
    );
    const jeu = await chargerJeu(d.jeu, client, user, d, d.langue);
    if (!jeu) {
      res.status(404).json({ error: 'Projet introuvable.' });
      return;
    }
    const titre = tr(jeu.titre, d.langue);
    // Membre d'entité : le périmètre réduit est rappelé dans la feuille « Informations ».
    const membre = hasPermission(user.role, 'registre:read:own') && !hasPermission(user.role, 'registre:read:all');
    const filtres = membre
      ? [d.filtres, tr('Périmètre : projets de votre entité uniquement', d.langue)].filter(Boolean).join(' · ')
      : d.filtres;
    const contenu =
      d.format === 'xlsx'
        ? await versXlsx(jeu.feuilles, { titre, auteur: auteur?.libelle ?? user.email, filtres, langue: d.langue })
        : versCsv(jeu.feuilles[0], d.langue);

    await journaliser(client, {
      table: 'exports',
      enregistrementId: d.projet_id ?? null,
      action: 'EXPORT',
      utilisateurId: user.id,
      details: {
        jeu: d.jeu,
        format: d.format,
        langue: d.langue,
        nb_lignes: jeu.feuilles[0]?.lignes.length ?? 0,
        filtres: filtres ?? null,
      },
    });

    res.setHeader(
      'Content-Type',
      d.format === 'xlsx'
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : 'text/csv; charset=utf-8',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${nomFichier(titre, d.format)}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(contenu);
  } finally {
    client.release();
  }
});

// Impression PDF (navigateur) : le document est produit côté client, on en garde la trace.
exportsRouter.post('/journal', authenticate, requirePermission('registre:export'), async (req, res) => {
  const parsed = journalSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Demande invalide.' });
    return;
  }
  const client = await pool.connect();
  try {
    await journaliser(client, {
      table: 'exports',
      enregistrementId: null,
      action: 'EXPORT',
      utilisateurId: req.user!.id,
      details: { ...parsed.data, format: 'pdf' },
    });
    res.status(204).end();
  } finally {
    client.release();
  }
});
