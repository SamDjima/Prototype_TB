// Formulaire de mise à jour d'un projet (Feuille de route BIS §7.1, §11).
// Champs regroupés par catégorie ; la valeur validée courante est rappelée sous chaque
// champ ; seuls les champs réellement modifiés sont envoyés. Le serveur recalcule le
// type (libre / soumise) et applique ses propres contrôles : l'indication affichée ici
// n'est qu'un confort.
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  LIBELLES_CHAMPS, erreurApi, suiviApi,
  type ChampMaj, type ChampMrv, type Mrv, type NouvelleMaj, type ProjetSuivable, type Valeurs,
} from '../api/suivi';
import { projetsApi, type DonneesReference, type Localisations } from '../api/projets';
import { EditeurFinancements, EditeurLocalisations } from './EditeursFinancement';
import {
  contientBailleurNno, cumulsParBailleur, erreurFinancements, erreurLocalisations, versLignesMaj, type LigneSaisie,
} from '../lib/financement';
import { useToast } from './toastContexte';
import { PASTILLE_LIBRE, PASTILLE_VALIDATION, S, fmtDate, fmtNombre } from './stylesSuivi';
import { t } from '../i18n';

type TypeChamp = 'date' | 'nombre' | 'entier' | 'texte' | 'zone' | 'liste' | 'oui-non';
// Champs scalaires (financements et localisations ont leurs propres éditeurs).
type ChampScalaire = Exclude<ChampMaj, 'financements' | 'localisations'> | ChampMrv;
interface DefChamp { k: ChampScalaire; type: TypeChamp; options?: { v: string; l: string }[] }

// Provinces sans libellé (comparaison et envoi).
const locNue = (l: Localisations): Localisations => ({
  est_national: l.est_national,
  provinces: l.provinces.map((p) => ({ localisation_id: p.localisation_id, part_pct: Number(p.part_pct) })),
});
const cleLoc = (l: Localisations) =>
  `${l.est_national}|${l.provinces.map((p) => `${p.localisation_id}:${Number(p.part_pct)}`).sort().join(',')}`;
const cleLignes = (l: LigneSaisie[]) =>
  l.map((x) => `${x.bailleur_id}|${x.principal}|${Number(x.montant_engage)}|${Number(x.montant_approuve)}|${Number(x.montant_decaisse)}`).sort().join(',');

const STATUTS = ['Idée', 'Concept note', 'En recherche', 'Approuvé', 'En cours', 'Clôturé'];

function definitions(ref: DonneesReference | null) {
  const opt = (l: string[]) => l.map((x) => ({ v: x, l: t(x) }));
  const libres: DefChamp[] = [
    { k: 'avancement_pct', type: 'nombre' },
    { k: 'date_debut', type: 'date' },
    { k: 'date_fin_prevue', type: 'date' },
    { k: 'nom', type: 'texte' },
    { k: 'beneficiaire', type: 'texte' },
    { k: 'partenaire_execution', type: 'texte' },
    { k: 'programme', type: 'texte' },
    { k: 'referent_nom', type: 'texte' },
    { k: 'referent_tel', type: 'texte' },
    { k: 'referent_email', type: 'texte' },
    { k: 'description', type: 'zone' },
    { k: 'resultats_attendus', type: 'zone' },
    { k: 'recommandations', type: 'zone' },
    { k: 'sources_biblio', type: 'zone' },
  ];
  const valides: DefChamp[] = [
    { k: 'statut_projet', type: 'liste', options: opt(STATUTS) },
    { k: 'pipeline', type: 'liste', options: [{ v: 'actif_finance', l: t('Actif financé') }, { v: 'amont_non_finance', l: t('Amont non financé') }] },
    { k: 'secteur_id', type: 'liste', options: (ref?.secteurs ?? []).map((s) => ({ v: String(s.id), l: s.nom })) },
    { k: 'type_action', type: 'liste', options: opt(['Adaptation', 'Atténuation', 'Transversal']) },
    { k: 'est_gcf', type: 'oui-non' },
    { k: 'est_redd', type: 'oui-non' },
  ];
  const mrv: DefChamp[] = [
    { k: 'co2_evite_tco2', type: 'nombre' },
    { k: 'superficie_ha', type: 'nombre' },
    { k: 'beneficiaires_directs', type: 'entier' },
    { k: 'beneficiaires_femmes', type: 'entier' },
  ];
  return { libres, valides, mrv };
}

