import { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { ThemeProvider } from './context/ThemeContext.jsx';
import { Layout } from './components/Layout.jsx';
import { LandingPage } from './pages/LandingPage.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { RegisterPage } from './pages/RegisterPage.jsx';

const RequesterPage = lazy(() =>
  import('./pages/RequesterPage.jsx').then((m) => ({ default: m.RequesterPage }))
);
const DriverPage = lazy(() =>
  import('./pages/DriverPage.jsx').then((m) => ({ default: m.DriverPage }))
);
const HospitalPage = lazy(() =>
  import('./pages/HospitalPage.jsx').then((m) => ({ default: m.HospitalPage }))
);
const AdminPage = lazy(() =>
  import('./pages/AdminPage.jsx').then((m) => ({ default: m.AdminPage }))
);
const GuestSosPage = lazy(() =>
  import('./pages/GuestSosPage.jsx').then((m) => ({ default: m.GuestSosPage }))
);

function ProtectedRoute({ allowedRoles, children }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-gray-500 dark:text-slate-400">
        Loading session...
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to={`/${user.role}`} replace />;
  }
  return children;
}

function HomeRedirect() {
  const { user, loading } = useAuth();
  if (loading) {
    return <div className="py-20 text-center text-gray-500 dark:text-slate-400">Loading GoldenHour...</div>;
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  return <Navigate to={`/${user.role}`} replace />;
}

export function App() {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <ThemeProvider>
        <AuthProvider>
          <Layout>
            <Suspense
              fallback={
                <div className="py-20 text-center text-gray-500 dark:text-slate-400">Loading console...</div>
              }
            >
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/guest-sos" element={<GuestSosPage />} />
              <Route path="/dashboard" element={<HomeRedirect />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route
                path="/requester"
                element={
                  <ProtectedRoute allowedRoles={['requester']}>
                    <RequesterPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/driver"
                element={
                  <ProtectedRoute allowedRoles={['driver']}>
                    <DriverPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/hospital"
                element={
                  <ProtectedRoute allowedRoles={['hospital']}>
                    <HospitalPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin"
                element={
                  <ProtectedRoute allowedRoles={['admin']}>
                    <AdminPage />
                  </ProtectedRoute>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </Layout>
      </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}

export default App;
