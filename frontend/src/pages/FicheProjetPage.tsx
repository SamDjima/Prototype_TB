import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend,
  type ChartOptions,
} from 'chart.js';
import { Line } from 'react-chartjs-2';
import { projetsApi, type ProjetDetail, type SuiviHisto, type ActionWorkflow } from '../api/projets';
import { adminApi } from '../api/admin';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../components/Toast';
import { WorkflowSteps, StatutBadge, STATUT_LABELS, ETAPES_PROJET } from '../components/WorkflowSteps';
import { Jauge, tauxDecaissement } from '../components/Jauge';
import { formatMontant, formatNombre, formatDate } from '../lib/format';
import { DateFin } from '../components/DateFin';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend);
const enM = (v: number | string) => Math.round((Number(v) / 1_000_000) * 10) / 10;
const optCourbe: ChartOptions<'line'> = {
  responsive: true, maintainAspectRatio: false,
  plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } } },
  scales: { y: { beginAtZero: true } },
};

interface ActionDispo { action: ActionWorkflow; label: string; couleur: string; }
function actionsDisponibles(statut: string, can: (p: 'projet:validate:tech' | 'projet:validate:nat') => boolean): ActionDispo[] {
  const a: ActionDispo[] = [];
  if (statut === 'Brouillon' && can('projet:validate:tech')) a.push({ action: 'valider-tech', label: 'Valider tech.', couleur: '#1A5276' });
  if (statut === 'Validé tech.' && can('projet:validate:nat')) a.push({ action: 'valider-nat', label: 'Valider nat. + ID', couleur: '#6C3483' });
  if (statut === 'En attente NNO' && can('projet:validate:nat')) a.push({ action: 'valider-nat', label: 'Valider (NNO fournie)', couleur: '#6C3483' });
  if (statut === 'Validé nat.' && can('projet:validate:nat')) a.push({ action: 'publier', label: 'Publier', couleur: '#1E8449' });
  if ((statut === 'Validé tech.' || statut === 'En attente NNO' || statut === 'Validé nat.') && (can('projet:validate:tech') || can('projet:validate:nat')))
    a.push({ action: 'rejeter', label: 'Rejeter', couleur: '#922B21' });
  return a;
}

