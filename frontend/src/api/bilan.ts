// Bilan semestriel (lot E, L13) : GET /api/bilan — Admin, DG, DSO (bilan:read : toutes
// entités ou une entité au choix) ; membres d'entité (bilan:read:own : leur entité).
import { api } from './client';

export interface SemestreBilan { annee: number; semestre: 1 | 2; libelle: string; date_arrete: string }
export interface AgregatBilan {
  cle: string; nb: number; engage: number; approuve: number; decaisse: number;
  decaisse_precedent: number | null; evolution_decaisse: number | null;
}
export interface IndicateurBilan { indicateur: string; valeur: number | null; precedent: number | null; evolution: number | null }
export interface ProjetBilan {
  id: string; code_projet: string; nom: string; entite: string; secteur: string;
  statut_projet: string; pipeline: string; bailleurs: string; provinces: string;
  engage: number; approuve: number; decaisse: number; decaisse_precedent: number | null; evolution_decaisse: number | null;
  avancement: number; avancement_precedent: number | null;
  etat: 'a_jour' | 'a_actualiser' | 'dormant'; etat_precedent: string | null; nb_maj_validees: number; corrige: boolean;
}
export interface EntiteBilan { id: string; nom: string }
export interface Bilan {
  semestre: SemestreBilan;
  precedent: SemestreBilan | null;
  disponibles: { annee: number; semestre: 1 | 2 }[];
  entite: EntiteBilan | null;          // entité du bilan (null = toutes)
  entites: EntiteBilan[] | null;       // choix proposés (lecture globale seulement)
  synthese: IndicateurBilan[];
  par_secteur: AgregatBilan[];
  par_province: AgregatBilan[];
  par_bailleur: AgregatBilan[];
  projets: ProjetBilan[];
}

export const bilanApi = {
  lire: (annee?: number, semestre?: number, entite?: string) =>
    api.get<Bilan>('/bilan', {
      params: { ...(annee && semestre ? { annee, semestre } : {}), ...(entite ? { entite } : {}) },
    }).then((r) => r.data),
};
