import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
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

export function NotificationBell() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const [ouvert, setOuvert] = useState(false);
  const [nonLues, setNonLues] = useState(0);
  const [items, setItems] = useState<Notification[]>([]);
  const [scanEnCours, setScanEnCours] = useState(false);
  const conteneur = useRef<HTMLDivElement>(null);

  const rafraichirCompteur = useCallback(() => {
    notificationsApi.compteur().then(setNonLues).catch(() => {});
  }, []);

  const chargerListe = useCallback(() => {
    notificationsApi.liste().then(setItems).catch(() => {});
  }, []);

  // Sondage du compteur toutes les 60 s.
  useEffect(() => {
    rafraichirCompteur();
    const t = setInterval(rafraichirCompteur, 60_000);
    return () => clearInterval(t);
  }, [rafraichirCompteur]);

  // Fermeture au clic extérieur.
  useEffect(() => {
    if (!ouvert) return;
    const onClick = (e: MouseEvent) => {
      if (conteneur.current && !conteneur.current.contains(e.target as Node)) setOuvert(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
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

  async function lancerScan() {
    setScanEnCours(true);
    try {
      await notificationsApi.declencher();
      chargerListe();
      rafraichirCompteur();
    } finally {
      setScanEnCours(false);
    }
  }

  return (
    <div ref={conteneur} style={{ position: 'relative' }}>
      <button style={S.bell} onClick={basculer} title="Notifications" aria-label="Notifications">
        🔔
        {nonLues > 0 && <span style={S.badge}>{nonLues > 99 ? '99+' : nonLues}</span>}
      </button>

      {ouvert && (
        <div style={S.panel}>
          <div style={S.header}>
            <span style={{ fontWeight: 600, fontSize: 13, color: '#1A5276' }}>Notifications</span>
            <div style={{ display: 'flex', gap: 8 }}>
              {can('admin:system') && (
                <button style={S.lien} onClick={lancerScan} disabled={scanEnCours}>
                  {scanEnCours ? 'Scan…' : 'Lancer le scan'}
                </button>
              )}
              {items.some((x) => !x.lu) && (
                <button style={S.lien} onClick={toutLire}>
                  Tout marquer lu
                </button>
              )}
            </div>
          </div>

          <div style={S.liste}>
            {items.length === 0 ? (
              <div style={S.vide}>Aucune notification.</div>
            ) : (
              items.map((n) => (
                <button
                  key={n.id}
                  style={{ ...S.item, ...(n.lu ? {} : S.itemNonLu) }}
                  onClick={() => ouvrir(n)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {!n.lu && <span style={S.point} />}
                    <span style={{ fontWeight: n.lu ? 500 : 600, fontSize: 12.5, color: '#1A2733' }}>
                      {n.titre}
                    </span>
                  </div>
                  <div style={S.message}>{n.message}</div>
                  <div style={S.date}>{tempsRelatif(n.cree_le)}</div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  bell: {
    position: 'relative',
    width: 36,
    height: 36,
    borderRadius: 8,
    border: '1px solid rgba(255,255,255,.4)',
    background: 'rgba(255,255,255,.15)',
    color: '#fff',
    cursor: 'pointer',
    fontSize: 16,
    lineHeight: 1,
  },
  badge: {
    position: 'absolute',
    top: -6,
    right: -6,
    minWidth: 18,
    height: 18,
    padding: '0 5px',
    borderRadius: 10,
    background: '#C0392B',
    color: '#fff',
    fontSize: 10,
    fontWeight: 700,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    border: '1px solid #fff',
  },
  panel: {
    position: 'absolute',
    top: 46,
    right: 0,
    width: 340,
    maxHeight: 440,
    background: '#fff',
    border: '1px solid #e0e0e0',
    borderRadius: 12,
    boxShadow: '0 8px 28px rgba(0,0,0,.16)',
    zIndex: 50,
    overflow: 'hidden',
    display: 'flex',
    flexDirection: 'column',
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '10px 14px',
    borderBottom: '1px solid #eee',
  },
  lien: {
    background: 'transparent',
    border: 'none',
    color: '#1E8449',
    fontSize: 11,
    fontWeight: 600,
    cursor: 'pointer',
    padding: 0,
  },
  liste: { overflowY: 'auto' },
  vide: { padding: '28px 14px', textAlign: 'center', color: '#999', fontSize: 12.5 },
  item: {
    display: 'block',
    width: '100%',
    textAlign: 'left',
    padding: '10px 14px',
    border: 'none',
    borderBottom: '1px solid #f2f2f2',
    background: '#fff',
    cursor: 'pointer',
  },
  itemNonLu: { background: '#F4FAF6' },
  point: { width: 7, height: 7, borderRadius: '50%', background: '#1E8449', flexShrink: 0 },
  message: { fontSize: 11.5, color: '#555', marginTop: 3, lineHeight: 1.35 },
  date: { fontSize: 10, color: '#aaa', marginTop: 4 },
};
