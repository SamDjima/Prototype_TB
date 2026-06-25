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
  { to: '/', label: 'Accueil', icone: '🏠' },
  { to: '/registre', label: 'Registre', icone: '📋', anyOf: ['registre:read'] },
  { to: '/declarer', label: 'Déclarer', icone: '📝', anyOf: ['projet:create'] },
  {
    to: '/suivi',
    label: 'Suivi',
    icone: '📊',
    anyOf: ['suivi:create', 'suivi:validate:pf', 'suivi:validate:dso'],
  },
  {
    to: '/entites',
    label: 'Entités',
    icone: '🏢',
    anyOf: ['entite:create', 'entite:manage', 'entite:edit:own', 'entite:validate'],
  },
  {
    to: '/admin',
    label: 'Administration',
    icone: '⚙️',
    anyOf: ['admin:dashboard', 'admin:users', 'referentiel:manage'],
  },
];

export function Layout() {
  const { user, logout, can } = useAuth();
  const [replie, setReplie] = useState(false);
  if (!user) return null;

  const L = replie ? 60 : 220;
  const roleLabel = ROLE_LABELS[user.role] ?? user.role;

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: '#F4F6F8' }}>
      {/* Sidebar verticale fixe */}
      <aside className="app-sidebar" style={{ ...S.sidebar, width: L }}>
        <div>
          {/* En-tête : logo + bascule */}
          <div style={S.brand}>
            <div style={S.logo}>AG</div>
            {!replie && (
              <div>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#fff' }}>AGADEV</div>
                <div style={{ fontSize: 9, color: 'rgba(255,255,255,.7)' }}>Financement climatique</div>
              </div>
            )}
          </div>
          <button style={S.toggle} onClick={() => setReplie((r) => !r)} title={replie ? 'Déplier' : 'Replier'}>
            {replie ? '»' : '«'}
          </button>

          <div style={S.sep} />

          {/* Navigation */}
          <nav style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            {NAV.map((n) => {
              const autorise = !n.anyOf || n.anyOf.some((p) => can(p));
              if (!autorise) {
                return (
                  <div key={n.to} style={{ ...S.item, ...S.itemDisabled }} title={`${n.label} — accès non autorisé`}>
                    <span style={S.icone}>{n.icone}</span>
                    {!replie && <span>{n.label}</span>}
                  </div>
                );
              }
              return (
                <NavLink
                  key={n.to}
                  to={n.to}
                  end={n.to === '/'}
                  style={({ isActive }) => ({ ...S.item, ...(isActive ? S.itemActive : {}) })}
                  title={n.label}
                >
                  <span style={S.icone}>{n.icone}</span>
                  {!replie && <span>{n.label}</span>}
                </NavLink>
              );
            })}
          </nav>
        </div>

        {/* Bas : notifications + utilisateur + déconnexion */}
        <div>
          <div style={S.sep} />
          {/* Badge Notifications statique (non cliquable) — le drawer est désactivé jusqu'à la Phase 2c. */}
          <div style={S.notifStatic} title="Notifications — disponible en Phase 2c">
            <span style={{ fontSize: 16, width: 18, textAlign: 'center' }}>🔔</span>
            {!replie && <span>Notifications</span>}
          </div>
          <div style={S.user}>
            <div style={S.avatar}>{user.prenom?.[0] ?? '?'}{user.nom?.[0] ?? ''}</div>
            {!replie && (
              <div style={{ overflow: 'hidden' }}>
                <div style={{ fontSize: 12, color: '#fff', fontWeight: 600, whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>
                  {user.prenom} {user.nom}
                </div>
                <div style={{ fontSize: 10, color: 'rgba(255,255,255,.7)' }}>{roleLabel}</div>
              </div>
            )}
          </div>
          <button style={S.logoutBtn} onClick={logout} title="Déconnexion">
            🚪{!replie && <span style={{ marginLeft: 8 }}>Déconnexion</span>}
          </button>
        </div>
      </aside>

      {/* Zone de contenu principale (scroll vertical) */}
      <main className="app-main" style={{ flex: 1, minWidth: 0, padding: '1.25rem', overflowY: 'auto', height: '100vh' }}>
        <div style={{ width: '100%' }}>
          <Outlet />
          <div style={{ textAlign: 'center', fontSize: 11, color: '#aaa', marginTop: 20 }}>
            AGADEV · Données de démonstration
          </div>
        </div>
      </main>
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  sidebar: {
    background: 'linear-gradient(180deg,#1A5276 0%,#13405c 100%)',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between',
    padding: '14px 10px',
    position: 'sticky',
    top: 0,
    height: '100vh',
    transition: 'width .15s ease',
    flexShrink: 0,
  },
  brand: { display: 'flex', alignItems: 'center', gap: 10, padding: '2px 6px' },
  logo: {
    width: 36, height: 36, background: 'rgba(255,255,255,.2)', borderRadius: 8,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    color: '#fff', fontWeight: 700, border: '1px solid rgba(255,255,255,.3)', flexShrink: 0,
  },
  toggle: {
    marginTop: 8, width: '100%', background: 'rgba(255,255,255,.1)', color: '#fff',
    border: 'none', borderRadius: 6, padding: '2px 0', cursor: 'pointer', fontSize: 12,
  },
  sep: { height: 1, background: 'rgba(255,255,255,.15)', margin: '12px 0' },
  item: {
    display: 'flex', alignItems: 'center', gap: 11, padding: '9px 11px', borderRadius: 8,
    fontSize: 13, color: 'rgba(255,255,255,.85)', textDecoration: 'none', fontWeight: 500,
    whiteSpace: 'nowrap', cursor: 'pointer',
  },
  itemActive: { background: '#1E8449', color: '#fff', fontWeight: 700 },
  itemDisabled: { color: 'rgba(255,255,255,.35)', cursor: 'not-allowed' },
  icone: { fontSize: 15, width: 18, textAlign: 'center' },
  notifStatic: { display: 'flex', alignItems: 'center', gap: 11, padding: '9px 11px', fontSize: 12, color: 'rgba(255,255,255,.55)', cursor: 'default', userSelect: 'none' },
  user: { display: 'flex', alignItems: 'center', gap: 9, padding: '6px', marginTop: 4 },
  avatar: {
    width: 30, height: 30, borderRadius: '50%', background: 'rgba(255,255,255,.2)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    color: '#fff', fontSize: 11, fontWeight: 700, flexShrink: 0, textTransform: 'uppercase',
  },
  logoutBtn: {
    marginTop: 8, width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center',
    background: 'transparent', color: '#fff', border: '1px solid rgba(255,255,255,.35)',
    borderRadius: 8, padding: '8px 10px', cursor: 'pointer', fontSize: 12,
  },
};
