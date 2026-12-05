// =============================================================================
// Administration — lot C : paramètres (délai d'instruction NNO) et REDD+ détaillé
// (4 éléments, registre des paiements aux résultats). Le serveur valide et journalise.
// =============================================================================
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  parametresApi, reddApi, LIBELLE_STATUT_REDD,
  type ElementRedd, type PaiementRedd, type Parametre, type SaisiePaiement, type StatutElementRedd, type SyntheseRedd,
} from '../api/nno';
import { useToast } from '../components/Toast';
import { formatDate, formatMontant, formatNombre } from '../lib/format';

const msgErreur = (e: unknown, defaut = 'Échec.') =>
  (e as { response?: { data?: { error?: string } } }).response?.data?.error ?? defaut;

// ---------------------------------------------------------------------- Paramètres
export function ParametresAdmin() {
  const toast = useToast();
  const [items, setItems] = useState<Parametre[]>([]);
  const [saisies, setSaisies] = useState<Record<string, string>>({});
  const charger = useCallback(() => {
    parametresApi.liste().then((l) => { setItems(l); setSaisies(Object.fromEntries(l.map((p) => [p.cle, p.valeur]))); }).catch(() => {});
  }, []);
  useEffect(() => charger(), [charger]);

  async function enregistrer(cle: string) {
    try { await parametresApi.maj(cle, Number(saisies[cle])); toast.succes('Paramètre enregistré.'); charger(); }
    catch (e) { toast.erreur(msgErreur(e)); }
  }

  return (
    <div style={S.card}>
      <div style={S.cardTitle}>Paramètres</div>
      <table style={S.table}>
        <thead><tr>{['Paramètre', 'Valeur', 'Dernière modification', ''].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
        <tbody>
          {items.map((p) => (
            <tr key={p.cle}>
              <td style={S.td}>{p.libelle}<div style={S.petit}>{p.cle}</div></td>
              <td style={S.td}>
                <input style={{ ...S.input, width: 90 }} type="number" min={1} max={180} value={saisies[p.cle] ?? ''}
                  onChange={(e) => setSaisies({ ...saisies, [p.cle]: e.target.value })} /> jours
              </td>
              <td style={S.td}>{p.maj_le ? `${formatDate(p.maj_le)} — ${p.maj_par ?? ''}` : '—'}</td>
              <td style={S.td}><button style={S.mini} onClick={() => enregistrer(p.cle)} disabled={saisies[p.cle] === p.valeur}>Enregistrer</button></td>
            </tr>
          ))}
          {items.length === 0 && <tr><td style={S.td} colSpan={4}>Aucun paramètre.</td></tr>}
        </tbody>
      </table>
      <div style={S.petit}>
        Le délai s’applique aux demandes de NNO déposées ou complétées après la modification ; une demande dont l’échéance
        est dépassée est signalée au DSO.
      </div>
    </div>
  );
}

// --------------------------------------------------------------------------- REDD+
const STATUTS: StatutElementRedd[] = ['non_demarre', 'en_cours', 'finalise', 'soumis_ccnucc'];
const PAIEMENT_VIDE: SaisiePaiement = {
  source: '', bailleur_id: null, periode_debut: '', periode_fin: '', tco2: 0, montant_usd: 0,
  date_paiement: null, reference: null, projet_id: null, commentaire: null,
};

export function ReddAdmin() {
  const toast = useToast();
  const [data, setData] = useState<SyntheseRedd | null>(null);
  const [edition, setEdition] = useState<{ id: number | null; p: SaisiePaiement } | null>(null);
  const charger = useCallback(() => { reddApi.synthese().then(setData).catch(() => {}); }, []);
  useEffect(() => charger(), [charger]);

  async function supprimer(p: PaiementRedd) {
    const r = await toast.confirmer({ titre: 'Supprimer le paiement', message: `Supprimer « ${p.source} » du registre ?`, danger: true, labelConfirmer: 'Supprimer' });
    if (!r.ok) return;
    try { await reddApi.supprimerPaiement(p.id); toast.succes('Paiement supprimé.'); charger(); }
    catch (e) { toast.erreur(msgErreur(e)); }
  }
  async function enregistrer(e: FormEvent) {
    e.preventDefault();
    if (!edition) return;
    const p = { ...edition.p, tco2: Number(edition.p.tco2), montant_usd: Number(edition.p.montant_usd) };
    try {
      if (edition.id) await reddApi.majPaiement(edition.id, p); else await reddApi.creerPaiement(p);
      toast.succes('Paiement enregistré.'); setEdition(null); charger();
    } catch (e2) { toast.erreur(msgErreur(e2)); }
  }

  if (!data) return <div style={S.card}>Chargement…</div>;
  const champ = (k: keyof SaisiePaiement) => (e: { target: { value: string } }) =>
    setEdition((ed) => ed && { ...ed, p: { ...ed.p, [k]: e.target.value === '' ? null : e.target.value } });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={S.card}>
        <div style={S.cardTitle}>REDD+ — avancement des 4 éléments</div>
        <div style={S.petit}>Non démarré = 0 % ; en cours = 1 à 99 % ; finalisé ou soumis à la CCNUCC = 100 %.</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12, marginTop: 10 }}>
          {data.elements.map((el) => <CarteElement key={el.id} el={el} onEnregistre={charger} />)}
        </div>
      </div>

      <div style={S.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <div style={S.cardTitle}>Paiements basés sur les résultats</div>
          <button style={S.primary} onClick={() => setEdition({ id: null, p: { ...PAIEMENT_VIDE } })}>Ajouter un paiement</button>
        </div>
        <div style={{ fontSize: 13, marginBottom: 10 }}>
          Total : <b>{formatNombre(data.totaux.tco2)} tCO2</b> rémunérées · <b>{formatMontant(data.totaux.montant_usd)}</b> ({data.totaux.nb} paiement{data.totaux.nb > 1 ? 's' : ''})
        </div>
        {edition && (
          <form onSubmit={enregistrer} style={S.form}>
            <div style={S.grid}>
              <label style={S.label}>Source / programme *<input style={S.input} required minLength={2} value={edition.p.source} onChange={champ('source')} /></label>
              <label style={S.label}>Début de période *<input style={S.input} type="date" required value={edition.p.periode_debut} onChange={champ('periode_debut')} /></label>
              <label style={S.label}>Fin de période *<input style={S.input} type="date" required value={edition.p.periode_fin} onChange={champ('periode_fin')} /></label>
              <label style={S.label}>Réductions rémunérées (tCO2) *<input style={S.input} type="number" min={0} step="any" required value={edition.p.tco2 || ''} onChange={champ('tco2')} /></label>
              <label style={S.label}>Montant (USD) *<input style={S.input} type="number" min={0} step="any" required value={edition.p.montant_usd ?? ''} onChange={champ('montant_usd')} /></label>
              <label style={S.label}>Date de paiement<input style={S.input} type="date" value={edition.p.date_paiement ?? ''} onChange={champ('date_paiement')} /></label>
              <label style={S.label}>Référence<input style={S.input} value={edition.p.reference ?? ''} onChange={champ('reference')} /></label>
              <label style={S.label}>Commentaire<input style={S.input} value={edition.p.commentaire ?? ''} onChange={champ('commentaire')} /></label>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <button style={S.primary} type="submit">Enregistrer</button>
              <button style={S.mini} type="button" onClick={() => setEdition(null)}>Annuler</button>
            </div>
          </form>
        )}
        <table style={S.table}>
          <thead><tr>{['Source', 'Période', 'tCO2', 'Montant', 'Payé le', 'Référence', ''].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
          <tbody>
            {data.paiements.map((p) => (
              <tr key={p.id}>
                <td style={S.td}>{p.source}{p.bailleur_code && <div style={S.petit}>{p.bailleur_code}{p.code_projet ? ` · ${p.code_projet}` : ''}</div>}</td>
                <td style={S.td}>{formatDate(p.periode_debut)} → {formatDate(p.periode_fin)}</td>
                <td style={S.td}>{formatNombre(p.tco2)}</td>
                <td style={S.td}>{formatMontant(p.montant_usd)}</td>
                <td style={S.td}>{formatDate(p.date_paiement)}</td>
                <td style={S.td}>{p.reference ?? '—'}</td>
                <td style={S.td}>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button style={S.mini} onClick={() => setEdition({ id: p.id, p: {
                      source: p.source, bailleur_id: p.bailleur_id, periode_debut: p.periode_debut, periode_fin: p.periode_fin,
                      tco2: p.tco2, montant_usd: p.montant_usd, date_paiement: p.date_paiement, reference: p.reference,
                      projet_id: p.projet_id, commentaire: p.commentaire,
                    } })}>Modifier</button>
                    <button style={S.miniDanger} onClick={() => supprimer(p)}>Suppr.</button>
                  </div>
                </td>
              </tr>
            ))}
            {data.paiements.length === 0 && <tr><td style={S.td} colSpan={7}>Aucun paiement enregistré.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function CarteElement({ el, onEnregistre }: { el: ElementRedd; onEnregistre: () => void }) {
  const toast = useToast();
  const [statut, setStatut] = useState<StatutElementRedd>(el.statut);
  const [pct, setPct] = useState(String(el.avancement_pct));
  const [date, setDate] = useState(el.date_statut ?? '');
  const [commentaire, setCommentaire] = useState(el.commentaire ?? '');

  // Pourcentage imposé par le statut (sauf « en cours »).
  function changerStatut(s: StatutElementRedd) {
    setStatut(s);
    if (s === 'non_demarre') setPct('0');
    else if (s === 'finalise' || s === 'soumis_ccnucc') setPct('100');
    else if (Number(pct) <= 0 || Number(pct) >= 100) setPct('50');
  }
  async function enregistrer() {
    try {
      await reddApi.majElement(el.id, { statut, avancement_pct: Number(pct), date_statut: date || null, commentaire: commentaire || null });
      toast.succes(`« ${el.libelle} » mis à jour.`); onEnregistre();
    } catch (e) { toast.erreur(msgErreur(e)); }
  }

  return (
    <div style={{ border: '1px solid #E2E8F0', borderRadius: 8, padding: 12, background: '#F8FAFC' }}>
      <div style={{ fontWeight: 700, fontSize: 13 }}>{el.libelle}</div>
      <div style={S.petit}>{el.description}</div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px', gap: 8, marginTop: 8 }}>
        <select style={S.input} value={statut} onChange={(e) => changerStatut(e.target.value as StatutElementRedd)}>
          {STATUTS.map((s) => <option key={s} value={s}>{LIBELLE_STATUT_REDD[s]}</option>)}
        </select>
        <input style={S.input} type="number" min={0} max={100} value={pct} disabled={statut !== 'en_cours'} onChange={(e) => setPct(e.target.value)} aria-label="Avancement (%)" />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, marginTop: 8 }}>
        <input style={S.input} type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date du statut" />
        <input style={S.input} placeholder="Commentaire" value={commentaire} onChange={(e) => setCommentaire(e.target.value)} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
        <span style={S.petit}>{el.maj_par ? `Maj ${formatDate(el.maj_le)} — ${el.maj_par}` : ''}</span>
        <button style={S.mini} onClick={enregistrer}>Enregistrer</button>
      </div>
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  card: { background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 10, padding: '1.25rem', overflowX: 'auto' },
  cardTitle: { fontSize: 13, fontWeight: 700, color: '#0F172A' },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 12, marginTop: 8 },
  th: { padding: '10px', textAlign: 'left', fontWeight: 600, color: '#475569', borderBottom: '1px solid #E2E8F0', background: '#F8FAFC', fontSize: 11, textTransform: 'uppercase', whiteSpace: 'nowrap' },
  td: { padding: '10px', borderBottom: '1px solid #F1F5F9', verticalAlign: 'middle', color: '#0F172A' },
  input: { padding: '7px 10px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, fontFamily: 'inherit' },
  label: { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, fontWeight: 600, color: '#334155' },
  form: { border: '1px solid #E2E8F0', borderRadius: 8, padding: '14px 16px', marginBottom: 12, background: '#F8FAFC' },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 },
  primary: { padding: '8px 16px', borderRadius: 6, border: 'none', background: '#1A5276', color: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer' },
  mini: { fontSize: 11, padding: '4px 9px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#334155', cursor: 'pointer', fontWeight: 600 },
  miniDanger: { fontSize: 11, padding: '4px 9px', borderRadius: 6, border: '1px solid #FECACA', background: '#FEF2F2', color: '#991B1B', cursor: 'pointer', fontWeight: 600 },
  petit: { fontSize: 11, color: '#64748B', marginTop: 4 },
};
