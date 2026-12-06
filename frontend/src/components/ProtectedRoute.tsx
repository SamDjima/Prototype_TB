import { Navigate } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useAuth } from '../auth/AuthContext';
import type { Permission } from '../auth/types';
import { t } from '../i18n';

interface Props {
  children: ReactNode;
  permission?: Permission;
  // Alternative à `permission` : l'accès est accordé si l'utilisateur détient
  // au moins une des permissions listées.
  anyOf?: Permission[];
}

// Garde de route : exige une session, et optionnellement une permission RBAC
// (soit `permission` exacte, soit au moins une de `anyOf`).
export function ProtectedRoute({ children, permission, anyOf }: Props) {
  const { user, loading, can } = useAuth();

  if (loading) {
    return <div style={{ padding: '2rem', color: '#888' }}>{t('Chargement…')}</div>;
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  const autorise =
    (!permission || can(permission)) && (!anyOf || anyOf.some((p) => can(p)));
  if (!autorise) {
    return (
      <div style={{ padding: '2rem', textAlign: 'center', color: '#D92D20' }}>
        {t('Accès refusé pour ce profil.')}
      </div>
    );
  }
  return <>{children}</>;
}
