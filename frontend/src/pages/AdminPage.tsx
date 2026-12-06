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
import { useToast } from '../components/toastContexte';
import { ROLES, ROLES_ENTITE, ROLE_LABELS, QUALITES, type Role } from '../auth/types';
import { entitesApi, type EntiteListe } from '../api/entites';
import { EntitesPage } from './EntitesPage';
import { ParametresAdmin, ReddAdmin } from './AdminLotC';
import { BoiteEnvoiAdmin } from './BoiteEnvoiAdmin';
import { Link } from 'react-router-dom';
import { EnTetePage } from '../components/EnTetePage';
import { BoutonExporter } from '../components/BoutonExporter';
import { Icone, type NomIcone } from '../components/Icones';
import { StatutBadge } from '../components/WorkflowSteps';
import { Pagination } from '../components/Pagination';
import { usePagination } from '../lib/pagination';
import { ui } from '../styles/theme';
import { t, locale } from '../i18n';

const estRoleEntite = (r: string) => ROLES_ENTITE.includes(r as Role);
const erreurApi = (e: unknown, defaut = t('Échec.')) =>
  (e as { response?: { data?: { error?: string } } }).response?.data?.error ?? defaut;
type Onglet = 'audit' | 'users' | 'referentiels' | 'provinces' | 'entites' | 'parametres' | 'emails' | 'redd';

