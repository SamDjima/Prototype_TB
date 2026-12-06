// =============================================================================
// Cofinancement et localisations d'un projet (lot B — Feuille de route BIS §9, §IV).
//  • projet_financements : une ligne par bailleur (USD), un seul bailleur principal ;
//    les totaux et le bailleur principal de `projets` sont CALCULÉS ici, jamais saisis.
//  • projet_localisations : provinces couvertes avec leur part (%), total 100 % ;
//    un projet « National » n'a aucune province.
// Les fonctions d'écriture s'exécutent dans la transaction de l'appelant.
// =============================================================================
import { z } from 'zod';
import type { PoolClient } from 'pg';

type Executeur = Pick<PoolClient, 'query'>;

export interface LigneFinancement {
  bailleur_id: number;
  principal: boolean;
  montant_engage: number;
  montant_approuve: number;
  montant_decaisse: number;
}
export interface ProvincePart {
  localisation_id: number;
  part_pct: number;
}
export interface Localisations {
  est_national: boolean;
  provinces: ProvincePart[];
}

const montant = z.number().nonnegative().max(1e13);

// Déclaration / correction : lignes complètes (cumul décaissé saisi).
export const ligneFinancementSchema = z.object({
  bailleur_id: z.number().int().positive(),
  principal: z.boolean(),
  montant_engage: montant,
  montant_approuve: montant,
  montant_decaisse: montant.default(0),
});
// Mise à jour : le décaissement est saisi pour la période et s'ajoute au cumul de la ligne.
export const ligneFinancementMajSchema = z.object({
  bailleur_id: z.number().int().positive(),
  principal: z.boolean(),
  montant_engage: montant,
  montant_approuve: montant,
  decaissement_periode: montant.default(0),
});
export type LigneFinancementMaj = z.infer<typeof ligneFinancementMajSchema>;

export const localisationsSchema = z.object({
  est_national: z.boolean(),
  provinces: z.array(z.object({
    localisation_id: z.number().int().positive(),
    part_pct: z.number().positive().max(100),
  })).max(20),
});

const TOLERANCE_PCT = 0.01;
const arrondi = (x: number) => Math.round(x * 100) / 100;

// --- Contrôles (purs) --------------------------------------------------------

// Toutes les incohérences d'un financement (import Excel : tout est signalé en une analyse).
// `nom` (facultatif) nomme le bailleur dans les messages ligne par ligne.
export function incoherencesFinancements(
  lignes: LigneFinancement[], pipeline?: string, nom?: (bailleurId: number) => string,
): string[] {
  const out: string[] = [];
  if (pipeline === 'actif_finance' && lignes.length === 0) {
    out.push('Un projet du pipeline actif (financé) doit avoir au moins un bailleur.');
  }
  if (lignes.length === 0) return out;
  const vus = new Set<number>();
  for (const l of lignes) {
    if (!vus.has(l.bailleur_id)) { vus.add(l.bailleur_id); continue; }
    out.push(nom ? `Le bailleur ${nom(l.bailleur_id)} figure plusieurs fois dans le financement.`
      : 'Un même bailleur ne peut figurer qu’une fois dans le financement.');
  }
  const principaux = lignes.filter((l) => l.principal).length;
  if (principaux !== 1) out.push('Désignez un et un seul bailleur principal.');
  for (const l of lignes) {
    if (!(l.montant_decaisse <= l.montant_approuve && l.montant_approuve <= l.montant_engage)) {
      out.push(nom ? `Bailleur ${nom(l.bailleur_id)} : les montants doivent vérifier décaissé ≤ approuvé ≤ engagé.`
        : 'Pour chaque bailleur, les montants doivent vérifier : décaissé ≤ approuvé ≤ engagé.');
    }
  }
  return [...new Set(out)];
}

// Première incohérence (saisie à l'écran, mises à jour, corrections) — message inchangé.
export function controlerFinancements(lignes: LigneFinancement[], pipeline?: string): string | null {
  return incoherencesFinancements(lignes, pipeline)[0] ?? null;
}

export function incoherencesLocalisations(loc: Localisations): string[] {
  if (loc.est_national) {
    return loc.provinces.length > 0 ? ['Un projet « National » ne se rattache à aucune province.'] : [];
  }
  if (loc.provinces.length === 0) return ['Indiquez au moins une province, ou cochez « National ».'];
  const out: string[] = [];
  const ids = new Set(loc.provinces.map((p) => p.localisation_id));
  if (ids.size !== loc.provinces.length) out.push('Une même province ne peut figurer qu’une fois.');
  const total = loc.provinces.reduce((t, p) => t + p.part_pct, 0);
  if (Math.abs(total - 100) > TOLERANCE_PCT) out.push(`Les parts des provinces doivent totaliser 100 % (actuellement ${arrondi(total)} %).`);
  return out;
}

export function controlerLocalisations(loc: Localisations): string | null {
  return incoherencesLocalisations(loc)[0] ?? null;
}

// Lignes résultant d'une proposition de mise à jour : le cumul décaissé de chaque bailleur
// est augmenté du décaissement de la période.
export function calculerLignes(propose: LigneFinancementMaj[], courant: LigneFinancement[]): LigneFinancement[] {
  return propose.map((l) => {
    const avant = courant.find((c) => c.bailleur_id === l.bailleur_id);
    return {
      bailleur_id: l.bailleur_id,
      principal: l.principal,
      montant_engage: l.montant_engage,
      montant_approuve: l.montant_approuve,
      montant_decaisse: arrondi(Number(avant?.montant_decaisse ?? 0) + (l.decaissement_periode ?? 0)),
    };
  });
}

