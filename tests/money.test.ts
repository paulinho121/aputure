import { describe, expect, it } from 'vitest';
import { brl, clampPercent, compactNumber, orderBreakdown, purchaseBreakdown, round2, sumItems } from '../lib/money';
import { OrderStatus } from '../types';
import { requiresConfirmedParts, isFinished, isInProgress, purchaseIsRevenue, maintenanceQueue, queuePositions } from '../lib/status';

const base = { items: [{ partId: 'a', quantity: 2, unitPrice: 100 }], laborCost: 50, shippingCost: 0, discount: 0, serviceType: 'Paid' as const };

describe('round2 / sumItems', () => {
  it('evita erro de ponto flutuante', () => {
    expect(round2(0.1 + 0.2)).toBe(0.3);
    expect(sumItems([{ quantity: 3, unitPrice: 0.1 }])).toBe(0.3);
  });
  it('lida com vazio e valores inválidos', () => {
    expect(sumItems([])).toBe(0);
    expect(sumItems(undefined)).toBe(0);
    expect(sumItems([{ quantity: NaN, unitPrice: 10 }])).toBe(0);
  });
});

describe('orderBreakdown', () => {
  it('desconto é % sobre as peças, não sobre mão de obra/frete', () => {
    const b = orderBreakdown({ ...base, discount: 10, shippingCost: 30 });
    expect(b.parts).toBe(200);
    expect(b.discountAmount).toBe(20);
    expect(b.partsNet).toBe(180);
    expect(b.total).toBe(260); // 180 + 50 + 30
    expect(b.billed).toBe(260);
  });
  it('mesmo caso que a tela de rastreio mostra: 200 peças, 10%, 50 de mão de obra = 230', () => {
    expect(orderBreakdown({ ...base, discount: 10 }).total).toBe(230);
  });
  it('garantia tem valor de trabalho mas não é cobrada', () => {
    const b = orderBreakdown({ ...base, serviceType: 'Warranty' });
    expect(b.total).toBe(250);
    expect(b.billed).toBe(0);
    expect(b.isWarranty).toBe(true);
  });
  it('desconto fora de 0-100 é limitado', () => {
    expect(orderBreakdown({ ...base, discount: 150 }).partsNet).toBe(0);
    expect(orderBreakdown({ ...base, discount: -5 }).discountAmount).toBe(0);
    expect(clampPercent('abc')).toBe(0);
  });
  it('campos opcionais ausentes valem zero', () => {
    const b = orderBreakdown({ items: [], laborCost: 80, serviceType: 'Paid' });
    expect(b.total).toBe(80);
  });
});

describe('purchaseBreakdown', () => {
  it('desconto % nos itens + frete', () => {
    const b = purchaseBreakdown({ items: base.items, discountPercentage: 5, shippingCost: 20 });
    expect(b).toEqual({ subtotal: 200, discountAmount: 10, shipping: 20, total: 210 });
  });
});

describe('formatação e status', () => {
  it('formata em reais', () => {
    expect(brl(1234.5).replace(/\s/g, ' ')).toBe('R$ 1.234,50');
  });
  it('classifica estados', () => {
    expect(isFinished(OrderStatus.DELIVERED)).toBe(true);
    expect(isInProgress(OrderStatus.WAITING_PARTS)).toBe(true);
    expect(isInProgress(OrderStatus.PENDING)).toBe(false);
    expect(requiresConfirmedParts(OrderStatus.IN_REPAIR)).toBe(false);
    expect(requiresConfirmedParts(OrderStatus.COMPLETED)).toBe(true);
    expect(requiresConfirmedParts(OrderStatus.DELIVERED)).toBe(true);
    expect(purchaseIsRevenue('Pendente')).toBe(false);
    expect(purchaseIsRevenue('Pago')).toBe(true);
  });
});

describe('fila de manutenção (status Aguardando Manutenção)', () => {
  const o = (id: string, status: OrderStatus, entry: string, approvedAt?: string) => ({ id, status, entryDate: entry, approvedAt });

  it('o novo status vem logo depois de "Aguardando Peça" e antes de "Em Reparo"', () => {
    const all = Object.values(OrderStatus);
    expect(all.indexOf(OrderStatus.WAITING_MAINTENANCE)).toBe(all.indexOf(OrderStatus.WAITING_PARTS) + 1);
    expect(all.indexOf(OrderStatus.IN_REPAIR)).toBe(all.indexOf(OrderStatus.WAITING_MAINTENANCE) + 1);
    expect(isInProgress(OrderStatus.WAITING_MAINTENANCE)).toBe(true);
  });

  it('só entra na fila quem está aguardando manutenção, na ordem de aprovação', () => {
    const q = maintenanceQueue([
      o('OS-1', OrderStatus.WAITING_MAINTENANCE, '2026-12-01', '2026-12-09T10:00:00Z'),
      o('OS-2', OrderStatus.WAITING_MAINTENANCE, '2026-12-05', '2026-12-07T10:00:00Z'),
      o('OS-3', OrderStatus.IN_REPAIR, '2026-11-01', '2026-11-02T10:00:00Z'),
      o('OS-4', OrderStatus.WAITING_MAINTENANCE, '2026-12-03'), // sem data: vale a entrada
    ]);
    expect(q.map((x) => x.id)).toEqual(['OS-4', 'OS-2', 'OS-1']);
  });

  it('posições 1, 2, 3...', () => {
    const pos = queuePositions([
      o('A', OrderStatus.WAITING_MAINTENANCE, '2026-12-01', '2026-12-02T00:00:00Z'),
      o('B', OrderStatus.WAITING_MAINTENANCE, '2026-12-01', '2026-12-01T12:00:00Z'),
      o('C', OrderStatus.DELIVERED, '2026-11-01'),
    ]);
    expect([...pos.entries()]).toEqual([['B', 1], ['A', 2]]);
  });
});

describe('compactNumber (eixo de gráfico)', () => {
  it('mostra valores pequenos inteiros e abrevia milhares sem arredondar para o lado errado', () => {
    expect(compactNumber(0)).toBe('0');
    expect(compactNumber(410)).toBe('410');
    expect(compactNumber(999.6)).toBe('1000');
    expect(compactNumber(1000)).toBe('1 mil');
    expect(compactNumber(1500)).toBe('1,5 mil');
    expect(compactNumber(12340)).toBe('12,3 mil');
    expect(compactNumber(2_000_000)).toBe('2 mi');
    expect(compactNumber(-1500)).toBe('-1,5 mil');
    expect(compactNumber(Number.NaN)).toBe('0');
  });
});
