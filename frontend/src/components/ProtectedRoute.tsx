import { Navigate } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useAuth } from '../auth/AuthContext';
import type { Permission } from '../auth/types';

interface Props {
  children: ReactNode;
  permission?: Permission;
}

// Garde de route : exige une session, et optionnellement une permission RBAC.
export function ProtectedRoute({ children, permission }: Props) {
  const { user, loading, can } = useAuth();

  if (loading) {
    return <div style={{ padding: '2rem', color: '#888' }}>Chargement…</div>;
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (permission && !can(permission)) {
    return (
      <div style={{ padding: '2rem', textAlign: 'center', color: '#922B21' }}>
        Accès refusé pour ce profil.
      </div>
    );
  }
  return <>{children}</>;
}
