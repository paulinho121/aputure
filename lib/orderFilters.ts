import { OrderStatus, type ServiceOrder } from '../types';
import type { SlaInfo } from './sla';

/** Filtros da lista de OS: os três atalhos + um por situação. Vão na URL (?filtro=...), então dá para linkar de outras telas. */
export type OrderFilter = 'abertas' | 'atrasadas' | 'todas' | OrderStatus;

export const DEFAULT_FILTER: OrderFilter = 'abertas';
export const STATUS_FILTERS: OrderStatus[] = Object.values(OrderStatus);

export const parseFilter = (raw: string | null | undefined): OrderFilter => {
  if (raw === 'abertas' || raw === 'atrasadas' || raw === 'todas') return raw;
  return STATUS_FILTERS.find((s) => s === raw) ?? DEFAULT_FILTER;
};

export const matchesFilter = (order: Pick<ServiceOrder, 'status' | 'id'>, filter: OrderFilter, sla?: SlaInfo): boolean => {
  if (filter === 'todas') return true;
  if (filter === 'abertas') return order.status !== OrderStatus.DELIVERED;
  if (filter === 'atrasadas') return order.status !== OrderStatus.DELIVERED && sla?.level === 'late';
  return order.status === filter;
};

/** Sem acento e sem maiúsculas, para "estudio" achar "Estúdio". */
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Todas as palavras digitadas precisam aparecer em algum dos campos (nº da OS, cliente, modelo, série). */
export const matchesSearch = (order: Pick<ServiceOrder, 'id' | 'model' | 'serialNumber'>, term: string, clientName = ''): boolean => {
  const words = norm(term).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const haystack = norm(`${order.id} ${clientName} ${order.model} ${order.serialNumber ?? ''}`);
  return words.every((w) => haystack.includes(w));
};

export interface FilterContext {
  clientName: (clientId: string) => string;
  sla: Record<string, SlaInfo | undefined>;
}

/** Quem está buscando quer achar a OS onde ela estiver: com texto digitado, o filtro de situação não se aplica. */
export const filterOrders = (orders: ServiceOrder[], filter: OrderFilter, search: string, ctx: FilterContext): ServiceOrder[] =>
  search.trim()
    ? orders.filter((o) => matchesSearch(o, search, ctx.clientName(o.clientId)))
    : orders.filter((o) => matchesFilter(o, filter, ctx.sla[o.id]));

export const countByFilter = (orders: ServiceOrder[], sla: Record<string, SlaInfo | undefined>): Record<OrderFilter, number> => {
  const counts = { abertas: 0, atrasadas: 0, todas: orders.length } as Record<OrderFilter, number>;
  for (const s of STATUS_FILTERS) counts[s] = 0;
  for (const o of orders) {
    counts[o.status] = (counts[o.status] ?? 0) + 1;
    if (matchesFilter(o, 'abertas')) counts.abertas++;
    if (matchesFilter(o, 'atrasadas', sla[o.id])) counts.atrasadas++;
  }
  return counts;
};
