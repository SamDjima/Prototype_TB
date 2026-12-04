import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import type { Permission } from '../auth/types';
import { ROLE_LABELS } from '../auth/types';

interface NavItem {
  to: string;
  label: string;
  icone: string;
  // L'onglet est actif si l'utilisateur a au moins une de ces permissions (ou aucune requise).
  anyOf?: Permission[];
}

// Sidebar verticale (briefing §1). Les items non autorisés sont grisés, pas masqués.
const NAV: NavItem[] = [
  { to: '/', label: 'Accueil', icone: '🏠', anyOf: ['dashboard:read'] },
  { to: '/registre', label: 'Registre', icone: '📋', anyOf: ['registre:read'] },
  { to: '/declarer', label: 'Déclarer', icone: '📝', anyOf: ['projet:create'] },
  {
    to: '/suivi',
    label: 'Suivi',
    icone: '📊',
    anyOf: ['suivi:create', 'suivi:validate:entite', 'suivi:validate:dso'],
  },
  {
    to: '/admin',
    label: 'Administration',
    icone: '⚙️',
    anyOf: ['admin:dashboard', 'admin:users', 'referentiel:manage', 'admin:entites'],
  },
];

export function Layout() {
  const { user, logout, can } = useAuth();
  const [replie, setReplie] = useState(false);
  if (!user) return null;

  const L = replie ? 64 : 228;
  const roleLabel = ROLE_LABELS[user.role] ?? user.role;

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: '#F8FAFC' }}>
      {/* Sidebar verticale fixe */}
      <aside className="app-sidebar" style={{ ...S.sidebar, width: L }}>
        <div>
          {/* En-tête : logo + marque */}
          <div style={S.brand}>
            <div style={S.logo}>AG</div>
            {!replie && (
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: '#fff', letterSpacing: '0.5px' }}>AGADEV</div>
                <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.7)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  Registre Climat · Gabon
                </div>
              </div>
            )}
          </div>
          
          <button style={S.toggle} onClick={() => setReplie((r) => !r)} title={replie ? 'Déplier la barre latérale' : 'Replier la barre latérale'}>
            {replie ? '»' : '«'}
          </button>

          <div style={S.sep} />

          {/* Navigation */}
          <nav style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {NAV.map((n) => {
              const autorise = !n.anyOf || n.anyOf.some((p) => can(p));
              if (!autorise) return null;
              return (
                <NavLink
                  key={n.to}
                  to={n.to}
                  end={n.to === '/'}
                  style={({ isActive }) => ({ ...S.item, ...(isActive ? S.itemActive : {}) })}
                  title={n.label}
                >
                  <span style={S.icone}>{n.icone}</span>
                  {!replie && <span style={{ fontWeight: 500 }}>{n.label}</span>}
                </NavLink>
              );
            })}
          </nav>
        </div>

        {/* Bas : notifications + utilisateur + déconnexion */}
        <div>
          <div style={S.sep} />
          <div style={S.notifStatic} title="Notifications — actif pour alertes de suivi">
            <span style={{ fontSize: 15, width: 18, textAlign: 'center' }}>🔔</span>
            {!replie && <span>Notifications</span>}
          </div>
          <div style={S.userCard}>
            <div style={S.avatar}>{user.prenom?.[0] ?? '?'}{user.nom?.[0] ?? ''}</div>
            {!replie && (
              <div style={{ overflow: 'hidden', minWidth: 0 }}>
                <div style={{ fontSize: 12, color: '#fff', fontWeight: 600, whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>
                  {user.prenom} {user.nom}
                </div>
                <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.7)', whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>
                  {roleLabel}
                </div>
              </div>
            )}
          </div>
          <button style={S.logoutBtn} onClick={logout} title="Déconnexion">
            <span>🚪</span>
            {!replie && <span style={{ marginLeft: 8 }}>Déconnexion</span>}
          </button>
        </div>
      </aside>

      {/* Zone de contenu principale (scroll vertical) */}
      <main className="app-main" style={{ flex: 1, minWidth: 0, padding: '1.25rem 2rem', overflowY: 'auto', height: '100vh', width: '100%' }}>
        <div style={{ width: '100%' }}>
          <Outlet />
          <div style={{ textAlign: 'center', fontSize: 11, color: '#94a3b8', marginTop: 32, paddingBottom: 16 }}>
            AGADEV — Registre national déclaratif du financement climatique · République Gabonaise
          </div>
        </div>
      </main>
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  sidebar: {
    background: 'linear-gradient(180deg, #0B2B3E 0%, #13405C 50%, #1A5276 100%)',
    borderRight: '1px solid rgba(255,255,255,0.08)',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between',
    padding: '16px 12px',
    position: 'sticky',
    top: 0,
    height: '100vh',
    transition: 'width .15s cubic-bezier(0.4, 0, 0.2, 1)',
    flexShrink: 0,
    zIndex: 20,
  },
  brand: { display: 'flex', alignItems: 'center', gap: 10, padding: '4px 6px' },
  logo: {
    width: 36, height: 36, background: 'linear-gradient(135deg, #1E8449 0%, #1A5276 100%)', borderRadius: 8,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    color: '#fff', fontWeight: 800, fontSize: 13, border: '1px solid rgba(255,255,255,0.3)', flexShrink: 0,
    boxShadow: '0 2px 6px rgba(0,0,0,0.2)',
  },
  toggle: {
    marginTop: 10, width: '100%', background: 'rgba(255,255,255,0.08)', color: 'rgba(255,255,255,0.85)',
    border: '1px solid rgba(255,255,255,0.12)', borderRadius: 6, padding: '3px 0', cursor: 'pointer', fontSize: 11,
  },
  sep: { height: 1, background: 'rgba(255,255,255,0.12)', margin: '12px 0' },
  item: {
    display: 'flex', alignItems: 'center', gap: 11, padding: '8px 12px', borderRadius: 8,
    fontSize: 13, color: 'rgba(255,255,255,0.82)', textDecoration: 'none', fontWeight: 500,
    whiteSpace: 'nowrap', cursor: 'pointer', border: '1px solid transparent',
  },
  itemActive: {
    background: 'rgba(30, 132, 73, 0.9)', color: '#fff', fontWeight: 600,
    border: '1px solid rgba(255,255,255,0.2)',
    boxShadow: '0 2px 6px rgba(0,0,0,0.12)',
  },
  itemDisabled: { color: 'rgba(255,255,255,0.35)', cursor: 'not-allowed' },
  icone: { fontSize: 15, width: 18, textAlign: 'center' },
  notifStatic: {
    display: 'flex', alignItems: 'center', gap: 11, padding: '8px 12px',
    fontSize: 12, color: 'rgba(255,255,255,0.6)', cursor: 'default', userSelect: 'none',
  },
  userCard: {
    display: 'flex', alignItems: 'center', gap: 9, padding: '8px 10px',
    background: 'rgba(255,255,255,0.06)', borderRadius: 8, marginTop: 6,
    border: '1px solid rgba(255,255,255,0.08)',
  },
  avatar: {
    width: 28, height: 28, borderRadius: '50%', background: 'linear-gradient(135deg, #1E8449, #27AE60)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    color: '#fff', fontSize: 11, fontWeight: 700, flexShrink: 0, textTransform: 'uppercase',
  },
  logoutBtn: {
    marginTop: 8, width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center',
    background: 'transparent', color: 'rgba(255,255,255,0.85)', border: '1px solid rgba(255,255,255,0.25)',
    borderRadius: 8, padding: '7px 10px', cursor: 'pointer', fontSize: 12, fontWeight: 500,
  },
};
