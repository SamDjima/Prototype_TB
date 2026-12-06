// =============================================================================
// Administration — lot C : paramètres (délai d'instruction NNO) et REDD+ détaillé
// (4 éléments). Le serveur valide et journalise.
// =============================================================================
import { useCallback, useEffect, useState } from 'react';
import {
  parametresApi, reddApi, LIBELLE_STATUT_REDD,
  type ElementRedd, type Parametre, type StatutElementRedd, type SyntheseRedd,
} from '../api/nno';
import { useToast } from '../components/toastContexte';
import { formatDate } from '../lib/format';
import { ui } from '../styles/theme';
import { t } from '../i18n';

const msgErreur = (e: unknown, defaut = t('Échec.')) =>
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
    try { await parametresApi.maj(cle, Number(saisies[cle])); toast.succes(t('Paramètre enregistré.')); charger(); }
    catch (e) { toast.erreur(msgErreur(e)); }
  }

  return (
    <div style={S.card}>
      <div style={S.cardTitle}>{t('Paramètres')}</div>
      <table style={S.table}>
        <thead><tr>{[t('Paramètre'), t('Valeur'), t('Dernière modification'), ''].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
        <tbody>
          {items.map((p) => (
            <tr key={p.cle}>
              <td style={S.td}>{t(p.libelle)}<div style={S.petit}>{p.cle}</div></td>
              <td style={S.td}>
                <input style={{ ...S.input, width: 90 }} type="number" min={1} max={180} value={saisies[p.cle] ?? ''}
                  onChange={(e) => setSaisies({ ...saisies, [p.cle]: e.target.value })} /> jours
              </td>
              <td style={S.td}>{p.maj_le ? `${formatDate(p.maj_le)} — ${p.maj_par ?? ''}` : '—'}</td>
              <td style={S.td}><button style={S.mini} onClick={() => enregistrer(p.cle)} disabled={saisies[p.cle] === p.valeur}>{t('Enregistrer')}</button></td>
            </tr>
          ))}
          {items.length === 0 && <tr><td style={S.td} colSpan={4}>{t('Aucun paramètre.')}</td></tr>}
        </tbody>
      </table>
      <div style={S.petit}>
        {t('Le délai s’applique aux demandes de NNO déposées ou complétées après la modification ; une demande dont l’échéance est dépassée est signalée au DSO.')}
      </div>
    </div>
  );
}

// --------------------------------------------------------------------------- REDD+
// Paiements aux résultats : non traités pour le moment (décision MOA du 05/12/2026).
const STATUTS: StatutElementRedd[] = ['non_demarre', 'en_cours', 'finalise', 'soumis_ccnucc'];

export function ReddAdmin() {
  const [data, setData] = useState<SyntheseRedd | null>(null);
  const charger = useCallback(() => { reddApi.synthese().then(setData).catch(() => {}); }, []);
  useEffect(() => charger(), [charger]);

  if (!data) return <div style={S.card}>{t('Chargement…')}</div>;
  return (
    <div style={S.card}>
      <div style={S.cardTitle}>{t('REDD+ — avancement des 4 éléments')}</div>
      <div style={S.petit}>{t('Non démarré = 0 % ; en cours = 1 à 99 % ; finalisé ou soumis à la CCNUCC = 100 %.')}</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12, marginTop: 10 }}>
        {data.elements.map((el) => <CarteElement key={el.id} el={el} onEnregistre={charger} />)}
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
      toast.succes(t('« {libelle} » mis à jour.', { libelle: t(el.libelle) })); onEnregistre();
    } catch (e) { toast.erreur(msgErreur(e)); }
  }

  return (
    <div style={{ ...ui.sousCarte, padding: 14 }}>
      <div style={{ fontWeight: 700, fontSize: 13 }}>{t(el.libelle)}</div>
      <div style={S.petit}>{el.description ? t(el.description) : null}</div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px', gap: 8, marginTop: 8 }}>
        <select style={S.input} value={statut} onChange={(e) => changerStatut(e.target.value as StatutElementRedd)}>
          {STATUTS.map((s) => <option key={s} value={s}>{LIBELLE_STATUT_REDD[s]}</option>)}
        </select>
        <input style={S.input} type="number" min={0} max={100} value={pct} disabled={statut !== 'en_cours'} onChange={(e) => setPct(e.target.value)} aria-label={t('Avancement (%)')} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, marginTop: 8 }}>
        <input style={S.input} type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label={t('Date du statut')} />
        <input style={S.input} placeholder={t('Commentaire')} value={commentaire} onChange={(e) => setCommentaire(e.target.value)} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
        <span style={S.petit}>{el.maj_par ? `Maj ${formatDate(el.maj_le)} — ${el.maj_par}` : ''}</span>
        <button style={S.mini} onClick={enregistrer}>{t('Enregistrer')}</button>
      </div>
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  card: { ...ui.carte, overflowX: 'auto' },
  cardTitle: ui.carteTitre,
  table: { ...ui.table, marginTop: 10 },
  th: ui.th,
  td: ui.td,
  input: { ...ui.input, width: undefined },
  mini: ui.btnMini,
  petit: { ...ui.petit, marginTop: 4 },
};
