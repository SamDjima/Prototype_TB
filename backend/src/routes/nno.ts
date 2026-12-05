// =============================================================================
// Demandes de NNO — lot C (L7), décisions du 05/12/2026.
//   soumise ──instruire──▶ en_instruction ──accorder (lettre signée)──▶ accordee
//      │                        │  └──demander-complement (motif)──▶ complement_demande
//      │                        │                                        └──completer──▶ soumise
//      └────────────refuser (motif, depuis tout état ouvert)────────────▶ refusee
// • L'entité (nno:request, membre de l'entité du projet) dépose et complète la demande.
// • Le DSO (nno:manage) instruit, demande un complément, accorde ou refuse.
// • Accorder = téléverser la lettre signée : la NNO du projet est alors validée.
// • Une seule demande ouverte par projet ; échéance = (re)soumission + délai paramétré.
// • Les PDF (dossier joint, lettre) ne sont jamais servis statiquement.
// =============================================================================
import { Router, type RequestHandler } from 'express';
import path from 'node:path';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { pool } from '../db.js';
import { authenticate } from '../middleware/auth.js';
import { avecTransaction } from '../transaction.js';
import { journaliser } from '../audit.js';
import { chargerActeur, estMembreEntite, type ActeurDb } from '../acces.js';
import { hasPermission } from '../rbac.js';
import { DOSSIER_NNO, estPdf, supprimerPdfNno, uploadNno } from '../upload.js';
import { notifierDecision, synchroniserValidations } from '../notifications.js';
import { MOTIF_MIN } from '../workflow.js';
import { ErreurMetier } from '../miseAJour.js';
import { lireParametreEntier } from '../parametres.js';

export const nnoRouter = Router();

type StatutDemande = 'soumise' | 'en_instruction' | 'complement_demande' | 'accordee' | 'refusee';
const OUVERTS: StatutDemande[] = ['soumise', 'en_instruction', 'complement_demande'];

// Erreurs de multer (type, taille) renvoyées en 400 lisible.
const gererUpload = (mw: RequestHandler): RequestHandler => (req, res, next) =>
  mw(req, res, (err: unknown) => {
    if (err) {
      res.status(400).json({ error: (err as Error).message });
      return;
    }
    next();
  });

const peutGerer = (a: ActeurDb) => hasPermission(a.role, 'nno:manage');
const estDemandeur = (a: ActeurDb, institutionId: string | null) =>
  hasPermission(a.role, 'nno:request') && estMembreEntite(a, institutionId);

// Colonnes publiques d'une demande (jamais les noms de fichiers).
const SQL_DEMANDE = `
  SELECT d.id, d.numero, d.statut, d.objet, d.montant_demande::float8 AS montant_demande,
         d.entite_accreditee, d.justification, d.motif,
         d.soumise_le, to_char(d.echeance, 'YYYY-MM-DD') AS echeance, d.decide_le, d.cree_le,
         (d.statut IN ('soumise', 'en_instruction') AND d.echeance < CURRENT_DATE) AS en_retard,
         (d.piece_jointe_pdf IS NOT NULL) AS a_piece_jointe, (d.lettre_pdf IS NOT NULL) AS a_lettre,
         p.id AS projet_id, p.code_projet, p.nom AS projet_nom, p.statut_registre, p.institution_id,
         p.montant_engage::float8 AS projet_montant_engage, p.nno_validee,
         i.nom AS entite,
         dem.prenom || ' ' || dem.nom AS demandeur, ins.prenom || ' ' || ins.nom AS instructeur
    FROM demandes_nno d
    JOIN projets p ON p.id = d.projet_id
    LEFT JOIN institutions i ON i.id = p.institution_id
    LEFT JOIN utilisateurs dem ON dem.id = d.demandeur_id
    LEFT JOIN utilisateurs ins ON ins.id = d.instruit_par`;

async function lireDemande(db: Pick<PoolClient, 'query'>, id: string) {
  const { rows } = await db.query(`${SQL_DEMANDE} WHERE d.id = $1`, [id]);
  return rows[0] ?? null;
}

