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
  type TauxSaisi,
} from '../api/admin';
import { projetsApi } from '../api/projets';
import { definirTaux } from '../lib/devise';
import { formatDate } from '../lib/format';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../components/Toast';
import { ROLES, ROLES_ENTITE, ROLE_LABELS, QUALITES, type Role } from '../auth/types';
import { entitesApi, type EntiteListe } from '../api/entites';
import { EntitesPage } from './EntitesPage';

const estRoleEntite = (r: string) => ROLES_ENTITE.includes(r as Role);
const erreurApi = (e: unknown, defaut = 'Échec.') =>
  (e as { response?: { data?: { error?: string } } }).response?.data?.error ?? defaut;
type Onglet = 'audit' | 'users' | 'referentiels' | 'provinces' | 'taux' | 'entites';

export function AdminPage() {
  const { can, user } = useAuth();
  const [onglet, setOnglet] = useState<Onglet>('audit');

  const onglets: { cle: Onglet; label: string; visible: boolean }[] = [
    { cle: 'audit', label: 'Journal d’audit', visible: can('admin:dashboard') },
    { cle: 'users', label: 'Utilisateurs', visible: can('admin:users') },
    { cle: 'entites', label: 'Entités', visible: can('admin:entites') },
    { cle: 'referentiels', label: 'Référentiels', visible: can('referentiel:manage') },
    { cle: 'provinces', label: 'Zones géographiques / Provinces', visible: can('referentiel:manage') },
    { cle: 'taux', label: 'Taux de change', visible: can('referentiel:manage') },
  ];
  const visibles = onglets.filter((o) => o.visible);
  const actif = visibles.some((o) => o.cle === onglet) ? onglet : visibles[0]?.cle;

  return (
    <div style={S.wrap}>
      <div style={S.tabs}>
        {visibles.map((o) => (
          <button key={o.cle} onClick={() => setOnglet(o.cle)} style={{ ...S.tab, ...(actif === o.cle ? S.tabActive : {}) }}>
            {o.label}
          </button>
        ))}
      </div>
      {actif === 'audit' && <JournalAudit />}
      {actif === 'users' && <Users moiId={user?.id ?? ''} />}
      {actif === 'entites' && <EntitesPage />}
      {actif === 'referentiels' && <Referentiels />}
      {actif === 'provinces' && <Provinces />}
      {actif === 'taux' && <TauxChange />}
    </div>
  );
}

