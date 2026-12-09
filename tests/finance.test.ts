import { describe, expect, it } from 'vitest';
import { summarizeFinance } from '../lib/finance';
import { OrderStatus, type PurchaseOrder, type ServiceOrder } from '../types';

const os = (over: Partial<ServiceOrder>): ServiceOrder => ({
  id: 'x', clientId: 'c', model: 'm', serialNumber: '', condition: '', faultDescription: '', accessories: [],
  entryDate: '2026-03-10T12:00:00', status: OrderStatus.COMPLETED, serviceType: 'Paid',
  items: [{ partId: 'p', quantity: 2, unitPrice: 100 }], laborCost: 50, shippingCost: 0, discount: 0, photos: [], ...over,
});
const oc = (over: Partial<PurchaseOrder>): PurchaseOrder => ({
  id: 'oc', clientId: 'c', entryDate: '2026-03-12T12:00:00', status: 'Pago', items: [], totalAmount: 300, stockDeducted: true, ...over,
});

describe('summarizeFinance', () => {
  it('desconto é % nas peças (200 - 10% + 50 = 230), não R$', () => {
    const s = summarizeFinance([os({ discount: 10 })]);
    expect(s.revenue).toEqual({ parts: 180, labor: 50, shipping: 0, total: 230 });
  });

  it('garantia não entra na receita: vira custo à parte', () => {
    const s = summarizeFinance([os({}), os({ serviceType: 'Warranty' })]);
    expect(s.revenue.total).toBe(250);
    expect(s.warrantyCost).toBe(250);
    expect(s.warrantyCount).toBe(1);
    expect(s.paidCount).toBe(1);
    expect(s.averageTicket).toBe(250);
  });

  it('inclui vendas de peças pagas e separa as pendentes no previsto', () => {
    const s = summarizeFinance([os({})], [oc({}), oc({ status: 'Pendente', totalAmount: 80 }), oc({ status: 'Cancelado', totalAmount: 999 })]);
    expect(s.salesRevenue).toBe(300);
    expect(s.revenue.total).toBe(250 + 300);
    expect(s.pending).toBe(80);
    expect(s.paidCount).toBe(2);
  });

  it('previsto usa o valor com desconto e inclui "Aguardando Peça"; garantia não é cobrada', () => {
    const s = summarizeFinance([
      os({ status: OrderStatus.WAITING_PARTS, discount: 10 }), // 230
      os({ status: OrderStatus.IN_REPAIR, serviceType: 'Warranty' }), // 0
      os({ status: OrderStatus.PENDING }), // ainda em triagem: não conta
    ]);
    expect(s.pending).toBe(230);
    expect(s.revenue.total).toBe(0);
  });

  it('série mensal em ordem cronológica, mesmo com OS vindas da mais nova para a mais antiga', () => {
    const s = summarizeFinance([
      os({ entryDate: '2026-03-10T12:00:00' }),
      os({ entryDate: '2026-01-05T12:00:00' }),
      os({ entryDate: '2025-12-20T12:00:00' }),
    ]);
    expect(s.monthly.map((m) => m.key)).toEqual(['2025-12', '2026-01', '2026-03']);
    expect(s.monthly[1].name).toBe('jan/2026');
  });

  it('sem dados, tudo zero e sem divisão por zero', () => {
    const s = summarizeFinance([], []);
    expect(s.averageTicket).toBe(0);
    expect(s.monthly).toEqual([]);
  });
});
