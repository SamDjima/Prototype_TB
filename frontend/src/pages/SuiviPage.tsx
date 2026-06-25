import { Fragment, useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  suiviApi,
  type SuiviRapport,
  type ProjetSuivable,
  type ActionSuivi,
  type NouveauSuivi,
  type RapportDetail,
  type HistoStatut,
} from '../api/suivi';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../components/Toast';
import { StatutBadge, STATUT_LABELS } from '../components/WorkflowSteps';
import { ActionsIcones } from '../components/ActionsIcones';
import { Jauge } from '../components/Jauge';

const TRIMESTRES = ['T1', 'T2', 'T3', 'T4'] as const;
const fmt = (v: string | number | null) => (v == null ? '—' : Number(v).toLocaleString('fr-FR'));

interface ActionDispo {
  action: ActionSuivi;
  label: string;
  couleur: string;
}

type CanSuivi = (p: 'suivi:create' | 'suivi:validate:pf' | 'suivi:validate:dso') => boolean;

function actionsDisponibles(statut: string, can: CanSuivi): ActionDispo[] {
  const a: ActionDispo[] = [];
  // Soumission par l'auteur (brouillon ou rapport rejeté à corriger).
  if ((statut === 'brouillon' || statut === 'rejete') && can('suivi:create')) {
    a.push({ action: 'soumettre', label: 'Soumettre', couleur: '#1A5276' });
  }
  // Validation niveau Point focal (pipeline CS → PF → DSO).
  if (statut === 'soumis_point_focal' && can('suivi:validate:pf')) {
    a.push({ action: 'valider-pf', label: 'Valider (PF)', couleur: '#1A5276' });
    a.push({ action: 'rejeter', label: 'Rejeter', couleur: '#922B21' });
  }
  // Validation DSO.
  if (statut === 'soumis_dso' && can('suivi:validate:dso')) {
    a.push({ action: 'valider-dso', label: 'Valider DSO', couleur: '#6C3483' });
    a.push({ action: 'rejeter', label: 'Rejeter', couleur: '#922B21' });
  }
  // Archivage (immuable).
  if (statut === 'valide_dso' && can('suivi:validate:dso')) {
    a.push({ action: 'archiver', label: 'Archiver', couleur: '#1E8449' });
  }
  return a;
}

const STATUTS_SUIVI = ['brouillon', 'soumis_point_focal', 'soumis_dso', 'valide_dso', 'rejete', 'archive'];

// Filtre statut par défaut selon le rôle (Bloc 3) — modifiable ensuite.
function statutParDefaut(role?: string): string {
  if (role === 'dso') return 'soumis_dso';
  if (role === 'point_focal') return 'soumis_point_focal';
  return '';
}

