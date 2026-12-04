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
import { projetsApi, type DonneesReference } from '../api/projets';
import { useToast } from './Toast';
import { PASTILLE_LIBRE, PASTILLE_VALIDATION, S, fmtDate, fmtNombre } from './stylesSuivi';

type TypeChamp = 'date' | 'nombre' | 'entier' | 'texte' | 'zone' | 'liste' | 'oui-non';
interface DefChamp { k: ChampMaj | ChampMrv; type: TypeChamp; options?: { v: string; l: string }[] }

const STATUTS = ['Idée', 'Concept note', 'En recherche', 'Approuvé', 'En cours', 'Clôturé'];

function definitions(ref: DonneesReference | null) {
  const opt = (l: string[]) => l.map((x) => ({ v: x, l: x }));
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
    { k: 'decaissement_periode', type: 'nombre' },
    { k: 'montant_approuve', type: 'nombre' },
    { k: 'montant_engage', type: 'nombre' },
    { k: 'statut_projet', type: 'liste', options: opt(STATUTS) },
    { k: 'pipeline', type: 'liste', options: [{ v: 'actif_finance', l: 'Actif financé' }, { v: 'amont_non_finance', l: 'Amont non financé' }] },
    { k: 'bailleur_id', type: 'liste', options: (ref?.bailleurs ?? []).map((b) => ({ v: String(b.id), l: b.nom })) },
    { k: 'secteur_id', type: 'liste', options: (ref?.secteurs ?? []).map((s) => ({ v: String(s.id), l: s.nom })) },
    { k: 'localisation_id', type: 'liste', options: (ref?.provinces ?? []).map((p) => ({ v: String(p.id), l: p.province })) },
    { k: 'type_action', type: 'liste', options: opt(['Adaptation', 'Atténuation', 'Transversal']) },
    { k: 'est_fvc', type: 'oui-non' },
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
  if (def.k === 'decaissement_periode') return '';
  if (v === null || v === undefined || v === '') return '—';
  if (def.type === 'nombre' || def.type === 'entier') return fmtNombre(v);
  if (def.type === 'date') return fmtDate(v);
  if (def.type === 'oui-non') return v ? 'Oui' : 'Non';
  if (def.type === 'liste') return def.options?.find((o) => o.v === String(v))?.l ?? String(v);
  const t = String(v);
  return t.length > 60 ? `${t.slice(0, 60)}…` : t;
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
      init[d.k] = propose !== undefined && propose !== null
        ? enChaine(propose)
        : d.k === 'decaissement_periode' ? '' : enChaine(projet[d.k]);
    }
    setSaisie(init);
  }

  const modifie = (d: DefChamp): boolean => {
    const s = saisie[d.k] ?? '';
    if (d.k === 'decaissement_periode') return s !== '' && Number(s) > 0;
    return s !== enChaine(projet?.[d.k]);
  };
  const nbValides = projet ? [...defs.valides, ...defs.mrv].filter(modifie).length : 0;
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
    const vide = (t: string) => (t.trim() === '' ? null : t.trim());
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
    const contenu = construire();
    if (!Object.keys(contenu.valeurs).length && !contenu.mrv && !contenu.narration_avancement
        && !contenu.narration_difficultes && !contenu.narration_mesures) {
      toast.erreur('Aucune modification à enregistrer.');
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
          ? 'Mise à jour publiée.'
          : 'Mise à jour soumise à validation.'));
      } else {
        toast.succes('Brouillon enregistré.');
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
      const options = d.type === 'oui-non' ? [{ v: 'oui', l: 'Oui' }, { v: 'non', l: 'Non' }] : d.options ?? [];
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
    const courant = d.k === 'decaissement_periode'
      ? `Cumul décaissé validé : ${fmtNombre(projet?.montant_decaisse)} — s'ajoute au cumul`
      : `Valeur validée : ${afficherCourant(d, projet?.[d.k])}`;
    return (
      <div key={d.k} style={{ display: 'flex', flexDirection: 'column', gap: 3, gridColumn: d.type === 'zone' ? '1 / -1' : undefined }}>
        <label style={S.label}>{LIBELLES_CHAMPS[d.k] ?? d.k}</label>
        {entree}
        <span style={S.actuel}>{courant}</span>
      </div>
    );
  };

  const bailleurFvc = projet && saisie.bailleur_id && ref
    ? ['FVC', 'GCF'].includes(ref.bailleurs.find((b) => String(b.id) === saisie.bailleur_id)?.code ?? '')
    : false;

  return (
    <form style={S.card} onSubmit={(e) => enregistrer(e, false)}>
      <div style={S.head}>
        <div style={S.cardTitle}>{initial ? 'Modifier la mise à jour' : 'Nouvelle mise à jour'}</div>
        <button type="button" style={S.btn} onClick={onAnnuler}>Fermer</button>
      </div>

      <div style={S.grid}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <label style={S.label}>Projet *</label>
          <select style={S.input} value={projetId} onChange={(e) => setProjetId(e.target.value)} required disabled={!!initial}>
            <option value="">— Choisir un projet actif de votre entité —</option>
            {projets.map((p) => <option key={p.id} value={p.id}>{p.code_projet} — {p.nom}</option>)}
          </select>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <label style={S.label}>Date d'effet *</label>
          <input style={S.input} type="date" value={dateEffet} max={new Date().toISOString().slice(0, 10)}
            onChange={(e) => setDateEffet(e.target.value)} required />
          <span style={S.actuel}>Date à laquelle la situation décrite est constatée (rattache la mise à jour à son semestre).</span>
        </div>
      </div>

      {projets.length === 0 && (
        <div style={{ ...S.notice, marginTop: 12 }}>Aucun projet actif dans votre entité : seul un projet intégré au registre peut être mis à jour.</div>
      )}

      {projet && (
        <>
          <div style={S.secTitle}>Avancement et informations <span style={PASTILLE_LIBRE}>Publié immédiatement</span></div>
          <div style={S.secAide}>Ces champs ne changent pas les indicateurs nationaux : ils sont publiés dès l'envoi, sans validation.</div>
          <div style={S.grid}>{defs.libres.map(champ)}</div>

          <div style={S.secTitle}>Financement et classification <span style={PASTILLE_VALIDATION}>Soumis à validation</span></div>
          <div style={S.secAide}>Montants en USD. Validation par un validateur de l'entité puis par le DSO avant d'entrer dans le registre.</div>
          <div style={S.grid}>{defs.valides.map(champ)}</div>
          {bailleurFvc && !projet.nno_validee && (
            <div style={{ ...S.notice, marginTop: 10 }}>
              Ce bailleur exige une lettre de non-objection (NNO). La mise à jour ne pourra être validée par le DSO
              qu'une fois la NNO du projet déposée et validée.
            </div>
          )}

          <div style={S.secTitle}>Indicateurs MRV <span style={PASTILLE_VALIDATION}>Soumis à validation</span></div>
          <div style={S.secAide}>Valeurs cumulées à la date d'effet.</div>
          <div style={S.grid}>{defs.mrv.map(champ)}</div>

          <div style={S.secTitle}>Narration</div>
          <div style={S.grid}>
            {([
              ['narration_avancement', 'Avancement de la période'],
              ['narration_difficultes', 'Difficultés rencontrées'],
              ['narration_mesures', 'Mesures correctives'],
            ] as const).map(([k, l]) => (
              <div key={k} style={{ display: 'flex', flexDirection: 'column', gap: 3, gridColumn: '1 / -1' }}>
                <label style={S.label}>{l}</label>
                <textarea style={{ ...S.input, minHeight: 50 }} value={narr[k]} onChange={(e) => setNarr((n) => ({ ...n, [k]: e.target.value }))} />
              </div>
            ))}
          </div>

          <div style={{ ...(nbValides > 0 ? S.notice : S.info), marginTop: 14 }}>
            {nbValides > 0
              ? `${nbValides} champ(s) soumis à validation modifié(s) : la mise à jour suivra le circuit de validation. `
                + 'Les champs libres seront appliqués avec elle.'
              : nbLibres > 0
                ? `${nbLibres} champ(s) libre(s) modifié(s) : la mise à jour sera publiée immédiatement.`
                : 'Aucun champ modifié pour l’instant (une narration seule est publiée immédiatement).'}
          </div>

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button type="submit" style={S.btn} disabled={envoi}>Enregistrer le brouillon</button>
            <button type="button" style={S.primary} disabled={envoi} onClick={(e) => enregistrer(e, true)}>
              {nbValides > 0 ? 'Enregistrer et soumettre' : 'Enregistrer et publier'}
            </button>
          </div>
        </>
      )}
    </form>
  );
}
