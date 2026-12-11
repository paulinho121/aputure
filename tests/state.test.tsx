// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createFakeSupabase } from './fakeSupabase';
import { OrderStatus, type ServiceOrder } from '../types';

let fake: ReturnType<typeof createFakeSupabase>;
vi.mock('../lib/supabase', () => ({ get supabase() { return fake.client; } }));

const { AppProvider, useApp } = await import('../context/AppContext');
const { toast } = await import('../components/ui/Toast');

const order = (over: Partial<ServiceOrder> = {}): ServiceOrder => ({
  id: 'OS-2026-0001', clientId: 'c1', model: 'LS 600d', serialNumber: 'X', condition: '', faultDescription: '',
  accessories: [], entryDate: '2026-01-01', status: OrderStatus.WAITING_APPROVAL, serviceType: 'Paid',
  items: [{ partId: 'p1', quantity: 2, unitPrice: 100 }], laborCost: 50, discount: 10, photos: [], ...over,
});

const seedRows = () => ({
  parts: [{ id: 'p1', name: 'Fonte', code: 'F1', quantity: 10, min_stock: 2, price: 100 }],
  service_orders: [{ id: 'OS-2026-0001', client_id: 'c1', model: 'LS 600d', status: 'Aguardando Aprovação', stock_deducted: false, created_at: '2026-01-01' }],
  service_order_items: [{ id: 'i1', service_order_id: 'OS-2026-0001', part_id: 'p1', quantity: 2, unit_price: '100.00' }],
  clients: [{ id: 'c1', name: 'Ana' }],
  // a equipe só carrega os dados internos com perfil de equipe
  profiles: [{ id: 'u1', role: 'tecnico', is_master: false, full_name: 'Técnico' }],
});

const mount = async () => {
  const hook = renderHook(() => useApp(), { wrapper: ({ children }) => <AppProvider>{children}</AppProvider> });
  await waitFor(() => expect(hook.result.current.user).not.toBeNull());
  await waitFor(() => expect(hook.result.current.orders.length).toBeGreaterThan(0));
  // A fila de avisos carrega em segundo plano ao entrar; os testes abaixo conferem só o que a ação do usuário chama.
  await waitFor(() => expect(fake.rpcCalls.some((c) => c.name === 'pending_customer_notices')).toBe(true));
  fake.rpcCalls.length = 0;
  return hook;
};

