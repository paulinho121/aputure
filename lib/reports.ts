/**
 * Regras dos relatórios de gestão (estoque, serviços, garantia). Tudo aqui é puro:
 * recebe os dados já carregados e devolve números — fácil de testar e de exportar.
 */
import { OrderStatus } from '../types';
import type { Part, ProductRegistration, PartRequest, ServiceOrder, StockMovement, OrderEvent } from '../types';
import { summarizeFinance } from './finance';
import { isOpenRequest, isLate, waitingDays } from './partRequests';

const DAY = 86_400_000;

// ---------- Período ----------
export type PeriodId = 'month' | 'last_month' | '30d' | '90d' | 'year' | 'all' | 'custom';

export const PERIOD_LABEL: Record<PeriodId, string> = {
  month: 'Este mês',
  last_month: 'Mês passado',
  '30d': 'Últimos 30 dias',
  '90d': 'Últimos 90 dias',
  year: 'Este ano',
  all: 'Todo o período',
  custom: 'Personalizado',
};

export interface Period {
  id: PeriodId;
  from: Date;
  to: Date; // fim do último dia (inclusive)
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

/** Datas "AAAA-MM-DD" valem como dia local (new Date() as leria em UTC e voltaria um dia). */
export const toDate = (iso: string): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
};

export function resolvePeriod(id: PeriodId, custom: { start?: string; end?: string } = {}, now: Date = new Date()): Period {
  const today = startOfDay(now);
  switch (id) {
    case 'month': return { id, from: new Date(now.getFullYear(), now.getMonth(), 1), to: endOfDay(now) };
    case 'last_month': return { id, from: new Date(now.getFullYear(), now.getMonth() - 1, 1), to: endOfDay(new Date(now.getFullYear(), now.getMonth(), 0)) };
    case '30d': return { id, from: new Date(today.getTime() - 29 * DAY), to: endOfDay(now) };
    case '90d': return { id, from: new Date(today.getTime() - 89 * DAY), to: endOfDay(now) };
    case 'year': return { id, from: new Date(now.getFullYear(), 0, 1), to: endOfDay(now) };
    case 'custom': {
      const a = custom.start ? toDate(custom.start) : null;
      const b = custom.end ? toDate(custom.end) : null;
      return { id, from: a ?? new Date(0), to: b ? endOfDay(b) : endOfDay(now) };
    }
    default: return { id: 'all', from: new Date(0), to: endOfDay(now) };
  }
}

/** Período anterior de mesmo tamanho (para comparar). Nulo quando não faz sentido. */
export function previousPeriod(p: Period): Period | null {
  if (p.id === 'all' || p.from.getTime() === 0) return null;
  const days = Math.round((p.to.getTime() - p.from.getTime()) / DAY);
  const to = new Date(p.from.getTime() - 1);
  return { id: 'custom', from: new Date(startOfDay(to).getTime() - (days - 1) * DAY), to };
}

export const inPeriod = (iso: string | undefined, p: Period): boolean => {
  if (!iso) return false;
  const d = toDate(iso);
  return !!d && d >= p.from && d <= p.to;
};

export const periodDays = (p: Period, now: Date = new Date()): number => {
  const from = p.from.getTime() === 0 ? now.getTime() - 365 * DAY : p.from.getTime();
  return Math.max(1, Math.round((Math.min(p.to.getTime(), now.getTime()) - from) / DAY));
};

/** Variação percentual (nulo se não houver base para comparar). */
export const deltaPercent = (current: number, previous: number): number | null =>
  previous > 0 ? Math.round(((current - previous) / previous) * 1000) / 10 : null;

// ---------- Estoque ----------
export const OUT_REASONS = ['service_order', 'purchase_order', 'return'] as const;
export const STALE_DAYS = 90;
export const COVER_ALERT_DAYS = 15;

export interface StockLine {
  part: Part;
  consumed: number;
  /** Dias de estoque no ritmo do período (nulo sem consumo). */
  coverDays: number | null;
  suggested: number;
}

export interface StockReport {
  skus: number;
  units: number;
  /** Valor a preço de venda (o sistema não guarda custo). */
  value: number;
  zero: Part[];
  /** Abaixo do mínimo ou com cobertura curta — com sugestão de reposição. */
  reorder: StockLine[];
  top: StockLine[];
  stale: { part: Part; lastOut: string | null }[];
  staleReliable: boolean;
  historySince: string | null;
  consumedUnits: number;
  consumedValue: number;
  adjustments: { count: number; lostUnits: number; lostValue: number; gainedUnits: number };
  byCategory: { name: string; units: number; value: number }[];
}

