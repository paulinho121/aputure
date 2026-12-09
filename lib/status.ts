import { OrderStatus } from '../types';

/** OS cujo serviço foi concluído: a receita passa a contar. */
export const FINISHED_STATUSES: OrderStatus[] = [OrderStatus.COMPLETED, OrderStatus.DELIVERED];

/**
 * OS em andamento (já diagnosticadas ou em execução). "Aguardando Peça" entra:
 * a ordem continua aberta e o valor ainda é uma receita prevista.
 */
export const IN_PROGRESS_STATUSES: OrderStatus[] = [
  OrderStatus.DIAGNOSING,
  OrderStatus.WAITING_APPROVAL,
  OrderStatus.WAITING_PARTS,
  OrderStatus.IN_REPAIR,
];

/** Estados em que a OS já consome peças do estoque. */
export const STOCK_DEDUCTING_STATUSES: OrderStatus[] = [
  OrderStatus.IN_REPAIR,
  OrderStatus.COMPLETED,
  OrderStatus.DELIVERED,
  OrderStatus.WAITING_PARTS,
];

export const isFinished = (s: string) => (FINISHED_STATUSES as string[]).includes(s);
export const isInProgress = (s: string) => (IN_PROGRESS_STATUSES as string[]).includes(s);
export const deductsStock = (s: string) => (STOCK_DEDUCTING_STATUSES as string[]).includes(s);

/** Ordem de Compra (venda de peças). */
export const PURCHASE_STATUS = { PENDING: 'Pendente', PAID: 'Pago', DELIVERED: 'Entregue', CANCELED: 'Cancelado' } as const;
export const purchaseIsRevenue = (s: string) => s === PURCHASE_STATUS.PAID || s === PURCHASE_STATUS.DELIVERED;
export const purchaseDeductsStock = purchaseIsRevenue;
export const purchaseIsPending = (s: string) => s === PURCHASE_STATUS.PENDING;
