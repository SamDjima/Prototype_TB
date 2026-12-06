import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { projetsApi, type DonneesReference, type NouveauProjet, type ProjetDetail } from '../api/projets';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../components/toastContexte';
import { formatMontant } from '../lib/format';
import { EnTetePage } from '../components/EnTetePage';
import { Icone } from '../components/Icones';
import { C, ui } from '../styles/theme';
import { EditeurFinancements, EditeurLocalisations } from '../components/EditeursFinancement';
import { contientBailleurNno, erreurFinancements, erreurLocalisations, versLignesApi } from '../lib/financement';
import type { AuthenticatedUser } from '../auth/types';
import { t } from '../i18n';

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
    // Cofinancement : lignes par bailleur ; provinces avec leur part (%), ou « National ».
    financements: [],
    localisations: { est_national: false, provinces: [{ localisation_id: reference.provinces[0]?.id ?? 0, part_pct: 100 }] },
    institution_id: instParDefaut,
    beneficiaire: '',
    est_gcf: false,
    est_redd: false,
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

// Pré-remplit le formulaire avec un projet existant (mode modification d'un brouillon).
function formulaireDepuisProjet(p: ProjetDetail, reference: DonneesReference, u: AuthenticatedUser | null): NouveauProjet {
  const neuf = creerFormulaireNeuf(reference, u);
  const tx = (v: string | null | undefined) => v ?? '';
  return {
    ...neuf,
    code_projet: p.code_projet,
    nom: p.nom,
    description: tx(p.description),
    pipeline: p.pipeline as NouveauProjet['pipeline'],
    statut_projet: p.statut_projet,
    type_action: p.type_action ?? neuf.type_action,
    secteur_id: p.secteur_id,
    financements: (p.financements ?? []).map((l) => ({
      bailleur_id: l.bailleur_id, principal: l.principal,
      montant_engage: Number(l.montant_engage), montant_approuve: Number(l.montant_approuve), montant_decaisse: Number(l.montant_decaisse),
    })),
    localisations: {
      est_national: p.localisations?.est_national ?? false,
      provinces: (p.localisations?.provinces ?? []).map((x) => ({ localisation_id: x.localisation_id, part_pct: Number(x.part_pct) })),
    },
    institution_id: p.institution_id,
    beneficiaire: tx(p.beneficiaire),
    est_gcf: !!p.est_gcf,
    est_redd: !!p.est_redd,
    programme: tx(p.programme),
    code_partenaire: tx(p.code_partenaire),
    partenaire_execution: tx(p.partenaire_execution),
    date_debut: tx(p.date_debut),
    date_fin_prevue: tx(p.date_fin_prevue),
    resultats_attendus: tx(p.resultats_attendus),
    recommandations: tx(p.recommandations),
    sources_biblio: tx(p.sources_biblio),
    referent_nom: tx(p.referent_nom),
    referent_tel: tx(p.referent_tel),
    referent_email: tx(p.referent_email),
  };
}