// Historique affiché de la demande.
async function ajouterEvenement(
  client: PoolClient, demandeId: string, action: string, de: StatutDemande | null, vers: StatutDemande,
  acteurId: string, commentaire: string | null,
): Promise<number> {
  const { rows } = await client.query(
    `INSERT INTO demandes_nno_evenements (demande_id, action, de_statut, vers_statut, acteur_id, commentaire)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [demandeId, action, de, vers, acteurId, commentaire],
  );
  return rows[0].id;
}

const texteOptionnel = (max: number) =>
  z.string().trim().max(max).optional().transform((v) => (v ? v : null));

// --- GET /api/nno — demandes visibles (DSO / Admin : toutes ; entité : les siennes) ---------
nnoRouter.get('/', authenticate, async (req, res) => {
  const client = await pool.connect();
  try {
    const acteur = await chargerActeur(client, req.user!);
    if (!acteur) {
      res.status(401).json({ error: 'Compte inactif ou introuvable.' });
      return;
    }
    const params: unknown[] = [];
    const conds: string[] = [];
    if (!peutGerer(acteur)) {
      if (!hasPermission(acteur.role, 'nno:request') || !acteur.institution_id) {
        res.status(403).json({ error: 'Accès aux demandes de NNO non autorisé.' });
        return;
      }
      params.push(acteur.institution_id);
      conds.push(`p.institution_id = $${params.length}`);
    }
    const projetId = typeof req.query.projet_id === 'string' ? req.query.projet_id : null;
    if (projetId) {
      if (!z.string().uuid().safeParse(projetId).success) {
        res.status(400).json({ error: 'Identifiant de projet invalide.' });
        return;
      }
      params.push(projetId);
      conds.push(`d.projet_id = $${params.length}`);
    }
    const { rows } = await client.query(
      `${SQL_DEMANDE} ${conds.length ? `WHERE ${conds.join(' AND ')}` : ''}
       ORDER BY (d.statut IN ('soumise', 'en_instruction', 'complement_demande')) DESC, d.soumise_le DESC`,
      params,
    );
    res.json({ demandes: rows });
  } finally {
    client.release();
  }
});

// --- GET /api/nno/:id — détail, historique et données du modèle de lettre --------------
nnoRouter.get('/:id', authenticate, async (req, res) => {
  if (!z.string().uuid().safeParse(req.params.id).success) {
    res.status(404).json({ error: 'Demande introuvable.' });
    return;
  }
  const client = await pool.connect();
  try {
    const acteur = await chargerActeur(client, req.user!);
    if (!acteur) {
      res.status(401).json({ error: 'Compte inactif ou introuvable.' });
      return;
    }
    const demande = await lireDemande(client, String(req.params.id));
    if (!demande || !(peutGerer(acteur) || estDemandeur(acteur, demande.institution_id))) {
      res.status(404).json({ error: 'Demande introuvable.' });
      return;
    }
    const [evenements, bailleurs] = await Promise.all([
      client.query(
        `SELECT e.id, e.action, e.de_statut, e.vers_statut, e.commentaire, e.le, u.prenom || ' ' || u.nom AS acteur
           FROM demandes_nno_evenements e LEFT JOIN utilisateurs u ON u.id = e.acteur_id
          WHERE e.demande_id = $1 ORDER BY e.le, e.id`,
        [demande.id],
      ),
      client.query(
        `SELECT b.code, b.nom, f.principal, f.montant_engage::float8 AS montant_engage, b.nno_requise
           FROM projet_financements f JOIN bailleurs b ON b.id = f.bailleur_id
          WHERE f.projet_id = $1 ORDER BY f.principal DESC, b.code`,
        [demande.projet_id],
      ),
    ]);
    res.json({
      demande,
      evenements: evenements.rows,
      bailleurs: bailleurs.rows,
      droits: {
        gerer: peutGerer(acteur),
        completer: estDemandeur(acteur, demande.institution_id) && demande.statut === 'complement_demande',
      },
    });
  } finally {
    client.release();
  }
});

// --- POST /api/nno — l'entité dépose une demande (dossier PDF facultatif : champ « piece ») ---
const demandeSchema = z.object({
  projet_id: z.string().uuid(),
  objet: z.string().trim().min(5).max(300),
  montant_demande: z.coerce.number().nonnegative().max(1e12),
  entite_accreditee: texteOptionnel(200),
  justification: z.string().trim().min(10).max(5000),
});

nnoRouter.post('/', authenticate, gererUpload(uploadNno.single('piece')), async (req, res) => {
  const fichier = req.file;
  let conserver = false;
  try {
    const parsed = demandeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Demande incomplète : objet (5 caractères min.), montant en USD et justification (10 caractères min.) sont obligatoires.',
        details: parsed.error.flatten(),
      });
      return;
    }
    if (fichier && !(await estPdf(fichier.path))) {
      res.status(400).json({ error: 'Le dossier joint n’est pas un PDF valide.' });
      return;
    }
    const d = parsed.data;
    await avecTransaction(res, req.user, async (client, acteur) => {
      const pr = await client.query(
        `SELECT id, code_projet, nom, institution_id, nno_requise, nno_validee FROM projets WHERE id = $1 FOR UPDATE`,
        [d.projet_id],
      );
      const projet = pr.rows[0];
      if (!projet || !estDemandeur(acteur, projet.institution_id)) {
        throw new ErreurMetier(403, 'Seuls les membres de l’entité du projet peuvent demander sa NNO.');
      }
      if (!projet.nno_requise) throw new ErreurMetier(409, 'Ce projet n’est financé par aucun bailleur soumis à NNO.');
      if (projet.nno_validee) throw new ErreurMetier(409, 'La NNO de ce projet est déjà accordée.');
      const ouverte = await client.query(
        `SELECT numero FROM demandes_nno WHERE projet_id = $1 AND statut = ANY($2::statut_demande_nno[])`,
        [projet.id, OUVERTS],
      );
      if (ouverte.rows[0]) throw new ErreurMetier(409, `Une demande est déjà en cours pour ce projet (${ouverte.rows[0].numero}).`);

      // Numérotation annuelle NNO-AAAA-NNN, sérialisée par un verrou de transaction.
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('demandes_nno_numero'))`);
      const annee = String(new Date().getFullYear());
      const n = await client.query(`SELECT count(*)::int AS n FROM demandes_nno WHERE numero LIKE $1`, [`NNO-${annee}-%`]);
      const numero = `NNO-${annee}-${String(n.rows[0].n + 1).padStart(3, '0')}`;
      const delai = await lireParametreEntier(client, 'nno_delai_instruction_jours');
      const ins = await client.query(
        `INSERT INTO demandes_nno (numero, projet_id, objet, montant_demande, entite_accreditee, justification,
                                   piece_jointe_pdf, demandeur_id, echeance)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_DATE + $9::int) RETURNING id`,
        [numero, projet.id, d.objet, d.montant_demande, d.entite_accreditee, d.justification,
         fichier?.filename ?? null, acteur.id, delai],
      );
      const id = ins.rows[0].id;
      await ajouterEvenement(client, id, 'soumettre', null, 'soumise', acteur.id, null);
      await journaliser(client, {
        table: 'demandes_nno', enregistrementId: id, action: 'CREATION', utilisateurId: acteur.id,
        nouveauStatut: 'soumise', details: { numero, code_projet: projet.code_projet, montant_demande: d.montant_demande },
      });
      await synchroniserValidations(client);
      conserver = true;
      res.status(201).json({ demande: await lireDemande(client, id) });
    }, 'nno');
  } finally {
    if (fichier && !conserver) supprimerPdfNno(fichier.filename);
  }
});