export function stockReport(parts: Part[], movements: StockMovement[], period: Period, now: Date = new Date()): StockReport {
  const byId = new Map(parts.map((p) => [p.id, p]));
  const days = periodDays(period, now);

  const consumedBy = new Map<string, number>();
  const lastOut = new Map<string, string>();
  let consumedUnits = 0;
  let consumedValue = 0;
  const adj = { count: 0, lostUnits: 0, lostValue: 0, gainedUnits: 0 };
  let historySince: string | null = null;

  for (const m of movements) {
    if (!historySince || m.createdAt < historySince) historySince = m.createdAt;
    const isOut = (OUT_REASONS as readonly string[]).includes(m.reason);
    if (isOut && m.delta < 0 && (!lastOut.has(m.partId) || m.createdAt > lastOut.get(m.partId)!)) lastOut.set(m.partId, m.createdAt);
    if (!inPeriod(m.createdAt, period)) continue;
    const price = byId.get(m.partId)?.price ?? 0;
    if (isOut) {
      consumedBy.set(m.partId, (consumedBy.get(m.partId) ?? 0) - m.delta);
      consumedUnits -= m.delta;
      consumedValue -= m.delta * price;
    } else if (m.reason === 'manual' || m.reason === 'count') {
      adj.count++;
      if (m.delta < 0) { adj.lostUnits += -m.delta; adj.lostValue += -m.delta * price; } else adj.gainedUnits += m.delta;
    }
  }

  const line = (p: Part): StockLine => {
    const consumed = Math.max(0, consumedBy.get(p.id) ?? 0);
    const daily = consumed / days;
    const coverDays = daily > 0 ? Math.round(p.quantity / daily) : null;
    const target = Math.max(p.minStock * 2, Math.ceil(daily * 45));
    return { part: p, consumed, coverDays, suggested: Math.max(0, target - p.quantity) };
  };

  const lines = parts.map(line);
  const cat = new Map<string, { units: number; value: number }>();
  for (const p of parts) {
    const c = cat.get(p.category || 'Sem categoria') ?? { units: 0, value: 0 };
    c.units += p.quantity; c.value += p.quantity * p.price;
    cat.set(p.category || 'Sem categoria', c);
  }

  const cutoff = now.getTime() - STALE_DAYS * DAY;
  const historyDays = historySince ? (now.getTime() - new Date(historySince).getTime()) / DAY : 0;

  return {
    skus: parts.length,
    units: parts.reduce((s, p) => s + p.quantity, 0),
    value: parts.reduce((s, p) => s + p.quantity * p.price, 0),
    zero: parts.filter((p) => p.quantity <= 0),
    reorder: lines
      .filter((l) => (l.part.minStock > 0 && l.part.quantity < l.part.minStock) || (l.coverDays !== null && l.coverDays <= COVER_ALERT_DAYS && l.suggested > 0))
      .sort((a, b) => (a.coverDays ?? 9999) - (b.coverDays ?? 9999) || a.part.quantity - b.part.quantity),
    top: lines.filter((l) => l.consumed > 0).sort((a, b) => b.consumed - a.consumed).slice(0, 15),
    stale: parts
      .filter((p) => p.quantity > 0)
      .map((p) => ({ part: p, lastOut: lastOut.get(p.id) ?? null }))
      .filter((x) => !x.lastOut || new Date(x.lastOut).getTime() < cutoff)
      .sort((a, b) => b.part.quantity * b.part.price - a.part.quantity * a.part.price),
    staleReliable: historyDays >= STALE_DAYS,
    historySince,
    consumedUnits,
    consumedValue,
    adjustments: adj,
    byCategory: [...cat.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.value - a.value),
  };
}

// ---------- Serviços ----------
const CLOSED: string[] = [OrderStatus.DELIVERED, OrderStatus.RETURN];

/** Para onde a OS foi neste evento de status ("Status: A → B"). */
export const statusTarget = (e: Pick<OrderEvent, 'kind' | 'summary' | 'data'>): string | null => {
  if (e.kind !== 'status') return null;
  if (e.data?.to) return String(e.data.to);
  const m = /→\s*(.+)$/.exec(e.summary);
  return m ? m[1].trim() : null;
};

