import { describe, expect, it } from 'vitest';
import { OrderStatus, type Part, type PurchaseOrder, type RepairStep, type ServiceOrder } from '../types';
import { groupByPhase, parseTemplateText, stepsProgress, templateToText } from '../lib/workshop';
import { availabilityOf, pendingSummary, reservationsOf, reservedByPart, stockAlerts, usageRows } from '../lib/stock';
import { buildMessage, normalizePhone, whatsappUrl } from '../lib/notifications';

const step = (o: Partial<RepairStep>): RepairStep => ({
  id: Math.random().toString(), orderId: 'OS-1', position: 1, phase: 'Reparo', title: 't',
  required: true, visibleToClient: true, done: false, ...o,
});

describe('progresso da bancada', () => {
  it('só libera finalizar quando as obrigatórias estão feitas (opcional não trava)', () => {
    const steps = [step({ done: true }), step({ required: false }), step({ done: true })];
    expect(stepsProgress(steps)).toMatchObject({ done: 2, total: 3, percent: 67, requiredPending: 0, canFinish: true });
    expect(stepsProgress([...steps, step({})]).canFinish).toBe(false);
  });
  it('sem etapas não pode finalizar (o roteiro ainda não foi aplicado)', () => {
    expect(stepsProgress([])).toMatchObject({ total: 0, percent: 0, canFinish: false });
  });
  it('agrupa pelas fases na ordem do conserto, respeitando a posição', () => {
    const g = groupByPhase([
      step({ phase: 'Testes', position: 5, title: 'c' }), step({ phase: 'Diagnóstico', position: 2, title: 'b' }),
      step({ phase: 'Diagnóstico', position: 1, title: 'a' }), step({ phase: 'Outra', position: 9, title: 'z' }),
    ]);
    expect(g.map((x) => x.phase)).toEqual(['Diagnóstico', 'Testes', 'Outra']);
    expect(g[0].steps.map((s) => s.title)).toEqual(['a', 'b']);
  });
});

describe('editor de roteiro em texto', () => {
  it('lê fase | título | dica e "?" como opcional; ida e volta preserva', () => {
    const steps = parseTemplateText('Diagnóstico | Medir fonte | Use o multímetro\nReparo | Atualizar firmware?\nSó o título');
    expect(steps).toEqual([
      { phase: 'Diagnóstico', title: 'Medir fonte', hint: 'Use o multímetro', required: true },
      { phase: 'Reparo', title: 'Atualizar firmware', required: false },
      { phase: 'Reparo', title: 'Só o título', required: true },
    ]);
    expect(parseTemplateText(templateToText(steps))).toEqual(steps);
  });
});

const part = (id: string, quantity: number, minStock = 2): Part => ({ id, name: id, code: id, category: 'x', quantity, minStock, price: 1, location: '' });
const order = (o: Partial<ServiceOrder>): ServiceOrder => ({
  id: 'OS-1', clientId: 'c', model: 'm', serialNumber: '', condition: '', faultDescription: '', accessories: [], entryDate: '',
  status: OrderStatus.WAITING_APPROVAL, serviceType: 'Paid', items: [], laborCost: 0, photos: [], ...o,
});