// --- POST /api/nno/:id/transition — instruire, demander un complément, refuser, compléter ---
const transitionSchema = z.object({
  action: z.enum(['instruire', 'demander-complement', 'refuser', 'completer']),
  motif: z.string().trim().max(2000).optional(),
  objet: z.string().trim().min(5).max(300).optional(),
  montant_demande: z.coerce.number().nonnegative().max(1e12).optional(),
  entite_accreditee: texteOptionnel(200),
  justification: z.string().trim().min(10).max(5000).optional(),
});
const DEPUIS: Record<string, StatutDemande[]> = {
  instruire: ['soumise'],
  'demander-complement': ['soumise', 'en_instruction'],
  refuser: ['soumise', 'en_instruction', 'complement_demande'],
  completer: ['complement_demande'],
};
const VERS: Record<string, StatutDemande> = {
  instruire: 'en_instruction', 'demander-complement': 'complement_demande', refuser: 'refusee', completer: 'soumise',
};

nnoRouter.post('/:id/transition', authenticate, gererUpload(uploadNno.single('piece')), async (req, res) => {
  const fichier = req.file;
  let conserver = false;
  try {
    const parsed = transitionSchema.safeParse(req.body);
    if (!parsed.success || !z.string().uuid().safeParse(req.params.id).success) {
      res.status(400).json({ error: 'Action invalide.', details: parsed.success ? undefined : parsed.error.flatten() });
      return;
    }
    if (fichier && !(await estPdf(fichier.path))) {
      res.status(400).json({ error: 'Le dossier joint n’est pas un PDF valide.' });
      return;
    }
    const t = parsed.data;
    await avecTransaction(res, req.user, async (client, acteur) => {
      const cur = await client.query(
        `SELECT d.*, p.institution_id, p.code_projet FROM demandes_nno d JOIN projets p ON p.id = d.projet_id
          WHERE d.id = $1 FOR UPDATE OF d`,
        [req.params.id],
      );
      const d = cur.rows[0];
      if (!d || !(peutGerer(acteur) || estDemandeur(acteur, d.institution_id))) {
        throw new ErreurMetier(404, 'Demande introuvable.');
      }
      if (t.action === 'completer' ? !estDemandeur(acteur, d.institution_id) : !peutGerer(acteur)) {
        throw new ErreurMetier(403, t.action === 'completer'
          ? 'Seuls les membres de l’entité du projet complètent la demande.'
          : 'Action réservée au DSO.');
      }
      if (!DEPUIS[t.action].includes(d.statut)) {
        throw new ErreurMetier(409, `Action impossible : la demande est « ${d.statut} ».`);
      }
      const motif = t.motif ?? '';
      if ((t.action === 'demander-complement' || t.action === 'refuser') && motif.length < MOTIF_MIN) {
        throw new ErreurMetier(400, `Un motif (${MOTIF_MIN} caractères minimum) est obligatoire.`);
      }
      const vers = VERS[t.action];

      if (t.action === 'instruire') {
        await client.query(
          `UPDATE demandes_nno SET statut = 'en_instruction', instruit_par = $1, maj_le = now() WHERE id = $2`,
          [acteur.id, d.id],
        );
      } else if (t.action === 'demander-complement') {
        await client.query(
          `UPDATE demandes_nno SET statut = 'complement_demande', motif = $1, instruit_par = $2, maj_le = now() WHERE id = $3`,
          [motif, acteur.id, d.id],
        );
      } else if (t.action === 'refuser') {
        await client.query(
          `UPDATE demandes_nno SET statut = 'refusee', motif = $1, instruit_par = $2, decide_le = now(), maj_le = now()
            WHERE id = $3`,
          [motif, acteur.id, d.id],
        );
      } else {
        // Compléter : champs corrigés, dossier remplacé, nouvelle échéance.
        const delai = await lireParametreEntier(client, 'nno_delai_instruction_jours');
        await client.query(
          `UPDATE demandes_nno
              SET statut = 'soumise', motif = NULL,
                  objet = COALESCE($1, objet), montant_demande = COALESCE($2, montant_demande),
                  entite_accreditee = COALESCE($3, entite_accreditee), justification = COALESCE($4, justification),
                  piece_jointe_pdf = COALESCE($5, piece_jointe_pdf),
                  soumise_le = now(), echeance = CURRENT_DATE + $6::int, maj_le = now()
            WHERE id = $7`,
          [t.objet ?? null, t.montant_demande ?? null, t.entite_accreditee, t.justification ?? null,
           fichier?.filename ?? null, delai, d.id],
        );
        if (fichier) supprimerPdfNno(d.piece_jointe_pdf);
      }
      const evt = await ajouterEvenement(client, d.id, t.action, d.statut, vers, acteur.id, motif || null);
      await journaliser(client, {
        table: 'demandes_nno', enregistrementId: d.id,
        action: t.action === 'refuser' ? 'REJET' : 'CHANGEMENT_STATUT', utilisateurId: acteur.id,
        ancienStatut: d.statut, nouveauStatut: vers,
        details: { numero: d.numero, code_projet: d.code_projet, action: t.action, motif: motif || undefined },
      });
      if (t.action === 'refuser') {
        await notifierDecision(client, {
          destinataireId: d.demandeur_id, cle: `nno:evt:${evt}`,
          titre: `Demande de NNO refusée — ${d.numero}`,
          message: `Le DSO a refusé la demande ${d.numero} (projet ${d.code_projet}) : ${motif}`,
          lien: `/nno/${d.id}`, projetId: d.projet_id,
        });
      }
      await synchroniserValidations(client);
      conserver = true;
      res.json({ demande: await lireDemande(client, d.id) });
    }, 'nno');
  } finally {
    if (fichier && !conserver) supprimerPdfNno(fichier.filename);
  }
});

