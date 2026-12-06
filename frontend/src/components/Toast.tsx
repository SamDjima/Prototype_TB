import { createContext, useCallback, useContext, useRef, useState } from 'react';
import { Icone, type NomIcone } from './Icones';
import { t } from '../i18n';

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
    setToasts((tx) => [...tx, { id, type, message }]);
    setTimeout(() => setToasts((tx) => tx.filter((x) => x.id !== id)), type === 'erreur' ? 5000 : 3000);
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
        {toasts.map((tx) => (
          <div key={tx.id} className="toast-entree" role="status" style={S.toast}>
            <span style={{ ...S.toastIcone, ...COULEUR[tx.type] }}><Icone nom={ICONE[tx.type]} taille={16} /></span>
            <span>{tx.message}</span>
          </div>
        ))}
      </div>

      {/* Modale de confirmation */}
      {confirm && (
        <div style={S.overlay} onClick={() => fermer(false)}>
          <div className="toast-entree" role="dialog" aria-modal="true" aria-labelledby="modale-titre" style={S.modale} onClick={(e) => e.stopPropagation()}>
            <span style={{ ...S.modaleIcone, color: confirm.danger ? '#B42318' : '#0E7490', background: confirm.danger ? '#FEE4E2' : '#DFF6FB' }}>
              <Icone nom={confirm.danger ? 'alerte' : 'info'} taille={22} />
            </span>
            <div id="modale-titre" style={{ fontSize: 17, fontWeight: 800, color: '#101828', margin: '14px 0 6px' }}>
              {confirm.titre ?? t('Confirmation')}
            </div>
            <div style={{ fontSize: 13.5, color: '#475467', lineHeight: 1.55 }}>{confirm.message}</div>
            {confirm.champMotif && (
              <div style={{ marginTop: 12 }}>
                <label style={{ fontSize: 12, color: '#475467', fontWeight: 600 }}>
                  {confirm.motifLabel ?? t('Motif (traçabilité — obligatoire)')} <span style={{ color: '#D92D20' }}>*</span>
                </label>
                <textarea
                  autoFocus
                  style={S.motif}
                  value={motif}
                  onChange={(e) => setMotif(e.target.value)}
                  placeholder={t('Au moins 3 caractères…')}
                />
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 20 }}>
              <button style={S.annuler} onClick={() => fermer(false)}>{t('Annuler')}</button>
              <button
                style={{ ...S.confirmer, background: confirm.danger ? '#D92D20' : '#0E7490', opacity: confirm.champMotif && motif.trim().length < 3 ? 0.5 : 1 }}
                onClick={() => fermer(true)}
              >
                {confirm.labelConfirmer ?? t('Confirmer')}
              </button>
            </div>
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}

const COULEUR: Record<ToastType, React.CSSProperties> = {
  succes: { background: '#DCFAE6', color: '#067647' },
  erreur: { background: '#FEE4E2', color: '#B42318' },
  info: { background: '#DFF6FB', color: '#0E7490' },
};
const ICONE: Record<ToastType, NomIcone> = { succes: 'coche', erreur: 'alerte', info: 'info' };

const S: Record<string, React.CSSProperties> = {
  pile: { position: 'fixed', top: 18, right: 18, display: 'flex', flexDirection: 'column', gap: 10, zIndex: 1100 },
  toast: {
    display: 'flex', alignItems: 'center', gap: 12, color: '#101828', padding: '10px 16px 10px 10px', background: '#fff',
    borderRadius: 16, fontSize: 13, fontWeight: 600, border: '1px solid #E6ECEA', boxShadow: '0 12px 32px rgba(10,42,47,.16)', maxWidth: 400,
  },
  toastIcone: { width: 32, height: 32, borderRadius: 10, display: 'grid', placeItems: 'center', flexShrink: 0 },
  overlay: {
    position: 'fixed', inset: 0, background: 'rgba(10,42,47,.36)', backdropFilter: 'blur(3px)', display: 'flex',
    alignItems: 'center', justifyContent: 'center', zIndex: 1101,
  },
  modale: { background: '#fff', borderRadius: 22, padding: '24px 26px', width: 'min(460px, 92vw)', boxShadow: '0 24px 60px rgba(10,42,47,.28)' },
  modaleIcone: { width: 46, height: 46, borderRadius: 14, display: 'grid', placeItems: 'center' },
  motif: { width: '100%', height: 76, resize: 'vertical', padding: '9px 12px', borderRadius: 12, border: '1px solid #D5DEDB', fontSize: 13, fontFamily: 'inherit', marginTop: 6 },
  annuler: { padding: '10px 18px', borderRadius: 999, border: '1px solid #E6ECEA', background: '#fff', color: '#344054', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' },
  confirmer: { padding: '10px 20px', borderRadius: 999, border: 'none', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' },
};
