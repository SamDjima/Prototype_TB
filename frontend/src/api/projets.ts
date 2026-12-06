import { api } from './client';

// --- Cofinancement et provinces (lot B) ---------------------------------------
// Une ligne par bailleur (USD), un seul principal ; les totaux du projet en sont la somme.
export interface LigneFinancement {
  bailleur_id: number;
  bailleur_code?: string;
  bailleur_nom?: string;
  principal: boolean;
  montant_engage: number;
  montant_approuve: number;
  montant_decaisse: number;
}
// Provinces couvertes et part (%) de chacune (total 100 %), ou projet « National ».
export interface ProvincePart {
  localisation_id: number;
  province?: string;
  part_pct: number;
}
export interface Localisations {
  est_national: boolean;
  provinces: ProvincePart[];
}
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
  province: string | null;
  est_national: boolean;
  financements: LigneFinancement[];
  localisations: Localisations;
  montant_engage: string;
  montant_approuve: string;
  montant_decaisse: string;
  partenaire_execution: string | null;
  programme: string | null;
  code_partenaire: string | null;
  nno_requise: boolean;
  nno_validee: boolean;
  nno_fournie: boolean;
  date_debut: string | null;
  date_fin_prevue: string | null;
  prolonge: boolean;
  // Circuit et suivi (BIS)
  soumis: boolean;
  sans_validation_entite: boolean;
  institution_id: string;
  institution_nom: string;
  est_gcf: boolean;
  est_redd: boolean;
  avancement_pct: string;
  cree_par?: string | null;
  etat_suivi: 'a_jour' | 'a_actualiser' | 'dormant' | null;
}

export interface Kpi {
  projets_actifs: number;
  projets_amont: number;
  projets_gcf: number;
  projets_redd: number;
  total_mobilise: string;
  total_approuve: string;
  total_decaisse: string;
}

export interface DonneesReference {
  secteurs: { id: number; code: string; nom: string; couleur: string }[];
  bailleurs: { id: number; code: string; nom: string; type: string; nno_requise: boolean }[];
  provinces: { id: number; province: string; code: string; chef_lieu: string }[];
  programmes: { id: number; code: string | null; nom: string }[];
  partenaires: { id: number; code: string | null; nom: string; type: string | null }[];
  institutions: {
    id: string;
    nom: string;
    type: string;
    categorie: string | null;
    ministere_tutelle: string | null;
    logo_url?: string | null;
    statut_membre_and: boolean;
    statut_accreditee: boolean;
  }[];
}

export type ActionWorkflow = 'soumettre' | 'valider-tech' | 'valider-nat' | 'publier' | 'rejeter';

// Fiche projet détaillée (§P1).
// Origine de la NNO d'un projet : circuit (signature du DG) ou dépôt direct du DSO.
export type OrigineNno = 'circuit' | 'anterieure' | 'meme_perimetre';
export interface DepotNno {
  origine: 'anterieure' | 'meme_perimetre';
  motif: string;
  fichier: File | null;
  date_nno?: string;
  reference?: string;
  projet_source_id?: string;
}
export interface SourceNno { id: string; code_projet: string; nom: string; date_nno: string | null; institution: string }

