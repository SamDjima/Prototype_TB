// Contexte partagé des toasts et de la modale de confirmation (fournisseur : components/Toast.tsx).
import { createContext, useContext } from 'react';

export type ToastType = 'succes' | 'erreur' | 'info';
export interface ToastItem { id: number; type: ToastType; message: string; }

export interface ConfirmOptions {
  titre?: string;
  message: string;
  labelConfirmer?: string;
  danger?: boolean;
  champMotif?: boolean;      // affiche un champ « motif » obligatoire
  motifLabel?: string;
}
export interface ConfirmResultat { ok: boolean; motif?: string; }
export interface ConfirmState extends ConfirmOptions { resolve: (r: ConfirmResultat) => void; }

export interface ToastApi {
  succes: (message: string) => void;
  erreur: (message: string) => void;
  info: (message: string) => void;
  confirmer: (opts: ConfirmOptions) => Promise<ConfirmResultat>;
}

export const Ctx = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const api = useContext(Ctx);
  if (!api) throw new Error('useToast doit être utilisé dans <ToastProvider>.');
  return api;
}