const cleLigne = (l: LigneFinancement) =>
  `${l.bailleur_id}|${l.principal ? 1 : 0}|${Number(l.montant_engage)}|${Number(l.montant_approuve)}|${Number(l.montant_decaisse)}`;

export function financementsEgaux(a: LigneFinancement[], b: LigneFinancement[]): boolean {
  const x = a.map(cleLigne).sort();
  const y = b.map(cleLigne).sort();
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

export function localisationsEgales(a: Localisations, b: Localisations): boolean {
  if (a.est_national !== b.est_national) return false;
  const k = (l: Localisations) => l.provinces.map((p) => `${p.localisation_id}|${Number(p.part_pct)}`).sort().join(',');
  return k(a) === k(b);
}

// --- Lecture -----------------------------------------------------------------

export async function lireFinancements(db: Executeur, projetId: string): Promise<LigneFinancement[]> {
  const { rows } = await db.query(
    `SELECT bailleur_id, principal, montant_engage::float8 AS montant_engage,
            montant_approuve::float8 AS montant_approuve, montant_decaisse::float8 AS montant_decaisse
       FROM projet_financements WHERE projet_id = $1 ORDER BY principal DESC, bailleur_id`,
    [projetId],
  );
  return rows;
}

export async function lireLocalisations(db: Executeur, projetId: string): Promise<Localisations> {
  const p = await db.query(`SELECT est_national FROM projets WHERE id = $1`, [projetId]);
  const { rows } = await db.query(
    `SELECT localisation_id, part_pct::float8 AS part_pct
       FROM projet_localisations WHERE projet_id = $1 ORDER BY part_pct DESC, localisation_id`,
    [projetId],
  );
  return { est_national: Boolean(p.rows[0]?.est_national), provinces: rows };
}

// --- Écriture ----------------------------------------------------------------

// Remplace les lignes de financement et recalcule les totaux et le bailleur principal.
export async function ecrireFinancements(client: Executeur, projetId: string, lignes: LigneFinancement[]): Promise<void> {
  await client.query(`DELETE FROM projet_financements WHERE projet_id = $1`, [projetId]);
  for (const l of lignes) {
    await client.query(
      `INSERT INTO projet_financements (projet_id, bailleur_id, principal, montant_engage, montant_approuve, montant_decaisse)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [projetId, l.bailleur_id, l.principal, l.montant_engage, l.montant_approuve, l.montant_decaisse],
    );
  }
  await client.query(
    `UPDATE projets p SET
        montant_engage   = COALESCE(s.engage, 0),
        montant_approuve = COALESCE(s.approuve, 0),
        montant_decaisse = COALESCE(s.decaisse, 0),
        bailleur_id      = s.principal
       FROM (SELECT sum(montant_engage) AS engage, sum(montant_approuve) AS approuve,
                    sum(montant_decaisse) AS decaisse,
                    max(bailleur_id) FILTER (WHERE principal) AS principal
               FROM projet_financements WHERE projet_id = $1) s
      WHERE p.id = $1`,
    [projetId],
  );
}

// Remplace les provinces ; la province principale (plus forte part) est recalculée.
export async function ecrireLocalisations(client: Executeur, projetId: string, loc: Localisations): Promise<void> {
  await client.query(`DELETE FROM projet_localisations WHERE projet_id = $1`, [projetId]);
  for (const p of loc.est_national ? [] : loc.provinces) {
    await client.query(
      `INSERT INTO projet_localisations (projet_id, localisation_id, part_pct) VALUES ($1, $2, $3)`,
      [projetId, p.localisation_id, p.part_pct],
    );
  }
  await client.query(
    `UPDATE projets SET est_national = $2,
            localisation_id = (SELECT localisation_id FROM projet_localisations
                                WHERE projet_id = $1 ORDER BY part_pct DESC, localisation_id LIMIT 1)
      WHERE id = $1`,
    [projetId, loc.est_national],
  );
}

// --- Fragments SQL (alias de table « p » = projets) ---------------------------
// Lignes de financement du projet, avec le code du bailleur, en JSON.
export const SQL_FINANCEMENTS_JSON = `COALESCE((
  SELECT json_agg(json_build_object(
           'bailleur_id', f.bailleur_id, 'bailleur_code', fb.code, 'bailleur_nom', fb.nom, 'principal', f.principal,
           'montant_engage', f.montant_engage::float8, 'montant_approuve', f.montant_approuve::float8,
           'montant_decaisse', f.montant_decaisse::float8)
         ORDER BY f.principal DESC, fb.code)
    FROM projet_financements f JOIN bailleurs fb ON fb.id = f.bailleur_id
   WHERE f.projet_id = p.id), '[]'::json)`;
// Provinces et parts, plus le drapeau « National », en JSON.
export const SQL_LOCALISATIONS_JSON = `json_build_object(
  'est_national', p.est_national,
  'provinces', COALESCE((
    SELECT json_agg(json_build_object('localisation_id', pl.localisation_id, 'province', lo.province,
                                      'part_pct', pl.part_pct::float8)
                    ORDER BY pl.part_pct DESC, lo.province)
      FROM projet_localisations pl JOIN localisation lo ON lo.id = pl.localisation_id
     WHERE pl.projet_id = p.id), '[]'::json))`;
