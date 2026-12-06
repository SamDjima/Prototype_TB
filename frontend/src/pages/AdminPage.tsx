import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  adminApi,
  type Alerte,
  type AuditEntree,
  type Utilisateur,
  type NouvelUtilisateur,
  type RefItem,
  type RefTable,
  type Province,
} from '../api/admin';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../components/Toast';
import { ROLES, ROLES_ENTITE, ROLE_LABELS, QUALITES, type Role } from '../auth/types';
import { entitesApi, type EntiteListe } from '../api/entites';
import { EntitesPage } from './EntitesPage';
import { ParametresAdmin, ReddAdmin } from './AdminLotC';
import { EnTetePage } from '../components/EnTetePage';
import { Icone, type NomIcone } from '../components/Icones';
import { StatutBadge } from '../components/WorkflowSteps';
import { Pagination } from '../components/Pagination';
import { usePagination } from '../lib/pagination';
import { ui } from '../styles/theme';

const estRoleEntite = (r: string) => ROLES_ENTITE.includes(r as Role);
const erreurApi = (e: unknown, defaut = 'Échec.') =>
  (e as { response?: { data?: { error?: string } } }).response?.data?.error ?? defaut;
type Onglet = 'audit' | 'users' | 'referentiels' | 'provinces' | 'entites' | 'parametres' | 'redd';

export function AdminPage() {
  const { can, user } = useAuth();
  const [onglet, setOnglet] = useState<Onglet>('audit');

  const onglets: { cle: Onglet; label: string; icone: NomIcone; visible: boolean }[] = [
    { cle: 'audit', label: 'Journal d’audit', icone: 'liste', visible: can('admin:dashboard') },
    { cle: 'users', label: 'Utilisateurs', icone: 'personnes', visible: can('admin:users') },
    { cle: 'entites', label: 'Entités', icone: 'batiment', visible: can('admin:entites') },
    { cle: 'referentiels', label: 'Référentiels', icone: 'registre', visible: can('referentiel:manage') },
    { cle: 'provinces', label: 'Zones géographiques / Provinces', icone: 'globe', visible: can('referentiel:manage') },
    { cle: 'parametres', label: 'Paramètres', icone: 'admin', visible: can('referentiel:manage') },
    { cle: 'redd', label: 'REDD+', icone: 'arbre', visible: can('redd:manage') },
  ];
  const visibles = onglets.filter((o) => o.visible);
  const actif = visibles.some((o) => o.cle === onglet) ? onglet : visibles[0]?.cle;

  return (
    <div className="page">
      <EnTetePage icone="admin" surtitre="Administration" titre="Pilotage de la plateforme"
        sous="Journal d’audit, comptes, entités, référentiels et paramètres. Chaque modification est journalisée." />
      {/* Onglets dans une barre blanche dédiée, sous le bandeau : plus lisibles que sur fond sombre. */}
      <nav style={S.barreOnglets} role="tablist" aria-label="Sections de l'administration">
        {visibles.map((o) => {
          const sel = actif === o.cle;
          return (
            <button key={o.cle} role="tab" aria-selected={sel} onClick={() => setOnglet(o.cle)}
              style={{ ...S.tab, ...(sel ? S.tabActive : {}) }}>
              <Icone nom={o.icone} taille={15} style={{ color: sel ? '#6EE7B7' : '#0E7490' }} /> {o.label}
            </button>
          );
        })}
      </nav>
      {actif === 'audit' && <JournalAudit />}
      {actif === 'users' && <Users moiId={user?.id ?? ''} />}
      {actif === 'entites' && <EntitesPage />}
      {actif === 'referentiels' && <Referentiels />}
      {actif === 'provinces' && <Provinces />}
      {actif === 'parametres' && <ParametresAdmin />}
      {actif === 'redd' && <ReddAdmin />}
    </div>
  );
}

