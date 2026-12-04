import { api } from './client';
import type { LigneFinancement, Localisations } from './projets';

// Mises à jour datées d'un projet (Feuille de route BIS §7). Remplace le suivi trimestriel.

export type StatutMaj = 'brouillon' | 'publiee' | 'en_attente_entite' | 'en_attente_dso' | 'validee' | 'rejetee';
export type ActionMaj = 'soumettre' | 'valider-entite' | 'valider-dso' | 'rejeter';

// Champs libres : publiés immédiatement (aucune validation).
export const CHAMPS_LIBRES = [
  'date_debut', 'date_fin_prevue', 'avancement_pct',
  'nom', 'description', 'beneficiaire', 'referent_nom', 'referent_tel', 'referent_email',
  'partenaire_execution', 'programme', 'resultats_attendus', 'recommandations', 'sources_biblio',
] as const;
// Champs soumis à validation (entité puis DSO) : alimentent les KPI ou une obligation.
// financements : liste complète des bailleurs (décaissement de la période par ligne) ;
// localisations : provinces et parts (%), ou « National » (lot B).
export const CHAMPS_VALIDES = [
  'financements', 'localisations',
  'statut_projet', 'pipeline', 'est_fvc', 'est_redd', 'secteur_id', 'type_action',
] as const;
export const CHAMPS_MRV = ['co2_evite_tco2', 'superficie_ha', 'beneficiaires_directs', 'beneficiaires_femmes'] as const;

export type ChampMaj = (typeof CHAMPS_LIBRES)[number] | (typeof CHAMPS_VALIDES)[number];
export type ChampMrv = (typeof CHAMPS_MRV)[number];
// Ligne de financement proposée en mise à jour : décaissement de la PÉRIODE.
export interface LigneFinancementMaj {
  bailleur_id: number;
  principal: boolean;
  montant_engage: number;
  montant_approuve: number;
  decaissement_periode: number;
}
type ChampScalaire = Exclude<ChampMaj, 'financements' | 'localisations'>;
export type Valeurs = Partial<Record<ChampScalaire, string | number | boolean | null>> & {
  financements?: LigneFinancementMaj[];
  localisations?: Localisations;
};
export type Mrv = Partial<Record<ChampMrv, number | null>>;

export const LIBELLES_CHAMPS: Record<string, string> = {
  date_debut: 'Date de début',
  date_fin_prevue: 'Date de fin prévisionnelle',
  avancement_pct: 'Avancement (%)',
  nom: 'Intitulé du projet',
  description: 'Description',
  beneficiaire: 'Bénéficiaire',
  referent_nom: 'Référent — nom',
  referent_tel: 'Référent — téléphone',
  referent_email: 'Référent — e-mail',
  partenaire_execution: "Partenaire d'exécution",
  programme: 'Programme',
  resultats_attendus: 'Résultats attendus',
  recommandations: 'Recommandations',
  sources_biblio: 'Sources',
  montant_engage: 'Montant engagé (USD)',
  montant_approuve: 'Montant approuvé (USD)',
  montant_decaisse: 'Cumul décaissé (USD)',
  decaissement_periode: 'Décaissement de la période (USD)',
  financements: 'Financement par bailleur (USD)',
  localisations: 'Provinces',
  statut_projet: 'Statut du projet',
  pipeline: 'Pipeline',
  bailleur_id: 'Bailleur',
  est_fvc: 'Projet FVC',
  est_redd: 'Projet REDD+',
  secteur_id: 'Secteur',
  localisation_id: 'Province',
  type_action: "Type d'action",
  co2_evite_tco2: 'CO₂ évité (tCO₂e)',
  superficie_ha: 'Superficie (ha)',
  beneficiaires_directs: 'Bénéficiaires directs',
  beneficiaires_femmes: 'dont femmes',
};

export interface MajListe {
  id: string;
  projet_id: string;
  code_projet: string;
  projet_nom: string;
  institution_id: string;
  date_effet: string;
  annee: number;
  semestre: number;
  type: 'libre' | 'soumise';
  statut: StatutMaj;
  sans_validation_entite: boolean;
  auteur_id: string | null;
  auteur_nom: string | null;
  date_soumission: string | null;
  date_validation_dso: string | null;
  motif_rejet: string | null;
  valeurs_proposees: Valeurs;
  a_mrv: boolean;
}