export function AdminPage() {
  const { can, user } = useAuth();
  const [onglet, setOnglet] = useState<Onglet>('audit');

  const onglets: { cle: Onglet; label: string; icone: NomIcone; visible: boolean }[] = [
    { cle: 'audit', label: t('Journal d’audit'), icone: 'liste', visible: can('admin:dashboard') },
    { cle: 'users', label: t('Utilisateurs'), icone: 'personnes', visible: can('admin:users') },
    { cle: 'entites', label: t('Entités'), icone: 'batiment', visible: can('admin:entites') },
    { cle: 'referentiels', label: t('Référentiels'), icone: 'registre', visible: can('referentiel:manage') },
    { cle: 'provinces', label: t('Zones géographiques / Provinces'), icone: 'globe', visible: can('referentiel:manage') },
    { cle: 'parametres', label: t('Paramètres'), icone: 'admin', visible: can('referentiel:manage') },
    { cle: 'emails', label: t('Boîte d’envoi'), icone: 'envoyer', visible: can('admin:system') },
    { cle: 'redd', label: 'REDD+', icone: 'arbre', visible: can('redd:manage') },
  ];
  const visibles = onglets.filter((o) => o.visible);
  const actif = visibles.some((o) => o.cle === onglet) ? onglet : visibles[0]?.cle;

  return (
    <div className="page">
      <EnTetePage icone="admin" surtitre={t('Administration')} titre={t('Pilotage de la plateforme')}
        sous={t('Journal d’audit, comptes, entités, référentiels et paramètres. Chaque modification est journalisée.')}
        actions={(
          <>
            {can('projet:import') && (
              <Link to="/import"><Icone nom="telecharger" taille={15} /> {t('Reprise Excel des projets')}</Link>
            )}
            {actif === 'audit' && can('audit:export') && (
              <BoutonExporter jeu="audit" titre={t("Journal d'audit")} pdf={false}
                parametres={() => ({ filtres: t('Journal complet (50 000 dernières entrées au plus)') })} />
            )}
            {actif === 'entites' && can('entite:manage') && (
              <BoutonExporter jeu="entites" titre={t('Registre des entités')} pdf={false}
                parametres={() => ({ filtres: t('Toutes les entités (administration)') })} />
            )}
          </>
        )} />
      {/* Onglets dans une barre blanche dédiée, sous le bandeau : plus lisibles que sur fond sombre. */}
      <nav style={S.barreOnglets} role="tablist" aria-label={t("Sections de l'administration")}>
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
      {actif === 'emails' && <BoiteEnvoiAdmin />}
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
        <div style={{ ...S.cardTitle, display: 'flex', alignItems: 'center', gap: 8 }}><Icone nom="alerte" taille={17} style={{ color: '#DC6803' }} /> {t('Alertes — projets à actualiser ou dormants (')}{alertes.length})</div>
        <table style={S.table}>
          <thead><tr>{[t('Code projet'), t('Projet'), t('Entité'), t('État'), t('Dernière mise à jour validée')].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
          <tbody>
            {alertes.map((a) => (
              <tr key={a.id}>
                <td style={S.td}>{a.code_projet}</td>
                <td style={S.td}>{a.nom}</td>
                <td style={S.td}>{a.institution_nom ?? '—'}</td>
                <td style={S.td}>
                  <StatutBadge statut={a.etat === 'dormant' ? 'dormant' : 'a_actualiser'} />
                </td>
                <td style={S.td}>{a.derniere_validation ? new Date(a.derniere_validation).toLocaleDateString(locale()) : t('jamais')}</td>
              </tr>
            ))}
            {alertes.length === 0 && <tr><td style={S.td} colSpan={5}>{t('Aucune alerte.')}</td></tr>}
          </tbody>
        </table>
      </div>

      <div style={S.card}>
        <div style={S.cardTitle}>{t("Journal d'audit ·")} {audit.length} {t('dernières entrées')}</div>
        <table style={S.table}>
          <thead><tr>{[t('Date'), t('Acteur'), t('Action'), t('Table'), t('Statut')].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
          <tbody>
            {pagAudit.visibles.map((e) => (
              <tr key={e.id}>
                <td style={S.td}>{new Date(e.cree_le).toLocaleString(locale())}</td>
                <td style={S.td}>{e.prenom || e.nom ? `${e.prenom ?? ''} ${e.nom ?? ''}`.trim() : (e.email ?? t('Système'))}</td>
                <td style={S.td}>{e.action}</td>
                <td style={S.td}>{e.table_concernee}</td>
                <td style={S.td}>{[e.ancien_statut, e.nouveau_statut].filter(Boolean).map((s) => t(String(s))).join(' → ') || '—'}</td>
              </tr>
            ))}
            {audit.length === 0 && <tr><td style={S.td} colSpan={5}>{t('Aucune entrée.')}</td></tr>}
          </tbody>
        </table>
        <Pagination etat={pagAudit} libelle={t('entrée(s)')} />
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
    const mdp = window.prompt(t('Nouveau mot de passe pour {email} (≥ 6 caractères) :', { email: u.email }));
    if (!mdp) return;
    try { await adminApi.resetMdp(u.id, mdp); setMsg({ t: 'ok', m: t('Mot de passe réinitialisé.') }); }
    catch { setMsg({ t: 'err', m: t('Échec (6 caractères min).') }); }
  }
  async function suppr(u: Utilisateur) {
    const r = await toast.confirmer({ titre: t('Supprimer le compte'), message: t('Supprimer définitivement le compte {email} ?', { email: u.email }), danger: true, labelConfirmer: t('Supprimer') });
    if (!r.ok) return;
    try { await adminApi.supprimerUser(u.id); toast.succes(t('Compte supprimé.')); charger(); }
    catch (e) { toast.erreur((e as { response?: { data?: { error?: string } } }).response?.data?.error ?? t('Échec.')); }
  }

  return (
    <div style={S.card}>
      <div style={S.head}>
        <div style={S.cardTitle}>{t('Comptes ·')} {users.length}</div>
        <button style={S.primary} onClick={() => setOuvert((o) => !o)}>{ouvert ? t('Fermer') : t('+ Nouveau compte')}</button>
      </div>
      {msg && <div style={msg.t === 'ok' ? S.success : S.error}>{msg.m}</div>}

      {ouvert && (
        <form onSubmit={creer} style={S.form}>
          <div style={S.grid}>
            <input style={S.input} placeholder={t('Nom')} value={form.nom} onChange={(e) => setForm({ ...form, nom: e.target.value })} required />
            <input style={S.input} placeholder={t('Prénom')} value={form.prenom} onChange={(e) => setForm({ ...form, prenom: e.target.value })} required />
            <input style={S.input} type="email" placeholder={t('Email')} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
            <select style={S.input} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </select>
            <input style={S.input} placeholder={t('Fonction')} value={form.fonction} onChange={(e) => setForm({ ...form, fonction: e.target.value })} />
            {estRoleEntite(form.role) && (
              <>
                <select style={S.input} value={form.institution_id ?? ''} required onChange={(e) => setForm({ ...form, institution_id: e.target.value || null })}>
                  <option value="">{t('— Entité de rattachement —')}</option>
                  {entites.map((en) => <option key={en.id} value={en.id}>{en.nom}</option>)}
                </select>
                <select style={S.input} value={form.qualite ?? ''} onChange={(e) => setForm({ ...form, qualite: e.target.value || null })}>
                  <option value="">{t('— Qualité —')}</option>
                  {QUALITES.map((q) => <option key={q} value={q}>{t(q)}</option>)}
                </select>
              </>
            )}
            <input style={S.input} type="password" placeholder={t('Mot de passe (≥ 6)')} value={form.motDePasse} onChange={(e) => setForm({ ...form, motDePasse: e.target.value })} required minLength={6} />
          </div>
          {form.role === 'bailleur' && (
            <input style={{ ...S.input, marginTop: 8 }} type="number" placeholder={t('ID bailleur (obligatoire pour le rôle bailleur)')} onChange={(e) => setForm({ ...form, bailleur_id: Number(e.target.value) || null })} />
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}><button style={S.primary} type="submit">{t('Créer')}</button></div>
        </form>
      )}

      <table style={S.table}>
        <thead><tr>{[t('Nom'), t('Email'), t('Rôle'), t('Entité / qualité'), t('Actif'), t('Dernière connexion'), t('Actions')].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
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
                    <option value="">{t('— Qualité —')}</option>
                    {QUALITES.map((q) => <option key={q} value={q}>{t(q)}</option>)}
                  </select>
                )}
              </td>
              <td style={S.td}><span style={{ ...ui.pastille, background: u.actif ? '#DCFAE6' : '#F2F4F7', color: u.actif ? '#067647' : '#98A2B3' }}>{u.actif ? t('Actif') : t('Inactif')}</span></td>
              <td style={S.td}>{u.derniere_connexion ? new Date(u.derniere_connexion).toLocaleString(locale()) : '—'}</td>
              <td style={S.td}>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  <button style={S.mini} onClick={() => toggleActif(u)}>{u.actif ? t('Désactiver') : t('Activer')}</button>
                  <button style={S.mini} onClick={() => reset(u)}>{t('Reset MDP')}</button>
                  {u.id !== moiId && <button style={S.miniDanger} onClick={() => suppr(u)}>{t('Suppr.')}</button>}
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
  { cle: 'bailleurs', label: t('Bailleurs') },
  { cle: 'secteurs', label: t('Secteurs') },
  { cle: 'programmes', label: t('Programmes') },
  { cle: 'partenaires_execution', label: t("Partenaires d'exécution") },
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
    catch (e2) { setMsg((e2 as { response?: { data?: { error?: string } } }).response?.data?.error ?? t('Échec.')); }
  }
  async function toggle(it: RefItem) { await adminApi.refMaj(table, it.id, { actif: !it.actif }).catch(() => {}); charger(); }
  // Liste des bailleurs soumis à NNO : règle non rétroactive (n'affecte pas les projets déjà financés).
  async function toggleNno(it: RefItem) {
    const r = await toast.confirmer({
      titre: it.nno_requise ? t('Retirer de la liste NNO') : t('Soumettre à NNO'),
      message: it.nno_requise
        ? t("« {nom} » n'exigera plus de NNO pour les nouveaux financements.", { nom: it.nom })
        : t('Les projets qui ajouteront « {nom} » parmi leurs bailleurs devront obtenir une NNO. Les projets existants ne sont pas affectés.', { nom: it.nom }),
      labelConfirmer: t('Confirmer'),
    });
    if (!r.ok) return;
    try { await adminApi.refMaj(table, it.id, { nno_requise: !it.nno_requise }); toast.succes(t('Liste des bailleurs à NNO mise à jour.')); charger(); }
    catch (e) { toast.erreur(erreurApi(e)); }
  }
  const colonnes = (table === 'bailleurs' ? ['Code', 'Nom', 'Type', 'Ordre', 'NNO', 'Actif', ''] : ['Code', 'Nom', 'Type', 'Ordre', 'Actif', '']).map((c) => (c ? t(c) : c));
  async function suppr(it: RefItem) {
    const r = await toast.confirmer({
      titre: t('Supprimer le référentiel'),
      message: t("Supprimer « {nom} » ? S'il est utilisé par des projets, désactivez-le plutôt que de le supprimer.", { nom: it.nom }),
      danger: true, labelConfirmer: t('Supprimer'),
    });
    if (!r.ok) return;
    try { await adminApi.refSuppr(table, it.id); toast.succes(t('Référentiel supprimé.')); charger(); }
    catch (e) { toast.erreur((e as { response?: { data?: { error?: string } } }).response?.data?.error ?? t('Référentiel utilisé : désactivez-le plutôt.')); }
  }

  return (
    <div style={S.card}>
      <div style={S.subtabs}>
        {REF_TABLES.map((tx) => (
          <button key={tx.cle} onClick={() => setTable(tx.cle)} style={{ ...S.subtab, ...(table === tx.cle ? S.subtabActive : {}) }}>{tx.label}</button>
        ))}
      </div>
      {msg && <div style={S.error}>{msg}</div>}

      <form onSubmit={ajouter} style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        <input style={{ ...S.input, maxWidth: 120 }} placeholder={t('Code')} value={code} onChange={(e) => setCode(e.target.value)} />
        <input style={{ ...S.input, flex: 1, minWidth: 180 }} placeholder={t('Nom')} value={nom} onChange={(e) => setNom(e.target.value)} required />
        <button style={S.primary} type="submit">{t('Ajouter')}</button>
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
                  <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center', fontSize: 11, cursor: 'pointer' }} title={t('Bailleur exigeant une lettre de non-objection')}>
                    <input type="checkbox" checked={!!it.nno_requise} onChange={() => toggleNno(it)} /> {t('soumis à NNO')}
                  </label>
                </td>
              )}
              <td style={S.td}><span style={{ ...ui.pastille, background: it.actif ? '#DCFAE6' : '#F2F4F7', color: it.actif ? '#067647' : '#98A2B3' }}>{it.actif ? t('Actif') : t('Inactif')}</span></td>
              <td style={S.td}>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button style={S.mini} onClick={() => toggle(it)}>{it.actif ? t('Désactiver') : t('Activer')}</button>
                  <button style={S.miniDanger} onClick={() => suppr(it)}>{t('Suppr.')}</button>
                </div>
              </td>
            </tr>
          ))}
          {items.length === 0 && <tr><td style={S.td} colSpan={colonnes.length}>{t('Aucune entrée.')}</td></tr>}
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
    if (!form.province || !form.code || !form.chef_lieu) { toast.erreur(t('Province, code et chef-lieu sont requis.')); return; }
    try {
      if (editId) { await adminApi.provMaj(editId, form); toast.succes(t('Province modifiée.')); }
      else { await adminApi.provCreer(form); toast.succes(t('Province ajoutée.')); }
      reset(); charger();
    } catch (e2) { toast.erreur((e2 as { response?: { data?: { error?: string } } }).response?.data?.error ?? t('Échec.')); }
  }
  async function supprimer(p: Province) {
    const r = await toast.confirmer({ titre: t('Supprimer la province'), message: t('Supprimer « {province} » ? Impossible si des projets y sont rattachés.', { province: p.province }), danger: true, labelConfirmer: t('Supprimer') });
    if (!r.ok) return;
    try { await adminApi.provSuppr(p.id); toast.succes(t('Province supprimée.')); charger(); }
    catch (e) { toast.erreur((e as { response?: { data?: { error?: string } } }).response?.data?.error ?? t('Province référencée : suppression impossible.')); }
  }

  return (
    <div style={S.card}>
      <div style={S.cardTitle}>{t('Provinces ·')} {items.length} <span style={{ fontWeight: 400, color: '#888' }}>{t('— alimentent le sélecteur « Province » de la déclaration')}</span></div>
      <form onSubmit={soumettre} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 12 }}>
        <input style={S.input} placeholder={t('Province')} value={form.province} onChange={(e) => setForm({ ...form, province: e.target.value })} />
        <input style={{ ...S.input, maxWidth: 90 }} placeholder={t('Code')} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
        <input style={S.input} placeholder={t('Chef-lieu')} value={form.chef_lieu} onChange={(e) => setForm({ ...form, chef_lieu: e.target.value })} />
        <button type="submit" style={S.primary}>{editId ? t('Modifier') : t('Ajouter')}</button>
        {editId && <button type="button" style={S.mini} onClick={reset}>{t('Annuler')}</button>}
      </form>
      <table style={S.table}>
        <thead><tr>{[t('Province'), t('Code'), t('Chef-lieu'), t('Actions')].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
        <tbody>
          {items.map((p) => (
            <tr key={p.id}>
              <td style={S.td}>{p.province}</td>
              <td style={S.td}>{p.code}</td>
              <td style={S.td}>{p.chef_lieu}</td>
              <td style={S.td}>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button style={S.mini} onClick={() => { setForm({ province: p.province, code: p.code, chef_lieu: p.chef_lieu }); setEditId(p.id); }}>{t('Modifier')}</button>
                  <button style={S.miniDanger} onClick={() => supprimer(p)}>{t('Supprimer')}</button>
                </div>
              </td>
            </tr>
          ))}
          {items.length === 0 && <tr><td style={S.td} colSpan={4}>{t('Aucune province.')}</td></tr>}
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
