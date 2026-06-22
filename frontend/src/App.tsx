import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './auth/AuthContext';
import { ToastProvider } from './components/Toast';
import { ProtectedRoute } from './components/ProtectedRoute';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { RegistrePage } from './pages/RegistrePage';
import { FicheProjetPage } from './pages/FicheProjetPage';
import { DeclarerProjetPage } from './pages/DeclarerProjetPage';
import { SuiviPage } from './pages/SuiviPage';
import { EntitesPage } from './pages/EntitesPage';
import { AdminPage } from './pages/AdminPage';

export default function App() {
  return (
    <AuthProvider>
      <ToastProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            element={
              <ProtectedRoute permission="dashboard:read">
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route path="/" element={<DashboardPage />} />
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
              path="/entites"
              element={
                <ProtectedRoute permission="registre:read">
                  <EntitesPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin"
              element={
                <ProtectedRoute permission="admin:dashboard">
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
