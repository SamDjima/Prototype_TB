// =============================================================================
// Demandes de NNO (lot C, L7) — liste, détail / nouvelle demande, lettre imprimable.
// Circuit (décision MOA du 06/12/2026) : entité → DSO (instruction, lettre) → signature du DG
// (validation d'un clic, tracée) → le DSO téléverse la lettre signée et scannée → accordée.
// Confort d'interface uniquement : le serveur re-vérifie chaque droit et chaque transition.
// =============================================================================
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  nnoApi, LIBELLE_STATUT_NNO, COULEUR_STATUT_NNO, STATUTS_OUVERTS, urlVerification,
  type ChampsDemande, type DemandeNno, type DetailNno, type StatutDemandeNno,
} from '../api/nno';
import { projetsApi, type ProjetDetail } from '../api/projets';
import { useAuth } from '../auth/AuthContext';
import { EnTetePage } from '../components/EnTetePage';
import { BoutonExporter } from '../components/BoutonExporter';
import { decrireFiltres } from '../api/exports';
import { Icone, type NomIcone } from '../components/Icones';
import { C, ui } from '../styles/theme';
import { useToast } from '../components/toastContexte';
import { formatDate, formatMontant } from '../lib/format';
import { t, tFr } from '../i18n';
import { QrVerification } from '../components/QrVerification';

const msgErreur = (e: unknown, defaut: string) =>
  (e as { response?: { data?: { error?: string } } }).response?.data?.error ?? defaut;

const LIBELLE_ACTION: Record<string, string> = {
  soumettre: t('Demande déposée'),
  instruire: t('Instruction ouverte'),
  'demander-complement': t('Complément demandé'),
  completer: t('Demande complétée'),
  refuser: t('Demande refusée'),
  'soumettre-signature': t('Lettre soumise à la signature du DG'),
  signer: t('Lettre signée par le DG'),
  renvoyer: t('Lettre renvoyée au DSO par le DG'),
  accorder: t('NNO accordée'),
};

// Échéance en cours : instruction (DSO) ou signature (DG).
const echeanceCourante = (d: DemandeNno) =>
  d.statut === 'a_signer' ? d.echeance_signature
    : d.statut === 'soumise' || d.statut === 'en_instruction' ? d.echeance : null;

function Badge({ statut, retard }: { statut: StatutDemandeNno; retard?: boolean }) {
  const c = COULEUR_STATUT_NNO[statut];
  return (
    <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
      <span style={{ ...S.badge, background: c.bg, color: c.fg }}>{LIBELLE_STATUT_NNO[statut]}</span>
      {retard && <span style={{ ...S.badge, background: '#FEE2E2', color: '#991B1B' }}><Icone nom="horloge" taille={12} /> {t('En retard')}</span>}
    </span>
  );
}

