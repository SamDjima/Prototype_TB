// =============================================================================
// Devise d'AFFICHAGE (lot B — Feuille de route BIS).
//  • Les montants sont saisis et stockés en USD ; la conversion n'est qu'un affichage.
//  • Taux : XAF pour une unité (table taux_change, servie par /api/reference) ;
//    EUR/XAF est la parité fixe 655,957 ; USD/XAF est saisi et daté par le DSO.
//  • Choix mémorisé dans le navigateur (localStorage) ; jamais « FCFA » : code ISO XAF.
// =============================================================================
import { useSyncExternalStore } from 'react';
import type { TauxChange } from '../api/projets';

export type Devise = 'XAF' | 'USD' | 'EUR';
export const DEVISES: Devise[] = ['XAF', 'USD', 'EUR'];
const CLE = 'agadev.devise';

const lu = typeof localStorage !== 'undefined' ? localStorage.getItem(CLE) : null;
let devise: Devise = DEVISES.includes(lu as Devise) ? (lu as Devise) : 'USD';
let taux: TauxChange[] = [];
let version = 0;
const abonnes = new Set<() => void>();
const notifier = () => { version++; abonnes.forEach((f) => f()); };

export function definirDevise(d: Devise) {
  devise = d;
  try { localStorage.setItem(CLE, d); } catch { /* stockage indisponible : choix non mémorisé */ }
  notifier();
}
export function definirTaux(t: TauxChange[]) {
  taux = t;
  notifier();
}

const tauxDe = (d: 'USD' | 'EUR') => taux.find((t) => t.devise === d);

// Devise effective : sans taux USD connu, l'affichage reste en USD (aucune conversion inventée).
export function deviseEffective(): Devise {
  if (devise === 'USD') return 'USD';
  if (!tauxDe('USD') || (devise === 'EUR' && !tauxDe('EUR'))) return 'USD';
  return devise;
}

// Convertit un montant USD dans la devise d'affichage.
export function convertir(usd: number): number {
  const d = deviseEffective();
  const usdXaf = tauxDe('USD')?.xaf_par_unite ?? 0;
  if (d === 'XAF') return usd * usdXaf;
  if (d === 'EUR') return (usd * usdXaf) / (tauxDe('EUR')?.xaf_par_unite ?? 1);
  return usd;
}

// Taux appliqué, pour information (« 1 USD = 600 XAF au 01/01/2026 »).
export function tauxApplique(): TauxChange | null {
  return deviseEffective() === 'USD' ? null : tauxDe('USD') ?? null;
}
export const tousLesTaux = () => taux;

// Abonnement React : un composant qui l'appelle se ré-affiche au changement de devise ou de taux.
export function useDevise(): Devise {
  useSyncExternalStore((f) => { abonnes.add(f); return () => abonnes.delete(f); }, () => version);
  return devise;
}
