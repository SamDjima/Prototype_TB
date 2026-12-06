import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { MotionConfig, motion } from 'motion/react';
import { useAuth } from '../auth/AuthContext';
import type { Permission } from '../auth/types';
import { ROLE_LABELS } from '../auth/types';
import { NotificationBell } from './NotificationBell';
import { LogoAgadev } from './LogoAgadev';
import { Icone, type NomIcone } from './Icones';
import { TachesProvider } from './Taches';
import { useTaches } from './tachesContexte';
import '../styles/gabarit.css';
import { t } from '../i18n';
import { SelecteurLangue } from './SelecteurLangue';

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
  { to: '/', label: t('Accueil'), icone: 'accueil', anyOf: ['dashboard:read'] },
  { to: '/registre', label: t('Registre'), icone: 'registre', anyOf: ['registre:read'] },
  { to: '/declarer', label: t('Déclarer'), icone: 'declarer', anyOf: ['projet:create'] },
  { to: '/suivi', label: t('Mises à jour'), icone: 'maj', anyOf: ['registre:read'] },
  { to: '/nno', label: t('Demandes NNO'), icone: 'nno', anyOf: ['nno:request', 'nno:manage', 'nno:read'] },
  // Bilan semestriel (lot E) : Administrateur, DG et DSO uniquement.
  { to: '/bilan', label: t('Bilan semestriel'), icone: 'tendance', anyOf: ['bilan:read', 'bilan:read:own'] },
  {
    to: '/admin', label: t('Administration'), icone: 'admin',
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
            <LogoAgadev className="g-logo" />
            {!replie && (
              <div className="g-marque-texte">
                <div className="g-marque-nom">AND <span className="g-marque-sep">/</span> {t('AGADEV')}</div>
                <div className="g-marque-sous">{t('Registre Climat · Gabon')}</div>
              </div>
            )}
            <button className="g-replier" onClick={() => setReplie((r) => !r)}
              title={replie ? t('Déplier la barre latérale') : t('Replier la barre latérale')}
              aria-label={replie ? t('Déplier la barre latérale') : t('Replier la barre latérale')}>
              <Icone nom={replie ? 'chevronD' : 'chevronG'} taille={14} />
            </button>
          </div>

          {/* File de travail : ouvre le panneau « À traiter ». */}
          <button className={`g-taches${total ? '' : ' g-taches-vide'}`} onClick={() => ouvrir()} title={t('À traiter')}
            aria-label={t('À traiter : {total} élément(s)', { total })}>
            <span className="g-taches-icone">
              <Icone nom="taches" />
              {total > 0 && replie && <span className={`g-pastille${critiques ? ' g-pastille-rouge' : ''}`}>{total > 99 ? '99+' : total}</span>}
            </span>
            {!replie && (
              <span className="g-taches-texte">
                <span className="g-taches-titre">{t('À traiter')}</span>
                <span className="g-taches-sous">{total ? (critiques ? t('dont {n} prioritaire(s)', { n: critiques }) : t('Cliquer pour voir')) : t('Rien en attente')}</span>
              </span>
            )}
            {!replie && total > 0 && <span className={`g-compteur${critiques ? ' g-pastille-rouge' : ''}`}>{total > 99 ? '99+' : total}</span>}
          </button>

          {!replie && <div className="g-rubrique">{t('Navigation')}</div>}
          <nav className="g-nav" aria-label={t('Navigation principale')}>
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
          <div style={{ display: 'flex', justifyContent: replie ? 'center' : 'flex-start', padding: replie ? '0 0 6px' : '0 4px 8px' }}>
            <SelecteurLangue sombre compact={replie} />
          </div>
          <NotificationBell replie={replie} />
          <div className="g-utilisateur">
            <div className="g-avatar">{user.prenom?.[0] ?? '?'}{user.nom?.[0] ?? ''}</div>
            {!replie && (
              <div className="g-utilisateur-texte">
                <div className="g-utilisateur-nom">{user.prenom} {user.nom}</div>
                <div className="g-utilisateur-role">{roleLabel}</div>
              </div>
            )}
            <button className="g-sortie" onClick={logout} title={t('Déconnexion')} aria-label={t('Déconnexion')}>
              <Icone nom="sortie" taille={16} />
            </button>
          </div>
        </div>
      </aside>

      <main className="app-main g-main">
        <Outlet />
        <footer className="g-pied">{t('AND — Registre national déclaratif du financement climatique · République Gabonaise')}</footer>
      </main>
    </div>
  );
}
