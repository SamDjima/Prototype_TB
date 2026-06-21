import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import type { Permission } from '../auth/types';
import { NotificationBell } from './NotificationBell';

interface NavItem {
  to: string;
  label: string;
  // L'onglet s'affiche si l'utilisateur a au moins une de ces permissions (ou aucune requise).
  anyOf?: Permission[];
}

const NAV: NavItem[] = [
  { to: '/', label: "Vue d'ensemble" },
  { to: '/registre', label: 'Registre', anyOf: ['registre:read'] },
  { to: '/declarer', label: 'Déclarer un projet', anyOf: ['projet:create'] },
  {
    to: '/suivi',
    label: 'Suivi trimestriel',
    anyOf: ['suivi:create', 'suivi:validate:tech', 'suivi:validate:dso'],
  },
  {
    to: '/entites',
    label: 'Entités',
    anyOf: ['institution:create', 'entite:manage', 'entite:validate'],
  },
  {
    to: '/admin',
    label: 'Administration',
    anyOf: ['admin:dashboard', 'admin:users', 'referentiel:manage'],
  },
];

export function Layout() {
  const { user, logout, can } = useAuth();
  if (!user) return null;

  return (
    <div style={{ background: '#F4F6F8', minHeight: '100vh', padding: '1.25rem' }}>
      <div style={{ maxWidth: 1100, margin: '0 auto' }}>
        {/* Topbar */}
        <div style={S.topbar}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={S.logo}>AG</div>
            <div>
              <div style={{ fontSize: 15, fontWeight: 600, color: '#fff' }}>
                Financement climatique
              </div>
              <div style={{ fontSize: 11, color: 'rgba(255,255,255,.75)' }}>
                AGADEV · Autorité Nationale Désignée · Gabon
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <NotificationBell />
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 12, color: '#fff', fontWeight: 500 }}>
                {user.prenom} {user.nom}
              </div>
              <div style={{ fontSize: 10, color: 'rgba(255,255,255,.7)' }}>{user.fonction}</div>
            </div>
            <span style={S.badge}>{user.badge}</span>
            <button style={S.logoutBtn} onClick={logout}>
              Déconnexion
            </button>
          </div>
        </div>

        {/* Navigation */}
        <nav style={S.nav}>
          {NAV.filter((n) => !n.anyOf || n.anyOf.some((p) => can(p))).map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.to === '/'}
              style={({ isActive }) => ({ ...S.navBtn, ...(isActive ? S.navBtnActive : {}) })}
            >
              {n.label}
            </NavLink>
          ))}
        </nav>

        <Outlet />

        <div style={{ textAlign: 'center', fontSize: 11, color: '#aaa', marginTop: 20 }}>
          AGADEV · Phase 2b · Données de démonstration
        </div>
      </div>
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  topbar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '.85rem 1.5rem',
    background: 'linear-gradient(135deg,#1A5276 0%,#1E8449 100%)',
    borderRadius: 12,
    marginBottom: '.75rem',
  },
  logo: {
    width: 40,
    height: 40,
    background: 'rgba(255,255,255,.2)',
    borderRadius: 8,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: '#fff',
    fontWeight: 600,
    border: '1px solid rgba(255,255,255,.3)',
  },
  badge: {
    fontSize: 10,
    padding: '3px 12px',
    borderRadius: 20,
    fontWeight: 600,
    background: 'rgba(255,255,255,.2)',
    color: '#fff',
  },
  logoutBtn: {
    fontSize: 11,
    padding: '5px 12px',
    borderRadius: 8,
    border: '1px solid rgba(255,255,255,.4)',
    background: 'transparent',
    color: '#fff',
    cursor: 'pointer',
  },
  nav: {
    display: 'flex',
    gap: 4,
    marginBottom: '.75rem',
    background: '#fff',
    border: '1px solid #e0e0e0',
    borderRadius: 12,
    padding: 5,
  },
  navBtn: {
    padding: '8px 16px',
    borderRadius: 8,
    fontSize: 13,
    color: '#666',
    textDecoration: 'none',
    fontWeight: 500,
  },
  navBtnActive: {
    background: '#EBF5FB',
    color: '#1A5276',
    fontWeight: 600,
  },
};
