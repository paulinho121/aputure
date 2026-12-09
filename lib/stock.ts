/**
 * Estoque avançado: reserva de peças por documento aberto, disponibilidade e alertas.
 * Tudo calculado no cliente a partir do que já está carregado (sem consulta extra).
 */
import { OrderStatus, type Part, type PurchaseOrder, type ServiceOrder } from '../types';
import { PURCHASE_STATUS } from './status';

/** OS que ainda não baixou estoque mas já tem peças "separadas" no orçamento. */
const RESERVING_STATUSES: string[] = [OrderStatus.PENDING, OrderStatus.DIAGNOSING, OrderStatus.WAITING_APPROVAL];

/** Quantidade reservada por peça (documentos abertos que ainda não baixaram estoque). */
export const reservedByPart = (orders: ServiceOrder[], purchaseOrders: PurchaseOrder[] = []): Map<string, number> => {
  const reserved = new Map<string, number>();
  const add = (items: { partId: string; quantity: number }[]) =>
    items.forEach((i) => reserved.set(i.partId, (reserved.get(i.partId) ?? 0) + (Number(i.quantity) || 0)));

  orders.filter((o) => !o.stockDeducted && RESERVING_STATUSES.includes(o.status)).forEach((o) => add(o.items ?? []));
  purchaseOrders.filter((o) => !o.stockDeducted && o.status === PURCHASE_STATUS.PENDING).forEach((o) => add(o.items ?? []));
  return reserved;
};

export type StockLevel = 'ok' | 'low' | 'out' | 'short';

export interface Availability {
  quantity: number;
  reserved: number;
  available: number;
  /** out: zerado · short: reservas passam do saldo · low: no/abaixo do mínimo · ok */
  level: StockLevel;
  /** Quanto comprar para voltar a 2× o mínimo (considerando reservas). */
  reorder: number;
}

export const availabilityOf = (part: Part, reserved: Map<string, number>): Availability => {
  const quantity = Number(part.quantity) || 0;
  const min = Number(part.minStock) || 0;
  const res = reserved.get(part.id) ?? 0;
  const available = quantity - res;

  let level: StockLevel = 'ok';
  if (quantity <= 0) level = 'out';
  else if (available < 0) level = 'short';
  else if (min > 0 && available <= min) level = 'low';

  return { quantity, reserved: res, available, level, reorder: level === 'ok' ? 0 : Math.max(0, min * 2 - available) };
};

export const stockAlerts = (parts: Part[], reserved: Map<string, number>) =>
  parts
    .map((p) => ({ part: p, ...availabilityOf(p, reserved) }))
    .filter((a) => a.level !== 'ok')
    .sort((a, b) => ({ out: 0, short: 1, low: 2, ok: 3 })[a.level] - ({ out: 0, short: 1, low: 2, ok: 3 })[b.level] || a.available - b.available);

export const STOCK_REASON_LABEL: Record<string, string> = {
  initial: 'Cadastro',
  manual: 'Ajuste manual',
  service_order: 'Baixa em OS',
  purchase_order: 'Baixa em venda',
  return: 'Devolução (exclusão)',
  count: 'Contagem de inventário',
};
