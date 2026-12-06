import { api } from './client';
import { t } from '../i18n';

// Demandes de NNO (lot C) — circuit entité → DSO → signature du DG → intégration par le DSO
// (décision MOA du 06/12/2026) ; les PDF ne sont jamais publics.
export type StatutDemandeNno = 'soumise' | 'en_instruction' | 'complement_demande' | 'a_signer' | 'signee' | 'accordee' | 'refusee';

export const LIBELLE_STATUT_NNO: Record<StatutDemandeNno, string> = {
  soumise: t('Soumise'),
  en_instruction: t('En instruction'),
  complement_demande: t('Complément demandé'),
  a_signer: t('À la signature du DG'),
  signee: t('Signée — à intégrer'),
  accordee: t('Accordée'),
  refusee: t('Refusée'),
};
export const COULEUR_STATUT_NNO: Record<StatutDemandeNno, { bg: string; fg: string }> = {
  soumise: { bg: '#E0F2FE', fg: '#0E7490' },
  en_instruction: { bg: '#FEF9C3', fg: '#854D0E' },
  complement_demande: { bg: '#FFEDD5', fg: '#9A3412' },
  a_signer: { bg: '#EDE9FE', fg: '#5B21B6' },
  signee: { bg: '#E0E7FF', fg: '#3730A3' },
  accordee: { bg: '#DCFCE7', fg: '#067647' },
  refusee: { bg: '#FEE2E2', fg: '#991B1B' },
};
export const STATUTS_OUVERTS: StatutDemandeNno[] = ['soumise', 'en_instruction', 'complement_demande', 'a_signer', 'signee'];

export interface DemandeNno {
  id: string;
  numero: string;
  statut: StatutDemandeNno;
  objet: string;
  montant_demande: number;
  entite_accreditee: string | null;
  justification: string;
  motif: string | null;
  soumise_le: string;
  echeance: string;
  echeance_signature: string | null;
  signature_demandee_le: string | null;
  signe_le: string | null;
  signataire: string | null;
  decide_le: string | null;
  cree_le: string;
  en_retard: boolean;
  a_piece_jointe: boolean;
  a_lettre: boolean;
  projet_id: string;
  code_projet: string;
  projet_nom: string;
  statut_registre: string;
  institution_id: string | null;
  projet_montant_engage: number;
  nno_validee: boolean;
  entite: string | null;
  demandeur: string | null;
  instructeur: string | null;
}

export interface EvenementNno {
  id: number;
  action: string;
  de_statut: StatutDemandeNno | null;
  vers_statut: StatutDemandeNno;
  commentaire: string | null;
  le: string;
  acteur: string | null;
}

export interface DetailNno {
  demande: DemandeNno;
  evenements: EvenementNno[];
  bailleurs: { code: string; nom: string; principal: boolean; montant_engage: number; nno_requise: boolean }[];
  signataire: { nom: string; fonction: string | null } | null;
  code_verification: string | null;   // QR code de la lettre (DSO, Admin, DG)
  droits: { gerer: boolean; signer: boolean; completer: boolean };
}

// Vérification publique d'une lettre (QR code) : GET /api/verification/nno/:code, sans connexion.
export type StatutVerification = 'valide' | 'revoquee' | 'signee' | 'refusee' | 'non_signee';
export interface VerificationNno {
  authentique: true;
  statut: StatutVerification;
  numero: string;
  signe_le: string | null;
  signataire: string | null;
  fonction: string | null;
  code_projet: string;
  projet_nom: string;
  entite: string;
}
export const urlVerification = (code: string) => `${window.location.origin}/verifier/${code}`;

export interface ChampsDemande {
  objet: string;
  montant_demande: string;
  entite_accreditee: string;
  justification: string;
}

export type ActionNno = 'instruire' | 'demander-complement' | 'refuser' | 'completer'
  | 'soumettre-signature' | 'signer' | 'renvoyer';

const formulaire = (champs: Record<string, string | undefined>, fichier?: { nom: string; file: File | null }) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(champs)) if (v !== undefined && v !== '') fd.append(k, v);
  if (fichier?.file) fd.append(fichier.nom, fichier.file);
  return fd;
};