// ---------------------------------------------------------- Journal d'audit (Mod 1/13)
function JournalAudit() {
  const [alertes, setAlertes] = useState<Alerte[]>([]);
  const [audit, setAudit] = useState<AuditEntree[]>([]);
  const pagAudit = usePagination(audit, 15);

  useEffect(() => {
    adminApi.alertes().then(setAlertes).catch(() => {});
    adminApi.audit(200).then(setAudit).catch(() => {}); // 200 = plafond serveur
  }, []);

  return (
    <>
      <div style={S.card}>
        <div style={{ ...S.cardTitle, display: 'flex', alignItems: 'center', gap: 8 }}><Icone nom="alerte" taille={17} style={{ color: '#DC6803' }} /> Alertes — projets à actualiser ou dormants ({alertes.length})</div>
        <table style={S.table}>
          <thead><tr>{['Code projet', 'Projet', 'Entité', 'État', 'Dernière mise à jour validée'].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
          <tbody>
            {alertes.map((a) => (
              <tr key={a.id}>
                <td style={S.td}>{a.code_projet}</td>
                <td style={S.td}>{a.nom}</td>
                <td style={S.td}>{a.institution_nom ?? '—'}</td>
                <td style={S.td}>
                  <StatutBadge statut={a.etat === 'dormant' ? 'dormant' : 'a_actualiser'} />
                </td>
                <td style={S.td}>{a.derniere_validation ? new Date(a.derniere_validation).toLocaleDateString('fr-FR') : 'jamais'}</td>
              </tr>
            ))}
            {alertes.length === 0 && <tr><td style={S.td} colSpan={5}>Aucune alerte.</td></tr>}
          </tbody>
        </table>
      </div>

      <div style={S.card}>
        <div style={S.cardTitle}>Journal d'audit · {audit.length} dernières entrées</div>
        <table style={S.table}>
          <thead><tr>{['Date', 'Acteur', 'Action', 'Table', 'Statut'].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
          <tbody>
            {pagAudit.visibles.map((e) => (
              <tr key={e.id}>
                <td style={S.td}>{new Date(e.cree_le).toLocaleString('fr-FR')}</td>
                <td style={S.td}>{e.prenom || e.nom ? `${e.prenom ?? ''} ${e.nom ?? ''}`.trim() : (e.email ?? 'Système')}</td>
                <td style={S.td}>{e.action}</td>
                <td style={S.td}>{e.table_concernee}</td>
                <td style={S.td}>{[e.ancien_statut, e.nouveau_statut].filter(Boolean).join(' → ') || '—'}</td>
              </tr>
            ))}
            {audit.length === 0 && <tr><td style={S.td} colSpan={5}>Aucune entrée.</td></tr>}
          </tbody>
        </table>
        <Pagination etat={pagAudit} libelle="entrée(s)" />
      </div>
    </>
  );
}

// ---------------------------------------------------------------- Utilisateurs
const USER_VIDE: NouvelUtilisateur = { nom: '', prenom: '', email: '', role: 'declarant', qualite: 'Référent projet', fonction: '', institution_id: null, motDePasse: '' };

function Users({ moiId }: { moiId: string }) {
  const toast = useToast();
  const [users, setUsers] = useState<Utilisateur[]>([]);
  const [form, setForm] = useState<NouvelUtilisateur>(USER_VIDE);
  const [ouvert, setOuvert] = useState(false);
  const [msg, setMsg] = useState<{ t: 'ok' | 'err'; m: string } | null>(null);
  const [entites, setEntites] = useState<EntiteListe[]>([]);

  const charger = useCallback(() => { adminApi.users().then(setUsers).catch(() => {}); }, []);
  useEffect(() => charger(), [charger]);
  useEffect(() => { entitesApi.liste().then(setEntites).catch(() => {}); }, []);

  async function creer(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      await adminApi.creerUser({
        ...form,
        bailleur_id: form.role === 'bailleur' ? form.bailleur_id : null,
        institution_id: estRoleEntite(form.role) ? form.institution_id : null,
        qualite: estRoleEntite(form.role) ? form.qualite : null,
      });
      setMsg({ t: 'ok', m: `Compte ${form.email} créé.` });
      setForm(USER_VIDE); setOuvert(false); charger();
    } catch (e2) {
      setMsg({ t: 'err', m: erreurApi(e2) });
    }
  }
  // Les refus serveur (dernier membre d'une entité, rattachement manquant) sont affichés.
  async function maj(u: Utilisateur, body: Parameters<typeof adminApi.majUser>[1]) {
    try { await adminApi.majUser(u.id, body); }
    catch (e) { toast.erreur(erreurApi(e)); }
    charger();
  }
  const toggleActif = (u: Utilisateur) => maj(u, { actif: !u.actif });
  const changerRole = (u: Utilisateur, role: string) => maj(u, { role });
  async function reset(u: Utilisateur) {
    const mdp = window.prompt(`Nouveau mot de passe pour ${u.email} (≥ 6 caractères) :`);
    if (!mdp) return;
    try { await adminApi.resetMdp(u.id, mdp); setMsg({ t: 'ok', m: 'Mot de passe réinitialisé.' }); }
    catch { setMsg({ t: 'err', m: 'Échec (6 caractères min).' }); }
  }
  async function suppr(u: Utilisateur) {
    const r = await toast.confirmer({ titre: 'Supprimer le compte', message: `Supprimer définitivement le compte ${u.email} ?`, danger: true, labelConfirmer: 'Supprimer' });
    if (!r.ok) return;
    try { await adminApi.supprimerUser(u.id); toast.succes('Compte supprimé.'); charger(); }
    catch (e) { toast.erreur((e as { response?: { data?: { error?: string } } }).response?.data?.error ?? 'Échec.'); }
  }

  return (
    <div style={S.card}>
      <div style={S.head}>
        <div style={S.cardTitle}>Comptes · {users.length}</div>
        <button style={S.primary} onClick={() => setOuvert((o) => !o)}>{ouvert ? 'Fermer' : '+ Nouveau compte'}</button>
      </div>
      {msg && <div style={msg.t === 'ok' ? S.success : S.error}>{msg.m}</div>}

      {ouvert && (
        <form onSubmit={creer} style={S.form}>
          <div style={S.grid}>
            <input style={S.input} placeholder="Nom" value={form.nom} onChange={(e) => setForm({ ...form, nom: e.target.value })} required />
            <input style={S.input} placeholder="Prénom" value={form.prenom} onChange={(e) => setForm({ ...form, prenom: e.target.value })} required />
            <input style={S.input} type="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
            <select style={S.input} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </select>
            <input style={S.input} placeholder="Fonction" value={form.fonction} onChange={(e) => setForm({ ...form, fonction: e.target.value })} />
            {estRoleEntite(form.role) && (
              <>
                <select style={S.input} value={form.institution_id ?? ''} required onChange={(e) => setForm({ ...form, institution_id: e.target.value || null })}>
                  <option value="">— Entité de rattachement —</option>
                  {entites.map((en) => <option key={en.id} value={en.id}>{en.nom}</option>)}
                </select>
                <select style={S.input} value={form.qualite ?? ''} onChange={(e) => setForm({ ...form, qualite: e.target.value || null })}>
                  <option value="">— Qualité —</option>
                  {QUALITES.map((q) => <option key={q} value={q}>{q}</option>)}
                </select>
              </>
            )}
            <input style={S.input} type="password" placeholder="Mot de passe (≥ 6)" value={form.motDePasse} onChange={(e) => setForm({ ...form, motDePasse: e.target.value })} required minLength={6} />
          </div>
          {form.role === 'bailleur' && (
            <input style={{ ...S.input, marginTop: 8 }} type="number" placeholder="ID bailleur (obligatoire pour le rôle bailleur)" onChange={(e) => setForm({ ...form, bailleur_id: Number(e.target.value) || null })} />
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}><button style={S.primary} type="submit">Créer</button></div>
        </form>
      )}

      <table style={S.table}>
        <thead><tr>{['Nom', 'Email', 'Rôle', 'Entité / qualité', 'Actif', 'Dernière connexion', 'Actions'].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id}>
              <td style={S.td}>{u.prenom} {u.nom}{u.fonction && <div style={{ fontSize: 10, color: '#888' }}>{u.fonction}</div>}</td>
              <td style={S.td}>{u.email}</td>
              <td style={S.td}>
                <select value={u.role} onChange={(e) => changerRole(u, e.target.value)} style={S.miniSelect}>
                  {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                </select>
              </td>
              <td style={S.td}>
                {u.institution_nom ?? u.bailleur_nom ?? '—'}
                {estRoleEntite(u.role) && (
                  <select value={u.qualite ?? ''} onChange={(e) => maj(u, { qualite: e.target.value || null })} style={{ ...S.miniSelect, display: 'block', marginTop: 2 }}>
                    <option value="">— Qualité —</option>
                    {QUALITES.map((q) => <option key={q} value={q}>{q}</option>)}
                  </select>
                )}
              </td>
              <td style={S.td}><span style={{ ...ui.pastille, background: u.actif ? '#DCFAE6' : '#F2F4F7', color: u.actif ? '#067647' : '#98A2B3' }}>{u.actif ? 'Actif' : 'Inactif'}</span></td>
              <td style={S.td}>{u.derniere_connexion ? new Date(u.derniere_connexion).toLocaleString('fr-FR') : '—'}</td>
              <td style={S.td}>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  <button style={S.mini} onClick={() => toggleActif(u)}>{u.actif ? 'Désactiver' : 'Activer'}</button>
                  <button style={S.mini} onClick={() => reset(u)}>Reset MDP</button>
                  {u.id !== moiId && <button style={S.miniDanger} onClick={() => suppr(u)}>Suppr.</button>}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------- Référentiels
const REF_TABLES: { cle: RefTable; label: string }[] = [
  { cle: 'bailleurs', label: 'Bailleurs' },
  { cle: 'secteurs', label: 'Secteurs' },
  { cle: 'programmes', label: 'Programmes' },
  { cle: 'partenaires_execution', label: "Partenaires d'exécution" },
];

function Referentiels() {
  const toast = useToast();
  const [table, setTable] = useState<RefTable>('bailleurs');
  const [items, setItems] = useState<RefItem[]>([]);
  const [nom, setNom] = useState('');
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const charger = useCallback(() => { adminApi.refList(table).then(setItems).catch(() => {}); }, [table]);
  useEffect(() => charger(), [charger]);

  async function ajouter(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    try { await adminApi.refCreer(table, { nom, code: code || undefined }); setNom(''); setCode(''); charger(); }
    catch (e2) { setMsg((e2 as { response?: { data?: { error?: string } } }).response?.data?.error ?? 'Échec.'); }
  }
  async function toggle(it: RefItem) { await adminApi.refMaj(table, it.id, { actif: !it.actif }).catch(() => {}); charger(); }
  // Liste des bailleurs soumis à NNO : règle non rétroactive (n'affecte pas les projets déjà financés).
  async function toggleNno(it: RefItem) {
    const r = await toast.confirmer({
      titre: it.nno_requise ? 'Retirer de la liste NNO' : 'Soumettre à NNO',
      message: it.nno_requise
        ? `« ${it.nom} » n'exigera plus de NNO pour les nouveaux financements.`
        : `Les projets qui ajouteront « ${it.nom} » parmi leurs bailleurs devront obtenir une NNO. Les projets existants ne sont pas affectés.`,
      labelConfirmer: 'Confirmer',
    });
    if (!r.ok) return;
    try { await adminApi.refMaj(table, it.id, { nno_requise: !it.nno_requise }); toast.succes('Liste des bailleurs à NNO mise à jour.'); charger(); }
    catch (e) { toast.erreur(erreurApi(e)); }
  }
  const colonnes = table === 'bailleurs' ? ['Code', 'Nom', 'Type', 'Ordre', 'NNO', 'Actif', ''] : ['Code', 'Nom', 'Type', 'Ordre', 'Actif', ''];
  async function suppr(it: RefItem) {
    const r = await toast.confirmer({
      titre: 'Supprimer le référentiel',
      message: `Supprimer « ${it.nom} » ? S'il est utilisé par des projets, désactivez-le plutôt que de le supprimer.`,
      danger: true, labelConfirmer: 'Supprimer',
    });
    if (!r.ok) return;
    try { await adminApi.refSuppr(table, it.id); toast.succes('Référentiel supprimé.'); charger(); }
    catch (e) { toast.erreur((e as { response?: { data?: { error?: string } } }).response?.data?.error ?? 'Référentiel utilisé : désactivez-le plutôt.'); }
  }

  return (
    <div style={S.card}>
      <div style={S.subtabs}>
        {REF_TABLES.map((t) => (
          <button key={t.cle} onClick={() => setTable(t.cle)} style={{ ...S.subtab, ...(table === t.cle ? S.subtabActive : {}) }}>{t.label}</button>
        ))}
      </div>
      {msg && <div style={S.error}>{msg}</div>}

      <form onSubmit={ajouter} style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        <input style={{ ...S.input, maxWidth: 120 }} placeholder="Code" value={code} onChange={(e) => setCode(e.target.value)} />
        <input style={{ ...S.input, flex: 1, minWidth: 180 }} placeholder="Nom" value={nom} onChange={(e) => setNom(e.target.value)} required />
        <button style={S.primary} type="submit">Ajouter</button>
      </form>

      <table style={S.table}>
        <thead><tr>{colonnes.map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
        <tbody>
          {items.map((it) => (
            <tr key={it.id}>
              <td style={S.td}>{it.code ?? '—'}</td>
              <td style={S.td}>{it.nom}</td>
              <td style={S.td}>{it.type ?? '—'}</td>
              <td style={S.td}>{it.ordre ?? 0}</td>
              {table === 'bailleurs' && (
                <td style={S.td}>
                  <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center', fontSize: 11, cursor: 'pointer' }} title="Bailleur exigeant une lettre de non-objection">
                    <input type="checkbox" checked={!!it.nno_requise} onChange={() => toggleNno(it)} /> soumis à NNO
                  </label>
                </td>
              )}
              <td style={S.td}><span style={{ ...ui.pastille, background: it.actif ? '#DCFAE6' : '#F2F4F7', color: it.actif ? '#067647' : '#98A2B3' }}>{it.actif ? 'Actif' : 'Inactif'}</span></td>
              <td style={S.td}>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button style={S.mini} onClick={() => toggle(it)}>{it.actif ? 'Désactiver' : 'Activer'}</button>
                  <button style={S.miniDanger} onClick={() => suppr(it)}>Suppr.</button>
                </div>
              </td>
            </tr>
          ))}
          {items.length === 0 && <tr><td style={S.td} colSpan={colonnes.length}>Aucune entrée.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------- Provinces / zones géo. (Mod 23)
function Provinces() {
  const toast = useToast();
  const [items, setItems] = useState<Province[]>([]);
  const [form, setForm] = useState({ province: '', code: '', chef_lieu: '' });
  const [editId, setEditId] = useState<number | null>(null);

  const charger = useCallback(() => { adminApi.provList().then(setItems).catch(() => {}); }, []);
  useEffect(() => charger(), [charger]);

  function reset() { setForm({ province: '', code: '', chef_lieu: '' }); setEditId(null); }
  async function soumettre(e: FormEvent) {
    e.preventDefault();
    if (!form.province || !form.code || !form.chef_lieu) { toast.erreur('Province, code et chef-lieu sont requis.'); return; }
    try {
      if (editId) { await adminApi.provMaj(editId, form); toast.succes('Province modifiée.'); }
      else { await adminApi.provCreer(form); toast.succes('Province ajoutée.'); }
      reset(); charger();
    } catch (e2) { toast.erreur((e2 as { response?: { data?: { error?: string } } }).response?.data?.error ?? 'Échec.'); }
  }
  async function supprimer(p: Province) {
    const r = await toast.confirmer({ titre: 'Supprimer la province', message: `Supprimer « ${p.province} » ? Impossible si des projets y sont rattachés.`, danger: true, labelConfirmer: 'Supprimer' });
    if (!r.ok) return;
    try { await adminApi.provSuppr(p.id); toast.succes('Province supprimée.'); charger(); }
    catch (e) { toast.erreur((e as { response?: { data?: { error?: string } } }).response?.data?.error ?? 'Province référencée : suppression impossible.'); }
  }

  return (
    <div style={S.card}>
      <div style={S.cardTitle}>Provinces · {items.length} <span style={{ fontWeight: 400, color: '#888' }}>— alimentent le sélecteur « Province » de la déclaration</span></div>
      <form onSubmit={soumettre} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 12 }}>
        <input style={S.input} placeholder="Province" value={form.province} onChange={(e) => setForm({ ...form, province: e.target.value })} />
        <input style={{ ...S.input, maxWidth: 90 }} placeholder="Code" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
        <input style={S.input} placeholder="Chef-lieu" value={form.chef_lieu} onChange={(e) => setForm({ ...form, chef_lieu: e.target.value })} />
        <button type="submit" style={S.primary}>{editId ? 'Modifier' : 'Ajouter'}</button>
        {editId && <button type="button" style={S.mini} onClick={reset}>Annuler</button>}
      </form>
      <table style={S.table}>
        <thead><tr>{['Province', 'Code', 'Chef-lieu', 'Actions'].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
        <tbody>
          {items.map((p) => (
            <tr key={p.id}>
              <td style={S.td}>{p.province}</td>
              <td style={S.td}>{p.code}</td>
              <td style={S.td}>{p.chef_lieu}</td>
              <td style={S.td}>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button style={S.mini} onClick={() => { setForm({ province: p.province, code: p.code, chef_lieu: p.chef_lieu }); setEditId(p.id); }}>Modifier</button>
                  <button style={S.miniDanger} onClick={() => supprimer(p)}>Supprimer</button>
                </div>
              </td>
            </tr>
          ))}
          {items.length === 0 && <tr><td style={S.td} colSpan={4}>Aucune province.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  wrap: { display: 'flex', flexDirection: 'column', gap: 18 },
  // Onglets principaux posés sur l'en-tête sombre (pilules translucides).
  barreOnglets: {
    display: 'flex', gap: 6, flexWrap: 'wrap', padding: 8, background: '#fff', borderRadius: 18,
    border: '1px solid #E6ECEA', boxShadow: '0 1px 2px rgba(16,24,40,.03), 0 8px 24px rgba(16,24,40,.03)',
  },
  tab: {
    display: 'inline-flex', alignItems: 'center', gap: 8, padding: '9px 16px', borderRadius: 12, fontSize: 13, fontWeight: 600,
    color: '#344054', background: 'transparent', border: '1px solid transparent', cursor: 'pointer', fontFamily: 'inherit',
  },
  tabActive: { background: '#0A2A2F', color: '#fff', border: '1px solid #0A2A2F', fontWeight: 700, boxShadow: '0 4px 12px rgba(10,42,47,.18)' },
  subtabs: { ...ui.onglets, marginBottom: 14 },
  subtab: { ...ui.onglet, padding: '7px 14px', fontSize: 12 },
  subtabActive: ui.ongletActif,
  cards: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 14 },
  kpi: ui.kpi,
  kpiVal: ui.kpiValeur,
  kpiLabel: { ...ui.kpiLibelle, fontWeight: 600 },
  card: { ...ui.carte, overflowX: 'auto' },
  cardTitle: { ...ui.carteTitre, marginBottom: 14 },
  head: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 14 },
  form: { ...ui.sousCarte, padding: '16px 18px', marginBottom: 16 },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 },
  table: ui.table,
  th: ui.th,
  td: ui.td,
  input: { ...ui.input, width: undefined },
  miniSelect: { ...ui.input, width: 'auto', padding: '5px 10px', fontSize: 12, borderRadius: 10 },
  primary: ui.btnPrimaire,
  mini: ui.btnMini,
  miniDanger: ui.btnMiniDanger,
  error: { ...ui.erreur, marginBottom: 12 },
  success: { ...ui.succes, marginBottom: 12 },
};
