import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { ToastProvider } from './components/Toast';
import { ProtectedRoute } from './components/ProtectedRoute';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { RegistrePage } from './pages/RegistrePage';
import { FicheProjetPage } from './pages/FicheProjetPage';
import { DeclarerProjetPage } from './pages/DeclarerProjetPage';
import { SuiviPage } from './pages/SuiviPage';
import { SuiviDetailPage } from './pages/SuiviDetailPage';
import { AdminPage } from './pages/AdminPage';
import { BilanPage } from './pages/BilanPage';
import { ImportPage } from './pages/ImportPage';
import { NnoListePage, NnoDemandePage, NnoLettrePage } from './pages/NnoPages';
import { VerificationPage } from './pages/VerificationPage';

// Accueil : tableau de bord si le profil y a droit ; sinon (Consultation) le registre.
function Accueil() {
  const { can } = useAuth();
  return can('dashboard:read') ? <DashboardPage /> : <Navigate to="/registre" replace />;
}

export default function App() {
  return (
    <AuthProvider>
      <ToastProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          {/* Vérification publique d'une lettre de NNO (QR code) : sans connexion. */}
          <Route path="/verifier/:code" element={<VerificationPage />} />
          {/* Lettre NNO imprimable : hors gabarit (impression A4). */}
          <Route
            path="/nno/:id/lettre"
            element={
              <ProtectedRoute anyOf={['nno:manage', 'nno:sign']}>
                <NnoLettrePage />
              </ProtectedRoute>
            }
          />
          <Route
            element={
              <ProtectedRoute permission="registre:read">
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route path="/" element={<Accueil />} />
            <Route
              path="/registre"
              element={
                <ProtectedRoute permission="registre:read">
                  <RegistrePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/projets/:id"
              element={
                <ProtectedRoute permission="registre:read">
                  <FicheProjetPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/declarer"
              element={
                <ProtectedRoute permission="projet:create">
                  <DeclarerProjetPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/suivi"
              element={
                <ProtectedRoute permission="registre:read">
                  <SuiviPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/suivi/:id"
              element={
                <ProtectedRoute permission="registre:read">
                  <SuiviDetailPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/nno"
              element={
                <ProtectedRoute anyOf={['nno:request', 'nno:manage', 'nno:read']}>
                  <NnoListePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/nno/:id"
              element={
                <ProtectedRoute anyOf={['nno:request', 'nno:manage', 'nno:read']}>
                  <NnoDemandePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/import"
              element={
                <ProtectedRoute anyOf={['projet:import']}>
                  <ImportPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/bilan"
              element={
                <ProtectedRoute anyOf={['bilan:read', 'bilan:read:own']}>
                  <BilanPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin"
              element={
                <ProtectedRoute anyOf={['admin:dashboard', 'admin:entites', 'referentiel:manage', 'redd:manage']}>
                  <AdminPage />
                </ProtectedRoute>
              }
            />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
      </ToastProvider>
    </AuthProvider>
  );
}
