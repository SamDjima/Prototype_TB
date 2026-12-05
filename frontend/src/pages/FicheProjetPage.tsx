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
import { useToast } from '../components/Toast';
import { WorkflowSteps, StatutBadge, ETAPES_PROJET } from '../components/WorkflowSteps';
import { Jauge, tauxDecaissement } from '../components/Jauge';
import { formatMontant, formatNombre, formatDate } from '../lib/format';
import { DateFin } from '../components/DateFin';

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
  const rejeter = { action: 'rejeter' as const, label: 'Rejeter', couleur: '#922B21' };
  if (p.statut_registre === 'Brouillon' && !p.soumis && ctx.estAuteur && ctx.can('projet:create')) {
    a.push({ action: 'soumettre', label: 'Soumettre', couleur: '#1A5276' });
  }
  if (p.statut_registre === 'Brouillon' && p.soumis && !ctx.estAuteur && ctx.membre && ctx.can('projet:validate:tech')) {
    a.push({ action: 'valider-tech', label: 'Valider (entité)', couleur: '#1A5276' }, rejeter);
  }
  if ((p.statut_registre === 'Validé tech.' || p.statut_registre === 'En attente NNO') && ctx.can('projet:validate:nat')) {
    a.push({ action: 'valider-nat', label: 'Valider (DSO)', couleur: '#6C3483' }, rejeter);
  }
  if (p.statut_registre === 'Validé nat.' && ctx.can('projet:validate:nat')) {
    a.push({ action: 'publier', label: 'Intégrer au registre', couleur: '#1E8449' }, rejeter);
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
  const [instantanes, setInstantanes] = useState<InstantaneProjet[]>([]);
  const [membre, setMembre] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const actionsRef = useRef<HTMLDivElement>(null);

  const [demandesNno, setDemandesNno] = useState<DemandeNno[]>([]);
  const lecteurNno = can('nno:manage');   // booléen stable (can() est recréée à chaque rendu)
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
      .catch((e) => setErreur(e?.response?.data?.error ?? 'Projet introuvable.'));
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
      const r = await toast.confirmer({ titre: 'Rejeter le projet', message: `Renvoyer « ${projet?.nom} » à son auteur ?`, danger: true, champMotif: true, motifLabel: 'Motif du rejet (obligatoire)', labelConfirmer: 'Rejeter' });
      if (!r.ok) return;
      commentaire = r.motif;
    }
    setEnCours(true);
    try {
      const r = await projetsApi.transition(id, action, commentaire);
      toast.succes(r.information ?? 'Projet mis à jour.');
      charger();
    } catch (e) {
      toast.erreur(msgErreur(e, 'Action refusée.'));
    } finally { setEnCours(false); }
  }
  async function uploadNno(file?: File | null) {
    if (!file || !id) return;
    try { await projetsApi.deposerNno(id, file); toast.succes('Lettre NNO déposée.'); charger(); }
    catch (e) { toast.erreur(msgErreur(e, 'Échec du dépôt de la NNO.')); }
  }
  async function supprimerNno() {
    if (!id) return;
    const r = await toast.confirmer({ titre: 'Retirer la NNO', message: 'Retirer la lettre NNO déposée ?', danger: true, labelConfirmer: 'Retirer' });
    if (!r.ok) return;
    try { await projetsApi.supprimerNno(id); toast.succes('Lettre NNO retirée.'); charger(); }
    catch (e) { toast.erreur(msgErreur(e, 'Échec.')); }
  }
  async function telechargerNno() {
    if (!id || !projet) return;
    try { await projetsApi.telechargerNno(id, `NNO-${projet.code_projet}.pdf`); }
    catch (e) { toast.erreur(msgErreur(e, 'Téléchargement impossible.')); }
  }
  async function validerNno(valide: boolean) {
    if (!id) return;
    if (!valide) {
      const r = await toast.confirmer({ titre: 'Invalider la NNO', message: 'Retirer la validation de la lettre NNO ?', danger: true, labelConfirmer: 'Invalider' });
      if (!r.ok) return;
    }
    try { await adminApi.validerNno(id, valide); toast.succes(valide ? 'NNO validée.' : 'Validation de la NNO retirée.'); charger(); }
    catch (e) { toast.erreur(msgErreur(e, 'Échec de la validation NNO.')); }
  }
  async function supprimer() {
    if (!id) return;
    const r = await toast.confirmer({ titre: 'Supprimer le projet', message: `Supprimer définitivement « ${projet?.nom} » ?`, danger: true, champMotif: true, labelConfirmer: 'Supprimer' });
    if (!r.ok || !r.motif) return;
    try { await adminApi.supprimerProjet(id, r.motif); toast.succes('Projet supprimé.'); nav('/registre'); }
    catch (e) { toast.erreur(msgErreur(e, 'Suppression impossible.')); }
  }
  // Mise à jour opérationnelle d'une date (hors circuit). Relance en erreur pour que
  // l'éditeur inline reste ouvert si le serveur refuse.
  async function majDate(champ: 'date_debut' | 'date_fin_prevue', valeur: string) {
    if (!id) return;
    try {
      await projetsApi.majDates(id, { [champ]: valeur });
      toast.succes('Date mise à jour — journal d’audit enregistré.');
      charger();
    } catch (e) {
      toast.erreur(msgErreur(e, 'Échec de la mise à jour.'));
      throw e;
    }
  }

  if (erreur) {
    return (
      <div style={S.card}>
        <div style={S.error}>{erreur}</div>
        <button style={S.retour} onClick={() => nav('/registre')}>← Retour au registre</button>
      </div>
    );
  }
  if (!projet) return <div style={{ color: '#888', padding: '1rem' }}>Chargement de la fiche…</div>;

  const estAuteur = projet.cree_par === user?.id;
  const taux = tauxDecaissement(projet.montant_decaisse, projet.montant_approuve);
  const actions = actionsDisponibles(projet, { estAuteur, membre, can });
  const gereNno = can('nno:manage');
  const voitNno = gereNno || membre;                       // Bailleur / Consultation : jamais
  const deposeNno = gereNno;                               // lot C : l'entité passe par une demande de NNO
  const demandeOuverte = demandesNno.find((d) => STATUTS_OUVERTS.includes(d.statut));
  const demandeNnoPossible = membre && can('nno:request') && !projet.nno_validee && !demandeOuverte;
  const peutSuppr = can('projet:delete');
  const peutEditerDates = can('projet:edit:dates') && (membre || can('registre:read:all'));
  const peutMaj = membre && can('suivi:create') && projet.statut_registre === 'Actif';
  const aDesActions = actions.length > 0 || peutSuppr;
  const libelleRegistre = projet.statut_registre === 'Brouillon' && projet.soumis ? "Soumis à l'entité" : undefined;

  return (
    <>
      <button style={S.retour} onClick={() => nav('/registre')}>← Retour au registre</button>

      <div style={S.entete}>
        <div>
          <div style={{ fontSize: 11, color: '#888' }}>{projet.code_projet} · {projet.institution_nom}</div>
          <h2 style={{ margin: '2px 0', fontSize: 18, color: '#1A5276' }}>{projet.nom}</h2>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
            <StatutBadge statut={libelleRegistre ? 'soumis_entite' : projet.statut_registre} libelle={libelleRegistre} />
            {projet.statut_registre === 'Actif' && projet.etat_suivi && <StatutBadge statut={projet.etat_suivi} />}
            <span style={S.chip}>{projet.statut_projet}</span>
            <span style={S.chip}>{projet.secteur_nom}</span>
            {projet.est_national
              ? <span style={S.chip}>National</span>
              : (projet.localisations?.provinces ?? []).map((x) => (
                <span key={x.localisation_id} style={S.chip}>
                  {x.province}{(projet.localisations?.provinces.length ?? 0) > 1 ? ` · ${Number(x.part_pct)} %` : ''}
                </span>
              ))}
            <span style={S.chip}>{projet.pipeline === 'actif_finance' ? 'Actif (financé)' : 'Amont (non financé)'}</span>
            {projet.est_fvc && <span style={{ ...S.chip, background: '#F4ECF7', color: '#6C3483' }}>GCF</span>}
            {projet.est_redd && <span style={{ ...S.chip, background: '#FDEDEC', color: '#922B21' }}>REDD+</span>}
            {projet.nno_requise && (
              <span style={{ ...S.chip, background: '#FDEBD0', color: '#B9770E' }}
                title={projet.nno_fournie ? 'Lettre de non-objection fournie' : 'Lettre de non-objection attendue'}>
                📄 NNO {projet.nno_validee ? '✓ validée' : projet.nno_fournie ? 'fournie — à vérifier' : 'attendue'}
              </span>
            )}
          </div>
        </div>
        <div style={{ minWidth: 220 }}>
          <div style={{ fontSize: 11, color: '#888', marginBottom: 4 }}>Circuit de déclaration</div>
          <WorkflowSteps statut={projet.statut_registre} etapes={ETAPES_PROJET} />
          {projet.sans_validation_entite && <div style={{ fontSize: 10, color: '#92400E', marginTop: 4 }}>Sans validation entité</div>}
        </div>
      </div>

      {projet.statut_registre === 'Brouillon' && projet.motif_rejet && (
        <div style={S.error}>Rejeté{projet.rejete_nom ? ` par ${projet.rejete_nom}` : ''} — {projet.motif_rejet}</div>
      )}
      {projet.description && <div style={S.desc}>{projet.description}</div>}

      <div style={S.cols}>
        <div style={S.card}>
          <div style={S.titre}>Identification</div>
          <Ligne k="Code projet" v={projet.code_projet} />
          <Ligne k={(projet.financements?.length ?? 0) > 1 ? 'Bailleur principal' : 'Bailleur'} v={projet.bailleur_nom ?? '—'} />
          <Ligne k="Entité déclarante" v={projet.institution_nom} />
          <Ligne k="Bénéficiaire" v={projet.beneficiaire ?? '—'} />
          <Ligne k="Type d'action" v={projet.type_action ?? '—'} />
          <Ligne k="Programme" v={projet.programme ?? '—'} />
          <Ligne k="Partenaire d'exécution" v={projet.partenaire_execution ?? '—'} />
          <Ligne k="Code partenaire" v={projet.code_partenaire ?? '—'} />
          <DateEditable
            label="Date de début"
            value={projet.date_debut}
            max={projet.date_fin_prevue ?? undefined}
            editable={peutEditerDates}
            onSave={(v) => majDate('date_debut', v)}
            render={() => <span style={{ fontWeight: 500, color: '#333' }}>{formatDate(projet.date_debut)}</span>}
          />
          <DateEditable
            label="Date de fin prévisionnelle"
            value={projet.date_fin_prevue}
            min={projet.date_debut ?? undefined}
            editable={peutEditerDates}
            onSave={(v) => majDate('date_fin_prevue', v)}
            render={() => <DateFin date={projet.date_fin_prevue} statutProjet={projet.statut_projet} prolonge={projet.prolonge} />}
          />
        </div>

        <div style={S.card}>
          <div style={S.titre}>Financement (USD) et résultats</div>
          <Ligne k="Engagé" v={formatMontant(projet.montant_engage)} />
          <Ligne k="Approuvé" v={formatMontant(projet.montant_approuve)} />
          <Ligne k="Décaissé (cumul)" v={formatMontant(projet.montant_decaisse)} />
          <div style={{ margin: '8px 0' }}><Jauge pct={taux} large /></div>
          {(projet.financements?.length ?? 0) > 1 && (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11, margin: '4px 0 10px' }}>
              <caption style={{ textAlign: 'left', fontSize: 11, color: '#64748B', marginBottom: 4 }}>
                Cofinancement — part de chaque bailleur (le total du projet est leur somme)
              </caption>
              <thead>
                <tr>{['Bailleur', 'Engagé', 'Approuvé', 'Décaissé'].map((h) => (
                  <th key={h} style={{ textAlign: 'left', padding: '3px 4px', color: '#475569', borderBottom: '1px solid #E2E8F0' }}>{h}</th>
                ))}</tr>
              </thead>
              <tbody>
                {projet.financements.map((l) => (
                  <tr key={l.bailleur_id}>
                    <td style={{ padding: '3px 4px' }} title={l.bailleur_nom}>{l.bailleur_code}{l.principal ? ' (principal)' : ''}</td>
                    <td style={{ padding: '3px 4px' }}>{formatMontant(l.montant_engage, true)}</td>
                    <td style={{ padding: '3px 4px' }}>{formatMontant(l.montant_approuve, true)}</td>
                    <td style={{ padding: '3px 4px' }}>{formatMontant(l.montant_decaisse, true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <Ligne k="Avancement" v={`${Number(projet.avancement_pct ?? 0)} %`} />
          <Ligne k="CO₂ évité (tCO₂e)" v={formatNombre(projet.co2_evite_tco2 ?? 0)} />
          <Ligne k="Superficie (ha)" v={formatNombre(projet.superficie_ha ?? 0)} />
          <Ligne k="Bénéficiaires directs" v={`${formatNombre(projet.beneficiaires_directs ?? 0)} (dont ${formatNombre(projet.beneficiaires_femmes ?? 0)} femmes)`} />
          <div style={S.titre}>Référent projet</div>
          <Ligne k="Nom" v={projet.referent_nom ?? '—'} />
          <Ligne k="Contact" v={projet.referent_tel ?? '—'} />
          <Ligne k="Email" v={projet.referent_email ?? '—'} />
        </div>
      </div>

      {(projet.auteur_nom || projet.valide_entite_nom || projet.valide_nat_nom) && (
        <div style={S.card}>
          <div style={S.titre}>Circuit</div>
          <Ligne k="Déclaré par" v={projet.auteur_nom ?? '—'} />
          {projet.validateur_designe_nom && <Ligne k="Validateur désigné" v={projet.validateur_designe_nom} />}
          <Ligne k="Validation entité" v={projet.valide_entite_nom ?? (projet.sans_validation_entite ? 'Sans objet' : '—')} />
          <Ligne k="Validation DSO" v={projet.valide_nat_nom ?? '—'} />
          <Ligne k="Intégration au registre" v={formatDate(projet.date_publication ?? null)} />
        </div>
      )}

      {projet.nno_requise && voitNno && (
        <div style={S.card}>
          <div style={S.titre}>Lettre de non-objection (NNO)</div>
          <Ligne k="Statut" v={projet.nno_validee ? 'Accordée — lettre signée du DSO' : demandeOuverte ? `Demande ${demandeOuverte.numero} : ${LIBELLE_STATUT_NNO[demandeOuverte.statut].toLowerCase()}` : 'Aucune demande en cours'} />
          {demandesNno.length > 0 && (
            <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
              {demandesNno.map((d) => (
                <div key={d.id} style={{ fontSize: 12, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <a href={`/nno/${d.id}`} onClick={(e) => { e.preventDefault(); nav(`/nno/${d.id}`); }} style={{ color: '#1A5276', fontWeight: 600 }}>{d.numero}</a>
                  <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: COULEUR_STATUT_NNO[d.statut].bg, color: COULEUR_STATUT_NNO[d.statut].fg }}>
                    {LIBELLE_STATUT_NNO[d.statut]}
                  </span>
                  <span style={{ color: '#64748B' }}>déposée le {formatDate(d.soumise_le)}{d.en_retard ? ' · en retard' : ''}</span>
                </div>
              ))}
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
            {demandeNnoPossible && (
              <button style={{ ...S.actionBtn, background: '#1E8449' }} onClick={() => nav(`/nno/nouvelle?projet=${projet.id}`)}>Demander la NNO</button>
            )}
            {projet.nno_fournie && <button style={{ ...S.actionBtn, background: '#1A5276' }} onClick={telechargerNno}>Télécharger la lettre (PDF)</button>}
            {deposeNno && (
              <label style={{ ...S.actionBtn, background: '#5D6D7E' }}>
                {projet.nno_fournie ? 'Remplacer la lettre (secours)' : 'Déposer la lettre (secours)'}
                <input type="file" accept="application/pdf" style={{ display: 'none' }} onChange={(e) => uploadNno(e.target.files?.[0])} />
              </label>
            )}
            {deposeNno && projet.nno_fournie && !projet.nno_validee && (
              <button style={{ ...S.actionBtn, background: '#922B21' }} onClick={supprimerNno}>Retirer</button>
            )}
            {gereNno && projet.nno_fournie && (
              <button style={{ ...S.actionBtn, background: projet.nno_validee ? '#922B21' : '#1E8449' }} onClick={() => validerNno(!projet.nno_validee)}>
                {projet.nno_validee ? 'Invalider la NNO' : 'Valider la NNO'}
              </button>
            )}
          </div>
        </div>
      )}

      {instantanes.length > 1 && (
        <div style={S.card}>
          <div style={S.titre}>Évolution aux arrêtés semestriels (M$)</div>
          <div style={{ height: 240 }}>
            <Line
              data={{
                labels: [...instantanes].reverse().map((s) => `S${s.semestre} ${s.annee}`),
                datasets: [
                  { label: 'Approuvé', data: [...instantanes].reverse().map((s) => enM(s.montant_approuve)), borderColor: '#1A5276', backgroundColor: '#1A5276', tension: 0.3 },
                  { label: 'Décaissé (cumul)', data: [...instantanes].reverse().map((s) => enM(s.montant_decaisse)), borderColor: '#1E8449', backgroundColor: '#1E8449', tension: 0.3 },
                ],
              }}
              options={optCourbe}
            />
          </div>
        </div>
      )}

      <div style={S.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={S.titre}>Mises à jour · {majs.length}</div>
          {peutMaj && (
            <button style={{ ...S.actionBtn, background: '#1A5276' }} onClick={() => nav(`/suivi?nouvelle&projet=${projet.id}`)}>
              + Mettre à jour
            </button>
          )}
        </div>
        <table style={S.table}>
          <thead><tr>{["Date d'effet", 'Semestre', 'Type', 'Statut', 'Auteur', 'Avancement'].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
          <tbody>
            {majs.map((m) => (
              <tr key={m.id} style={{ cursor: 'pointer' }} onClick={() => nav(`/suivi/${m.id}`)}>
                <td style={S.td}>{formatDate(m.date_effet)}</td>
                <td style={S.td}>S{m.semestre} {m.annee}</td>
                <td style={S.td}>{m.type === 'soumise' ? 'Soumise à validation' : 'Libre'}</td>
                <td style={S.td}><StatutBadge statut={m.statut} /></td>
                <td style={S.td}>{m.auteur_nom ?? '—'}</td>
                <td style={{ ...S.td, maxWidth: 280, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{m.narration_avancement ?? '—'}</td>
              </tr>
            ))}
            {majs.length === 0 && <tr><td style={S.td} colSpan={6}>Aucune mise à jour pour ce projet.</td></tr>}
          </tbody>
        </table>
      </div>

      {instantanes.length > 0 && (
        <div style={S.card}>
          <div style={S.titre}>Arrêtés semestriels (valeurs figées)</div>
          <table style={S.table}>
            <thead><tr>{['Semestre', 'État', 'MAJ validées', 'Approuvé', 'Décaissé', 'Avanc.', 'CO₂ (t)', 'Bénéf.'].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
            <tbody>
              {instantanes.map((s) => (
                <tr key={`${s.annee}-${s.semestre}`}>
                  <td style={S.td}>S{s.semestre} {s.annee}{s.corrige ? ' *' : ''}</td>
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
          {instantanes.some((s) => s.corrige) && <div style={{ fontSize: 10, color: '#888', marginTop: 6 }}>* Instantané corrigé par l'Administrateur (motif au journal d'audit).</div>}
        </div>
      )}

      {/* Résultats & Documentation — masqué si les trois champs sont vides */}
      {(projet.resultats_attendus || projet.recommandations || projet.sources_biblio) && (
        <div style={S.card}>
          <div style={S.titre}>Résultats & Documentation</div>
          {projet.resultats_attendus && <BlocTexte k="Résultats attendus" v={projet.resultats_attendus} />}
          {projet.recommandations && <BlocTexte k="Recommandations" v={projet.recommandations} />}
          {projet.sources_biblio && <BlocTexte k="Sources / Bibliographie" v={projet.sources_biblio} />}
        </div>
      )}

      {/* Panneau d'actions contextuel — selon profil et statut */}
      {aDesActions && (
        <div style={{ ...S.card, borderColor: '#AED6F1' }} ref={actionsRef}>
          <div style={S.titre}>Actions disponibles</div>
          {projet.statut_registre === 'En attente NNO' && !projet.nno_validee && (
            <div style={{ fontSize: 12, color: '#9A3412', marginBottom: 8 }}>
              La validation nationale exige une NNO fournie et validée.
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {actions.map((act) => (
              <button key={`${act.action}-${act.label}`} disabled={enCours} onClick={() => agir(act.action)} style={{ ...S.actionBtn, background: act.couleur }}>
                {act.label}
              </button>
            ))}
            {peutSuppr && <button style={{ ...S.actionBtn, background: '#922B21' }} onClick={supprimer}>Supprimer</button>}
          </div>
        </div>
      )}
    </>
  );
}

function Ligne({ k, v }: { k: string; v: string }) {
  return (
    <div style={S.ligne}>
      <span style={{ color: '#888' }}>{k}</span>
      <span style={{ fontWeight: 500, color: '#333', textAlign: 'right' }}>{v}</span>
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
        <span style={{ color: '#888' }}>{label}</span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          {render()}
          {editable && (
            <button title="Modifier la date" onClick={() => { setVal(value ?? ''); setEdit(true); }} style={S.editBtn}>✏️</button>
          )}
        </span>
      </div>
    );
  }
  return (
    <div style={S.ligne}>
      <span style={{ color: '#888' }}>{label}</span>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <input type="date" value={val} min={min} max={max} onChange={(e) => setVal(e.target.value)} style={S.dateInput} />
        <button
          disabled={busy || !val}
          title="Confirmer"
          onClick={async () => { setBusy(true); try { await onSave(val); setEdit(false); } catch { /* garde l'éditeur ouvert */ } finally { setBusy(false); } }}
          style={{ ...S.iconBtn, color: '#1E8449' }}
        >✅</button>
        <button disabled={busy} title="Annuler" onClick={() => { setVal(value ?? ''); setEdit(false); }} style={{ ...S.iconBtn, color: '#922B21' }}>✗</button>
      </span>
    </div>
  );
}

function BlocTexte({ k, v }: { k: string; v: string }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ fontSize: 11, color: '#888', fontWeight: 600, marginBottom: 3 }}>{k}</div>
      <div style={{ fontSize: 13, color: '#444', lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{v}</div>
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  retour: { background: 'transparent', border: 'none', color: '#0369A1', cursor: 'pointer', fontSize: 12, fontWeight: 600, marginBottom: 12, padding: 0 },
  entete: { display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 12, padding: '1.25rem 1.5rem', marginBottom: '.85rem', boxShadow: '0 1px 3px rgba(0,0,0,0.02)' },
  chip: { fontSize: 11, padding: '3px 10px', borderRadius: 6, fontWeight: 600, background: '#F0F9FF', color: '#0369A1', border: '1px solid #BAE6FD' },
  desc: { background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 10, padding: '12px 16px', fontSize: 13, color: '#334155', marginBottom: '.85rem', lineHeight: 1.6, boxShadow: '0 1px 2px rgba(0,0,0,0.02)' },
  cols: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 14, marginBottom: '.85rem' },
  card: { background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 12, padding: '1.25rem 1.5rem', marginBottom: '.85rem', boxShadow: '0 1px 3px rgba(0,0,0,0.02)' },
  titre: { fontSize: 13, fontWeight: 700, color: '#0F172A', margin: '4px 0 10px', paddingBottom: 6, borderBottom: '1px solid #E2E8F0' },
  ligne: { display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 12, padding: '6px 0', borderBottom: '1px solid #F1F5F9' },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 12 },
  th: { padding: '10px 10px', textAlign: 'left', fontWeight: 600, color: '#475569', borderBottom: '1px solid #E2E8F0', background: '#F8FAFC', fontSize: 11, whiteSpace: 'nowrap', textTransform: 'uppercase', letterSpacing: '0.3px' },
  td: { padding: '10px 10px', borderBottom: '1px solid #F1F5F9', color: '#0F172A' },
  miniBadge: { fontSize: 11, padding: '2px 8px', borderRadius: 6, fontWeight: 600, background: '#F1F5F9', color: '#475569', whiteSpace: 'nowrap' },
  actionBtn: { fontSize: 12, padding: '8px 16px', borderRadius: 6, border: 'none', color: '#fff', cursor: 'pointer', fontWeight: 600, display: 'inline-block' },
  error: { padding: '10px 14px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', borderRadius: 8, fontSize: 13, marginBottom: 12 },
  editBtn: { background: 'transparent', border: 'none', cursor: 'pointer', fontSize: 12, padding: 0, lineHeight: 1 },
  iconBtn: { background: 'transparent', border: 'none', cursor: 'pointer', fontSize: 13, padding: 0, lineHeight: 1 },
  dateInput: { padding: '4px 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, fontFamily: 'inherit' },
};