export interface ProjetDetail {
  id: string;
  code_projet: string;
  nom: string;
  secteur_id: number;
  description: string | null;
  pipeline: string;
  statut_projet: string;
  statut_registre: string;
  type_action: string | null;
  secteur_nom: string;
  bailleur_code: string | null;
  bailleur_nom: string | null;
  province: string | null;
  est_national: boolean;
  financements: LigneFinancement[];
  localisations: Localisations;
  chef_lieu: string;
  institution_nom: string;
  institution_id: string;
  // Circuit (§6) — masqué pour Bailleur / Consultation.
  soumis: boolean;
  sans_validation_entite: boolean;
  cree_par?: string | null;
  auteur_nom?: string | null;
  auteur_email?: string | null;
  auteur_tel?: string | null;
  auteur_fonction?: string | null;
  validateur_designe_nom: string | null;
  valide_entite_nom: string | null;
  valide_nat_nom: string | null;
  rejete_nom?: string | null;
  motif_rejet?: string | null;
  date_publication?: string | null;
  etat_suivi: 'a_jour' | 'a_actualiser' | 'dormant' | null;
  // NNO : nno_fournie visible de tous ; fichier et dates réservés à l'entité et au DSO.
  nno_fournie: boolean;
  nno_origine?: OrigineNno | null;
  nno_reference?: string | null;
  nno_source_code?: string | null;
  date_nno?: string | null;
  // Valeurs validées courantes (MRV)
  avancement_pct: string | null;
  co2_evite_tco2: string | null;
  superficie_ha: string | null;
  beneficiaires_directs: number | null;
  beneficiaires_femmes: number | null;
  // Bloc « Référent projet » saisi à la déclaration (contact libre) + bénéficiaire.
  referent_nom: string | null;
  referent_tel: string | null;
  referent_email: string | null;
  beneficiaire: string | null;
  est_gcf: boolean;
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
// Mise à jour listée sur la fiche projet.
export interface MajProjet {
  id: string;
  date_effet: string;
  annee: number;
  semestre: number;
  type: 'libre' | 'soumise';
  statut: string;
  sans_validation_entite: boolean;
  narration_avancement: string | null;
  date_validation_dso: string | null;
  date_application: string | null;
  auteur_nom: string | null;
}
// Instantané semestriel figé (§7.4).
export interface InstantaneProjet {
  id: string;
  annee: number;
  semestre: number;
  date_arrete: string;
  etat: 'a_jour' | 'a_actualiser' | 'dormant';
  nb_maj_validees: number;
  montant_approuve: string;
  montant_decaisse: string;
  avancement_pct: string;
  co2_evite_tco2: string;
  beneficiaires_directs: number;
  corrige: boolean;
}

// Jeu de données du tableau de bord (périmètre RBAC). Les KPI ne comptent que les projets actifs.
export type EtatSuivi = 'a_jour' | 'a_actualiser' | 'dormant';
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
  localisation_id: number | null;
  institution_id: string;
  annee_declaration: number | null;
  est_national: boolean;
  financements: LigneFinancement[];
  localisations: Localisations;
  montant_engage: string;
  montant_approuve: string;
  montant_decaisse: string;
  avancement_pct: string;
  co2_evite_tco2: string;
  superficie_ha: string;
  beneficiaires_directs: number;
  beneficiaires_femmes: number;
  est_gcf: boolean;
  est_redd: boolean;
  nno_requise: boolean;
  nno_validee: boolean;
  nno_fournie: boolean;
  soumis: boolean;
  date_publication: string | null;
  date_fin_prevue: string | null;
  prolonge: boolean;
  secteur: string;
  secteur_couleur: string;
  bailleur: string | null;
  province: string | null;
  etat_suivi: EtatSuivi | null;
}
// Mise à jour validée (actualisation), rattachée au semestre de sa validation DSO.
export interface DatasetActualisation {
  projet_id: string;
  id: string;
  date_validation: string;
  annee: number;
  semestre: number;
}
export interface DatasetInstantane {
  projet_id: string;
  annee: number;
  semestre: number;
  etat: EtatSuivi;
  nb_maj_validees: number;
  montant_engage: string;
  montant_approuve: string;
  montant_decaisse: string;
  avancement_pct: string;
  co2_evite_tco2: string;
  superficie_ha: string;
  beneficiaires_directs: number;
  financements: LigneFinancement[];
  localisations: ProvincePart[];
  est_national: boolean;
}
export interface Dataset {
  projets: DatasetProjet[];
  actualisations: DatasetActualisation[];
  instantanes: DatasetInstantane[];
  entites: { candidates: number; accreditees: number };
}

