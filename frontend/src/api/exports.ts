// Exports (lot E) : fichiers Excel / CSV produits par le serveur (journalisés) et trace des
// impressions PDF faites par le navigateur. Réservés à registre:export (Admin, DG, DSO).
import { api } from './client';
import { langueCourante, t } from '../i18n';

export type JeuExport =
  | 'projets' | 'tableau_de_bord' | 'projet' | 'mises_a_jour' | 'entites' | 'demandes_nno' | 'audit' | 'bilan';

export interface ParametresExport {
  ids?: string[];          // liste filtrée à l'écran
  projet_id?: string;
  annee?: number;
  semestre?: number;
  bailleur?: string;
  province?: string;
  entite?: string;         // bilan d'une entité
  filtres?: string;        // description lisible des filtres (feuille « Informations »)
}

// Lit le message d'erreur d'une réponse binaire (blob JSON).
async function messageBlob(e: unknown): Promise<string> {
  const data = (e as { response?: { data?: unknown } }).response?.data;
  if (data instanceof Blob) {
    try {
      const j = JSON.parse(await data.text()) as { error?: string };
      if (j.error) return t(j.error);
    } catch { /* réponse non JSON */ }
  }
  return t("L'export a échoué.");
}

export const exportsApi = {
  async telecharger(jeu: JeuExport, format: 'xlsx' | 'csv', p: ParametresExport): Promise<void> {
    try {
      const r = await api.post<Blob>('/exports', { jeu, format, langue: langueCourante(), ...p }, { responseType: 'blob' });
      const nom = /filename="([^"]+)"/.exec(String(r.headers['content-disposition'] ?? ''))?.[1] ?? `export.${format}`;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(r.data);
      a.download = nom;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) {
      throw new Error(await messageBlob(e), { cause: e });
    }
  },
  journaliserImpression: (jeu: JeuExport, titre: string, filtres?: string, nb_lignes?: number) =>
    api.post('/exports/journal', { jeu, titre, filtres, nb_lignes }).catch(() => {}),
};

// Description lisible des filtres actifs, pour la feuille « Informations » de l'export.
export const decrireFiltres = (paires: [string, unknown][]): string | undefined => {
  const actifs = paires.filter(([, v]) => v !== '' && v !== null && v !== undefined && v !== false);
  return actifs.length ? actifs.map(([l, v]) => `${l} : ${String(v)}`).join(' · ') : undefined;
};
