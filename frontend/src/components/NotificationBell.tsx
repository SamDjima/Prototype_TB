import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { notificationsApi, type Notification } from '../api/notifications';
import { Icone, type NomIcone } from './Icones';
import { t } from '../i18n';
import { messageNotification, titreNotification } from '../i18n/notifications';

// Formatage relatif léger (« il y a 3 j », « il y a 2 h », ...).
function tempsRelatif(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diffMs / 60000);
  if (min < 1) return t("à l'instant");
  if (min < 60) return t('il y a {n} min', { n: min });
  const h = Math.floor(min / 60);
  if (h < 24) return t('il y a {n} h', { n: h });
  const j = Math.floor(h / 24);
  return `il y a ${j} j`;
}

// Pictogramme par type de notification.
const ICONES: Record<string, { nom: NomIcone; fg: string; bg: string }> = {
  VALIDATION_REQUISE: { nom: 'coche', fg: '#0E7490', bg: '#DFF6FB' },
  DEMANDE_ACTUALISATION: { nom: 'horloge', fg: '#B54708', bg: '#FEF0C7' },
  PROJET_DORMANT: { nom: 'lune', fg: '#B42318', bg: '#FEE4E2' },
  DECISION: { nom: 'envoyer', fg: '#067647', bg: '#DCFAE6' },
  NNO_EN_RETARD: { nom: 'nno', fg: '#B42318', bg: '#FEE4E2' },
  RETARD: { nom: 'sablier', fg: '#B54708', bg: '#FEF0C7' },     // lot F : délai cible dépassé
  ESCALADE: { nom: 'alerte', fg: '#B42318', bg: '#FEE4E2' },    // lot F : escalade au niveau supérieur
};

