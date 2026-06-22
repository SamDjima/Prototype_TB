// =============================================================================
// Moteur de notifications — Workflow 2 (suivi trimestriel)
//  1. Rappels d'échéance J-30 / J-25 / J-15 avant date_limite (chargé de suivi + référent).
//  2. Notifications de validation en attente (briefing §P4) :
//     « soumis_point_focal » → points focaux de l'entité ; « soumis_dso » → profils DSO.
//
// Idempotent : jalons d'échéance via flags notif_jXX_envoyee + ON CONFLICT ;
// notifications de validation via garde NOT EXISTS (et nettoyage des rapports déjà traités).
// =============================================================================
import { pool } from './db.js';
import { JALONS_NOTIFICATION, type Jalon } from './workflow.js';

interface RapportEcheance {
  id: string;
  saisi_par: string | null;
  charge_suivi_id: string | null;
  projet_id: string;
  projet_nom: string;
  trimestre: string;
  annee: number;
  date_limite: string; // 'AAAA-MM-JJ' (forcé en texte par to_char)
  jours_restants: number;
  notif_j30_envoyee: boolean;
  notif_j25_envoyee: boolean;
  notif_j15_envoyee: boolean;
}

// Colonne-drapeau d'un jalon. Le jalon provient d'une liste constante : pas d'injection.
function colonneFlag(jalon: Jalon): string {
  return `notif_j${jalon}_envoyee`;
}

// 'AAAA-MM-JJ' → 'JJ/MM/AAAA'
function formaterDateFr(iso: string): string {
  const [a, m, j] = iso.split('-');
  return `${j}/${m}/${a}`;
}

function construireContenu(
  r: RapportEcheance,
  jalon: Jalon,
  jours: number,
): { titre: string; message: string; lien: string } {
  const periode = `${r.trimestre} ${r.annee}`;
  const dateFr = formaterDateFr(r.date_limite);
  const pluriel = (n: number) => (Math.abs(n) > 1 ? 's' : '');

  let echeance: string;
  if (jours > 0) {
    echeance = `Il reste ${jours} jour${pluriel(jours)} avant l'échéance du ${dateFr}.`;
  } else if (jours === 0) {
    echeance = `L'échéance est aujourd'hui (${dateFr}).`;
  } else {
    echeance = `L'échéance du ${dateFr} est dépassée de ${Math.abs(jours)} jour${pluriel(jours)}.`;
  }

  return {
    titre: `Suivi ${periode} — rappel J-${jalon}`,
    message: `Le rapport de suivi ${periode} du projet « ${r.projet_nom} » est en attente de validation. ${echeance}`,
    lien: '/suivi',
  };
}

