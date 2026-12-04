import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { projetsApi, type DonneesReference, type NouveauProjet } from '../api/projets';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../components/Toast';
import { formatMontant } from '../lib/format';
import type { AuthenticatedUser } from '../auth/types';

const STATUTS_PROJET = ['Idée', 'Concept note', 'En recherche', 'Approuvé', 'En cours', 'Clôturé'];
const TYPES_ACTION = ['Adaptation', 'Atténuation', 'Transversal'];
const ETAPES = ['Identification', 'Financement', 'Résumé'];

function creerFormulaireNeuf(reference: DonneesReference, u: AuthenticatedUser | null): NouveauProjet {
  const userInstValide = u?.institution_id && reference.institutions.some((i) => i.id === u.institution_id);
  const instParDefaut = userInstValide ? u!.institution_id! : (reference.institutions[0]?.id ?? '');

  return {
    code_projet: '',
    nom: '',
    description: '',
    pipeline: 'amont_non_finance',
    statut_projet: 'Idée',
    type_action: 'Adaptation',
    secteur_id: reference.secteurs[0]?.id ?? 0,
    bailleur_id: null,
    localisation_id: reference.provinces[0]?.id ?? 0,
    institution_id: instParDefaut,
    beneficiaire: '',
    est_fvc: false,
    est_redd: false,
    montant_engage: 0,
    montant_approuve: 0,
    montant_decaisse: 0,
    programme: '',
    code_partenaire: '',
    partenaire_execution: '',
    date_debut: '',
    date_fin_prevue: '',
    resultats_attendus: '',
    recommandations: '',
    sources_biblio: '',
    referent_nom: (u?.role === 'declarant' || u?.role === 'validateur') && u ? `${u.prenom} ${u.nom}`.trim() : '',
    referent_tel: '',
    referent_email: (u?.role === 'declarant' || u?.role === 'validateur') && u ? u.email : '',
  };
}

