// Détail d'une mise à jour (Feuille de route BIS L10) : valeurs avant / après, circuit, actions.
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  CHAMPS_MRV, LIBELLES_CHAMPS, contenuDepuisDetail, erreurApi, estChampValide, suiviApi,
  type ActionMaj, type EntreeHistorique, type LigneFinancementMaj, type MajDetail, type ProjetSuivable,
} from '../api/suivi';
import { projetsApi, type DonneesReference, type LigneFinancement, type Localisations } from '../api/projets';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../components/toastContexte';
import { StatutBadge, WorkflowSteps } from '../components/WorkflowSteps';
import { ETAPES_MAJ, STATUT_LABELS } from '../lib/etapes';
import { FormulaireMaj } from '../components/FormulaireMaj';
import { libSemestre } from '../lib/format';
import { EnTetePage } from '../components/EnTetePage';
import { Icone } from '../components/Icones';
import { PASTILLE_LIBRE, PASTILLE_VALIDATION, S, fmtDate, fmtNombre } from '../components/stylesSuivi';
import { t, locale } from '../i18n';

const LIBELLES_ACTION: Record<string, string> = {
  CREATION: t('Création'), MODIFICATION: t('Modification'), CHANGEMENT_STATUT: t('Changement de statut'),
  VALIDATION: t('Validation'), REJET: t('Rejet'), PUBLICATION: t('Publication'), SUPPRESSION: t('Suppression'),
};

