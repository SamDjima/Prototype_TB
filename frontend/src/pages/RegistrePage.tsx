import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  projetsApi,
  type ProjetListe,
  type ActionWorkflow,
  type DonneesReference,
} from '../api/projets';
import { adminApi } from '../api/admin';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../components/Toast';
import { WorkflowSteps, StatutBadge } from '../components/WorkflowSteps';

type Entite = DonneesReference['institutions'][number];
type Vue = 'projets' | 'membres' | 'accreditees';

interface FiltresRegistre {
  recherche: string; secteur: string; province: string; bailleur: string;
  statut: string; pipeline: string; typeAction: string; annee: string;
}
const FILTRES_REG_VIDES: FiltresRegistre = {
  recherche: '', secteur: '', province: '', bailleur: '', statut: '', pipeline: '', typeAction: '', annee: '',
};

interface ActionDispo {
  action: ActionWorkflow;
  label: string;
  couleur: string;
}

// Détermine les actions de workflow disponibles pour une ligne, selon statut + permissions.
function actionsDisponibles(
  statut: string,
  can: (p: 'projet:validate:tech' | 'projet:validate:nat') => boolean,
): ActionDispo[] {
  const a: ActionDispo[] = [];
  if (statut === 'Brouillon' && can('projet:validate:tech')) {
    a.push({ action: 'valider-tech', label: 'Valider tech.', couleur: '#1A5276' });
  }
  if (statut === 'Validé tech.' && can('projet:validate:nat')) {
    a.push({ action: 'valider-nat', label: 'Valider nat. + ID', couleur: '#6C3483' });
  }
  if (statut === 'En attente NNO' && can('projet:validate:nat')) {
    a.push({ action: 'valider-nat', label: 'Valider (NNO fournie)', couleur: '#6C3483' });
  }
  if (statut === 'Validé nat.' && can('projet:validate:nat')) {
    a.push({ action: 'publier', label: 'Publier', couleur: '#1E8449' });
  }
  if (
    (statut === 'Validé tech.' || statut === 'En attente NNO' || statut === 'Validé nat.') &&
    (can('projet:validate:tech') || can('projet:validate:nat'))
  ) {
    a.push({ action: 'rejeter', label: 'Rejeter', couleur: '#922B21' });
  }
  return a;
}

// Icône NNO : ✓ verte si validée, ⚠ orange si requise non validée, — si non requise.
function NnoIcon({ requise, validee }: { requise: boolean; validee: boolean }) {
  if (!requise) return <span title="NNO non requise" style={{ color: '#bbb' }}>—</span>;
  if (validee) return <span title="NNO validée" style={{ color: '#1E8449', fontWeight: 700 }}>✓</span>;
  return <span title="NNO en attente" style={{ color: '#E67E22', fontWeight: 700 }}>⚠</span>;
}

const COLS_PROJETS = [
  'ID national', 'Projet', 'Secteur', 'Province', 'Bailleur', 'Bailleur principal',
  "Partenaire d'exéc.", 'Programme', 'Code part.', 'NNO', 'Statut projet', 'Progression', 'Registre',
];

// En-têtes triables → clé de tri (clic sur l'en-tête).
const TRI_COLS: Record<string, keyof ProjetListe | undefined> = {
  'ID national': 'id_national', Projet: 'nom', Secteur: 'secteur', Province: 'province',
  Bailleur: 'bailleur', Registre: 'statut_registre',
};

// Liste déroulante de filtre générique.
function FSelect({ val, onCh, ph, options, labels }: {
  val: string; onCh: (v: string) => void; ph: string; options: string[]; labels?: Record<string, string>;
}) {
  return (
    <select style={S.fSelect} value={val} onChange={(e) => onCh(e.target.value)}>
      <option value="">{ph}</option>
      {options.map((o) => <option key={o} value={o}>{labels?.[o] ?? o}</option>)}
    </select>
  );
}

