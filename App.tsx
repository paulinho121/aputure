import React, { Suspense, useEffect } from 'react';
import { HashRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { safeReturnPath } from './lib/returnPath';
import { AppProvider, useApp } from './context/AppContext';
import AppShell from './components/AppShell';
import Login from './pages/Login';
import { SetNewPassword } from './components/warranty/SetNewPassword';
import { Loader2, ShieldAlert } from 'lucide-react';
import { can, isStaffRole, type Permission } from './lib/permissions';
import { Toaster, ConfirmHost } from './components/ui';

// Cada tela é um arquivo à parte, baixado só quando alguém abre: a primeira tela carrega bem menos.
const page = {
  Dashboard: () => import('./pages/Dashboard'),
  Inventory: () => import('./pages/Inventory'),
  Clients: () => import('./pages/Clients'),
  ServiceOrders: () => import('./pages/ServiceOrders'),
  Bench: () => import('./pages/Bench'),
  Quotes: () => import('./pages/Quotes'),
  Reports: () => import('./pages/Reports'),
  Maintenance: () => import('./pages/Maintenance'),
  PurchaseOrders: () => import('./pages/PurchaseOrders'),
  Cloud: () => import('./pages/Cloud'),
  Tracking: () => import('./pages/Tracking'),
  Team: () => import('./pages/Team'),
  Registrations: () => import('./pages/Registrations'),
  PartRequests: () => import('./pages/PartRequests'),
  Receiving: () => import('./pages/Receiving'),
  Warranty: () => import('./pages/Warranty'),
  CustomerAuth: () => import('./pages/CustomerAuth'),
  MyProducts: () => import('./pages/MyProducts'),
  MyPickups: () => import('./pages/MyPickups'),
  Logistics: () => import('./pages/Logistics'),
  TvBoard: () => import('./pages/TvBoard'),
  AcceptInvite: () => import('./pages/AcceptInvite'),
  StockTake: () => import('./pages/StockTake'),
  Notices: () => import('./pages/Notices'),
  Deadlines: () => import('./pages/Deadlines'),
};
const Dashboard = React.lazy(page.Dashboard);
const Inventory = React.lazy(page.Inventory);
const Clients = React.lazy(page.Clients);
const ServiceOrders = React.lazy(page.ServiceOrders);
const Bench = React.lazy(page.Bench);
const Quotes = React.lazy(page.Quotes);
const Reports = React.lazy(page.Reports);
const Maintenance = React.lazy(page.Maintenance);
const PurchaseOrders = React.lazy(page.PurchaseOrders);
const Cloud = React.lazy(page.Cloud);
const Tracking = React.lazy(page.Tracking);
const Team = React.lazy(page.Team);
const Registrations = React.lazy(page.Registrations);
const PartRequests = React.lazy(page.PartRequests);
const Receiving = React.lazy(page.Receiving);
const Warranty = React.lazy(page.Warranty);
const CustomerAuth = React.lazy(page.CustomerAuth);
const MyProducts = React.lazy(page.MyProducts);
const MyPickups = React.lazy(page.MyPickups);
const Logistics = React.lazy(page.Logistics);
const TvBoard = React.lazy(page.TvBoard);
const AcceptInvite = React.lazy(page.AcceptInvite);
const StockTake = React.lazy(page.StockTake);
const Notices = React.lazy(page.Notices);
const Deadlines = React.lazy(page.Deadlines);

/** Depois que o sistema abre, baixa em segundo plano as telas mais usadas (a troca de tela fica instantânea). */
const PRELOAD: (keyof typeof page)[] = ['ServiceOrders', 'Bench', 'Quotes', 'Clients', 'Inventory', 'PurchaseOrders'];
const preloadPages = () => {
  const conn = (navigator as any).connection;
  if (conn?.saveData) return;
  const idle: (cb: () => void) => void = (window as any).requestIdleCallback ?? ((cb) => window.setTimeout(cb, 1500));
  PRELOAD.forEach((k, i) => idle(() => { window.setTimeout(() => { void page[k](); }, i * 400); }));
};

// Galeria do sistema de design: existe só em desenvolvimento e não entra no build.
const DesignKit = import.meta.env.DEV ? React.lazy(() => import('./pages/DesignKit')) : null;

const PageLoading = () => (
  <div className="flex min-h-[40vh] items-center justify-center" role="status" aria-label="Carregando">
    <Loader2 className="animate-spin text-brand-600" size={26} />
  </div>
);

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
const AfterLogin = () => <Navigate to={safeReturnPath(useLocation().state?.from)} replace />;

const ProtectedRoute = ({ children, permission = 'shop.access' }: { children: React.ReactNode; permission?: Permission }) => {
  const { user, authLoading, profileReady } = useApp();
  const location = useLocation();
  // Espera a sessão salva ser restaurada; sem isso, recarregar a página mandava
  // sempre para o login e depois para o início, perdendo a tela aberta.
  if (authLoading) return <SessionLoading />;
  if (!user) {
    // Guarda o destino (ex.: o QR da etiqueta abre a OS na bancada): depois do login a pessoa volta para lá.
    return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }
  // O perfil decide para onde a pessoa vai (evita piscar telas da equipe para quem é cliente).
  if (!profileReady) return <SessionLoading />;
  if (!isStaffRole(user.role)) return <Navigate to="/minha-conta" replace />;
  return <AppShell>{!can(user, permission) ? <NoAccess /> : <Suspense fallback={<PageLoading />}>{children}</Suspense>}</AppShell>;
};

/** Início: o almoxarife cai direto no estoque; os demais, no painel. */
const Home = () => {
  const { user } = useApp();
  if (user?.role === 'almoxarife') return <Navigate to="/inventory" replace />;
  return <ProtectedRoute><Dashboard /></ProtectedRoute>;
};

const AppContent = () => {
  const { user, authLoading, passwordRecovery, profileReady } = useApp();

  const staffReady = !!user && profileReady && isStaffRole(user.role);
  useEffect(() => { if (staffReady) preloadPages(); }, [staffReady]);

  if (passwordRecovery && user) return <SetNewPassword />;

  return (
    <Suspense fallback={<SessionLoading />}>
    <Routes>
      <Route path="/login" element={authLoading ? <SessionLoading /> : user ? <AfterLogin /> : <Login />} />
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

      <Route path="/avisos" element={
        <ProtectedRoute>
          <Notices />
        </ProtectedRoute>
      } />

      <Route path="/prazos" element={
        <ProtectedRoute>
          <Deadlines />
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
    </Suspense>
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