export function DeclarerProjetPage() {
  const navigate = useNavigate();
  const { user, can } = useAuth();
  const toast = useToast();
  // Mode modification : /declarer?projet=<id> — brouillon non soumis de l'auteur (dont projet rejeté).
  const [params] = useSearchParams();
  const projetId = params.get('projet');
  const [projetEdite, setProjetEdite] = useState<ProjetDetail | null>(null);
  const [ref, setRef] = useState<DonneesReference | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [brouillonExiste, setBrouillonExiste] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [etape, setEtape] = useState(0);
  const [erreurs, setErreurs] = useState<Set<keyof NouveauProjet>>(new Set());
  const [form, setForm] = useState<NouveauProjet | null>(null);
  // NNO jointe dès la déclaration (facultative) : si le déclarant la détient déjà.
  const hautRef = useRef<HTMLDivElement>(null);

  // Sauvegarde locale réservée à la création (un brouillon serveur est déjà enregistré en base).
  const cleBrouillon = user && !projetId ? `and:brouillon:${user.id}` : null;

  // Nettoyage de l'ancien brouillon global non partitionné
  useEffect(() => {
    try {
      localStorage.removeItem('and:brouillon-projet');
    } catch { /* ignore */ }
  }, []);

  // Chargement des données de référence et initialisation d'un formulaire NEUF
  useEffect(() => {
    if (projetId) {
      Promise.all([projetsApi.reference(), projetsApi.fiche(projetId)])
        .then(([r, d]) => {
          const p = d.projet;
          const modifiable = p.statut_registre === 'Brouillon' && !p.soumis && p.cree_par === user?.id;
          if (!modifiable) {
            setErreur(t("Ce projet n'est pas modifiable ici : seul son auteur peut modifier un brouillon non soumis (ou renvoyé après rejet). Un projet actif se met à jour depuis « Mises à jour »."));
            return;
          }
          setRef(r);
          setProjetEdite(p);
          setForm(formulaireDepuisProjet(p, r, user));
        })
        .catch(() => setErreur(t('Impossible de charger le projet à modifier.')));
      return;
    }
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
      .catch(() => setErreur(t('Impossible de charger les données de référence.')));
  }, [user, cleBrouillon, projetId]);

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


      const instValide = ref.institutions.some((i) => i.id === parsed.institution_id)
        ? parsed.institution_id!
        : (ref.institutions[0]?.id ?? '');

      const neuf = creerFormulaireNeuf(ref, user);
      // Bailleurs et provinces encore actifs uniquement (un brouillon ancien peut en contenir d'autres).
      const financements = (parsed.financements ?? []).filter((l) => ref.bailleurs.some((b) => b.id === l.bailleur_id));
      const localisations = parsed.localisations
        ? { ...parsed.localisations, provinces: parsed.localisations.provinces.filter((x) => ref.provinces.some((r) => r.id === x.localisation_id)) }
        : neuf.localisations;
      setForm({
        ...neuf,
        ...parsed,
        secteur_id: secteurValide,
        institution_id: instValide,
        financements,
        localisations,
      });
      setBrouillonExiste(false);
      toast.succes(t('Brouillon restauré pour ce profil.'));
    } catch {
      toast.erreur(t('Échec de la restauration du brouillon.'));
    }
  }

  function supprimerBrouillon() {
    if (cleBrouillon) {
      localStorage.removeItem(cleBrouillon);
    }
    setBrouillonExiste(false);
    toast.succes(t('Brouillon effacé.'));
  }

  function reinitialiserFormulaire() {
    if (!ref) return;
    setForm(creerFormulaireNeuf(ref, user));
    setErreurs(new Set());
    setErreur(null);
    setEtape(0);
    toast.succes(t('Formulaire réinitialisé à neuf.'));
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
      if (erreurLocalisations(form.localisations)) m.add('localisations');
      if (!form.date_debut) m.add('date_debut');
      if (!form.date_fin_prevue) m.add('date_fin_prevue');
    }
    if (e === 1) {
      if (!form.code_partenaire || form.code_partenaire.trim().length < 1) m.add('code_partenaire');
      if (erreurFinancements(form.financements, form.pipeline === 'actif_finance')) m.add('financements');
      if (!form.resultats_attendus || !form.resultats_attendus.trim()) m.add('resultats_attendus');
    }
    return m;
  }

  function datesIncoherentes(): boolean {
    if (!form) return false;
    return !!(form.date_debut && form.date_fin_prevue && form.date_fin_prevue < form.date_debut);
  }

  // Message du premier contrôle du cofinancement ou des provinces en échec (null si correct).
  function controleFinancement(e: number): string | null {
    if (!form) return null;
    if (e === 0) return erreurLocalisations(form.localisations);
    return erreurFinancements(form.financements, form.pipeline === 'actif_finance');
  }

  function allerVers(cible: number) {
    setErreur(null);
    if (!form) return;
    if (cible > etape) {
      const m = champsManquants(etape);
      if (m.size) {
        setErreurs(m);
        setErreur(controleFinancement(etape) ?? t('Veuillez compléter les champs obligatoires (en rouge).'));
        hautRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      if (etape === 0 && datesIncoherentes()) {
        setErreurs((s) => new Set(s).add('date_fin_prevue'));
        setErreur(t('La date de fin prévisionnelle doit être postérieure à la date de début.'));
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
    setInfo(t('Brouillon enregistré pour votre profil.'));
    toast.succes(t('Brouillon enregistré.'));
    setTimeout(() => setInfo(null), 3000);
  }

  // Création : brouillon non soumis, ou soumission immédiate au circuit (§6).
  async function creer(soumettre: boolean) {
    if (!form || !ref) return;
    setErreur(null);
    for (let e = 0; e <= 1; e++) {
      const m = champsManquants(e);
      if (m.size) { setErreurs(m); setEtape(e); setErreur(controleFinancement(e) ?? t('Champs obligatoires manquants.')); return; }
    }
    if (datesIncoherentes()) { setEtape(0); setErreurs(new Set(['date_fin_prevue'])); setErreur(t('La date de fin prévisionnelle doit être postérieure à la date de début.')); return; }
    setEnvoi(true);
    try {
      // L'entité déclarante est toujours celle du compte : le serveur l'impose.
      const { institution_id: _ignore, ...donnees } = form;
      void _ignore;
      const projet = await projetsApi.creer({ ...donnees, financements: versLignesApi(form.financements) });
      if (cleBrouillon) localStorage.removeItem(cleBrouillon);
      try { localStorage.removeItem('and:brouillon-projet'); } catch { /* ignore */ }
      let message = t('Projet « {nom} » enregistré en brouillon (non soumis).', { nom: projet.nom });
      if (soumettre) {
        const r = await projetsApi.transition(projet.id, 'soumettre');
        message = r.information ?? t('Projet « {nom} » soumis à la validation.', { nom: projet.nom });
      }
      toast.succes(message);
      setSuccesEtRedirige(projet.id, message);
    } catch (e2) {
      const err = e2 as { response?: { data?: { error?: string } } };
      const msg = err.response?.data?.error ?? t('Échec de la création du projet.');
      setErreur(msg);
      toast.erreur(msg);
    } finally {
      setEnvoi(false);
    }
  }

  // Modification d'un brouillon existant, puis (option) nouvelle soumission au circuit.
  async function enregistrerModifications(soumettre: boolean) {
    if (!form || !ref || !projetId) return;
    setErreur(null);
    for (let e = 0; e <= 1; e++) {
      const m = champsManquants(e);
      if (m.size) { setErreurs(m); setEtape(e); setErreur(controleFinancement(e) ?? t('Champs obligatoires manquants.')); return; }
    }
    if (datesIncoherentes()) { setEtape(0); setErreurs(new Set(['date_fin_prevue'])); setErreur(t('La date de fin prévisionnelle doit être postérieure à la date de début.')); return; }
    setEnvoi(true);
    try {
      const { institution_id: _ignore, ...donnees } = form;
      void _ignore;
      await projetsApi.modifierBrouillon(projetId, { ...donnees, financements: versLignesApi(form.financements) });
      let message = t('Modifications enregistrées (brouillon non soumis).');
      if (soumettre) {
        const r = await projetsApi.transition(projetId, 'soumettre');
        message = r.information ?? t('Projet corrigé et soumis à nouveau à la validation.');
      }
      toast.succes(message);
      setSuccesEtRedirige(projetId, message);
    } catch (e2) {
      const err = e2 as { response?: { data?: { error?: string } } };
      const msg = err.response?.data?.error ?? t("Échec de l'enregistrement des modifications.");
      setErreur(msg);
      toast.erreur(msg);
    } finally {
      setEnvoi(false);
    }
  }

  function setSuccesEtRedirige(id: string, message: string) {
    setInfo(t('{message} Ouverture de la fiche projet…', { message }));
    setTimeout(() => navigate(`/projets/${id}`), 1200);
  }

  if (!ref || !form) {
    if (erreur && projetId) {
      return (
        <div className="page">
          <EnTetePage icone="declarer" surtitre={t('Modification')} titre={t('Modifier le projet')} retour={{ vers: `/projets/${projetId}`, libelle: t('Fiche du projet') }} />
          <div style={{ ...ui.alerte }}><Icone nom="alerte" taille={16} /> {erreur}</div>
        </div>
      );
    }
    return <div style={{ color: '#667085', padding: '1rem' }}>{erreur ?? t('Chargement du formulaire…')}</div>;
  }
  const enEdition = !!projetEdite;

  // NNO exigée dès qu'un bailleur de la liste « soumis à NNO » figure parmi les bailleurs (principal ou cofinanceur).
  const messageNno = contientBailleurNno(form.financements.map((l) => l.bailleur_id), ref.bailleurs);
  const err = (k: keyof NouveauProjet) => erreurs.has(k);
  const champStyle = (k: keyof NouveauProjet) => ({ ...S.input, ...(err(k) ? S.inputErr : {}) });

  const nomSecteur = ref.secteurs.find((s) => s.id === form.secteur_id)?.nom ?? '—';
  const nomProvince = form.localisations.est_national
    ? t('National')
    : form.localisations.provinces
      .map((x) => `${ref.provinces.find((p) => p.id === x.localisation_id)?.province ?? '?'} (${x.part_pct} %)`)
      .join(', ') || '—';
  const nomsBailleurs = form.financements
    .map((l) => `${ref.bailleurs.find((b) => b.id === l.bailleur_id)?.code ?? '?'}${l.principal ? ` (${t('principal')})` : ''}`)
    .join(', ') || '—';
  const total = (k: 'montant_engage' | 'montant_approuve' | 'montant_decaisse') =>
    form.financements.reduce((tx, l) => tx + Number(l[k]), 0);
  const nomInst = ref.institutions.find((i) => i.id === user?.institution_id)?.nom ?? t('Votre entité');

  return (
    <div className="page" ref={hautRef}>
    {enEdition ? (
      <EnTetePage icone="declarer" surtitre={`Modification · ${projetEdite!.code_projet}`} titre={t('Modifier le projet')}
        retour={{ vers: `/projets/${projetEdite!.id}`, libelle: t('Fiche du projet') }}
        sous={t('Brouillon non soumis : corrigez le projet, puis soumettez-le à nouveau au circuit de validation.')} />
    ) : (
      <EnTetePage icone="declarer" surtitre={t('Workflow 1 — Déclaration')} titre={t('Déclarer un nouveau projet')}
        sous={<>{t('Le projet est créé au statut')} <strong>{t('Brouillon')}</strong> {t('; sa validation (entité puis DSO) suit dans le registre.')}</>}
        actions={(
          <>
            {can('projet:import') && (
              <Link to="/import"><Icone nom="telecharger" taille={15} /> {t('Importer depuis Excel')}</Link>
            )}
            <button type="button" onClick={reinitialiserFormulaire} title={t('Réinitialiser tous les champs à neuf')}>
              <Icone nom="maj" taille={15} /> {t('Nouveau formulaire vierge')}
            </button>
          </>
        )} />
    )}
    <div style={S.card}>

      {enEdition && projetEdite!.motif_rejet && (
        <div style={{ ...ui.erreur, alignItems: 'flex-start', marginBottom: 18 }}>
          <Icone nom="alerte" taille={16} />
          <div>
            <strong>{t('Projet renvoyé')}{projetEdite!.rejete_nom ? ` par ${projetEdite!.rejete_nom}` : ''}.</strong> {t('Motif :')} {projetEdite!.motif_rejet}
          </div>
        </div>
      )}

      {brouillonExiste && (
        <div style={{ ...ui.info, justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Icone nom="enregistrer" taille={16} /> <strong>{t('Brouillon non finalisé détecté')}</strong> {t('pour votre compte.')}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={restaurerBrouillon} style={ui.btnPrimaire}>{t('Reprendre ce brouillon')}</button>
            <button type="button" onClick={supprimerBrouillon} style={ui.btn}>{t('Ignorer / Effacer')}</button>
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
              <button onClick={() => allerVers(i)} style={S.stepBtn} title={t(lbl)}>
                <span style={{ ...S.stepNum, background: done ? '#10B981' : active ? '#0E7490' : '#F2F4F7', color: done || active ? '#fff' : '#98A2B3', boxShadow: active ? '0 0 0 5px rgba(14,116,144,.15)' : 'none' }}>
                  {done ? <Icone nom="coche" taille={16} /> : i + 1}
                </span>
                <span style={{ fontSize: 13, fontWeight: active ? 800 : 600, color: active ? '#101828' : '#667085' }}>{t(lbl)}</span>
              </button>
              {i < ETAPES.length - 1 && <div style={{ flex: 1, height: 3, borderRadius: 3, background: i < etape ? '#34D399' : '#E6ECEA', margin: '0 10px' }} />}
            </div>
          );
        })}
      </div>

      {info && <div style={S.infoBox}>{info}</div>}
      {erreur && <div style={S.error}>{erreur}</div>}

      {/* ÉTAPE 1 — Identification */}
      {etape === 0 && (
        <div style={S.grid}>
          <Field label={t('Code projet')} req>
            <input style={champStyle('code_projet')} value={form.code_projet} onChange={(e) => set('code_projet', e.target.value)} placeholder={t('Ex : GAB-CLIM-2026-013')} />
          </Field>
          <Field label={t('Nom du projet')} req>
            <input style={champStyle('nom')} value={form.nom} onChange={(e) => set('nom', e.target.value)} placeholder={t('Ex : REDD+ Ogooué-Maritime')} />
          </Field>
          <Field label={t('Pipeline')} req>
            <select style={S.input} value={form.pipeline} onChange={(e) => set('pipeline', e.target.value as NouveauProjet['pipeline'])}>
              <option value="amont_non_finance">{t('Pipeline amont (non financé)')}</option>
              <option value="actif_finance">{t('Pipeline actif (financé)')}</option>
            </select>
          </Field>
          <Field label={t('Statut projet')} req>
            <select style={S.input} value={form.statut_projet} onChange={(e) => set('statut_projet', e.target.value)}>
              {STATUTS_PROJET.map((s) => <option key={s} value={s}>{t(s)}</option>)}
            </select>
          </Field>
          <Field label={t('Secteur')} req>
            <select style={champStyle('secteur_id')} value={form.secteur_id} onChange={(e) => set('secteur_id', Number(e.target.value))}>
              {ref.secteurs.map((s) => <option key={s.id} value={s.id}>{s.nom}</option>)}
            </select>
          </Field>
          <Field label={t("Type d'action")} req>
            <select style={S.input} value={form.type_action ?? ''} onChange={(e) => set('type_action', e.target.value)}>
              {TYPES_ACTION.map((tx) => <option key={tx} value={tx}>{t(tx)}</option>)}
            </select>
          </Field>
          <Field label={t('Entité déclarante')}>
            <input style={{ ...S.input, background: '#F1F5F9' }} value={nomInst} readOnly title={t('Un projet est toujours déclaré pour votre propre entité')} />
          </Field>
          <Field label={t('Date de début')} req>
            <input type="date" style={champStyle('date_debut')} value={form.date_debut ?? ''} onChange={(e) => set('date_debut', e.target.value)} />
          </Field>
          <Field label={t('Date de fin prévisionnelle')} req>
            <input type="date" style={champStyle('date_fin_prevue')} value={form.date_fin_prevue ?? ''} min={form.date_debut || undefined} onChange={(e) => set('date_fin_prevue', e.target.value)} />
          </Field>
          <Field label={t('Bénéficiaire')} full>
            <input style={S.input} value={form.beneficiaire ?? ''} onChange={(e) => set('beneficiaire', e.target.value)} placeholder={t('Entité ou structure bénéficiaire du projet')} />
          </Field>
          <Field label={t('Description')} full>
            <textarea style={{ ...S.input, height: 70, resize: 'vertical' }} value={form.description} onChange={(e) => set('description', e.target.value)} placeholder={t("Objectifs, zone d'intervention…")} />
          </Field>
          <Field label={t('Provinces couvertes')} req full>
            <div style={err('localisations') ? S.blocErr : undefined}>
              <EditeurLocalisations valeur={form.localisations} reference={ref} onChange={(v) => set('localisations', v)} />
            </div>
          </Field>
        </div>
      )}

      {/* ÉTAPE 2 — Financement & partenariat */}
      {etape === 1 && (
        <>
          <div style={S.grid}>
            {form.pipeline !== 'actif_finance' && (
              <div style={{ gridColumn: '1 / -1', fontSize: 12, color: '#888' }}>
                {t('Pipeline amont (non financé) : les bailleurs et les montants ne sont pas requis à ce stade.')}
              </div>
            )}
            <Field label={t('Programme')}>
              <input style={S.input} value={form.programme ?? ''} onChange={(e) => set('programme', e.target.value)} placeholder={t('Ex : Programme National REDD+')} />
            </Field>
            <Field label={t('Code partenaire')} req>
              <input style={champStyle('code_partenaire')} value={form.code_partenaire ?? ''} onChange={(e) => set('code_partenaire', e.target.value)} placeholder={t('Ex : GCP/GAB/017/GCR')} />
            </Field>
            <ChampAutre label={t("Partenaire d'exécution")} options={ref.partenaires.map((p) => p.nom)} value={form.partenaire_execution ?? ''} onChange={(v) => set('partenaire_execution', v)} />
          </div>

          <div style={S.secTitle}>{t('Référent projet')}</div>
          <div style={S.grid3}>
            <Field label={t('Nom')}><input style={S.input} value={form.referent_nom ?? ''} onChange={(e) => set('referent_nom', e.target.value)} placeholder={t('Nom et prénom')} /></Field>
            <Field label={t('Contact (téléphone)')}><input style={S.input} value={form.referent_tel ?? ''} onChange={(e) => set('referent_tel', e.target.value)} placeholder="+241 …" /></Field>
            <Field label={t('Email')}><input style={S.input} value={form.referent_email ?? ''} onChange={(e) => set('referent_email', e.target.value)} placeholder={t('referent@…')} /></Field>
          </div>

          {/* Résultats & documentation (BLOC 1) */}
          <div style={S.secTitle}>{t('Résultats & documentation')}</div>
          <div style={S.grid}>
            <Field label={t('Résultats attendus')} req full>
              <textarea style={{ ...champStyle('resultats_attendus'), height: 70, resize: 'vertical' }} value={form.resultats_attendus ?? ''} onChange={(e) => set('resultats_attendus', e.target.value)} placeholder={t('Effets et livrables attendus du projet')} />
            </Field>
            <Field label={t('Recommandations (facultatif)')} full>
              <textarea style={{ ...S.input, height: 56, resize: 'vertical' }} value={form.recommandations ?? ''} onChange={(e) => set('recommandations', e.target.value)} placeholder={t('Recommandations éventuelles')} />
            </Field>
            <Field label={t('Sources / Bibliographie (facultatif)')} full>
              <textarea style={{ ...S.input, height: 56, resize: 'vertical' }} value={form.sources_biblio ?? ''} onChange={(e) => set('sources_biblio', e.target.value)} placeholder={t('Références et documents sources')} />
            </Field>
          </div>

          {messageNno && (
            <div style={S.nnoNotice}>
              <Icone nom="alerte" taille={15} /> {t('Bailleur soumis à NNO sélectionné : une')} <strong>{t('lettre de non-objection (NNO)')}</strong> {t('sera requise pour la validation nationale.')}
            </div>
          )}
          <div style={S.secTitle}>{t('Financement par bailleur (USD)')}{form.pipeline === 'actif_finance' ? ' *' : ''}</div>
          <div style={{ ...(err('financements') ? S.blocErr : {}), marginBottom: 12 }}>
            <EditeurFinancements lignes={form.financements} reference={ref} onChange={(v) => set('financements', v)} />
          </div>
          {form.pipeline === 'actif_finance' && (
            <>
              <div style={{ display: 'flex', gap: 16, marginBottom: 12 }}>
                <label style={S.check}><input type="checkbox" checked={form.est_gcf} onChange={(e) => set('est_gcf', e.target.checked)} /> {t('Projet GCF')}</label>
                <label style={S.check}><input type="checkbox" checked={form.est_redd} onChange={(e) => set('est_redd', e.target.checked)} /> {t('Initiative REDD+')}</label>
              </div>
            </>
          )}
        </>
      )}

      {/* ÉTAPE 3 — Résumé */}
      {etape === 2 && (
        <div style={S.resume}>
          <Recap titre={t('Identification')} lignes={[
            [t('Code projet'), form.code_projet || '—'],
            [t('Nom'), form.nom || '—'],
            [t('Pipeline'), form.pipeline === 'actif_finance' ? t('Actif (financé)') : t('Amont (non financé)')],
            [t('Statut projet'), t(form.statut_projet)],
            [t('Secteur'), nomSecteur],
            [t("Type d'action"), form.type_action ? t(form.type_action) : '—'],
            [t('Provinces'), nomProvince],
            [t('Entité déclarante'), nomInst],
            [t('Date de début'), form.date_debut || '—'],
            [t('Date de fin prévisionnelle'), form.date_fin_prevue || '—'],
            [t('Bénéficiaire'), form.beneficiaire || '—'],
          ]} />
          <Recap titre={t('Financement & partenariat')} lignes={[
            [t('Bailleurs'), nomsBailleurs],
            [t('Programme'), form.programme || '—'],
            [t('Code partenaire'), form.code_partenaire || '—'],
            [t("Partenaire d'exécution"), form.partenaire_execution || '—'],
            [t('Engagé (total)'), formatMontant(total('montant_engage'))],
            [t('Approuvé (total)'), formatMontant(total('montant_approuve'))],
            [t('Décaissé (total)'), formatMontant(total('montant_decaisse'))],
            [t('Marqueurs'), [form.est_gcf && 'GCF', form.est_redd && 'REDD+'].filter(Boolean).join(' · ') || '—'],
          ]} />
          <Recap titre={t('Référent projet')} lignes={[
            [t('Nom'), form.referent_nom || '—'],
            [t('Contact'), form.referent_tel || '—'],
            [t('Email'), form.referent_email || '—'],
          ]} />
          <Recap titre={t('Résultats & documentation')} lignes={[
            [t('Résultats attendus'), form.resultats_attendus || '—'],
            [t('Recommandations'), form.recommandations || '—'],
            [t('Sources / Bibliographie'), form.sources_biblio || '—'],
          ]} />
          {messageNno && (
            <div style={S.nnoNotice}>
              <Icone nom="alerte" taille={15} /> {t('Bailleur soumis à NNO : une lettre de non-objection (NNO) est requise pour la validation nationale.')}
              <div style={{ marginTop: 8 }}>
                {t('Une fois le projet enregistré, déposez la')} <strong>{t('demande de NNO')}</strong> {t('depuis sa fiche : le DSO l’instruit et téléverse la lettre signée.')}
              </div>
            </div>
          )}
          <div style={{ fontSize: 12, color: '#475569', marginTop: 8, lineHeight: 1.5 }}>
            <strong>{t('Soumettre')}</strong> {t("envoie le projet aux validateurs de votre entité (ou directement au DSO si vous êtes validateur ou seul membre de l'entité).")} <strong>{t('Enregistrer sans soumettre')}</strong> {t('crée un brouillon que vous seul voyez, à soumettre depuis la fiche projet.')}
          </div>
        </div>
      )}

      {/* Navigation */}
      <div style={S.nav}>
        {enEdition ? <span /> : (
          <button style={S.brouillonBtn} onClick={enregistrerBrouillon} type="button" title={t('Sauvegarde locale du formulaire dans ce navigateur')}>
            <Icone nom="enregistrer" taille={14} /> {t('Sauvegarde locale')}
          </button>
        )}
        <div style={{ display: 'flex', gap: 8 }}>
          {etape > 0 && <button style={S.secondaire} onClick={() => allerVers(etape - 1)} type="button"><Icone nom="retour" taille={15} /> {t('Précédent')}</button>}
          {etape < ETAPES.length - 1 && <button style={S.submit} onClick={() => allerVers(etape + 1)} type="button">{t('Suivant')} <Icone nom="fleche" taille={15} /></button>}
          {etape === ETAPES.length - 1 && enEdition && (
            <>
              <button style={S.secondaire} onClick={() => enregistrerModifications(false)} disabled={envoi} type="button">
                {t('Enregistrer sans soumettre')}
              </button>
              <button style={S.submit} onClick={() => enregistrerModifications(true)} disabled={envoi} type="button">
                {envoi ? t('Envoi…') : t('Enregistrer et soumettre')}
              </button>
            </>
          )}
          {etape === ETAPES.length - 1 && !enEdition && (
            <>
              <button style={S.secondaire} onClick={() => creer(false)} disabled={envoi} type="button">
                {t('Enregistrer sans soumettre')}
              </button>
              <button style={S.submit} onClick={() => creer(true)} disabled={envoi} type="button">
                {envoi ? t('Envoi…') : t('Créer et soumettre')}
              </button>
            </>
          )}
        </div>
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
          <span style={{ color: '#667085' }}>{k}</span>
          <span style={{ fontWeight: 600, color: '#101828', textAlign: 'right' }}>{v}</span>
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
        <option value="">{t('— Sélectionner —')}</option>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
        <option value="__autre__">{t('Autre (préciser)')}</option>
      </select>
      {enAutre && <input style={{ ...S.input, marginTop: 4 }} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder ?? t('Préciser…')} />}
    </Field>
  );
}

function Field({ label, req, full, children }: { label: string; req?: boolean; full?: boolean; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, gridColumn: full ? '1 / -1' : undefined }}>
      <label style={{ fontSize: 12, color: '#475467', fontWeight: 600 }}>
        {label} {req && <span style={{ color: '#D92D20' }}>*</span>}
      </label>
      {children}
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  card: { ...ui.carte, padding: '24px 26px' },
  notice: { ...ui.alerte, display: 'block', marginBottom: 18, lineHeight: 1.55 },
  stepper: { display: 'flex', alignItems: 'center', marginBottom: 24, padding: '14px 16px', background: C.surfaceDouce, borderRadius: 16, border: `1px solid ${C.ligne}` },
  stepBtn: { display: 'flex', alignItems: 'center', gap: 10, background: 'transparent', border: 'none', cursor: 'pointer', padding: 0, fontFamily: 'inherit' },
  stepNum: { width: 32, height: 32, borderRadius: '50%', display: 'grid', placeItems: 'center', fontSize: 13, fontWeight: 800, flexShrink: 0 },
  secTitle: { fontSize: 14, fontWeight: 800, color: C.encre, margin: '8px 0 12px', paddingBottom: 8, borderBottom: `1px solid ${C.ligne}` },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14, marginBottom: 18 },
  grid3: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 14, marginBottom: 16 },
  input: ui.input,
  inputErr: { border: '1.5px solid #F04438', background: '#FFFBFA' },
  blocErr: { border: '1.5px solid #F04438', borderRadius: 14, padding: 8, background: '#FFFBFA' },
  check: { fontSize: 13, color: C.texte, display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 },
  error: { ...ui.erreur, marginBottom: 14 },
  infoBox: { ...ui.info, marginBottom: 14 },
  nnoNotice: { ...ui.alerte, display: 'block', marginBottom: 18, lineHeight: 1.55 },
  resume: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14, marginBottom: 10 },
  recapCard: ui.sousCarte,
  recapTitre: { fontSize: 13, fontWeight: 800, color: C.encre, marginBottom: 10 },
  recapLigne: { display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 12.5, padding: '6px 0', borderBottom: `1px solid ${C.ligne}` },
  nav: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 24, paddingTop: 18, borderTop: `1px solid ${C.ligne}` },
  submit: { ...ui.btnPrimaire, padding: '10px 22px', fontSize: 13 },
  secondaire: { ...ui.btn, padding: '10px 18px', fontSize: 13 },
  brouillonBtn: { ...ui.btn, border: `1px dashed ${C.pale}`, color: '#475467' },
};