// -------------------------------------------------------------------------- Liste
export function NnoListePage() {
  const { can } = useAuth();
  const nav = useNavigate();
  const [demandes, setDemandes] = useState<DemandeNno[] | null>(null);
  const [filtre, setFiltre] = useState<'ouvertes' | 'toutes'>('ouvertes');
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    nnoApi.liste().then(setDemandes).catch((e) => setErreur(msgErreur(e, t('Chargement impossible.'))));
  }, []);

  if (erreur) return <div style={S.erreur}>{erreur}</div>;
  if (!demandes) return <div style={S.vide}>{t('Chargement…')}</div>;
  const visibles = filtre === 'ouvertes' ? demandes.filter((d) => STATUTS_OUVERTS.includes(d.statut)) : demandes;
  const gere = can('nno:manage');
  const signe = can('nno:sign');
  const lecteurAnd = gere || can('nno:read'); // DSO, Admin, DG : toutes les demandes
  const compte = (f: (d: DemandeNno) => boolean) => demandes.filter(f).length;

  return (
    <div style={S.page}>
      <EnTetePage icone="nno" surtitre={t('Lettres de non-objection')} titre={t('Demandes de NNO')}
        sous={gere
          ? t('Instruction des demandes déposées par les entités, préparation des lettres et intégration après signature du DG.')
          : signe
            ? t('Toutes les demandes de NNO. Les lettres à signer figurent aussi dans « À traiter ».')
            : t('Demandes de votre entité. Pour en déposer une, ouvrez la fiche du projet concerné.')}
        actions={
          <BoutonExporter jeu="demandes_nno" titre={t('Demandes de NNO')} parametres={() => ({
            ids: visibles.map((d) => d.id),
            filtres: decrireFiltres([[t('Statut'), filtre === 'ouvertes' ? t('En cours') : t('Toutes')]]),
          })} />
        } />
      <div style={S.kpis}>
        {lecteurAnd ? (
          <>
            <Kpi label={t('À instruire')} valeur={compte((d) => d.statut === 'soumise' || d.statut === 'en_instruction')} />
            <Kpi label={t('À la signature du DG')} valeur={compte((d) => d.statut === 'a_signer')} couleur="#5B21B6" fond="#EDE9FE" icone="crayon" />
            <Kpi label={t('Signées à intégrer')} valeur={compte((d) => d.statut === 'signee')} couleur="#3730A3" fond="#E0E7FF" icone="telecharger" />
          </>
        ) : (
          <Kpi label={t('En cours à l’AND')} valeur={compte((d) => ['soumise', 'en_instruction', 'a_signer', 'signee'].includes(d.statut))} />
        )}
        <Kpi label={t('Complément demandé')} valeur={compte((d) => d.statut === 'complement_demande')} couleur="#B54708" fond="#FEF0C7" icone="declarer" />
        <Kpi label={t('En retard')} valeur={compte((d) => d.en_retard)} couleur="#B42318" fond="#FEE4E2" icone="horloge" />
        <Kpi label={t('Accordées')} valeur={compte((d) => d.statut === 'accordee')} couleur="#067647" fond="#DCFAE6" icone="coche" />
      </div>
      <div style={S.card}>
        <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
          {(['ouvertes', 'toutes'] as const).map((f) => (
            <button key={f} onClick={() => setFiltre(f)} style={{ ...S.onglet, ...(filtre === f ? S.ongletActif : {}) }}>
              {f === 'ouvertes' ? t('En cours') : t('Toutes')}
            </button>
          ))}
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={S.table}>
            <thead>
              <tr>{['N°', t('Projet'), t('Entité'), t('Statut'), t('Montant'), t('Déposée le'), t('Échéance')].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {visibles.map((d) => (
                <tr key={d.id} style={{ cursor: 'pointer' }} onClick={() => nav(`/nno/${d.id}`)}>
                  <td style={{ ...S.td, whiteSpace: 'nowrap' }}><Link to={`/nno/${d.id}`} style={S.lien}>{d.numero}</Link></td>
                  <td style={S.td}><b>{d.code_projet}</b><div style={S.petit}>{d.projet_nom}</div></td>
                  <td style={S.td}>{d.entite ?? '—'}</td>
                  <td style={S.td}><Badge statut={d.statut} retard={d.en_retard} /></td>
                  <td style={S.tdNum}>{formatMontant(d.montant_demande)}</td>
                  <td style={S.td}>{formatDate(d.soumise_le)}</td>
                  <td style={{ ...S.td, color: d.en_retard ? '#991B1B' : undefined, fontWeight: d.en_retard ? 700 : undefined }}>
                    {echeanceCourante(d) ? formatDate(echeanceCourante(d)!) : '—'}
                  </td>
                </tr>
              ))}
              {visibles.length === 0 && <tr><td style={S.td} colSpan={7}>{t('Aucune demande.')}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Kpi({ label, valeur, couleur = '#0E7490', fond = '#DFF6FB', icone = 'nno' }: {
  label: string; valeur: number; couleur?: string; fond?: string; icone?: NomIcone;
}) {
  return (
    <div style={{ ...S.kpi, display: 'flex', alignItems: 'center', gap: 14 }}>
      <span style={{ width: 42, height: 42, borderRadius: 13, display: 'grid', placeItems: 'center', color: couleur, background: fond, flexShrink: 0 }}>
        <Icone nom={icone} taille={20} />
      </span>
      <div>
        <div style={S.kpiVal}>{valeur}</div>
        <div style={S.kpiLabel}>{label}</div>
      </div>
    </div>
  );
}

// ------------------------------------------------------ Formulaire (dépôt / complément)
function FormulaireDemande({ initial, libelleBouton, onValider, enCours }: {
  initial: ChampsDemande; libelleBouton: string; enCours: boolean;
  onValider: (c: ChampsDemande, piece: File | null) => void;
}) {
  const [c, setC] = useState<ChampsDemande>(initial);
  const [piece, setPiece] = useState<File | null>(null);
  const maj = (k: keyof ChampsDemande) => (e: { target: { value: string } }) => setC({ ...c, [k]: e.target.value });
  const soumettre = (e: FormEvent) => { e.preventDefault(); onValider(c, piece); };
  return (
    <form onSubmit={soumettre} style={S.form}>
      <label style={S.label}>{t('Objet de la demande *')}
        <input style={S.input} value={c.objet} onChange={maj('objet')} required minLength={5} maxLength={300} />
      </label>
      <div style={S.grille}>
        <label style={S.label}>{t('Montant demandé (USD) *')}
          <input style={S.input} type="number" min={0} step="any" value={c.montant_demande} onChange={maj('montant_demande')} required />
        </label>
        <label style={S.label}>{t('Entité accréditée')}
          <input style={S.input} value={c.entite_accreditee} onChange={maj('entite_accreditee')} maxLength={200} placeholder={t('ex. FAO, PNUD')} />
        </label>
      </div>
      <label style={S.label}>{t('Justification *')}
        <textarea style={{ ...S.input, minHeight: 90 }} value={c.justification} onChange={maj('justification')} required minLength={10} maxLength={5000} />
      </label>
      <label style={S.label}>{t('Dossier joint (PDF, 10 Mo max., facultatif)')}
        <input type="file" accept="application/pdf" onChange={(e) => setPiece(e.target.files?.[0] ?? null)} />
      </label>
      <div><button type="submit" disabled={enCours} style={{ ...S.bouton, background: '#0E7490' }}>{libelleBouton}</button></div>
    </form>
  );
}

// ----------------------------------------------------- Détail ou nouvelle demande
export function NnoDemandePage() {
  const { id } = useParams();
  return id === 'nouvelle' ? <NouvelleDemande /> : <DetailDemande id={id ?? ''} />;
}

function NouvelleDemande() {
  const [params] = useSearchParams();
  const projetId = params.get('projet') ?? '';
  const nav = useNavigate();
  const toast = useToast();
  const [projet, setProjet] = useState<ProjetDetail | null>(null);
  const [enCours, setEnCours] = useState(false);

  useEffect(() => { if (projetId) projetsApi.fiche(projetId).then((r) => setProjet(r.projet)).catch(() => setProjet(null)); }, [projetId]);

  async function deposer(c: ChampsDemande, piece: File | null) {
    setEnCours(true);
    try {
      const d = await nnoApi.creer(projetId, c, piece);
      toast.succes(t('Demande {numero} déposée : le DSO est notifié.', { numero: d.numero }));
      nav(`/nno/${d.id}`, { replace: true });
    } catch (e) { toast.erreur(msgErreur(e, t('Dépôt impossible.'))); }
    finally { setEnCours(false); }
  }

  if (!projetId) return <div style={S.erreur}>{t('Projet non précisé : ouvrez la demande depuis la fiche du projet.')}</div>;
  return (
    <div style={S.page}>
      <EnTetePage icone="nno" retour={{ vers: `/projets/${projetId}`, libelle: t('Retour au projet') }}
        surtitre={t('Nouvelle demande')} titre={t('Demande de lettre de non-objection')}
        sous={projet ? `${projet.code_projet} — ${projet.nom}` : t('Chargement du projet…')} />
      <div style={S.card}>
        <FormulaireDemande
          enCours={enCours} libelleBouton={t('Déposer la demande')} onValider={deposer}
          initial={{
            objet: projet ? `Non-objection — ${projet.nom}` : '', montant_demande: projet ? String(projet.montant_engage ?? '') : '',
            entite_accreditee: '', justification: '',
          }}
          key={projet?.id ?? 'vide'}
        />
      </div>
    </div>
  );
}

function DetailDemande({ id }: { id: string }) {
  const toast = useToast();
  const [data, setData] = useState<DetailNno | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);

  const charger = useCallback(() => {
    nnoApi.detail(id).then(setData).catch((e) => setErreur(msgErreur(e, t('Demande introuvable.'))));
  }, [id]);
  useEffect(() => charger(), [charger]);

  async function agir(fn: () => Promise<unknown>, succes: string) {
    setEnCours(true);
    try { await fn(); toast.succes(succes); charger(); }
    catch (e) { toast.erreur(msgErreur(e, t('Action refusée.'))); }
    finally { setEnCours(false); }
  }
  async function avecMotif(action: 'demander-complement' | 'refuser') {
    const r = await toast.confirmer({
      titre: action === 'refuser' ? t('Refuser la demande') : t('Demander un complément'),
      message: action === 'refuser'
        ? t('La demande sera close. L’entité pourra en déposer une nouvelle.')
        : t('La demande est renvoyée à l’entité, qui la complète puis la soumet à nouveau.'),
      danger: action === 'refuser', champMotif: true, motifLabel: t('Motif (obligatoire, communiqué à l’entité)'),
      labelConfirmer: action === 'refuser' ? t('Refuser') : t('Demander le complément'),
    });
    if (!r.ok || !r.motif) return;
    await agir(() => nnoApi.transition(id, action, r.motif), action === 'refuser' ? t('Demande refusée.') : t('Complément demandé à l’entité.'));
  }
  async function soumettreSignature() {
    const r = await toast.confirmer({
      titre: t('Soumettre à la signature du DG'),
      message: t('La lettre préparée est transmise au DG pour signature. Remettez-lui aussi l’exemplaire papier à signer.'),
      labelConfirmer: t('Soumettre au DG'),
    });
    if (!r.ok) return;
    await agir(() => nnoApi.transition(id, 'soumettre-signature'), t('Lettre soumise à la signature du DG.'));
  }
  async function signer() {
    const r = await toast.confirmer({
      titre: t('Signer la lettre de non-objection'),
      message: t('Vous validez la lettre de non-objection : cette signature est enregistrée à votre nom dans le journal. Signez aussi l’exemplaire papier, que le DSO scannera et intégrera au registre.'),
      labelConfirmer: t('Signer'),
    });
    if (!r.ok) return;
    await agir(() => nnoApi.transition(id, 'signer'), t('Lettre signée : le DSO est notifié pour l’intégrer.'));
  }
  async function renvoyer() {
    const r = await toast.confirmer({
      titre: t('Renvoyer la lettre au DSO'),
      message: t('La lettre n’est pas signée et revient au DSO pour correction.'),
      champMotif: true, motifLabel: t('Motif (obligatoire, communiqué au DSO)'),
      labelConfirmer: t('Renvoyer au DSO'),
    });
    if (!r.ok || !r.motif) return;
    await agir(() => nnoApi.transition(id, 'renvoyer', r.motif), t('Lettre renvoyée au DSO.'));
  }
  async function accorder(fichier?: File | null) {
    if (!fichier) return;
    const r = await toast.confirmer({
      titre: t('Intégrer la lettre signée'),
      message: t('Téléverser « {name} » comme lettre signée par le DG ? La NNO du projet sera validée et la lettre visible de l’entité.', { name: fichier.name }),
      labelConfirmer: t('Intégrer et accorder'),
    });
    if (!r.ok) return;
    await agir(() => nnoApi.accorder(id, fichier), t('NNO accordée : lettre signée enregistrée.'));
  }

  if (erreur) return <div style={S.erreur}>{erreur}</div>;
  if (!data) return <div style={S.vide}>{t('Chargement…')}</div>;
  const { demande: d, evenements, bailleurs, droits } = data;
  const ouverte = STATUTS_OUVERTS.includes(d.statut);

  return (
    <div style={S.page}>
      <EnTetePage icone="nno" retour={{ vers: '/nno', libelle: t('Demandes de NNO') }}
        surtitre={t('Demande de NNO · {v1}', { v1: d.entite ?? '—' })} titre={d.numero}
        sous={<><span>{d.code_projet} — {d.projet_nom}</span><Badge statut={d.statut} retard={d.en_retard} /></>}
        actions={<Link to={`/projets/${d.projet_id}`}><Icone nom="dossier" taille={15} /> {t('Fiche du projet')}</Link>} />

      {d.motif && (d.statut === 'complement_demande' || d.statut === 'refusee') && (
        <div style={d.statut === 'refusee' ? S.erreur : S.alerte}>
          <b>{d.statut === 'refusee' ? t('Motif du refus') : t('Complément demandé par le DSO')} :</b> {d.motif}
        </div>
      )}
      {d.motif && d.statut === 'en_instruction' && (
        <div style={S.alerte}><b>{t('Lettre renvoyée par le DG')} :</b> {d.motif}</div>
      )}

      <div style={S.card}>
        <div style={S.titre}>{t('Demande')}</div>
        <Ligne k={t('Objet')} v={d.objet} />
        <Ligne k={t('Montant demandé')} v={formatMontant(d.montant_demande)} />
        <Ligne k={t('Entité accréditée')} v={d.entite_accreditee ?? '—'} />
        <Ligne k={t('Bailleurs du projet')} v={bailleurs.map((b) => `${b.code}${b.principal ? ` (${t('principal')})` : ''}${b.nno_requise ? ' · NNO' : ''}`).join(', ') || '—'} />
        <Ligne k={t('Justification')} v={d.justification} />
        <Ligne k={t('Déposée le')} v={t('{date} par {nom}', { date: formatDate(d.soumise_le), nom: d.demandeur ?? '—' })} />
        {(d.statut === 'soumise' || d.statut === 'en_instruction') && <Ligne k={t('Échéance d’instruction')} v={formatDate(d.echeance)} />}
        {d.instructeur && <Ligne k={t('Instruite par')} v={d.instructeur} />}
        {d.statut === 'a_signer' && d.signature_demandee_le && (
          <Ligne k={t('Soumise à la signature du DG')} v={t('{date} — échéance {echeance}', { date: formatDate(d.signature_demandee_le), echeance: d.echeance_signature ? formatDate(d.echeance_signature) : '—' })} />
        )}
        {d.signe_le && <Ligne k={t('Signée par le DG')} v={t('{date} par {nom}', { date: formatDate(d.signe_le), nom: d.signataire ?? '—' })} />}
        {d.decide_le && <Ligne k={t('Décision le')} v={formatDate(d.decide_le)} />}
        <div style={S.actions}>
          {d.a_piece_jointe && <button style={{ ...S.bouton, background: '#475467' }} onClick={() => nnoApi.ouvrirPiece(d.id).catch((e) => toast.erreur(msgErreur(e, t('Ouverture impossible.'))))}>{t('Dossier joint (PDF)')}</button>}
          {d.a_lettre && <button style={{ ...S.bouton, background: '#079455' }} onClick={() => nnoApi.ouvrirLettre(d.id).catch((e) => toast.erreur(msgErreur(e, t('Ouverture impossible.'))))}>{t('Lettre signée (PDF)')}</button>}
        </div>
      </div>

      {droits.gerer && ouverte && (
        <div style={S.card}>
          <div style={S.titre}>{t('Instruction (DSO)')}</div>
          <div style={S.actions}>
            {d.statut === 'soumise' && (
              <button disabled={enCours} style={{ ...S.bouton, background: '#0E7490' }} onClick={() => agir(() => nnoApi.transition(id, 'instruire'), t('Instruction ouverte.'))}>{t('Ouvrir l’instruction')}</button>
            )}
            {d.statut !== 'complement_demande' && (
              <a href={`/nno/${d.id}/lettre`} target="_blank" rel="noopener" style={{ ...S.bouton, background: '#475467', textDecoration: 'none' }}>
                {d.statut === 'soumise' || d.statut === 'en_instruction' ? t('Préparer la lettre (imprimable)') : t('Voir la lettre (imprimable)')}
              </a>
            )}
            {(d.statut === 'soumise' || d.statut === 'en_instruction') && (
              <>
                <button disabled={enCours} style={{ ...S.bouton, background: '#6D28D9' }} onClick={soumettreSignature}>{t('Soumettre à la signature du DG')}</button>
                <button disabled={enCours} style={{ ...S.bouton, background: '#DC6803' }} onClick={() => avecMotif('demander-complement')}>{t('Demander un complément')}</button>
              </>
            )}
            {d.statut === 'signee' && (
              <label style={{ ...S.bouton, background: '#079455' }}>
                {t('Intégrer la lettre signée (PDF scanné)')}
                <input type="file" accept="application/pdf" style={{ display: 'none' }} disabled={enCours}
                  onChange={(e) => { accorder(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
            )}
            {['soumise', 'en_instruction', 'complement_demande'].includes(d.statut) && (
              <button disabled={enCours} style={{ ...S.bouton, background: '#D92D20' }} onClick={() => avecMotif('refuser')}>{t('Refuser')}</button>
            )}
          </div>
          <div style={S.petit}>
            {d.statut === 'a_signer'
              ? t('Lettre en attente de la signature du DG. Vous serez notifié dès qu’elle sera signée ou renvoyée.')
              : d.statut === 'signee'
                ? t('Le DG a signé la lettre : scannez l’exemplaire papier signé et téléversez-le. La demande est alors accordée, la NNO du projet validée et la lettre visible de l’entité.')
                : t('Préparez la lettre pré-remplie, imprimez-la, puis soumettez-la à la signature du DG. Après sa signature, vous téléverserez la lettre signée et scannée.')}
          </div>
        </div>
      )}

      {droits.signer && (
        <div style={S.card}>
          <div style={S.titre}>{t('Signature (DG)')}</div>
          <div style={S.actions}>
            <a href={`/nno/${d.id}/lettre`} target="_blank" rel="noopener" style={{ ...S.bouton, background: '#475467', textDecoration: 'none' }}>{t('Voir la lettre (imprimable)')}</a>
            <button disabled={enCours} style={{ ...S.bouton, background: '#079455' }} onClick={signer}>{t('Signer la lettre')}</button>
            <button disabled={enCours} style={{ ...S.bouton, background: '#DC6803' }} onClick={renvoyer}>{t('Renvoyer au DSO')}</button>
          </div>
          <div style={S.petit}>
            {t('Votre validation est enregistrée à votre nom dans le journal d’audit. Signez aussi l’exemplaire papier remis par le DSO, qui l’intégrera au registre.')}
          </div>
        </div>
      )}

      {droits.completer && (
        <div style={S.card}>
          <div style={S.titre}>{t('Compléter la demande')}</div>
          <FormulaireDemande
            enCours={enCours} libelleBouton={t('Soumettre à nouveau')}
            initial={{ objet: d.objet, montant_demande: String(d.montant_demande), entite_accreditee: d.entite_accreditee ?? '', justification: d.justification }}
            onValider={(c, piece) => agir(() => nnoApi.transition(id, 'completer', undefined, c, piece), t('Demande complétée et soumise à nouveau au DSO.'))}
          />
        </div>
      )}

      <div style={S.card}>
        <div style={S.titre}>{t('Historique')}</div>
        <table style={S.table}>
          <thead><tr>{[t('Date'), t('Étape'), t('Par'), t('Commentaire')].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
          <tbody>
            {evenements.map((e) => (
              <tr key={e.id}>
                <td style={S.td}>{formatDate(e.le)}</td>
                <td style={S.td}>{LIBELLE_ACTION[e.action] ?? e.action}</td>
                <td style={S.td}>{e.acteur ?? '—'}</td>
                <td style={S.td}>{e.commentaire ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Ligne({ k, v }: { k: string; v: string }) {
  return (
    <div style={S.ligne}>
      <span style={S.cle}>{k}</span>
      <span style={{ whiteSpace: 'pre-wrap' }}>{v}</span>
    </div>
  );
}

// ------------------------------------------------- Lettre imprimable (hors gabarit)
// La lettre de non-objection est un document officiel de l'AND : toujours en français,
// quelle que soit la langue de l'interface (tFr au lieu de t).
export function NnoLettrePage() {
  const { id } = useParams();
  const [data, setData] = useState<DetailNno | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  useEffect(() => {
    if (id) nnoApi.detail(id).then(setData).catch((e) => setErreur(msgErreur(e, tFr('Demande introuvable.'))));
  }, [id]);

  if (erreur) return <div style={S.erreur}>{erreur}</div>;
  if (!data) return <div style={S.vide}>{tFr('Chargement…')}</div>;
  const d = data.demande;
  const destinataires = data.bailleurs.filter((b) => b.nno_requise).map((b) => b.nom);
  const aujourdhui = new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <div style={S.fondLettre}>
      <style>{tFr('article p { margin: 0 0 12px; } @media print { .no-print { display: none !important; } body { background: #fff; } @page { size: A4; margin: 18mm; } }')}</style>
      <div className="no-print" style={S.barreLettre}>
        <span>{tFr('Modèle pré-rempli à relire, imprimer et soumettre à la signature du DG — demande')} {d.numero}.</span>
        <button style={{ ...S.bouton, background: '#0E7490' }} onClick={() => window.print()}>{tFr('Imprimer')}</button>
      </div>
      <article style={S.lettre}>
        <header style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 28 }}>
          <div style={{ fontSize: 12, lineHeight: 1.5 }}>
            <b>{tFr('RÉPUBLIQUE GABONAISE')}</b><br />{tFr('Union – Travail – Justice')}<br /><br />
            <b>{tFr('Autorité Nationale Désignée (AND)')}</b><br />{tFr('auprès du Fonds vert pour le climat (GCF)')}
          </div>
          <div style={{ fontSize: 12, textAlign: 'right' }}>{tFr('Libreville, le')} {aujourdhui}<br /><br />{tFr('Réf. :')} {d.numero}</div>
        </header>
        <div style={{ fontSize: 13, marginBottom: 20 }}>
          {tFr('À l’attention de :')} {destinataires.length ? destinataires.join(', ') : '……………………'}
          {d.entite_accreditee ? <><br />{tFr('Entité accréditée :')} {d.entite_accreditee}</> : null}
        </div>
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 18 }}>{tFr('Objet : Lettre de non-objection —')} {d.projet_nom} ({d.code_projet})</div>
        <div style={{ fontSize: 13, lineHeight: 1.7, textAlign: 'justify' }}>
          <p>{tFr('Madame, Monsieur,')}</p>
          <p>
            {tFr('Nous faisons référence à la demande')} {d.numero} {tFr('déposée le')} {formatDate(d.soumise_le)} par {d.entite ?? tFr('l’entité porteuse')} {tFr('pour le projet «')} {d.projet_nom} » ({d.code_projet}{tFr('), d’un montant de')} {formatMontant(d.montant_demande)}.
          </p>
          <p>
            {tFr('En qualité d’Autorité Nationale Désignée de la République Gabonaise, nous confirmons que nous n’avons pas d’objection à ce projet, et que celui-ci est conforme aux priorités, stratégies et plans nationaux en matière de climat, notamment la Contribution Déterminée au niveau National.')}
          </p>
          <p>{tFr('Objet de la demande :')} {d.objet}.</p>
          <p>{tFr('Nous vous prions d’agréer, Madame, Monsieur, l’expression de notre haute considération.')}</p>
        </div>
        <div style={{ marginTop: 56, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 24 }}>
          {/* QR code de vérification de l'authenticité (lot F) */}
          {data.code_verification ? (
            <div style={S.blocQr}>
              <QrVerification url={urlVerification(data.code_verification)} taille={112} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}>
                <span style={{ fontSize: 9, letterSpacing: '.12em', textTransform: 'uppercase', color: '#0E7490', fontWeight: 800 }}>{tFr('Authenticité vérifiable')}</span>
                <span style={{ fontSize: 10.5, color: '#344054', lineHeight: 1.45 }}>
                  {tFr('Scannez ce code pour vérifier l’authenticité et la validité de cette lettre auprès de l’AND.')}
                </span>
                <span style={{ fontSize: 9.5, color: '#667085', fontVariantNumeric: 'tabular-nums' }}>{d.numero} · {window.location.host}/verifier</span>
              </div>
            </div>
          ) : <span />}
          <div style={{ fontSize: 13, minWidth: '40%' }}>
            {tFr('Pour l’Autorité Nationale Désignée')}<br />
            {data.signataire?.fonction ?? tFr('Le Directeur Général')}<br /><br /><br /><br />
            <b>{data.signataire?.nom ?? tFr('Nom, fonction, signature et cachet')}</b>
            {data.signataire && <><br /><span style={{ fontSize: 11, color: '#475467' }}>{tFr('Signature et cachet')}</span></>}
          </div>
        </div>
      </article>
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  page: { display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 1200, margin: '0 auto' },
  entete: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' },
  h1: { fontSize: 22, fontWeight: 800, color: C.encre, margin: 0 },
  sous: { fontSize: 12.5, color: C.doux, marginTop: 4 },
  retour: { ...ui.lien, fontSize: 12 },
  card: ui.carte,
  titre: { ...ui.carteTitre, margin: '0 0 12px', paddingBottom: 8, borderBottom: `1px solid ${C.ligne}` },
  kpis: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 14 },
  kpi: ui.kpi,
  kpiVal: ui.kpiValeur,
  kpiLabel: { fontSize: 12, color: C.doux, fontWeight: 600 },
  onglet: ui.onglet,
  ongletActif: ui.ongletActif,
  table: ui.table,
  th: ui.th,
  td: { ...ui.td, verticalAlign: 'top' },
  tdNum: { ...ui.td, verticalAlign: 'top', textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' },
  petit: { ...ui.petit, marginTop: 6 },
  lien: { color: C.sarcelle, fontWeight: 700, textDecoration: 'none' },
  badge: { ...ui.pastille, padding: '3px 10px' },
  ligne: { display: 'grid', gridTemplateColumns: 'minmax(140px, 200px) 1fr', gap: 10, fontSize: 13, padding: '8px 0', borderBottom: `1px solid ${C.ligne}` },
  cle: { color: C.doux, fontWeight: 600 },
  actions: { display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 },
  bouton: { ...ui.btnPrimaire, border: 'none' },
  form: { display: 'flex', flexDirection: 'column', gap: 14 },
  grille: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 },
  label: { display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, fontWeight: 600, color: '#475467' },
  input: { ...ui.input, fontWeight: 400 },
  erreur: ui.erreur,
  alerte: { ...ui.alerte, display: 'block' },
  vide: { padding: 20, color: C.doux, fontSize: 13 },
  fondLettre: { background: '#E5E7EB', minHeight: '100vh', padding: '20px 0' },
  blocQr: {
    display: 'flex', alignItems: 'center', gap: 12, maxWidth: '52%', padding: '10px 14px 10px 10px',
    border: '1px solid #B9E6F2', borderRadius: 14, background: 'linear-gradient(135deg, #F0FBFD, #FFFFFF 60%)',
    WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact',
  },
  barreLettre: { maxWidth: '210mm', margin: '0 auto 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, fontSize: 12, color: '#334155' },
  lettre: { background: '#fff', maxWidth: '210mm', minHeight: '270mm', margin: '0 auto', padding: '20mm 18mm', boxSizing: 'border-box', color: '#111', fontFamily: 'Georgia, "Times New Roman", serif' },
};
