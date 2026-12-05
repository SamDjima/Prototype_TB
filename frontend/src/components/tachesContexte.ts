// Contexte partagé de la file « À traiter » (fournisseur : components/Taches.tsx).
import { createContext, useContext } from 'react';
import type { NomIcone } from './Icones';

export type Ton = 'critique' | 'attention' | 'info';

export interface ElementTache { id: string; code: string; nom: string; lien: string; meta?: string; alerte?: boolean }
export interface Tache {
  cle: string;
  ton: Ton;
  icone: NomIcone;
  nombre: number;
  titre: string;
  sousTitre: string;
  action: string;
  lien: string;
  elements: ElementTache[];
}

export interface CtxTaches {
  taches: Tache[];
  total: number;
  critiques: number;
  ouvert: boolean;
  ouvrir: (cle?: string) => void;
  fermer: () => void;
}
export const CtxTachesContexte = createContext<CtxTaches | null>(null);

export function useTaches(): CtxTaches {
  const c = useContext(CtxTachesContexte);
  if (!c) throw new Error('useTaches doit être utilisé dans TachesProvider');
  return c;
}
