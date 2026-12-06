// Import Excel des projets (lot E, L8) : modèle, analyse à blanc, exécution.
import { api } from './client';
import { langueCourante } from '../i18n';

export interface ErreurImport { feuille: string; ligne: number | null; colonne: string | null; message: string }
export interface ProjetAnalyse {
  ligne: number; code_projet: string; nom: string; entite: string | null;
  nb_bailleurs: number; montant_engage: number; national: boolean; nb_provinces: number; nno_requise: boolean;
}
export interface ResultatAnalyse {
  mode: 'brouillon' | 'reprise';
  lignes: { projets: number; financements: number; provinces: number };
  erreurs: ErreurImport[];
  avertissements: string[];
  projets: ProjetAnalyse[];
}
export interface ResultatImport {
  mode: 'brouillon' | 'reprise';
  projets: { id: string; code_projet: string; nom: string }[];
  avertissements: string[];
}

const formulaire = (fichier: File, champs: Record<string, string> = {}) => {
  const fd = new FormData();
  fd.append('fichier', fichier);
  fd.append('langue', langueCourante());
  for (const [k, v] of Object.entries(champs)) fd.append(k, v);
  return fd;
};

export const importApi = {
  async modele(): Promise<void> {
    const r = await api.get<Blob>('/import/modele', { params: { langue: langueCourante() }, responseType: 'blob' });
    const nom = /filename="([^"]+)"/.exec(String(r.headers['content-disposition'] ?? ''))?.[1] ?? 'modele.xlsx';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(r.data);
    a.download = nom;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },
  analyser: (fichier: File) => api.post<ResultatAnalyse>('/import/analyser', formulaire(fichier)).then((r) => r.data),
  executer: (fichier: File, motif?: string) =>
    api.post<ResultatImport>('/import/executer', formulaire(fichier, motif ? { motif } : {})).then((r) => r.data),
};
