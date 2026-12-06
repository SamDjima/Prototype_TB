import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  entitesApi,
  CATEGORIES_ENTITE,
  type EntiteListe,
  type NouvelleEntite,
} from '../api/entites';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../components/toastContexte';
import { ActionsIcones } from '../components/ActionsIcones';
import { LogoEntite } from '../components/LogoEntite';
import { Icone } from '../components/Icones';
import { C, ui } from '../styles/theme';
import { projetsApi } from '../api/projets';
import { t } from '../i18n';

type Secteur = { id: number; nom: string };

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
  const peutSupprimer = can('entite:manage'); // PF ne peut pas supprimer (Mod 21)
  const peutEditerInfos = can('entite:manage') || can('entite:edit:own'); // Mod 19
  const peutModifier = peutValider || peutSupprimer || peutEditerInfos;
  const [fCat, setFCat] = useState('');
  const [fMembre, setFMembre] = useState('');   // '', 'oui', 'non'
  const [fBailleur, setFBailleur] = useState(''); // '', 'oui' (catégorie Bailleur de fonds)
  const [sel, setSel] = useState<string | null>(null); // entité dont le panneau d'actions est ouvert
  const [editId, setEditId] = useState<string | null>(null); // entité en cours d'édition (Mod 19)

  const charger = useCallback(() => {
    entitesApi.liste().then(setEntites).catch(() => setErreur(t('Impossible de charger les entités.')));
  }, []);
  useEffect(() => charger(), [charger]);
  const [secteurs, setSecteurs] = useState<Secteur[]>([]);
  useEffect(() => { if (peutValider) projetsApi.reference().then((r) => setSecteurs(r.secteurs)).catch(() => {}); }, [peutValider]);

  function set<K extends keyof NouvelleEntite>(k: K, v: NouvelleEntite[K]) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  // Bloc Validateur facultatif, mais complet dès qu'un champ est saisi.
  const validateurEntame = [form.point_focal_nom, form.point_focal_prenom, form.point_focal_email, form.point_focal_tel]
    .some((v) => v.trim() !== '');

  function fermerForm() { setForm(VIDE); setLogo(null); setFormOuvert(false); setEditId(null); }

  // Charge une entité dans le formulaire pour édition (Mod 19).
  async function ouvrirEdition(ent: EntiteListe) {
    try {
      const e = await entitesApi.fiche(ent.id);
      const s = (k: string) => (e[k] == null ? '' : String(e[k]));
      setForm({
        nom: s('nom'), categorie: s('categorie') || CATEGORIES_ENTITE[1], ministere_tutelle: s('ministere_tutelle'),
        telephone: s('telephone'), adresse: s('adresse'),
        referent_technique_nom: s('referent_technique_nom'), referent_technique_prenom: s('referent_technique_prenom'),
        referent_technique_email: s('referent_technique_email'), referent_technique_tel: s('referent_technique_tel'),
        point_focal_nom: s('point_focal_nom'), point_focal_prenom: s('point_focal_prenom'),
        point_focal_email: s('point_focal_email'), point_focal_tel: s('point_focal_tel'),
      });
      setEditId(ent.id);
      setFormOuvert(true);
      setSel(null);
    } catch { toast.erreur(t("Impossible de charger l'entité.")); }
  }

  async function soumettre(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    setSucces(null);
    setEnvoi(true);
    try {
      if (editId) {
        const r = await entitesApi.modifier(editId, form);
        if (logo) await entitesApi.uploadLogo(editId, logo);
        toast.succes(r.revalidationRequise ? t('Modification enregistrée — soumise à validation DSO.') : t('Entité mise à jour.'));
      } else {
        const { id } = await entitesApi.creer(form);
        if (logo) await entitesApi.uploadLogo(id, logo);
        toast.succes(`Entité « ${form.nom} » créée.`);
      }
      fermerForm();
      charger();
    } catch (e2) {
      const err = e2 as { response?: { data?: { error?: string } } };
      const msg = err.response?.data?.error ?? t("Échec de l'enregistrement de l'entité.");
      setErreur(msg);
      toast.erreur(msg);
    } finally {
      setEnvoi(false);
    }
  }

  async function valider(ent: EntiteListe, champ: ChampStatut, valeur: boolean) {
    setErreur(null);
    try {
      await entitesApi.validation(ent.id, { [champ]: valeur });
      toast.succes(t('Statut « {v1} » mis à jour.', { v1: LIBELLE_STATUT[champ] }));
      charger();
    } catch {
      toast.erreur(t('Échec de la validation.'));
    }
  }

  // Option « lecture sectorielle » (§5.1) : lecture des projets actifs des secteurs choisis.
  async function majLecture(ent: EntiteListe, active: boolean, secteurIds: number[]) {
    try {
      await entitesApi.lectureSectorielle(ent.id, { active, secteur_ids: secteurIds });
      toast.succes(t('Lecture sectorielle mise à jour.'));
      charger();
    } catch {
      toast.erreur(t('Échec de la mise à jour de la lecture sectorielle.'));
    }
  }

  async function validerStatut(ent: EntiteListe) {
    setErreur(null);
    try {
      await entitesApi.validerStatut(ent.id, 'Validée');
      toast.succes(t('Entité « {nom} » validée — prise en compte dans le registre.', { nom: ent.nom }));
      charger();
    } catch {
      toast.erreur(t("Échec de la validation de l'entité."));
    }
  }

  async function supprimer(ent: EntiteListe) {
    const r = await toast.confirmer({
      titre: t("Supprimer l'entité"),
      message: t('Supprimer « {nom} » ? Impossible si elle est référencée par un projet.', { nom: ent.nom }),
      danger: true, labelConfirmer: t('Supprimer'),
    });
    if (!r.ok) return;
    setErreur(null);
    try {
      await entitesApi.supprimer(ent.id);
      toast.succes(t('Entité supprimée.'));
      charger();
    } catch (e) {
      const err = e as { response?: { data?: { error?: string } } };
      toast.erreur(err.response?.data?.error ?? t('Suppression impossible (entité référencée).'));
    }
  }

  const categories = [...new Set(entites.map((e) => e.categorie ?? e.type).filter(Boolean))].sort() as string[];
  const entitesFiltres = entites.filter((e) => {
    if (fCat && (e.categorie ?? e.type) !== fCat) return false;
    if (fMembre === 'oui' && !e.statut_membre_and) return false;
    if (fMembre === 'non' && e.statut_membre_and) return false;
    if (fBailleur === 'oui' && (e.categorie ?? '') !== 'Bailleur de fonds') return false;
    return true;
  });
  const filtreActif = !!(fCat || fMembre || fBailleur);

  return (
    <div style={S.card}>
      <div style={S.head}>
        <div style={S.cardTitle}>{t('Entités ·')} {entitesFiltres.length}{filtreActif ? ` / ${entites.length}` : ''}</div>
        {peutCreer && !editId && (
          <button style={S.primary} onClick={() => (formOuvert ? fermerForm() : setFormOuvert(true))}>
            {formOuvert ? t('Fermer') : t('+ Nouvelle entité')}
          </button>
        )}
      </div>

      {/* Filtres (Mod 20) — accessibles à tous les profils du module */}
      <div style={S.filtres}>
        <select style={S.fSelect} value={fCat} onChange={(e) => setFCat(e.target.value)}>
          <option value="">{t('Catégorie (toutes)')}</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select style={S.fSelect} value={fMembre} onChange={(e) => setFMembre(e.target.value)}>
          <option value="">{t('Membre AND (tous)')}</option>
          <option value="oui">{t('Membre')}</option>
          <option value="non">{t('Non membre')}</option>
        </select>
        <select style={S.fSelect} value={fBailleur} onChange={(e) => setFBailleur(e.target.value)}>
          <option value="">{t('Bailleur (tous)')}</option>
          <option value="oui">{t('Bailleurs de fonds')}</option>
        </select>
        {filtreActif && <button style={S.resetBtn} onClick={() => { setFCat(''); setFMembre(''); setFBailleur(''); }}>{t('Réinitialiser ×')}</button>}
      </div>

      {erreur && <div style={S.error}>{erreur}</div>}
      {succes && <div style={S.success}>{succes}</div>}

      {formOuvert && (peutCreer || editId) && (
        <form onSubmit={soumettre} style={S.form}>
          <div style={S.secTitle}>
            {editId ? t('Modifier l’entité') : t("Identification de l'entité")}
            {editId && !peutValider && <span style={{ fontWeight: 400, color: '#888' }}> {t('— la modification sera soumise à validation DSO')}</span>}
          </div>
          <div style={S.grid}>
            <F label={t('Nom')} req full>
              <input style={S.input} value={form.nom} onChange={(e) => set('nom', e.target.value)} required minLength={2} />
            </F>
            <F label={t('Catégorie / appartenance')} req>
              <select style={S.input} value={form.categorie} onChange={(e) => set('categorie', e.target.value)}>
                {CATEGORIES_ENTITE.map((c) => <option key={c} value={c}>{t(c)}</option>)}
              </select>
            </F>
            <F label={t('Ministère de tutelle')}>
              <input style={S.input} value={form.ministere_tutelle} onChange={(e) => set('ministere_tutelle', e.target.value)} />
            </F>
            <F label={t('Téléphone (standard)')}>
              <input style={S.input} value={form.telephone} onChange={(e) => set('telephone', e.target.value)} />
            </F>
            <F label={t('Adresse / coordonnées')} full>
              <input style={S.input} value={form.adresse} onChange={(e) => set('adresse', e.target.value)} />
            </F>
          </div>

          <div style={S.secTitle}>{t("Déclarant de l'entité")}</div>
          <div style={S.aide}>{t("Personne qui déclare et met à jour les projets de l'entité (qualité « point focal » ou « référent projet » au choix de l'entité). Les comptes de connexion sont créés séparément par l'administrateur.")}</div>
          <div style={S.grid}>
            <F label={t('Nom')} req><input style={S.input} value={form.referent_technique_nom} onChange={(e) => set('referent_technique_nom', e.target.value)} required /></F>
            <F label={t('Prénom')} req><input style={S.input} value={form.referent_technique_prenom} onChange={(e) => set('referent_technique_prenom', e.target.value)} required /></F>
            <F label={t('Email')} req><input type="email" style={S.input} value={form.referent_technique_email} onChange={(e) => set('referent_technique_email', e.target.value)} required /></F>
            <F label={t('Téléphone')} req><input style={S.input} value={form.referent_technique_tel} onChange={(e) => set('referent_technique_tel', e.target.value)} required /></F>
          </div>

          <div style={S.secTitle}>{t("Validateur de l'entité")} <span style={{ fontWeight: 500, color: '#667085' }}>{t('(facultatif)')}</span></div>
          <div style={S.aide}>{t("Double contrôle interne avant le DSO. Binôme recommandé ; laissez vide si l'entité ne compte qu'une personne (envoi direct au DSO).")}</div>
          <div style={S.grid}>
            <F label={t('Nom')}><input style={S.input} value={form.point_focal_nom} onChange={(e) => set('point_focal_nom', e.target.value)} required={validateurEntame} /></F>
            <F label={t('Prénom')}><input style={S.input} value={form.point_focal_prenom} onChange={(e) => set('point_focal_prenom', e.target.value)} required={validateurEntame} /></F>
            <F label={t('Email')}><input type="email" style={S.input} value={form.point_focal_email} onChange={(e) => set('point_focal_email', e.target.value)} required={validateurEntame} /></F>
            <F label={t('Téléphone')}><input style={S.input} value={form.point_focal_tel} onChange={(e) => set('point_focal_tel', e.target.value)} required={validateurEntame} /></F>
          </div>

          <div style={S.secTitle}>{t('Logo (optionnel · PNG/JPG ≤ 2 Mo)')}</div>
          <input type="file" accept="image/png,image/jpeg" onChange={(e) => setLogo(e.target.files?.[0] ?? null)} style={{ fontSize: 12, marginBottom: 12 }} />

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" style={S.resetBtn} onClick={fermerForm}>{t('Annuler')}</button>
            <button type="submit" style={S.primary} disabled={envoi}>
              {envoi ? t('Envoi…') : editId ? t('Enregistrer les modifications') : t("Créer l'entité")}
            </button>
          </div>
        </form>
      )}

      <table style={S.table}>
        <thead>
          <tr>
            {[t('Logo'), t('Entité'), t('Catégorie'), t('Membre AND'), t('Accréditée'), t('Actions')].map((h) => (
              <th key={h} style={S.th}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {entitesFiltres.map((e) => (
            <FragmentEntite key={e.id} e={e}
              ouvert={sel === e.id}
              peutValider={peutValider}
              peutSupprimer={peutSupprimer}
              peutEditerInfos={peutEditerInfos}
              peutModifier={peutModifier}
              onVoir={() => setSel(sel === e.id ? null : e.id)}
              onModifier={() => setSel(sel === e.id ? null : e.id)}
              onValider={(champ, val) => valider(e, champ, val)}
              secteurs={secteurs}
              onLecture={(active, ids) => majLecture(e, active, ids)}
              onValiderStatut={() => validerStatut(e)}
              onSupprimer={() => supprimer(e)}
              onEditer={() => ouvrirEdition(e)}
            />
          ))}
          {entitesFiltres.length === 0 && (
            <tr><td style={S.td} colSpan={6}>{entites.length === 0 ? t('Aucune entité.') : t('Aucune entité ne correspond aux filtres.')}</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

// Ligne d'entité + panneau d'actions repliable (👁️/✏️, Mod 21).
type ChampStatut = 'membre' | 'candidate' | 'accreditee';
const LIBELLE_STATUT: Record<ChampStatut, string> = {
  membre: t('membre AND'),
  candidate: t("candidate à l'accréditation"),
  accreditee: t('accréditée'),
};

function FragmentEntite({ e, ouvert, peutValider, peutSupprimer, peutEditerInfos, peutModifier, onVoir, onModifier, onValider, onValiderStatut, onSupprimer, onEditer, secteurs, onLecture }: {
  e: EntiteListe; ouvert: boolean; peutValider: boolean; peutSupprimer: boolean; peutEditerInfos: boolean; peutModifier: boolean;
  onVoir: () => void; onModifier: () => void; onValider: (c: ChampStatut, v: boolean) => void; onValiderStatut: () => void; onSupprimer: () => void; onEditer: () => void;
  secteurs: Secteur[]; onLecture: (active: boolean, ids: number[]) => void;
}) {
  const sansMembre = e.nb_membres === 0;
  const enAttente = e.statut === 'En attente';
  return (
    <>
      <tr>
        <td style={S.td}>
          <LogoEntite nom={e.nom} logoUrl={e.logo_url} />
        </td>
        <td style={S.td}>
          <div style={{ fontWeight: 600 }}>
            {e.nom}
            {enAttente && <span style={S.badgeAttente} title={t('Modifiée — en attente de validation DSO ; absente du registre')}><Icone nom="sablier" taille={11} /> {t('En attente')}</span>}
            {sansMembre && (
              <span style={S.badgeAttente} title={t("Aucun déclarant ni validateur actif : l'entité ne peut ni déclarer ni mettre à jour ses projets")}>
                <Icone nom="alerte" taille={11} /> {t('Aucun membre')}
              </span>
            )}
          </div>
          {e.ministere_tutelle && <div style={{ fontSize: 10, color: '#888' }}>{e.ministere_tutelle}</div>}
        </td>
        <td style={S.td}>{t(e.categorie ?? e.type ?? '')}</td>
        <td style={S.td}><Pastille on={e.statut_membre_and} /></td>
        <td style={S.td}>
          {e.candidate_accreditation
            ? <span style={{ fontSize: 11, fontWeight: 600, color: '#DC6803' }}>{t('Candidate')}</span>
            : <Pastille on={e.statut_accreditee} />}
        </td>
        <td style={S.td}>
          <ActionsIcones onVoir={onVoir} onModifier={onModifier} peutModifier={peutModifier} titreVoir={t("Voir l'entité")} titreModifier={t('Valider / gérer')} />
        </td>
      </tr>
      {ouvert && (
        <tr>
          <td colSpan={6} style={{ ...S.td, background: '#F9FBFD' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 12, marginBottom: peutModifier ? 10 : 0 }}>
              <div><strong>{t('Statut :')}</strong> {e.statut ?? '—'}</div>
              <div><strong>{t('Catégorie :')}</strong> {e.categorie ?? e.type}</div>
              <div><strong>{t('Membre AND :')}</strong> {e.statut_membre_and ? t('Oui') : t('Non')}</div>
              <div><strong>{t('Accréditée :')}</strong> {e.statut_accreditee ? t('Oui') : e.candidate_accreditation ? t('Candidate') : t('Non')}</div>
              <div><strong>{t('Membres actifs :')}</strong> {e.nb_membres} · <strong>{t('Projets :')}</strong> {e.nb_projets}</div>
              <div><strong>{t('Lecture sectorielle :')}</strong> {e.lecture_sectorielle
                ? secteurs.filter((s) => e.secteurs_lecture.includes(s.id)).map((s) => s.nom).join(', ') || t('activée')
                : 'non'}</div>
            </div>
            {peutModifier && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {peutEditerInfos && <button style={S.primary} onClick={onEditer}>{t('Modifier les informations')}</button>}
                {peutValider && enAttente && (
                  <button style={S.valider} onClick={onValiderStatut} title={t("Valider l'entité pour la publier au registre")}>
                    <Icone nom="coche" taille={14} /> {t("Valider l'entité (mise en ligne)")}
                  </button>
                )}
                {peutValider && (
                  <>
                    <button style={btn(e.statut_membre_and)} onClick={() => onValider('membre', !e.statut_membre_and)}>
                      {e.statut_membre_and ? t('Retirer membre') : t('Valider membre')}
                    </button>
                    {!e.statut_accreditee && (
                      <button style={btn(e.candidate_accreditation)} onClick={() => onValider('candidate', !e.candidate_accreditation)}>
                        {e.candidate_accreditation ? t('Retirer candidature') : t('Candidate à l’accréditation')}
                      </button>
                    )}
                    <button style={btn(e.statut_accreditee)} onClick={() => onValider('accreditee', !e.statut_accreditee)}>
                      {e.statut_accreditee ? t('Retirer accréd.') : t('Accréditer')}
                    </button>
                  </>
                )}
                {peutSupprimer && <button style={S.danger} onClick={onSupprimer}>{t('Supprimer')}</button>}
              </div>
            )}
            {peutValider && secteurs.length > 0 && <LectureSectorielle e={e} secteurs={secteurs} onEnregistrer={onLecture} />}
          </td>
        </tr>
      )}
    </>
  );
}

// Éditeur de l'option « lecture sectorielle » : aucune validation, lecture seule des projets actifs.
function LectureSectorielle({ e, secteurs, onEnregistrer }: {
  e: EntiteListe; secteurs: Secteur[]; onEnregistrer: (active: boolean, ids: number[]) => void;
}) {
  const [active, setActive] = useState(e.lecture_sectorielle);
  const [ids, setIds] = useState<number[]>(e.secteurs_lecture);
  const basculer = (id: number) => setIds((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  return (
    <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid #E6ECEA', fontSize: 12, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <input type="checkbox" checked={active} onChange={(ev) => setActive(ev.target.checked)} />
        <span style={{ fontWeight: 700, color: '#101828' }}>{t('Lecture sectorielle')}</span>
        <span style={{ color: '#667085' }}>{t('— lecture des projets actifs des secteurs cochés, sans droit de validation')}</span>
      </label>
      {active && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px' }}>
          {secteurs.map((s) => (
            <label key={s.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <input type="checkbox" checked={ids.includes(s.id)} onChange={() => basculer(s.id)} /> {s.nom}
            </label>
          ))}
        </div>
      )}
      <button style={S.primary} onClick={() => onEnregistrer(active, active ? ids : [])}>
        <Icone nom="enregistrer" taille={14} /> {t('Enregistrer')}
      </button>
    </div>
  );
}

function Pastille({ on }: { on: boolean }) {
  return (
    <span style={{ ...ui.pastille, background: on ? '#DCFAE6' : '#F2F4F7', color: on ? '#067647' : '#98A2B3' }}>
      {on ? t('Oui') : t('Non')}
    </span>
  );
}

function F({ label, req, full, children }: { label: string; req?: boolean; full?: boolean; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, gridColumn: full ? '1 / -1' : undefined }}>
      <label style={{ fontSize: 12, color: '#475467', fontWeight: 600 }}>
        {label} {req && <span style={{ color: '#D92D20' }}>*</span>}
      </label>
      {children}
    </div>
  );
}

const btn = (on: boolean): React.CSSProperties => ({
  ...ui.btnMini,
  border: 'none',
  color: '#fff',
  background: on ? '#D92D20' : '#079455',
});

const S: Record<string, React.CSSProperties> = {
  card: { ...ui.carte, overflowX: 'auto' },
  head: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 16 },
  cardTitle: ui.carteTitre,
  filtres: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 },
  fSelect: { ...ui.filtre, cursor: 'pointer' },
  resetBtn: { ...ui.btnMini, height: 38, padding: '0 14px', color: C.rougeFonce, borderColor: '#FECDCA', background: C.rougeClair },
  form: { ...ui.sousCarte, padding: '16px 18px', marginBottom: 16 },
  secTitle: { fontSize: 13, fontWeight: 800, color: C.encre, margin: '8px 0 10px', paddingBottom: 6, borderBottom: `1px solid ${C.ligne}` },
  aide: { fontSize: 11.5, color: C.doux, margin: '-4px 0 10px', lineHeight: 1.45 },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12, marginBottom: 10 },
  input: ui.input,
  primary: ui.btnPrimaire,
  valider: ui.btnSucces,
  badgeAttente: { ...ui.pastille, marginLeft: 8, fontSize: 10.5, color: C.ambre, background: C.ambreClair },
  danger: ui.btnMiniDanger,
  table: ui.table,
  th: ui.th,
  td: ui.td,
  error: { ...ui.erreur, marginBottom: 12 },
  success: { ...ui.succes, marginBottom: 12 },
};