// Projet actif de mon entité, avec ses valeurs validées courantes.
export interface ProjetSuivable extends Record<string, unknown> {
  id: string;
  nom: string;
  code_projet: string;
  bailleur_code: string | null;
  nno_requise: boolean;
  nno_validee: boolean;
  pipeline: string;
  financements: LigneFinancement[];
  localisations: Localisations;
}

export interface MajDetail extends Record<string, unknown> {
  id: string;
  projet_id: string;
  code_projet: string;
  projet_nom: string;
  institution_nom: string;
  date_effet: string;
  annee: number;
  semestre: number;
  type: 'libre' | 'soumise';
  statut: StatutMaj;
  sans_validation_entite: boolean;
  valeurs_proposees: Valeurs;
  valeurs_avant: Record<string, unknown> | null;
  narration_avancement: string | null;
  narration_difficultes: string | null;
  narration_mesures: string | null;
  auteur_id: string | null;
  auteur_nom: string | null;
  valide_entite_nom: string | null;
  valide_dso_nom: string | null;
  rejete_nom: string | null;
  date_soumission: string | null;
  date_validation_entite: string | null;
  date_validation_dso: string | null;
  date_application: string | null;
  date_rejet: string | null;
  motif_rejet: string | null;
  mrv_verifie: boolean | null;
}

export interface EntreeHistorique {
  action: string;
  ancien_statut: string | null;
  nouveau_statut: string | null;
  details: Record<string, unknown> | null;
  cree_le: string;
  prenom: string | null;
  nom: string | null;
}

export interface NouvelleMaj {
  date_effet: string;
  valeurs: Valeurs;
  mrv?: Mrv | null;
  narration_avancement?: string | null;
  narration_difficultes?: string | null;
  narration_mesures?: string | null;
}

export const suiviApi = {
  liste: (params: { statut?: string; projet_id?: string } = {}) =>
    api.get<{ mises_a_jour: MajListe[] }>('/suivi', { params }).then((r) => r.data.mises_a_jour),
  aTraiter: () => api.get<{ mises_a_jour: MajListe[] }>('/suivi/a-traiter').then((r) => r.data.mises_a_jour),
  projetsSuivables: () =>
    api.get<{ projets: ProjetSuivable[] }>('/suivi/projets-suivables').then((r) => r.data.projets),
  detail: (id: string) =>
    api
      .get<{ mise_a_jour: MajDetail; valeurs_actuelles: Record<string, unknown>; historique: EntreeHistorique[]; membre_entite: boolean }>(`/suivi/${id}`)
      .then((r) => r.data),
  creer: (projetId: string, m: NouvelleMaj) =>
    api.post<{ mise_a_jour: { id: string } }>('/suivi', { ...m, projet_id: projetId }).then((r) => r.data.mise_a_jour),
  modifier: (id: string, m: NouvelleMaj) => api.put(`/suivi/${id}`, m).then((r) => r.data),
  supprimer: (id: string) => api.delete(`/suivi/${id}`).then((r) => r.data),
  transition: (id: string, action: ActionMaj, motif?: string) =>
    api
      .post<{ mise_a_jour: { id: string; statut: StatutMaj; type: string }; information?: string }>(
        `/suivi/${id}/transition`, { action, motif },
      )
      .then((r) => r.data),
};

export const erreurApi = (e: unknown, defaut = 'Échec de l’opération.'): string =>
  (e as { response?: { data?: { error?: string } } }).response?.data?.error ?? defaut;

// Reconstitue le contenu éditable d'une mise à jour existante.
export function contenuDepuisDetail(m: {
  date_effet: string; valeurs_proposees: Valeurs; narration_avancement: string | null;
  narration_difficultes: string | null; narration_mesures: string | null;
} & Record<string, unknown>): NouvelleMaj {
  const mrv: Mrv = {};
  for (const c of CHAMPS_MRV) {
    const v = m[`mrv_${c}`];
    if (v !== null && v !== undefined) mrv[c] = Number(v);
  }
  return {
    date_effet: m.date_effet,
    valeurs: m.valeurs_proposees ?? {},
    mrv: Object.keys(mrv).length ? mrv : null,
    narration_avancement: m.narration_avancement,
    narration_difficultes: m.narration_difficultes,
    narration_mesures: m.narration_mesures,
  };
}

export const estChampValide = (k: string) => (CHAMPS_VALIDES as readonly string[]).includes(k) || (CHAMPS_MRV as readonly string[]).includes(k);