export interface Completed { order: ServiceOrder; completedAt: string; days: number }
export interface AgingBucket { label: string; count: number }

export interface ServicesReport {
  opened: number;
  paid: number;
  warranty: number;
  returned: number;
  completed: Completed[];
  avgDays: number | null;
  medianDays: number | null;
  openNow: number;
  byStatus: { status: string; count: number }[];
  aging: AgingBucket[];
  oldest: { order: ServiceOrder; days: number }[];
  topModels: { model: string; count: number; warranty: number }[];
}

const AGING: [string, number, number][] = [['Até 7 dias', 0, 7], ['8 a 15 dias', 8, 15], ['16 a 30 dias', 16, 30], ['Mais de 30 dias', 31, Infinity]];

export const normalizeModel = (m: string) => m.trim().replace(/\s+/g, ' ').toUpperCase();

export function servicesReport(orders: ServiceOrder[], events: OrderEvent[], period: Period, now: Date = new Date()): ServicesReport {
  const inRange = orders.filter((o) => inPeriod(o.entryDate, period));

  // Conclusão = 1º evento "→ Pronto/Entregue" de cada OS, dentro do período.
  const firstDone = new Map<string, string>();
  for (const e of events) {
    const to = statusTarget(e);
    if (to !== OrderStatus.COMPLETED && to !== OrderStatus.DELIVERED) continue;
    const cur = firstDone.get(e.orderId);
    if (!cur || e.createdAt < cur) firstDone.set(e.orderId, e.createdAt);
  }
  const byId = new Map(orders.map((o) => [o.id, o]));
  const completed: Completed[] = [];
  for (const [id, at] of firstDone) {
    const order = byId.get(id);
    const entry = order ? toDate(order.entryDate) : null;
    if (!order || !entry || !inPeriod(at, period)) continue;
    completed.push({ order, completedAt: at, days: Math.max(0, Math.round(((new Date(at).getTime() - entry.getTime()) / DAY) * 10) / 10) });
  }
  const sorted = completed.map((c) => c.days).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);

  const open = orders.filter((o) => !CLOSED.includes(o.status));
  const statusCount = new Map<string, number>();
  open.forEach((o) => statusCount.set(o.status, (statusCount.get(o.status) ?? 0) + 1));
  const ageOf = (o: ServiceOrder) => {
    const d = toDate(o.entryDate);
    return d ? Math.max(0, Math.floor((now.getTime() - d.getTime()) / DAY)) : 0;
  };

  const models = new Map<string, { model: string; count: number; warranty: number }>();
  for (const o of inRange) {
    const key = normalizeModel(o.model || 'Sem modelo');
    const m = models.get(key) ?? { model: o.model?.trim() || 'Sem modelo', count: 0, warranty: 0 };
    m.count++; if (o.serviceType === 'Warranty') m.warranty++;
    models.set(key, m);
  }

  return {
    opened: inRange.length,
    paid: inRange.filter((o) => o.serviceType !== 'Warranty').length,
    warranty: inRange.filter((o) => o.serviceType === 'Warranty').length,
    returned: inRange.filter((o) => o.status === OrderStatus.RETURN).length,
    completed,
    avgDays: sorted.length ? Math.round((sorted.reduce((s, n) => s + n, 0) / sorted.length) * 10) / 10 : null,
    medianDays: sorted.length ? (sorted.length % 2 ? sorted[mid] : Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 10) / 10) : null,
    openNow: open.length,
    byStatus: [...statusCount.entries()].map(([status, count]) => ({ status, count })).sort((a, b) => b.count - a.count),
    aging: AGING.map(([label, lo, hi]) => ({ label, count: open.filter((o) => { const a = ageOf(o); return a >= lo && a <= hi; }).length })),
    oldest: open.map((order) => ({ order, days: ageOf(order) })).sort((a, b) => b.days - a.days).slice(0, 10),
    topModels: [...models.values()].sort((a, b) => b.count - a.count).slice(0, 10),
  };
}