// Scanne les rapports « brouillon » à échéance et crée les notifications dues.
// Retourne le nombre de notifications effectivement créées.
export async function executerMoteurNotifications(): Promise<number> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query<RapportEcheance>(
      `SELECT st.id, st.saisi_par, st.trimestre, st.annee,
              to_char(st.date_limite, 'YYYY-MM-DD') AS date_limite,
              (st.date_limite - CURRENT_DATE)        AS jours_restants,
              st.notif_j30_envoyee, st.notif_j25_envoyee, st.notif_j15_envoyee,
              p.id AS projet_id, p.nom AS projet_nom, p.charge_suivi_id
         FROM suivi_trimestriel st
         JOIN projets p ON p.id = st.projet_id
        WHERE st.statut = 'brouillon'
          AND st.date_limite IS NOT NULL
          AND (NOT st.notif_j30_envoyee
               OR NOT st.notif_j25_envoyee
               OR NOT st.notif_j15_envoyee)
        FOR UPDATE OF st`,
    );

    let creees = 0;

    for (const r of rows) {
      const jours = Number(r.jours_restants);
      const dejaEnvoye: Record<Jalon, boolean> = {
        30: r.notif_j30_envoyee,
        25: r.notif_j25_envoyee,
        15: r.notif_j15_envoyee,
      };
      // Destinataires distincts et non nuls : chargé de saisie + chargé de suivi du projet.
      const destinataires = [
        ...new Set([r.saisi_par, r.charge_suivi_id].filter((x): x is string => Boolean(x))),
      ];

      for (const jalon of JALONS_NOTIFICATION) {
        if (dejaEnvoye[jalon]) continue;   // jalon déjà émis
        if (jours > jalon) continue;       // jalon pas encore atteint

        const { titre, message, lien } = construireContenu(r, jalon, jours);
        for (const dest of destinataires) {
          const ins = await client.query(
            `INSERT INTO notifications
               (destinataire_id, type, jalon, titre, message, lien, suivi_id, projet_id)
             VALUES ($1, 'ECHEANCE_SUIVI', $2, $3, $4, $5, $6, $7)
             ON CONFLICT (suivi_id, destinataire_id, jalon) DO NOTHING`,
            [dest, jalon, titre, message, lien, r.id, r.projet_id],
          );
          creees += ins.rowCount ?? 0;
        }

        // Marque le jalon comme traité (même sans destinataire, pour ne pas rescanner indéfiniment).
        await client.query(
          `UPDATE suivi_trimestriel SET ${colonneFlag(jalon)} = TRUE WHERE id = $1`,
          [r.id],
        );
      }
    }

    // --- Notifications de validation en attente (briefing §P4 : actives pour tous) -----
    // Nettoyage : retire les notifications de validation devenues caduques (rapport validé/rejeté).
    await client.query(
      `DELETE FROM notifications
        WHERE type = 'VALIDATION_REQUISE'
          AND suivi_id IN (SELECT id FROM suivi_trimestriel WHERE statut NOT IN ('soumis_point_focal','soumis_dso'))`,
    );

    // Rapports « soumis_point_focal » → points focaux de l'entité porteuse du projet.
    const pf = await client.query(
      `INSERT INTO notifications (destinataire_id, type, titre, message, lien, suivi_id, projet_id)
       SELECT u.id, 'VALIDATION_REQUISE',
              'Rapport à réviser — ' || st.trimestre || ' ' || st.annee,
              'Le rapport ' || st.trimestre || ' ' || st.annee || ' du projet « ' || p.nom ||
                ' » attend votre révision (Point focal).',
              '/suivi', st.id, p.id
         FROM suivi_trimestriel st
         JOIN projets p      ON p.id = st.projet_id
         JOIN utilisateurs u ON u.role = 'point_focal' AND u.actif AND u.institution_id = p.institution_id
        WHERE st.statut = 'soumis_point_focal'
          AND NOT EXISTS (
            SELECT 1 FROM notifications n
             WHERE n.suivi_id = st.id AND n.destinataire_id = u.id AND n.type = 'VALIDATION_REQUISE')`,
    );
    creees += pf.rowCount ?? 0;

    // Rapports « soumis_dso » → tous les profils DSO.
    const dso = await client.query(
      `INSERT INTO notifications (destinataire_id, type, titre, message, lien, suivi_id, projet_id)
       SELECT u.id, 'VALIDATION_REQUISE',
              'Rapport à valider (DSO) — ' || st.trimestre || ' ' || st.annee,
              'Le rapport ' || st.trimestre || ' ' || st.annee || ' du projet « ' || p.nom ||
                ' » attend la validation DSO.',
              '/suivi', st.id, p.id
         FROM suivi_trimestriel st
         JOIN projets p      ON p.id = st.projet_id
         JOIN utilisateurs u ON u.role = 'dso' AND u.actif
        WHERE st.statut = 'soumis_dso'
          AND NOT EXISTS (
            SELECT 1 FROM notifications n
             WHERE n.suivi_id = st.id AND n.destinataire_id = u.id AND n.type = 'VALIDATION_REQUISE')`,
    );
    creees += dso.rowCount ?? 0;

    await client.query('COMMIT');
    return creees;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