// ---------------------------------------------------------- Journal d'audit (Mod 1/13)
function JournalAudit() {
  const [alertes, setAlertes] = useState<Alerte[]>([]);
  const [audit, setAudit] = useState<AuditEntree[]>([]);

  useEffect(() => {
    adminApi.alertes().then(setAlertes).catch(() => {});
    adminApi.audit(50).then(setAudit).catch(() => {});
  }, []);

  return (
    <>
      <div style={S.card}>
        <div style={S.cardTitle}>⚠ Alertes — projets à actualiser ou dormants ({alertes.length})</div>
        <table style={S.table}>
          <thead><tr>{['Code projet', 'Projet', 'Entité', 'État', 'Dernière mise à jour validée'].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
          <tbody>
            {alertes.map((a) => (
              <tr key={a.id}>
                <td style={S.td}>{a.code_projet}</td>
                <td style={S.td}>{a.nom}</td>
                <td style={S.td}>{a.institution_nom ?? '—'}</td>
                <td style={S.td}>
                  <span style={{ fontWeight: 600, fontSize: 11, color: a.etat === 'dormant' ? '#922B21' : '#B9770E' }}>
                    {a.etat === 'dormant' ? 'Dormant' : 'À actualiser'}
                  </span>
                </td>
                <td style={S.td}>{a.derniere_validation ? new Date(a.derniere_validation).toLocaleDateString('fr-FR') : 'jamais'}</td>
              </tr>
            ))}
            {alertes.length === 0 && <tr><td style={S.td} colSpan={5}>Aucune alerte.</td></tr>}
          </tbody>
        </table>
      </div>

      <div style={S.card}>
        <div style={S.cardTitle}>Journal d'audit ({audit.length})</div>
        <table style={S.table}>
          <thead><tr>{['Date', 'Acteur', 'Action', 'Table', 'Statut'].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
          <tbody>
            {audit.map((e) => (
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
              <td style={S.td}><span style={{ color: u.actif ? '#1E8449' : '#aaa', fontWeight: 600, fontSize: 11 }}>{u.actif ? '✓ Actif' : '— Inactif'}</span></td>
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
        <thead><tr>{['Code', 'Nom', 'Type', 'Ordre', 'Actif', ''].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
        <tbody>
          {items.map((it) => (
            <tr key={it.id}>
              <td style={S.td}>{it.code ?? '—'}</td>
              <td style={S.td}>{it.nom}</td>
              <td style={S.td}>{it.type ?? '—'}</td>
              <td style={S.td}>{it.ordre ?? 0}</td>
              <td style={S.td}><span style={{ color: it.actif ? '#1E8449' : '#aaa', fontWeight: 600, fontSize: 11 }}>{it.actif ? '✓' : '—'}</span></td>
              <td style={S.td}>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button style={S.mini} onClick={() => toggle(it)}>{it.actif ? 'Désactiver' : 'Activer'}</button>
                  <button style={S.miniDanger} onClick={() => suppr(it)}>Suppr.</button>
                </div>
              </td>
            </tr>
          ))}
          {items.length === 0 && <tr><td style={S.td} colSpan={6}>Aucune entrée.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------- Taux de change (lot B)
// Conversion d'AFFICHAGE uniquement (saisie en USD). Seul USD/XAF est saisi, daté et sourcé ;
// EUR/XAF est la parité fixe 655,957. Aucun taux n'est supprimé : l'historique est conservé.
function TauxChange() {
  const toast = useToast();
  const [items, setItems] = useState<TauxSaisi[]>([]);
  const [valeur, setValeur] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [source, setSource] = useState('');

  const charger = useCallback(() => { adminApi.tauxList().then(setItems).catch(() => {}); }, []);
  useEffect(() => charger(), [charger]);

  async function ajouter(e: FormEvent) {
    e.preventDefault();
    try {
      await adminApi.tauxCreer({ devise: 'USD', xaf_par_unite: Number(valeur), date_effet: date, source });
      toast.succes('Taux enregistré.');
      setValeur(''); setSource('');
      charger();
      projetsApi.reference().then((r) => definirTaux(r.taux ?? [])).catch(() => {});
    } catch (e2) { toast.erreur(erreurApi(e2)); }
  }

  return (
    <div style={S.card}>
      <p style={{ fontSize: 12, color: '#475569', marginTop: 0 }}>
        Les montants sont saisis en USD ; ces taux servent uniquement à l'affichage en XAF ou en EUR.
        Le taux en vigueur est le plus récent dont la date d'effet est atteinte.
      </p>
      <form onSubmit={ajouter} style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{ fontSize: 13 }}>1 USD =</span>
        <input style={{ ...S.input, maxWidth: 120 }} type="number" min={0.0001} step="0.0001" placeholder="XAF" aria-label="XAF pour 1 USD"
          value={valeur} onChange={(e) => setValeur(e.target.value)} required />
        <span style={{ fontSize: 13 }}>XAF au</span>
        <input style={{ ...S.input, maxWidth: 160 }} type="date" aria-label="Date d'effet" value={date} onChange={(e) => setDate(e.target.value)} required />
        <input style={{ ...S.input, flex: 1, minWidth: 200 }} placeholder="Source (ex. BEAC, cours du jour)" aria-label="Source"
          value={source} onChange={(e) => setSource(e.target.value)} required minLength={3} />
        <button style={S.primary} type="submit">Ajouter</button>
      </form>
      <table style={S.table}>
        <thead><tr>{['Devise', 'XAF par unité', "Date d'effet", 'Source', 'Saisi par'].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
        <tbody>
          {items.map((t) => (
            <tr key={t.id}>
              <td style={S.td}>{t.devise}</td>
              <td style={S.td}>{Number(t.xaf_par_unite).toLocaleString('fr-FR')}</td>
              <td style={S.td}>{formatDate(t.date_effet)}</td>
              <td style={S.td}>{t.source ?? '—'}</td>
              <td style={S.td}>{t.saisi_par_nom ?? '—'}</td>
            </tr>
          ))}
          {items.length === 0 && <tr><td style={S.td} colSpan={5}>Aucun taux.</td></tr>}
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
  wrap: { display: 'flex', flexDirection: 'column', gap: 14 },
  tabs: { display: 'flex', gap: 6, flexWrap: 'wrap' },
  tab: { padding: '8px 16px', borderRadius: 6, fontSize: 13, fontWeight: 600, color: '#475569', background: '#F8FAFC', border: '1px solid #E2E8F0', cursor: 'pointer', transition: 'all 0.15s ease' },
  tabActive: { background: '#E0F2FE', color: '#0369A1', borderColor: '#BAE6FD' },
  subtabs: { display: 'flex', gap: 5, marginBottom: 12, flexWrap: 'wrap' },
  subtab: { padding: '5px 12px', borderRadius: 6, fontSize: 12, fontWeight: 600, color: '#475569', background: '#F8FAFC', border: '1px solid #E2E8F0', cursor: 'pointer' },
  subtabActive: { background: '#E0F2FE', color: '#0369A1', borderColor: '#BAE6FD' },
  cards: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 },
  kpi: { background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 10, padding: '14px 16px', boxShadow: '0 1px 3px rgba(0,0,0,0.02)' },
  kpiVal: { fontSize: 24, fontWeight: 700, color: '#0F172A', fontVariantNumeric: 'tabular-nums' },
  kpiLabel: { fontSize: 11, color: '#64748B', marginTop: 2, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.3px' },
  card: { background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 10, padding: '1.25rem', overflowX: 'auto', boxShadow: '0 1px 3px rgba(0,0,0,0.02)' },
  cardTitle: { fontSize: 13, fontWeight: 700, color: '#0F172A', marginBottom: 12 },
  head: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  form: { border: '1px solid #E2E8F0', borderRadius: 8, padding: '14px 16px', marginBottom: 16, background: '#F8FAFC' },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 12 },
  th: { padding: '10px 10px', textAlign: 'left', fontWeight: 600, color: '#475569', borderBottom: '1px solid #E2E8F0', background: '#F8FAFC', fontSize: 11, whiteSpace: 'nowrap', textTransform: 'uppercase', letterSpacing: '0.3px' },
  td: { padding: '10px 10px', borderBottom: '1px solid #F1F5F9', verticalAlign: 'middle', color: '#0F172A' },
  input: { padding: '7px 10px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', fontSize: 12, fontFamily: 'inherit' },
  miniSelect: { fontSize: 11, padding: '4px 8px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF' },
  primary: { padding: '8px 16px', borderRadius: 6, border: 'none', background: '#1A5276', color: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer' },
  mini: { fontSize: 11, padding: '4px 9px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#334155', cursor: 'pointer', fontWeight: 600 },
  miniDanger: { fontSize: 11, padding: '4px 9px', borderRadius: 6, border: '1px solid #FECACA', background: '#FEF2F2', color: '#991B1B', cursor: 'pointer', fontWeight: 600 },
  error: { padding: '10px 14px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', borderRadius: 8, fontSize: 12, marginBottom: 12 },
  success: { padding: '10px 14px', background: '#DCFCE7', border: '1px solid #BBF7D0', color: '#15803D', borderRadius: 8, fontSize: 12, marginBottom: 12 },
};
