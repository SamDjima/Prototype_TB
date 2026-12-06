import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend,
  type ChartOptions,
} from 'chart.js';
import { Line } from 'react-chartjs-2';
import {
  projetsApi, type ProjetDetail, type MajProjet, type InstantaneProjet, type ActionWorkflow,
} from '../api/projets';
import type { Permission } from '../auth/types';
import { adminApi } from '../api/admin';
import { nnoApi, LIBELLE_STATUT_NNO, COULEUR_STATUT_NNO, STATUTS_OUVERTS, type DemandeNno } from '../api/nno';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../components/toastContexte';
import { WorkflowSteps, StatutBadge } from '../components/WorkflowSteps';
import { ETAPES_PROJET } from '../lib/etapes';
import { Jauge } from '../components/Jauge';
import { tauxDecaissement } from '../lib/format';
import { formatMontant, formatNombre, formatDate, libSemestre } from '../lib/format';
import { DateFin } from '../components/DateFin';
import { EnTetePage } from '../components/EnTetePage';
import { BoutonExporter } from '../components/BoutonExporter';
import { Icone } from '../components/Icones';
import { Pagination } from '../components/Pagination';
import { DepotNnoDirect } from '../components/DepotNnoDirect';
import { usePagination } from '../lib/pagination';
import { C, ui } from '../styles/theme';
import { t } from '../i18n';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend);
const enM = (v: number | string) => Math.round((Number(v) / 1_000_000) * 10) / 10;
const optCourbe: ChartOptions<'line'> = {
  responsive: true, maintainAspectRatio: false,
  plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } } },
  scales: { y: { beginAtZero: true } },
};

// Actions de circuit proposées (confort d'interface : le serveur re-vérifie tout, §6).
interface ActionDispo { action: ActionWorkflow; label: string; couleur: string; }
function actionsDisponibles(p: ProjetDetail, ctx: { estAuteur: boolean; membre: boolean; can: (x: Permission) => boolean }): ActionDispo[] {
  const a: ActionDispo[] = [];
  const rejeter = { action: 'rejeter' as const, label: t('Rejeter'), couleur: '#D92D20' };
  if (p.statut_registre === 'Brouillon' && !p.soumis && ctx.estAuteur && ctx.can('projet:create')) {
    a.push({ action: 'soumettre', label: t('Soumettre'), couleur: '#0E7490' });
  }
  if (p.statut_registre === 'Brouillon' && p.soumis && !ctx.estAuteur && ctx.membre && ctx.can('projet:validate:tech')) {
    a.push({ action: 'valider-tech', label: t('Valider (entité)'), couleur: '#0E7490' }, rejeter);
  }
  if ((p.statut_registre === 'Validé tech.' || p.statut_registre === 'En attente NNO') && ctx.can('projet:validate:nat')) {
    a.push({ action: 'valider-nat', label: t('Valider (DSO)'), couleur: '#6C3483' }, rejeter);
  }
  if (p.statut_registre === 'Validé nat.' && ctx.can('projet:validate:nat')) {
    a.push({ action: 'publier', label: t('Intégrer au registre'), couleur: '#079455' }, rejeter);
  }
  return a;
}

