// =============================================================================
// Transaction d'écriture commune aux routes métier.
// =============================================================================
import type { Response } from 'express';
import type { PoolClient } from 'pg';
import { pool } from './db.js';
import { chargerActeur, type ActeurDb } from './acces.js';
import { ErreurMetier } from './miseAJour.js';

// Transaction avec acteur relu en base ; renvoie 401 si le compte n'est plus actif.
// La réponse JSON produite par `fn` est retenue jusqu'au COMMIT (ou ROLLBACK si statut ≥ 400) :
// le client ne reçoit jamais de succès pour une écriture non encore validée.
export async function avecTransaction(
  res: Response,
  user: Express.Request['user'],
  fn: (client: PoolClient, acteur: ActeurDb) => Promise<void>,
  libelle = 'projets',
): Promise<void> {
  const client = await pool.connect();
  const jsonOriginal = res.json.bind(res);
  let corps: unknown;
  let repondu = false;
  res.json = ((body: unknown) => {
    corps = body;
    repondu = true;
    return res;
  }) as typeof res.json;
  try {
    await client.query('BEGIN');
    const acteur = await chargerActeur(client, user!);
    if (!acteur) {
      await client.query('ROLLBACK');
      res.json = jsonOriginal;
      res.status(401).json({ error: 'Compte inactif ou introuvable.' });
      return;
    }
    await fn(client, acteur);
    await client.query(repondu && res.statusCode < 400 ? 'COMMIT' : 'ROLLBACK');
    res.json = jsonOriginal;
    if (repondu) res.json(corps);
    else res.status(500).json({ error: 'Aucune réponse produite.' });
  } catch (err) {
    res.json = jsonOriginal;
    await client.query('ROLLBACK').catch(() => {});
    if (err instanceof ErreurMetier) {
      res.status(err.code).json({ error: err.message });
      return;
    }
    const e = err as { code?: string; detail?: string };
    if (e.code === '23505') {
      res.status(409).json({ error: 'Ce code projet est déjà utilisé. Choisissez-en un autre.' });
    } else if (e.code === '23503') {
      res.status(400).json({ error: 'Une référence sélectionnée (secteur, province, bailleur…) est invalide.' });
    } else if (e.code === '23514') {
      res.status(400).json({ error: 'Contrainte de cohérence violée (montants, dates ou bénéficiaires).' });
    } else {
      console.error(`[${libelle}] Erreur :`, err);
      if (!res.headersSent) res.status(500).json({ error: 'Erreur interne du serveur.' });
    }
  } finally {
    client.release();
  }
}
