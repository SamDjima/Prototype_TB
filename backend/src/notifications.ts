// =============================================================================
// Notifications in-app — Feuille de route BIS.
//  1. VALIDATION_REQUISE (§6, §7.2) : chaque dossier en attente est notifié à TOUS
//     les validateurs actifs de l'entité (sauf l'auteur), ou à tous les DSO.
//     Dès qu'un dossier change d'état, ses notifications sont retirées chez tous :
//     le premier qui agit traite, les autres ne voient plus la demande.
//  2. DECISION : l'auteur est informé d'une validation, d'une publication ou d'un rejet.
//  3. DEMANDE_ACTUALISATION (§7.4) : dans les 30 jours précédant l'arrêté (30/06, 31/12),
//     rappel aux validateurs de l'entité pour chaque projet actif non clôturé sans mise à
//     jour validée dans le semestre (à tous les membres actifs si l'entité n'a pas de
//     validateur). Une seule fois par projet et par semestre.
//  4. PROJET_DORMANT (§7.5) : alerte aux DSO quand un projet devient dormant, une fois
//     par projet et par arrêté.
//  5. Demandes de NNO (lot C) : demande soumise ou en instruction → DSO ; complément
//     demandé → membres actifs de l'entité ; NNO_EN_RETARD → DSO quand l'échéance
//     d'instruction est dépassée (une fois par demande et par échéance).
//  6. RETARD / ESCALADE (lot F, L14) : validation en attente au-delà du délai cible → relance
//     de qui doit agir ; au-delà du délai d'escalade → niveau supérieur (entité → DSO,
//     DSO → DG ; instruction de NNO → DG). Voir synchroniserRetards.
//  7. E-mails (lot F, L2) : les types d'action et de retard sont mis en file d'envoi par
//     déclencheur SQL (emails_sortants) ; envoi par src/courriel.ts.
//
// Idempotence : clé unique (destinataire, cle). La synchronisation des validations
// est appelée dans la transaction de chaque action de workflow, puis par le
// planificateur.
// =============================================================================
import type { PoolClient } from 'pg';
import { pool } from './db.js';
import {
  JOURS_RAPPEL_ARRETE, dateArrete, debutSemestre, libelleSemestre, semestreDe, type Semestre,
} from './workflow.js';
import { lireParametreEntier } from './parametres.js';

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
   WHERE m.statut = 'en_attente_dso'
  UNION ALL
  -- Demandes de NNO à instruire → DSO
  SELECT 'nno:demande:' || d.id || ':dso', u.id, p.id, NULL::uuid,
         'Demande de NNO à instruire — ' || d.numero,
         'La demande de NNO ' || d.numero || ' (projet ' || p.code_projet || ') attend l''instruction du DSO, '
           || 'échéance le ' || to_char(d.echeance, 'DD/MM/YYYY') || '.',
         '/nno/' || d.id
    FROM demandes_nno d
    JOIN projets p ON p.id = d.projet_id
    JOIN utilisateurs u ON u.role = 'dso' AND u.actif
   WHERE d.statut IN ('soumise', 'en_instruction')
  UNION ALL
  -- Lettre soumise à la signature → DG (décision MOA du 06/12/2026)
  SELECT 'nno:demande:' || d.id || ':signature', u.id, p.id, NULL::uuid,
         'Lettre de NNO à signer — ' || d.numero,
         'La lettre de non-objection de la demande ' || d.numero || ' (projet ' || p.code_projet
           || ') attend la signature du DG, échéance le ' || to_char(d.echeance_signature, 'DD/MM/YYYY') || '.',
         '/nno/' || d.id
    FROM demandes_nno d
    JOIN projets p ON p.id = d.projet_id
    JOIN utilisateurs u ON u.role = 'dg' AND u.actif
   WHERE d.statut = 'a_signer'
  UNION ALL
  -- Lettre signée par le DG → DSO, qui téléverse la lettre scannée
  SELECT 'nno:demande:' || d.id || ':integration', u.id, p.id, NULL::uuid,
         'Lettre de NNO signée à intégrer — ' || d.numero,
         'La lettre de la demande ' || d.numero || ' (projet ' || p.code_projet
           || ') est signée par le DG : téléversez la lettre signée pour accorder la NNO.',
         '/nno/' || d.id
    FROM demandes_nno d
    JOIN projets p ON p.id = d.projet_id
    JOIN utilisateurs u ON u.role = 'dso' AND u.actif
   WHERE d.statut = 'signee'
  UNION ALL
  -- Complément demandé → membres actifs de l'entité du projet
  SELECT 'nno:demande:' || d.id || ':complement', u.id, p.id, NULL::uuid,
         'Complément demandé — ' || d.numero,
         'Le DSO demande un complément sur la demande de NNO ' || d.numero || ' (projet ' || p.code_projet || ') : '
           || COALESCE(d.motif, ''),
         '/nno/' || d.id
    FROM demandes_nno d
    JOIN projets p ON p.id = d.projet_id
    JOIN utilisateurs u ON u.institution_id = p.institution_id AND u.role IN ('declarant', 'validateur') AND u.actif
   WHERE d.statut = 'complement_demande'`;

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
  // Retards et escalades suivent l'état des dossiers dans la même transaction (lot F).
  return (ins.rowCount ?? 0) + (await synchroniserRetards(client));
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

// Rappel d'actualisation avant l'arrêté du semestre en cours (idempotent).
export async function rappelerActualisations(client: PoolClient, maintenant = new Date()): Promise<number> {
  const s: Semestre = semestreDe(maintenant);
  const fin = dateArrete(s);
  const jour = maintenant.toISOString().slice(0, 10);
  const ouverture = new Date(`${fin}T00:00:00Z`);
  ouverture.setUTCDate(ouverture.getUTCDate() - JOURS_RAPPEL_ARRETE);
  if (jour < ouverture.toISOString().slice(0, 10) || jour > fin) return 0;
  const lib = libelleSemestre(s);
  const r = await client.query(
    `WITH a_rappeler AS (
       SELECT p.id, p.code_projet, p.nom, p.institution_id
         FROM projets p
        WHERE p.statut_registre = 'Actif' AND p.statut_projet <> 'Clôturé'
          AND NOT EXISTS (SELECT 1 FROM mises_a_jour m
                           WHERE m.projet_id = p.id AND m.statut = 'validee'
                             AND m.date_validation_dso::date BETWEEN $1::date AND $2::date)
     ),
     destinataires AS (
       SELECT a.*, u.id AS destinataire_id
         FROM a_rappeler a
         JOIN utilisateurs u ON u.institution_id = a.institution_id AND u.actif
          AND (u.role = 'validateur'
               OR (u.role = 'declarant' AND NOT EXISTS (
                     SELECT 1 FROM utilisateurs v
                      WHERE v.institution_id = a.institution_id AND v.actif AND v.role = 'validateur')))
     )
     INSERT INTO notifications (destinataire_id, type, cle, titre, message, lien, projet_id)
     SELECT d.destinataire_id, 'DEMANDE_ACTUALISATION',
            'rappel:' || d.id || ':' || $3,
            'Actualisation attendue — ' || d.code_projet,
            'Le projet « ' || d.nom || ' » n''a pas de mise à jour validée pour le ' || $4
              || '. L''arrêté du ' || to_char($2::date, 'DD/MM/YYYY')
              || ' figera ses valeurs : sans mise à jour validée, il passera « à actualiser ».',
            '/projets/' || d.id, d.id
       FROM destinataires d
     ON CONFLICT (destinataire_id, cle) DO NOTHING`,
    [debutSemestre(s), fin, `${s.annee}-S${s.semestre}`, lib],
  );
  return r.rowCount ?? 0;
}

// Alerte « projet dormant » aux DSO (une fois par projet et par arrêté).
export async function alerterDormants(client: PoolClient): Promise<number> {
  const r = await client.query(
    `INSERT INTO notifications (destinataire_id, type, cle, titre, message, lien, projet_id)
     SELECT u.id, 'PROJET_DORMANT',
            'dormant:' || v.projet_id || ':' || v.dernier_arrete_annee || '-S' || v.dernier_arrete_semestre,
            'Projet dormant — ' || v.code_projet,
            'Le projet « ' || v.nom || ' » n''a reçu aucune mise à jour validée depuis deux semestres '
              || '(arrêté S' || v.dernier_arrete_semestre || ' ' || v.dernier_arrete_annee || ').',
            '/projets/' || v.projet_id, v.projet_id
       FROM v_projets_etat_suivi v
       JOIN utilisateurs u ON u.role = 'dso' AND u.actif
      WHERE v.etat = 'dormant' AND v.dernier_arrete_annee IS NOT NULL
     ON CONFLICT (destinataire_id, cle) DO NOTHING`,
  );
  return r.rowCount ?? 0;
}

// Demandes de NNO dont l'échéance d'instruction est dépassée → DSO ; lettres dont l'échéance de
// signature est dépassée → DG et DSO. Une fois par échéance (une resoumission ouvre une
// nouvelle échéance).
export async function alerterRetardsNno(client: PoolClient): Promise<number> {
  const r = await client.query(
    `INSERT INTO notifications (destinataire_id, type, cle, titre, message, lien, projet_id)
     SELECT u.id, 'NNO_EN_RETARD',
            'nno:retard:' || d.id || ':' || to_char(d.echeance, 'YYYY-MM-DD'),
            'Demande de NNO en retard — ' || d.numero,
            'L''instruction de la demande ' || d.numero || ' (projet ' || p.code_projet || ') devait aboutir le '
              || to_char(d.echeance, 'DD/MM/YYYY') || '.',
            '/nno/' || d.id, p.id
       FROM demandes_nno d
       JOIN projets p ON p.id = d.projet_id
       JOIN utilisateurs u ON u.role = 'dso' AND u.actif
      WHERE d.statut IN ('soumise', 'en_instruction') AND d.echeance < CURRENT_DATE
     ON CONFLICT (destinataire_id, cle) DO NOTHING`,
  );
  // Signature en retard → DG et DSO (une fois par échéance de signature).
  const s = await client.query(
    `INSERT INTO notifications (destinataire_id, type, cle, titre, message, lien, projet_id)
     SELECT u.id, 'NNO_EN_RETARD',
            'nno:retard-signature:' || d.id || ':' || to_char(d.echeance_signature, 'YYYY-MM-DD'),
            'Signature de NNO en retard — ' || d.numero,
            'La signature de la lettre de la demande ' || d.numero || ' (projet ' || p.code_projet
              || ') devait intervenir le ' || to_char(d.echeance_signature, 'DD/MM/YYYY') || '.',
            '/nno/' || d.id, p.id
       FROM demandes_nno d
       JOIN projets p ON p.id = d.projet_id
       JOIN utilisateurs u ON u.role IN ('dg', 'dso') AND u.actif
      WHERE d.statut = 'a_signer' AND d.echeance_signature < CURRENT_DATE
     ON CONFLICT (destinataire_id, cle) DO NOTHING`,
  );
  return (r.rowCount ?? 0) + (s.rowCount ?? 0);
}

// -----------------------------------------------------------------------------
// Délais et escalade (lot F, L14 ; décision MOA du 06/12/2026).
// Chaque validation en attente a un délai cible (paramètres delai_validation_entite_jours,
// delai_validation_dso_jours). Échéance dépassée → RETARD à qui doit agir (validateurs de
// l'entité, ou DSO). Toujours en attente après delai_escalade_jours de plus → ESCALADE au
// niveau supérieur : entité → DSO, DSO → DG. Instruction de NNO : l'échéance existe déjà
// (NNO_EN_RETARD au DSO) ; l'escalade va au DG. Une alerte par étape et par soumission ;
// retirée dès que le dossier a avancé (comme les validations attendues).
// -----------------------------------------------------------------------------
const SQL_RETARDS_ATTENDUS = `
  WITH etapes AS (
    SELECT 'projet' AS objet, p.id AS ref, 'entite' AS etape, p.date_soumission::date AS debut,
           p.id AS projet_id, NULL::uuid AS mise_a_jour_id, p.institution_id, p.code_projet,
           'Le projet « ' || p.nom || ' »' AS sujet, '/projets/' || p.id AS lien
      FROM projets p
     WHERE p.statut_registre = 'Brouillon' AND p.date_soumission IS NOT NULL
    UNION ALL
    SELECT 'projet', p.id, 'dso',
           (CASE WHEN p.statut_registre = 'Validé nat.' THEN COALESCE(p.date_validation_nat, p.date_validation_entite, p.date_soumission)
                 ELSE COALESCE(p.date_validation_entite, p.date_soumission) END)::date,
           p.id, NULL::uuid, p.institution_id, p.code_projet, 'Le projet « ' || p.nom || ' »', '/projets/' || p.id
      FROM projets p
     WHERE p.statut_registre IN ('Validé tech.', 'Validé nat.')
    UNION ALL
    SELECT 'maj', m.id, 'entite', m.date_soumission::date, p.id, m.id, p.institution_id, p.code_projet,
           'Une mise à jour du projet « ' || p.nom || ' »', '/suivi/' || m.id
      FROM mises_a_jour m JOIN projets p ON p.id = m.projet_id
     WHERE m.statut = 'en_attente_entite' AND m.date_soumission IS NOT NULL
    UNION ALL
    SELECT 'maj', m.id, 'dso', COALESCE(m.date_validation_entite, m.date_soumission)::date, p.id, m.id,
           p.institution_id, p.code_projet, 'Une mise à jour du projet « ' || p.nom || ' »', '/suivi/' || m.id
      FROM mises_a_jour m JOIN projets p ON p.id = m.projet_id
     WHERE m.statut = 'en_attente_dso'
  ),
  delais AS (
    SELECT e.*, CASE e.etape WHEN 'entite' THEN $1::int ELSE $2::int END AS delai
      FROM etapes e WHERE e.debut IS NOT NULL
  )
  -- Relance de qui doit agir : validateurs actifs de l'entité, ou DSO.
  SELECT 'RETARD'::type_notification AS type,
         'retard:' || d.objet || ':' || d.ref || ':' || d.etape || ':' || to_char(d.debut, 'YYYY-MM-DD') AS cle,
         u.id AS destinataire_id, d.projet_id, d.mise_a_jour_id,
         'Validation en retard — ' || d.code_projet AS titre,
         d.sujet || ' attend la validation ' || CASE d.etape WHEN 'entite' THEN 'de l''entité' ELSE 'du DSO' END
           || ' depuis le ' || to_char(d.debut, 'DD/MM/YYYY') || ' : le délai cible de ' || d.delai || ' jours est dépassé.' AS message,
         d.lien
    FROM delais d
    JOIN utilisateurs u ON u.actif AND (
           (d.etape = 'entite' AND u.role = 'validateur' AND u.institution_id = d.institution_id)
        OR (d.etape = 'dso' AND u.role = 'dso'))
   WHERE d.debut + d.delai < CURRENT_DATE
  UNION ALL
  -- Escalade au niveau supérieur : entité → DSO, DSO → DG.
  SELECT 'ESCALADE'::type_notification,
         'escalade:' || d.objet || ':' || d.ref || ':' || d.etape || ':' || to_char(d.debut, 'YYYY-MM-DD'),
         u.id, d.projet_id, d.mise_a_jour_id,
         'Escalade : validation en retard — ' || d.code_projet,
         d.sujet || ' attend la validation ' || CASE d.etape WHEN 'entite' THEN 'de l''entité' ELSE 'du DSO' END
           || ' depuis le ' || to_char(d.debut, 'DD/MM/YYYY') || ', au-delà du délai cible (' || d.delai
           || ' jours) et du délai d''escalade (' || $3::int || ' jours). Merci de relancer '
           || CASE d.etape WHEN 'entite' THEN 'l''entité' ELSE 'le DSO' END || '.',
         d.lien
    FROM delais d
    JOIN utilisateurs u ON u.actif AND u.role = CASE d.etape WHEN 'entite' THEN 'dso'::role_utilisateur ELSE 'dg'::role_utilisateur END
   WHERE d.debut + d.delai + $3::int < CURRENT_DATE
  UNION ALL
  -- Instruction de NNO : escalade au DG (la relance au DSO est NNO_EN_RETARD).
  SELECT 'ESCALADE'::type_notification,
         'escalade:nno:' || n.id || ':' || to_char(n.echeance, 'YYYY-MM-DD'),
         u.id, p.id, NULL::uuid,
         'Escalade : demande de NNO en retard — ' || n.numero,
         'La demande de NNO ' || n.numero || ' (projet ' || p.code_projet || ') n''est pas instruite : l''échéance du '
           || to_char(n.echeance, 'DD/MM/YYYY') || ' est dépassée de plus de ' || $3::int || ' jours. Merci de relancer le DSO.',
         '/nno/' || n.id
    FROM demandes_nno n
    JOIN projets p ON p.id = n.projet_id
    JOIN utilisateurs u ON u.actif AND u.role = 'dg'
   WHERE n.statut IN ('soumise', 'en_instruction') AND n.echeance + $3::int < CURRENT_DATE`;

// Aligne les alertes RETARD / ESCALADE sur l'état réel des dossiers (idempotent).
export async function synchroniserRetards(client: PoolClient): Promise<number> {
  const p = [
    await lireParametreEntier(client, 'delai_validation_entite_jours'),
    await lireParametreEntier(client, 'delai_validation_dso_jours'),
    await lireParametreEntier(client, 'delai_escalade_jours'),
  ];
  await client.query(
    `DELETE FROM notifications n
      WHERE n.type IN ('RETARD', 'ESCALADE')
        AND NOT EXISTS (SELECT 1 FROM (${SQL_RETARDS_ATTENDUS}) a
                         WHERE a.cle = n.cle AND a.destinataire_id = n.destinataire_id)`,
    p,
  );
  const ins = await client.query(
    `INSERT INTO notifications (destinataire_id, type, cle, titre, message, lien, projet_id, mise_a_jour_id)
     SELECT a.destinataire_id, a.type, a.cle, a.titre, a.message, a.lien, a.projet_id, a.mise_a_jour_id
       FROM (${SQL_RETARDS_ATTENDUS}) a
     ON CONFLICT (destinataire_id, cle) DO NOTHING`,
    p,
  );
  return ins.rowCount ?? 0;
}

// Balayage complet (planificateur / déclenchement manuel).
export async function executerMoteurNotifications(maintenant = new Date()): Promise<number> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const creees = (await synchroniserValidations(client))
      + (await rappelerActualisations(client, maintenant))
      + (await alerterDormants(client))
      + (await alerterRetardsNno(client));
    await client.query('COMMIT');
    return creees;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
