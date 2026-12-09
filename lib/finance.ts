import type { PurchaseOrder, ServiceOrder } from '../types';
import { orderBreakdown, round2 } from './money';
import { isFinished, isInProgress, purchaseIsPending, purchaseIsRevenue } from './status';

/**
 * Agregação financeira única (Faturamento e Relatórios usam esta).
 *
 *  - Receita: OS pagas já concluídas (peças COM desconto + mão de obra + frete)
 *    e vendas de peças pagas/entregues.
 *  - Garantia NÃO é receita: o valor aparece à parte como custo absorvido.
 *  - Previsto: o que ainda será cobrado (OS em andamento e vendas pendentes).
 *  - A data usada é a de entrada: o sistema ainda não guarda a data de conclusão.
 */
export interface MonthlyPoint {
  key: string; // AAAA-MM, ordenável
  name: string; // jan/2026
  revenue: number;
  pending: number;
}

export interface FinanceSummary {
  revenue: { parts: number; labor: number; shipping: number; total: number };
  /** Parte da receita que vem de OS (sem vendas de peças). */
  serviceRevenue: number;
  /** Parte da receita que vem de vendas de peças (Ordens de Compra). */
  salesRevenue: number;
  warrantyCost: number;
  pending: number;
  paidCount: number;
  warrantyCount: number;
  averageTicket: number;
  monthly: MonthlyPoint[];
}

const monthOf = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const name = `${d.toLocaleString('pt-BR', { month: 'short' }).replace('.', '')}/${d.getFullYear()}`;
  return { key, name };
};

export function summarizeFinance(orders: ServiceOrder[], purchaseOrders: PurchaseOrder[] = []): FinanceSummary {
  const revenue = { parts: 0, labor: 0, shipping: 0, total: 0 };
  let serviceRevenue = 0;
  let salesRevenue = 0;
  let warrantyCost = 0;
  let warrantyCount = 0;
  let paidServiceCount = 0;
  let pending = 0;
  const months = new Map<string, MonthlyPoint>();

  const bucket = (iso: string) => {
    const m = monthOf(iso);
    if (!m) return null;
    if (!months.has(m.key)) months.set(m.key, { key: m.key, name: m.name, revenue: 0, pending: 0 });
    return months.get(m.key)!;
  };

  for (const order of orders) {
    const b = orderBreakdown(order);
    const point = bucket(order.entryDate);

    if (isFinished(order.status)) {
      if (b.isWarranty) {
        warrantyCost += b.total;
        warrantyCount++;
      } else {
        revenue.parts += b.partsNet;
        revenue.labor += b.labor;
        revenue.shipping += b.shipping;
        serviceRevenue += b.billed;
        paidServiceCount++;
        if (point) point.revenue += b.billed;
      }
    } else if (isInProgress(order.status)) {
      pending += b.billed;
      if (point) point.pending += b.billed;
    }
  }

  for (const po of purchaseOrders) {
    const point = bucket(po.entryDate);
    // O valor da venda é o gravado no momento da compra (registro imutável).
    if (purchaseIsRevenue(po.status)) {
      salesRevenue += po.totalAmount;
      revenue.parts += po.totalAmount;
      if (point) point.revenue += po.totalAmount;
    } else if (purchaseIsPending(po.status)) {
      pending += po.totalAmount;
      if (point) point.pending += po.totalAmount;
    }
  }

  const salesCount = purchaseOrders.filter((p) => purchaseIsRevenue(p.status)).length;
  revenue.total = revenue.parts + revenue.labor + revenue.shipping;
  const paidCount = paidServiceCount + salesCount;

  const monthly = [...months.values()]
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((m) => ({ ...m, revenue: round2(m.revenue), pending: round2(m.pending) }));

  return {
    revenue: {
      parts: round2(revenue.parts),
      labor: round2(revenue.labor),
      shipping: round2(revenue.shipping),
      total: round2(revenue.total),
    },
    serviceRevenue: round2(serviceRevenue),
    salesRevenue: round2(salesRevenue),
    warrantyCost: round2(warrantyCost),
    pending: round2(pending),
    paidCount,
    warrantyCount,
    averageTicket: paidCount > 0 ? round2(revenue.total / paidCount) : 0,
    monthly,
  };
}