// ---------- Garantia ----------
export interface WarrantyReport {
  orders: number;
  share: number; // % das OS do período
  cost: number;
  byModel: { model: string; count: number; cost: number }[];
  requests: {
    total: number;
    byStatus: Record<string, number>;
    open: { request: PartRequest; days: number; late: boolean }[];
    late: number;
    avgWaitDays: number | null;
  };
  registrations: {
    pending: number;
    oldestPendingDays: number | null;
    approved: number;
    rejected: number;
    byBrand: { brand: string; count: number }[];
    expiringSoon: ProductRegistration[];
  };
}

export function warrantyReport(
  orders: ServiceOrder[], requests: PartRequest[], registrations: ProductRegistration[], period: Period, now: Date = new Date(),
): WarrantyReport {
  const inRange = orders.filter((o) => inPeriod(o.entryDate, period));
  const warranty = inRange.filter((o) => o.serviceType === 'Warranty');
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  const models = new Map<string, { model: string; count: number; cost: number }>();
  for (const o of warranty) {
    const key = normalizeModel(o.model || 'Sem modelo');
    const m = models.get(key) ?? { model: o.model?.trim() || 'Sem modelo', count: 0, cost: 0 };
    m.count++; m.cost += summarizeFinance([o]).warrantyCost;
    models.set(key, m);
  }

  const reqInRange = requests.filter((r) => inPeriod(r.requestedAt, period));
  const byStatus: Record<string, number> = {};
  reqInRange.forEach((r) => { byStatus[r.status] = (byStatus[r.status] ?? 0) + 1; });
  const received = requests.filter((r) => r.status === 'received' && inPeriod(r.receivedAt, period));
  const waits = received.map((r) => waitingDays(r, now));

  const regs = registrations.filter((r) => r.status === 'pending');
  const soon = now.getTime() + 30 * DAY;
  const brands = new Map<string, number>();
  registrations.filter((r) => r.status === 'approved' && inPeriod(r.reviewedAt ?? r.createdAt, period))
    .forEach((r) => brands.set(r.brand, (brands.get(r.brand) ?? 0) + 1));

  return {
    orders: warranty.length,
    share: inRange.length ? Math.round((warranty.length / inRange.length) * 1000) / 10 : 0,
    cost: warranty.reduce((s, o) => s + summarizeFinance([o]).warrantyCost, 0),
    byModel: [...models.values()].sort((a, b) => b.cost - a.cost || b.count - a.count).slice(0, 10),
    requests: {
      total: reqInRange.length,
      byStatus,
      // Todos os pedidos em aberto interessam, não só os do período.
      open: requests.filter(isOpenRequest)
        .map((request) => ({ request, days: waitingDays(request, now), late: isLate(request, today) }))
        .sort((a, b) => Number(b.late) - Number(a.late) || b.days - a.days),
      late: requests.filter((r) => isLate(r, today)).length,
      avgWaitDays: waits.length ? Math.round((waits.reduce((s, n) => s + n, 0) / waits.length) * 10) / 10 : null,
    },
    registrations: {
      pending: regs.length,
      oldestPendingDays: regs.length ? Math.max(...regs.map((r) => Math.floor((now.getTime() - new Date(r.createdAt).getTime()) / DAY))) : null,
      approved: registrations.filter((r) => r.status === 'approved').length,
      rejected: registrations.filter((r) => r.status === 'rejected').length,
      byBrand: [...brands.entries()].map(([brand, count]) => ({ brand, count })).sort((a, b) => b.count - a.count),
      expiringSoon: registrations
        .filter((r) => r.status === 'approved' && r.warrantyEnd && (toDate(r.warrantyEnd)?.getTime() ?? 0) >= now.getTime() - DAY && (toDate(r.warrantyEnd)?.getTime() ?? 0) <= soon)
        .sort((a, b) => (a.warrantyEnd! < b.warrantyEnd! ? -1 : 1)),
    },
  };
}

// ---------- Exportação (Excel em português: ; e vírgula decimal, com BOM) ----------
const csvCell = (v: unknown): string => {
  const s = typeof v === 'number' ? String(v).replace('.', ',') : String(v ?? '');
  // Evita "injeção de fórmula" ao abrir no Excel.
  const safe = /^[=+\-@\t\r]/.test(s) && typeof v !== 'number' ? `'${s}` : s;
  return /[;"\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export const toCsv = (headers: string[], rows: unknown[][]): string =>
  '\uFEFF' + [headers, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n');

export const downloadCsv = (filename: string, csv: string) => {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
