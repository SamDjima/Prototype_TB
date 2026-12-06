// Étapes des deux circuits (Feuille de route BIS §6, §7).
// Projet : Brouillon (soumis à l'entité) → Validé tech. → [En attente NNO] → Validé nat. → Actif.
import { t } from '../i18n';
export const ETAPES_PROJET = ['Brouillon', 'Validé tech.', 'Validé nat.', 'Actif'];
// Mise à jour : brouillon → validation entité → validation DSO → validée.
export const ETAPES_MAJ = ['brouillon', 'en_attente_entite', 'en_attente_dso', 'validee'];

// Libellés des statuts de mise à jour et des états de suivi.
export const STATUT_LABELS: Record<string, string> = {
  brouillon: t('Brouillon'),
  publiee: t('Publiée (champs libres)'),
  en_attente_entite: t('En attente — entité'),
  en_attente_dso: t('En attente — DSO'),
  validee: t('Validée'),
  rejetee: t('Rejetée'),
  a_jour: t('À jour'),
  a_actualiser: t('À actualiser'),
  dormant: t('Dormant'),
  soumis_entite: t("Soumis à l'entité"),
};

export function etapeIndex(statut: string, etapes: string[] = ETAPES_PROJET): number {
  // « En attente NNO » (WF1) : blocage au niveau de la validation technique (avant nat.).
  if (statut === 'En attente NNO') return etapes.indexOf('Validé tech.') + 1;
  // Mise à jour rejetée : retour à l'auteur ; publiée : hors circuit (terminée).
  if (statut === 'rejetee') return 1;
  if (statut === 'publiee') return etapes.length;
  const i = etapes.indexOf(statut);
  return i < 0 ? 0 : i + 1;
}