// Valeur courante → chaîne de saisie comparable.
function enChaine(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'oui' : 'non';
  return String(v).slice(0, String(v).match(/^\d{4}-\d{2}-\d{2}T/) ? 10 : undefined);
}

function versValeur(def: DefChamp, s: string): string | number | boolean | null {
  if (s === '') return null;
  if (def.type === 'nombre' || def.type === 'entier') return Number(s);
  if (def.type === 'oui-non') return s === 'oui';
  if (def.type === 'liste' && /_id$/.test(def.k)) return Number(s);
  return s;
}

function afficherCourant(def: DefChamp, v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (def.type === 'nombre' || def.type === 'entier') return fmtNombre(v);
  if (def.type === 'date') return fmtDate(v);
  if (def.type === 'oui-non') return v ? t('Oui') : t('Non');
  if (def.type === 'liste') return def.options?.find((o) => o.v === String(v))?.l ?? String(v);
  const tx = String(v);
  return tx.length > 60 ? `${tx.slice(0, 60)}…` : tx;
}

export interface FormulaireMajProps {
  projets: ProjetSuivable[];
  // Brouillon existant (édition) : id + projet + contenu.
  initial?: { id: string; projet_id: string; contenu: NouvelleMaj };
  // Projet présélectionné (arrivée depuis la fiche projet).
  projetInitial?: string;
  onTermine: (id: string) => void;
  onAnnuler: () => void;
}