// --- POST /api/nno/:id/accorder — le DSO téléverse la lettre signée (champ « lettre ») -------
nnoRouter.post('/:id/accorder', authenticate, gererUpload(uploadNno.single('lettre')), async (req, res) => {
  const fichier = req.file;
  let conserver = false;
  try {
    if (!fichier) {
      res.status(400).json({ error: 'Joignez la lettre de non-objection signée (PDF, champ « lettre »).' });
      return;
    }
    if (!(await estPdf(fichier.path))) {
      res.status(400).json({ error: 'La lettre transmise n’est pas un PDF valide.' });
      return;
    }
    await avecTransaction(res, req.user, async (client, acteur) => {
      if (!peutGerer(acteur)) throw new ErreurMetier(403, 'Action réservée au DSO.');
      const cur = await client.query(
        `SELECT d.*, p.code_projet FROM demandes_nno d JOIN projets p ON p.id = d.projet_id
          WHERE d.id = $1 FOR UPDATE OF d`,
        [req.params.id],
      );
      const d = cur.rows[0];
      if (!d) throw new ErreurMetier(404, 'Demande introuvable.');
      if (!['soumise', 'en_instruction'].includes(d.statut)) {
        throw new ErreurMetier(409, `Action impossible : la demande est « ${d.statut} ».`);
      }
      await client.query(
        `UPDATE demandes_nno SET statut = 'accordee', lettre_pdf = $1, instruit_par = $2, decide_le = now(), maj_le = now()
          WHERE id = $3`,
        [fichier.filename, acteur.id, d.id],
      );
      // La lettre signée devient la NNO validée du projet.
      await client.query(
        `UPDATE projets SET nno_fichier_pdf = $1, date_nno = CURRENT_DATE, nno_depose_par = $2, nno_depose_le = now(),
                nno_validee = TRUE, nno_validee_par = $2, nno_validee_le = now()
          WHERE id = $3`,
        [fichier.filename, acteur.id, d.projet_id],
      );
      const evt = await ajouterEvenement(client, d.id, 'accorder', d.statut, 'accordee', acteur.id, 'Lettre signée téléversée.');
      await journaliser(client, {
        table: 'demandes_nno', enregistrementId: d.id, action: 'VALIDATION', utilisateurId: acteur.id,
        ancienStatut: d.statut, nouveauStatut: 'accordee', details: { numero: d.numero, code_projet: d.code_projet },
      });
      await journaliser(client, {
        table: 'projets', enregistrementId: d.projet_id, action: 'VALIDATION', utilisateurId: acteur.id,
        details: { nno: 'accordee', demande: d.numero, code_projet: d.code_projet },
      });
      await notifierDecision(client, {
        destinataireId: d.demandeur_id, cle: `nno:evt:${evt}`,
        titre: `NNO accordée — ${d.numero}`,
        message: `La lettre de non-objection du projet ${d.code_projet} est accordée et disponible sur la demande.`,
        lien: `/nno/${d.id}`, projetId: d.projet_id,
      });
      await synchroniserValidations(client);
      conserver = true;
      res.json({ demande: await lireDemande(client, d.id) });
    }, 'nno');
  } finally {
    if (!conserver) supprimerPdfNno(fichier?.filename);
  }
});

