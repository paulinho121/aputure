import { describe, expect, it } from 'vitest';
import {
  deltaPercent, inPeriod, previousPeriod, resolvePeriod, servicesReport, statusTarget, stockReport, toCsv, warrantyReport,
} from '../lib/reports';
import { allResolved, isLate, isOpenRequest, waitingDays } from '../lib/partRequests';
import { OrderStatus, type OrderEvent, type Part, type PartRequest, type ServiceOrder, type StockMovement } from '../types';

const NOW = new Date(2026, 5, 20, 12, 0, 0); // 20/06/2026
const iso = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).toISOString();
const JUNE = resolvePeriod('month', {}, NOW);

const part = (over: Partial<Part>): Part => ({ id: 'p1', name: 'Fonte', code: 'F1', category: 'Fonte', quantity: 10, minStock: 2, price: 100, location: '', ...over });
const mv = (over: Partial<StockMovement>): StockMovement => ({ id: Math.random().toString(), partId: 'p1', delta: -1, balanceAfter: 0, reason: 'service_order', createdAt: iso(2026, 6, 10), ...over });
const order = (over: Partial<ServiceOrder>): ServiceOrder => ({
  id: 'OS-1', clientId: 'c', model: 'LS 600d', serialNumber: 'X', condition: '', faultDescription: '', accessories: [],
  entryDate: iso(2026, 6, 5), status: OrderStatus.PENDING, serviceType: 'Paid', items: [], laborCost: 0, photos: [], ...over,
});
const ev = (orderId: string, to: string, at: string): OrderEvent => ({ id: Math.random().toString(), orderType: 'service', orderId, kind: 'status', summary: `Status: Recebido → ${to}`, data: { to }, createdAt: at });
const req = (over: Partial<PartRequest>): PartRequest => ({ id: 'r', orderId: 'OS-1', status: 'requested', items: [{ name: 'Fonte', qty: 1 }], requestedAt: iso(2026, 6, 1), ...over });

describe('período', () => {
  it('este mês vai do dia 1 ao fim de hoje; mês passado fecha no último dia', () => {
    expect(JUNE.from).toEqual(new Date(2026, 5, 1));
    const last = resolvePeriod('last_month', {}, NOW);
    expect(last.from).toEqual(new Date(2026, 4, 1));
    expect(last.to.getDate()).toBe(31);
  });
  it('período anterior tem o mesmo tamanho e termina antes do atual', () => {
    const p = previousPeriod(resolvePeriod('30d', {}, NOW))!;
    expect(p.to.getTime()).toBeLessThan(resolvePeriod('30d', {}, NOW).from.getTime());
    const len = (x: { from: Date; to: Date }) => Math.round((x.to.getTime() - x.from.getTime()) / 86_400_000);
    expect(len(p)).toBe(len(resolvePeriod('30d', {}, NOW)));
    expect(previousPeriod(resolvePeriod('all', {}, NOW))).toBeNull();
  });
  it('data só com dia vale no dia local (sem voltar para ontem)', () => {
    expect(inPeriod('2026-06-01', JUNE)).toBe(true);
    expect(inPeriod('2026-05-31', JUNE)).toBe(false);
  });
  it('variação percentual: sem base não compara', () => {
    expect(deltaPercent(150, 100)).toBe(50);
    expect(deltaPercent(50, 100)).toBe(-50);
    expect(deltaPercent(10, 0)).toBeNull();
  });
});

describe('relatório de estoque', () => {
  const parts = [
    part({ id: 'p1', quantity: 3, minStock: 5, price: 100 }),                 // abaixo do mínimo
    part({ id: 'p2', name: 'Cabo', code: 'C1', quantity: 40, minStock: 5, price: 10, category: 'Cabo' }), // parado
    part({ id: 'p3', name: 'Placa', code: 'P1', quantity: 0, minStock: 0, price: 50 }),                  // zerado
  ];
  const moves = [
    mv({ partId: 'p1', delta: -6, createdAt: iso(2026, 6, 10) }),
    mv({ partId: 'p1', delta: 1, reason: 'return', createdAt: iso(2026, 6, 12) }),
    mv({ partId: 'p1', delta: -2, reason: 'manual', createdAt: iso(2026, 6, 15) }),       // perda
    mv({ partId: 'p2', delta: 40, reason: 'initial', createdAt: iso(2026, 1, 1) }),
    mv({ partId: 'p2', delta: -1, createdAt: iso(2026, 2, 1) }),                            // última saída há > 90 dias
  ];
  const r = stockReport(parts, moves, JUNE, NOW);

  it('valor e unidades em estoque', () => {
    expect(r.skus).toBe(3);
    expect(r.units).toBe(43);
    expect(r.value).toBe(3 * 100 + 40 * 10);
  });
  it('consumo líquido considera devoluções e ignora ajustes', () => {
    expect(r.consumedUnits).toBe(5);
    expect(r.top[0].part.id).toBe('p1');
    expect(r.top[0].consumed).toBe(5);
  });
  it('perdas por ajuste manual são contadas à parte', () => {
    expect(r.adjustments).toMatchObject({ count: 1, lostUnits: 2, lostValue: 200 });
  });
  it('reposição: abaixo do mínimo aparece com sugestão; zerado sem mínimo não', () => {
    const ids = r.reorder.map((l) => l.part.id);
    expect(ids).toContain('p1');
    expect(ids).not.toContain('p3');
    expect(r.reorder.find((l) => l.part.id === 'p1')!.suggested).toBeGreaterThan(0);
  });
  it('parados: com saldo e sem saída há mais de 90 dias', () => {
    expect(r.stale.map((s) => s.part.id)).toEqual(['p2']);
    expect(r.zero.map((p) => p.id)).toEqual(['p3']);
    expect(r.staleReliable).toBe(true);
  });
  it('histórico curto não finge que sabe o que está parado', () => {
    const short = stockReport(parts, [mv({ partId: 'p1', createdAt: iso(2026, 6, 10) })], JUNE, NOW);
    expect(short.staleReliable).toBe(false);
  });
});

