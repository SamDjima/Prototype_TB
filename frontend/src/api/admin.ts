import { api } from './client';

export interface AdminStats {
  utilisateurs_actifs: number;
  utilisateurs_total: number;
  projets_en_attente: number;
  projets_attente_nno: number;
  nno_en_attente: number;
  maj_en_attente: number;
  entites_non_membres: number;
  entites_sans_membre: number;
  projets_actifs: number;
}

export interface Alerte {
  id: string;
  code_projet: string;
  nom: string;
  etat: 'a_actualiser' | 'dormant';
  derniere_validation: string | null;
  bailleur_nom: string | null;
  institution_nom: string | null;
}

export interface AuditEntree {
  id: number;
  table_concernee: string;
  enregistrement_id: string | null;
  action: string;
  ancien_statut: string | null;
  nouveau_statut: string | null;
  details: Record<string, unknown> | null;
  cree_le: string;
  nom: string | null;
  prenom: string | null;
  email: string | null;
}

export interface Utilisateur {
  id: string;
  nom: string;
  prenom: string;
  email: string;
  role: string;
  qualite: string | null;
  fonction: string | null;
  actif: boolean;
  derniere_connexion: string | null;
  institution_id: string | null;
  bailleur_id: number | null;
  institution_nom: string | null;
  bailleur_nom: string | null;
}

export interface NouvelUtilisateur {
  nom: string;
  prenom: string;
  email: string;
  role: string;
  qualite?: string | null;
  fonction?: string;
  institution_id?: string | null;
  bailleur_id?: number | null;
  motDePasse: string;
}

export interface RefItem {
  id: number;
  code?: string | null;
  nom: string;
  type?: string | null;
  description?: string | null;
  couleur?: string | null;
  pays_siege?: string | null;
  ordre?: number;
  actif?: boolean;
  nno_requise?: boolean;   // bailleurs : liste des bailleurs exigeant une NNO (lot C)
}

export type RefTable = 'bailleurs' | 'secteurs' | 'programmes' | 'partenaires_execution';

export interface Province {
  id: number;
  province: string;
  code: string;
  chef_lieu: string;
  latitude?: number | null;
  longitude?: number | null;
  couleur?: string | null;
}

// Boîte d'envoi des e-mails (lot F) — Administrateur seul.
export type StatutEmail = 'en_attente' | 'envoye' | 'non_envoye' | 'echec' | 'annule';
export interface EmailSortant {
  id: string; adresse: string; destinataire: string | null; sujet: string; message: string; lien: string | null;
  statut: StatutEmail; tentatives: number; erreur: string | null; cree_le: string; traite_le: string | null;
}
export interface BoiteEnvoi {
  emails: EmailSortant[];
  compteurs: Partial<Record<StatutEmail, number>>;
  smtp: { configure: boolean; expediteur: string | null };
}

export const adminApi = {
  emails: (statut?: StatutEmail) =>
    api.get<BoiteEnvoi>('/admin/emails', { params: statut ? { statut } : {} }).then((r) => r.data),
  renvoyerEmail: (id: string) => api.post(`/admin/emails/${id}/renvoyer`).then((r) => r.data),
  stats: () => api.get<{ stats: AdminStats }>('/admin/stats').then((r) => r.data.stats),
  alertes: () => api.get<{ alertes: Alerte[]; count: number }>('/admin/alertes').then((r) => r.data.alertes),
  audit: (limit = 50) =>
    api.get<{ audit: AuditEntree[] }>('/admin/audit', { params: { limit } }).then((r) => r.data.audit),

  // Utilisateurs
  users: () => api.get<{ utilisateurs: Utilisateur[] }>('/users').then((r) => r.data.utilisateurs),
  creerUser: (u: NouvelUtilisateur) => api.post('/users', u).then((r) => r.data),
  majUser: (id: string, body: Partial<Pick<Utilisateur, 'role' | 'qualite' | 'fonction' | 'actif' | 'institution_id'>>) =>
    api.put(`/users/${id}`, body).then((r) => r.data),
  resetMdp: (id: string, motDePasse: string) =>
    api.post(`/users/${id}/reset-password`, { motDePasse }).then((r) => r.data),
  supprimerUser: (id: string) => api.delete(`/users/${id}`).then((r) => r.data),
  connexions: (id: string) =>
    api.get<{ connexions: { id: number; cree_le: string }[] }>(`/users/${id}/connexions`).then((r) => r.data.connexions),

  // Référentiels
  refList: (t: RefTable) => api.get<{ items: RefItem[] }>(`/referentiels/${t}`).then((r) => r.data.items),
  refCreer: (t: RefTable, body: Partial<RefItem>) => api.post(`/referentiels/${t}`, body).then((r) => r.data),
  refMaj: (t: RefTable, id: number, body: Partial<RefItem>) =>
    api.put(`/referentiels/${t}/${id}`, body).then((r) => r.data),
  refSuppr: (t: RefTable, id: number) => api.delete(`/referentiels/${t}/${id}`).then((r) => r.data),

  // Provinces / zones géographiques (Mod 23)
  provList: () => api.get<{ items: Province[] }>('/referentiels/provinces').then((r) => r.data.items),
  provCreer: (body: Partial<Province>) => api.post('/referentiels/provinces', body).then((r) => r.data),
  provMaj: (id: number, body: Partial<Province>) => api.put(`/referentiels/provinces/${id}`, body).then((r) => r.data),
  provSuppr: (id: number) => api.delete(`/referentiels/provinces/${id}`).then((r) => r.data),

  // Registre / NNO (gestion)
  supprimerProjet: (id: string, commentaire: string) =>
    api.delete(`/projets/${id}`, { data: { commentaire } }).then((r) => r.data),
  uploadNno: (id: string, file: File) => {
    const fd = new FormData();
    fd.append('nno', file);
    return api.post<{ nno_fichier: string }>(`/projets/${id}/nno`, fd).then((r) => r.data);
  },
  validerNno: (id: string, valide: boolean) =>
    api.post(`/projets/${id}/nno/validation`, { valide }).then((r) => r.data),
};
