import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  entitesApi,
  CATEGORIES_ENTITE,
  API_ORIGINE,
  type EntiteListe,
  type NouvelleEntite,
} from '../api/entites';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../components/Toast';

const VIDE: NouvelleEntite = {
  nom: '',
  categorie: CATEGORIES_ENTITE[1],
  ministere_tutelle: '',
  telephone: '',
  adresse: '',
  referent_technique_nom: '',
  referent_technique_prenom: '',
  referent_technique_email: '',
  referent_technique_tel: '',
  point_focal_nom: '',
  point_focal_prenom: '',
  point_focal_email: '',
  point_focal_tel: '',
};

export function EntitesPage() {
  const { can } = useAuth();
  const toast = useToast();
  const [entites, setEntites] = useState<EntiteListe[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [form, setForm] = useState<NouvelleEntite>(VIDE);
  const [logo, setLogo] = useState<File | null>(null);
  const [formOuvert, setFormOuvert] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [succes, setSucces] = useState<string | null>(null);

  const peutCreer = can('entite:create');
  const peutValider = can('entite:validate');
  const peutGerer = can('entite:manage') || can('entite:edit:own');

  const charger = useCallback(() => {
    entitesApi.liste().then(setEntites).catch(() => setErreur('Impossible de charger les entités.'));
  }, []);
  useEffect(() => charger(), [charger]);

  function set<K extends keyof NouvelleEntite>(k: K, v: NouvelleEntite[K]) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  async function creer(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    setSucces(null);
    setEnvoi(true);
    try {
      const { id } = await entitesApi.creer(form);
      if (logo) await entitesApi.uploadLogo(id, logo);
      toast.succes(`Entité « ${form.nom} » créée.`);
      setSucces(`Entité « ${form.nom} » créée (en attente de validation DSO).`);
      setForm(VIDE);
      setLogo(null);
      setFormOuvert(false);
      charger();
    } catch (e2) {
      const err = e2 as { response?: { data?: { error?: string } } };
      setErreur(err.response?.data?.error ?? "Échec de la création de l'entité.");
    } finally {
      setEnvoi(false);
    }
  }

  async function valider(ent: EntiteListe, champ: 'membre' | 'accreditee', valeur: boolean) {
    setErreur(null);
    try {
      await entitesApi.validation(ent.id, { [champ]: valeur });
      toast.succes(`Statut « ${champ === 'membre' ? 'membre AGADEV/AND' : 'accréditée'} » mis à jour.`);
      charger();
    } catch {
      toast.erreur('Échec de la validation.');
    }
  }

  async function supprimer(ent: EntiteListe) {
    const r = await toast.confirmer({
      titre: "Supprimer l'entité",
      message: `Supprimer « ${ent.nom} » ? Impossible si elle est référencée par un projet.`,
      danger: true, labelConfirmer: 'Supprimer',
    });
    if (!r.ok) return;
    setErreur(null);
    try {
      await entitesApi.supprimer(ent.id);
      toast.succes('Entité supprimée.');
      charger();
    } catch (e) {
      const err = e as { response?: { data?: { error?: string } } };
      toast.erreur(err.response?.data?.error ?? 'Suppression impossible (entité référencée).');
    }
  }

  return (
    <div style={S.card}>
      <div style={S.head}>
        <div style={S.cardTitle}>Entités · {entites.length}</div>
        {peutCreer && (
          <button style={S.primary} onClick={() => setFormOuvert((o) => !o)}>
            {formOuvert ? 'Fermer' : '+ Nouvelle entité'}
          </button>
        )}
      </div>

      {erreur && <div style={S.error}>{erreur}</div>}
      {succes && <div style={S.success}>{succes}</div>}

      {formOuvert && peutCreer && (
        <form onSubmit={creer} style={S.form}>
          <div style={S.secTitle}>Identification de l'entité</div>
          <div style={S.grid}>
            <F label="Nom" req full>
              <input style={S.input} value={form.nom} onChange={(e) => set('nom', e.target.value)} required minLength={2} />
            </F>
            <F label="Catégorie / appartenance" req>
              <select style={S.input} value={form.categorie} onChange={(e) => set('categorie', e.target.value)}>
                {CATEGORIES_ENTITE.map((c) => <option key={c}>{c}</option>)}
              </select>
            </F>
            <F label="Ministère de tutelle">
              <input style={S.input} value={form.ministere_tutelle} onChange={(e) => set('ministere_tutelle', e.target.value)} />
            </F>
            <F label="Téléphone (standard)">
              <input style={S.input} value={form.telephone} onChange={(e) => set('telephone', e.target.value)} />
            </F>
            <F label="Adresse / coordonnées" full>
              <input style={S.input} value={form.adresse} onChange={(e) => set('adresse', e.target.value)} />
            </F>
          </div>

          <div style={S.secTitle}>Référent technique</div>
          <div style={S.grid}>
            <F label="Nom" req><input style={S.input} value={form.referent_technique_nom} onChange={(e) => set('referent_technique_nom', e.target.value)} required /></F>
            <F label="Prénom" req><input style={S.input} value={form.referent_technique_prenom} onChange={(e) => set('referent_technique_prenom', e.target.value)} required /></F>
            <F label="Email" req><input type="email" style={S.input} value={form.referent_technique_email} onChange={(e) => set('referent_technique_email', e.target.value)} required /></F>
            <F label="Téléphone" req><input style={S.input} value={form.referent_technique_tel} onChange={(e) => set('referent_technique_tel', e.target.value)} required /></F>
          </div>

          <div style={S.secTitle}>Point focal projet</div>
          <div style={S.grid}>
            <F label="Nom" req><input style={S.input} value={form.point_focal_nom} onChange={(e) => set('point_focal_nom', e.target.value)} required /></F>
            <F label="Prénom" req><input style={S.input} value={form.point_focal_prenom} onChange={(e) => set('point_focal_prenom', e.target.value)} required /></F>
            <F label="Email" req><input type="email" style={S.input} value={form.point_focal_email} onChange={(e) => set('point_focal_email', e.target.value)} required /></F>
            <F label="Téléphone" req><input style={S.input} value={form.point_focal_tel} onChange={(e) => set('point_focal_tel', e.target.value)} required /></F>
          </div>

          <div style={S.secTitle}>Logo (optionnel · PNG/JPG ≤ 2 Mo)</div>
          <input type="file" accept="image/png,image/jpeg" onChange={(e) => setLogo(e.target.files?.[0] ?? null)} style={{ fontSize: 12, marginBottom: 12 }} />

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" style={S.primary} disabled={envoi}>{envoi ? 'Envoi…' : "Créer l'entité"}</button>
          </div>
        </form>
      )}

      <table style={S.table}>
        <thead>
          <tr>
            {['Logo', 'Entité', 'Catégorie', 'Membre AGADEV/AND', 'Accréditée', 'Validation'].map((h) => (
              <th key={h} style={S.th}>{h}</th>
            ))}
            {peutGerer && <th style={S.th}></th>}
          </tr>
        </thead>
        <tbody>
          {entites.map((e) => (
            <tr key={e.id}>
              <td style={S.td}>
                {e.logo_url ? (
                  <img src={`${API_ORIGINE}${e.logo_url}`} alt="" style={{ width: 28, height: 28, objectFit: 'contain', borderRadius: 4 }} />
                ) : (
                  <span style={{ color: '#ccc' }}>—</span>
                )}
              </td>
              <td style={S.td}>
                <div style={{ fontWeight: 600 }}>{e.nom}</div>
                {e.ministere_tutelle && <div style={{ fontSize: 10, color: '#888' }}>{e.ministere_tutelle}</div>}
              </td>
              <td style={S.td}>{e.categorie ?? e.type}</td>
              <td style={S.td}><Pastille on={e.statut_membre_agadev} /></td>
              <td style={S.td}><Pastille on={e.statut_accreditee} /></td>
              <td style={S.td}>
                {peutValider ? (
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                    <button style={btn(e.statut_membre_agadev)} onClick={() => valider(e, 'membre', !e.statut_membre_agadev)}>
                      {e.statut_membre_agadev ? 'Retirer membre' : 'Valider membre'}
                    </button>
                    <button style={btn(e.statut_accreditee)} onClick={() => valider(e, 'accreditee', !e.statut_accreditee)}>
                      {e.statut_accreditee ? 'Retirer accréd.' : 'Accréditer'}
                    </button>
                  </div>
                ) : (
                  <span style={{ color: '#bbb', fontSize: 11 }}>—</span>
                )}
              </td>
              {peutGerer && (
                <td style={S.td}>
                  <button style={S.danger} onClick={() => supprimer(e)}>Supprimer</button>
                </td>
              )}
            </tr>
          ))}
          {entites.length === 0 && (
            <tr><td style={S.td} colSpan={peutGerer ? 7 : 6}>Aucune entité.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function Pastille({ on }: { on: boolean }) {
  return (
    <span style={{ fontSize: 11, fontWeight: 600, color: on ? '#1E8449' : '#aaa' }}>
      {on ? '✓ Oui' : '— Non'}
    </span>
  );
}

function F({ label, req, full, children }: { label: string; req?: boolean; full?: boolean; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, gridColumn: full ? '1 / -1' : undefined }}>
      <label style={{ fontSize: 11, color: '#666', fontWeight: 600 }}>
        {label} {req && <span style={{ color: '#922B21' }}>*</span>}
      </label>
      {children}
    </div>
  );
}

const btn = (on: boolean): React.CSSProperties => ({
  fontSize: 10,
  padding: '4px 8px',
  borderRadius: 6,
  border: 'none',
  color: '#fff',
  cursor: 'pointer',
  fontWeight: 600,
  background: on ? '#922B21' : '#1E8449',
});

const S: Record<string, React.CSSProperties> = {
  card: { background: '#fff', border: '1px solid #e0e0e0', borderRadius: 12, padding: '.875rem 1.125rem', overflowX: 'auto' },
  head: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  cardTitle: { fontSize: 13, fontWeight: 600, color: '#555' },
  form: { border: '1px solid #eee', borderRadius: 10, padding: '12px 14px', marginBottom: 16, background: '#fafbfc' },
  secTitle: { fontSize: 12, fontWeight: 600, color: '#1A5276', margin: '6px 0 8px', paddingBottom: 4, borderBottom: '2px solid #AED6F1' },
  grid: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 8 },
  input: { padding: '7px 10px', borderRadius: 8, border: '1px solid #ddd', fontSize: 12, fontFamily: 'inherit', width: '100%' },
  primary: { padding: '8px 16px', borderRadius: 8, border: 'none', background: '#1A5276', color: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer' },
  danger: { fontSize: 10, padding: '4px 8px', borderRadius: 6, border: '1px solid #F1948A', background: '#fff', color: '#922B21', cursor: 'pointer', fontWeight: 600 },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 12 },
  th: { padding: '8px 9px', textAlign: 'left', fontWeight: 600, color: '#666', borderBottom: '1px solid #e0e0e0', background: '#f9f9f9', fontSize: 11, whiteSpace: 'nowrap' },
  td: { padding: '8px 9px', borderBottom: '1px solid #f0f0f0', verticalAlign: 'middle' },
  error: { padding: '8px 12px', background: '#FDEDEC', border: '1px solid #F1948A', color: '#922B21', borderRadius: 8, fontSize: 12, marginBottom: 10 },
  success: { padding: '8px 12px', background: '#EAFAF1', border: '1px solid #A9DFBF', color: '#1E8449', borderRadius: 8, fontSize: 12, marginBottom: 10 },
};