describe('reserva e disponibilidade', () => {
  it('reserva só o que falta confirmar: OS abertas (menos o já baixado) e venda pendente', () => {
    const r = reservedByPart(
      [
        order({ items: [{ partId: 'a', quantity: 2, unitPrice: 1 }] }), // orçamento: reserva 2
        order({ id: 'OS-2', status: OrderStatus.IN_REPAIR, items: [{ partId: 'a', quantity: 5, unitPrice: 1, consumedQty: 3 }] }), // em reparo: faltam 2
        order({ id: 'OS-3', status: OrderStatus.RETURN, items: [{ partId: 'a', quantity: 9, unitPrice: 1 }] }), // devolvida: libera
        order({ id: 'OS-4', status: OrderStatus.DELIVERED, items: [{ partId: 'a', quantity: 9, unitPrice: 1 }] }), // entregue: libera
        order({ id: 'OS-5', status: OrderStatus.COMPLETED, items: [{ partId: 'a', quantity: 4, unitPrice: 1, consumedQty: 4 }] }), // tudo confirmado
      ],
      [{ id: 'OC-1', status: 'Pendente', stockDeducted: false, items: [{ partId: 'a', quantity: 1, unitPrice: 1 }] } as PurchaseOrder,
       { id: 'OC-2', status: 'Pago', stockDeducted: true, items: [{ partId: 'a', quantity: 5, unitPrice: 1 }] } as PurchaseOrder],
    );
    expect(r.get('a')).toBe(5); // 2 + 2 + 1
  });
  it('bancada: linhas por peça com pendência, saldo físico e bloqueio sem saldo', () => {
    const rows = usageRows(
      order({ items: [{ partId: 'a', quantity: 3, unitPrice: 1, consumedQty: 1 }, { partId: 'a', quantity: 1, unitPrice: 1 }, { partId: 'b', quantity: 2, unitPrice: 1 }, { partId: 'x', quantity: 1, unitPrice: 1 }] }),
      [part('a', 5), part('b', 1)],
    );
    expect(rows.find((r) => r.partId === 'a')).toMatchObject({ qty: 4, consumed: 1, pending: 3, onHand: 5, enough: true });
    expect(rows.find((r) => r.partId === 'b')).toMatchObject({ pending: 2, onHand: 1, enough: false });
    expect(rows.find((r) => r.partId === 'x')).toMatchObject({ missing: true, enough: false });
    expect(pendingSummary(order({ items: [{ partId: 'b', quantity: 2, unitPrice: 1 }] }), [part('b', 1)])).toBe('2× b');
    expect(pendingSummary(order({ items: [{ partId: 'b', quantity: 2, unitPrice: 1, consumedQty: 2 }] }), [part('b', 1)])).toBe('');
  });
  it('lista de onde vem a reserva de uma peça (mesma regra do total)', () => {
    const orders = [
      order({ id: 'OS-1', items: [{ partId: 'a', quantity: 2, unitPrice: 1 }] }),
      order({ id: 'OS-2', status: OrderStatus.IN_REPAIR, items: [{ partId: 'a', quantity: 5, unitPrice: 1, consumedQty: 3 }] }),
      order({ id: 'OS-3', status: OrderStatus.DELIVERED, items: [{ partId: 'a', quantity: 9, unitPrice: 1 }] }),
      order({ id: 'OS-4', items: [{ partId: 'b', quantity: 1, unitPrice: 1 }] }),
    ];
    const pos = [{ id: 'OC-1', clientId: 'c', status: 'Pendente', stockDeducted: false, items: [{ partId: 'a', quantity: 1, unitPrice: 1 }] } as PurchaseOrder];
    const rows = reservationsOf('a', orders, pos);
    expect(rows.map((r) => [r.kind, r.id, r.qty])).toEqual([['os', 'OS-1', 2], ['os', 'OS-2', 2], ['oc', 'OC-1', 1]]);
    expect(rows.reduce((s, r) => s + r.qty, 0)).toBe(reservedByPart(orders, pos).get('a'));
    expect(reservationsOf('zzz', orders, pos)).toEqual([]);
  });
  it('classifica o nível e sugere reposição até 2× o mínimo', () => {
    const r = new Map([['b', 6]]);
    expect(availabilityOf(part('a', 0), r).level).toBe('out');
    expect(availabilityOf(part('b', 5), r)).toMatchObject({ level: 'short', available: -1, reorder: 5 });
    expect(availabilityOf(part('c', 2), r)).toMatchObject({ level: 'low', reorder: 2 });
    expect(availabilityOf(part('d', 10), r)).toMatchObject({ level: 'ok', reorder: 0 });
    expect(stockAlerts([part('d', 10), part('c', 2), part('a', 0)], r).map((x) => x.part.id)).toEqual(['a', 'c']);
  });
});

describe('mensagens ao cliente', () => {
  it('normaliza telefone brasileiro e recusa lixo', () => {
    expect(normalizePhone('(11) 98765-4321')).toBe('5511987654321');
    expect(normalizePhone('+55 11 3344-5566')).toBe('551133445566');
    expect(normalizePhone('123')).toBeNull();
    expect(whatsappUrl('abc', 'oi')).toBeNull();
  });
  it('monta o texto com nome, modelo, OS e link, e codifica a URL', () => {
    const msg = buildMessage({
      order: order({ id: 'OS-2026-0009', model: 'LS 600d Pro', status: OrderStatus.COMPLETED }),
      client: { name: 'beatriz nogueira', phone: '', email: '' }, trackingUrl: 'https://x/#/tracking/OS?token=t',
    });
    expect(msg).toContain('Olá, Beatriz!');
    expect(msg).toContain('LS 600d Pro');
    expect(msg).toContain('OS-2026-0009');
    expect(msg).toContain('https://x/#/tracking/OS?token=t');
    expect(msg).not.toContain('OS OS-');
    const empresa = buildMessage({ order: order({ status: OrderStatus.WAITING_APPROVAL }), client: { name: 'Estúdio Luz & Cena Ltda', document: '12.345.678/0001-90', phone: '', email: '' }, trackingUrl: 'u' });
    expect(empresa).toContain('Olá, Estúdio Luz & Cena Ltda!');
    expect(whatsappUrl('11987654321', msg)).toMatch(/^https:\/\/wa\.me\/5511987654321\?text=Ol%C3%A1/);
  });
});
