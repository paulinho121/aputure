import React, { Suspense } from 'react';
import { HashRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { AppProvider, useApp } from './context/AppContext';
import AppShell from './components/AppShell';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Inventory from './pages/Inventory';
import Clients from './pages/Clients';
import ServiceOrders from './pages/ServiceOrders';
import Bench from './pages/Bench';
import Quotes from './pages/Quotes';
import Reports from './pages/Reports';
import Maintenance from './pages/Maintenance';
import PurchaseOrders from './pages/PurchaseOrders';
import Cloud from './pages/Cloud';
import Tracking from './pages/Tracking';
import { Loader2 } from 'lucide-react';
import { Toaster, ConfirmHost } from './components/ui';

// Galeria do sistema de design: existe só em desenvolvimento e não entra no build.
const DesignKit = import.meta.env.DEV ? React.lazy(() => import('./pages/DesignKit')) : null;

const SessionLoading = () => (
  <div className="flex min-h-screen items-center justify-center bg-canvas" role="status" aria-label="Carregando">
    <Loader2 className="animate-spin text-brand-600" size={28} />
  </div>
);

const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const { user, authLoading } = useApp();
  // Espera a sessão salva ser restaurada; sem isso, recarregar a página mandava
  // sempre para o login e depois para o início, perdendo a tela aberta.
  if (authLoading) return <SessionLoading />;
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  return <AppShell>{children}</AppShell>;
};

const AppContent = () => {
  const { user, authLoading } = useApp();

  return (
    <Routes>
      <Route path="/login" element={authLoading ? <SessionLoading /> : user ? <Navigate to="/" /> : <Login />} />
      <Route path="/tracking/:osId" element={<Tracking />} />
      {DesignKit && (
        <Route path="/kit" element={<AppShell><Suspense fallback={null}><DesignKit /></Suspense></AppShell>} />
      )}

      <Route path="/" element={
        <ProtectedRoute>
          <Dashboard />
        </ProtectedRoute>
      } />

      <Route path="/inventory" element={
        <ProtectedRoute>
          <Inventory />
        </ProtectedRoute>
      } />

      <Route path="/clients" element={
        <ProtectedRoute>
          <Clients />
        </ProtectedRoute>
      } />

      <Route path="/bench" element={
        <ProtectedRoute>
          <Bench />
        </ProtectedRoute>
      } />

      <Route path="/orders" element={
        <ProtectedRoute>
          <ServiceOrders />
        </ProtectedRoute>
      } />

      <Route path="/purchase-orders" element={
        <ProtectedRoute>
          <PurchaseOrders />
        </ProtectedRoute>
      } />

      <Route path="/quotes" element={
        <ProtectedRoute>
          <Quotes />
        </ProtectedRoute>
      } />

      <Route path="/cloud" element={
        <ProtectedRoute>
          <Cloud />
        </ProtectedRoute>
      } />

      <Route path="/reports" element={
        <ProtectedRoute>
          <Reports />
        </ProtectedRoute>
      } />

      <Route path="/maintenance" element={
        <ProtectedRoute>
          <Maintenance />
        </ProtectedRoute>
      } />
    </Routes>
  );
};

const App = () => {
  return (
    <AppProvider>
      <Router>
        <AppContent />
      </Router>
      <Toaster />
      <ConfirmHost />
    </AppProvider>
  );
};

export default App;