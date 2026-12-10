/**
 * Estoque: saldo físico, reserva por documento aberto, disponibilidade e alertas.
 * Tudo calculado no cliente a partir do que já está carregado (sem consulta extra).
 *
 * Modelo: o orçamento da OS só RESERVA a peça (o disponível cai, o físico não). A peça
 * sai do estoque quando o técnico a confirma na bancada (`consumedQty`). O que sobrar
 * sem confirmar deixa de reservar quando a OS é entregue ou devolvida.
 */
import { OrderStatus, type Part, type PurchaseOrder, type ServiceOrder, type ServiceOrderItem } from '../types';
import { PURCHASE_STATUS } from './status';

/** Estados em que a OS não segura mais peças (o que não foi confirmado volta a ficar disponível). */
const RELEASED_STATUSES: string[] = [OrderStatus.DELIVERED, OrderStatus.RETURN];

/** Quanto falta confirmar de um item (pedido − já baixado). */
export const pendingQty = (i: Pick<ServiceOrderItem, 'quantity' | 'consumedQty'>): number =>
  Math.max(0, (Number(i.quantity) || 0) - (Number(i.consumedQty) || 0));

/** Peças da OS ainda não confirmadas na bancada, somadas por peça. */
export const pendingParts = (order: Pick<ServiceOrder, 'items'>): Map<string, number> => {
  const m = new Map<string, number>();
  for (const i of order.items ?? []) {
    const p = pendingQty(i);
    if (p > 0) m.set(i.partId, (m.get(i.partId) ?? 0) + p);
  }
  return m;
};

/** Quantidade reservada por peça: OS abertas (só o que falta confirmar) e vendas pendentes. */
export const reservedByPart = (orders: ServiceOrder[], purchaseOrders: PurchaseOrder[] = []): Map<string, number> => {
  const reserved = new Map<string, number>();
  const add = (partId: string, qty: number) => qty > 0 && reserved.set(partId, (reserved.get(partId) ?? 0) + qty);

  for (const o of orders) {
    if (RELEASED_STATUSES.includes(o.status)) continue;
    pendingParts(o).forEach((q, partId) => add(partId, q));
  }
  for (const o of purchaseOrders) {
    if (o.stockDeducted || o.status !== PURCHASE_STATUS.PENDING) continue;
    (o.items ?? []).forEach((i) => add(i.partId, Number(i.quantity) || 0));
  }
  return reserved;
};

/** Documento que está segurando peças de um item (para mostrar de onde vem a reserva). */
export interface Reservation {
  kind: 'os' | 'oc';
  id: string;
  clientId: string;
  status: string;
  qty: number;
}

/** Reservas de UMA peça, uma linha por documento aberto (mesma regra de `reservedByPart`). */
export const reservationsOf = (partId: string, orders: ServiceOrder[], purchaseOrders: PurchaseOrder[] = []): Reservation[] => {
  const out: Reservation[] = [];
  for (const o of orders) {
    if (RELEASED_STATUSES.includes(o.status)) continue;
    const q = pendingParts(o).get(partId) ?? 0;
    if (q > 0) out.push({ kind: 'os', id: o.id, clientId: o.clientId, status: o.status, qty: q });
  }
  for (const o of purchaseOrders) {
    if (o.stockDeducted || o.status !== PURCHASE_STATUS.PENDING) continue;
    const q = (o.items ?? []).filter((i) => i.partId === partId).reduce((s, i) => s + (Number(i.quantity) || 0), 0);
    if (q > 0) out.push({ kind: 'oc', id: o.id, clientId: o.clientId, status: o.status, qty: q });
  }
  return out;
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
  service_order: 'Peça usada na OS',
  purchase_order: 'Baixa em venda',
  return: 'Devolução ao estoque',
  count: 'Contagem de inventário',
  receipt: 'Recebimento de mercadoria',
  receipt_void: 'Estorno de recebimento',
};

/** Uma peça do orçamento da OS, do ponto de vista da bancada. */
export interface UsageRow {
  partId: string;
  name: string;
  code?: string;
  qty: number;
  consumed: number;
  pending: number;
  /** Saldo físico hoje. */
  onHand: number | null;
  /** Dá para confirmar tudo o que falta com o saldo físico atual. */
  enough: boolean;
  missing: boolean; // peça foi excluída do estoque
}

export const usageRows = (order: Pick<ServiceOrder, 'items'>, parts: Part[]): UsageRow[] => {
  const rows = new Map<string, UsageRow>();
  for (const i of order.items ?? []) {
    const part = parts.find((p) => p.id === i.partId);
    const r = rows.get(i.partId) ?? {
      partId: i.partId, name: part?.name ?? 'Peça removida do estoque', code: part?.code, qty: 0, consumed: 0, pending: 0,
      onHand: part ? Number(part.quantity) || 0 : null, enough: false, missing: !part,
    };
    r.qty += Number(i.quantity) || 0;
    r.consumed += Number(i.consumedQty) || 0;
    rows.set(i.partId, r);
  }
  return [...rows.values()].map((r) => {
    const pending = Math.max(0, r.qty - r.consumed);
    return { ...r, pending, enough: r.onHand !== null && r.onHand >= pending };
  });
};

/** Texto "faltam X" para avisar quem conclui uma OS com peças sem confirmar. */
export const pendingSummary = (order: Pick<ServiceOrder, 'items'>, parts: Part[]): string =>
  usageRows(order, parts).filter((r) => r.pending > 0).map((r) => `${r.pending}× ${r.name}`).join(', ');

/**
 * Reservas para quem só vê o estoque (almoxarife): o banco devolve só "documento, peça e quantidade"
 * (`stock_reservations`). Aqui viram OS/vendas mínimas, para as mesmas contas de reserva funcionarem.
 */
export interface ReservationDoc {
  kind: 'os' | 'oc';
  id: string;
  status: string;
  items: { part_id: string; qty: number }[];
}

export const reservationDocsFromJson = (j: unknown): { orders: ServiceOrder[]; purchaseOrders: PurchaseOrder[] } => {
  const docs: ReservationDoc[] = Array.isArray(j) ? (j as ReservationDoc[]) : [];
  const items = (d: ReservationDoc) => (d.items ?? []).map((i) => ({ partId: i.part_id, quantity: Number(i.qty) || 0, consumedQty: 0 }));
  return {
    orders: docs.filter((d) => d.kind === 'os').map((d) => ({ id: d.id, clientId: '', status: d.status, items: items(d) }) as unknown as ServiceOrder),
    purchaseOrders: docs.filter((d) => d.kind === 'oc').map((d) => ({ id: d.id, clientId: '', status: d.status, stockDeducted: false, items: items(d) }) as unknown as PurchaseOrder),
  };
};
