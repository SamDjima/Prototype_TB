// Bouton « Exporter » contextuel (lot E) : placé dans les actions de l'en-tête de page,
// il propose Excel, CSV et PDF (impression du navigateur) avec les filtres courants.
// Affiché seulement pour les profils ayant registre:export (Admin, DG, DSO).
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useAuth } from '../auth/AuthContext';
import { exportsApi, type JeuExport, type ParametresExport } from '../api/exports';
import { Icone } from './Icones';
import { useToast } from './toastContexte';
import { t } from '../i18n';

export function BoutonExporter({ jeu, titre, parametres, pdf = true, csv = true, classe = 'ep-principal' }: {
  jeu: JeuExport;
  titre: string;                          // titre du document (trace d'impression)
  parametres: () => ParametresExport;     // lu au clic : filtres et liste courants
  pdf?: boolean;
  csv?: boolean;
  classe?: string;                        // style du bouton (en-tête de page par défaut)
}) {
  const { can } = useAuth();
  const toast = useToast();
  const reduit = useReducedMotion();
  const [ouvert, setOuvert] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  // Le menu est rendu dans <body> (l'en-tête de page masque ses débordements), sous le bouton.
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);

  const placer = () => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setPos({ top: r.bottom + 6, right: window.innerWidth - r.right });
  };
  const basculer = () => {
    if (ouvert) { setOuvert(false); return; }
    placer();
    setOuvert(true);
  };

  useEffect(() => {
    if (!ouvert) return;
    const fermer = (e: MouseEvent) => {
      const cible = e.target as Node;
      if (!ref.current?.contains(cible) && !menuRef.current?.contains(cible)) setOuvert(false);
    };
    const echap = (e: KeyboardEvent) => { if (e.key === 'Escape') setOuvert(false); };
    // Défilement ou redimensionnement : le menu suit le bouton.
    const suivre = () => {
      const r = ref.current?.getBoundingClientRect();
      if (r) setPos({ top: r.bottom + 6, right: window.innerWidth - r.right });
    };
    document.addEventListener('mousedown', fermer);
    document.addEventListener('keydown', echap);
    window.addEventListener('resize', suivre);
    window.addEventListener('scroll', suivre, true);
    return () => {
      document.removeEventListener('mousedown', fermer);
      document.removeEventListener('keydown', echap);
      window.removeEventListener('resize', suivre);
      window.removeEventListener('scroll', suivre, true);
    };
  }, [ouvert]);

  if (!can('registre:export')) return null;

  const fichier = async (format: 'xlsx' | 'csv') => {
    setOuvert(false);
    setEnCours(true);
    try {
      await exportsApi.telecharger(jeu, format, parametres());
      toast.succes(t('Export téléchargé.'));
    } catch (e) {
      toast.erreur((e as Error).message);
    } finally {
      setEnCours(false);
    }
  };
  const imprimer = () => {
    setOuvert(false);
    const p = parametres();
    exportsApi.journaliserImpression(jeu, titre, p.filtres, p.ids?.length);
    // Laisse le menu se fermer avant d'ouvrir la boîte d'impression.
    setTimeout(() => window.print(), 50);
  };

  return (
    <div className="bx" ref={ref}>
      <button type="button" className={classe} aria-haspopup="menu" aria-expanded={ouvert}
        disabled={enCours} onClick={basculer}>
        <Icone nom="telecharger" taille={15} /> {enCours ? t('Export en cours…') : t('Exporter')}
      </button>
      {createPortal(<AnimatePresence>
        {ouvert && pos && (
          <motion.div className="bx-menu" role="menu" ref={menuRef} style={{ top: pos.top, right: pos.right }}
            initial={reduit ? false : { opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }}
            exit={reduit ? undefined : { opacity: 0, y: -4 }} transition={{ duration: 0.15 }}>
            <button type="button" role="menuitem" onClick={() => fichier('xlsx')}>
              <Icone nom="telecharger" taille={14} /> <span><strong>{t('Excel (.xlsx)')}</strong><small>{t('Plusieurs onglets, montants en USD')}</small></span>
            </button>
            {csv && (
              <button type="button" role="menuitem" onClick={() => fichier('csv')}>
                <Icone nom="telecharger" taille={14} /> <span><strong>{t('CSV')}</strong><small>{t('Liste principale, séparateur « ; »')}</small></span>
              </button>
            )}
            {pdf && (
              <button type="button" role="menuitem" onClick={imprimer}>
                <Icone nom="imprimer" taille={14} /> <span><strong>{t('PDF (impression)')}</strong><small>{t('Page affichée, via « Enregistrer en PDF »')}</small></span>
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>, document.body)}
    </div>
  );
}
