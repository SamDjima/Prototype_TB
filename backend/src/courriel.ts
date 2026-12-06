// =============================================================================
// Envoi des e-mails de la boîte d'envoi (lot F, L2 ; décisions MOA du 06/12/2026).
// Les e-mails sont mis en file par le déclencheur fn_email_notification (schema.sql) pour les
// notifications d'action et de retard. Ce module les traite :
//   • SMTP configuré (.env) → envoi via nodemailer ; 3 tentatives, puis « echec » ;
//   • sinon → « non_envoye » : conservé dans la boîte d'envoi, consultable par l'Admin.
// Aucune adresse n'est écrite dans les journaux du serveur.
// =============================================================================
import nodemailer, { type Transporter } from 'nodemailer';
import { pool } from './db.js';
import { config } from './config.js';

const LOT = 50;
const MAX_TENTATIVES = 3;
let transporteur: Transporter | null = null;

export const smtpConfigure = (): boolean => Boolean(config.email.smtpHost);

function transport(): Transporter {
  if (!transporteur) {
    transporteur = nodemailer.createTransport({
      host: config.email.smtpHost!,
      port: config.email.smtpPort,
      secure: config.email.smtpSecure,
      auth: config.email.smtpUser ? { user: config.email.smtpUser, pass: config.email.smtpPass ?? '' } : undefined,
    });
  }
  return transporteur;
}

const echapper = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Corps de l'e-mail (français : langue de travail de l'AND, comme la lettre NNO).
export function composer(e: { prenom: string | null; message: string; lien: string | null }) {
  const url = e.lien ? `${config.email.appUrl}${e.lien}` : config.email.appUrl;
  const salutation = `Bonjour${e.prenom ? ` ${e.prenom}` : ''},`;
  const pied = 'AND — Registre national du financement climatique (Gabon). '
    + 'Message automatique : merci de ne pas y répondre.';
  const texte = `${salutation}\n\n${e.message}\n\nOuvrir dans la plateforme : ${url}\n\n—\n${pied}\n`;
  const html = `<!doctype html><html lang="fr"><body style="margin:0;background:#F3F6F5;font-family:Segoe UI,Arial,sans-serif;color:#101828">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #E6ECEA">
<tr><td style="background:#0A2A2F;color:#fff;padding:16px 22px;font-weight:800;font-size:15px">AND <span style="color:#6EE7B7">·</span> Registre climat</td></tr>
<tr><td style="padding:22px;font-size:14px;line-height:1.6">
<p style="margin:0 0 12px">${echapper(salutation)}</p>
<p style="margin:0 0 18px">${echapper(e.message)}</p>
<p style="margin:0 0 8px"><a href="${echapper(url)}" style="display:inline-block;background:#0E7490;color:#fff;text-decoration:none;font-weight:700;padding:10px 18px;border-radius:999px">Ouvrir dans la plateforme</a></p>
</td></tr>
<tr><td style="padding:14px 22px;border-top:1px solid #F0F3F2;color:#667085;font-size:11.5px">${echapper(pied)}</td></tr>
</table></td></tr></table></body></html>`;
  return { texte, html };
}

let enCours = false;

// Traite la file. Renvoie le nombre d'e-mails traités (envoyés, conservés ou en échec).
export async function traiterBoiteEnvoi(): Promise<number> {
  if (enCours) return 0;
  enCours = true;
  try {
    if (!smtpConfigure()) {
      const r = await pool.query(
        `UPDATE emails_sortants SET statut = 'non_envoye', traite_le = now(),
                erreur = 'SMTP non configuré : e-mail conservé dans la boîte d''envoi.'
          WHERE statut = 'en_attente'`,
      );
      return r.rowCount ?? 0;
    }
    const { rows } = await pool.query(
      `SELECT e.id, e.adresse, e.sujet, e.message, e.lien, e.tentatives, u.prenom
         FROM emails_sortants e LEFT JOIN utilisateurs u ON u.id = e.destinataire_id
        WHERE e.statut = 'en_attente'
        ORDER BY e.cree_le LIMIT ${LOT}`,
    );
    for (const e of rows) {
      const { texte, html } = composer(e);
      try {
        await transport().sendMail({ from: config.email.expediteur, to: e.adresse, subject: e.sujet, text: texte, html });
        await pool.query(
          `UPDATE emails_sortants SET statut = 'envoye', traite_le = now(), tentatives = tentatives + 1, erreur = NULL
            WHERE id = $1`,
          [e.id],
        );
      } catch (err) {
        const msg = (err instanceof Error ? err.message : String(err)).slice(0, 500);
        await pool.query(
          `UPDATE emails_sortants
              SET tentatives = tentatives + 1, erreur = $2,
                  statut = CASE WHEN tentatives + 1 >= $3 THEN 'echec'::statut_email ELSE statut END,
                  traite_le = CASE WHEN tentatives + 1 >= $3 THEN now() ELSE traite_le END
            WHERE id = $1`,
          [e.id, msg, MAX_TENTATIVES],
        );
      }
    }
    return rows.length;
  } finally {
    enCours = false;
  }
}
