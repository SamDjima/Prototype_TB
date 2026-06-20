import { api } from './client';

export interface ProjetListe {
  id: string;
  id_national: string | null;
  nom: string;
  pipeline: string;
  statut_projet: string;
  statut_registre: string;
  secteur: string;
  bailleur: string | null;
  province: string;
  montant_engage: string;
  montant_decaisse: string;
}

export interface Kpi {
  projets_actifs: number;
  projets_amont: number;
  projets_fvc: number;
  projets_redd: number;
  total_mobilise: string;
  total_approuve: string;
  total_decaisse: string;
}

export interface DonneesReference {
  secteurs: { id: number; code: string; nom: string; couleur: string }[];
  bailleurs: { id: number; code: string; nom: string }[];
  provinces: { id: number; province: string; code: string; chef_lieu: string }[];
  institutions: { id: string; nom: string; type: string }[];
}

export type ActionWorkflow = 'valider-tech' | 'valider-nat' | 'publier' | 'rejeter';

export interface NouveauProjet {
  nom: string;
  description?: string;
  pipeline: 'actif' | 'amont';
  statut_projet: string;
  type_action?: string | null;
  secteur_id: number;
  bailleur_id?: number | null;
  localisation_id: number;
  institution_id: string;
  est_fvc?: boolean;
  est_redd?: boolean;
  montant_engage?: number;
  montant_approuve?: number;
  montant_decaisse?: number;
  annee_declaration?: number;
}

export const projetsApi = {
  liste: () => api.get<{ projets: ProjetListe[]; count: number }>('/projets').then((r) => r.data),
  kpi: () => api.get<{ kpi: Kpi }>('/projets/kpi').then((r) => r.data.kpi),
  reference: () => api.get<DonneesReference>('/reference').then((r) => r.data),
  creer: (p: NouveauProjet) => api.post<{ projet: ProjetListe }>('/projets', p).then((r) => r.data.projet),
  transition: (id: string, action: ActionWorkflow, commentaire?: string) =>
    api
      .post<{ projet: { id: string; statut_registre: string; id_national: string | null } }>(
        `/projets/${id}/transition`,
        { action, commentaire },
      )
      .then((r) => r.data.projet),
};
