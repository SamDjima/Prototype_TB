import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { authenticate, requirePermission } from '../middleware/auth.js';
import { avecTransaction } from '../transaction.js';
import { journaliser } from '../audit.js';
import { ErreurMetier } from '../miseAJour.js';
import { forcerArrete, semestreEstClos } from '../semestre.js';
import { MOTIF_MIN } from '../workflow.js';
import { config } from '../config.js';
import { smtpConfigure, traiterBoiteEnvoi } from '../courriel.js';
import {
  controlerFinancements, controlerLocalisations, ligneFinancementSchema, localisationsSchema,
  type LigneFinancement,
} from '../financement.js';

export const adminRouter = Router();

// GET /api/admin/stats — statistiques système (vue v_admin_stats).
adminRouter.get('/stats', authenticate, requirePermission('admin:dashboard'), async (_req, res) => {
  const [stats] = await query(`SELECT * FROM v_admin_stats`);
  res.json({ stats });
});

// GET /api/admin/alertes — projets à actualiser ou dormants (§7.5, vue v_projets_etat_suivi).
adminRouter.get('/alertes', authenticate, requirePermission('admin:dashboard'), async (_req, res) => {
  const rows = await query(
    `SELECT v.projet_id AS id, v.code_projet, v.nom, v.etat, v.derniere_validation,
            v.dernier_arrete_annee, v.dernier_arrete_semestre, b.nom AS bailleur_nom, i.nom AS institution_nom
       FROM v_projets_etat_suivi v
       LEFT JOIN bailleurs b ON b.id = v.bailleur_id
       LEFT JOIN institutions i ON i.id = v.institution_id
      WHERE v.etat IN ('a_actualiser', 'dormant')
      ORDER BY v.etat DESC, v.derniere_validation NULLS FIRST`,
  );
  res.json({ alertes: rows, count: rows.length });
});

// GET /api/admin/audit — journal d'audit (historique), le plus récent d'abord.
adminRouter.get('/audit', authenticate, requirePermission('admin:dashboard'), async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  const rows = await query(
    `SELECT h.id, h.table_concernee, h.enregistrement_id, h.action,
            h.ancien_statut, h.nouveau_statut, h.details, h.cree_le,
            u.nom, u.prenom, u.email
       FROM historique h
       LEFT JOIN utilisateurs u ON u.id = h.utilisateur_id
      ORDER BY h.cree_le DESC
      LIMIT $1`,
    [limit],
  );
  res.json({ audit: rows, count: rows.length });
});

// GET /api/admin/emails?statut= — boîte d'envoi des e-mails (lot F), Administrateur seul.
// 500 derniers e-mails, décompte par statut et état de la configuration SMTP.
const STATUTS_EMAIL = ['en_attente', 'envoye', 'non_envoye', 'echec', 'annule'] as const;
adminRouter.get('/emails', authenticate, requirePermission('admin:system'), async (req, res) => {
  const statut = z.enum(STATUTS_EMAIL).optional().safeParse(req.query.statut || undefined);
  if (!statut.success) {
    res.status(400).json({ error: 'Statut invalide.' });
    return;
  }
  const [emails, compteurs] = await Promise.all([
    query(
      `SELECT e.id, e.adresse, e.sujet, e.message, e.lien, e.statut, e.tentatives, e.erreur, e.cree_le, e.traite_le,
              u.prenom || ' ' || u.nom AS destinataire
         FROM emails_sortants e LEFT JOIN utilisateurs u ON u.id = e.destinataire_id
        WHERE ($1::statut_email IS NULL OR e.statut = $1::statut_email)
        ORDER BY e.cree_le DESC, e.id
        LIMIT 500`,
      [statut.data ?? null],
    ),
    query(`SELECT statut, count(*)::int AS n FROM emails_sortants GROUP BY statut`),
  ]);
  res.json({
    emails,
    compteurs: Object.fromEntries(compteurs.map((c) => [c.statut, c.n])),
    smtp: { configure: smtpConfigure(), expediteur: smtpConfigure() ? config.email.expediteur : null },
  });
});

