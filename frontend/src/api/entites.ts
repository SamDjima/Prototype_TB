import { api } from './client';

export const CATEGORIES_ENTITE = [
  'Autorité Nationale de Coordination',
  'Ministère sectoriel',
  'Bailleur de fonds',
  "Agence d'exécution",
  'ONG',
  'Secteur privé',
  'Autre',
];

export interface EntiteListe {
  id: string;
  nom: string;
  type: string;
  categorie: string | null;
  statut: string;
  statut_membre_agadev: boolean;
  statut_accreditee: boolean;
  candidate_accreditation: boolean;
  lecture_sectorielle: boolean;
  secteurs_lecture: number[];
  nb_membres: number;
  nb_projets: number;
  logo_url: string | null;
  ministere_tutelle: string | null;
}

export interface NouvelleEntite {
  nom: string;
  categorie: string;
  ministere_tutelle?: string;
  telephone?: string;
  adresse?: string;
  referent_technique_nom: string;
  referent_technique_prenom: string;
  referent_technique_email: string;
  referent_technique_tel: string;
  point_focal_nom: string;
  point_focal_prenom: string;
  point_focal_email: string;
  point_focal_tel: string;
}

// Origine de l'API (sans le suffixe /api) pour construire l'URL des logos statiques.
export const API_ORIGINE = (import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api').replace(
  /\/api\/?$/,
  '',
);

export const entitesApi = {
  liste: () => api.get<{ entites: EntiteListe[]; count: number }>('/entites').then((r) => r.data.entites),
  fiche: (id: string) =>
    api.get<{ entite: Record<string, unknown> }>(`/entites/${id}`).then((r) => r.data.entite),
  creer: (e: NouvelleEntite) =>
    api.post<{ entite: { id: string } }>('/entites', e).then((r) => r.data.entite),
  modifier: (id: string, e: NouvelleEntite) =>
    api.put<{ entite: { id: string; statut: string }; revalidationRequise?: boolean }>(`/entites/${id}`, e).then((r) => r.data),
  uploadLogo: (id: string, file: File) => {
    const fd = new FormData();
    fd.append('logo', file);
    return api.post<{ logo_url: string }>(`/entites/${id}/logo`, fd).then((r) => r.data.logo_url);
  },
  validation: (id: string, body: { membre?: boolean; candidate?: boolean; accreditee?: boolean }) =>
    api
      .post<{ entite: EntiteListe }>(`/entites/${id}/validation`, body)
      .then((r) => r.data.entite),
  validerStatut: (id: string, statut: 'Validée' | 'En attente') =>
    api
      .post<{ entite: { id: string; nom: string; statut: string } }>(`/entites/${id}/statut`, { statut })
      .then((r) => r.data.entite),
  lectureSectorielle: (id: string, body: { active: boolean; secteur_ids: number[] }) =>
    api.put(`/entites/${id}/lecture-sectorielle`, body).then((r) => r.data),
  supprimer: (id: string) => api.delete(`/entites/${id}`).then((r) => r.data),
};
