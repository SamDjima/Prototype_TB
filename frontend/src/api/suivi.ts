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
  code_projet: string;
  co2_evite_tco2: string | null;
  superficie_ha: string | null;
  beneficiaires_directs: number | null;
}

export interface ProjetSuivable {
  id: string;
  nom: string;
  code_projet: string;
  montant_approuve: string;
  montant_decaisse: string;
  date_debut: string | null;
  date_fin_prevue: string | null;
}

// Détail complet d'un rapport (GET /suivi/:id) + historique des statuts.
export interface RapportDetail {
  id: string;
  annee: number;
  trimestre: string;
  statut: string;
  projet_nom: string;
  code_projet: string;
  decaissement_periode: string;
  decaissement_cumule: string;
  avancement_pct: string;
  difficultes: string | null;
  commentaire_retour: string | null;
  date_soumission: string | null;
  date_validation_pf: string | null;
  date_validation_dso: string | null;
  date_archivage: string | null;
  co2_evite_tco2: string | null;
  superficie_ha: string | null;
  beneficiaires_directs: number | null;
  beneficiaires_femmes: number | null;
  saisi_par_prenom: string | null;
  saisi_par_nom: string | null;
  valide_par_prenom: string | null;
  valide_par_nom: string | null;
}
export interface HistoStatut {
  action: string;
  ancien_statut: string | null;
  nouveau_statut: string | null;
  details: Record<string, unknown> | null;
  cree_le: string;
  prenom: string | null;
  nom: string | null;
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
  detail: (id: string) =>
    api.get<{ rapport: RapportDetail; historique: HistoStatut[] }>(`/suivi/${id}`).then((r) => r.data),
  suivables: () =>
    api.get<{ projets: ProjetSuivable[] }>('/suivi/projets-suivables').then((r) => r.data.projets),
  creer: (s: NouveauSuivi) => api.post<{ suivi: { id: string } }>('/suivi', s).then((r) => r.data.suivi),
  transition: (id: string, action: ActionSuivi, commentaire?: string) =>
    api
      .post<{ suivi: { id: string; statut: string } }>(`/suivi/${id}/transition`, { action, commentaire })
      .then((r) => r.data.suivi),
};