export interface NouveauProjet {
  code_projet: string; // saisi à la création, unique
  nom: string;
  description?: string;
  pipeline: 'actif_finance' | 'amont_non_finance';
  statut_projet: string;
  type_action?: string | null;
  secteur_id: number;
  institution_id?: string; // ignoré : le serveur impose l'entité du déclarant
  financements: LigneFinancement[];
  localisations: Localisations;
  est_gcf?: boolean;
  est_redd?: boolean;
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
  validateur_designe_id?: string | null;
}

export interface KpiNno {
  nno_delivrees: number;
  nno_en_attente: number;
  nno_sans_demande: number;
  demandes_a_instruire: number;
  demandes_complement: number;
  demandes_a_signer: number;     // lettres à la signature du DG
  demandes_signees: number;      // signées, à intégrer par le DSO
  demandes_en_retard: number;
  delai_moyen_instruction_jours: number | null;
}

export const projetsApi = {
  liste: () => api.get<{ projets: ProjetListe[]; count: number }>('/projets').then((r) => r.data),
  kpi: () => api.get<{ kpi: Kpi }>('/projets/kpi').then((r) => r.data.kpi),
  // Indicateurs NNO (lecture globale) : délivrées, en attente, demandes à instruire / en retard.
  kpiNno: () => api.get<{ nno: KpiNno }>('/projets/kpi').then((r) => r.data.nno),
  dataset: () => api.get<Dataset>('/projets/dataset').then((r) => r.data),
  aTraiter: () =>
    api.get<{ projets: (ProjetListe & { motif_rejet: string | null })[] }>('/projets/a-traiter').then((r) => r.data.projets),
  fiche: (id: string) =>
    api
      .get<{ projet: ProjetDetail; mises_a_jour: MajProjet[]; instantanes: InstantaneProjet[]; membre_entite: boolean }>(`/projets/${id}`)
      .then((r) => r.data),
  reference: () => api.get<DonneesReference>('/reference').then((r) => r.data),
  creer: (p: NouveauProjet) =>
    api.post<{ projet: ProjetListe & { nno_requise: boolean } }>('/projets', p).then((r) => r.data.projet),
  // Modification d'un brouillon non soumis par son auteur (y compris après un rejet).
  modifierBrouillon: (id: string, p: Partial<NouveauProjet>) =>
    api.put<{ projet: { id: string } }>(`/projets/${id}/brouillon`, p).then((r) => r.data.projet),
  // NNO : dépôt direct par le DSO d'une NNO déjà obtenue (lettre antérieure ou projet du
  // même périmètre), avec motif ; PDF jamais public.
  deposerNno: (id: string, d: DepotNno) => {
    const fd = new FormData();
    fd.append('origine', d.origine);
    fd.append('motif', d.motif);
    if (d.date_nno) fd.append('date_nno', d.date_nno);
    if (d.reference) fd.append('reference', d.reference);
    if (d.projet_source_id) fd.append('projet_source_id', d.projet_source_id);
    if (d.fichier) fd.append('nno', d.fichier);
    return api.post<{ nno_fichier: string }>(`/projets/${id}/nno`, fd).then((r) => r.data);
  },
  sourcesNno: () => api.get<{ projets: SourceNno[] }>('/projets/nno-sources').then((r) => r.data.projets),
  supprimerNno: (id: string) => api.delete(`/projets/${id}/nno`).then((r) => r.data),
  telechargerNno: async (id: string, nomFichier: string) => {
    const r = await api.get<Blob>(`/projets/${id}/nno`, { responseType: 'blob' });
    const url = URL.createObjectURL(r.data);
    const a = document.createElement('a');
    a.href = url;
    a.download = nomFichier;
    a.click();
    URL.revokeObjectURL(url);
  },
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
      .post<{ projet: { id: string; statut_registre: string; code_projet: string }; information?: string }>(
        `/projets/${id}/transition`,
        { action, motif: commentaire },
      )
      .then((r) => r.data),
};