export function DeclarerProjetPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const toast = useToast();
  const [ref, setRef] = useState<DonneesReference | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [brouillonExiste, setBrouillonExiste] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [etape, setEtape] = useState(0);
  const [erreurs, setErreurs] = useState<Set<keyof NouveauProjet>>(new Set());
  const [form, setForm] = useState<NouveauProjet | null>(null);
  // NNO jointe dès la déclaration (facultative) : si le déclarant la détient déjà.
  const [fichierNno, setFichierNno] = useState<File | null>(null);
  const hautRef = useRef<HTMLDivElement>(null);

  const cleBrouillon = user ? `agadev:brouillon:${user.id}` : null;

  // Nettoyage de l'ancien brouillon global non partitionné
  useEffect(() => {
    try {
      localStorage.removeItem('agadev:brouillon-projet');
    } catch { /* ignore */ }
  }, []);

  // Chargement des données de référence et initialisation d'un formulaire NEUF
  useEffect(() => {
    projetsApi
      .reference()
      .then((r) => {
        setRef(r);
        setForm(creerFormulaireNeuf(r, user));

        // Vérification de l'existence d'un brouillon sauvegardé POUR CE COMPTE
        if (cleBrouillon) {
          const sauv = localStorage.getItem(cleBrouillon);
          if (sauv) {
            setBrouillonExiste(true);
          }
        }
      })
      .catch(() => setErreur('Impossible de charger les données de référence.'));
  }, [user, cleBrouillon]);

  function restaurerBrouillon() {
    if (!cleBrouillon || !ref) return;
    try {
      const brut = localStorage.getItem(cleBrouillon);
      if (!brut) return;
      const parsed = JSON.parse(brut) as Partial<NouveauProjet>;

      // Assainissement strict des clés étrangères pour garantir la cohérence
      const secteurValide = ref.secteurs.some((s) => s.id === parsed.secteur_id)
        ? parsed.secteur_id!
        : (ref.secteurs[0]?.id ?? 0);

      const provinceValide = ref.provinces.some((p) => p.id === parsed.localisation_id)
        ? parsed.localisation_id!
        : (ref.provinces[0]?.id ?? 0);

      const instValide = ref.institutions.some((i) => i.id === parsed.institution_id)
        ? parsed.institution_id!
        : (ref.institutions[0]?.id ?? '');

      const bailleurValide = parsed.bailleur_id && ref.bailleurs.some((b) => b.id === parsed.bailleur_id)
        ? parsed.bailleur_id
        : null;

      const neuf = creerFormulaireNeuf(ref, user);
      setForm({
        ...neuf,
        ...parsed,
        secteur_id: secteurValide,
        localisation_id: provinceValide,
        institution_id: instValide,
        bailleur_id: bailleurValide,
      });
      setBrouillonExiste(false);
      toast.succes('Brouillon restauré pour ce profil.');
    } catch {
      toast.erreur('Échec de la restauration du brouillon.');
    }
  }

  function supprimerBrouillon() {
    if (cleBrouillon) {
      localStorage.removeItem(cleBrouillon);
    }
    setBrouillonExiste(false);
    toast.succes('Brouillon effacé.');
  }

  function reinitialiserFormulaire() {
    if (!ref) return;
    setForm(creerFormulaireNeuf(ref, user));
    setErreurs(new Set());
    setErreur(null);
    setEtape(0);
    toast.succes('Formulaire réinitialisé à neuf.');
  }

  function set<K extends keyof NouveauProjet>(k: K, v: NouveauProjet[K]) {
    setForm((f) => (f ? { ...f, [k]: v } : null));
    setErreurs((e) => { const n = new Set(e); n.delete(k); return n; });
  }

  function champsManquants(e: number): Set<keyof NouveauProjet> {
    const m = new Set<keyof NouveauProjet>();
    if (!form || !ref) return m;

    if (e === 0) {
      if (!form.code_projet || form.code_projet.trim().length < 2) m.add('code_projet');
      if (!form.nom || form.nom.trim().length < 3) m.add('nom');
      if (!form.secteur_id || !ref.secteurs.some((s) => s.id === form.secteur_id)) m.add('secteur_id');
      if (!form.localisation_id || !ref.provinces.some((p) => p.id === form.localisation_id)) m.add('localisation_id');
      if (!form.date_debut) m.add('date_debut');
      if (!form.date_fin_prevue) m.add('date_fin_prevue');
    }
    if (e === 1) {
      if (!form.code_partenaire || form.code_partenaire.trim().length < 1) m.add('code_partenaire');
      if (form.pipeline === 'actif_finance' && (!form.bailleur_id || !ref.bailleurs.some((b) => b.id === form.bailleur_id))) {
        m.add('bailleur_id');
      }
      if (!form.resultats_attendus || !form.resultats_attendus.trim()) m.add('resultats_attendus');
    }
    return m;
  }

  function datesIncoherentes(): boolean {
    if (!form) return false;
    return !!(form.date_debut && form.date_fin_prevue && form.date_fin_prevue < form.date_debut);
  }

  function montantsIncoherents(): boolean {
    if (!form || form.pipeline !== 'actif_finance') return false;
    const { montant_engage: en = 0, montant_approuve: ap = 0, montant_decaisse: de = 0 } = form;
    return !(de <= ap && ap <= en);
  }

  function allerVers(cible: number) {
    setErreur(null);
    if (!form) return;
    if (cible > etape) {
      const m = champsManquants(etape);
      if (m.size) {
        setErreurs(m);
        setErreur('Veuillez compléter les champs obligatoires (en rouge).');
        hautRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      if (etape === 0 && datesIncoherentes()) {
        setErreurs((s) => new Set(s).add('date_fin_prevue'));
        setErreur('La date de fin prévisionnelle doit être postérieure à la date de début.');
        hautRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      if (etape === 1 && montantsIncoherents()) {
        setErreur('Les montants doivent vérifier : décaissé ≤ approuvé ≤ engagé.');
        hautRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
    }
    setEtape(Math.max(0, Math.min(ETAPES.length - 1, cible)));
    hautRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function enregistrerBrouillon() {
    if (!form || !cleBrouillon) return;
    localStorage.setItem(cleBrouillon, JSON.stringify(form));
    setInfo('Brouillon enregistré pour votre profil.');
    toast.succes('Brouillon enregistré.');
    setTimeout(() => setInfo(null), 3000);
  }

  // Création : brouillon non soumis, ou soumission immédiate au circuit (§6).
  async function creer(soumettre: boolean) {
    if (!form || !ref) return;
    setErreur(null);
    for (let e = 0; e <= 1; e++) {
      const m = champsManquants(e);
      if (m.size) { setErreurs(m); setEtape(e); setErreur('Champs obligatoires manquants.'); return; }
    }
    if (datesIncoherentes()) { setEtape(0); setErreurs(new Set(['date_fin_prevue'])); setErreur('La date de fin prévisionnelle doit être postérieure à la date de début.'); return; }
    if (montantsIncoherents()) { setEtape(1); setErreur('Montants incohérents.'); return; }
    setEnvoi(true);
    try {
      // L'entité déclarante est toujours celle du compte : le serveur l'impose.
      const { institution_id: _ignore, ...donnees } = form;
      void _ignore;
      const projet = await projetsApi.creer({
        ...donnees,
        bailleur_id: form.pipeline === 'actif_finance' ? form.bailleur_id : null,
      });
      if (cleBrouillon) localStorage.removeItem(cleBrouillon);
      try { localStorage.removeItem('agadev:brouillon-projet'); } catch { /* ignore */ }
      if (fichierNno && projet.nno_requise) {
        try { await projetsApi.deposerNno(projet.id, fichierNno); }
        catch { toast.erreur('Projet créé, mais le dépôt de la NNO a échoué : déposez-la depuis la fiche projet.'); }
      }
      let message = `Projet « ${projet.nom} » enregistré en brouillon (non soumis).`;
      if (soumettre) {
        const r = await projetsApi.transition(projet.id, 'soumettre');
        message = r.information ?? `Projet « ${projet.nom} » soumis à la validation.`;
      }
      toast.succes(message);
      setSuccesEtRedirige(projet.id, message);
    } catch (e2) {
      const err = e2 as { response?: { data?: { error?: string } } };
      const msg = err.response?.data?.error ?? 'Échec de la création du projet.';
      setErreur(msg);
      toast.erreur(msg);
    } finally {
      setEnvoi(false);
    }
  }

  function setSuccesEtRedirige(id: string, message: string) {
    setInfo(`${message} Ouverture de la fiche projet…`);
    setTimeout(() => navigate(`/projets/${id}`), 1200);
  }

  if (!ref || !form) {
    return <div style={{ color: '#888', padding: '1rem' }}>{erreur ?? 'Chargement du formulaire…'}</div>;
  }

  const estGcfFvc = (code?: string | null) => code === 'FVC' || code === 'GCF';
  const bfinanceur = ref.bailleurs.find((b) => b.id === form.bailleur_id);
  const messageNno = estGcfFvc(bfinanceur?.code);
  const err = (k: keyof NouveauProjet) => erreurs.has(k);
  const champStyle = (k: keyof NouveauProjet) => ({ ...S.input, ...(err(k) ? S.inputErr : {}) });
  const selMontant = (e: React.FocusEvent<HTMLInputElement>) => e.currentTarget.select();

  const nomSecteur = ref.secteurs.find((s) => s.id === form.secteur_id)?.nom ?? '—';
  const nomProvince = ref.provinces.find((p) => p.id === form.localisation_id)?.province ?? '—';
  const nomInst = ref.institutions.find((i) => i.id === user?.institution_id)?.nom ?? 'Votre entité';

  return (
    <div style={S.card} ref={hautRef}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: '#0F172A' }}>
          Déclaration d'un nouveau projet
        </div>
        <button
          type="button"
          onClick={reinitialiserFormulaire}
          style={{
            fontSize: 11,
            fontWeight: 600,
            background: '#FFFFFF',
            border: '1px solid #CBD5E1',
            borderRadius: 6,
            padding: '5px 12px',
            color: '#475569',
            cursor: 'pointer',
          }}
          title="Réinitialiser tous les champs à neuf"
        >
          🔄 Nouveau formulaire vierge
        </button>
      </div>

      <div style={S.notice}>
        <strong>Workflow 1 — Déclaration projet</strong> · Le projet est créé au statut{' '}
        <strong>Brouillon</strong> ; sa validation (technique puis nationale) suit dans le registre.
      </div>

      {brouillonExiste && (
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
          flexWrap: 'wrap',
          background: '#F0F9FF',
          border: '1px solid #BAE6FD',
          borderRadius: 8,
          padding: '10px 14px',
          marginBottom: 16,
          fontSize: 12,
          color: '#0369A1',
        }}>
          <div>
            💾 <strong>Brouillon non finalisé détecté</strong> pour votre compte.
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={restaurerBrouillon}
              style={{ fontSize: 11, fontWeight: 600, background: '#0284C7', color: '#fff', border: 'none', borderRadius: 6, padding: '5px 12px', cursor: 'pointer' }}
            >
              Reprendre ce brouillon
            </button>
            <button
              type="button"
              onClick={supprimerBrouillon}
              style={{ fontSize: 11, fontWeight: 600, background: '#FFFFFF', color: '#475569', border: '1px solid #CBD5E1', borderRadius: 6, padding: '5px 12px', cursor: 'pointer' }}
            >
              Ignorer / Effacer
            </button>
          </div>
        </div>
      )}

      {/* Barre de progression (3 étapes) */}
      <div style={S.stepper}>
        {ETAPES.map((lbl, i) => {
          const done = i < etape;
          const active = i === etape;
          return (
            <div key={lbl} style={{ display: 'flex', alignItems: 'center', flex: 1 }}>
              <button onClick={() => allerVers(i)} style={S.stepBtn} title={lbl}>
                <span style={{ ...S.stepNum, background: done ? '#1E8449' : active ? '#1A5276' : '#e0e0e0', color: done || active ? '#fff' : '#999' }}>
                  {done ? '✓' : i + 1}
                </span>
                <span style={{ fontSize: 12, fontWeight: active ? 700 : 500, color: active ? '#1A5276' : '#888' }}>{lbl}</span>
              </button>
              {i < ETAPES.length - 1 && <div style={{ flex: 1, height: 2, background: i < etape ? '#1E8449' : '#e0e0e0', margin: '0 6px' }} />}
            </div>
          );
        })}
      </div>

      {info && <div style={S.infoBox}>{info}</div>}
      {erreur && <div style={S.error}>{erreur}</div>}

      {/* ÉTAPE 1 — Identification */}
      {etape === 0 && (
        <div style={S.grid}>
          <Field label="Code projet" req>
            <input style={champStyle('code_projet')} value={form.code_projet} onChange={(e) => set('code_projet', e.target.value)} placeholder="Ex : GAB-CLIM-2026-013" />
          </Field>
          <Field label="Nom du projet" req>
            <input style={champStyle('nom')} value={form.nom} onChange={(e) => set('nom', e.target.value)} placeholder="Ex : REDD+ Ogooué-Maritime" />
          </Field>
          <Field label="Pipeline" req>
            <select style={S.input} value={form.pipeline} onChange={(e) => set('pipeline', e.target.value as NouveauProjet['pipeline'])}>
              <option value="amont_non_finance">Pipeline amont (non financé)</option>
              <option value="actif_finance">Pipeline actif (financé)</option>
            </select>
          </Field>
          <Field label="Statut projet" req>
            <select style={S.input} value={form.statut_projet} onChange={(e) => set('statut_projet', e.target.value)}>
              {STATUTS_PROJET.map((s) => <option key={s}>{s}</option>)}
            </select>
          </Field>
          <Field label="Secteur" req>
            <select style={champStyle('secteur_id')} value={form.secteur_id} onChange={(e) => set('secteur_id', Number(e.target.value))}>
              {ref.secteurs.map((s) => <option key={s.id} value={s.id}>{s.nom}</option>)}
            </select>
          </Field>
          <Field label="Type d'action" req>
            <select style={S.input} value={form.type_action ?? ''} onChange={(e) => set('type_action', e.target.value)}>
              {TYPES_ACTION.map((t) => <option key={t}>{t}</option>)}
            </select>
          </Field>
          <Field label="Province" req>
            <select style={champStyle('localisation_id')} value={form.localisation_id} onChange={(e) => set('localisation_id', Number(e.target.value))}>
              {ref.provinces.map((p) => <option key={p.id} value={p.id}>{p.province}</option>)}
            </select>
          </Field>
          <Field label="Entité déclarante">
            <input style={{ ...S.input, background: '#F1F5F9' }} value={nomInst} readOnly title="Un projet est toujours déclaré pour votre propre entité" />
          </Field>
          <Field label="Date de début" req>
            <input type="date" style={champStyle('date_debut')} value={form.date_debut ?? ''} onChange={(e) => set('date_debut', e.target.value)} />
          </Field>
          <Field label="Date de fin prévisionnelle" req>
            <input type="date" style={champStyle('date_fin_prevue')} value={form.date_fin_prevue ?? ''} min={form.date_debut || undefined} onChange={(e) => set('date_fin_prevue', e.target.value)} />
          </Field>
          <Field label="Bénéficiaire" full>
            <input style={S.input} value={form.beneficiaire ?? ''} onChange={(e) => set('beneficiaire', e.target.value)} placeholder="Entité ou structure bénéficiaire du projet" />
          </Field>
          <Field label="Description" full>
            <textarea style={{ ...S.input, height: 70, resize: 'vertical' }} value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="Objectifs, zone d'intervention…" />
          </Field>
        </div>
      )}

      {/* ÉTAPE 2 — Financement & partenariat */}
      {etape === 1 && (
        <>
          <div style={S.grid}>
            {form.pipeline === 'actif_finance' ? (
              <Field label="Bailleur" req>
                <select style={champStyle('bailleur_id')} value={form.bailleur_id ?? ''} onChange={(e) => set('bailleur_id', e.target.value ? Number(e.target.value) : null)}>
                  <option value="">— Sélectionner —</option>
                  {ref.bailleurs.map((b) => <option key={b.id} value={b.id}>{b.nom}</option>)}
                </select>
              </Field>
            ) : (
              <div style={{ gridColumn: '1 / -1', fontSize: 12, color: '#888' }}>
                Pipeline amont (non financé) : les montants et le bailleur ne sont pas requis à ce stade.
              </div>
            )}
            <Field label="Programme">
              <input style={S.input} value={form.programme ?? ''} onChange={(e) => set('programme', e.target.value)} placeholder="Ex : Programme National REDD+" />
            </Field>
            <Field label="Code partenaire" req>
              <input style={champStyle('code_partenaire')} value={form.code_partenaire ?? ''} onChange={(e) => set('code_partenaire', e.target.value)} placeholder="Ex : GCP/GAB/017/GCR" />
            </Field>
            <ChampAutre label="Partenaire d'exécution" options={ref.partenaires.map((p) => p.nom)} value={form.partenaire_execution ?? ''} onChange={(v) => set('partenaire_execution', v)} />
          </div>

          <div style={S.secTitle}>Référent projet</div>
          <div style={S.grid3}>
            <Field label="Nom"><input style={S.input} value={form.referent_nom ?? ''} onChange={(e) => set('referent_nom', e.target.value)} placeholder="Nom et prénom" /></Field>
            <Field label="Contact (téléphone)"><input style={S.input} value={form.referent_tel ?? ''} onChange={(e) => set('referent_tel', e.target.value)} placeholder="+241 …" /></Field>
            <Field label="Email"><input style={S.input} value={form.referent_email ?? ''} onChange={(e) => set('referent_email', e.target.value)} placeholder="referent@…" /></Field>
          </div>

          {/* Résultats & documentation (BLOC 1) */}
          <div style={S.secTitle}>Résultats & documentation</div>
          <div style={S.grid}>
            <Field label="Résultats attendus" req full>
              <textarea style={{ ...champStyle('resultats_attendus'), height: 70, resize: 'vertical' }} value={form.resultats_attendus ?? ''} onChange={(e) => set('resultats_attendus', e.target.value)} placeholder="Effets et livrables attendus du projet" />
            </Field>
            <Field label="Recommandations (facultatif)" full>
              <textarea style={{ ...S.input, height: 56, resize: 'vertical' }} value={form.recommandations ?? ''} onChange={(e) => set('recommandations', e.target.value)} placeholder="Recommandations éventuelles" />
            </Field>
            <Field label="Sources / Bibliographie (facultatif)" full>
              <textarea style={{ ...S.input, height: 56, resize: 'vertical' }} value={form.sources_biblio ?? ''} onChange={(e) => set('sources_biblio', e.target.value)} placeholder="Références et documents sources" />
            </Field>
          </div>

          {messageNno && (
            <div style={S.nnoNotice}>
              ⚠ Bailleur <strong>GCF/FVC</strong> sélectionné : une <strong>lettre de non-objection (NNO)</strong> sera requise pour la validation nationale.
            </div>
          )}
          {form.pipeline === 'actif_finance' && (
            <>
              <div style={S.secTitle}>Montants (USD)</div>
              <div style={S.grid3}>
                <Field label="Montant engagé"><input type="number" min={0} style={S.input} value={form.montant_engage} onFocus={selMontant} onChange={(e) => set('montant_engage', Number(e.target.value))} /></Field>
                <Field label="Montant approuvé"><input type="number" min={0} style={S.input} value={form.montant_approuve} onFocus={selMontant} onChange={(e) => set('montant_approuve', Number(e.target.value))} /></Field>
                <Field label="Montant décaissé"><input type="number" min={0} style={S.input} value={form.montant_decaisse} onFocus={selMontant} onChange={(e) => set('montant_decaisse', Number(e.target.value))} /></Field>
              </div>
              <div style={{ display: 'flex', gap: 16, marginBottom: 12 }}>
                <label style={S.check}><input type="checkbox" checked={form.est_fvc} onChange={(e) => set('est_fvc', e.target.checked)} /> Projet FVC</label>
                <label style={S.check}><input type="checkbox" checked={form.est_redd} onChange={(e) => set('est_redd', e.target.checked)} /> Initiative REDD+</label>
              </div>
            </>
          )}
        </>
      )}

      {/* ÉTAPE 3 — Résumé */}
      {etape === 2 && (
        <div style={S.resume}>
          <Recap titre="Identification" lignes={[
            ['Code projet', form.code_projet || '—'],
            ['Nom', form.nom || '—'],
            ['Pipeline', form.pipeline === 'actif_finance' ? 'Actif (financé)' : 'Amont (non financé)'],
            ['Statut projet', form.statut_projet],
            ['Secteur', nomSecteur],
            ["Type d'action", form.type_action ?? '—'],
            ['Province', nomProvince],
            ['Entité déclarante', nomInst],
            ['Date de début', form.date_debut || '—'],
            ['Date de fin prévisionnelle', form.date_fin_prevue || '—'],
            ['Bénéficiaire', form.beneficiaire || '—'],
          ]} />
          <Recap titre="Financement & partenariat" lignes={[
            ['Bailleur', bfinanceur?.nom ?? '—'],
            ['Programme', form.programme || '—'],
            ['Code partenaire', form.code_partenaire || '—'],
            ["Partenaire d'exécution", form.partenaire_execution || '—'],
            ['Engagé', formatMontant(form.montant_engage ?? 0)],
            ['Approuvé', formatMontant(form.montant_approuve ?? 0)],
            ['Décaissé', formatMontant(form.montant_decaisse ?? 0)],
            ['Marqueurs', [form.est_fvc && 'FVC', form.est_redd && 'REDD+'].filter(Boolean).join(' · ') || '—'],
          ]} />
          <Recap titre="Référent projet" lignes={[
            ['Nom', form.referent_nom || '—'],
            ['Contact', form.referent_tel || '—'],
            ['Email', form.referent_email || '—'],
          ]} />
          <Recap titre="Résultats & documentation" lignes={[
            ['Résultats attendus', form.resultats_attendus || '—'],
            ['Recommandations', form.recommandations || '—'],
            ['Sources / Bibliographie', form.sources_biblio || '—'],
          ]} />
          {messageNno && (
            <div style={S.nnoNotice}>
              ⚠ Bailleur GCF/FVC : une lettre de non-objection (NNO) est requise pour la validation nationale.
              <div style={{ marginTop: 8 }}>
                Si vous la détenez déjà, joignez-la (PDF) ; sinon laissez vide : vous ou le DSO pourrez la déposer plus tard.
              </div>
              <input type="file" accept="application/pdf" style={{ marginTop: 8 }}
                onChange={(e) => setFichierNno(e.target.files?.[0] ?? null)} />
            </div>
          )}
          <div style={{ fontSize: 12, color: '#475569', marginTop: 8, lineHeight: 1.5 }}>
            <strong>Soumettre</strong> envoie le projet aux validateurs de votre entité (ou directement au DSO si vous êtes
            validateur ou seul membre de l'entité). <strong>Enregistrer sans soumettre</strong> crée un brouillon que vous
            seul voyez, à soumettre depuis la fiche projet.
          </div>
        </div>
      )}

      {/* Navigation */}
      <div style={S.nav}>
        <button style={S.brouillonBtn} onClick={enregistrerBrouillon} type="button" title="Sauvegarde locale du formulaire dans ce navigateur">
          Sauvegarde locale
        </button>
        <div style={{ display: 'flex', gap: 8 }}>
          {etape > 0 && <button style={S.secondaire} onClick={() => allerVers(etape - 1)} type="button">← Précédent</button>}
          {etape < ETAPES.length - 1 && <button style={S.submit} onClick={() => allerVers(etape + 1)} type="button">Suivant →</button>}
          {etape === ETAPES.length - 1 && (
            <>
              <button style={S.secondaire} onClick={() => creer(false)} disabled={envoi} type="button">
                Enregistrer sans soumettre
              </button>
              <button style={S.submit} onClick={() => creer(true)} disabled={envoi} type="button">
                {envoi ? 'Envoi…' : 'Créer et soumettre'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Recap({ titre, lignes }: { titre: string; lignes: [string, string][] }) {
  return (
    <div style={S.recapCard}>
      <div style={S.recapTitre}>{titre}</div>
      {lignes.map(([k, v]) => (
        <div key={k} style={S.recapLigne}>
          <span style={{ color: '#888' }}>{k}</span>
          <span style={{ fontWeight: 500, color: '#333', textAlign: 'right' }}>{v}</span>
        </div>
      ))}
    </div>
  );
}

function ChampAutre({ label, req, full, options, value, onChange, placeholder }: {
  label: string; req?: boolean; full?: boolean; options: string[]; value: string; onChange: (v: string) => void; placeholder?: string;
}) {
  const [autre, setAutre] = useState(false);
  const enAutre = autre || (value !== '' && !options.includes(value));
  return (
    <Field label={label} req={req} full={full}>
      <select style={S.input} value={enAutre ? '__autre__' : value} onChange={(e) => {
        if (e.target.value === '__autre__') { setAutre(true); onChange(''); }
        else { setAutre(false); onChange(e.target.value); }
      }}>
        <option value="">— Sélectionner —</option>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
        <option value="__autre__">Autre (préciser)</option>
      </select>
      {enAutre && <input style={{ ...S.input, marginTop: 4 }} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder ?? 'Préciser…'} />}
    </Field>
  );
}

function Field({ label, req, full, children }: { label: string; req?: boolean; full?: boolean; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, gridColumn: full ? '1 / -1' : undefined }}>
      <label style={{ fontSize: 11, color: '#666', fontWeight: 600 }}>
        {label} {req && <span style={{ color: '#922B21' }}>*</span>}
      </label>
      {children}
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  card: { background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 12, padding: '1.5rem', boxShadow: '0 1px 3px rgba(0,0,0,0.02)' },
  notice: { background: '#FEF3C7', border: '1px solid #FDE68A', color: '#92400E', borderRadius: 10, padding: '12px 16px', fontSize: 12, marginBottom: 18, lineHeight: 1.5 },
  stepper: { display: 'flex', alignItems: 'center', marginBottom: 20 },
  stepBtn: { display: 'flex', alignItems: 'center', gap: 8, background: 'transparent', border: 'none', cursor: 'pointer', padding: 0 },
  stepNum: { width: 28, height: 28, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700 },
  secTitle: { fontSize: 13, fontWeight: 700, color: '#0F172A', marginBottom: 12, paddingBottom: 6, borderBottom: '1px solid #E2E8F0' },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12, marginBottom: 16 },
  grid3: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 14 },
  input: { padding: '8px 11px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', fontSize: 12, fontFamily: 'inherit', width: '100%' },
  inputErr: { border: '1.5px solid #EF4444', background: '#FEF2F2' },
  check: { fontSize: 12, color: '#334155', display: 'flex', alignItems: 'center', gap: 8, fontWeight: 500 },
  error: { padding: '10px 14px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', borderRadius: 8, fontSize: 12, marginBottom: 14 },
  infoBox: { padding: '10px 14px', background: '#F0F9FF', border: '1px solid #BAE6FD', color: '#0369A1', borderRadius: 8, fontSize: 12, marginBottom: 14 },
  nnoNotice: { padding: '10px 14px', background: '#FFEDD5', border: '1px solid #FED7AA', color: '#9A3412', borderRadius: 8, fontSize: 12, marginBottom: 18 },
  resume: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14, marginBottom: 10 },
  recapCard: { background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 8, padding: '14px 16px' },
  recapTitre: { fontSize: 12, fontWeight: 700, color: '#0F172A', marginBottom: 10 },
  recapLigne: { display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 12, padding: '5px 0', borderBottom: '1px solid #F1F5F9' },
  nav: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 22, paddingTop: 16, borderTop: '1px solid #E2E8F0' },
  submit: { padding: '9px 22px', borderRadius: 6, border: 'none', background: '#1A5276', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer' },
  secondaire: { padding: '9px 18px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#334155', fontSize: 13, fontWeight: 600, cursor: 'pointer' },
  brouillonBtn: { padding: '9px 16px', borderRadius: 6, border: '1px dashed #94A3B8', background: '#FFFFFF', color: '#475569', fontSize: 12, fontWeight: 600, cursor: 'pointer' },
};