// POST /api/admin/emails/:id/renvoyer — remet en file un e-mail non envoyé ou en échec.
adminRouter.post('/emails/:id/renvoyer', authenticate, requirePermission('admin:system'), async (req, res) => {
  if (!z.string().uuid().safeParse(req.params.id).success) {
    res.status(404).json({ error: 'E-mail introuvable.' });
    return;
  }
  await avecTransaction(res, req.user, async (client, acteur) => {
    const r = await client.query(
      `UPDATE emails_sortants SET statut = 'en_attente', tentatives = 0, erreur = NULL, traite_le = NULL
        WHERE id = $1 AND statut IN ('non_envoye', 'echec') RETURNING id, sujet`,
      [req.params.id],
    );
    if (!r.rows[0]) {
      res.status(409).json({ error: 'Seul un e-mail non envoyé ou en échec peut être renvoyé.' });
      return;
    }
    await journaliser(client, {
      table: 'emails_sortants', enregistrementId: String(req.params.id), action: 'MODIFICATION',
      utilisateurId: acteur.id, details: { email: 'renvoi', sujet: r.rows[0].sujet },
    });
    res.json({ ok: true });
  });
  void traiterBoiteEnvoi().catch(() => {});
});

// POST /api/admin/arrete — arrêté semestriel forcé (Administrateur), semestre clos uniquement.
// Complète les instantanés manquants ; ne modifie jamais un instantané existant.
const arreteSchema = z.object({
  annee: z.number().int().min(2015).max(2100),
  semestre: z.union([z.literal(1), z.literal(2)]),
}).strict();
adminRouter.post('/arrete', authenticate, requirePermission('instantane:correct'), async (req, res) => {
  const parsed = arreteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Indiquez une année et un semestre (1 ou 2).' });
    return;
  }
  if (!semestreEstClos(parsed.data)) {
    res.status(409).json({ error: "Ce semestre n'est pas encore clos : l'arrêté se fait après le 30/06 ou le 31/12." });
    return;
  }
  await avecTransaction(res, req.user, async (client, acteur) => {
    const r = await forcerArrete(client, parsed.data, acteur.id);
    res.json({ arrete: r });
  }, 'arrete');
});

