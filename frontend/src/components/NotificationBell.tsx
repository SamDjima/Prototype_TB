import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { notificationsApi, type Notification } from '../api/notifications';

// Formatage relatif léger (« il y a 3 j », « il y a 2 h », ...).
function tempsRelatif(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diffMs / 60000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `il y a ${h} h`;
  const j = Math.floor(h / 24);
  return `il y a ${j} j`;
}

// Pictogramme par type de notification.
const ICONES: Record<Notification['type'], string> = {
  VALIDATION_REQUISE: '✅',
  DEMANDE_ACTUALISATION: '⏰',
  PROJET_DORMANT: '💤',
  DECISION: '📨',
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
    const t = setInterval(rafraichirCompteur, 60_000);
    return () => { clearTimeout(t0); clearInterval(t); };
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
      <button style={S.rangee} onClick={basculer} title="Notifications" aria-label="Notifications">
        <span style={S.bell}>
          🔔
          {nonLues > 0 && <span style={S.badge}>{nonLues > 99 ? '99+' : nonLues}</span>}
        </span>
        {!replie && <span style={{ fontSize: 12 }}>Notifications</span>}
      </button>

      {/* Drawer latéral */}
      {ouvert && (
        <div style={S.overlay} onClick={() => setOuvert(false)}>
          <div style={S.drawer} onClick={(e) => e.stopPropagation()}>
            <div style={S.header}>
              <span style={{ fontWeight: 700, fontSize: 14, color: '#1A5276' }}>Notifications</span>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                {items.some((x) => !x.lu) && <button style={S.lien} onClick={toutLire}>Tout marquer lu</button>}
                <button style={S.fermer} onClick={() => setOuvert(false)} aria-label="Fermer">✕</button>
              </div>
            </div>
            <div style={S.liste}>
              {items.length === 0 ? (
                <div style={S.vide}>Aucune alerte active.</div>
              ) : (
                items.map((n) => (
                  <button key={n.id} style={{ ...S.item, ...(n.lu ? {} : S.itemNonLu) }} onClick={() => ouvrir(n)}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      {!n.lu && <span style={S.point} />}
                      <span aria-hidden="true">{ICONES[n.type] ?? '🔔'}</span>
                      <span style={{ fontWeight: n.lu ? 500 : 700, fontSize: 12.5, color: '#1A2733' }}>{n.titre}</span>
                    </div>
                    <div style={S.message}>{n.message}</div>
                    <div style={S.date}>{tempsRelatif(n.cree_le)} · cliquer pour ouvrir →</div>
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
  rangee: {
    display: 'flex', alignItems: 'center', gap: 11, width: '100%', padding: '9px 11px',
    borderRadius: 8, border: 'none', background: 'transparent', color: 'rgba(255,255,255,.85)',
    cursor: 'pointer', fontWeight: 500, fontFamily: 'inherit',
  },
  bell: { position: 'relative', fontSize: 16, width: 18, textAlign: 'center', lineHeight: 1 },
  badge: {
    position: 'absolute', top: -8, right: -10, minWidth: 16, height: 16, padding: '0 4px',
    borderRadius: 9, background: '#C0392B', color: '#fff', fontSize: 9, fontWeight: 700,
    display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid #fff',
  },
  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,.35)', zIndex: 1000 },
  drawer: {
    position: 'absolute', top: 0, right: 0, height: '100vh', width: 'min(380px, 92vw)',
    background: '#fff', boxShadow: '-6px 0 24px rgba(0,0,0,.18)', display: 'flex', flexDirection: 'column',
  },
  header: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 16px', borderBottom: '1px solid #eee' },
  lien: { background: 'transparent', border: 'none', color: '#1E8449', fontSize: 11, fontWeight: 600, cursor: 'pointer', padding: 0 },
  fermer: { background: 'transparent', border: 'none', fontSize: 16, color: '#888', cursor: 'pointer', lineHeight: 1 },
  liste: { overflowY: 'auto', flex: 1 },
  vide: { padding: '32px 16px', textAlign: 'center', color: '#999', fontSize: 13 },
  item: { display: 'block', width: '100%', textAlign: 'left', padding: '12px 16px', border: 'none', borderBottom: '1px solid #f2f2f2', background: '#fff', cursor: 'pointer' },
  itemNonLu: { background: '#F4FAF6' },
  point: { width: 7, height: 7, borderRadius: '50%', background: '#1E8449', flexShrink: 0 },
  message: { fontSize: 11.5, color: '#555', marginTop: 3, lineHeight: 1.35 },
  date: { fontSize: 10, color: '#aaa', marginTop: 4 },
};
