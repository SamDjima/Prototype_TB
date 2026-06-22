import { createContext, useCallback, useContext, useRef, useState } from 'react';

// =============================================================================
// Feedback visuel (briefing §P3) : toasts succès/erreur (auto-dismiss 3 s) et
// modale de confirmation pour toute action destructive (avec motif facultatif).
// =============================================================================

type ToastType = 'succes' | 'erreur' | 'info';
interface ToastItem { id: number; type: ToastType; message: string; }

interface ConfirmOptions {
  titre?: string;
  message: string;
  labelConfirmer?: string;
  danger?: boolean;
  champMotif?: boolean;      // affiche un champ « motif » obligatoire
  motifLabel?: string;
}
interface ConfirmResultat { ok: boolean; motif?: string; }
interface ConfirmState extends ConfirmOptions { resolve: (r: ConfirmResultat) => void; }

interface ToastApi {
  succes: (message: string) => void;
  erreur: (message: string) => void;
  info: (message: string) => void;
  confirmer: (opts: ConfirmOptions) => Promise<ConfirmResultat>;
}

const Ctx = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const api = useContext(Ctx);
  if (!api) throw new Error('useToast doit être utilisé dans <ToastProvider>.');
  return api;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [motif, setMotif] = useState('');
  const compteur = useRef(0);

  const pousser = useCallback((type: ToastType, message: string) => {
    const id = ++compteur.current;
    setToasts((t) => [...t, { id, type, message }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), type === 'erreur' ? 5000 : 3000);
  }, []);

  const api: ToastApi = {
    succes: (m) => pousser('succes', m),
    erreur: (m) => pousser('erreur', m),
    info: (m) => pousser('info', m),
    confirmer: (opts) =>
      new Promise<ConfirmResultat>((resolve) => {
        setMotif('');
        setConfirm({ ...opts, resolve });
      }),
  };

  const fermer = (ok: boolean) => {
    if (!confirm) return;
    if (ok && confirm.champMotif && motif.trim().length < 3) return; // motif obligatoire
    confirm.resolve({ ok, motif: motif.trim() || undefined });
    setConfirm(null);
  };

  return (
    <Ctx.Provider value={api}>
      {children}

      {/* Pile de toasts */}
      <div className="no-print" style={S.pile}>
        {toasts.map((t) => (
          <div key={t.id} style={{ ...S.toast, ...COULEUR[t.type] }}>
            <span style={{ fontWeight: 700 }}>{ICONE[t.type]}</span>
            <span>{t.message}</span>
          </div>
        ))}
      </div>

      {/* Modale de confirmation */}
      {confirm && (
        <div style={S.overlay} onClick={() => fermer(false)}>
          <div style={S.modale} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontSize: 15, fontWeight: 700, color: confirm.danger ? '#922B21' : '#1A5276', marginBottom: 8 }}>
              {confirm.titre ?? 'Confirmation'}
            </div>
            <div style={{ fontSize: 13, color: '#555', lineHeight: 1.5 }}>{confirm.message}</div>
            {confirm.champMotif && (
              <div style={{ marginTop: 12 }}>
                <label style={{ fontSize: 11, color: '#666', fontWeight: 600 }}>
                  {confirm.motifLabel ?? 'Motif (traçabilité — obligatoire)'} <span style={{ color: '#922B21' }}>*</span>
                </label>
                <textarea
                  autoFocus
                  style={S.motif}
                  value={motif}
                  onChange={(e) => setMotif(e.target.value)}
                  placeholder="Au moins 3 caractères…"
                />
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
              <button style={S.annuler} onClick={() => fermer(false)}>Annuler</button>
              <button
                style={{ ...S.confirmer, background: confirm.danger ? '#922B21' : '#1A5276', opacity: confirm.champMotif && motif.trim().length < 3 ? 0.5 : 1 }}
                onClick={() => fermer(true)}
              >
                {confirm.labelConfirmer ?? 'Confirmer'}
              </button>
            </div>
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}

const COULEUR: Record<ToastType, React.CSSProperties> = {
  succes: { background: '#1E8449' },
  erreur: { background: '#922B21' },
  info: { background: '#1A5276' },
};
const ICONE: Record<ToastType, string> = { succes: '✓', erreur: '✕', info: 'ℹ' };

const S: Record<string, React.CSSProperties> = {
  pile: { position: 'fixed', top: 16, right: 16, display: 'flex', flexDirection: 'column', gap: 8, zIndex: 1000 },
  toast: {
    display: 'flex', alignItems: 'center', gap: 10, color: '#fff', padding: '10px 16px',
    borderRadius: 8, fontSize: 13, boxShadow: '0 4px 14px rgba(0,0,0,.18)', maxWidth: 380,
  },
  overlay: {
    position: 'fixed', inset: 0, background: 'rgba(0,0,0,.4)', display: 'flex',
    alignItems: 'center', justifyContent: 'center', zIndex: 1001,
  },
  modale: { background: '#fff', borderRadius: 12, padding: '1.25rem 1.5rem', width: 'min(440px, 92vw)', boxShadow: '0 10px 40px rgba(0,0,0,.25)' },
  motif: { width: '100%', height: 64, resize: 'vertical', padding: '7px 10px', borderRadius: 8, border: '1px solid #ddd', fontSize: 12, fontFamily: 'inherit', marginTop: 4 },
  annuler: { padding: '8px 16px', borderRadius: 8, border: '1px solid #ccc', background: '#fff', color: '#555', fontSize: 13, cursor: 'pointer' },
  confirmer: { padding: '8px 18px', borderRadius: 8, border: 'none', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer' },
};
