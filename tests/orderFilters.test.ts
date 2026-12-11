import { describe, expect, it } from 'vitest';
import { OrderStatus, type ServiceOrder } from '../types';
import { countByFilter, filterOrders, matchesSearch, parseFilter } from '../lib/orderFilters';
import type { SlaInfo } from '../lib/sla';

const order = (id: string, status: OrderStatus, extra: Partial<ServiceOrder> = {}) =>
  ({ id, status, model: 'LS 600d Pro', serialNumber: 'SN1', clientId: 'c1', ...extra }) as ServiceOrder;
const late = { level: 'late' } as SlaInfo;
const ok = { level: 'ok' } as SlaInfo;

const orders = [
  order('OS-1', OrderStatus.PENDING),
  order('OS-2', OrderStatus.IN_REPAIR, { model: 'Amaran 300c', serialNumber: 'XYZ99', clientId: 'c2' }),
  order('OS-3', OrderStatus.COMPLETED),
  order('OS-4', OrderStatus.DELIVERED),
];
const sla = { 'OS-1': late, 'OS-2': ok, 'OS-3': late, 'OS-4': late };
const names: Record<string, string> = { c1: 'Estúdio Luz & Cena', c2: 'Marina Albuquerque' };
const ctx = { clientName: (id: string) => names[id] ?? '', sla };
const ids = (f: Parameters<typeof filterOrders>[1], search = '') => filterOrders(orders, f, search, ctx).map((o) => o.id);

describe('filtros da lista de OS', () => {
  it('"em aberto" esconde as entregues; "todas" mostra tudo', () => {
    expect(ids('abertas')).toEqual(['OS-1', 'OS-2', 'OS-3']);
    expect(ids('todas')).toEqual(['OS-1', 'OS-2', 'OS-3', 'OS-4']);
  });

  it('"atrasadas" considera só OS abertas com prazo vencido (entregue não atrasa)', () => {
    expect(ids('atrasadas')).toEqual(['OS-1', 'OS-3']);
  });

  it('filtra por situação', () => {
    expect(ids(OrderStatus.IN_REPAIR)).toEqual(['OS-2']);
    expect(ids(OrderStatus.DELIVERED)).toEqual(['OS-4']);
  });

  it('a busca procura em todas as OS, ignorando o filtro, e acha por cliente, modelo, série e número', () => {
    expect(ids(OrderStatus.PENDING, 'delivered-nao-existe')).toEqual([]);
    expect(ids(OrderStatus.PENDING, 'os-4')).toEqual(['OS-4']); // entregue, fora do filtro, mas achada
    expect(ids('abertas', 'marina')).toEqual(['OS-2']);
    expect(ids('abertas', 'xyz99')).toEqual(['OS-2']);
    expect(ids('abertas', 'amaran 300')).toEqual(['OS-2']);
  });

  it('a busca ignora acento e maiúsculas e exige todas as palavras', () => {
    expect(matchesSearch(orders[0], 'ESTUDIO luz', 'Estúdio Luz & Cena')).toBe(true);
    expect(matchesSearch(orders[0], 'estudio marina', 'Estúdio Luz & Cena')).toBe(false);
    expect(matchesSearch(orders[0], '   ', '')).toBe(true);
  });

  it('conta cada filtro', () => {
    const c = countByFilter(orders, sla);
    expect(c.abertas).toBe(3);
    expect(c.atrasadas).toBe(2);
    expect(c.todas).toBe(4);
    expect(c[OrderStatus.PENDING]).toBe(1);
    expect(c[OrderStatus.DIAGNOSING]).toBe(0);
  });

  it('valor desconhecido na URL volta para "em aberto"', () => {
    expect(parseFilter('lixo')).toBe('abertas');
    expect(parseFilter(null)).toBe('abertas');
    expect(parseFilter('atrasadas')).toBe('atrasadas');
    expect(parseFilter('Pronto')).toBe(OrderStatus.COMPLETED);
  });
});
