import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { projetsApi, type ProjetListe, type DonneesReference } from '../api/projets';
import { useAuth } from '../auth/AuthContext';
import { StatutBadge } from '../components/WorkflowSteps';
import { ActionsIcones } from '../components/ActionsIcones';
import { Jauge, tauxDecaissement } from '../components/Jauge';
import { formatMontant, formatDate } from '../lib/format';
import { useDevise } from '../lib/devise';
import { evaluerDateFin } from '../lib/dateFin';

type Entite = DonneesReference['institutions'][number];
type Vue = 'projets' | 'membres' | 'accreditees' | 'entites';

interface FiltresRegistre {
  recherche: string; secteur: string; province: string; bailleur: string;
  statut: string; pipeline: string; typeAction: string; annee: string; suivi: string;
}
const FILTRES_REG_VIDES: FiltresRegistre = {
  recherche: '', secteur: '', province: '', bailleur: '', statut: '', pipeline: '', typeAction: '', annee: '', suivi: '',
};

// Signalement NNO (décision du 04/12/2026) : simple icône au registre ; le PDF ne
// s'ouvre que depuis la fiche, pour l'entité et le DSO.
function NnoIcon({ requise, validee, fournie }: { requise: boolean; validee: boolean; fournie: boolean }) {
  if (!requise) return <span title="NNO non requise" style={{ color: '#bbb' }}>—</span>;
  if (validee) return <span title="NNO fournie et validée par le DSO" style={{ color: '#1E8449', fontWeight: 700 }}>📄✓</span>;
  if (fournie) return <span title="NNO fournie — vérification DSO en attente" style={{ color: '#B9770E', fontWeight: 700 }}>📄</span>;
  return <span title="NNO requise, non fournie" style={{ color: '#E67E22', fontWeight: 700 }}>⚠</span>;
}

// Statut affiché : circuit tant que le projet n'est pas au registre, puis statut du projet
// et, s'il y a lieu, l'état de suivi (à actualiser / dormant).
function StatutRegistre({ p }: { p: ProjetListe }) {
  if (p.statut_registre !== 'Actif') {
    const soumis = p.statut_registre === 'Brouillon' && p.soumis;
    return <StatutBadge statut={soumis ? 'soumis_entite' : p.statut_registre} libelle={soumis ? "Soumis à l'entité" : undefined} />;
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 3, alignItems: 'flex-start' }}>
      <StatutBadge statut={p.statut_projet} />
      {p.etat_suivi && p.etat_suivi !== 'a_jour' && <StatutBadge statut={p.etat_suivi} />}
    </div>
  );
}

// Cofinancement et multi-provinces (lot B) : un projet apparaît sous chacune de ses provinces
// et chacun de ses bailleurs ; « National » forme une catégorie à part.
const provincesDe = (p: ProjetListe): string[] =>
  p.est_national ? ['National'] : (p.localisations?.provinces ?? []).map((x) => x.province ?? '').filter(Boolean);
const bailleursDe = (p: ProjetListe): string[] => (p.financements ?? []).map((l) => l.bailleur_code ?? '').filter(Boolean);
const texteProvinces = (p: ProjetListe): string => {
  if (p.est_national) return 'National';
  const l = p.localisations?.provinces ?? [];
  return l.length > 1 ? l.map((x) => `${x.province} (${Number(x.part_pct)} %)`).join(', ') : (l[0]?.province ?? p.province ?? '—');
};
const texteBailleurs = (p: ProjetListe): string => {
  const l = p.financements ?? [];
  return l.length ? l.map((x) => `${x.bailleur_code}${l.length > 1 && x.principal ? ' (principal)' : ''}`).join(', ') : (p.bailleur ?? '—');
};

const COLS_PROJETS = [
  'Code projet', 'Projet', 'Secteur', 'Province', 'Bailleur', 'Montant approuvé',
  "Partenaire d'exéc.", 'Programme', 'Code part.', 'NNO', 'Statut',
  'Dates', 'Progression',
];

