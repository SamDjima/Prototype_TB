import { api } from './client';

export interface SuiviRapport {
  id: string;
  annee: number;
  trimestre: string;
  statut: string;
  decaissement_periode: string;
  decaissement_cumule: string;
  avancement_pct: string;
  difficultes: string | null;
  projet_id: string;
  projet_nom: string;
  id_national: string | null;
  co2_evite_tco2: string | null;
  superficie_ha: string | null;
  beneficiaires_directs: number | null;
}

export interface ProjetSuivable {
  id: string;
  nom: string;
  id_national: string | null;
  montant_approuve: string;
  montant_decaisse: string;
}

export type ActionSuivi = 'soumettre' | 'valider-pf' | 'valider-dso' | 'rejeter' | 'archiver';

export interface NouveauSuivi {
  projet_id: string;
  annee: number;
  trimestre: 'T1' | 'T2' | 'T3' | 'T4';
  decaissement_periode: number;
  avancement_pct: number;
  difficultes?: string;
  co2_evite_tco2?: number;
  superficie_ha?: number;
  beneficiaires_directs?: number;
  beneficiaires_femmes?: number;
}

export const suiviApi = {
  liste: () => api.get<{ suivis: SuiviRapport[]; count: number }>('/suivi').then((r) => r.data),
  suivables: () =>
    api.get<{ projets: ProjetSuivable[] }>('/suivi/projets-suivables').then((r) => r.data.projets),
  creer: (s: NouveauSuivi) => api.post<{ suivi: { id: string } }>('/suivi', s).then((r) => r.data.suivi),
  transition: (id: string, action: ActionSuivi, commentaire?: string) =>
    api
      .post<{ suivi: { id: string; statut: string } }>(`/suivi/${id}/transition`, { action, commentaire })
      .then((r) => r.data.suivi),
};