// La rangée « Notifications » ouvre un panneau latéral ; chaque entrée est cliquable et
// mène au dossier concerné (projet ou mise à jour), puis est marquée comme lue.
// Une demande de validation déjà traitée par un autre validateur disparaît d'elle-même.
export function NotificationBell({ replie = false }: { replie?: boolean }) {
  const navigate = useNavigate();
  const [ouvert, setOuvert] = useState(false);
  const [nonLues, setNonLues] = useState(0);
  const [items, setItems] = useState<Notification[]>([]);

  const rafraichirCompteur = useCallback(() => {
    notificationsApi.compteur().then(setNonLues).catch(() => {});
  }, []);
  const chargerListe = useCallback(() => {
    notificationsApi.liste().then(setItems).catch(() => {});
  }, []);

  useEffect(() => {
    const t0 = setTimeout(rafraichirCompteur, 0);
    const tx = setInterval(rafraichirCompteur, 60_000);
    return () => { clearTimeout(t0); clearInterval(tx); };
  }, [rafraichirCompteur]);

  // Fermeture sur Échap.
  useEffect(() => {
    if (!ouvert) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOuvert(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [ouvert]);

  function basculer() {
    const prochain = !ouvert;
    setOuvert(prochain);
    if (prochain) chargerListe();
  }

  async function ouvrir(n: Notification) {
    if (!n.lu) {
      await notificationsApi.marquerLu(n.id).catch(() => {});
      setItems((xs) => xs.map((x) => (x.id === n.id ? { ...x, lu: true } : x)));
      rafraichirCompteur();
    }
    setOuvert(false);
    if (n.lien) navigate(n.lien);
  }

  async function toutLire() {
    await notificationsApi.marquerToutLu().catch(() => {});
    setItems((xs) => xs.map((x) => ({ ...x, lu: true })));
    setNonLues(0);
  }

  return (
    <>
      {/* Rangée cliquable dans la sidebar */}
      <button className="g-item g-item-bouton" onClick={basculer} title={t('Notifications')} aria-label={t('Notifications : {nonLues} non lue(s)', { nonLues })}>
        <span className="g-item-icone g-relatif">
          <Icone nom="cloche" />
          {nonLues > 0 && <span className="g-pastille g-pastille-rouge g-pastille-coin">{nonLues > 99 ? '99+' : nonLues}</span>}
        </span>
        {!replie && <span className="g-item-libelle">{t('Notifications')}</span>}
      </button>

      {/* Drawer latéral */}
      {ouvert && (
        <div style={S.overlay} onClick={() => setOuvert(false)}>
          <div style={S.drawer} onClick={(e) => e.stopPropagation()}>
            <div style={S.header}>
              <span style={{ fontWeight: 800, fontSize: 20, color: '#101828' }}>{t('Notifications')}</span>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                {items.some((x) => !x.lu) && <button style={S.lien} onClick={toutLire}>{t('Tout marquer lu')}</button>}
                <button style={S.fermer} onClick={() => setOuvert(false)} aria-label={t('Fermer')}><Icone nom="croix" /></button>
              </div>
            </div>
            <div style={S.liste}>
              {items.length === 0 ? (
                <div style={S.vide}>{t('Aucune alerte active.')}</div>
              ) : (
                items.map((n) => (
                  <button key={n.id} style={{ ...S.item, ...(n.lu ? {} : S.itemNonLu) }} onClick={() => ouvrir(n)}>
                    <span style={{ ...S.pictogramme, color: (ICONES[n.type] ?? ICONES.DECISION).fg, background: (ICONES[n.type] ?? ICONES.DECISION).bg }}>
                      <Icone nom={(ICONES[n.type] ?? { nom: 'cloche' as NomIcone }).nom} taille={17} />
                    </span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontWeight: n.lu ? 600 : 800, fontSize: 13, color: '#101828' }}>{titreNotification(n.titre)}</span>
                        {!n.lu && <span style={S.point} aria-label={t('non lue')} />}
                      </span>
                      <span style={S.message}>{messageNotification(n.message)}</span>
                      <span style={S.date}>{tempsRelatif(n.cree_le)}</span>
                    </span>
                    <Icone nom="chevronD" taille={14} style={{ color: '#98A2B3', flexShrink: 0 }} />
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

const S: Record<string, React.CSSProperties> = {
  overlay: { position: 'fixed', inset: 0, background: 'rgba(10,42,47,.32)', backdropFilter: 'blur(3px)', zIndex: 1000 },
  drawer: {
    position: 'absolute', top: 12, right: 12, bottom: 12, width: 'min(440px, calc(100vw - 24px))',
    background: '#FCFDFD', borderRadius: 22, overflow: 'hidden', boxShadow: '0 24px 60px rgba(10,42,47,.28)', display: 'flex', flexDirection: 'column',
  },
  header: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '20px 22px 16px', borderBottom: '1px solid #EEF2F1',
    background: 'radial-gradient(80% 120% at 100% 0%, rgba(52,211,153,.14), transparent 60%), linear-gradient(180deg, #F1FBF6, #FCFDFD)',
  },
  lien: { background: 'transparent', border: 'none', color: '#0E7490', fontSize: 12, fontWeight: 700, cursor: 'pointer', padding: 0, fontFamily: 'inherit' },
  fermer: { width: 36, height: 36, borderRadius: 12, display: 'grid', placeItems: 'center', background: '#fff', border: '1px solid #EAECF0', color: '#475467', cursor: 'pointer' },
  liste: { overflowY: 'auto', flex: 1, padding: 12, display: 'flex', flexDirection: 'column', gap: 8 },
  vide: { padding: '40px 16px', textAlign: 'center', color: '#98A2B3', fontSize: 13 },
  item: {
    display: 'flex', alignItems: 'center', gap: 12, width: '100%', textAlign: 'left', padding: '12px 14px', border: '1px solid #EAECF0',
    borderRadius: 16, background: '#fff', cursor: 'pointer', fontFamily: 'inherit',
  },
  itemNonLu: { background: '#F3FBF7', borderColor: '#C8F0DC' },
  pictogramme: { width: 38, height: 38, borderRadius: 12, display: 'grid', placeItems: 'center', flexShrink: 0 },
  point: { width: 8, height: 8, borderRadius: '50%', background: '#12B76A', flexShrink: 0 },
  message: { display: 'block', fontSize: 12, color: '#475467', marginTop: 2, lineHeight: 1.4 },
  date: { display: 'block', fontSize: 11, color: '#98A2B3', marginTop: 4 },
};
