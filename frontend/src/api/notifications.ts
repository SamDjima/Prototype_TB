import { api } from './client';

export interface Notification {
  id: string;
  type: string;
  jalon: number | null;
  titre: string;
  message: string;
  lien: string | null;
  suivi_id: string | null;
  projet_id: string | null;
  lu: boolean;
  lu_le: string | null;
  cree_le: string;
}

export const notificationsApi = {
  liste: (nonLues = false) =>
    api
      .get<{ notifications: Notification[]; count: number }>('/notifications', {
        params: nonLues ? { non_lues: true } : {},
      })
      .then((r) => r.data.notifications),
  compteur: () =>
    api.get<{ non_lues: number }>('/notifications/compteur').then((r) => r.data.non_lues),
  marquerLu: (id: string) =>
    api.post<{ id: string; lu: boolean }>(`/notifications/${id}/lu`).then((r) => r.data),
  marquerToutLu: () =>
    api.post<{ marquees: number }>('/notifications/tout-lu').then((r) => r.data.marquees),
  // Déclenchement manuel du moteur (réservé admin).
  declencher: () =>
    api.post<{ creees: number }>('/notifications/run').then((r) => r.data.creees),
};