export function SuiviDetailPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { can, user } = useAuth();
  const [maj, setMaj] = useState<MajDetail | null>(null);
  const [actuelles, setActuelles] = useState<Record<string, unknown>>({});
  const [historique, setHistorique] = useState<EntreeHistorique[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [ref, setRef] = useState<DonneesReference | null>(null);
  const [edition, setEdition] = useState(false);
  const [projets, setProjets] = useState<ProjetSuivable[]>([]);
  const [envoi, setEnvoi] = useState(false);

  const charger = useCallback(() => {
    suiviApi.detail(id)
      .then((d) => { setMaj(d.mise_a_jour); setActuelles(d.valeurs_actuelles); setHistorique(d.historique); setErreur(null); })
      .catch((e) => setErreur(erreurApi(e, t('Mise à jour introuvable.'))));
  }, [id]);
  useEffect(() => charger(), [charger]);
  useEffect(() => { projetsApi.reference().then(setRef).catch(() => {}); }, []);

  if (erreur) return <div style={S.rejet}>{erreur} <Link to="/suivi">{t('Retour aux mises à jour')}</Link></div>;
  if (!maj) return <div style={{ padding: '2rem', color: '#888' }}>{t('Chargement…')}</div>;

  const estAuteur = maj.auteur_id === user?.id;
  const modifiable = estAuteur && (maj.statut === 'brouillon' || maj.statut === 'rejetee') && can('suivi:create');
  const appliquee = Boolean(maj.date_application);

  // Libellé lisible d'une valeur (identifiants de référentiel résolus).
  const lisible = (k: string, v: unknown): string => {
    if (v === null || v === undefined || v === '') return '—';
    if (k === 'secteur_id') return ref?.secteurs.find((s) => s.id === Number(v))?.nom ?? String(v);
    if (typeof v === 'boolean') return v ? t('Oui') : t('Non');
    if (k === 'pipeline') return v === 'actif_finance' ? t('Actif financé') : t('Amont non financé');
    if (typeof v === 'number' || /^-?\d+(\.\d+)?$/.test(String(v))) return fmtNombre(v);
    if (/^\d{4}-\d{2}-\d{2}/.test(String(v))) return fmtDate(v);
    return String(v);
  };

  // Lignes avant / après : valeurs proposées + MRV. Le cofinancement est détaillé par bailleur
  // (« champ » = Financement — CODE) ; les provinces sont résumées sur une ligne.
  const lignes: { k: string; libelle?: string; avant: unknown; apres: unknown; valide?: boolean }[] = [];
  const reference = appliquee ? (maj.valeurs_avant ?? {}) : actuelles;
  const codeBailleur = (id: number) => ref?.bailleurs.find((b) => b.id === id)?.code ?? `#${id}`;
  const resumeLigne = (l: { principal: boolean; montant_engage: number; montant_approuve: number; montant_decaisse: number }) =>
    (l.principal ? `${t('principal')} · ` : '') + t('engagé {e} · approuvé {a} · décaissé {d}', { e: fmtNombre(l.montant_engage), a: fmtNombre(l.montant_approuve), d: fmtNombre(l.montant_decaisse) });
  const resumeLoc = (l: Localisations | undefined) => !l ? '—' : l.est_national ? t('National')
    : l.provinces.map((x) => `${ref?.provinces.find((r) => r.id === x.localisation_id)?.province ?? x.localisation_id} ${Number(x.part_pct)} %`).join(' · ') || '—';
  for (const [k, v] of Object.entries(maj.valeurs_proposees ?? {})) {
    if (k === 'financements') {
      const avant = ((reference.financements ?? actuelles.financements ?? []) as LigneFinancement[]);
      const propose = v as LigneFinancementMaj[];
      const ids = [...new Set([...avant.map((l) => l.bailleur_id), ...propose.map((l) => l.bailleur_id)])];
      for (const b of ids) {
        const a = avant.find((l) => l.bailleur_id === b);
        const n = propose.find((l) => l.bailleur_id === b);
        lignes.push({
          k: `financement-${b}`, libelle: `Financement — ${codeBailleur(b)} (USD)`, valide: true,
          avant: a ? resumeLigne(a) : 'absent',
          apres: n ? resumeLigne({ ...n, montant_decaisse: Number(a?.montant_decaisse ?? 0) + Number(n.decaissement_periode ?? 0) }) : 'retiré',
        });
      }
    } else if (k === 'localisations') {
      lignes.push({ k, valide: true, avant: resumeLoc(reference.localisations as Localisations | undefined), apres: resumeLoc(v as Localisations) });
    } else {
      lignes.push({ k, avant: reference[k], apres: v });
    }
  }
  for (const c of CHAMPS_MRV) {
    const v = maj[`mrv_${c}`];
    if (v !== null && v !== undefined) lignes.push({ k: c, avant: reference[c], apres: v });
  }

  const actions: { action: ActionMaj; label: string; style: React.CSSProperties }[] = [];
  if (modifiable) actions.push({ action: 'soumettre', label: maj.type === 'soumise' ? t('Soumettre') : t('Publier'), style: S.primary });
  if (maj.statut === 'en_attente_entite' && can('suivi:validate:entite') && !estAuteur) {
    actions.push({ action: 'valider-entite', label: t('Valider (entité)'), style: S.valider });
    actions.push({ action: 'rejeter', label: t('Rejeter'), style: S.danger });
  }
  if (maj.statut === 'en_attente_dso' && can('suivi:validate:dso')) {
    actions.push({ action: 'valider-dso', label: t('Valider (DSO)'), style: S.valider });
    actions.push({ action: 'rejeter', label: t('Rejeter'), style: S.danger });
  }

  async function agir(action: ActionMaj) {
    let motif: string | undefined;
    if (action === 'rejeter') {
      const r = await toast.confirmer({
        titre: t('Rejeter la mise à jour'), message: t('La mise à jour sera renvoyée à son auteur.'),
        champMotif: true, motifLabel: t('Motif du rejet (obligatoire)'), danger: true, labelConfirmer: t('Rejeter'),
      });
      if (!r.ok) return;
      motif = r.motif;
    }
    setEnvoi(true);
    try {
      const r = await suiviApi.transition(id, action, motif);
      toast.succes(r.information ?? t('Mise à jour : {v1}.', { v1: STATUT_LABELS[r.mise_a_jour.statut] ?? r.mise_a_jour.statut }));
      charger();
    } catch (e) {
      toast.erreur(erreurApi(e));
    } finally {
      setEnvoi(false);
    }
  }

  async function supprimer() {
    const r = await toast.confirmer({ titre: t('Supprimer le brouillon'), message: t('Supprimer définitivement ce brouillon ?'), danger: true, labelConfirmer: t('Supprimer') });
    if (!r.ok) return;
    try { await suiviApi.supprimer(id); toast.succes(t('Brouillon supprimé.')); nav('/suivi'); }
    catch (e) { toast.erreur(erreurApi(e)); }
  }

  function ouvrirEdition() {
    suiviApi.projetsSuivables().then((p) => { setProjets(p); setEdition(true); }).catch((e) => toast.erreur(erreurApi(e)));
  }

  if (edition) {
    return (
      <FormulaireMaj
        projets={projets}
        initial={{ id: maj.id, projet_id: maj.projet_id, contenu: contenuDepuisDetail(maj) }}
        onAnnuler={() => setEdition(false)}
        onTermine={() => { setEdition(false); charger(); }}
      />
    );
  }

  return (
    <div className="page">
      <EnTetePage icone="maj" retour={{ vers: '/suivi', libelle: t('Mises à jour') }}
        surtitre={`${maj.code_projet} · ${maj.institution_nom ?? ''}`} titre={maj.projet_nom}
        sous={<>
          <span>{t('Mise à jour du')} {fmtDate(maj.date_effet)} · {libSemestre(maj.semestre, maj.annee)}</span>
          {maj.type === 'soumise'
            ? <span style={PASTILLE_VALIDATION}>{t('Soumise à validation')}</span>
            : <span style={PASTILLE_LIBRE}>{t('Champs libres')}</span>}
        </>}
        actions={<Link to={`/projets/${maj.projet_id}`}><Icone nom="dossier" taille={15} /> {t('Fiche du projet')}</Link>} />
      <div style={S.card}>
        <div style={S.head}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <StatutBadge statut={maj.statut} />
            {maj.type === 'soumise' && <WorkflowSteps statut={maj.statut} etapes={ETAPES_MAJ} />}
          </div>
        </div>

        {maj.statut === 'rejetee' && maj.motif_rejet && (
          <div style={S.rejet}><strong>{t('Rejetée')}</strong> par {maj.rejete_nom ?? '—'} le {fmtDate(maj.date_rejet)} — {maj.motif_rejet}</div>
        )}
        {maj.sans_validation_entite && maj.type === 'soumise' && (
          <div style={{ ...S.info, marginTop: 10 }}>{t('Transmise directement au DSO, sans validation entité (auteur validateur ou entité à membre unique).')}</div>
        )}

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
          {actions.map((a) => (
            <button key={a.action} style={a.style} disabled={envoi} onClick={() => agir(a.action)}>{a.label}</button>
          ))}
          {modifiable && <button style={S.btn} onClick={ouvrirEdition}>{t('Modifier')}</button>}
          {estAuteur && maj.statut === 'brouillon' && <button style={S.btn} onClick={supprimer}>{t('Supprimer')}</button>}
        </div>
      </div>

      <div style={S.card}>
        <div style={S.cardTitle}>
          {t('Valeurs')} {appliquee ? t('avant / après application') : t('actuelles / proposées')}
        </div>
        {lignes.length === 0 ? (
          <div style={{ fontSize: 12, color: '#64748B' }}>{t('Aucune valeur modifiée (narration seule).')}</div>
        ) : (
          <table style={S.table}>
            <thead><tr>{[t('Champ'), appliquee ? t('Avant') : t('Valeur validée actuelle'), appliquee ? t('Après') : t('Proposé'), ''].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
            <tbody>
              {lignes.map((l) => (
                <tr key={l.k}>
                  <td style={S.td}>{l.libelle ?? LIBELLES_CHAMPS[l.k] ?? l.k}</td>
                  <td style={{ ...S.td, color: '#64748B' }}>{lisible(l.k, l.avant)}</td>
                  <td style={{ ...S.td, fontWeight: 600 }}>{lisible(l.k, l.apres)}</td>
                  <td style={S.td}>
                    {l.valide || estChampValide(l.k)
                      ? <span style={PASTILLE_VALIDATION}>{t('Validation')}</span>
                      : <span style={PASTILLE_LIBRE}>{t('Libre')}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {maj.statut === 'publiee' && maj.type === 'libre' && (
          <div style={{ ...S.info, marginTop: 10 }}>{t('Champs libres publiés le')} {fmtDate(maj.date_application)}.</div>
        )}
      </div>

      {(maj.narration_avancement || maj.narration_difficultes || maj.narration_mesures) && (
        <div style={S.card}>
          <div style={S.cardTitle}>{t('Narration')}</div>
          {([
            [t('Avancement'), maj.narration_avancement],
            [t('Difficultés'), maj.narration_difficultes],
            [t('Mesures correctives'), maj.narration_mesures],
          ] as const).filter(([, tx]) => tx).map(([l, tx]) => (
            <div key={l} style={{ fontSize: 12, marginBottom: 8 }}>
              <div style={S.label}>{l}</div>
              <div style={{ whiteSpace: 'pre-wrap' }}>{tx}</div>
            </div>
          ))}
        </div>
      )}

      <div style={S.card}>
        <div style={S.cardTitle}>{t('Circuit')}</div>
        <div style={{ ...S.grid, fontSize: 12 }}>
          <div><div style={S.label}>{t('Auteur')}</div>{maj.auteur_nom ?? '—'}{maj.date_soumission ? t(' · soumise le {v1}', { v1: fmtDate(maj.date_soumission) }) : ''}</div>
          <div><div style={S.label}>{t('Validation entité')}</div>{maj.valide_entite_nom ? `${maj.valide_entite_nom} · ${fmtDate(maj.date_validation_entite)}` : maj.sans_validation_entite ? t('Sans objet') : '—'}</div>
          <div><div style={S.label}>{t('Validation DSO')}</div>{maj.valide_dso_nom ? `${maj.valide_dso_nom} · ${fmtDate(maj.date_validation_dso)}` : '—'}</div>
          <div><div style={S.label}>{t('Application au registre')}</div>{fmtDate(maj.date_application)}</div>
        </div>
        {historique.length > 0 && (
          <table style={{ ...S.table, marginTop: 12 }}>
            <thead><tr>{[t('Date'), t('Action'), t('Statut'), t('Par')].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
            <tbody>
              {historique.map((h, i) => (
                <tr key={i}>
                  <td style={S.td}>{new Date(h.cree_le).toLocaleString(locale())}</td>
                  <td style={S.td}>{LIBELLES_ACTION[h.action] ?? h.action}</td>
                  <td style={S.td}>
                    {h.ancien_statut ? `${STATUT_LABELS[h.ancien_statut] ?? h.ancien_statut} → ` : ''}
                    {h.nouveau_statut ? STATUT_LABELS[h.nouveau_statut] ?? h.nouveau_statut : ''}
                    {typeof h.details?.motif === 'string' && <div style={{ fontSize: 11, color: '#991B1B' }}>{h.details.motif}</div>}
                  </td>
                  <td style={S.td}>{[h.prenom, h.nom].filter(Boolean).join(' ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