// --- GET /api/nno/:id/piece et /lettre — PDF (DSO / Admin, membres de l'entité) -------------
for (const [route, colonne] of [['piece', 'piece_jointe_pdf'], ['lettre', 'lettre_pdf']] as const) {
  nnoRouter.get(`/:id/${route}`, authenticate, async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.id).success) {
      res.status(404).json({ error: 'Demande introuvable.' });
      return;
    }
    const client = await pool.connect();
    try {
      const acteur = await chargerActeur(client, req.user!);
      if (!acteur) {
        res.status(401).json({ error: 'Compte inactif ou introuvable.' });
        return;
      }
      const { rows } = await client.query(
        `SELECT d.${colonne} AS fichier, p.institution_id FROM demandes_nno d JOIN projets p ON p.id = d.projet_id
          WHERE d.id = $1`,
        [req.params.id],
      );
      const r = rows[0];
      if (!r || !(peutGerer(acteur) || estDemandeur(acteur, r.institution_id))) {
        res.status(404).json({ error: 'Demande introuvable.' });
        return;
      }
      if (!r.fichier) {
        res.status(404).json({ error: 'Aucun fichier attaché.' });
        return;
      }
      res.sendFile(path.join(DOSSIER_NNO, path.basename(r.fichier)));
    } finally {
      client.release();
    }
  });
}