// Ouvre un PDF servi par l'API (jeton requis) dans un nouvel onglet.
async function ouvrirPdf(url: string) {
  const r = await api.get<Blob>(url, { responseType: 'blob' });
  const lien = URL.createObjectURL(new Blob([r.data], { type: 'application/pdf' }));
  window.open(lien, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(lien), 60_000);
}

export const nnoApi = {
  liste: (projetId?: string) =>
    api.get<{ demandes: DemandeNno[] }>('/nno', { params: projetId ? { projet_id: projetId } : {} }).then((r) => r.data.demandes),
  detail: (id: string) => api.get<DetailNno>(`/nno/${id}`).then((r) => r.data),
  verifier: (code: string) => api.get<VerificationNno>(`/verification/nno/${encodeURIComponent(code)}`).then((r) => r.data),
  creer: (projetId: string, c: ChampsDemande, piece: File | null) =>
    api.post<{ demande: DemandeNno }>('/nno', formulaire({ projet_id: projetId, ...c }, { nom: 'piece', file: piece }))
      .then((r) => r.data.demande),
  transition: (id: string, action: ActionNno, motif?: string, c?: Partial<ChampsDemande>, piece?: File | null) =>
    api.post<{ demande: DemandeNno }>(`/nno/${id}/transition`, formulaire({ action, motif, ...c }, { nom: 'piece', file: piece ?? null }))
      .then((r) => r.data.demande),
  accorder: (id: string, lettre: File) =>
    api.post<{ demande: DemandeNno }>(`/nno/${id}/accorder`, formulaire({}, { nom: 'lettre', file: lettre })).then((r) => r.data.demande),
  ouvrirPiece: (id: string) => ouvrirPdf(`/nno/${id}/piece`),
  ouvrirLettre: (id: string) => ouvrirPdf(`/nno/${id}/lettre`),
};

// --- REDD+ ---------------------------------------------------------------------------
export type StatutElementRedd = 'non_demarre' | 'en_cours' | 'finalise' | 'soumis_ccnucc';
export const LIBELLE_STATUT_REDD: Record<StatutElementRedd, string> = {
  non_demarre: t('Non démarré'),
  en_cours: t('En cours'),
  finalise: t('Finalisé'),
  soumis_ccnucc: t('Soumis à la CCNUCC'),
};
export interface ElementRedd {
  id: number;
  code: string;
  libelle: string;
  description: string | null;
  statut: StatutElementRedd;
  avancement_pct: number;
  date_statut: string | null;
  commentaire: string | null;
  maj_le: string;
  maj_par: string | null;
}
export interface PaiementRedd {
  id: number;
  source: string;
  bailleur_id: number | null;
  bailleur_code: string | null;
  periode_debut: string;
  periode_fin: string;
  tco2: number;
  montant_usd: number;
  date_paiement: string | null;
  reference: string | null;
  projet_id: string | null;
  code_projet: string | null;
  commentaire: string | null;
}
export interface SyntheseRedd {
  elements: ElementRedd[];
  paiements: PaiementRedd[];
  totaux: { nb: number; tco2: number; montant_usd: number };
}
export type SaisiePaiement = Omit<PaiementRedd, 'id' | 'bailleur_code' | 'code_projet'>;

export const reddApi = {
  synthese: () => api.get<SyntheseRedd>('/redd').then((r) => r.data),
  majElement: (id: number, body: Pick<ElementRedd, 'statut' | 'avancement_pct' | 'date_statut' | 'commentaire'>) =>
    api.put(`/redd/elements/${id}`, body).then((r) => r.data),
  creerPaiement: (body: SaisiePaiement) => api.post('/redd/paiements', body).then((r) => r.data),
  majPaiement: (id: number, body: SaisiePaiement) => api.put(`/redd/paiements/${id}`, body).then((r) => r.data),
  supprimerPaiement: (id: number) => api.delete(`/redd/paiements/${id}`).then((r) => r.data),
};

// --- Paramètres --------------------------------------------------------------------------
export interface Parametre { cle: string; valeur: string; libelle: string; maj_le: string | null; maj_par: string | null }
export const parametresApi = {
  liste: () => api.get<{ items: Parametre[] }>('/referentiels/parametres').then((r) => r.data.items),
  maj: (cle: string, valeur: number) => api.put(`/referentiels/parametres/${cle}`, { valeur }).then((r) => r.data),
};
