// =============================================================================
// Notifications in-app — Feuille de route BIS.
//  1. VALIDATION_REQUISE (§6, §7.2) : chaque dossier en attente est notifié à TOUS
//     les validateurs actifs de l'entité (sauf l'auteur), ou à tous les DSO.
//     Dès qu'un dossier change d'état, ses notifications sont retirées chez tous :
//     le premier qui agit traite, les autres ne voient plus la demande.
//  2. DECISION : l'auteur est informé d'une validation, d'une publication ou d'un rejet.
//
// Idempotence : clé unique (destinataire, cle). La synchronisation des validations
// est appelée dans la transaction de chaque action de workflow, puis par le
// planificateur.
// =============================================================================
import type { PoolClient } from 'pg';
import { pool } from './db.js';

// Dossiers « à valider » attendus : (cle, destinataire, ...). Source unique de vérité,
// utilisée pour créer les notifications manquantes ET retirer les caduques.
const SQL_VALIDATIONS_ATTENDUES = `
  -- Nouveaux projets soumis à l'entité → validateurs de l'entité (sauf l'auteur)
  SELECT 'valid:projet:' || p.id || ':entite' AS cle, u.id AS destinataire_id, p.id AS projet_id,
         NULL::uuid AS mise_a_jour_id,
         'Projet à valider — ' || p.code_projet AS titre,
         'Le projet « ' || p.nom || ' » a été soumis par votre entité et attend une validation. '
           || 'Tous les validateurs de l''entité sont notifiés : le premier qui agit traite le dossier.' AS message,
         '/projets/' || p.id AS lien
    FROM projets p
    JOIN utilisateurs u ON u.institution_id = p.institution_id AND u.role = 'validateur' AND u.actif
   WHERE p.statut_registre = 'Brouillon' AND p.date_soumission IS NOT NULL
     AND u.id IS DISTINCT FROM p.cree_par
  UNION ALL
  -- Projets au niveau national → DSO
  SELECT 'valid:projet:' || p.id || ':' || replace(p.statut_registre::text, ' ', '_'), u.id, p.id, NULL::uuid,
         CASE p.statut_registre
           WHEN 'Validé nat.'    THEN 'Projet à intégrer au registre — ' || p.code_projet
           WHEN 'En attente NNO' THEN 'NNO attendue — ' || p.code_projet
           ELSE 'Projet à valider (DSO) — ' || p.code_projet END,
         'Le projet « ' || p.nom || ' » attend une action du DSO ('
           || p.statut_registre::text
           || CASE WHEN p.sans_validation_entite THEN ', sans validation entité' ELSE '' END || ').',
         '/projets/' || p.id
    FROM projets p
    JOIN utilisateurs u ON u.role = 'dso' AND u.actif
   WHERE p.statut_registre IN ('Validé tech.', 'En attente NNO', 'Validé nat.')
  UNION ALL
  -- Mises à jour en attente de l'entité → validateurs de l'entité (sauf l'auteur)
  SELECT 'valid:maj:' || m.id || ':entite', u.id, p.id, m.id,
         'Mise à jour à valider — ' || p.code_projet,
         'Une mise à jour du projet « ' || p.nom || ' » (date d''effet '
           || to_char(m.date_effet, 'DD/MM/YYYY') || ') attend la validation de l''entité.',
         '/suivi/' || m.id
    FROM mises_a_jour m
    JOIN projets p ON p.id = m.projet_id
    JOIN utilisateurs u ON u.institution_id = p.institution_id AND u.role = 'validateur' AND u.actif
   WHERE m.statut = 'en_attente_entite' AND u.id IS DISTINCT FROM m.auteur_id
  UNION ALL
  -- Mises à jour en attente du DSO → DSO
  SELECT 'valid:maj:' || m.id || ':dso', u.id, p.id, m.id,
         'Mise à jour à valider (DSO) — ' || p.code_projet,
         'Une mise à jour du projet « ' || p.nom || ' » attend la validation nationale'
           || CASE WHEN m.sans_validation_entite THEN ' (sans validation entité).' ELSE '.' END,
         '/suivi/' || m.id
    FROM mises_a_jour m
    JOIN projets p ON p.id = m.projet_id
    JOIN utilisateurs u ON u.role = 'dso' AND u.actif
   WHERE m.statut = 'en_attente_dso'`;

// Aligne les notifications VALIDATION_REQUISE sur l'état réel des dossiers.
export async function synchroniserValidations(client: PoolClient): Promise<number> {
  await client.query(
    `DELETE FROM notifications n
      WHERE n.type = 'VALIDATION_REQUISE'
        AND NOT EXISTS (SELECT 1 FROM (${SQL_VALIDATIONS_ATTENDUES}) a
                         WHERE a.cle = n.cle AND a.destinataire_id = n.destinataire_id)`,
  );
  const ins = await client.query(
    `INSERT INTO notifications (destinataire_id, type, cle, titre, message, lien, projet_id, mise_a_jour_id)
     SELECT a.destinataire_id, 'VALIDATION_REQUISE', a.cle, a.titre, a.message, a.lien, a.projet_id, a.mise_a_jour_id
       FROM (${SQL_VALIDATIONS_ATTENDUES}) a
     ON CONFLICT (destinataire_id, cle) DO NOTHING`,
  );
  return ins.rowCount ?? 0;
}

// Informe l'auteur d'une décision (validation, publication, rejet).
export async function notifierDecision(
  client: PoolClient,
  params: {
    destinataireId: string | null;
    cle: string;
    titre: string;
    message: string;
    lien: string;
    projetId?: string | null;
    miseAJourId?: string | null;
  },
): Promise<void> {
  if (!params.destinataireId) return;
  await client.query(
    `INSERT INTO notifications (destinataire_id, type, cle, titre, message, lien, projet_id, mise_a_jour_id)
     VALUES ($1, 'DECISION', $2, $3, $4, $5, $6, $7)
     ON CONFLICT (destinataire_id, cle) DO NOTHING`,
    [params.destinataireId, params.cle, params.titre, params.message, params.lien,
     params.projetId ?? null, params.miseAJourId ?? null],
  );
}

// Balayage complet (planificateur / déclenchement manuel).
export async function executerMoteurNotifications(): Promise<number> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const creees = await synchroniserValidations(client);
    await client.query('COMMIT');
    return creees;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
