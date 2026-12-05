// =============================================================================
// Application d'une mise à jour au projet (§7.1, §9, §11).
//  • « publiee » : seuls les champs LIBRES sont appliqués ;
//  • « validee » : tous les champs (libres + soumis à validation) et les MRV.
// Les valeurs remplacées sont figées dans mises_a_jour.valeurs_avant (vue avant / après).
// Tout s'exécute dans la transaction de l'appelant.
// =============================================================================
import type { PoolClient } from 'pg';
import { journaliser } from './audit.js';
import { CHAMPS_LIBRES, CHAMPS_MRV, CHAMPS_VALIDES } from './workflow.js';
import {
  calculerLignes, controlerFinancements, controlerLocalisations, ecrireFinancements, ecrireLocalisations,
  lireFinancements, lireLocalisations,
  type LigneFinancement, type LigneFinancementMaj, type Localisations,
} from './financement.js';

type Executeur = Pick<PoolClient, 'query'>;

// Un de ces bailleurs exige-t-il une NNO ? Liste paramétrable bailleurs.nno_requise (lot C,
// L7) ; principal ou cofinanceur (§9).
export async function nnoRequisePourBailleurs(db: Executeur, bailleurIds: number[]): Promise<boolean> {
  if (bailleurIds.length === 0) return false;
  const { rows } = await db.query(
    `SELECT 1 FROM bailleurs WHERE id = ANY($1::int[]) AND nno_requise LIMIT 1`, [bailleurIds],
  );
  return rows.length > 0;
}

export class ErreurMetier extends Error {
  constructor(public readonly code: number, message: string) {
    super(message);
  }
}

// Colonnes projet lisibles pour comparaison / application. Totaux, bailleur principal et
// province principale sont des valeurs calculées (lecture seule) ; financements et
// localisations sont lus dans leurs tables.
const COLONNES_PROJET = [
  ...CHAMPS_LIBRES.filter((c) => c !== 'date_debut' && c !== 'date_fin_prevue'),
  'montant_engage', 'montant_approuve', 'montant_decaisse', 'bailleur_id', 'localisation_id',
  'statut_projet', 'pipeline', 'est_fvc', 'est_redd', 'secteur_id', 'type_action',
  ...CHAMPS_MRV,
  'nno_requise', 'nno_validee',
];

export async function lireValeursProjet(client: PoolClient, projetId: string, verrou = false): Promise<Record<string, unknown>> {
  const { rows } = await client.query(
    `SELECT id, institution_id, ${COLONNES_PROJET.join(', ')},
            to_char(date_debut, 'YYYY-MM-DD') AS date_debut,
            to_char(date_fin_prevue, 'YYYY-MM-DD') AS date_fin_prevue
       FROM projets WHERE id = $1 ${verrou ? 'FOR UPDATE' : ''}`,
    [projetId],
  );
  if (!rows[0]) throw new ErreurMetier(404, 'Projet introuvable.');
  return {
    ...rows[0],
    financements: await lireFinancements(client, projetId),
    localisations: await lireLocalisations(client, projetId),
  };
}

// Contrôles de cohérence d'une proposition au regard des valeurs courantes validées.
export function controlerCoherence(
  proposees: Record<string, unknown>,
  mrv: Record<string, unknown> | null,
  courant: Record<string, unknown>,
): string | null {
  const lignesActuelles = (courant.financements ?? []) as LigneFinancement[];
  const lignes = proposees.financements !== undefined
    ? calculerLignes(proposees.financements as LigneFinancementMaj[], lignesActuelles)
    : lignesActuelles;
  const erreurFin = controlerFinancements(lignes, String(proposees.pipeline ?? courant.pipeline));
  if (erreurFin) return erreurFin;
  if (proposees.localisations !== undefined) {
    const erreurLoc = controlerLocalisations(proposees.localisations as Localisations);
    if (erreurLoc) return erreurLoc;
  }
  const debut = (proposees.date_debut ?? courant.date_debut) as string | null;
  const fin = (proposees.date_fin_prevue ?? courant.date_fin_prevue) as string | null;
  if (debut && fin && fin < debut) return 'La date de fin prévisionnelle doit être postérieure à la date de début.';
  const directs = Number(mrv?.beneficiaires_directs ?? courant.beneficiaires_directs ?? 0);
  const femmes = Number(mrv?.beneficiaires_femmes ?? courant.beneficiaires_femmes ?? 0);
  if (femmes > directs) return 'Le nombre de bénéficiaires femmes ne peut dépasser le nombre de bénéficiaires directs.';
  return null;
}

interface MajAApplique {
  id: string;
  projet_id: string;
  valeurs_proposees: Record<string, unknown>;
}