export function RegistrePage() {
  const { can } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const [vue, setVue] = useState<Vue>('projets');
  const [projets, setProjets] = useState<ProjetListe[]>([]);
  const [entites, setEntites] = useState<Entite[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState<string | null>(null);
  const [filtres, setFiltres] = useState<FiltresRegistre>(FILTRES_REG_VIDES);
  const [tri, setTri] = useState<{ col: keyof ProjetListe; dir: 1 | -1 }>({ col: 'id_national', dir: 1 });
  const fset = <K extends keyof FiltresRegistre>(k: K, v: FiltresRegistre[K]) => setFiltres((f) => ({ ...f, [k]: v }));

  const charger = useCallback(() => {
    projetsApi.liste().then((d) => setProjets(d.projets)).catch(() => setErreur('Impossible de charger le registre.'));
    projetsApi.reference().then((r) => setEntites(r.institutions)).catch(() => {});
  }, []);

  useEffect(() => charger(), [charger]);

  async function agir(p: ProjetListe, action: ActionWorkflow) {
    setErreur(null);
    setEnCours(p.id + action);
    try {
      await projetsApi.transition(p.id, action);
      toast.succes(`Action « ${action} » appliquée à « ${p.nom} ».`);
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

  async function uploadNno(p: ProjetListe, file?: File | null) {
    if (!file) return;
    setErreur(null);
    try {
      await adminApi.uploadNno(p.id, file);
      charger();
    } catch (e) {
      setErreur((e as { response?: { data?: { error?: string } } }).response?.data?.error ?? 'Échec de l’upload NNO.');
    }
  }
  async function validerNno(p: ProjetListe, valide: boolean) {
    setErreur(null);
    if (!valide) {
      const r = await toast.confirmer({ titre: 'Rejeter la NNO', message: `Retirer la validation de la lettre NNO de « ${p.nom} » ?`, danger: true, labelConfirmer: 'Rejeter' });
      if (!r.ok) return;
    }
    try {
      await adminApi.validerNno(p.id, valide);
      toast.succes(valide ? 'NNO validée.' : 'NNO rejetée.');
      charger();
    } catch {
      toast.erreur('Échec de la validation NNO.');
    }
  }
  async function supprimer(p: ProjetListe) {
    const r = await toast.confirmer({
      titre: 'Supprimer le projet',
      message: `Cette action supprimera définitivement « ${p.nom} ». Un motif est requis pour la traçabilité.`,
      danger: true,
      champMotif: true,
      labelConfirmer: 'Supprimer',
    });
    if (!r.ok || !r.motif) return;
    setErreur(null);
    try {
      await adminApi.supprimerProjet(p.id, r.motif);
      toast.succes(`Projet « ${p.nom} » supprimé.`);
      charger();
    } catch (e) {
      const msg = (e as { response?: { data?: { error?: string } } }).response?.data?.error ?? 'Suppression impossible.';
      setErreur(msg);
      toast.erreur(msg);
    }
  }

  const canValider = (p: 'projet:validate:tech' | 'projet:validate:nat') => can(p);

  // Options de filtres déduites des données (déjà scopées RBAC côté serveur).
  const opt = (sel: (p: ProjetListe) => string | null | undefined) =>
    [...new Set(projets.map(sel).filter(Boolean))].sort() as string[];

  // Filtrage cumulable (intersection) + recherche (nom, ID national, bailleur).
  const projetsFiltres = projets.filter((p) => {
    const f = filtres;
    if (f.secteur && p.secteur !== f.secteur) return false;
    if (f.province && p.province !== f.province) return false;
    if (f.bailleur && p.bailleur !== f.bailleur) return false;
    if (f.statut && p.statut_registre !== f.statut) return false;
    if (f.pipeline && p.pipeline !== f.pipeline) return false;
    if (f.typeAction && p.type_action !== f.typeAction) return false;
    if (f.annee && String(p.annee_declaration) !== f.annee) return false;
    if (f.recherche) {
      const q = f.recherche.toLowerCase();
      const cible = `${p.nom} ${p.id_national ?? ''} ${p.bailleur ?? ''}`.toLowerCase();
      if (!cible.includes(q)) return false;
    }
    return true;
  });

  const projetsTries = [...projetsFiltres].sort((a, b) => {
    const va = a[tri.col], vb = b[tri.col];
    if (va == null) return 1;
    if (vb == null) return -1;
    return (va < vb ? -1 : va > vb ? 1 : 0) * tri.dir;
  });

  const trier = (col: keyof ProjetListe) =>
    setTri((t) => ({ col, dir: t.col === col && t.dir === 1 ? -1 : 1 }));

  const filtreActif = Object.values(filtres).some((v) => v !== '');
  const peutExporter = can('admin:dashboard'); // Admin + DSO (briefing §5)

  function exporterCsv() {
    const cols: [string, keyof ProjetListe][] = [
      ['ID national', 'id_national'], ['Projet', 'nom'], ['Secteur', 'secteur'], ['Province', 'province'],
      ['Bailleur', 'bailleur'], ['Pipeline', 'pipeline'], ['Type action', 'type_action'],
      ['Statut registre', 'statut_registre'], ['Engagé', 'montant_engage'], ['Décaissé', 'montant_decaisse'],
    ];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lignes = [cols.map((c) => c[0]).join(';'), ...projetsTries.map((p) => cols.map((c) => esc(p[c[1]])).join(';'))];
    const blob = new Blob(['﻿' + lignes.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'agadev-registre.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const colonneActions =
    can('nno:manage') ||
    can('projet:delete') ||
    projets.some((p) => actionsDisponibles(p.statut_registre, canValider).length);

  const membres = entites.filter((e) => e.statut_membre_agadev);
  const accreditees = entites.filter((e) => e.statut_accreditee);

  const onglets: { cle: Vue; label: string; n: number }[] = [
    { cle: 'projets', label: 'Projets', n: projets.length },
    { cle: 'membres', label: 'Membres permanents AGADEV/AND', n: membres.length },
    { cle: 'accreditees', label: 'Entités accréditées', n: accreditees.length },
  ];

  return (
    <div style={S.card}>
      {/* Sélecteur de vue */}
      <div style={S.tabs}>
        {onglets.map((o) => (
          <button
            key={o.cle}
            onClick={() => setVue(o.cle)}
            style={{ ...S.tab, ...(vue === o.cle ? S.tabActive : {}) }}
          >
            {o.label} <span style={S.tabCount}>{o.n}</span>
          </button>
        ))}
      </div>

      {erreur && <div style={S.error}>{erreur}</div>}

      {vue === 'projets' && (
        <>
          {/* Barre de filtres (§5) — filtrage cumulable, recalcul instantané */}
          <div style={S.filtres}>
            <input style={{ ...S.fInput, flex: 1, minWidth: 160 }} placeholder="🔎 Nom, ID national, bailleur…"
              value={filtres.recherche} onChange={(e) => fset('recherche', e.target.value)} />
            <FSelect val={filtres.secteur} onCh={(v) => fset('secteur', v)} ph="Secteur" options={opt((p) => p.secteur)} />
            <FSelect val={filtres.province} onCh={(v) => fset('province', v)} ph="Province" options={opt((p) => p.province)} />
            <FSelect val={filtres.bailleur} onCh={(v) => fset('bailleur', v)} ph="Bailleur" options={opt((p) => p.bailleur)} />
            <FSelect val={filtres.typeAction} onCh={(v) => fset('typeAction', v)} ph="Type d'action" options={opt((p) => p.type_action)} />
            <FSelect val={filtres.annee} onCh={(v) => fset('annee', v)} ph="Année" options={opt((p) => p.annee_declaration != null ? String(p.annee_declaration) : null)} />
            <FSelect val={filtres.statut} onCh={(v) => fset('statut', v)} ph="Statut"
              options={['Brouillon', 'Validé tech.', 'En attente NNO', 'Validé nat.', 'Actif']} />
            <FSelect val={filtres.pipeline} onCh={(v) => fset('pipeline', v)} ph="Pipeline"
              options={['actif_finance', 'amont_non_finance']} labels={{ actif_finance: 'Actif', amont_non_finance: 'Amont' }} />
            {filtreActif && <button style={S.resetBtn} onClick={() => setFiltres(FILTRES_REG_VIDES)}>Réinitialiser ×</button>}
            {peutExporter && <button style={S.exportBtn} onClick={exporterCsv}>Exporter CSV/Excel</button>}
          </div>
          <div style={S.compteur}>{projetsTries.length} projet(s){filtreActif ? ' (filtré)' : ''}</div>

        <table style={S.table}>
          <thead>
            <tr>
              {COLS_PROJETS.map((h, i) => {
                const sc = TRI_COLS[h];
                const stick = i === 0 ? S.stickTh0 : i === 1 ? S.stickTh1 : null;
                return (
                  <th key={h} style={{ ...S.th, ...(sc ? { cursor: 'pointer' } : {}), ...(stick ?? {}) }} onClick={sc ? () => trier(sc) : undefined}>
                    {h}{sc && tri.col === sc ? (tri.dir === 1 ? ' ▲' : ' ▼') : ''}
                  </th>
                );
              })}
              {colonneActions && <th style={S.th}>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {projetsTries.map((p) => {
              const actions = actionsDisponibles(p.statut_registre, canValider);
              return (
                <tr key={p.id}>
                  <td style={{ ...S.td, ...S.stickTd0 }}><span style={S.pid}>{p.id_national ?? '—'}</span></td>
                  <td style={{ ...S.td, ...S.stickTd1 }}>
                    <button style={S.lienNom} onClick={() => nav(`/projets/${p.id}`)} title="Voir la fiche détaillée">
                      {p.nom}
                    </button>
                  </td>
                  <td style={S.td}>{p.secteur}</td>
                  <td style={S.td}>{p.province}</td>
                  <td style={S.td}>{p.bailleur ?? '—'}</td>
                  <td style={S.td}>{p.bailleur_principal ?? '—'}</td>
                  <td style={S.td}>{p.partenaire_execution ?? '—'}</td>
                  <td style={S.td}>{p.programme ?? '—'}</td>
                  <td style={S.td}>
                    {p.code_partenaire ? <span style={S.code}>{p.code_partenaire}</span> : '—'}
                  </td>
                  <td style={{ ...S.td, textAlign: 'center' }}>
                    <NnoIcon requise={p.nno_requise} validee={p.nno_validee} />
                  </td>
                  <td style={S.td}><StatutBadge statut={p.statut_projet} /></td>
                  <td style={S.td}><WorkflowSteps statut={p.statut_registre} /></td>
                  <td style={S.td}><StatutBadge statut={p.statut_registre} /></td>
                  {colonneActions && (
                    <td style={S.td}>
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                        {actions.map((act) => (
                          <button
                            key={act.action}
                            disabled={enCours === p.id + act.action}
                            onClick={() => agir(p, act.action)}
                            style={{ ...S.actionBtn, background: act.couleur }}
                          >
                            {enCours === p.id + act.action ? '…' : act.label}
                          </button>
                        ))}
                        {can('nno:manage') && p.nno_requise && (
                          <>
                            <label style={{ ...S.actionBtn, background: '#5D6D7E', display: 'inline-block' }}>
                              NNO PDF
                              <input
                                type="file"
                                accept="application/pdf"
                                style={{ display: 'none' }}
                                onChange={(e) => uploadNno(p, e.target.files?.[0])}
                              />
                            </label>
                            <button
                              style={{ ...S.actionBtn, background: p.nno_validee ? '#922B21' : '#1E8449' }}
                              onClick={() => validerNno(p, !p.nno_validee)}
                            >
                              {p.nno_validee ? 'Rejeter NNO' : 'Valider NNO'}
                            </button>
                          </>
                        )}
                        {can('projet:delete') && (
                          <button style={{ ...S.actionBtn, background: '#922B21' }} onClick={() => supprimer(p)}>
                            Supprimer
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
            {projetsTries.length === 0 && (
              <tr>
                <td style={S.td} colSpan={COLS_PROJETS.length + (colonneActions ? 1 : 0)}>
                  {projets.length === 0 ? 'Aucun projet visible pour ce profil.' : 'Aucun projet ne correspond aux filtres.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        </>
      )}

      {(vue === 'membres' || vue === 'accreditees') && (
        <EntitesTable
          entites={vue === 'membres' ? membres : accreditees}
          vide={
            vue === 'membres'
              ? 'Aucune entité validée comme membre permanent AGADEV/AND.'
              : "Aucune entité accréditée (agence d'exécution / partenaire reconnu)."
          }
        />
      )}
    </div>
  );
}

function EntitesTable({ entites, vide }: { entites: Entite[]; vide: string }) {
  return (
    <table style={S.table}>
      <thead>
        <tr>
          {['Entité', 'Catégorie', 'Type'].map((h) => (
            <th key={h} style={S.th}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {entites.map((e) => (
          <tr key={e.id}>
            <td style={S.td}>{e.nom}</td>
            <td style={S.td}>{e.categorie ?? '—'}</td>
            <td style={S.td}>{e.type}</td>
          </tr>
        ))}
        {entites.length === 0 && (
          <tr>
            <td style={S.td} colSpan={3}>{vide}</td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

const S: Record<string, React.CSSProperties> = {
  card: {
    background: '#fff',
    border: '1px solid #e0e0e0',
    borderRadius: 12,
    padding: '.875rem 1.125rem',
    overflowX: 'auto',
  },
  tabs: { display: 'flex', gap: 6, marginBottom: 12, flexWrap: 'wrap' },
  filtres: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 },
  fInput: { padding: '6px 9px', borderRadius: 8, border: '1px solid #ddd', fontSize: 12, fontFamily: 'inherit' },
  fSelect: { padding: '6px 9px', borderRadius: 8, border: '1px solid #ddd', fontSize: 12, fontFamily: 'inherit', background: '#fff' },
  resetBtn: { padding: '6px 12px', borderRadius: 16, border: '1px solid #1A5276', background: '#fff', color: '#1A5276', fontSize: 11, cursor: 'pointer' },
  exportBtn: { padding: '6px 12px', borderRadius: 8, border: 'none', background: '#1E8449', color: '#fff', fontSize: 11, fontWeight: 600, cursor: 'pointer', marginLeft: 'auto' },
  compteur: { fontSize: 11, color: '#888', marginBottom: 8 },
  // Colonnes fixes (sticky) au scroll horizontal : ID national + Projet (§5).
  stickTd0: { position: 'sticky', left: 0, zIndex: 2, background: '#fff', minWidth: 96, boxShadow: '2px 0 0 #f0f0f0' },
  stickTd1: { position: 'sticky', left: 96, zIndex: 2, background: '#fff', minWidth: 170, boxShadow: '2px 0 0 #f0f0f0' },
  stickTh0: { position: 'sticky', left: 0, zIndex: 4, minWidth: 96 },
  stickTh1: { position: 'sticky', left: 96, zIndex: 4, minWidth: 170 },
  tab: {
    padding: '6px 12px',
    borderRadius: 8,
    fontSize: 12,
    fontWeight: 600,
    color: '#666',
    background: '#f4f6f8',
    border: '1px solid #e0e0e0',
    cursor: 'pointer',
  },
  tabActive: { background: '#EBF5FB', color: '#1A5276', borderColor: '#AED6F1' },
  tabCount: {
    fontSize: 10,
    background: 'rgba(0,0,0,.08)',
    borderRadius: 10,
    padding: '1px 6px',
    marginLeft: 4,
  },
  error: {
    padding: '8px 12px',
    background: '#FDEDEC',
    border: '1px solid #F1948A',
    color: '#922B21',
    borderRadius: 8,
    fontSize: 12,
    marginBottom: 10,
  },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 12 },
  th: {
    padding: '8px 9px',
    textAlign: 'left',
    fontWeight: 600,
    color: '#666',
    borderBottom: '1px solid #e0e0e0',
    background: '#f9f9f9',
    fontSize: 11,
    whiteSpace: 'nowrap',
  },
  td: { padding: '8px 9px', borderBottom: '1px solid #f0f0f0', verticalAlign: 'middle' },
  pid: {
    fontSize: 10,
    fontFamily: 'monospace',
    color: '#1A5276',
    fontWeight: 600,
    background: '#EBF5FB',
    padding: '2px 5px',
    borderRadius: 4,
  },
  lienNom: {
    background: 'transparent',
    border: 'none',
    color: '#1A5276',
    cursor: 'pointer',
    fontWeight: 600,
    fontSize: 12,
    textAlign: 'left',
    padding: 0,
    textDecoration: 'underline',
    fontFamily: 'inherit',
  },
  code: {
    fontSize: 10,
    fontFamily: 'monospace',
    color: '#6C3483',
    background: '#F4ECF7',
    padding: '2px 5px',
    borderRadius: 4,
  },
  actionBtn: {
    fontSize: 10,
    padding: '4px 8px',
    borderRadius: 6,
    border: 'none',
    color: '#fff',
    cursor: 'pointer',
    fontWeight: 600,
  },
};