export function SuiviPage() {
  const { can, user } = useAuth();
  const toast = useToast();
  const [suivis, setSuivis] = useState<SuiviRapport[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null); // rapport dont le panneau d'actions est ouvert
  const [detailId, setDetailId] = useState<string | null>(null); // rapport affiché en modal (Bug critique 2)
  const [fTrim, setFTrim] = useState('');
  const [fAnnee, setFAnnee] = useState('');
  const [fStatut, setFStatut] = useState(() => statutParDefaut(user?.role));
  const [fProjet, setFProjet] = useState('');

  const charger = useCallback(() => {
    suiviApi
      .liste()
      .then((d) => setSuivis(d.suivis))
      .catch(() => setErreur('Impossible de charger les rapports de suivi.'));
  }, []);
  useEffect(() => charger(), [charger]);

  async function agir(s: SuiviRapport, action: ActionSuivi) {
    setErreur(null);
    let commentaire: string | undefined;
    if (action === 'rejeter') {
      const r = await toast.confirmer({
        titre: 'Rejeter le rapport',
        message: `Renvoyer le rapport ${s.trimestre} ${s.annee} de « ${s.projet_nom} » à son auteur ?`,
        danger: true,
        champMotif: true,
        motifLabel: 'Motif du rejet (transmis à l’auteur)',
        labelConfirmer: 'Rejeter',
      });
      if (!r.ok) return;
      commentaire = r.motif;
    }
    setEnCours(s.id + action);
    try {
      await suiviApi.transition(s.id, action, commentaire);
      toast.succes('Rapport mis à jour.');
      charger();
    } catch (e) {
      const err = e as { response?: { data?: { error?: string } } };
      const msg = err.response?.data?.error ?? 'Action refusée.';
      setErreur(msg);
      toast.erreur(msg);
    } finally {
      setEnCours(null);
    }
  }

  const canV: CanSuivi = (p) => can(p);

  const anneesDispo = [...new Set(suivis.map((s) => s.annee))].sort();
  const projetsDispo = [...new Map(suivis.map((s) => [s.projet_id, s.projet_nom])).entries()];
  const suivisFiltres = suivis.filter((s) =>
    (!fTrim || s.trimestre === fTrim) &&
    (!fAnnee || String(s.annee) === fAnnee) &&
    (!fStatut || s.statut === fStatut) &&
    (!fProjet || s.projet_id === fProjet),
  );
  const filtreActif = !!(fTrim || fAnnee || fStatut || fProjet);
  const resetFiltres = () => { setFTrim(''); setFAnnee(''); setFStatut(''); setFProjet(''); };
  // Colonne Actions toujours présente : 👁️ ouvre la fiche projet ; ✏️ déplie les actions.

  return (
    <>
      <div style={S.notice}>
        <strong>Workflow 2 — Suivi trimestriel</strong> · Brouillon → Soumis (Point focal) → Soumis (DSO) →
        Validé DSO → Archivé (immuable). Le <strong>Référent</strong> initie le suivi puis le soumet au
        Point focal ; le Point focal peut aussi soumettre directement au DSO. Notifications J-30 / J-25 / J-15.
      </div>

      {can('suivi:create') && <FormulaireSaisie onCree={charger} />}

      <div style={S.card}>
        <div style={S.cardTitle}>Rapports de suivi · {suivisFiltres.length}{filtreActif ? ` / ${suivis.length}` : ''}</div>
        {/* Filtres (§5) */}
        <div style={S.filtres}>
          <select style={S.fSelect} value={fTrim} onChange={(e) => setFTrim(e.target.value)}>
            <option value="">Trimestre</option>
            {['T1', 'T2', 'T3', 'T4'].map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <select style={S.fSelect} value={fAnnee} onChange={(e) => setFAnnee(e.target.value)}>
            <option value="">Année</option>
            {anneesDispo.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
          <select style={S.fSelect} value={fStatut} onChange={(e) => setFStatut(e.target.value)}>
            <option value="">Statut</option>
            {STATUTS_SUIVI.map((s) => <option key={s} value={s}>{STATUT_LABELS[s] ?? s}</option>)}
          </select>
          <select style={{ ...S.fSelect, maxWidth: 220 }} value={fProjet} onChange={(e) => setFProjet(e.target.value)}>
            <option value="">Tous les projets</option>
            {projetsDispo.map(([id, nom]) => <option key={id} value={id}>{nom}</option>)}
          </select>
          {filtreActif && <button style={S.resetBtn} onClick={resetFiltres}>Réinitialiser ×</button>}
        </div>
        {erreur && <div style={S.error}>{erreur}</div>}
        <table style={S.table}>
          <thead>
            <tr>
              {['Projet', 'Période', 'Décaissé (période)', 'Cumulé', 'MRV CO₂', 'Progression', 'Statut', 'Actions'].map(
                (h) => <th key={h} style={S.th}>{h}</th>,
              )}
            </tr>
          </thead>
          <tbody>
            {suivisFiltres.map((s) => {
              const actions = actionsDisponibles(s.statut, canV);
              return (
                <Fragment key={s.id}>
                  <tr>
                    <td style={S.td}>
                      <div>{s.projet_nom}</div>
                      <div style={{ fontSize: 10, color: '#888' }}>{s.code_projet}</div>
                    </td>
                    <td style={S.td}>{s.trimestre} {s.annee}</td>
                    <td style={S.td}>${fmt(s.decaissement_periode)}</td>
                    <td style={S.td}>${fmt(s.decaissement_cumule)}</td>
                    <td style={S.td}>{fmt(s.co2_evite_tco2)} t</td>
                    <td style={S.td}><Jauge pct={Number(s.avancement_pct)} /></td>
                    <td style={S.td}><StatutBadge statut={s.statut} /></td>
                    <td style={S.td}>
                      <ActionsIcones
                        onVoir={() => setDetailId(s.id)}
                        onModifier={() => setSel(sel === s.id ? null : s.id)}
                        peutModifier={actions.length > 0}
                        titreVoir="Voir le rapport"
                        titreModifier="Actions de suivi"
                      />
                    </td>
                  </tr>
                  {sel === s.id && actions.length > 0 && (
                    <tr>
                      <td colSpan={8} style={{ ...S.td, background: '#F9FBFD' }}>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          <span style={{ fontSize: 11, color: '#888' }}>Actions disponibles :</span>
                          {actions.map((act) => (
                            <button
                              key={act.action}
                              disabled={enCours === s.id + act.action}
                              onClick={() => agir(s, act.action)}
                              style={{ ...S.actionBtn, background: act.couleur }}
                            >
                              {enCours === s.id + act.action ? '…' : act.label}
                            </button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {suivisFiltres.length === 0 && (
              <tr>
                <td style={S.td} colSpan={8}>{suivis.length === 0 ? 'Aucun rapport de suivi visible.' : 'Aucun rapport ne correspond aux filtres.'}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {detailId && <RapportModal id={detailId} onClose={() => setDetailId(null)} />}
    </>
  );
}

// Détail complet d'un rapport de suivi (Bug critique 2) — modal.
function RapportModal({ id, onClose }: { id: string; onClose: () => void }) {
  const [data, setData] = useState<{ rapport: RapportDetail; historique: HistoStatut[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    suiviApi.detail(id).then(setData).catch((e) => setErr(e?.response?.data?.error ?? 'Rapport introuvable.'));
  }, [id]);
  const r = data?.rapport;
  return (
    <div style={S.overlay} onClick={onClose}>
      <div style={S.modal} onClick={(e) => e.stopPropagation()}>
        {err && <div style={S.error}>{err}</div>}
        {!data && !err && <div style={{ color: '#888' }}>Chargement…</div>}
        {r && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
              <div>
                <div style={{ fontSize: 11, color: '#888' }}>{r.code_projet}</div>
                <h3 style={{ margin: '2px 0', fontSize: 16, color: '#1A5276' }}>{r.projet_nom}</h3>
                <div style={{ fontSize: 12, color: '#555' }}>Rapport {r.trimestre} {r.annee} · <StatutBadge statut={r.statut} /></div>
              </div>
              <button style={S.fermer} onClick={onClose}>✕</button>
            </div>

            {r.statut === 'rejete' && r.commentaire_retour && (
              <div style={S.rejet}><strong>Motif du rejet :</strong> {r.commentaire_retour}</div>
            )}

            <div style={S.modalSec}>Financement</div>
            <div style={S.modalGrid}>
              <Info k="Décaissé (période)" v={`$${fmt(r.decaissement_periode)}`} />
              <Info k="Décaissé (cumulé)" v={`$${fmt(r.decaissement_cumule)}`} />
              <Info k="Avancement" v={`${Number(r.avancement_pct)}%`} />
            </div>

            <div style={S.modalSec}>Indicateurs MRV</div>
            <div style={S.modalGrid}>
              <Info k="CO₂ évité (t)" v={fmt(r.co2_evite_tco2)} />
              <Info k="Superficie (ha)" v={fmt(r.superficie_ha)} />
              <Info k="Bénéficiaires" v={fmt(r.beneficiaires_directs)} />
              <Info k="dont femmes" v={fmt(r.beneficiaires_femmes)} />
            </div>

            <div style={S.modalSec}>Narration / difficultés</div>
            <div style={{ fontSize: 12, color: '#555', whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>
              {r.difficultes || 'Aucune difficulté renseignée.'}
            </div>

            <div style={S.modalSec}>Historique des statuts</div>
            <table style={S.table}>
              <thead><tr>{['Date', 'Acteur', 'Action', 'Transition'].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
              <tbody>
                {data.historique.map((h, i) => (
                  <tr key={i}>
                    <td style={S.td}>{new Date(h.cree_le).toLocaleString('fr-FR')}</td>
                    <td style={S.td}>{[h.prenom, h.nom].filter(Boolean).join(' ') || 'Système'}</td>
                    <td style={S.td}>{h.action}</td>
                    <td style={S.td}>{[h.ancien_statut, h.nouveau_statut].filter(Boolean).join(' → ') || '—'}</td>
                  </tr>
                ))}
                {data.historique.length === 0 && <tr><td style={S.td} colSpan={4}>Aucun mouvement enregistré.</td></tr>}
              </tbody>
            </table>
          </>
        )}
      </div>
    </div>
  );
}

function Info({ k, v }: { k: string; v: string | number }) {
  return (
    <div>
      <div style={{ fontSize: 10, color: '#888' }}>{k}</div>
      <div style={{ fontSize: 13, fontWeight: 600, color: '#333' }}>{v}</div>
    </div>
  );
}

function FormulaireSaisie({ onCree }: { onCree: () => void }) {
  const [projets, setProjets] = useState<ProjetSuivable[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [succes, setSucces] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const annee = new Date().getFullYear();

  const [form, setForm] = useState<NouveauSuivi>({
    projet_id: '',
    annee,
    trimestre: 'T1',
    decaissement_periode: 0,
    avancement_pct: 0,
    difficultes: '',
    co2_evite_tco2: 0,
    superficie_ha: 0,
    beneficiaires_directs: 0,
  });

  useEffect(() => {
    suiviApi
      .suivables()
      .then((p) => {
        setProjets(p);
        if (p[0]) setForm((f) => ({ ...f, projet_id: p[0].id }));
      })
      .catch(() => setErreur('Impossible de charger les projets suivables.'));
  }, []);

  function set<K extends keyof NouveauSuivi>(k: K, v: NouveauSuivi[K]) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    setSucces(null);
    setEnvoi(true);
    try {
      await suiviApi.creer(form);
      setSucces('Rapport enregistré au statut Brouillon. Utilisez « Soumettre » pour lancer la validation.');
      onCree();
    } catch (e2) {
      const err = e2 as { response?: { data?: { error?: string } } };
      setErreur(err.response?.data?.error ?? 'Échec de la saisie.');
    } finally {
      setEnvoi(false);
    }
  }

  if (!projets.length) {
    return (
      <div style={S.card}>
        <div style={{ fontSize: 12, color: '#888' }}>
          {erreur ?? 'Aucun projet dans votre périmètre de suivi.'}
        </div>
      </div>
    );
  }

  return (
    <div style={S.card}>
      <div style={S.cardTitle}>Saisir un rapport trimestriel</div>
      <form onSubmit={submit}>
        <div style={S.grid}>
          <Field label="Projet" req full>
            <select style={S.input} value={form.projet_id} onChange={(e) => set('projet_id', e.target.value)}>
              {projets.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
            </select>
          </Field>
          <Field label="Année" req>
            <input type="number" style={S.input} value={form.annee} onChange={(e) => set('annee', Number(e.target.value))} />
          </Field>
          <Field label="Trimestre" req>
            <select style={S.input} value={form.trimestre} onChange={(e) => set('trimestre', e.target.value as NouveauSuivi['trimestre'])}>
              {TRIMESTRES.map((t) => <option key={t}>{t}</option>)}
            </select>
          </Field>
          <Field label="Décaissement période (USD)" req>
            <input type="number" min={0} style={S.input} value={form.decaissement_periode} onChange={(e) => set('decaissement_periode', Number(e.target.value))} />
          </Field>
          <Field label="Avancement global (%)" req>
            <input type="number" min={0} max={100} style={S.input} value={form.avancement_pct} onChange={(e) => set('avancement_pct', Number(e.target.value))} />
          </Field>
        </div>

        <div style={S.secTitle}>Indicateurs MRV</div>
        <div style={S.grid3}>
          <Field label="CO₂ évité (tCO₂)">
            <input type="number" min={0} style={S.input} value={form.co2_evite_tco2} onChange={(e) => set('co2_evite_tco2', Number(e.target.value))} />
          </Field>
          <Field label="Superficie (ha)">
            <input type="number" min={0} style={S.input} value={form.superficie_ha} onChange={(e) => set('superficie_ha', Number(e.target.value))} />
          </Field>
          <Field label="Bénéficiaires directs">
            <input type="number" min={0} style={S.input} value={form.beneficiaires_directs} onChange={(e) => set('beneficiaires_directs', Number(e.target.value))} />
          </Field>
        </div>

        <Field label="Difficultés rencontrées" full>
          <textarea style={{ ...S.input, height: 56, resize: 'vertical' }} value={form.difficultes} onChange={(e) => set('difficultes', e.target.value)} placeholder="Blocages, retards…" />
        </Field>

        {erreur && <div style={S.error}>{erreur}</div>}
        {succes && <div style={S.success}>{succes}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
          <button type="submit" style={S.submit} disabled={envoi}>
            {envoi ? 'Envoi…' : 'Enregistrer le brouillon'}
          </button>
        </div>
      </form>
    </div>
  );
}

function Field({ label, req, full, children }: { label: string; req?: boolean; full?: boolean; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, gridColumn: full ? '1 / -1' : undefined, marginBottom: 10 }}>
      <label style={{ fontSize: 11, color: '#666', fontWeight: 600 }}>
        {label} {req && <span style={{ color: '#922B21' }}>*</span>}
      </label>
      {children}
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  notice: {
    background: '#FEF9E7',
    border: '1px solid #F9E79F',
    color: '#7D6608',
    borderRadius: 10,
    padding: '10px 14px',
    fontSize: 12,
    marginBottom: '.75rem',
    lineHeight: 1.5,
  },
  card: { background: '#fff', border: '1px solid #e0e0e0', borderRadius: 12, padding: '1.125rem', marginBottom: '.75rem', overflowX: 'auto' },
  cardTitle: { fontSize: 13, fontWeight: 600, color: '#555', marginBottom: 12 },
  filtres: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 },
  fSelect: { padding: '6px 9px', borderRadius: 8, border: '1px solid #ddd', fontSize: 12, fontFamily: 'inherit', background: '#fff' },
  resetBtn: { padding: '6px 12px', borderRadius: 16, border: '1px solid #1A5276', background: '#fff', color: '#1A5276', fontSize: 11, cursor: 'pointer' },
  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '4vh 16px', zIndex: 1000, overflowY: 'auto' },
  modal: { background: '#fff', borderRadius: 12, padding: '1.2rem 1.4rem', width: 'min(620px, 96vw)', boxShadow: '0 12px 44px rgba(0,0,0,.25)' },
  fermer: { background: 'transparent', border: 'none', fontSize: 18, cursor: 'pointer', color: '#888', lineHeight: 1 },
  rejet: { marginTop: 10, padding: '8px 12px', background: '#FDEDEC', border: '1px solid #F1948A', color: '#922B21', borderRadius: 8, fontSize: 12 },
  modalSec: { fontSize: 12, fontWeight: 700, color: '#1A5276', margin: '14px 0 8px', paddingBottom: 4, borderBottom: '2px solid #AED6F1' },
  modalGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(120px,1fr))', gap: 10 },
  secTitle: { fontSize: 12, fontWeight: 600, color: '#1A5276', margin: '6px 0 10px', paddingBottom: 5, borderBottom: '2px solid #AED6F1' },
  grid: { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 10 },
  grid3: { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 },
  input: { padding: '7px 10px', borderRadius: 8, border: '1px solid #ddd', fontSize: 12, fontFamily: 'inherit', width: '100%' },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 12 },
  th: { padding: '8px 9px', textAlign: 'left', fontWeight: 600, color: '#666', borderBottom: '1px solid #e0e0e0', background: '#f9f9f9', fontSize: 11, whiteSpace: 'nowrap' },
  td: { padding: '8px 9px', borderBottom: '1px solid #f0f0f0', verticalAlign: 'middle' },
  actionBtn: { fontSize: 10, padding: '4px 8px', borderRadius: 6, border: 'none', color: '#fff', cursor: 'pointer', fontWeight: 600 },
  error: { padding: '8px 12px', background: '#FDEDEC', border: '1px solid #F1948A', color: '#922B21', borderRadius: 8, fontSize: 12, marginTop: 10 },
  success: { padding: '8px 12px', background: '#EAFAF1', border: '1px solid #A9DFBF', color: '#1E8449', borderRadius: 8, fontSize: 12, marginTop: 10 },
  submit: { padding: '9px 20px', borderRadius: 8, border: 'none', background: '#1A5276', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer' },
};
