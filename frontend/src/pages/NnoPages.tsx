// =============================================================================
// Demandes de NNO (lot C, L7) — liste, détail / nouvelle demande, lettre imprimable.
// Confort d'interface uniquement : le serveur re-vérifie chaque droit et chaque transition.
// =============================================================================
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  nnoApi, LIBELLE_STATUT_NNO, COULEUR_STATUT_NNO, STATUTS_OUVERTS,
  type ChampsDemande, type DemandeNno, type DetailNno, type StatutDemandeNno,
} from '../api/nno';
import { projetsApi, type ProjetDetail } from '../api/projets';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../components/Toast';
import { formatDate, formatMontant } from '../lib/format';

const msgErreur = (e: unknown, defaut: string) =>
  (e as { response?: { data?: { error?: string } } }).response?.data?.error ?? defaut;

const LIBELLE_ACTION: Record<string, string> = {
  soumettre: 'Demande déposée',
  instruire: 'Instruction ouverte',
  'demander-complement': 'Complément demandé',
  completer: 'Demande complétée',
  refuser: 'Demande refusée',
  accorder: 'NNO accordée',
};

function Badge({ statut, retard }: { statut: StatutDemandeNno; retard?: boolean }) {
  const c = COULEUR_STATUT_NNO[statut];
  return (
    <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
      <span style={{ ...S.badge, background: c.bg, color: c.fg }}>{LIBELLE_STATUT_NNO[statut]}</span>
      {retard && <span style={{ ...S.badge, background: '#FEE2E2', color: '#991B1B' }}>⏰ En retard</span>}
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
    nnoApi.liste().then(setDemandes).catch((e) => setErreur(msgErreur(e, 'Chargement impossible.')));
  }, []);

  if (erreur) return <div style={S.erreur}>{erreur}</div>;
  if (!demandes) return <div style={S.vide}>Chargement…</div>;
  const visibles = filtre === 'ouvertes' ? demandes.filter((d) => STATUTS_OUVERTS.includes(d.statut)) : demandes;
  const gere = can('nno:manage');
  const compte = (f: (d: DemandeNno) => boolean) => demandes.filter(f).length;

  return (
    <div style={S.page}>
      <div style={S.entete}>
        <div>
          <h1 style={S.h1}>Demandes de NNO</h1>
          <div style={S.sous}>
            {gere
              ? 'Instruction des demandes de lettre de non-objection déposées par les entités.'
              : 'Demandes de votre entité. Pour en déposer une, ouvrez la fiche du projet concerné.'}
          </div>
        </div>
      </div>
      <div style={S.kpis}>
        <Kpi label={gere ? 'À instruire' : 'En cours au DSO'} valeur={compte((d) => d.statut === 'soumise' || d.statut === 'en_instruction')} />
        <Kpi label="Complément demandé" valeur={compte((d) => d.statut === 'complement_demande')} couleur="#9A3412" />
        <Kpi label="En retard" valeur={compte((d) => d.en_retard)} couleur="#991B1B" />
        <Kpi label="Accordées" valeur={compte((d) => d.statut === 'accordee')} couleur="#15803D" />
      </div>
      <div style={S.card}>
        <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
          {(['ouvertes', 'toutes'] as const).map((f) => (
            <button key={f} onClick={() => setFiltre(f)} style={{ ...S.onglet, ...(filtre === f ? S.ongletActif : {}) }}>
              {f === 'ouvertes' ? 'En cours' : 'Toutes'}
            </button>
          ))}
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={S.table}>
            <thead>
              <tr>{['N°', 'Projet', 'Entité', 'Statut', 'Montant', 'Déposée le', 'Échéance'].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr>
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
                    {STATUTS_OUVERTS.includes(d.statut) && d.statut !== 'complement_demande' ? formatDate(d.echeance) : '—'}
                  </td>
                </tr>
              ))}
              {visibles.length === 0 && <tr><td style={S.td} colSpan={7}>Aucune demande.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Kpi({ label, valeur, couleur = '#0F172A' }: { label: string; valeur: number; couleur?: string }) {
  return (
    <div style={S.kpi}>
      <div style={{ ...S.kpiVal, color: couleur }}>{valeur}</div>
      <div style={S.kpiLabel}>{label}</div>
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
      <label style={S.label}>Objet de la demande *
        <input style={S.input} value={c.objet} onChange={maj('objet')} required minLength={5} maxLength={300} />
      </label>
      <div style={S.grille}>
        <label style={S.label}>Montant demandé (USD) *
          <input style={S.input} type="number" min={0} step="any" value={c.montant_demande} onChange={maj('montant_demande')} required />
        </label>
        <label style={S.label}>Entité accréditée
          <input style={S.input} value={c.entite_accreditee} onChange={maj('entite_accreditee')} maxLength={200} placeholder="ex. FAO, PNUD" />
        </label>
      </div>
      <label style={S.label}>Justification *
        <textarea style={{ ...S.input, minHeight: 90 }} value={c.justification} onChange={maj('justification')} required minLength={10} maxLength={5000} />
      </label>
      <label style={S.label}>Dossier joint (PDF, 10 Mo max., facultatif)
        <input type="file" accept="application/pdf" onChange={(e) => setPiece(e.target.files?.[0] ?? null)} />
      </label>
      <div><button type="submit" disabled={enCours} style={{ ...S.bouton, background: '#1A5276' }}>{libelleBouton}</button></div>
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
      toast.succes(`Demande ${d.numero} déposée : le DSO est notifié.`);
      nav(`/nno/${d.id}`, { replace: true });
    } catch (e) { toast.erreur(msgErreur(e, 'Dépôt impossible.')); }
    finally { setEnCours(false); }
  }

  if (!projetId) return <div style={S.erreur}>Projet non précisé : ouvrez la demande depuis la fiche du projet.</div>;
  return (
    <div style={S.page}>
      <Link to={`/projets/${projetId}`} style={S.retour}>← Retour au projet</Link>
      <h1 style={S.h1}>Demande de lettre de non-objection</h1>
      <div style={S.sous}>{projet ? `${projet.code_projet} — ${projet.nom}` : 'Chargement du projet…'}</div>
      <div style={S.card}>
        <FormulaireDemande
          enCours={enCours} libelleBouton="Déposer la demande" onValider={deposer}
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
    nnoApi.detail(id).then(setData).catch((e) => setErreur(msgErreur(e, 'Demande introuvable.')));
  }, [id]);
  useEffect(() => charger(), [charger]);

  async function agir(fn: () => Promise<unknown>, succes: string) {
    setEnCours(true);
    try { await fn(); toast.succes(succes); charger(); }
    catch (e) { toast.erreur(msgErreur(e, 'Action refusée.')); }
    finally { setEnCours(false); }
  }
  async function avecMotif(action: 'demander-complement' | 'refuser') {
    const r = await toast.confirmer({
      titre: action === 'refuser' ? 'Refuser la demande' : 'Demander un complément',
      message: action === 'refuser'
        ? 'La demande sera close. L’entité pourra en déposer une nouvelle.'
        : 'La demande est renvoyée à l’entité, qui la complète puis la soumet à nouveau.',
      danger: action === 'refuser', champMotif: true, motifLabel: 'Motif (obligatoire, communiqué à l’entité)',
      labelConfirmer: action === 'refuser' ? 'Refuser' : 'Demander le complément',
    });
    if (!r.ok || !r.motif) return;
    await agir(() => nnoApi.transition(id, action, r.motif), action === 'refuser' ? 'Demande refusée.' : 'Complément demandé à l’entité.');
  }
  async function accorder(fichier?: File | null) {
    if (!fichier) return;
    const r = await toast.confirmer({
      titre: 'Accorder la NNO',
      message: `Téléverser « ${fichier.name} » comme lettre signée ? La NNO du projet sera validée.`,
      labelConfirmer: 'Accorder',
    });
    if (!r.ok) return;
    await agir(() => nnoApi.accorder(id, fichier), 'NNO accordée : lettre signée enregistrée.');
  }

  if (erreur) return <div style={S.erreur}>{erreur}</div>;
  if (!data) return <div style={S.vide}>Chargement…</div>;
  const { demande: d, evenements, bailleurs, droits } = data;
  const ouverte = STATUTS_OUVERTS.includes(d.statut);

  return (
    <div style={S.page}>
      <Link to="/nno" style={S.retour}>← Demandes de NNO</Link>
      <div style={S.entete}>
        <div>
          <h1 style={S.h1}>{d.numero}</h1>
          <div style={S.sous}>
            <Link to={`/projets/${d.projet_id}`} style={S.lien}>{d.code_projet}</Link> — {d.projet_nom} · {d.entite ?? '—'}
          </div>
        </div>
        <Badge statut={d.statut} retard={d.en_retard} />
      </div>

      {d.motif && (d.statut === 'complement_demande' || d.statut === 'refusee') && (
        <div style={d.statut === 'refusee' ? S.erreur : S.alerte}>
          <b>{d.statut === 'refusee' ? 'Motif du refus' : 'Complément demandé par le DSO'} :</b> {d.motif}
        </div>
      )}

      <div style={S.card}>
        <div style={S.titre}>Demande</div>
        <Ligne k="Objet" v={d.objet} />
        <Ligne k="Montant demandé" v={formatMontant(d.montant_demande)} />
        <Ligne k="Entité accréditée" v={d.entite_accreditee ?? '—'} />
        <Ligne k="Bailleurs du projet" v={bailleurs.map((b) => `${b.code}${b.principal ? ' (principal)' : ''}${b.nno_requise ? ' · NNO' : ''}`).join(', ') || '—'} />
        <Ligne k="Justification" v={d.justification} />
        <Ligne k="Déposée le" v={`${formatDate(d.soumise_le)} par ${d.demandeur ?? '—'}`} />
        {ouverte && d.statut !== 'complement_demande' && <Ligne k="Échéance d’instruction" v={formatDate(d.echeance)} />}
        {d.instructeur && <Ligne k="Instruite par" v={d.instructeur} />}
        {d.decide_le && <Ligne k="Décision le" v={formatDate(d.decide_le)} />}
        <div style={S.actions}>
          {d.a_piece_jointe && <button style={{ ...S.bouton, background: '#5D6D7E' }} onClick={() => nnoApi.ouvrirPiece(d.id).catch((e) => toast.erreur(msgErreur(e, 'Ouverture impossible.')))}>Dossier joint (PDF)</button>}
          {d.a_lettre && <button style={{ ...S.bouton, background: '#1E8449' }} onClick={() => nnoApi.ouvrirLettre(d.id).catch((e) => toast.erreur(msgErreur(e, 'Ouverture impossible.')))}>Lettre signée (PDF)</button>}
        </div>
      </div>

      {droits.gerer && ouverte && (
        <div style={S.card}>
          <div style={S.titre}>Instruction (DSO)</div>
          <div style={S.actions}>
            {d.statut === 'soumise' && (
              <button disabled={enCours} style={{ ...S.bouton, background: '#1A5276' }} onClick={() => agir(() => nnoApi.transition(id, 'instruire'), 'Instruction ouverte.')}>Ouvrir l’instruction</button>
            )}
            {d.statut !== 'complement_demande' && (
              <>
                <a href={`/nno/${d.id}/lettre`} target="_blank" rel="noopener" style={{ ...S.bouton, background: '#5D6D7E', textDecoration: 'none' }}>Préparer la lettre (imprimable)</a>
                <label style={{ ...S.bouton, background: '#1E8449' }}>
                  Accorder — téléverser la lettre signée (PDF)
                  <input type="file" accept="application/pdf" style={{ display: 'none' }} disabled={enCours}
                    onChange={(e) => { accorder(e.target.files?.[0]); e.target.value = ''; }} />
                </label>
                <button disabled={enCours} style={{ ...S.bouton, background: '#B9770E' }} onClick={() => avecMotif('demander-complement')}>Demander un complément</button>
              </>
            )}
            <button disabled={enCours} style={{ ...S.bouton, background: '#922B21' }} onClick={() => avecMotif('refuser')}>Refuser</button>
          </div>
          <div style={S.petit}>
            Imprimez la lettre pré-remplie, faites-la signer, puis téléversez le PDF signé : la demande est accordée et la NNO du projet validée.
          </div>
        </div>
      )}

      {droits.completer && (
        <div style={S.card}>
          <div style={S.titre}>Compléter la demande</div>
          <FormulaireDemande
            enCours={enCours} libelleBouton="Soumettre à nouveau"
            initial={{ objet: d.objet, montant_demande: String(d.montant_demande), entite_accreditee: d.entite_accreditee ?? '', justification: d.justification }}
            onValider={(c, piece) => agir(() => nnoApi.transition(id, 'completer', undefined, c, piece), 'Demande complétée et soumise à nouveau au DSO.')}
          />
        </div>
      )}

      <div style={S.card}>
        <div style={S.titre}>Historique</div>
        <table style={S.table}>
          <thead><tr>{['Date', 'Étape', 'Par', 'Commentaire'].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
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
export function NnoLettrePage() {
  const { id } = useParams();
  const [data, setData] = useState<DetailNno | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  useEffect(() => {
    if (id) nnoApi.detail(id).then(setData).catch((e) => setErreur(msgErreur(e, 'Demande introuvable.')));
  }, [id]);

  if (erreur) return <div style={S.erreur}>{erreur}</div>;
  if (!data) return <div style={S.vide}>Chargement…</div>;
  const d = data.demande;
  const destinataires = data.bailleurs.filter((b) => b.nno_requise).map((b) => b.nom);
  const aujourdhui = new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <div style={S.fondLettre}>
      <style>{'article p { margin: 0 0 12px; } @media print { .no-print { display: none !important; } body { background: #fff; } @page { size: A4; margin: 18mm; } }'}</style>
      <div className="no-print" style={S.barreLettre}>
        <span>Modèle pré-rempli à relire, imprimer, signer puis téléverser sur la demande {d.numero}.</span>
        <button style={{ ...S.bouton, background: '#1A5276' }} onClick={() => window.print()}>Imprimer</button>
      </div>
      <article style={S.lettre}>
        <header style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 28 }}>
          <div style={{ fontSize: 12, lineHeight: 1.5 }}>
            <b>RÉPUBLIQUE GABONAISE</b><br />Union – Travail – Justice<br /><br />
            <b>Autorité Nationale Désignée (AND)</b><br />auprès du Fonds vert pour le climat (GCF)
          </div>
          <div style={{ fontSize: 12, textAlign: 'right' }}>Libreville, le {aujourdhui}<br /><br />Réf. : {d.numero}</div>
        </header>
        <div style={{ fontSize: 13, marginBottom: 20 }}>
          À l’attention de : {destinataires.length ? destinataires.join(', ') : '……………………'}
          {d.entite_accreditee ? <><br />Entité accréditée : {d.entite_accreditee}</> : null}
        </div>
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 18 }}>Objet : Lettre de non-objection — {d.projet_nom} ({d.code_projet})</div>
        <div style={{ fontSize: 13, lineHeight: 1.7, textAlign: 'justify' }}>
          <p>Madame, Monsieur,</p>
          <p>
            Nous faisons référence à la demande {d.numero} déposée le {formatDate(d.soumise_le)} par {d.entite ?? 'l’entité porteuse'} pour le
            projet « {d.projet_nom} » ({d.code_projet}), d’un montant de {formatMontant(d.montant_demande)}.
          </p>
          <p>
            En qualité d’Autorité Nationale Désignée de la République Gabonaise, nous confirmons que nous n’avons pas d’objection
            à ce projet, et que celui-ci est conforme aux priorités, stratégies et plans nationaux en matière de climat, notamment la
            Contribution Déterminée au niveau National.
          </p>
          <p>Objet de la demande : {d.objet}.</p>
          <p>Nous vous prions d’agréer, Madame, Monsieur, l’expression de notre haute considération.</p>
        </div>
        <div style={{ marginTop: 56, marginLeft: '55%', fontSize: 13 }}>
          Pour l’Autorité Nationale Désignée<br /><br /><br /><br />
          Nom, fonction, signature et cachet
        </div>
      </article>
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  page: { display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 1100 },
  entete: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' },
  h1: { fontSize: 20, fontWeight: 700, color: '#0F172A', margin: 0 },
  sous: { fontSize: 12, color: '#64748B', marginTop: 4 },
  retour: { fontSize: 12, color: '#1A5276', textDecoration: 'none' },
  card: { background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 12, padding: '1.25rem 1.5rem', boxShadow: '0 1px 3px rgba(0,0,0,0.02)' },
  titre: { fontSize: 13, fontWeight: 700, color: '#0F172A', margin: '0 0 10px', paddingBottom: 6, borderBottom: '1px solid #E2E8F0' },
  kpis: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 },
  kpi: { background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 10, padding: '12px 14px' },
  kpiVal: { fontSize: 22, fontWeight: 700, fontVariantNumeric: 'tabular-nums' },
  kpiLabel: { fontSize: 11, color: '#64748B', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.3px' },
  onglet: { padding: '5px 12px', borderRadius: 6, fontSize: 12, fontWeight: 600, color: '#475569', background: '#F8FAFC', border: '1px solid #E2E8F0', cursor: 'pointer' },
  ongletActif: { background: '#E0F2FE', color: '#0369A1', borderColor: '#BAE6FD' },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 12 },
  th: { padding: '9px 10px', textAlign: 'left', fontWeight: 600, color: '#475569', borderBottom: '1px solid #E2E8F0', background: '#F8FAFC', fontSize: 11, textTransform: 'uppercase', whiteSpace: 'nowrap' },
  td: { padding: '9px 10px', borderBottom: '1px solid #F1F5F9', verticalAlign: 'top', color: '#0F172A' },
  tdNum: { padding: '9px 10px', borderBottom: '1px solid #F1F5F9', verticalAlign: 'top', textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' },
  petit: { fontSize: 11, color: '#64748B', marginTop: 6 },
  lien: { color: '#1A5276', fontWeight: 600, textDecoration: 'none' },
  badge: { fontSize: 11, fontWeight: 700, padding: '3px 9px', borderRadius: 999, whiteSpace: 'nowrap' },
  ligne: { display: 'grid', gridTemplateColumns: 'minmax(140px, 200px) 1fr', gap: 10, fontSize: 13, padding: '5px 0', borderBottom: '1px dashed #F1F5F9' },
  cle: { color: '#64748B', fontWeight: 600 },
  actions: { display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 },
  bouton: { fontSize: 12, padding: '8px 14px', borderRadius: 6, border: 'none', color: '#fff', cursor: 'pointer', fontWeight: 600, display: 'inline-block' },
  form: { display: 'flex', flexDirection: 'column', gap: 10 },
  grille: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 },
  label: { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 600, color: '#334155' },
  input: { padding: '8px 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 13, fontFamily: 'inherit', fontWeight: 400 },
  erreur: { padding: '10px 14px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', borderRadius: 8, fontSize: 13 },
  alerte: { padding: '10px 14px', background: '#FFF7ED', border: '1px solid #FED7AA', color: '#9A3412', borderRadius: 8, fontSize: 13 },
  vide: { padding: 20, color: '#64748B', fontSize: 13 },
  fondLettre: { background: '#E5E7EB', minHeight: '100vh', padding: '20px 0' },
  barreLettre: { maxWidth: '210mm', margin: '0 auto 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, fontSize: 12, color: '#334155' },
  lettre: { background: '#fff', maxWidth: '210mm', minHeight: '270mm', margin: '0 auto', padding: '20mm 18mm', boxSizing: 'border-box', color: '#111', fontFamily: 'Georgia, "Times New Roman", serif' },
};
