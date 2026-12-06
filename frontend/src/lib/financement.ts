// Cofinancement et provinces (lot B) : contrôles locaux et conversions, mêmes règles que le
// serveur (backend/src/financement.ts). Le contrôle réel reste côté serveur.
import type { LigneFinancement, Localisations } from '../api/projets';
import { t } from '../i18n';

export interface LigneSaisie {
  bailleur_id: number;
  principal: boolean;
  montant_engage: number;
  montant_approuve: number;
  // Déclaration : cumul décaissé ; mise à jour : décaissement de la période.
  montant_decaisse: number;
}


const arrondi = (x: number) => Math.round(x * 100) / 100;

// Contrôle local (mêmes règles que le serveur) ; null si correct.
export function erreurFinancements(lignes: LigneSaisie[], obligatoire: boolean, modeMaj = false, cumuls: Record<number, number> = {}): string | null {
  if (lignes.length === 0) return obligatoire ? t('Ajoutez au moins un bailleur.') : null;
  if (lignes.some((l) => !l.bailleur_id)) return t('Choisissez le bailleur de chaque ligne.');
  if (new Set(lignes.map((l) => l.bailleur_id)).size !== lignes.length) return t('Un même bailleur ne peut figurer qu’une fois.');
  if (lignes.filter((l) => l.principal).length !== 1) return t('Désignez un et un seul bailleur principal.');
  for (const l of lignes) {
    const decaisse = modeMaj ? (cumuls[l.bailleur_id] ?? 0) + l.montant_decaisse : l.montant_decaisse;
    if (!(decaisse <= l.montant_approuve && l.montant_approuve <= l.montant_engage)) {
      return t('Pour chaque bailleur : décaissé (cumul) ≤ approuvé ≤ engagé.');
    }
  }
  return null;
}

export function erreurLocalisations(loc: Localisations): string | null {
  if (loc.est_national) return null;
  if (loc.provinces.length === 0) return t('Indiquez au moins une province, ou cochez « National ».');
  if (loc.provinces.some((p) => !p.localisation_id)) return t('Choisissez chaque province.');
  if (new Set(loc.provinces.map((p) => p.localisation_id)).size !== loc.provinces.length) return t('Une même province ne peut figurer qu’une fois.');
  const total = loc.provinces.reduce((s, p) => s + p.part_pct, 0);
  if (Math.abs(total - 100) > 0.01) return t('Les parts doivent totaliser 100 % (actuellement {v1} %).', { v1: Math.round(total * 100) / 100 });
  return null;
}


// Lignes saisies (déclaration) → lignes envoyées à l'API.
export const versLignesApi = (lignes: LigneSaisie[]): LigneFinancement[] =>
  lignes.map((l) => ({ bailleur_id: l.bailleur_id, principal: l.principal, montant_engage: l.montant_engage,
    montant_approuve: l.montant_approuve, montant_decaisse: l.montant_decaisse }));

// Lignes validées d'un projet → lignes de mise à jour (décaissement de la période à 0).
export const versLignesMaj = (lignes: LigneFinancement[]): LigneSaisie[] =>
  lignes.map((l) => ({ bailleur_id: l.bailleur_id, principal: l.principal, montant_engage: Number(l.montant_engage),
    montant_approuve: Number(l.montant_approuve), montant_decaisse: 0 }));

// Cumul décaissé actuel par bailleur.
export const cumulsParBailleur = (lignes: LigneFinancement[]): Record<number, number> =>
  Object.fromEntries(lignes.map((l) => [l.bailleur_id, arrondi(Number(l.montant_decaisse))]));

// Un bailleur soumis à NNO (liste paramétrable du référentiel, lot C) figure-t-il parmi les bailleurs ?
export const contientBailleurNno = (ids: number[], bailleurs: { id: number; nno_requise?: boolean }[]): boolean =>
  ids.some((id) => bailleurs.find((b) => b.id === id)?.nno_requise === true);