// PUT /api/admin/instantanes/:id — correction d'un instantané figé sur erreur documentée (§9).
// Les montants se corrigent PAR LIGNE (bailleur) : les totaux de l'instantané sont recalculés
// à partir des lignes, comme pour un projet vivant ; jamais saisis directement. Les provinces
// se corrigent avec leurs parts (total 100 %) ou « National ».
const VALEURS_CORRIGEABLES = [
  'avancement_pct', 'co2_evite_tco2', 'superficie_ha', 'beneficiaires_directs', 'beneficiaires_femmes', 'etat',
] as const;
const correctionSchema = z.object({
  motif: z.string().trim().min(MOTIF_MIN).max(1000),
  financements: z.array(ligneFinancementSchema).max(20).optional(),
  localisations: localisationsSchema.optional(),
  avancement_pct: z.number().min(0).max(100).optional(),
  co2_evite_tco2: z.number().nonnegative().optional(),
  superficie_ha: z.number().nonnegative().optional(),
  beneficiaires_directs: z.number().int().nonnegative().optional(),
  beneficiaires_femmes: z.number().int().nonnegative().optional(),
  etat: z.enum(['a_jour', 'a_actualiser', 'dormant']).optional(),
}).strict();
adminRouter.put('/instantanes/:id', authenticate, requirePermission('instantane:correct'), async (req, res) => {
  const parsed = correctionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Correction invalide : un motif (3 caractères minimum) est obligatoire.', details: parsed.error.flatten() });
    return;
  }
  const { motif, financements, localisations, ...valeurs } = parsed.data;
  const champs = VALEURS_CORRIGEABLES.filter((c) => valeurs[c] !== undefined);
  if (champs.length === 0 && !financements && !localisations) {
    res.status(400).json({ error: 'Aucune valeur à corriger.' });
    return;
  }
  await avecTransaction(res, req.user, async (client, acteur) => {
    const cur = await client.query(`SELECT * FROM instantanes_semestriels WHERE id = $1 FOR UPDATE`, [req.params.id]);
    const avant = cur.rows[0];
    if (!avant) throw new ErreurMetier(404, 'Instantané introuvable.');
    const apres = { ...avant, ...valeurs };
    if (Number(apres.beneficiaires_femmes) > Number(apres.beneficiaires_directs)) {
      throw new ErreurMetier(400, 'Les bénéficiaires femmes ne peuvent dépasser les bénéficiaires directs.');
    }
    // Noms de colonnes issus de la liste blanche VALEURS_CORRIGEABLES ; valeurs paramétrées.
    const params: unknown[] = champs.map((c) => valeurs[c]);
    const sets = champs.map((c, i) => `${c} = $${i + 1}`);
    const ajouter = (col: string, v: unknown) => { params.push(v); sets.push(`${col} = $${params.length}`); };
    const detailAvant: Record<string, unknown> = Object.fromEntries(champs.map((c) => [c, avant[c]]));
    const detailApres: Record<string, unknown> = Object.fromEntries(champs.map((c) => [c, valeurs[c]]));

    if (financements) {
      const lignes = financements as LigneFinancement[];
      const err = controlerFinancements(lignes, avant.pipeline);
      if (err) throw new ErreurMetier(400, err);
      // Libellés des bailleurs figés avec la ligne (comme à l'arrêté).
      const ref = await client.query(
        `SELECT id, code, nom FROM bailleurs WHERE id = ANY($1::int[])`, [lignes.map((l) => l.bailleur_id)],
      );
      if (ref.rows.length !== lignes.length) throw new ErreurMetier(400, 'Bailleur inconnu dans le financement.');
      const parId = new Map(ref.rows.map((b) => [b.id, b]));
      const json = lignes.map((l) => ({
        bailleur_id: l.bailleur_id, bailleur_code: parId.get(l.bailleur_id).code, bailleur_nom: parId.get(l.bailleur_id).nom,
        principal: l.principal, montant_engage: l.montant_engage, montant_approuve: l.montant_approuve,
        montant_decaisse: l.montant_decaisse,
      }));
      const somme = (k: 'montant_engage' | 'montant_approuve' | 'montant_decaisse') => lignes.reduce((t, l) => t + l[k], 0);
      ajouter('financements', JSON.stringify(json));
      for (const k of ['montant_engage', 'montant_approuve', 'montant_decaisse'] as const) {
        ajouter(k, somme(k));
        detailAvant[k] = avant[k];
        detailApres[k] = somme(k);
      }
      detailAvant.financements = avant.financements;
      detailApres.financements = json;
    }
    if (localisations) {
      const err = controlerLocalisations(localisations);
      if (err) throw new ErreurMetier(400, err);
      const ref = await client.query(
        `SELECT id, province FROM localisation WHERE id = ANY($1::int[])`, [localisations.provinces.map((x) => x.localisation_id)],
      );
      if (ref.rows.length !== localisations.provinces.length) throw new ErreurMetier(400, 'Province inconnue.');
      const nom = new Map(ref.rows.map((r) => [r.id, r.province]));
      const json = localisations.provinces.map((x) => ({
        localisation_id: x.localisation_id, province: nom.get(x.localisation_id), part_pct: x.part_pct,
      }));
      ajouter('localisations', JSON.stringify(json));
      ajouter('est_national', localisations.est_national);
      detailAvant.localisations = { est_national: avant.est_national, provinces: avant.localisations };
      detailApres.localisations = { est_national: localisations.est_national, provinces: json };
    }
    params.push(acteur.id, motif, req.params.id);
    const n = params.length;
    const { rows } = await client.query(
      `UPDATE instantanes_semestriels
          SET ${sets.join(', ')}, corrige_par = $${n - 2}, corrige_le = now(), motif_correction = $${n - 1}
        WHERE id = $${n} RETURNING *`,
      params,
    );
    await journaliser(client, {
      table: 'instantanes_semestriels', enregistrementId: String(req.params.id), action: 'CORRECTION',
      utilisateurId: acteur.id,
      details: {
        motif, projet_id: avant.projet_id, semestre: `S${avant.semestre} ${avant.annee}`,
        avant: detailAvant,
        apres: detailApres,
      },
    });
    res.json({ instantane: rows[0] });
  }, 'instantanes');
});