export function FormulaireMaj({ projets, initial, projetInitial, onTermine, onAnnuler }: FormulaireMajProps) {
  const toast = useToast();
  const [ref, setRef] = useState<DonneesReference | null>(null);
  const [projetId, setProjetId] = useState(initial?.projet_id ?? projetInitial ?? '');
  const [dateEffet, setDateEffet] = useState(initial?.contenu.date_effet ?? new Date().toISOString().slice(0, 10));
  const [saisie, setSaisie] = useState<Record<string, string>>({});
  const [narr, setNarr] = useState({
    narration_avancement: initial?.contenu.narration_avancement ?? '',
    narration_difficultes: initial?.contenu.narration_difficultes ?? '',
    narration_mesures: initial?.contenu.narration_mesures ?? '',
  });
  const [envoi, setEnvoi] = useState(false);
  // Cofinancement (décaissement de la PÉRIODE par ligne) et provinces proposés.
  const [lignes, setLignes] = useState<LigneSaisie[]>([]);
  const [loc, setLoc] = useState<Localisations>({ est_national: false, provinces: [] });

  useEffect(() => { projetsApi.reference().then(setRef).catch(() => {}); }, []);
  const defs = useMemo(() => definitions(ref), [ref]);
  const projet = projets.find((p) => p.id === projetId);

  // Pré-remplissage au choix du projet (état dérivé pendant le rendu, sans effet) :
  // valeurs proposées du brouillon, sinon valeurs validées du projet.
  const [prefillPour, setPrefillPour] = useState<string | null>(null);
  if (projet && prefillPour !== projet.id) {
    setPrefillPour(projet.id);
    const init: Record<string, string> = {};
    for (const d of [...defs.libres, ...defs.valides, ...defs.mrv]) {
      const propose = initial && initial.projet_id === projet.id
        ? (d.k in (initial.contenu.valeurs ?? {}) ? (initial.contenu.valeurs as Record<string, unknown>)[d.k]
          : (initial.contenu.mrv as Record<string, unknown> | null | undefined)?.[d.k])
        : undefined;
      init[d.k] = propose !== undefined && propose !== null ? enChaine(propose) : enChaine(projet[d.k]);
    }
    setSaisie(init);
    const brouillon = initial && initial.projet_id === projet.id ? initial.contenu.valeurs : undefined;
    setLignes(brouillon?.financements
      ? brouillon.financements.map((l) => ({ ...l, montant_decaisse: l.decaissement_periode }))
      : versLignesMaj(projet.financements ?? []));
    setLoc(locNue(brouillon?.localisations ?? projet.localisations ?? { est_national: false, provinces: [] }));
  }

  const modifie = (d: DefChamp): boolean => (saisie[d.k] ?? '') !== enChaine(projet?.[d.k]);
  const cumuls = cumulsParBailleur(projet?.financements ?? []);
  const finModifie = !!projet && cleLignes(lignes) !== cleLignes(versLignesMaj(projet.financements ?? []));
  const locModifie = !!projet && cleLoc(loc) !== cleLoc(locNue(projet.localisations ?? { est_national: false, provinces: [] }));
  const nbValides = projet
    ? [...defs.valides, ...defs.mrv].filter(modifie).length + (finModifie ? 1 : 0) + (locModifie ? 1 : 0)
    : 0;
  const nbLibres = projet ? defs.libres.filter(modifie).length : 0;

  function construire(): NouvelleMaj {
    const valeurs: Valeurs = {};
    const mrv: Mrv = {};
    for (const d of [...defs.libres, ...defs.valides]) {
      if (modifie(d)) (valeurs as Record<string, unknown>)[d.k] = versValeur(d, saisie[d.k] ?? '');
    }
    for (const d of defs.mrv) {
      if (modifie(d)) (mrv as Record<string, unknown>)[d.k] = versValeur(d, saisie[d.k] ?? '');
    }
    if (finModifie) {
      valeurs.financements = lignes.map((l) => ({
        bailleur_id: l.bailleur_id, principal: l.principal, montant_engage: l.montant_engage,
        montant_approuve: l.montant_approuve, decaissement_periode: l.montant_decaisse,
      }));
    }
    if (locModifie) valeurs.localisations = loc;
    const vide = (tx: string) => (tx.trim() === '' ? null : tx.trim());
    return {
      date_effet: dateEffet,
      valeurs,
      mrv: Object.keys(mrv).length ? mrv : null,
      narration_avancement: vide(narr.narration_avancement),
      narration_difficultes: vide(narr.narration_difficultes),
      narration_mesures: vide(narr.narration_mesures),
    };
  }

  async function enregistrer(e: FormEvent, soumettre: boolean) {
    e.preventDefault();
    if (!projet) return;
    const erreurLocale = (finModifie && erreurFinancements(lignes, projet.pipeline === 'actif_finance', true, cumuls))
      || (locModifie && erreurLocalisations(loc));
    if (erreurLocale) {
      toast.erreur(erreurLocale);
      return;
    }
    const contenu = construire();
    if (!Object.keys(contenu.valeurs).length && !contenu.mrv && !contenu.narration_avancement
        && !contenu.narration_difficultes && !contenu.narration_mesures) {
      toast.erreur(t('Aucune modification à enregistrer.'));
      return;
    }
    setEnvoi(true);
    try {
      let id = initial?.id;
      if (id) await suiviApi.modifier(id, contenu);
      else id = (await suiviApi.creer(projet.id, contenu)).id;
      if (soumettre) {
        const r = await suiviApi.transition(id, 'soumettre');
        toast.succes(r.information ?? (r.mise_a_jour.statut === 'publiee'
          ? t('Mise à jour publiée.')
          : t('Mise à jour soumise à validation.')));
      } else {
        toast.succes(t('Brouillon enregistré.'));
      }
      onTermine(id);
    } catch (err) {
      toast.erreur(erreurApi(err));
    } finally {
      setEnvoi(false);
    }
  }

  const champ = (d: DefChamp) => {
    const val = saisie[d.k] ?? '';
    const set = (v: string) => setSaisie((s) => ({ ...s, [d.k]: v }));
    const style = { ...S.input, ...(modifie(d) ? S.inputModifie : {}) };
    let entree;
    if (d.type === 'zone') entree = <textarea style={{ ...style, minHeight: 60 }} value={val} onChange={(e) => set(e.target.value)} />;
    else if (d.type === 'liste' || d.type === 'oui-non') {
      const options = d.type === 'oui-non' ? [{ v: 'oui', l: t('Oui') }, { v: 'non', l: t('Non') }] : d.options ?? [];
      entree = (
        <select style={style} value={val} onChange={(e) => set(e.target.value)}>
          <option value="">—</option>
          {options.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
        </select>
      );
    } else {
      const type = d.type === 'date' ? 'date' : d.type === 'texte' ? 'text' : 'number';
      entree = (
        <input style={style} type={type} value={val} onChange={(e) => set(e.target.value)}
          min={type === 'number' ? 0 : undefined} max={d.k === 'avancement_pct' ? 100 : undefined}
          step={d.type === 'entier' ? 1 : type === 'number' ? 'any' : undefined} />
      );
    }
    const courant = t('Valeur validée : {v1}', { v1: afficherCourant(d, projet?.[d.k]) });
    return (
      <div key={d.k} style={{ display: 'flex', flexDirection: 'column', gap: 3, gridColumn: d.type === 'zone' ? '1 / -1' : undefined }}>
        <label style={S.label}>{LIBELLES_CHAMPS[d.k] ?? d.k}</label>
        {entree}
        <span style={S.actuel}>{courant}</span>
      </div>
    );
  };

  // NNO (règle non rétroactive, lot C) : exigée si la mise à jour AJOUTE un bailleur soumis à NNO,
  // ou si le projet l'exigeait déjà et garde un tel bailleur.
  const anciens = new Set((projet?.financements ?? []).map((l) => l.bailleur_id));
  const bailleurGcf = !!ref && (
    contientBailleurNno(lignes.map((l) => l.bailleur_id).filter((b) => !anciens.has(b)), ref.bailleurs)
    || (!!projet?.nno_requise && contientBailleurNno(lignes.map((l) => l.bailleur_id), ref.bailleurs)));

  return (
    <form style={S.card} onSubmit={(e) => enregistrer(e, false)}>
      <div style={S.head}>
        <div style={S.cardTitle}>{initial ? t('Modifier la mise à jour') : t('Nouvelle mise à jour')}</div>
        <button type="button" style={S.btn} onClick={onAnnuler}>{t('Fermer')}</button>
      </div>

      <div style={S.grid}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <label style={S.label}>{t('Projet *')}</label>
          <select style={S.input} value={projetId} onChange={(e) => setProjetId(e.target.value)} required disabled={!!initial}>
            <option value="">{t('— Choisir un projet actif de votre entité —')}</option>
            {projets.map((p) => <option key={p.id} value={p.id}>{p.code_projet} — {p.nom}</option>)}
          </select>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <label style={S.label}>{t("Date d'effet *")}</label>
          <input style={S.input} type="date" value={dateEffet} max={new Date().toISOString().slice(0, 10)}
            onChange={(e) => setDateEffet(e.target.value)} required />
          <span style={S.actuel}>{t('Date à laquelle la situation décrite est constatée (rattache la mise à jour à son semestre).')}</span>
        </div>
      </div>

      {projets.length === 0 && (
        <div style={{ ...S.notice, marginTop: 12 }}>{t('Aucun projet actif dans votre entité : seul un projet intégré au registre peut être mis à jour.')}</div>
      )}

      {projet && (
        <>
          <div style={S.secTitle}>{t('Avancement et informations')} <span style={PASTILLE_LIBRE}>{t('Publié immédiatement')}</span></div>
          <div style={S.secAide}>{t("Ces champs ne changent pas les indicateurs nationaux : ils sont publiés dès l'envoi, sans validation.")}</div>
          <div style={S.grid}>{defs.libres.map(champ)}</div>

          <div style={S.secTitle}>{t('Financement et classification')} <span style={PASTILLE_VALIDATION}>{t('Soumis à validation')}</span></div>
          <div style={S.secAide}>{t("Montants en USD. Validation par un validateur de l'entité puis par le DSO avant d'entrer dans le registre.")}</div>
          <label style={{ ...S.label, display: 'block', marginTop: 6 }}>
            {LIBELLES_CHAMPS.financements}{finModifie ? t(' — modifié') : ''}
          </label>
          {ref && (
            <EditeurFinancements lignes={lignes} onChange={setLignes} reference={ref} modeMaj cumuls={cumuls} />
          )}
          <span style={S.actuel}>{t("Ajoutez ou retirez un cofinanceur, changez le principal ; le décaissement saisi s'ajoute au cumul de chaque bailleur.")}</span>
          {bailleurGcf && !projet.nno_validee && (
            <div style={{ ...S.notice, marginTop: 10 }}>
              {t("Un bailleur soumis à NNO figure parmi les bailleurs : une lettre de non-objection (NNO) est exigée. La mise à jour ne pourra être validée par le DSO qu'une fois la NNO du projet accordée (demande de NNO depuis la fiche projet).")}
            </div>
          )}
          <label style={{ ...S.label, display: 'block', marginTop: 12 }}>
            {LIBELLES_CHAMPS.localisations}{locModifie ? t(' — modifié') : ''}
          </label>
          {ref && <EditeurLocalisations valeur={loc} onChange={setLoc} reference={ref} />}
          <div style={{ ...S.grid, marginTop: 12 }}>{defs.valides.map(champ)}</div>

          <div style={S.secTitle}>{t('Indicateurs MRV')} <span style={PASTILLE_VALIDATION}>{t('Soumis à validation')}</span></div>
          <div style={S.secAide}>{t("Valeurs cumulées à la date d'effet.")}</div>
          <div style={S.grid}>{defs.mrv.map(champ)}</div>

          <div style={S.secTitle}>{t('Narration')}</div>
          <div style={S.grid}>
            {([
              ['narration_avancement', t('Avancement de la période')],
              ['narration_difficultes', t('Difficultés rencontrées')],
              ['narration_mesures', t('Mesures correctives')],
            ] as const).map(([k, l]) => (
              <div key={k} style={{ display: 'flex', flexDirection: 'column', gap: 3, gridColumn: '1 / -1' }}>
                <label style={S.label}>{l}</label>
                <textarea style={{ ...S.input, minHeight: 50 }} value={narr[k]} onChange={(e) => setNarr((n) => ({ ...n, [k]: e.target.value }))} />
              </div>
            ))}
          </div>

          <div style={{ ...(nbValides > 0 ? S.notice : S.info), marginTop: 14 }}>
            {nbValides > 0
              ? t('{nbValides} champ(s) soumis à validation modifié(s) : la mise à jour suivra le circuit de validation. ', { nbValides })
                + t('Les champs libres seront appliqués avec elle.')
              : nbLibres > 0
                ? t('{nbLibres} champ(s) libre(s) modifié(s) : la mise à jour sera publiée immédiatement.', { nbLibres })
                : t('Aucun champ modifié pour l’instant (une narration seule est publiée immédiatement).')}
          </div>

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button type="submit" style={S.btn} disabled={envoi}>{t('Enregistrer le brouillon')}</button>
            <button type="button" style={S.primary} disabled={envoi} onClick={(e) => enregistrer(e, true)}>
              {nbValides > 0 ? t('Enregistrer et soumettre') : t('Enregistrer et publier')}
            </button>
          </div>
        </>
      )}
    </form>
  );
}
