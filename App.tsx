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
import Team from './pages/Team';
import Registrations from './pages/Registrations';
import PartRequests from './pages/PartRequests';
import Receiving from './pages/Receiving';
import Warranty from './pages/Warranty';
import CustomerAuth from './pages/CustomerAuth';
import MyProducts from './pages/MyProducts';
import MyPickups from './pages/MyPickups';
import Logistics from './pages/Logistics';
import TvBoard from './pages/TvBoard';
import AcceptInvite from './pages/AcceptInvite';
import StockTake from './pages/StockTake';
import { SetNewPassword } from './components/warranty/SetNewPassword';
import { Loader2, ShieldAlert } from 'lucide-react';
import { can, isStaffRole, type Permission } from './lib/permissions';
import { Toaster, ConfirmHost } from './components/ui';

// Galeria do sistema de design: existe só em desenvolvimento e não entra no build.
const DesignKit = import.meta.env.DEV ? React.lazy(() => import('./pages/DesignKit')) : null;

const SessionLoading = () => (
  <div className="flex min-h-screen items-center justify-center bg-canvas" role="status" aria-label="Carregando">
    <Loader2 className="animate-spin text-brand-600" size={28} />
  </div>
);

const NoAccess = () => (
  <div className="mx-auto mt-16 max-w-md rounded-2xl border border-line bg-surface p-8 text-center shadow-card">
    <ShieldAlert className="mx-auto mb-3 text-amber-600" size={32} aria-hidden />
    <h1 className="text-lg font-semibold text-ink">Sem permissão para esta tela</h1>
    <p className="mt-1 text-sm text-muted">Seu perfil não inclui este recurso. Peça a um administrador, em Equipe, para ajustar o seu acesso.</p>
  </div>
);

/** Sem `permission`, a tela é da operação (OS, clientes, bancada...): o almoxarife não entra. */
const ProtectedRoute = ({ children, permission = 'shop.access' }: { children: React.ReactNode; permission?: Permission }) => {
  const { user, authLoading, profileReady } = useApp();
  // Espera a sessão salva ser restaurada; sem isso, recarregar a página mandava
  // sempre para o login e depois para o início, perdendo a tela aberta.
  if (authLoading) return <SessionLoading />;
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  // O perfil decide para onde a pessoa vai (evita piscar telas da equipe para quem é cliente).
  if (!profileReady) return <SessionLoading />;
  if (!isStaffRole(user.role)) return <Navigate to="/minha-conta" replace />;
  return <AppShell>{!can(user, permission) ? <NoAccess /> : children}</AppShell>;
};

/** Início: o almoxarife cai direto no estoque; os demais, no painel. */
const Home = () => {
  const { user } = useApp();
  if (user?.role === 'almoxarife') return <Navigate to="/inventory" replace />;
  return <ProtectedRoute><Dashboard /></ProtectedRoute>;
};

const AppContent = () => {
  const { user, authLoading, passwordRecovery } = useApp();

  if (passwordRecovery && user) return <SetNewPassword />;

  return (
    <Routes>
      <Route path="/login" element={authLoading ? <SessionLoading /> : user ? <Navigate to="/" /> : <Login />} />
      <Route path="/tracking/:osId" element={<Tracking />} />
      <Route path="/tv/:token" element={<TvBoard />} />
      <Route path="/convite/:token" element={<AcceptInvite />} />
      <Route path="/garantia" element={<Warranty />} />
      <Route path="/conta/entrar" element={<CustomerAuth />} />
      <Route path="/minha-conta" element={<MyProducts />} />
      <Route path="/minha-conta/coletas" element={<MyPickups />} />
      {DesignKit && (
        <Route path="/kit" element={<AppShell><Suspense fallback={null}><DesignKit /></Suspense></AppShell>} />
      )}

      <Route path="/" element={<Home />} />

      <Route path="/inventory" element={
        <ProtectedRoute permission="stock.view">
          <Inventory />
        </ProtectedRoute>
      } />

      <Route path="/inventory/take" element={
        <ProtectedRoute permission="inventory.photo">
          <StockTake />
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
        <ProtectedRoute permission="reports.view">
          <Reports />
        </ProtectedRoute>
      } />

      <Route path="/maintenance" element={
        <ProtectedRoute permission="maintenance">
          <Maintenance />
        </ProtectedRoute>
      } />

      <Route path="/receiving" element={
        <ProtectedRoute permission="stock.receive">
          <Receiving />
        </ProtectedRoute>
      } />

      <Route path="/warranty-parts" element={
        <ProtectedRoute>
          <PartRequests />
        </ProtectedRoute>
      } />

      <Route path="/logistics" element={
        <ProtectedRoute permission="logistics.manage">
          <Logistics />
        </ProtectedRoute>
      } />

      <Route path="/warranty" element={
        <ProtectedRoute>
          <Registrations />
        </ProtectedRoute>
      } />

      <Route path="/team" element={
        <ProtectedRoute permission="team.manage">
          <Team />
        </ProtectedRoute>
      } />
      <Route path="*" element={<Navigate to="/" replace />} />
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