// En-têtes triables → clé de tri (clic sur l'en-tête). « Dates » trie par date de début.
const TRI_COLS: Record<string, keyof ProjetListe | undefined> = {
  'Code projet': 'code_projet', Projet: 'nom', Secteur: 'secteur', Province: 'province',
  Bailleur: 'bailleur', 'Montant approuvé': 'montant_approuve',
  Dates: 'date_debut',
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
  useDevise(); // ré-affichage au changement de devise
  const nav = useNavigate();
  const [vue, setVue] = useState<Vue>('projets');
  const [projets, setProjets] = useState<ProjetListe[]>([]);
  const [entites, setEntites] = useState<Entite[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [filtres, setFiltres] = useState<FiltresRegistre>(FILTRES_REG_VIDES);
  const [tri, setTri] = useState<{ col: keyof ProjetListe; dir: 1 | -1 }>({ col: 'code_projet', dir: 1 });
  const fset = <K extends keyof FiltresRegistre>(k: K, v: FiltresRegistre[K]) => setFiltres((f) => ({ ...f, [k]: v }));

  const charger = useCallback(() => {
    projetsApi.liste().then((d) => setProjets(d.projets)).catch(() => setErreur('Impossible de charger le registre.'));
    projetsApi.reference().then((r) => setEntites(r.institutions)).catch(() => {});
  }, []);

  useEffect(() => charger(), [charger]);

  // Les actions (validation, NNO, suppression) sont désormais sur la fiche projet (Mod 6).
  // Le crayon ✏️ n'apparaît que si l'utilisateur dispose d'au moins une action.
  const peutModifier =
    can('projet:validate:tech') || can('projet:validate:nat') || can('nno:manage') || can('projet:delete');

  // Options de filtres déduites des données (déjà scopées RBAC côté serveur).
  const opt = (sel: (p: ProjetListe) => string | null | undefined) =>
    [...new Set(projets.map(sel).filter(Boolean))].sort() as string[];
  const optMulti = (sel: (p: ProjetListe) => string[]) => [...new Set(projets.flatMap(sel))].sort();

  // Filtrage cumulable (intersection) + recherche (nom, ID national, bailleur).
  const projetsFiltres = projets.filter((p) => {
    const f = filtres;
    if (f.secteur && p.secteur !== f.secteur) return false;
    if (f.province && !provincesDe(p).includes(f.province)) return false;
    if (f.bailleur && !bailleursDe(p).includes(f.bailleur)) return false;
    if (f.statut === 'Soumis') { if (!(p.statut_registre === 'Brouillon' && p.soumis)) return false; }
    else if (f.statut && p.statut_registre !== f.statut) return false;
    if (f.suivi && (p.etat_suivi ?? '') !== f.suivi) return false;
    if (f.pipeline && p.pipeline !== f.pipeline) return false;
    if (f.typeAction && p.type_action !== f.typeAction) return false;
    if (f.annee && String(p.annee_declaration) !== f.annee) return false;
    if (f.recherche) {
      const q = f.recherche.toLowerCase();
      const cible = `${p.nom} ${p.code_projet} ${bailleursDe(p).join(' ')}`.toLowerCase();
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
    const cols: [string, keyof ProjetListe | ((p: ProjetListe) => string)][] = [
      ['Code projet', 'code_projet'], ['Projet', 'nom'], ['Secteur', 'secteur'], ['Provinces', texteProvinces],
      ['Bailleurs', texteBailleurs], ['Pipeline', 'pipeline'], ['Type action', 'type_action'],
      ['Statut registre', 'statut_registre'], ['Date début', 'date_debut'],
      ['Date fin prévisionnelle', 'date_fin_prevue'], ['Engagé', 'montant_engage'],
      ['Approuvé', 'montant_approuve'], ['Décaissé', 'montant_decaisse'],
    ];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lignes = [cols.map((c) => c[0]).join(';'), ...projetsTries.map((p) => cols.map(([, c]) => esc(typeof c === 'function' ? c(p) : p[c])).join(';'))];
    const blob = new Blob(['﻿' + lignes.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'agadev-registre.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  // La colonne « Actions » (icônes 👁️/✏️) est toujours présente : 👁️ ouvre la fiche.
  const colonneActions = true;

  const membres = entites.filter((e) => e.statut_membre_agadev);
  const accreditees = entites.filter((e) => e.statut_accreditee);

  const onglets: { cle: Vue; label: string; n: number }[] = [
    { cle: 'projets', label: 'Projets', n: projets.length },
    { cle: 'membres', label: 'Membres permanents AGADEV/AND', n: membres.length },
    { cle: 'accreditees', label: 'Entités accréditées', n: accreditees.length },
    { cle: 'entites', label: 'Entités', n: entites.length },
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
            <FSelect val={filtres.province} onCh={(v) => fset('province', v)} ph="Province" options={optMulti(provincesDe)} />
            <FSelect val={filtres.bailleur} onCh={(v) => fset('bailleur', v)} ph="Bailleur" options={optMulti(bailleursDe)} />
            <FSelect val={filtres.typeAction} onCh={(v) => fset('typeAction', v)} ph="Type d'action" options={opt((p) => p.type_action)} />
            <FSelect val={filtres.annee} onCh={(v) => fset('annee', v)} ph="Année" options={opt((p) => p.annee_declaration != null ? String(p.annee_declaration) : null)} />
            <FSelect val={filtres.statut} onCh={(v) => fset('statut', v)} ph="Statut"
              options={['Brouillon', 'Soumis', 'Validé tech.', 'En attente NNO', 'Validé nat.', 'Actif']}
              labels={{ Soumis: "Soumis à l'entité" }} />
            <FSelect val={filtres.suivi} onCh={(v) => fset('suivi', v)} ph="Suivi"
              options={['a_jour', 'a_actualiser', 'dormant']} labels={{ a_jour: 'À jour', a_actualiser: 'À actualiser', dormant: 'Dormant' }} />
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
            {projetsTries.map((p) => (
                <tr key={p.id}>
                  <td style={{ ...S.td, ...S.stickTd0 }}><span style={S.pid}>{p.code_projet}</span></td>
                  <td style={{ ...S.td, ...S.stickTd1 }}>
                    <button style={S.lienNom} onClick={() => nav(`/projets/${p.id}`)} title="Voir la fiche détaillée">
                      {p.nom}
                    </button>
                  </td>
                  <td style={S.td}>{p.secteur}</td>
                  <td style={S.td}>{texteProvinces(p)}</td>
                  <td style={S.td}>{texteBailleurs(p)}</td>
                  <td style={S.td}>{formatMontant(p.montant_approuve, true)}</td>
                  <td style={S.td}>{p.partenaire_execution ?? '—'}</td>
                  <td style={S.td}>{p.programme ?? '—'}</td>
                  <td style={S.td}>
                    {p.code_partenaire ? <span style={S.code}>{p.code_partenaire}</span> : '—'}
                  </td>
                  <td style={{ ...S.td, textAlign: 'center' }}>
                    <NnoIcon requise={p.nno_requise} validee={p.nno_validee} fournie={p.nno_fournie} />
                  </td>
                  <td style={S.td}><StatutRegistre p={p} /></td>
                  <td style={S.td}>
                    {/* Dates fusionnées : début (texte standard) au-dessus, fin (texte coloré, sans badge) en dessous. */}
                    <div style={S.dateHaut}>{formatDate(p.date_debut)}</div>
                    <div style={{ ...S.dateBas, color: evaluerDateFin(p.date_fin_prevue, p.statut_projet, p.prolonge).couleur }}>
                      {formatDate(p.date_fin_prevue)}
                    </div>
                  </td>
                  <td style={S.td}><Jauge pct={tauxDecaissement(p.montant_decaisse, p.montant_approuve)} /></td>
                  <td style={S.td}>
                    <ActionsIcones
                      onVoir={() => nav(`/projets/${p.id}`)}
                      onModifier={() => nav(`/projets/${p.id}?action=1`)}
                      peutModifier={peutModifier}
                    />
                  </td>
                </tr>
            ))}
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

      {vue === 'entites' && <RegistreEntites entites={entites} />}
    </div>
  );
}

// Onglet « Entités » du Registre — lecture seule pour tous les profils (aucune action).
// Alimenté par les entités validées (données de référence). Filtres : catégorie / membre / accréditée.
function RegistreEntites({ entites }: { entites: Entite[] }) {
  const [fCat, setFCat] = useState('');
  const [fMembre, setFMembre] = useState(''); // '', 'oui', 'non'
  const [fAccred, setFAccred] = useState(''); // '', 'oui', 'non'

  const categories = [...new Set(entites.map((e) => e.categorie).filter(Boolean))].sort() as string[];
  const filtres = entites.filter((e) => {
    if (fCat && e.categorie !== fCat) return false;
    if (fMembre === 'oui' && !e.statut_membre_agadev) return false;
    if (fMembre === 'non' && e.statut_membre_agadev) return false;
    if (fAccred === 'oui' && !e.statut_accreditee) return false;
    if (fAccred === 'non' && e.statut_accreditee) return false;
    return true;
  });
  const filtreActif = !!(fCat || fMembre || fAccred);

  return (
    <>
      <div style={S.filtres}>
        <FSelect val={fCat} onCh={setFCat} ph="Catégorie" options={categories} />
        <select style={S.fSelect} value={fMembre} onChange={(e) => setFMembre(e.target.value)}>
          <option value="">Membre AGADEV/AND (tous)</option>
          <option value="oui">Membre</option>
          <option value="non">Non membre</option>
        </select>
        <select style={S.fSelect} value={fAccred} onChange={(e) => setFAccred(e.target.value)}>
          <option value="">Accréditée (toutes)</option>
          <option value="oui">Accréditée</option>
          <option value="non">Non accréditée</option>
        </select>
        {filtreActif && <button style={S.resetBtn} onClick={() => { setFCat(''); setFMembre(''); setFAccred(''); }}>Réinitialiser ×</button>}
      </div>
      <div style={S.compteur}>{filtres.length} entité(s){filtreActif ? ` / ${entites.length}` : ''}</div>

      <table style={S.table}>
        <thead>
          <tr>
            {['Nom de l’entité', 'Catégorie', 'Ministère de tutelle', 'Membre AGADEV/AND', 'Accréditée'].map((h) => (
              <th key={h} style={S.th}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filtres.map((e) => (
            <tr key={e.id}>
              <td style={{ ...S.td, fontWeight: 600 }}>{e.nom}</td>
              <td style={S.td}>{e.categorie ?? e.type}</td>
              <td style={S.td}>{e.ministere_tutelle ?? '—'}</td>
              <td style={S.td}><OuiNon on={e.statut_membre_agadev} /></td>
              <td style={S.td}><OuiNon on={e.statut_accreditee} /></td>
            </tr>
          ))}
          {filtres.length === 0 && (
            <tr>
              <td style={S.td} colSpan={5}>
                {entites.length === 0 ? 'Aucune entité enregistrée.' : 'Aucune entité ne correspond aux filtres.'}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </>
  );
}

function OuiNon({ on }: { on: boolean }) {
  return (
    <span style={{ fontSize: 11, fontWeight: 600, color: on ? '#1E8449' : '#aaa' }}>
      {on ? '✓ Oui' : '— Non'}
    </span>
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
    background: '#FFFFFF',
    border: '1px solid #E2E8F0',
    borderRadius: 10,
    padding: '1rem 1.25rem',
    overflowX: 'auto',
    boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
  },
  tabs: { display: 'flex', gap: 6, marginBottom: 14, flexWrap: 'wrap' },
  filtres: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 },
  fInput: { padding: '7px 10px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', fontSize: 12, fontFamily: 'inherit' },
  fSelect: { padding: '7px 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, fontFamily: 'inherit', background: '#FFFFFF', color: '#0F172A' },
  resetBtn: { padding: '6px 12px', borderRadius: 16, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#475569', fontSize: 11, fontWeight: 600, cursor: 'pointer' },
  exportBtn: { padding: '7px 14px', borderRadius: 6, border: 'none', background: '#15803D', color: '#fff', fontSize: 11, fontWeight: 600, cursor: 'pointer', marginLeft: 'auto' },
  compteur: { fontSize: 11, color: '#64748B', marginBottom: 10, fontWeight: 500 },
  // Colonnes fixes (sticky) au scroll horizontal : ID national + Projet (§5).
  stickTd0: { position: 'sticky', left: 0, zIndex: 2, background: '#FFFFFF', minWidth: 96, boxShadow: '2px 0 4px -2px rgba(0,0,0,0.1)' },
  stickTd1: { position: 'sticky', left: 96, zIndex: 2, background: '#FFFFFF', minWidth: 170, boxShadow: '2px 0 4px -2px rgba(0,0,0,0.1)' },
  stickTh0: { position: 'sticky', left: 0, zIndex: 4, minWidth: 96 },
  stickTh1: { position: 'sticky', left: 96, zIndex: 4, minWidth: 170 },
  tab: {
    padding: '7px 14px',
    borderRadius: 6,
    fontSize: 12,
    fontWeight: 600,
    color: '#475569',
    background: '#F8FAFC',
    border: '1px solid #E2E8F0',
    cursor: 'pointer',
    transition: 'all 0.15s ease',
  },
  tabActive: { background: '#E0F2FE', color: '#0369A1', borderColor: '#BAE6FD' },
  tabCount: {
    fontSize: 10,
    background: 'rgba(0,0,0,0.06)',
    borderRadius: 10,
    padding: '1px 6px',
    marginLeft: 5,
  },
  error: {
    padding: '10px 14px',
    background: '#FEF2F2',
    border: '1px solid #FECACA',
    color: '#991B1B',
    borderRadius: 8,
    fontSize: 12,
    marginBottom: 12,
  },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 12 },
  th: {
    padding: '10px 10px',
    textAlign: 'left',
    fontWeight: 600,
    color: '#475569',
    borderBottom: '1px solid #E2E8F0',
    background: '#F8FAFC',
    fontSize: 11,
    whiteSpace: 'nowrap',
    textTransform: 'uppercase',
    letterSpacing: '0.3px',
  },
  td: { padding: '10px 10px', borderBottom: '1px solid #F1F5F9', verticalAlign: 'middle', color: '#0F172A' },
  dateHaut: { whiteSpace: 'nowrap', fontSize: 12, lineHeight: 1.5, color: '#0F172A' },
  dateBas: { whiteSpace: 'nowrap', fontSize: 11, lineHeight: 1.5, color: '#64748B' },
  pid: {
    fontSize: 11,
    fontFamily: 'monospace',
    color: '#0369A1',
    fontWeight: 600,
    background: '#F0F9FF',
    border: '1px solid #BAE6FD',
    padding: '2px 6px',
    borderRadius: 4,
  },
  lienNom: {
    background: 'transparent',
    border: 'none',
    color: '#0F172A',
    cursor: 'pointer',
    fontWeight: 600,
    fontSize: 12,
    textAlign: 'left',
    padding: 0,
    textDecoration: 'none',
    fontFamily: 'inherit',
  },
  code: {
    fontSize: 11,
    fontFamily: 'monospace',
    color: '#6B21A8',
    background: '#F3E8FF',
    border: '1px solid #E9D5FF',
    padding: '2px 6px',
    borderRadius: 4,
  },
  actionBtn: {
    fontSize: 11,
    padding: '5px 10px',
    borderRadius: 6,
    border: 'none',
    color: '#fff',
    cursor: 'pointer',
    fontWeight: 600,
  },
};