beforeEach(() => {
  fake = createFakeSupabase(seedRows());
  fake.signedInAs();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('carga e logout', () => {
  it('carrega os dados ao entrar e apaga tudo da memória ao sair', async () => {
    const { result } = await mount();
    expect(result.current.parts).toHaveLength(1);
    expect(result.current.clients).toHaveLength(1);
    expect(result.current.orders[0].items).toEqual([{ partId: 'p1', quantity: 2, unitPrice: 100, consumedQty: 0 }]);

    await act(async () => { await result.current.logout(); });
    await waitFor(() => expect(result.current.user).toBeNull());
    expect(result.current.parts).toEqual([]);
    expect(result.current.orders).toEqual([]);
    expect(result.current.clients).toEqual([]);
  });

  it('sem sessão salva, authLoading termina e nada é carregado', async () => {
    fake = createFakeSupabase(seedRows());
    const { result } = renderHook(() => useApp(), { wrapper: ({ children }) => <AppProvider>{children}</AppProvider> });
    await waitFor(() => expect(result.current.authLoading).toBe(false));
    expect(result.current.user).toBeNull();
    expect(result.current.parts).toEqual([]);
  });
});

describe('ordens de serviço', () => {
  it('mudar de status não baixa estoque: a baixa é por peça confirmada na bancada', async () => {
    const { result } = await mount();
    let ok = false;
    await act(async () => { ok = await result.current.updateOrder(order({ status: OrderStatus.IN_REPAIR })); });
    expect(ok).toBe(true);
    expect(fake.rpcCalls.map((c) => c.name)).toEqual(['replace_service_order_items']);
    expect(fake.rpcCalls[0].args).toEqual({ p_order_id: 'OS-2026-0001', p_items: [{ part_id: 'p1', quantity: 2, unit_price: 100 }] });
  });

  it('confirmar peça usada: chama o banco e recarrega a OS e o saldo', async () => {
    const { result } = await mount();
    fake.rpcHandlers.confirm_part_usage = () => {
      fake.tables.parts[0].quantity = 8;
      fake.tables.service_order_items[0].consumed_qty = 2;
      return { data: 8, error: null };
    };
    let ok = false;
    await act(async () => { ok = await result.current.confirmPartUsage('OS-2026-0001', 'p1', 2); });
    expect(ok).toBe(true);
    expect(fake.rpcCalls.at(-1)).toEqual({ name: 'confirm_part_usage', args: { p_order_id: 'OS-2026-0001', p_part_id: 'p1', p_qty: 2 } });
    await waitFor(() => expect(result.current.parts[0].quantity).toBe(8));
    expect(result.current.orders[0].items[0].consumedQty).toBe(2);
  });

  it('confirmar sem saldo: mostra o erro do banco, devolve false e recarrega o que vale', async () => {
    const { result } = await mount();
    const err = vi.spyOn(toast, 'error');
    fake.failOn({ rpc: 'confirm_part_usage', message: 'Saldo insuficiente de Fonte (F1): saldo 0, precisa de 2' });
    let ok = true;
    await act(async () => { ok = await result.current.confirmPartUsage('OS-2026-0001', 'p1', 2); });
    expect(ok).toBe(false);
    expect(err).toHaveBeenCalledWith(expect.stringContaining('Saldo insuficiente'));
  });

  it('desfazer confirmação e confirmar todas usam as funções do banco', async () => {
    const { result } = await mount();
    await act(async () => { await result.current.unconfirmPartUsage('OS-2026-0001', 'p1', 1, ' peça errada '); });
    await act(async () => { await result.current.confirmAllPartUsage('OS-2026-0001'); });
    expect(fake.rpcCalls.map((c) => c.name)).toEqual(['unconfirm_part_usage', 'confirm_all_part_usage']);
    expect(fake.rpcCalls[0].args).toEqual({ p_order_id: 'OS-2026-0001', p_part_id: 'p1', p_qty: 1, p_note: 'peça errada' });
  });

  it('em "Aguardando Aprovação" não baixa estoque nem recarrega as peças', async () => {
    const { result } = await mount();
    const partsReads = () => fake.calls.filter((c) => c.table === 'parts' && c.op === 'select' && c.range).length; // leituras da lista completa
    const before = partsReads();
    await act(async () => { await result.current.updateOrder(order()); });
    expect(fake.rpcCalls.map((c) => c.name)).toEqual(['replace_service_order_items']);
    expect(partsReads()).toBe(before);
  });

  it('nunca envia stock_deducted do cliente ao banco', async () => {
    const { result } = await mount();
    await act(async () => { await result.current.updateOrder(order({ stockDeducted: false })); });
    const upd = fake.calls.find((c) => c.table === 'service_orders' && c.op === 'update')!;
    expect(upd.payload).not.toHaveProperty('stock_deducted');
    expect(upd.payload.discount).toBe(10);
  });

  it('concluir a OS não chama baixa nenhuma (o banco exige as peças confirmadas)', async () => {
    const { result } = await mount();
    await act(async () => { await result.current.updateOrder(order({ status: OrderStatus.COMPLETED })); });
    expect(fake.rpcCalls.map((c) => c.name)).toEqual(['replace_service_order_items']);
  });

  it('falha ao trocar itens: devolve false e avisa', async () => {
    const { result } = await mount();
    const err = vi.spyOn(toast, 'error');
    fake.failOn({ rpc: 'replace_service_order_items', message: 'estoque insuficiente' });
    let ok = true;
    await act(async () => { ok = await result.current.updateOrder(order()); });
    expect(ok).toBe(false);
    expect(err).toHaveBeenCalledWith(expect.stringContaining('estoque insuficiente'));
  });

  it('addOrder: se as peças falharem, a OS recém-criada é removida', async () => {
    const { result } = await mount();
    fake.failOn({ rpc: 'replace_service_order_items', message: 'falhou' });
    let ok = true;
    await act(async () => { ok = await result.current.addOrder(order({ id: 'OS-2026-0002' })); });
    expect(ok).toBe(false);
    expect(fake.tables.service_orders.find((o) => o.id === 'OS-2026-0002')).toBeUndefined();
  });

  it('addOrder com sucesso aparece na lista sem recarregar tudo', async () => {
    const { result } = await mount();
    const listReads = () => fake.calls.filter((c) => c.table === 'service_orders' && c.op === 'select' && !c.filters.length).length;
    const before = listReads();
    await act(async () => { await result.current.addOrder(order({ id: 'OS-2026-0002' })); });
    expect(result.current.orders.map((o) => o.id)).toContain('OS-2026-0002');
    expect(listReads()).toBe(before);
  });

  it('excluir remove da lista e usa estado atual (não um antigo)', async () => {
    const { result } = await mount();
    await act(async () => { await result.current.addOrder(order({ id: 'OS-2026-0002' })); });
    await act(async () => { await result.current.deleteOrder('OS-2026-0001'); });
    expect(result.current.orders.map((o) => o.id)).toEqual(['OS-2026-0002']);
  });
});

describe('exclusão devolve estoque', () => {
  it('OS que já baixou peças: exclui pelo banco, recarrega as peças e avisa', async () => {
    const { result } = await mount();
    fake.rpcHandlers.delete_service_order = () => ({ data: true, error: null });
    const before = fake.calls.filter((c) => c.table === 'parts' && c.op === 'select').length;
    const info = vi.spyOn(toast, 'info');
    await act(async () => { await result.current.deleteOrder('OS-2026-0001'); });
    expect(fake.rpcCalls.some((c) => c.name === 'delete_service_order' && c.args.p_order_id === 'OS-2026-0001')).toBe(true);
    expect(result.current.orders.find((o) => o.id === 'OS-2026-0001')).toBeUndefined();
    expect(fake.calls.filter((c) => c.table === 'parts' && c.op === 'select').length).toBeGreaterThan(before);
    expect(info).toHaveBeenCalledWith(expect.stringContaining('devolvidas'));
  });

  it('OS que não baixou: não mexe nas peças', async () => {
    const { result } = await mount();
    fake.rpcHandlers.delete_service_order = () => ({ data: false, error: null });
    const before = fake.calls.filter((c) => c.table === 'parts' && c.op === 'select').length;
    await act(async () => { await result.current.deleteOrder('OS-2026-0001'); });
    expect(fake.calls.filter((c) => c.table === 'parts' && c.op === 'select').length).toBe(before);
  });

  it('se o banco recusar, a OS continua na lista e o erro aparece', async () => {
    const { result } = await mount();
    const err = vi.spyOn(toast, 'error');
    fake.failOn({ rpc: 'delete_service_order', message: 'sem permissão' });
    await act(async () => { await result.current.deleteOrder('OS-2026-0001'); });
    expect(result.current.orders.find((o) => o.id === 'OS-2026-0001')).toBeDefined();
    expect(err).toHaveBeenCalledWith(expect.stringContaining('sem permissão'));
  });

  it('OC paga: exclui pelo banco e devolve', async () => {
    fake.tables.purchase_orders = [{ id: 'OC-2026-0001', client_id: 'c1', status: 'Pago', total_amount: 200, stock_deducted: true }];
    const { result } = await mount();
    await waitFor(() => expect(result.current.purchaseOrders).toHaveLength(1));
    fake.rpcHandlers.delete_purchase_order = () => ({ data: true, error: null });
    await act(async () => { await result.current.deletePurchaseOrder('OC-2026-0001'); });
    expect(fake.rpcCalls.some((c) => c.name === 'delete_purchase_order')).toBe(true);
    expect(result.current.purchaseOrders).toHaveLength(0);
  });
});

describe('ordens de compra', () => {
  it('Pago baixa o estoque uma vez', async () => {
    fake.tables.purchase_orders = [{ id: 'OC-2026-0001', client_id: 'c1', status: 'Pendente', total_amount: 200, stock_deducted: false }];
    const { result } = await mount();
    await waitFor(() => expect(result.current.purchaseOrders).toHaveLength(1));
    const oc = { ...result.current.purchaseOrders[0], status: 'Pago', items: [{ partId: 'p1', quantity: 1, unitPrice: 100 }] };
    await act(async () => { await result.current.updatePurchaseOrder(oc); });
    expect(fake.rpcCalls.map((c) => c.name)).toEqual(['replace_purchase_order_items', 'deduct_purchase_order_stock']);
  });
});

describe('estoque', () => {
  it('lê mais de 1.000 peças em páginas, sem cortar', async () => {
    fake = createFakeSupabase({
      parts: Array.from({ length: 2500 }, (_, i) => ({ id: `p${i}`, name: `Peça ${i}`, code: `C${i}`, quantity: 1 })),
      profiles: [{ id: 'u1', role: 'tecnico', is_master: false }],
    });
    fake.signedInAs();
    const { result } = renderHook(() => useApp(), { wrapper: ({ children }) => <AppProvider>{children}</AppProvider> });
    await waitFor(() => expect(result.current.parts).toHaveLength(2500));
    const reads = fake.calls.filter((c) => c.table === 'parts' && c.op === 'select');
    expect(reads.map((r) => r.range)).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });

  it('importação: soma códigos repetidos, atualiza existentes e cadastra novos', async () => {
    const { result } = await mount();
    let res: any;
    await act(async () => {
      res = await result.current.bulkUpdateQuantities([
        { code: 'F1', quantity: 3 },
        { code: 'F1', quantity: 2 },
        { code: 'NOVO', quantity: 7, name: 'Cabo', price: 9 },
      ]);
    });
    expect(res).toEqual({ success: 2, created: 1, errors: [] });
    // vira UM recebimento: códigos repetidos somados, existente por part_id e novo por new_part
    const call = fake.rpcCalls.find((c) => c.name === 'receive_goods')!;
    expect(call.args.p_items).toEqual([
      { part_id: 'p1', qty: 5, unit_cost: null },
      { new_part: expect.objectContaining({ name: 'Cabo', code: 'NOVO', price: 9 }), qty: 7, unit_cost: 9 },
    ]);
  });

  it('exclusão em massa remove só as escolhidas', async () => {
    fake.tables.parts.push({ id: 'p2', name: 'B', code: 'B', quantity: 1 }, { id: 'p3', name: 'C', code: 'C', quantity: 1 });
    const { result } = await mount();
    await waitFor(() => expect(result.current.parts).toHaveLength(3));
    await act(async () => { await result.current.bulkDeleteParts(['p2', 'p3']); });
    expect(result.current.parts.map((p) => p.id)).toEqual(['p1']);
  });

  it('falha ao atualizar peça: desfaz a mudança otimista e retorna false', async () => {
    const { result } = await mount();
    fake.failOn({ table: 'parts', op: 'update', message: 'negado' });
    let ok = true;
    await act(async () => { ok = await result.current.updatePart({ ...result.current.parts[0], name: 'Mudou' }); });
    expect(ok).toBe(false);
    await waitFor(() => expect(result.current.parts[0].name).toBe('Fonte'));
  });
});

describe('atualização automática das OS', () => {
  const comeBack = (ms = 11_000) => {
    const now = Date.now();
    const spy = vi.spyOn(Date, 'now').mockReturnValue(now + ms);
    act(() => { window.dispatchEvent(new Event('focus')); });
    return spy;
  };

  it('o cliente autoriza pelo link: a equipe vê a OS na fila e é avisada, sem recarregar a página', async () => {
    const { result } = await mount();
    const ok = vi.spyOn(toast, 'success');
    fake.tables.service_orders[0].status = 'Aguardando Manutenção'; // o cliente respondeu em outro aparelho
    const spy = comeBack();
    await waitFor(() => expect(result.current.orders[0].status).toBe(OrderStatus.WAITING_MAINTENANCE));
    expect(ok).toHaveBeenCalledWith(expect.stringContaining('OS-2026-0001'));
    spy.mockRestore();
  });

  it('o cliente recusa pelo link: avisa que recusou', async () => {
    const { result } = await mount();
    const info = vi.spyOn(toast, 'info');
    fake.tables.service_orders[0].status = 'Devolução';
    const spy = comeBack();
    await waitFor(() => expect(result.current.orders[0].status).toBe(OrderStatus.RETURN));
    expect(info).toHaveBeenCalledWith(expect.stringContaining('recusou'));
    spy.mockRestore();
  });

  it('nada mudou: não avisa e não recarrega; e voltar à aba logo em seguida não repete a conferência', async () => {
    const { result } = await mount();
    const ok = vi.spyOn(toast, 'success');
    const before = result.current.orders;
    const spy = comeBack();
    await new Promise((r) => setTimeout(r, 50));
    expect(ok).not.toHaveBeenCalled();
    expect(result.current.orders).toBe(before);
    spy.mockRestore();

    const selects = () => fake.calls.filter((c) => c.table === 'service_orders').length;
    const n = selects();
    act(() => { window.dispatchEvent(new Event('focus')); }); // menos de 10 s depois: ignora
    await new Promise((r) => setTimeout(r, 50));
    expect(selects()).toBe(n);
  });
});