export function FicheProjetPage() {
  const { id } = useParams<{ id: string }>();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const toast = useToast();
  const [projet, setProjet] = useState<ProjetDetail | null>(null);
  const [suivis, setSuivis] = useState<SuiviHisto[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const actionsRef = useRef<HTMLDivElement>(null);

  const charger = useCallback(() => {
    if (!id) return;
    projetsApi.fiche(id)
      .then((d) => { setProjet(d.projet); setSuivis(d.suivis); })
      .catch((e) => setErreur(e?.response?.data?.error ?? 'Projet introuvable.'));
  }, [id]);
  useEffect(() => charger(), [charger]);

  // Le crayon (✏️) ouvre la fiche avec ?action=1 → on défile vers le panneau d'actions.
  useEffect(() => {
    if (projet && params.get('action')) actionsRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [projet, params]);

  async function agir(action: ActionWorkflow) {
    if (!id) return;
    let commentaire: string | undefined;
    if (action === 'rejeter') {
      const r = await toast.confirmer({ titre: 'Rejeter le projet', message: `Renvoyer « ${projet?.nom} » au brouillon ?`, danger: true, champMotif: true, motifLabel: 'Motif du rejet', labelConfirmer: 'Rejeter' });
      if (!r.ok) return;
      commentaire = r.motif;
    }
    setEnCours(true);
    try {
      await projetsApi.transition(id, action, commentaire);
      toast.succes('Projet mis à jour.');
      charger();
    } catch (e) {
      toast.erreur((e as { response?: { data?: { error?: string } } }).response?.data?.error ?? 'Action refusée.');
    } finally { setEnCours(false); }
  }
  async function uploadNno(file?: File | null) {
    if (!file || !id) return;
    try { await adminApi.uploadNno(id, file); toast.succes('Lettre NNO téléversée.'); charger(); }
    catch (e) { toast.erreur((e as { response?: { data?: { error?: string } } }).response?.data?.error ?? 'Échec de l’upload NNO.'); }
  }
  async function validerNno(valide: boolean) {
    if (!id) return;
    if (!valide) {
      const r = await toast.confirmer({ titre: 'Rejeter la NNO', message: 'Retirer la validation de la lettre NNO ?', danger: true, labelConfirmer: 'Rejeter' });
      if (!r.ok) return;
    }
    try { await adminApi.validerNno(id, valide); toast.succes(valide ? 'NNO validée.' : 'NNO rejetée.'); charger(); }
    catch { toast.erreur('Échec de la validation NNO.'); }
  }
  async function supprimer() {
    if (!id) return;
    const r = await toast.confirmer({ titre: 'Supprimer le projet', message: `Supprimer définitivement « ${projet?.nom} » ?`, danger: true, champMotif: true, labelConfirmer: 'Supprimer' });
    if (!r.ok || !r.motif) return;
    try { await adminApi.supprimerProjet(id, r.motif); toast.succes('Projet supprimé.'); nav('/registre'); }
    catch (e) { toast.erreur((e as { response?: { data?: { error?: string } } }).response?.data?.error ?? 'Suppression impossible.'); }
  }
  // Mise à jour opérationnelle d'une date (hors workflow) — BLOC 4. Relance en erreur
  // pour que l'éditeur inline reste ouvert si le serveur refuse.
  async function majDate(champ: 'date_debut' | 'date_fin_prevue', valeur: string) {
    if (!id) return;
    try {
      await projetsApi.majDates(id, { [champ]: valeur });
      toast.succes(
        champ === 'date_fin_prevue'
          ? 'Date de fin mise à jour — Journal d’audit enregistré.'
          : 'Date de début mise à jour — Journal d’audit enregistré.',
      );
      charger();
    } catch (e) {
      toast.erreur((e as { response?: { data?: { error?: string } } }).response?.data?.error ?? 'Échec de la mise à jour.');
      throw e;
    }
  }

  if (erreur) {
    return (
      <div style={S.card}>
        <div style={S.error}>{erreur}</div>
        <button style={S.retour} onClick={() => nav('/registre')}>← Retour au registre</button>
      </div>
    );
  }
  if (!projet) return <div style={{ color: '#888', padding: '1rem' }}>Chargement de la fiche…</div>;

  const taux = tauxDecaissement(projet.montant_decaisse, projet.montant_approuve);
  const actions = actionsDisponibles(projet.statut_registre, (p) => can(p));
  const peutNno = can('nno:manage') && projet.nno_requise;
  const peutSuppr = can('projet:delete');
  const peutEditerDates = can('projet:edit:dates');
  const aDesActions = actions.length > 0 || peutNno || peutSuppr;

  return (
    <>
      <button style={S.retour} onClick={() => nav('/registre')}>← Retour au registre</button>

      <div style={S.entete}>
        <div>
          <div style={{ fontSize: 11, color: '#888' }}>{projet.code_projet}</div>
          <h2 style={{ margin: '2px 0', fontSize: 18, color: '#1A5276' }}>{projet.nom}</h2>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
            <StatutBadge statut={projet.statut_registre} />
            <span style={S.chip}>{projet.secteur_nom}</span>
            <span style={S.chip}>{projet.province}</span>
            <span style={S.chip}>{projet.pipeline === 'actif_finance' ? 'Actif (financé)' : 'Amont (non financé)'}</span>
            {projet.est_fvc && <span style={{ ...S.chip, background: '#F4ECF7', color: '#6C3483' }}>FVC</span>}
            {projet.est_redd && <span style={{ ...S.chip, background: '#FDEDEC', color: '#922B21' }}>REDD+</span>}
            {projet.nno_requise && <span style={{ ...S.chip, background: '#FDEBD0', color: '#B9770E' }}>NNO {projet.nno_validee ? '✓ validée' : 'requise'}</span>}
          </div>
        </div>
        <div style={{ minWidth: 220 }}>
          <div style={{ fontSize: 11, color: '#888', marginBottom: 4 }}>Workflow de déclaration</div>
          <WorkflowSteps statut={projet.statut_registre} etapes={ETAPES_PROJET} />
        </div>
      </div>

      {projet.description && <div style={S.desc}>{projet.description}</div>}

      <div style={S.cols}>
        <div style={S.card}>
          <div style={S.titre}>Identification</div>
          <Ligne k="Code projet" v={projet.code_projet} />
          <Ligne k="Bailleur" v={projet.bailleur_nom ?? '—'} />
          <Ligne k="Institution déclarante" v={projet.institution_nom} />
          <Ligne k="Bénéficiaire" v={projet.beneficiaire ?? '—'} />
          <Ligne k="Type d'action" v={projet.type_action ?? '—'} />
          <Ligne k="Programme" v={projet.programme ?? '—'} />
          <Ligne k="Partenaire d'exécution" v={projet.partenaire_execution ?? '—'} />
          <Ligne k="Code partenaire" v={projet.code_partenaire ?? '—'} />
          <DateEditable
            label="Date de début"
            value={projet.date_debut}
            max={projet.date_fin_prevue ?? undefined}
            editable={peutEditerDates}
            onSave={(v) => majDate('date_debut', v)}
            render={() => <span style={{ fontWeight: 500, color: '#333' }}>{formatDate(projet.date_debut)}</span>}
          />
          <DateEditable
            label="Date de fin prévisionnelle"
            value={projet.date_fin_prevue}
            min={projet.date_debut ?? undefined}
            editable={peutEditerDates}
            onSave={(v) => majDate('date_fin_prevue', v)}
            render={() => <DateFin date={projet.date_fin_prevue} statutProjet={projet.statut_projet} prolonge={projet.prolonge} />}
          />
        </div>

        <div style={S.card}>
          <div style={S.titre}>Financement</div>
          <Ligne k="Engagé" v={formatMontant(projet.montant_engage)} />
          <Ligne k="Approuvé" v={formatMontant(projet.montant_approuve)} />
          <Ligne k="Décaissé" v={formatMontant(projet.montant_decaisse)} />
          <div style={{ margin: '8px 0' }}><Jauge pct={taux} large /></div>
          <div style={S.titre}>Référent projet</div>
          <Ligne k="Nom" v={projet.referent_nom ?? '—'} />
          <Ligne k="Contact" v={projet.referent_tel ?? '—'} />
          <Ligne k="Email" v={projet.referent_email ?? '—'} />
        </div>
      </div>

      {suivis.length > 0 && (
        <div style={S.card}>
          <div style={S.titre}>Évolution du décaissement trimestriel (M$)</div>
          <div style={{ height: 240 }}>
            <Line
              data={{
                labels: suivis.map((s) => `${s.trimestre} ${s.annee}`),
                datasets: [
                  { label: 'Décaissé (période)', data: suivis.map((s) => enM(s.decaissement_periode)), borderColor: '#1A5276', backgroundColor: '#1A5276', tension: 0.3 },
                  { label: 'Décaissé (cumulé)', data: suivis.map((s) => enM(s.decaissement_cumule)), borderColor: '#1E8449', backgroundColor: '#1E8449', tension: 0.3 },
                ],
              }}
              options={optCourbe}
            />
          </div>
        </div>
      )}

      <div style={S.card}>
        <div style={S.titre}>Historique du suivi trimestriel · {suivis.length}</div>
        <table style={S.table}>
          <thead><tr>{['Période', 'Statut', 'Décaissé (période)', 'Cumulé', 'Avanc.', 'CO₂ (t)', 'Bénéf.'].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
          <tbody>
            {suivis.map((s) => (
              <tr key={s.id}>
                <td style={S.td}>{s.trimestre} {s.annee}</td>
                <td style={S.td}><span style={S.miniBadge}>{STATUT_LABELS[s.statut] ?? s.statut}</span></td>
                <td style={S.td}>{formatMontant(s.decaissement_periode, true)}</td>
                <td style={S.td}>{formatMontant(s.decaissement_cumule, true)}</td>
                <td style={S.td}>{Number(s.avancement_pct)}%</td>
                <td style={S.td}>{formatNombre(s.co2_evite_tco2 ?? 0)}</td>
                <td style={S.td}>{formatNombre(s.beneficiaires_directs ?? 0)}</td>
              </tr>
            ))}
            {suivis.length === 0 && <tr><td style={S.td} colSpan={7}>Aucun rapport de suivi pour ce projet.</td></tr>}
          </tbody>
        </table>
      </div>

      {/* Résultats & Documentation (BLOC 1) — masqué si les trois champs sont vides */}
      {(projet.resultats_attendus || projet.recommandations || projet.sources_biblio) && (
        <div style={S.card}>
          <div style={S.titre}>Résultats & Documentation</div>
          {projet.resultats_attendus && <BlocTexte k="Résultats attendus" v={projet.resultats_attendus} />}
          {projet.recommandations && <BlocTexte k="Recommandations" v={projet.recommandations} />}
          {projet.sources_biblio && <BlocTexte k="Sources / Bibliographie" v={projet.sources_biblio} />}
        </div>
      )}

      {/* Panneau d'actions contextuel (Mod 6) — selon profil et statut */}
      {aDesActions && (
        <div style={{ ...S.card, borderColor: '#AED6F1' }} ref={actionsRef}>
          <div style={S.titre}>Actions disponibles</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {actions.map((act) => (
              <button key={act.action} disabled={enCours} onClick={() => agir(act.action)} style={{ ...S.actionBtn, background: act.couleur }}>
                {act.label}
              </button>
            ))}
            {peutNno && (
              <>
                <label style={{ ...S.actionBtn, background: '#5D6D7E' }}>
                  Téléverser NNO (PDF)
                  <input type="file" accept="application/pdf" style={{ display: 'none' }} onChange={(e) => uploadNno(e.target.files?.[0])} />
                </label>
                <button style={{ ...S.actionBtn, background: projet.nno_validee ? '#922B21' : '#1E8449' }} onClick={() => validerNno(!projet.nno_validee)}>
                  {projet.nno_validee ? 'Rejeter NNO' : 'Valider NNO'}
                </button>
              </>
            )}
            {peutSuppr && <button style={{ ...S.actionBtn, background: '#922B21' }} onClick={supprimer}>Supprimer</button>}
          </div>
        </div>
      )}
    </>
  );
}

function Ligne({ k, v }: { k: string; v: string }) {
  return (
    <div style={S.ligne}>
      <span style={{ color: '#888' }}>{k}</span>
      <span style={{ fontWeight: 500, color: '#333', textAlign: 'right' }}>{v}</span>
    </div>
  );
}

// Ligne avec édition inline d'une date (BLOC 4) : ✏️ → date picker + ✅ Confirmer / ✗ Annuler.
function DateEditable({
  label, value, min, max, editable, onSave, render,
}: {
  label: string;
  value: string | null;
  min?: string;
  max?: string;
  editable: boolean;
  onSave: (v: string) => Promise<void>;
  render: () => React.ReactNode;
}) {
  const [edit, setEdit] = useState(false);
  const [val, setVal] = useState(value ?? '');
  const [busy, setBusy] = useState(false);

  if (!edit) {
    return (
      <div style={S.ligne}>
        <span style={{ color: '#888' }}>{label}</span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          {render()}
          {editable && (
            <button title="Modifier la date" onClick={() => { setVal(value ?? ''); setEdit(true); }} style={S.editBtn}>✏️</button>
          )}
        </span>
      </div>
    );
  }
  return (
    <div style={S.ligne}>
      <span style={{ color: '#888' }}>{label}</span>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <input type="date" value={val} min={min} max={max} onChange={(e) => setVal(e.target.value)} style={S.dateInput} />
        <button
          disabled={busy || !val}
          title="Confirmer"
          onClick={async () => { setBusy(true); try { await onSave(val); setEdit(false); } catch { /* garde l'éditeur ouvert */ } finally { setBusy(false); } }}
          style={{ ...S.iconBtn, color: '#1E8449' }}
        >✅</button>
        <button disabled={busy} title="Annuler" onClick={() => { setVal(value ?? ''); setEdit(false); }} style={{ ...S.iconBtn, color: '#922B21' }}>✗</button>
      </span>
    </div>
  );
}

function BlocTexte({ k, v }: { k: string; v: string }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ fontSize: 11, color: '#888', fontWeight: 600, marginBottom: 3 }}>{k}</div>
      <div style={{ fontSize: 13, color: '#444', lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{v}</div>
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  retour: { background: 'transparent', border: 'none', color: '#0369A1', cursor: 'pointer', fontSize: 12, fontWeight: 600, marginBottom: 12, padding: 0 },
  entete: { display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 12, padding: '1.25rem 1.5rem', marginBottom: '.85rem', boxShadow: '0 1px 3px rgba(0,0,0,0.02)' },
  chip: { fontSize: 11, padding: '3px 10px', borderRadius: 6, fontWeight: 600, background: '#F0F9FF', color: '#0369A1', border: '1px solid #BAE6FD' },
  desc: { background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 10, padding: '12px 16px', fontSize: 13, color: '#334155', marginBottom: '.85rem', lineHeight: 1.6, boxShadow: '0 1px 2px rgba(0,0,0,0.02)' },
  cols: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 14, marginBottom: '.85rem' },
  card: { background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 12, padding: '1.25rem 1.5rem', marginBottom: '.85rem', boxShadow: '0 1px 3px rgba(0,0,0,0.02)' },
  titre: { fontSize: 13, fontWeight: 700, color: '#0F172A', margin: '4px 0 10px', paddingBottom: 6, borderBottom: '1px solid #E2E8F0' },
  ligne: { display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 12, padding: '6px 0', borderBottom: '1px solid #F1F5F9' },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 12 },
  th: { padding: '10px 10px', textAlign: 'left', fontWeight: 600, color: '#475569', borderBottom: '1px solid #E2E8F0', background: '#F8FAFC', fontSize: 11, whiteSpace: 'nowrap', textTransform: 'uppercase', letterSpacing: '0.3px' },
  td: { padding: '10px 10px', borderBottom: '1px solid #F1F5F9', color: '#0F172A' },
  miniBadge: { fontSize: 11, padding: '2px 8px', borderRadius: 6, fontWeight: 600, background: '#F1F5F9', color: '#475569', whiteSpace: 'nowrap' },
  actionBtn: { fontSize: 12, padding: '8px 16px', borderRadius: 6, border: 'none', color: '#fff', cursor: 'pointer', fontWeight: 600, display: 'inline-block' },
  error: { padding: '10px 14px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', borderRadius: 8, fontSize: 13, marginBottom: 12 },
  editBtn: { background: 'transparent', border: 'none', cursor: 'pointer', fontSize: 12, padding: 0, lineHeight: 1 },
  iconBtn: { background: 'transparent', border: 'none', cursor: 'pointer', fontSize: 13, padding: 0, lineHeight: 1 },
  dateInput: { padding: '4px 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, fontFamily: 'inherit' },
};
