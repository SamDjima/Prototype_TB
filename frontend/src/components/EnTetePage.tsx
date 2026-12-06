// En-tête commun des pages : bandeau sombre dégradé (même famille que l'accueil),
// pictogramme, titre, sous-titre et actions. `retour` affiche un lien de retour.
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { Icone, type NomIcone } from './Icones';

export function EnTetePage({ icone, surtitre, titre, sous, actions, retour, children }: {
  icone: NomIcone;
  surtitre?: string;
  titre: ReactNode;
  sous?: ReactNode;
  actions?: ReactNode;
  retour?: { vers: string; libelle: string };
  children?: ReactNode;
}) {
  return (
    <motion.header className="ep" initial={{ y: 8, opacity: 0.6 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.35 }}>
      <svg className="ep-deco" viewBox="0 0 360 120" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">
        <circle cx="300" cy="30" r="46" fill="#FDE68A" opacity=".12" />
        <path d="M120 120c40-34 90-44 140-30s70 6 100-6v36Z" fill="#10B981" opacity=".22" />
        <path d="M200 120c30-22 70-26 100-16s44 4 60-2v18Z" fill="#34D399" opacity=".25" />
        <path d="M300 92c0-16 10-28 28-30-2 18-12 28-28 30Z" fill="#6EE7B7" opacity=".55" />
        <path d="M300 92c6-8 14-14 22-20" stroke="#0A2A2F" strokeOpacity=".4" strokeWidth="1.4" fill="none" />
      </svg>
      {retour && (
        <Link to={retour.vers} className="ep-retour"><Icone nom="chevronG" taille={14} /> {retour.libelle}</Link>
      )}
      <div className="ep-ligne">
        <div className="ep-gauche">
          <span className="ep-icone"><Icone nom={icone} taille={22} /></span>
          <div className="ep-textes">
            {surtitre && <div className="ep-surtitre">{surtitre}</div>}
            <h1 className="ep-titre">{titre}</h1>
            {sous && <div className="ep-sous">{sous}</div>}
          </div>
        </div>
        {actions && <div className="ep-actions">{actions}</div>}
      </div>
      {children && <div className="ep-pied">{children}</div>}
    </motion.header>
  );
}
