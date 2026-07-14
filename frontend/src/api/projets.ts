import { api } from './client';

export interface ProjetListe {
  id: string;
  code_projet: string;
  nom: string;
  pipeline: string;
  statut_projet: string;
  statut_registre: string;
  type_action: string | null;
  annee_declaration: number | null;
  secteur: string;
  bailleur: string | null;
  province: string;
  montant_engage: string;
  montant_approuve: string;
  montant_decaisse: string;
  partenaire_execution: string | null;
  programme: string | null;
  code_partenaire: string | null;
  nno_requise: boolean;
  nno_validee: boolean;
  date_debut: string | null;
  date_fin_prevue: string | null;
  prolonge: boolean;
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
  bailleurs: { id: number; code: string; nom: string; type: string }[];
  provinces: { id: number; province: string; code: string; chef_lieu: string }[];
  programmes: { id: number; code: string | null; nom: string }[];
  partenaires: { id: number; code: string | null; nom: string; type: string | null }[];
  institutions: {
    id: string;
    nom: string;
    type: string;
    categorie: string | null;
    statut_membre_agadev: boolean;
    statut_accreditee: boolean;
  }[];
}

export interface Graphiques {
  parSecteur: { nom: string; couleur: string; nb: string; engage: string; decaisse: string }[];
  parBailleur: {
    bailleur_code: string;
    bailleur_nom: string;
    nb_projets: number;
    total_engage: string;
    total_decaisse: string;
  }[];
  parTypeAction: { type_action: string; nb: string }[];
  parProvince: { province: string; couleur: string; nb: string }[];
  parAnnee: { annee: number; engage: string; decaisse: string }[];
}

export type ActionWorkflow = 'valider-tech' | 'valider-nat' | 'publier' | 'rejeter';

// Fiche projet détaillée (§P1).
export interface ProjetDetail {
  id: string;
  code_projet: string;
  nom: string;
  description: string | null;
  pipeline: string;
  statut_projet: string;
  statut_registre: string;
  type_action: string | null;
  secteur_nom: string;
  bailleur_code: string | null;
  bailleur_nom: string | null;
  province: string;
  chef_lieu: string;
  institution_nom: string;
  // Compte référent rattaché (via referent_id) — affiché à titre indicatif.
  referent_compte_prenom: string | null;
  referent_compte_nom: string | null;
  // Bloc « Référent projet » saisi à la déclaration (contact libre) + bénéficiaire.
  referent_nom: string | null;
  referent_tel: string | null;
  referent_email: string | null;
  beneficiaire: string | null;
  est_fvc: boolean;
  est_redd: boolean;
  nno_requise: boolean;
  nno_validee: boolean;
  programme: string | null;
  code_partenaire: string | null;
  partenaire_execution: string | null;
  montant_engage: string;
  montant_approuve: string;
  montant_decaisse: string;
  date_debut: string | null;
  date_fin_prevue: string | null;
  annee_declaration: number | null;
  resultats_attendus: string | null;
  recommandations: string | null;
  sources_biblio: string | null;
  prolonge: boolean;
}
export interface SuiviHisto {
  id: string;
  annee: number;
  trimestre: string;
  statut: string;
  decaissement_periode: string;
  decaissement_cumule: string;
  avancement_pct: string;
  co2_evite_tco2: string | null;
  beneficiaires_directs: number | null;
}

// Jeu de données complet (scopé RBAC) pour le calcul réactif des KPIs/graphiques (briefing §6).
export interface DatasetProjet {
  id: string;
  code_projet: string;
  nom: string;
  pipeline: string;
  statut_registre: string;
  statut_projet: string;
  type_action: string | null;
  secteur_id: number;
  bailleur_id: number | null;
  localisation_id: number;
  annee_declaration: number | null;
  montant_engage: string;
  montant_approuve: string;
  montant_decaisse: string;
  est_fvc: boolean;
  est_redd: boolean;
  referent_id: string | null;
  institution_id: string;
  secteur: string;
  secteur_couleur: string;
  bailleur: string | null;
  province: string;
  date_fin_prevue: string | null;
  prolonge: boolean;
}
export interface DatasetSuivi {
  projet_id: string;
  annee: number;
  trimestre: string;
  statut: string;
  decaissement_periode: string;
  decaissement_cumule: string;
  avancement_pct: string;
  co2_evite_tco2: string | null;
  superficie_ha: string | null;
  beneficiaires_directs: number | null;
}
export interface Dataset {
  projets: DatasetProjet[];
  suivis: DatasetSuivi[];
}

export interface NouveauProjet {
  code_projet: string; // saisi à la création, unique
  nom: string;
  description?: string;
  pipeline: 'actif_finance' | 'amont_non_finance';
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
  beneficiaire?: string;
  programme?: string;
  code_partenaire: string; // obligatoire (Mod 8)
  partenaire_execution?: string;
  // Calendrier (BLOC 1) — obligatoires côté wizard.
  date_debut?: string;
  date_fin_prevue?: string;
  // Résultats & documentation (BLOC 1) — resultats_attendus obligatoire, les 2 autres facultatifs.
  resultats_attendus?: string;
  recommandations?: string;
  sources_biblio?: string;
  // Bloc « Référent projet » (Mod 7)
  referent_nom?: string;
  referent_tel?: string;
  referent_email?: string;
}

export const projetsApi = {
  liste: () => api.get<{ projets: ProjetListe[]; count: number }>('/projets').then((r) => r.data),
  kpi: () => api.get<{ kpi: Kpi }>('/projets/kpi').then((r) => r.data.kpi),
  graphiques: () => api.get<Graphiques>('/projets/graphiques').then((r) => r.data),
  dataset: () => api.get<Dataset>('/projets/dataset').then((r) => r.data),
  fiche: (id: string) =>
    api.get<{ projet: ProjetDetail; suivis: SuiviHisto[] }>(`/projets/${id}`).then((r) => r.data),
  reference: () => api.get<DonneesReference>('/reference').then((r) => r.data),
  creer: (p: NouveauProjet) => api.post<{ projet: ProjetListe }>('/projets', p).then((r) => r.data.projet),
  // Mise à jour opérationnelle des dates (hors workflow) — BLOC 4.
  majDates: (id: string, dates: { date_debut?: string | null; date_fin_prevue?: string | null }) =>
    api
      .patch<{ projet: { id: string; date_debut: string | null; date_fin_prevue: string | null } }>(
        `/projets/${id}/dates`,
        dates,
      )
      .then((r) => r.data.projet),
  transition: (id: string, action: ActionWorkflow, commentaire?: string) =>
    api
      .post<{ projet: { id: string; statut_registre: string; code_projet: string } }>(
        `/projets/${id}/transition`,
        { action, commentaire },
      )
      .then((r) => r.data.projet),
};
