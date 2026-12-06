// Administration → Boîte d'envoi (lot F, L2) : e-mails des notifications d'action et de retard.
// Sans SMTP configuré, rien ne part : les e-mails sont conservés ici (décision MOA du 06/12/2026).
import { useCallback, useEffect, useState } from 'react';
import { adminApi, type BoiteEnvoi, type EmailSortant, type StatutEmail } from '../api/admin';
import { useToast } from '../components/toastContexte';
import { Icone } from '../components/Icones';
import { Pagination } from '../components/Pagination';
import { usePagination } from '../lib/pagination';
import { C, ui } from '../styles/theme';
import { t, locale } from '../i18n';

const LIBELLES: Record<StatutEmail, string> = {
  en_attente: t('En attente'),
  envoye: t('Envoyé'),
  non_envoye: t('Non envoyé (sans SMTP)'),
  echec: t('Échec'),
  annule: t('Annulé (dossier traité)'),
};
const COULEURS: Record<StatutEmail, { bg: string; fg: string }> = {
  en_attente: { bg: '#EFF8FF', fg: '#175CD3' },
  envoye: { bg: '#DCFAE6', fg: '#067647' },
  non_envoye: { bg: '#F2F4F7', fg: '#475467' },
  echec: { bg: '#FEF3F2', fg: '#B42318' },
  annule: { bg: '#F9FAFB', fg: '#98A2B3' },
};
const ORDRE: StatutEmail[] = ['en_attente', 'envoye', 'non_envoye', 'echec', 'annule'];

export function BoiteEnvoiAdmin() {
  const toast = useToast();
  const [filtre, setFiltre] = useState<StatutEmail | ''>('');
  const [data, setData] = useState<BoiteEnvoi | null>(null);
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [erreur, setErreur] = useState(false);
  const pag = usePagination(data?.emails ?? [], 15);

  const charger = useCallback(() => {
    adminApi.emails(filtre || undefined).then((d) => { setData(d); setErreur(false); }).catch(() => setErreur(true));
  }, [filtre]);
  useEffect(() => { charger(); }, [charger]);

  async function renvoyer(e: EmailSortant) {
    try { await adminApi.renvoyerEmail(e.id); toast.succes(t('E-mail remis en file d’envoi.')); charger(); }
    catch (err) { toast.erreur((err as { response?: { data?: { error?: string } } }).response?.data?.error ?? t('Échec.')); }
  }

  if (erreur && !data) return <div style={ui.erreur}>{t('Chargement impossible.')}</div>;
  if (!data) return <div style={{ ...ui.carte, color: C.doux }}>{t('Chargement…')}</div>;
  const total = ORDRE.reduce((s, k) => s + (data.compteurs[k] ?? 0), 0);

  return (
    <div style={ui.carte}>
      <div style={{ ...ui.carteTitre, marginBottom: 10 }}>{t('Boîte d’envoi des e-mails')}</div>
      <div style={data.smtp.configure ? ui.succes : ui.info}>
        <Icone nom={data.smtp.configure ? 'envoyer' : 'info'} taille={16} />
        <span>
          {data.smtp.configure
            ? t('Envoi réel actif (expéditeur : {e}).', { e: data.smtp.expediteur ?? '' })
            : t('Aucun serveur SMTP configuré : les e-mails ne partent pas et sont conservés ici. L’envoi réel s’active en renseignant SMTP_HOST et les paramètres associés dans le fichier .env du serveur.')}
        </span>
      </div>
      <p style={{ ...ui.petit, margin: '10px 0 12px' }}>
        {t('Seules les notifications qui demandent une action ou signalent un retard partent par e-mail ; les simples informations restent dans la plateforme.')}
      </p>
      <div style={{ ...ui.onglets, marginBottom: 12 }} role="tablist" aria-label={t('Filtrer par statut')}>
        {(['', ...ORDRE] as const).map((k) => (
          <button key={k || 'tous'} role="tab" aria-selected={filtre === k} onClick={() => setFiltre(k)}
            style={{ ...ui.onglet, ...(filtre === k ? ui.ongletActif : {}) }}>
            {k ? LIBELLES[k] : t('Tous')}
            <span style={ui.compteur}>{k ? (data.compteurs[k] ?? 0) : total}</span>
          </button>
        ))}
      </div>
      <table style={ui.table}>
        <thead><tr>{[t('Date'), t('Destinataire'), t('Sujet'), t('Statut'), ''].map((h, i) => <th key={i} style={ui.th}>{h}</th>)}</tr></thead>
        <tbody>
          {pag.visibles.map((e) => (
            <tr key={e.id} style={{ verticalAlign: 'top' }}>
              <td style={{ ...ui.td, whiteSpace: 'nowrap' }}>{new Date(e.cree_le).toLocaleString(locale())}</td>
              <td style={ui.td}>
                <div style={{ fontWeight: 600 }}>{e.destinataire ?? '—'}</div>
                <div style={ui.petit}>{e.adresse}</div>
              </td>
              <td style={ui.td}>
                <button style={{ ...ui.lien, textAlign: 'left' }} onClick={() => setOuvert(ouvert === e.id ? null : e.id)} aria-expanded={ouvert === e.id}>
                  {e.sujet}
                </button>
                {ouvert === e.id && (
                  <div style={{ ...ui.sousCarte, marginTop: 8, fontSize: 12.5, whiteSpace: 'pre-wrap' }}>
                    {e.message}{e.lien ? `\n\n${t('Lien')} : ${e.lien}` : ''}
                  </div>
                )}
                {e.erreur && e.statut !== 'non_envoye' && <div style={{ ...ui.petit, color: C.rougeFonce, marginTop: 4 }}>{e.erreur}</div>}
              </td>
              <td style={ui.td}>
                <span style={{ ...ui.pastille, background: COULEURS[e.statut].bg, color: COULEURS[e.statut].fg }}>{LIBELLES[e.statut]}</span>
                {e.tentatives > 0 && <div style={ui.petit}>{t('{n} tentative(s)', { n: e.tentatives })}</div>}
              </td>
              <td style={ui.td}>
                {(e.statut === 'echec' || (e.statut === 'non_envoye' && data.smtp.configure)) && (
                  <button style={ui.btnMini} onClick={() => renvoyer(e)}>{t('Renvoyer')}</button>
                )}
              </td>
            </tr>
          ))}
          {data.emails.length === 0 && <tr><td style={ui.td} colSpan={5}>{t('Aucun e-mail.')}</td></tr>}
        </tbody>
      </table>
      <Pagination etat={pag} libelle={t('e-mail(s)')} />
    </div>
  );
}
