import React, { createContext, useContext, useEffect, ReactNode } from 'react';
import {
  Brand, Client, Part, PurchaseOrder, ServiceOrder, Settings, User,
} from '../types';
import { useAuthState } from './state/useAuthState';
import { can, isStaffRole } from '../lib/permissions';
import { useInventoryState, QuantityUpdate } from './state/useInventoryState';
import { useClientsState } from './state/useClientsState';
import { useOrdersState } from './state/useOrdersState';
import { useSettingsState } from './state/useSettingsState';
import { useBillingReturns } from './state/useBillingReturns';
import { useRealtimeSync, type LiveStatus } from './state/useRealtimeSync';
import { useNotices } from './state/useNotices';
import { useSla } from './state/useSla';
import type { SlaInfo, SlaRules } from '../lib/sla';
import type { Notice, TemplateMap } from '../lib/notices';
import { setMonitoringUser } from '../lib/monitoring';
import type { BillingReturn } from '../lib/billing';

/**
 * O estado do sistema vive em hooks por domínio (context/state/*); este arquivo
 * só os compõe e expõe pela mesma API `useApp()` que as telas já usam.
 */
interface AppContextType {
  user: User | null;
  /** Verdadeiro enquanto a sessão salva ainda está sendo restaurada. */
  authLoading: boolean;
  /** Verdadeiro quando o perfil de acesso (admin/técnico/atendente) já foi lido do banco. */
  profileReady: boolean;
  login: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, name: string, inviteToken?: string) => Promise<{ needsConfirmation: boolean }>;
  resetPassword: (email: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
  /** Verdadeiro quando a pessoa chegou pelo link "esqueci a senha" e precisa definir uma nova. */
  passwordRecovery: boolean;
  /** Equipe (admin/técnico/atendente) com perfil já carregado; cliente não carrega dados internos. */
  isStaff: boolean;
  logout: () => Promise<void>;

  parts: Part[];
  addPart: (part: Part) => Promise<boolean>;
  bulkAddParts: (parts: Partial<Part>[]) => Promise<void>;
  bulkUpdateQuantities: (updates: QuantityUpdate[]) => Promise<{ success: number; created: number; errors: string[] }>;
  updatePart: (part: Part) => Promise<boolean>;
  /** Troca a foto do produto (comprime, envia e grava só o endereço). */
  setPartPhoto: (partId: string, file: Blob) => Promise<string | null>;
  clearPartPhoto: (partId: string) => Promise<boolean>;
  refreshParts: () => Promise<void>;
  /** Ajuste manual do saldo, com motivo (fica no extrato). */
  adjustStock: (partId: string, newQty: number, note: string) => Promise<boolean>;
  deletePart: (partId: string) => Promise<void>;
  bulkDeleteParts: (partIds: string[]) => Promise<void>;
  bulkUpdateParts: (updates: { id: string; changes: Partial<Part> }[]) => Promise<void>;

  brands: Brand[];
  addBrand: (name: string, logoUrl?: string) => Promise<Brand | null>;
  refreshBrands: () => Promise<void>;

  clients: Client[];
  addClient: (client: Client) => Promise<boolean>;
  updateClient: (client: Client) => Promise<boolean>;

  orders: ServiceOrder[];
  addOrder: (order: ServiceOrder) => Promise<boolean>;
  updateOrder: (order: ServiceOrder) => Promise<boolean>;
  deleteOrder: (orderId: string) => Promise<void>;
  /** OS entregue é somente leitura; só o administrador reabre (com motivo). */
  reopenOrder: (orderId: string, reason: string) => Promise<boolean>;
  /** Avisos ao cliente: OS em situação que pede aviso (com a marca de já avisado) e os textos editados das mensagens. */
  notices: Notice[];
  messageTemplates: TemplateMap;
  reloadNotices: () => Promise<void>;
  reloadMessageTemplates: () => Promise<void>;
  /** Prazos (SLA): situação de cada OS em aberto que tem prazo (em dia, quase vencendo ou atrasada) e os prazos configurados. */
  orderSla: Record<string, SlaInfo>;
  slaRules: SlaRules;
  reloadSlaRules: () => Promise<void>;
  /** Atualização ao vivo: conectada, reconectando ou desligada. */
  liveStatus: LiveStatus;
  /** Orçamentos devolvidos pelo faturamento para correção: id da OS -> motivo. */
  billingReturns: Record<string, BillingReturn>;
  reloadBillingReturns: () => Promise<void>;
  /** Bancada: confirma que a peça foi usada (baixa do estoque). */
  confirmPartUsage: (orderId: string, partId: string, qty: number) => Promise<boolean>;
  confirmAllPartUsage: (orderId: string) => Promise<boolean>;
  /** Desfaz a confirmação (a peça volta ao estoque). */
  unconfirmPartUsage: (orderId: string, partId: string, qty: number, note?: string) => Promise<boolean>;

  purchaseOrders: PurchaseOrder[];
  addPurchaseOrder: (order: PurchaseOrder) => Promise<boolean>;
  updatePurchaseOrder: (order: PurchaseOrder) => Promise<boolean>;
  deletePurchaseOrder: (orderId: string) => Promise<void>;

  settings: Settings | null;
  updateSettings: (settings: Partial<Settings>) => Promise<void>;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider = ({ children }: { children: ReactNode }) => {
  const auth = useAuthState();
  const inventory = useInventoryState();
  const clients = useClientsState();
  const orders = useOrdersState({ parts: inventory.parts, fetchParts: inventory.fetchParts });
  const settings = useSettingsState();

  const userId = auth.user?.id;
  const isStaff = auth.profileReady && isStaffRole(auth.user?.role);
  // Orçamentos devolvidos pelo faturamento (selo para o técnico): só quem opera a oficina e envia ao faturamento.
  const billing = useBillingReturns(isStaff && can(auth.user, 'shop.access') && can(auth.user, 'billing.send'));

  // Os erros passam a vir com "quem foi afetado" (só id e perfil).
  useEffect(() => { setMonitoringUser(userId ? { id: userId, role: auth.user?.role } : null); }, [userId, auth.user?.role]);

  // Atualização ao vivo: quando outra pessoa altera uma OS, ordem de compra ou peça, a tela recarrega só aquilo.
  const shopAccess = isStaff && can(auth.user, 'shop.access');
  const liveStatus = useRealtimeSync({ orders: !!userId && shopAccess, parts: !!userId && isStaff }, {
    onOrder: (id, deleted) => { if (deleted) orders.forgetOrder(id); else void orders.syncOrder(id).catch(() => {}); },
    onPurchaseOrder: (id, deleted) => { if (deleted) orders.forgetPurchaseOrder(id); else void orders.syncPurchaseOrder(id).catch(() => {}); },
    onParts: () => { void inventory.fetchParts(); },
    onReconnect: () => { void orders.syncOrders(); void inventory.fetchParts(); },
  });

  const noticeState = useNotices(shopAccess, orders.orders);
  const slaState = useSla(shopAccess, orders.orders);

  // Carrega tudo ao entrar; ao sair, apaga da memória (nada de dados de um
  // login ficarem visíveis para o seguinte).
  useEffect(() => {
    if (userId && isStaff && !can(auth.user, 'shop.access')) {
      // Almoxarife: só o estoque (peças, marcas e o que está reservado). O banco bloqueia o resto.
      void Promise.all([inventory.fetchParts(), inventory.fetchBrands(), orders.fetchReservations()]);
    } else if (userId && isStaff) {
      void Promise.all([
        inventory.fetchParts(),
        inventory.fetchBrands(),
        clients.fetchClients(),
        orders.fetchOrders(),
        orders.fetchPurchaseOrders(),
        settings.fetchSettings(),
      ]);
    } else if (!userId) {
      inventory.reset();
      clients.reset();
      orders.reset();
      settings.reset();
    }
    // As funções dos hooks são estáveis; só o login/logout deve disparar a carga.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, isStaff]);

  // Rede de segurança além do "ao vivo": o cliente responde pelo link (autoriza/recusa) e a equipe não pode
  // depender de recarregar a página. Confere o status das OS com a aba visível e ao voltar para a aba:
  // a cada 30 s se o "ao vivo" não estiver conectado, a cada 2 min se estiver.
  useEffect(() => {
    if (!userId || !isStaff || !can(auth.user, 'shop.access')) return;
    let last = Date.now();
    const run = () => {
      if (document.visibilityState !== 'visible') return;
      last = Date.now();
      void orders.syncOrders();
    };
    const timer = window.setInterval(run, liveStatus === 'live' ? 120_000 : 30_000);
    const onBack = () => { if (document.visibilityState === 'visible' && Date.now() - last > 10_000) run(); };
    document.addEventListener('visibilitychange', onBack);
    window.addEventListener('focus', onBack);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onBack);
      window.removeEventListener('focus', onBack);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, isStaff, liveStatus === 'live']);

  const value: AppContextType = {
    user: auth.user,
    authLoading: auth.authLoading,
    profileReady: auth.profileReady,
    login: auth.login,
    signUp: auth.signUp,
    resetPassword: auth.resetPassword,
    updatePassword: auth.updatePassword,
    passwordRecovery: auth.passwordRecovery,
    isStaff,
    logout: auth.logout,

    parts: inventory.parts,
    addPart: inventory.addPart,
    bulkAddParts: inventory.bulkAddParts,
    bulkUpdateQuantities: inventory.bulkUpdateQuantities,
    updatePart: inventory.updatePart,
    setPartPhoto: inventory.setPartPhoto,
    clearPartPhoto: inventory.clearPartPhoto,
    refreshParts: inventory.fetchParts,
    adjustStock: inventory.adjustStock,
    deletePart: inventory.deletePart,
    bulkDeleteParts: inventory.bulkDeleteParts,
    bulkUpdateParts: inventory.bulkUpdateParts,

    brands: inventory.brands,
    addBrand: inventory.addBrand,
    refreshBrands: inventory.fetchBrands,

    clients: clients.clients,
    addClient: clients.addClient,
    updateClient: clients.updateClient,

    orders: orders.orders,
    addOrder: orders.addOrder,
    updateOrder: orders.updateOrder,
    deleteOrder: orders.deleteOrder,
    reopenOrder: orders.reopenOrder,
    liveStatus,
    orderSla: slaState.orderSla,
    slaRules: slaState.slaRules,
    reloadSlaRules: slaState.reloadSlaRules,
    notices: noticeState.notices,
    messageTemplates: noticeState.templates,
    reloadNotices: noticeState.reloadNotices,
    reloadMessageTemplates: noticeState.reloadTemplates,
    billingReturns: billing.returns,
    reloadBillingReturns: billing.reload,
    confirmPartUsage: orders.confirmPartUsage,
    confirmAllPartUsage: orders.confirmAllPartUsage,
    unconfirmPartUsage: orders.unconfirmPartUsage,

    purchaseOrders: orders.purchaseOrders,
    addPurchaseOrder: orders.addPurchaseOrder,
    updatePurchaseOrder: orders.updatePurchaseOrder,
    deletePurchaseOrder: orders.deletePurchaseOrder,

    settings: settings.settings,
    updateSettings: settings.updateSettings,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (context === undefined) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