export function FicheProjetPage() {
  const { id } = useParams<{ id: string }>();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const { can, user } = useAuth();
  const toast = useToast();
  const [projet, setProjet] = useState<ProjetDetail | null>(null);
  const [majs, setMajs] = useState<MajProjet[]>([]);
  const pagMajs = usePagination(majs, 4); // historique des mises à jour : 4 lignes par page
  const [instantanes, setInstantanes] = useState<InstantaneProjet[]>([]);
  const [membre, setMembre] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const actionsRef = useRef<HTMLDivElement>(null);

  const [demandesNno, setDemandesNno] = useState<DemandeNno[]>([]);
  const [depotNno, setDepotNno] = useState(false);
  const lecteurNno = can('nno:manage') || can('nno:read');   // booléen stable (can() est recréée à chaque rendu)
  const charger = useCallback(() => {
    if (!id) return;
    projetsApi.fiche(id)
      .then((d) => {
        setProjet(d.projet); setMajs(d.mises_a_jour); setInstantanes(d.instantanes); setMembre(d.membre_entite);
        // Demandes de NNO : entité du projet et DSO / Admin seulement (le serveur filtre).
        if (d.projet.nno_requise && (d.membre_entite || lecteurNno)) {
          nnoApi.liste(d.projet.id).then(setDemandesNno).catch(() => setDemandesNno([]));
        }
      })
      .catch((e) => setErreur(e?.response?.data?.error ?? t('Projet introuvable.')));
  }, [id, lecteurNno]);
  useEffect(() => charger(), [charger]);

  // Le crayon (✏️) ouvre la fiche avec ?action=1 → on défile vers le panneau d'actions.
  useEffect(() => {
    if (projet && params.get('action')) actionsRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [projet, params]);

  const msgErreur = (e: unknown, d: string) => (e as { response?: { data?: { error?: string } } }).response?.data?.error ?? d;

  async function agir(action: ActionWorkflow) {
    if (!id) return;
    let commentaire: string | undefined;
    if (action === 'rejeter') {
      const r = await toast.confirmer({ titre: t('Rejeter le projet'), message: t('Renvoyer « {nom} » à son auteur ?', { nom: projet?.nom }), danger: true, champMotif: true, motifLabel: t('Motif du rejet (obligatoire)'), labelConfirmer: t('Rejeter') });
      if (!r.ok) return;
      commentaire = r.motif;
    }
    setEnCours(true);
    try {
      const r = await projetsApi.transition(id, action, commentaire);
      toast.succes(r.information ?? t('Projet mis à jour.'));
      charger();
    } catch (e) {
      toast.erreur(msgErreur(e, t('Action refusée.')));
    } finally { setEnCours(false); }
  }

  async function supprimerNno() {
    if (!id) return;
    const r = await toast.confirmer({ titre: t('Retirer la NNO'), message: t('Retirer la lettre NNO déposée ?'), danger: true, labelConfirmer: t('Retirer') });
    if (!r.ok) return;
    try { await projetsApi.supprimerNno(id); toast.succes(t('Lettre NNO retirée.')); charger(); }
    catch (e) { toast.erreur(msgErreur(e, t('Échec.'))); }
  }
  async function telechargerNno() {
    if (!id || !projet) return;
    try { await projetsApi.telechargerNno(id, `NNO-${projet.code_projet}.pdf`); }
    catch (e) { toast.erreur(msgErreur(e, t('Téléchargement impossible.'))); }
  }
  async function validerNno(valide: boolean) {
    if (!id) return;
    if (!valide) {
      const r = await toast.confirmer({ titre: t('Invalider la NNO'), message: t('Retirer la validation de la lettre NNO ?'), danger: true, labelConfirmer: t('Invalider') });
      if (!r.ok) return;
    }
    try { await adminApi.validerNno(id, valide); toast.succes(valide ? t('NNO validée.') : t('Validation de la NNO retirée.')); charger(); }
    catch (e) { toast.erreur(msgErreur(e, t('Échec de la validation NNO.'))); }
  }
  async function supprimer() {
    if (!id) return;
    const r = await toast.confirmer({ titre: t('Supprimer le projet'), message: t('Supprimer définitivement « {nom} » ?', { nom: projet?.nom }), danger: true, champMotif: true, labelConfirmer: t('Supprimer') });
    if (!r.ok || !r.motif) return;
    try { await adminApi.supprimerProjet(id, r.motif); toast.succes(t('Projet supprimé.')); nav('/registre'); }
    catch (e) { toast.erreur(msgErreur(e, t('Suppression impossible.'))); }
  }
  // Mise à jour opérationnelle d'une date (hors circuit). Relance en erreur pour que
  // l'éditeur inline reste ouvert si le serveur refuse.
  async function majDate(champ: 'date_debut' | 'date_fin_prevue', valeur: string) {
    if (!id) return;
    try {
      await projetsApi.majDates(id, { [champ]: valeur });
      toast.succes(t('Date mise à jour — journal d’audit enregistré.'));
      charger();
    } catch (e) {
      toast.erreur(msgErreur(e, t('Échec de la mise à jour.')));
      throw e;
    }
  }

  if (erreur) {
    return (
      <div style={S.card}>
        <div style={S.error}><Icone nom="alerte" taille={16} /> {erreur}</div>
        <button style={S.retour} onClick={() => nav('/registre')}><Icone nom="chevronG" taille={14} /> {t('Retour au registre')}</button>
      </div>
    );
  }
  if (!projet) return <div style={{ color: '#667085', padding: '1rem' }}>{t('Chargement de la fiche…')}</div>;

  const estAuteur = projet.cree_par === user?.id;
  const taux = tauxDecaissement(projet.montant_decaisse, projet.montant_approuve);
  const actions = actionsDisponibles(projet, { estAuteur, membre, can });
  const gereNno = can('nno:manage');
  const voitNno = gereNno || can('nno:read') || membre;    // DG en lecture ; Bailleur / Consultation : jamais
  const deposeNno = gereNno;                               // lot C : l'entité passe par une demande de NNO
  const demandeOuverte = demandesNno.find((d) => STATUTS_OUVERTS.includes(d.statut));
  const demandeNnoPossible = membre && can('nno:request') && !projet.nno_validee && !demandeOuverte;
  const peutSuppr = can('projet:delete');
  const peutEditerDates = can('projet:edit:dates') && (membre || can('registre:read:all'));
  const peutMaj = membre && can('suivi:create') && projet.statut_registre === 'Actif';
  // L'auteur corrige son brouillon non soumis (création ou retour après rejet) avant de le soumettre.
  const peutModifierBrouillon = estAuteur && can('projet:create') && projet.statut_registre === 'Brouillon' && !projet.soumis;
  const aDesActions = actions.length > 0 || peutSuppr || peutModifierBrouillon;
  const libelleRegistre = projet.statut_registre === 'Brouillon' && projet.soumis ? t("Soumis à l'entité") : undefined;

  const aCircuit = !!(projet.auteur_nom || projet.valide_entite_nom || projet.valide_nat_nom);
  const aResultats = !!(projet.resultats_attendus || projet.recommandations || projet.sources_biblio);
  const aNno = !!((projet.nno_requise || projet.nno_fournie) && voitNno);  // une lettre déposée reste visible

  return (
    <div className="page">
      <EnTetePage icone="dossier" retour={{ vers: '/registre', libelle: t('Retour au registre') }}
        surtitre={`${projet.code_projet} · ${projet.institution_nom}`} titre={projet.nom}
        actions={(
          <>
            {/* Membre d'entité : export des seuls projets de son entité (pas la lecture sectorielle). */}
            {(can('registre:read:all') || projet.institution_id === user?.institution_id) && (
              <BoutonExporter jeu="projet" classe="" titre={`${t('Fiche projet')} — ${projet.code_projet}`}
                parametres={() => ({ projet_id: projet.id })} />
            )}
            {aDesActions && (
              <button className="ep-principal" onClick={() => actionsRef.current?.scrollIntoView({ behavior: 'smooth' })}>
                <Icone nom="eclair" taille={15} /> {t('Actions disponibles')}
              </button>
            )}
          </>
        )}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <StatutBadge statut={libelleRegistre ? 'soumis_entite' : projet.statut_registre} libelle={libelleRegistre} />
            {projet.statut_registre === 'Actif' && projet.etat_suivi && <StatutBadge statut={projet.etat_suivi} />}
            <span style={S.chip}>{t(projet.statut_projet)}</span>
            <span style={S.chip}>{projet.secteur_nom}</span>
            {projet.est_national
              ? <span style={S.chip}>{t('National')}</span>
              : (projet.localisations?.provinces ?? []).map((x) => (
                <span key={x.localisation_id} style={S.chip}>
                  {x.province}{(projet.localisations?.provinces.length ?? 0) > 1 ? ` · ${Number(x.part_pct)} %` : ''}
                </span>
              ))}
            <span style={S.chip}>{projet.pipeline === 'actif_finance' ? t('Actif (financé)') : t('Amont (non financé)')}</span>
            {projet.est_gcf && <span style={{ ...S.chip, background: '#EDE5FE', color: '#5B21B6', borderColor: '#EDE5FE' }}>GCF</span>}
            {projet.est_redd && <span style={{ ...S.chip, background: '#D1FAE5', color: '#065F46', borderColor: '#D1FAE5' }}>REDD+</span>}
            {projet.nno_requise && (
              <span style={{ ...S.chip, background: '#FEF0C7', color: '#93370D', borderColor: '#FEF0C7', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                title={projet.nno_fournie ? t('Lettre de non-objection fournie') : t('Lettre de non-objection attendue')}>
                <Icone nom="nno" taille={13} /> NNO {projet.nno_validee ? t('validée') : projet.nno_fournie ? t('fournie — à vérifier') : 'attendue'}
              </span>
            )}
          </div>
          <div style={{ minWidth: 220 }}>
            <div style={{ fontSize: 11, color: 'rgba(255,255,255,.65)', marginBottom: 6, fontWeight: 600 }}>{t('Circuit de déclaration')}</div>
            <WorkflowSteps statut={projet.statut_registre} etapes={ETAPES_PROJET} />
            {projet.sans_validation_entite && <div style={{ fontSize: 11, color: '#FDE68A', marginTop: 4 }}>{t('Sans validation entité')}</div>}
          </div>
        </div>
      </EnTetePage>

      {projet.statut_registre === 'Brouillon' && projet.motif_rejet && (
        <div style={S.error}>{t('Rejeté')}{projet.rejete_nom ? ` par ${projet.rejete_nom}` : ''} — {projet.motif_rejet}</div>
      )}
      {projet.description && <div style={S.desc}>{projet.description}</div>}

      <div style={S.cols}>
        <div style={S.card}>
          <div style={S.titre}>{t('Identification')}</div>
          <Ligne k={t('Code projet')} v={projet.code_projet} />
          <Ligne k={(projet.financements?.length ?? 0) > 1 ? t('Bailleur principal') : t('Bailleur')} v={projet.bailleur_nom ?? '—'} />
          <Ligne k={t('Entité déclarante')} v={projet.institution_nom} />
          <Ligne k={t('Bénéficiaire')} v={projet.beneficiaire ?? '—'} />
          <Ligne k={t("Type d'action")} v={projet.type_action ? t(projet.type_action) : '—'} />
          <Ligne k={t('Programme')} v={projet.programme ?? '—'} />
          <Ligne k={t("Partenaire d'exécution")} v={projet.partenaire_execution ?? '—'} />
          <Ligne k={t('Code partenaire')} v={projet.code_partenaire ?? '—'} />
          <DateEditable
            label={t('Date de début')}
            value={projet.date_debut}
            max={projet.date_fin_prevue ?? undefined}
            editable={peutEditerDates}
            onSave={(v) => majDate('date_debut', v)}
            render={() => <span style={{ fontWeight: 500, color: '#101828' }}>{formatDate(projet.date_debut)}</span>}
          />
          <DateEditable
            label={t('Date de fin prévisionnelle')}
            value={projet.date_fin_prevue}
            min={projet.date_debut ?? undefined}
            editable={peutEditerDates}
            onSave={(v) => majDate('date_fin_prevue', v)}
            render={() => <DateFin date={projet.date_fin_prevue} statutProjet={projet.statut_projet} prolonge={projet.prolonge} />}
          />
          {/* Déclarant : auteur de la déclaration (masqué pour Bailleur / Consultation, comme le circuit). */}
          {projet.auteur_nom && (
            <>
              <div style={{ ...S.titre, marginTop: 16 }}>{t('Déclarant')}</div>
              <Ligne k={t('Nom')} v={projet.auteur_nom} />
              {projet.auteur_fonction && <Ligne k={t('Fonction')} v={projet.auteur_fonction} />}
              <Ligne k={t('Contact')} v={projet.auteur_tel ?? '—'} />
              <Ligne k={t('Email')} v={projet.auteur_email ?? '—'} />
            </>
          )}
        </div>

        <div style={S.card}>
          <div style={S.titre}>{t('Financement (USD) et résultats')}</div>
          <Ligne k={t('Engagé')} v={formatMontant(projet.montant_engage)} />
          <Ligne k={t('Approuvé')} v={formatMontant(projet.montant_approuve)} />
          <Ligne k={t('Décaissé (cumul)')} v={formatMontant(projet.montant_decaisse)} />
          <div style={{ margin: '8px 0' }}><Jauge pct={taux} large /></div>
          {(projet.financements?.length ?? 0) > 1 && (
            <table style={{ ...ui.table, fontSize: 11.5, margin: '4px 0 10px' }}>
              <caption style={{ textAlign: 'left', fontSize: 11, color: '#64748B', marginBottom: 4 }}>
                {t('Cofinancement — part de chaque bailleur (le total du projet est leur somme)')}
              </caption>
              <thead>
                <tr>{[t('Bailleur'), t('Engagé'), t('Approuvé'), t('Décaissé')].map((h) => (
                  <th key={h} style={{ ...ui.th, padding: '6px 8px' }}>{h}</th>
                ))}</tr>
              </thead>
              <tbody>
                {projet.financements.map((l) => (
                  <tr key={l.bailleur_id}>
                    <td style={{ padding: '6px 8px', borderBottom: '1px solid #F0F3F2' }} title={l.bailleur_nom}>{l.bailleur_code}{l.principal ? ` (${t('principal')})` : ''}</td>
                    <td style={{ padding: '6px 8px', borderBottom: '1px solid #F0F3F2' }}>{formatMontant(l.montant_engage, true)}</td>
                    <td style={{ padding: '6px 8px', borderBottom: '1px solid #F0F3F2' }}>{formatMontant(l.montant_approuve, true)}</td>
                    <td style={{ padding: '6px 8px', borderBottom: '1px solid #F0F3F2' }}>{formatMontant(l.montant_decaisse, true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <Ligne k={t('Avancement')} v={`${Number(projet.avancement_pct ?? 0)} %`} />
          <Ligne k={t('CO₂ évité (tCO₂e)')} v={formatNombre(projet.co2_evite_tco2 ?? 0)} />
          <Ligne k={t('Superficie (ha)')} v={formatNombre(projet.superficie_ha ?? 0)} />
          <Ligne k={t('Bénéficiaires directs')} v={t('{total} (dont {femmes} femmes)', { total: formatNombre(projet.beneficiaires_directs ?? 0), femmes: formatNombre(projet.beneficiaires_femmes ?? 0) })} />
          <div style={S.titre}>{t('Référent projet')}</div>
          <Ligne k={t('Nom')} v={projet.referent_nom ?? '—'} />
          <Ligne k={t('Contact')} v={projet.referent_tel ?? '—'} />
          <Ligne k={t('Email')} v={projet.referent_email ?? '—'} />
        </div>
      </div>

      {/* NNO et Actions disponibles côte à côte (une colonne si un seul bloc, ou sur écran étroit) */}
      {(aNno || aDesActions) && (
        <div style={aNno && aDesActions ? S.cols2 : undefined}>
        {aNno && (
          <div style={{ ...S.card, height: '100%' }}>
            <div style={S.titre}>{t('Lettre de non-objection (NNO)')}</div>
            <Ligne k={t('Statut')} v={projet.nno_validee ? t('Accordée') : projet.nno_fournie ? t('Lettre déposée — à valider par le DSO') : demandeOuverte ? t('Demande {numero} : {statut}', { numero: demandeOuverte.numero, statut: LIBELLE_STATUT_NNO[demandeOuverte.statut].toLowerCase() }) : t('Aucune demande en cours')} />
            {projet.nno_fournie && projet.nno_origine && (
              <Ligne k={t('Origine')} v={
                projet.nno_origine === 'circuit' ? t('Circuit de demande — lettre signée par le DG')
                  : projet.nno_origine === 'anterieure' ? t('Lettre antérieure à la plateforme (dépôt direct du DSO)')
                  : t('Reprise de la NNO du projet {code} (même périmètre)', { code: projet.nno_source_code ?? '—' })
              } />
            )}
            {projet.nno_fournie && projet.date_nno && <Ligne k={t('Date de la lettre')} v={formatDate(projet.date_nno)} />}
            {projet.nno_reference && <Ligne k={t('Référence')} v={projet.nno_reference} />}
            {demandesNno.length > 0 && (
              <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
                {demandesNno.map((d) => (
                  <div key={d.id} style={{ fontSize: 12, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <a href={`/nno/${d.id}`} onClick={(e) => { e.preventDefault(); nav(`/nno/${d.id}`); }} style={{ color: '#0E7490', fontWeight: 600 }}>{d.numero}</a>
                    <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: COULEUR_STATUT_NNO[d.statut].bg, color: COULEUR_STATUT_NNO[d.statut].fg }}>
                      {LIBELLE_STATUT_NNO[d.statut]}
                    </span>
                    <span style={{ color: '#64748B' }}>{t('déposée le')} {formatDate(d.soumise_le)}{d.en_retard ? t(' · en retard') : ''}</span>
                  </div>
                ))}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
              {demandeNnoPossible && (
                <button style={{ ...S.actionBtn, background: '#079455' }} onClick={() => nav(`/nno/nouvelle?projet=${projet.id}`)}>{t('Demander la NNO')}</button>
              )}
              {projet.nno_fournie && <button style={{ ...S.actionBtn, background: '#0E7490' }} onClick={telechargerNno}>{t('Télécharger la lettre (PDF)')}</button>}
              {deposeNno && !demandeOuverte && !depotNno && (
                <button style={{ ...S.actionBtn, background: '#475467' }} onClick={() => setDepotNno(true)}>
                  {projet.nno_fournie ? t('Remplacer la lettre (NNO déjà obtenue)') : t('Dépôt direct (NNO déjà obtenue)')}
                </button>
              )}
              {deposeNno && projet.nno_fournie && !projet.nno_validee && (
                <button style={{ ...S.actionBtn, background: '#D92D20' }} onClick={supprimerNno}>{t('Retirer')}</button>
              )}
              {gereNno && projet.nno_fournie && (
                <button style={{ ...S.actionBtn, background: projet.nno_validee ? '#D92D20' : '#079455' }} onClick={() => validerNno(!projet.nno_validee)}>
                  {projet.nno_validee ? t('Invalider la NNO') : t('Valider la NNO')}
                </button>
              )}
            </div>
            {deposeNno && depotNno && !demandeOuverte && (
              <DepotNnoDirect projetId={projet.id} remplacement={projet.nno_fournie}
                onFini={() => { setDepotNno(false); charger(); }} onAnnuler={() => setDepotNno(false)} />
            )}
          </div>
        )}
        {/* Panneau d'actions contextuel — selon profil et statut */}
        {aDesActions && (
          <div style={{ ...S.card, height: '100%', borderColor: '#B9E6F2', background: 'linear-gradient(180deg, #F0FBFD, #FFFFFF)' }} ref={actionsRef}>
            <div style={S.titre}>{t('Actions disponibles')}</div>
            {projet.statut_registre === 'En attente NNO' && !projet.nno_validee && (
              <div style={{ fontSize: 12, color: '#9A3412', marginBottom: 8 }}>
                {t('La validation nationale exige une NNO fournie et validée.')}
              </div>
            )}
            {peutModifierBrouillon && projet.motif_rejet && (
              <div style={{ fontSize: 12, color: '#B42318', marginBottom: 8 }}>
                {t('Corrigez le projet selon le motif de rejet, puis soumettez-le à nouveau.')}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              {peutModifierBrouillon && (
                <button style={{ ...S.actionBtn, background: '#0A2A2F' }} onClick={() => nav(`/declarer?projet=${projet.id}`)}>
                  <Icone nom="crayon" taille={14} /> {t('Modifier le projet')}
                </button>
              )}
              {actions.map((act) => (
                <button key={`${act.action}-${act.label}`} disabled={enCours} onClick={() => agir(act.action)} style={{ ...S.actionBtn, background: act.couleur }}>
                  {act.label}
                </button>
              ))}
              {peutSuppr && <button style={{ ...S.actionBtn, background: '#D92D20' }} onClick={supprimer}>{t('Supprimer')}</button>}
            </div>
          </div>
        )}
        </div>
      )}

      {instantanes.length > 1 && (
        <div style={S.card}>
          <div style={S.titre}>{t('Évolution aux arrêtés semestriels (M$)')}</div>
          <div style={{ height: 240 }}>
            <Line
              data={{
                labels: [...instantanes].reverse().map((s) => libSemestre(s.semestre, s.annee)),
                datasets: [
                  { label: t('Approuvé'), data: [...instantanes].reverse().map((s) => enM(s.montant_approuve)), borderColor: '#0E7490', backgroundColor: '#0E7490', tension: 0.35, borderWidth: 3, pointRadius: 4 },
                  { label: t('Décaissé (cumul)'), data: [...instantanes].reverse().map((s) => enM(s.montant_decaisse)), borderColor: '#34D399', backgroundColor: '#34D399', tension: 0.35, borderWidth: 3, pointRadius: 4 },
                ],
              }}
              options={optCourbe}
            />
          </div>
        </div>
      )}

      <div style={S.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={S.titre}>{t('Mises à jour ·')} {majs.length}</div>
          {peutMaj && (
            <button style={{ ...S.actionBtn, background: '#0E7490' }} onClick={() => nav(`/suivi?nouvelle&projet=${projet.id}`)}>
              <Icone nom="plus" taille={14} /> {t('Mettre à jour')}
            </button>
          )}
        </div>
        <table style={S.table}>
          <thead><tr>{[t("Date d'effet"), t('Semestre'), t('Type'), t('Statut'), t('Auteur'), t('Avancement')].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
          <tbody>
            {pagMajs.visibles.map((m) => (
              <tr key={m.id} style={{ cursor: 'pointer' }} onClick={() => nav(`/suivi/${m.id}`)}>
                <td style={S.td}>{formatDate(m.date_effet)}</td>
                <td style={S.td}>{libSemestre(m.semestre, m.annee)}</td>
                <td style={S.td}>{m.type === 'soumise' ? t('Soumise à validation') : t('Libre')}</td>
                <td style={S.td}><StatutBadge statut={m.statut} /></td>
                <td style={S.td}>{m.auteur_nom ?? '—'}</td>
                <td style={{ ...S.td, maxWidth: 280, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{m.narration_avancement ?? '—'}</td>
              </tr>
            ))}
            {majs.length === 0 && <tr><td style={S.td} colSpan={6}>{t('Aucune mise à jour pour ce projet.')}</td></tr>}
          </tbody>
        </table>
        <Pagination etat={pagMajs} libelle={t('mise(s) à jour')} />
      </div>

      {instantanes.length > 0 && (
        <div style={S.card}>
          <div style={S.titre}>{t('Arrêtés semestriels (valeurs figées)')}</div>
          <table style={S.table}>
            <thead><tr>{[t('Semestre'), t('État'), t('MAJ validées'), t('Approuvé'), t('Décaissé'), t('Avanc.'), 'CO₂ (t)', t('Bénéf.')].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
            <tbody>
              {instantanes.map((s) => (
                <tr key={`${s.annee}-${s.semestre}`}>
                  <td style={S.td}>{libSemestre(s.semestre, s.annee)}{s.corrige ? ' *' : ''}</td>
                  <td style={S.td}><StatutBadge statut={s.etat} /></td>
                  <td style={S.td}>{s.nb_maj_validees}</td>
                  <td style={S.td}>{formatMontant(s.montant_approuve, true)}</td>
                  <td style={S.td}>{formatMontant(s.montant_decaisse, true)}</td>
                  <td style={S.td}>{Number(s.avancement_pct)} %</td>
                  <td style={S.td}>{formatNombre(s.co2_evite_tco2)}</td>
                  <td style={S.td}>{formatNombre(s.beneficiaires_directs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {instantanes.some((s) => s.corrige) && <div style={{ fontSize: 10, color: '#667085', marginTop: 6 }}>{t("* Instantané corrigé par l'Administrateur (motif au journal d'audit).")}</div>}
        </div>
      )}

      {/* Circuit et Résultats & Documentation côte à côte (une colonne si un seul bloc, ou sur écran étroit) */}
      {(aCircuit || aResultats) && (
        <div style={aCircuit && aResultats ? S.cols : undefined}>
        {aCircuit && (
          <div style={{ ...S.card, height: '100%' }}>
            <div style={S.titre}>{t('Circuit')}</div>
            <Ligne k={t('Déclaré par')} v={projet.auteur_nom ?? '—'} />
            {projet.validateur_designe_nom && <Ligne k={t('Validateur désigné')} v={projet.validateur_designe_nom} />}
            <Ligne k={t('Validation entité')} v={projet.valide_entite_nom ?? (projet.sans_validation_entite ? t('Sans objet') : '—')} />
            <Ligne k={t('Validation DSO')} v={projet.valide_nat_nom ?? '—'} />
            <Ligne k={t('Intégration au registre')} v={formatDate(projet.date_publication ?? null)} />
          </div>
        )}
        {/* Résultats & Documentation — masqué si les trois champs sont vides */}
        {aResultats && (
          <div style={{ ...S.card, height: '100%' }}>
            <div style={S.titre}>{t('Résultats & Documentation')}</div>
            {projet.resultats_attendus && <BlocTexte k={t('Résultats attendus')} v={projet.resultats_attendus} />}
            {projet.recommandations && <BlocTexte k={t('Recommandations')} v={projet.recommandations} />}
            {projet.sources_biblio && <BlocTexte k={t('Sources / Bibliographie')} v={projet.sources_biblio} />}
          </div>
        )}
        </div>
      )}

    </div>
  );
}

function Ligne({ k, v }: { k: string; v: string }) {
  return (
    <div style={S.ligne}>
      <span style={{ color: '#667085' }}>{k}</span>
      <span style={{ fontWeight: 500, color: '#101828', textAlign: 'right' }}>{v}</span>
    </div>
  );
}

// Ligne avec édition inline d'une date (BLOC 4) : ✏️ → date picker + ✅ Confirmer / ✗ Annuler.
function DateEditable({
  label, value, min, max, editable, onSave, render,
}: {
  label: string;
  value: string | null;
  min?: string;
  max?: string;
  editable: boolean;
  onSave: (v: string) => Promise<void>;
  render: () => React.ReactNode;
}) {
  const [edit, setEdit] = useState(false);
  const [val, setVal] = useState(value ?? '');
  const [busy, setBusy] = useState(false);

  if (!edit) {
    return (
      <div style={S.ligne}>
        <span style={{ color: '#667085' }}>{label}</span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          {render()}
          {editable && (
            <button title={t('Modifier la date')} aria-label={`Modifier : ${label}`} onClick={() => { setVal(value ?? ''); setEdit(true); }} style={S.editBtn}><Icone nom="crayon" taille={13} /></button>
          )}
        </span>
      </div>
    );
  }
  return (
    <div style={S.ligne}>
      <span style={{ color: '#667085' }}>{label}</span>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <input type="date" value={val} min={min} max={max} onChange={(e) => setVal(e.target.value)} style={S.dateInput} />
        <button
          disabled={busy || !val}
          title={t('Confirmer')}
          onClick={async () => { setBusy(true); try { await onSave(val); setEdit(false); } catch { /* garde l'éditeur ouvert */ } finally { setBusy(false); } }}
          aria-label={t('Confirmer')}
          style={{ ...S.iconBtn, color: '#067647', background: '#DCFAE6' }}
        ><Icone nom="coche" taille={15} /></button>
        <button disabled={busy} title={t('Annuler')} aria-label={t('Annuler')} onClick={() => { setVal(value ?? ''); setEdit(false); }} style={{ ...S.iconBtn, color: '#B42318', background: '#FEF3F2' }}><Icone nom="croix" taille={14} /></button>
      </span>
    </div>
  );
}

function BlocTexte({ k, v }: { k: string; v: string }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ fontSize: 11, color: '#667085', fontWeight: 600, marginBottom: 3 }}>{k}</div>
      <div style={{ fontSize: 13, color: '#344054', lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{v}</div>
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  retour: { ...ui.lien, display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 12 },
  chip: { fontSize: 11.5, padding: '3px 10px', borderRadius: 999, fontWeight: 600, background: 'rgba(255,255,255,.12)', color: '#fff', border: '1px solid rgba(255,255,255,.2)' },
  desc: { ...ui.carte, padding: '14px 20px', fontSize: 13.5, color: C.texte, lineHeight: 1.65 },
  cols: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 18 },
  // Deux colonnes strictes (NNO | Actions), repli sur une colonne sous 760 px via auto-fit.
  cols2: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 380px), 1fr))', gap: 18, alignItems: 'stretch' },
  card: ui.carte,
  titre: { ...ui.carteTitre, margin: '4px 0 10px', paddingBottom: 8, borderBottom: `1px solid ${C.ligne}` },
  ligne: { display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 12.5, padding: '8px 0', borderBottom: `1px solid ${C.ligne}` },
  table: ui.table,
  th: ui.th,
  td: ui.td,
  miniBadge: { ...ui.pastille, background: '#F2F4F7', color: '#475467' },
  actionBtn: { ...ui.btnPrimaire, border: 'none' },
  error: { ...ui.erreur, marginBottom: 0 },
  editBtn: { width: 26, height: 26, display: 'inline-grid', placeItems: 'center', background: '#ECFDFF', border: '1px solid #B9E6F2', borderRadius: 8, color: C.sarcelle, cursor: 'pointer', padding: 0 },
  iconBtn: { width: 28, height: 28, display: 'inline-grid', placeItems: 'center', border: 'none', borderRadius: 8, cursor: 'pointer', padding: 0 },
  dateInput: { ...ui.input, width: 'auto', padding: '5px 10px', fontSize: 12.5 },
};