// Applique une mise à jour ; `toutApplique` = false pour une publication (champs libres seuls).
export async function appliquerMiseAJour(
  client: PoolClient,
  maj: MajAApplique,
  toutApplique: boolean,
  utilisateurId: string,
): Promise<{ nnoDevenueRequise: boolean }> {
  const courant = await lireValeursProjet(client, maj.projet_id, true);
  const proposees = maj.valeurs_proposees ?? {};

  let mrv: Record<string, unknown> | null = null;
  if (toutApplique) {
    const r = await client.query(
      `SELECT ${CHAMPS_MRV.join(', ')} FROM indicateurs_mrv WHERE mise_a_jour_id = $1`,
      [maj.id],
    );
    mrv = r.rows[0] ?? null;
  }

  const incoherence = controlerCoherence(toutApplique ? proposees : {}, mrv, courant);
  if (toutApplique && incoherence) throw new ErreurMetier(409, incoherence);

  const sets: string[] = [];
  const vals: unknown[] = [];
  const avant: Record<string, unknown> = {};
  const set = (col: string, val: unknown) => {
    vals.push(val);
    sets.push(`${col} = $${vals.length}`);
    avant[col] = courant[col] ?? null;
  };

  for (const c of CHAMPS_LIBRES) {
    if (proposees[c] !== undefined) set(c, proposees[c] === '' ? null : proposees[c]);
  }

  let nnoDevenueRequise = false;
  let lignesAEcrire: LigneFinancement[] | null = null;
  let localisationsAEcrire: Localisations | null = null;
  if (toutApplique) {
    for (const c of CHAMPS_VALIDES) {
      if (proposees[c] === undefined || c === 'financements' || c === 'localisations') continue;
      set(c, proposees[c]);
    }
    // Bailleurs : la NNO redevient exigée dès que le GCF figure parmi eux, principal ou
    // cofinanceur (§9) ; la validation est refusée tant que la NNO n'est pas validée.
    if (proposees.financements !== undefined) {
      const lignes = calculerLignes(proposees.financements as LigneFinancementMaj[], courant.financements as LigneFinancement[]);
      // Règle NON RÉTROACTIVE (décision du 05/12/2026) : la NNO est exigée si la mise à jour
      // AJOUTE un bailleur soumis à NNO, ou si le projet l'exigeait déjà et garde un tel bailleur.
      // Un bailleur inscrit plus tard sur la liste ne bloque pas les projets qui le comptaient déjà.
      const anciens = new Set((courant.financements as LigneFinancement[]).map((l) => l.bailleur_id));
      const ajoutRequiert = await nnoRequisePourBailleurs(client, lignes.filter((l) => !anciens.has(l.bailleur_id)).map((l) => l.bailleur_id));
      const resteRequis = Boolean(courant.nno_requise) && await nnoRequisePourBailleurs(client, lignes.map((l) => l.bailleur_id));
      const requise = ajoutRequiert || resteRequis;
      if (requise && !courant.nno_validee) {
        throw new ErreurMetier(
          409,
          'Un bailleur soumis à NNO figure parmi les bailleurs : la NNO du projet doit être accordée (demande de NNO) avant de valider cette mise à jour.',
        );
      }
      if (requise !== Boolean(courant.nno_requise)) {
        set('nno_requise', requise);
        nnoDevenueRequise = requise;
      }
      avant.financements = courant.financements;
      lignesAEcrire = lignes;
    }
    if (proposees.localisations !== undefined) {
      avant.localisations = courant.localisations;
      localisationsAEcrire = proposees.localisations as Localisations;
    }
    for (const c of CHAMPS_MRV) {
      if (mrv && mrv[c] !== null && mrv[c] !== undefined) set(c, mrv[c]);
    }
  }

  if (sets.length > 0) {
    vals.push(maj.projet_id);
    await client.query(`UPDATE projets SET ${sets.join(', ')} WHERE id = $${vals.length}`, vals);
  }
  if (lignesAEcrire) await ecrireFinancements(client, maj.projet_id, lignesAEcrire);
  if (localisationsAEcrire) await ecrireLocalisations(client, maj.projet_id, localisationsAEcrire);
  if (toutApplique) await client.query(`UPDATE indicateurs_mrv SET verifie = TRUE WHERE mise_a_jour_id = $1`, [maj.id]);
  await client.query(
    `UPDATE mises_a_jour SET valeurs_avant = $1, date_application = now() WHERE id = $2`,
    [JSON.stringify(avant), maj.id],
  );

  // Prolongation : trace dédiée (badge « Prolongé » au registre).
  if (proposees.date_fin_prevue !== undefined && proposees.date_fin_prevue !== courant.date_fin_prevue) {
    await journaliser(client, {
      table: 'projets', enregistrementId: maj.projet_id, action: 'MODIFICATION', utilisateurId,
      details: {
        motif: 'Prolongation projet', champ: 'date_fin_prevue', mise_a_jour_id: maj.id,
        ancienne_date: courant.date_fin_prevue ?? null, nouvelle_date: proposees.date_fin_prevue || null,
      },
    });
  }
  await journaliser(client, {
    table: 'projets', enregistrementId: maj.projet_id, action: 'MODIFICATION', utilisateurId,
    details: { origine: 'mise_a_jour', mise_a_jour_id: maj.id, champs: Object.keys(avant), avant },
  });
  return { nnoDevenueRequise };
}