describe('relatório de serviços', () => {
  const orders = [
    order({ id: 'A', entryDate: iso(2026, 6, 2), status: OrderStatus.DELIVERED }),
    order({ id: 'B', entryDate: iso(2026, 6, 4), status: OrderStatus.COMPLETED, serviceType: 'Warranty', model: 'ls  600D' }),
    order({ id: 'C', entryDate: iso(2026, 4, 1), status: OrderStatus.WAITING_PARTS }),
    order({ id: 'D', entryDate: iso(2026, 6, 18), status: OrderStatus.RETURN }),
  ];
  const events = [
    ev('A', 'Pronto', iso(2026, 6, 6, 12)),
    ev('A', 'Entregue', iso(2026, 6, 8)),
    ev('B', 'Pronto', iso(2026, 6, 10, 12)),
    ev('C', 'Em Reparo', iso(2026, 6, 10)),
  ];
  const r = servicesReport(orders, events, JUNE, NOW);

  it('abertas e tipos no período', () => {
    expect(r.opened).toBe(3);
    expect(r.paid).toBe(2);
    expect(r.warranty).toBe(1);
    expect(r.returned).toBe(1);
  });
  it('prazo de conclusão usa o 1º evento Pronto/Entregue', () => {
    expect(r.completed.map((c) => c.order.id).sort()).toEqual(['A', 'B']);
    expect(r.completed.find((c) => c.order.id === 'A')!.days).toBe(4);
    expect(r.avgDays).toBe(5);
    expect(r.medianDays).toBe(5);
  });
  it('em aberto agora, por idade, com a mais antiga primeiro', () => {
    expect(r.openNow).toBe(2);
    expect(r.aging.find((a) => a.label === 'Mais de 30 dias')!.count).toBe(1);
    expect(r.oldest[0].order.id).toBe('C');
  });
  it('modelos agrupam grafias diferentes', () => {
    expect(r.topModels[0]).toMatchObject({ count: 3, warranty: 1 });
  });
  it('lê o destino do status também em eventos antigos (sem data)', () => {
    expect(statusTarget({ kind: 'status', summary: 'Status: Recebido → Pronto' })).toBe('Pronto');
    expect(statusTarget({ kind: 'note', summary: 'x → y' })).toBeNull();
  });
});

describe('pedidos de peças e relatório de garantia', () => {
  it('atrasado = em aberto com previsão vencida', () => {
    expect(isLate({ status: 'shipped', eta: '2026-06-10' }, '2026-06-20')).toBe(true);
    expect(isLate({ status: 'received', eta: '2026-06-10' }, '2026-06-20')).toBe(false);
    expect(isLate({ status: 'shipped' }, '2026-06-20')).toBe(false);
    expect(isOpenRequest({ status: 'cancelled' })).toBe(false);
  });
  it('dias de espera: até hoje se aberto, até a chegada se recebido', () => {
    expect(waitingDays(req({ requestedAt: iso(2026, 6, 10) }), NOW)).toBe(10);
    expect(waitingDays(req({ requestedAt: iso(2026, 6, 10), status: 'received', receivedAt: iso(2026, 6, 15) }), NOW)).toBe(5);
  });
  it('OS liberada quando todos os pedidos foram resolvidos e algum chegou', () => {
    expect(allResolved([{ status: 'received' }, { status: 'cancelled' }])).toBe(true);
    expect(allResolved([{ status: 'received' }, { status: 'shipped' }])).toBe(false);
    expect(allResolved([{ status: 'cancelled' }])).toBe(false);
    expect(allResolved([])).toBe(false);
  });
  it('resumo: garantias, pedidos abertos/atrasados e espera média', () => {
    const orders = [order({ id: 'B', serviceType: 'Warranty', status: OrderStatus.COMPLETED, items: [{ partId: 'p', quantity: 2, unitPrice: 50 }], laborCost: 30 }), order({ id: 'A' })];
    const requests = [
      req({ id: '1', status: 'shipped', eta: '2026-06-15', requestedAt: iso(2026, 6, 5) }),
      req({ id: '2', status: 'received', requestedAt: iso(2026, 6, 1), receivedAt: iso(2026, 6, 9) }),
      req({ id: '3', status: 'requested', requestedAt: iso(2026, 6, 19) }),
    ];
    const r = warrantyReport(orders, requests, [], JUNE, NOW);
    expect(r.orders).toBe(1);
    expect(r.share).toBe(50);
    expect(r.cost).toBeGreaterThan(0);
    expect(r.requests.open.map((o) => o.request.id)).toEqual(['1', '3']);
    expect(r.requests.open[0].late).toBe(true);
    expect(r.requests.late).toBe(1);
    expect(r.requests.avgWaitDays).toBe(8);
  });
});

describe('exportação CSV', () => {
  it('separa por ponto e vírgula, usa vírgula decimal e protege fórmulas', () => {
    const csv = toCsv(['Nome', 'Valor'], [['=HYPERLINK("x")', 12.5], ['A;B "c"', -3]]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain('12,5');
    expect(csv).toContain('"A;B ""c"""');
    expect(csv).toContain(';-3'.replace('-3', '-3'));
  });
});
