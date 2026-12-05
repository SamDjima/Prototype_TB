import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { MotionConfig, motion } from 'motion/react';
import { useAuth } from '../auth/AuthContext';
import type { Permission } from '../auth/types';
import { ROLE_LABELS } from '../auth/types';
import { NotificationBell } from './NotificationBell';
import { Icone, type NomIcone } from './Icones';
import { TachesProvider } from './Taches';
import { useTaches } from './tachesContexte';
import '../styles/gabarit.css';

interface NavItem {
  to: string;
  label: string;
  icone: NomIcone;
  // L'onglet est visible si l'utilisateur a au moins une de ces permissions (ou aucune requise).
  anyOf?: Permission[];
}

// Barre latérale verticale. Le grisage / masquage n'est que du confort : le contrôle
// d'accès réel reste côté serveur.
const NAV: NavItem[] = [
  { to: '/', label: 'Accueil', icone: 'accueil', anyOf: ['dashboard:read'] },
  { to: '/registre', label: 'Registre', icone: 'registre', anyOf: ['registre:read'] },
  { to: '/declarer', label: 'Déclarer', icone: 'declarer', anyOf: ['projet:create'] },
  { to: '/suivi', label: 'Mises à jour', icone: 'maj', anyOf: ['registre:read'] },
  { to: '/nno', label: 'Demandes NNO', icone: 'nno', anyOf: ['nno:request', 'nno:manage'] },
  {
    to: '/admin', label: 'Administration', icone: 'admin',
    anyOf: ['admin:dashboard', 'admin:users', 'referentiel:manage', 'admin:entites', 'redd:manage'],
  },
];

export function Layout() {
  const { user } = useAuth();
  if (!user) return null;
  // Motion respecte la préférence système « réduire les animations » (WCAG 2.3.3).
  return (
    <MotionConfig reducedMotion="user">
      <TachesProvider>
        <Gabarit />
      </TachesProvider>
    </MotionConfig>
  );
}

function Gabarit() {
  const { user, logout, can } = useAuth();
  const { total, critiques, ouvrir } = useTaches();
  const [replie, setReplie] = useState(false);
  if (!user) return null;
  const roleLabel = ROLE_LABELS[user.role] ?? user.role;

  return (
    <div className={`g-app${replie ? ' g-replie' : ''}`}>
      <aside className="app-sidebar g-sidebar">
        <div className="g-haut">
          <div className="g-marque">
            <LogoAnd />
            {!replie && (
              <div className="g-marque-texte">
                <div className="g-marque-nom">AND</div>
                <div className="g-marque-sous">Registre Climat · Gabon</div>
              </div>
            )}
            <button className="g-replier" onClick={() => setReplie((r) => !r)}
              title={replie ? 'Déplier la barre latérale' : 'Replier la barre latérale'}
              aria-label={replie ? 'Déplier la barre latérale' : 'Replier la barre latérale'}>
              <Icone nom={replie ? 'chevronD' : 'chevronG'} taille={14} />
            </button>
          </div>

          {/* File de travail : ouvre le panneau « À traiter ». */}
          <button className={`g-taches${total ? '' : ' g-taches-vide'}`} onClick={() => ouvrir()} title="À traiter"
            aria-label={`À traiter : ${total} élément(s)`}>
            <span className="g-taches-icone">
              <Icone nom="taches" />
              {total > 0 && replie && <span className={`g-pastille${critiques ? ' g-pastille-rouge' : ''}`}>{total > 99 ? '99+' : total}</span>}
            </span>
            {!replie && (
              <span className="g-taches-texte">
                <span className="g-taches-titre">À traiter</span>
                <span className="g-taches-sous">{total ? (critiques ? `dont ${critiques} prioritaire(s)` : 'Cliquer pour voir') : 'Rien en attente'}</span>
              </span>
            )}
            {!replie && total > 0 && <span className={`g-compteur${critiques ? ' g-pastille-rouge' : ''}`}>{total > 99 ? '99+' : total}</span>}
          </button>

          {!replie && <div className="g-rubrique">Navigation</div>}
          <nav className="g-nav" aria-label="Navigation principale">
            {NAV.map((n) => {
              const autorise = !n.anyOf || n.anyOf.some((p) => can(p));
              if (!autorise) return null;
              return (
                <NavLink key={n.to} to={n.to} end={n.to === '/'} title={n.label}
                  className={({ isActive }) => `g-item${isActive ? ' g-item-actif' : ''}`}>
                  {({ isActive }) => (
                    <>
                      {isActive && <motion.span layoutId="g-indicateur" className="g-indicateur"
                        transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
                      <span className="g-item-icone"><Icone nom={n.icone} /></span>
                      {!replie && <span className="g-item-libelle">{n.label}</span>}
                    </>
                  )}
                </NavLink>
              );
            })}
          </nav>
        </div>

        <div className="g-bas">
          <NotificationBell replie={replie} />
          <div className="g-utilisateur">
            <div className="g-avatar">{user.prenom?.[0] ?? '?'}{user.nom?.[0] ?? ''}</div>
            {!replie && (
              <div className="g-utilisateur-texte">
                <div className="g-utilisateur-nom">{user.prenom} {user.nom}</div>
                <div className="g-utilisateur-role">{roleLabel}</div>
              </div>
            )}
            <button className="g-sortie" onClick={logout} title="Déconnexion" aria-label="Déconnexion">
              <Icone nom="sortie" taille={16} />
            </button>
          </div>
        </div>
      </aside>

      <main className="app-main g-main">
        <Outlet />
        <footer className="g-pied">AND — Registre national déclaratif du financement climatique · République Gabonaise</footer>
      </main>
    </div>
  );
}

// Monogramme vectoriel : feuille stylisée sur pastille dégradée.
function LogoAnd() {
  return (
    <svg className="g-logo" viewBox="0 0 40 40" width="38" height="38" aria-hidden="true">
      <defs>
        <linearGradient id="g-logo-dg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#34D399" />
          <stop offset="1" stopColor="#0E7490" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="11" fill="url(#g-logo-dg)" />
      <path d="M12 28c0-9 6-15 17-16-1 10-7 16-17 16Z" fill="#fff" opacity=".95" />
      <path d="M12 28c4-5 8-8 13-11" stroke="#0E7490" strokeWidth="1.6" strokeLinecap="round" fill="none" />
    </svg>
  );
}
