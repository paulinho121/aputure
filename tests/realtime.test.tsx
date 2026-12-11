// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { createFakeSupabase } from './fakeSupabase';
import { OrderStatus } from '../types';

let fake: ReturnType<typeof createFakeSupabase>;
vi.mock('../lib/supabase', () => ({ get supabase() { return fake.client; } }));

const { AppProvider, useApp } = await import('../context/AppContext');
const { toast } = await import('../components/ui/Toast');

const seed = (role = 'atendente') => ({
  parts: [{ id: 'p1', name: 'Fonte', code: 'F1', quantity: 10, min_stock: 2, price: 100 }],
  service_orders: [{ id: 'OS-1', client_id: 'c1', model: 'LS 600d', status: 'Aguardando Aprovação', stock_deducted: false, created_at: '2026-01-01' }],
  service_order_items: [],
  purchase_orders: [],
  purchase_order_items: [],
  clients: [{ id: 'c1', name: 'Ana' }],
  profiles: [{ id: 'u1', role, is_master: false, full_name: 'Fulano' }],
});

const mount = async () => {
  const hook = renderHook(() => useApp(), { wrapper: ({ children }) => <AppProvider>{children}</AppProvider> });
  await waitFor(() => expect(hook.result.current.orders.length).toBeGreaterThan(0));
  await waitFor(() => expect(hook.result.current.liveStatus).toBe('live'));
  return hook;
};
const orderSelects = () => fake.calls.filter((c) => c.table === 'service_orders' && c.op === 'select' && c.filters.some((f: any) => f[0] === 'id' && f[1] === 'eq')).length;

beforeEach(() => {
  fake = createFakeSupabase(seed());
  fake.signedInAs();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('atualização ao vivo', () => {
  it('conecta ao entrar, escuta as tabelas da equipe e desconecta ao sair', async () => {
    const { result } = await mount();
    expect(fake.channels).toHaveLength(1);
    expect(fake.channels[0].handlers.map((h) => h.table).sort()).toEqual(['parts', 'purchase_order_items', 'purchase_orders', 'service_order_items', 'service_orders']);
    await act(async () => { await result.current.logout(); });
    await waitFor(() => expect(fake.channels).toHaveLength(0));
    expect(result.current.liveStatus).toBe('off');
  });

  it('almoxarife só escuta peças; cliente do portal não escuta nada', async () => {
    fake = createFakeSupabase(seed('almoxarife')); fake.signedInAs();
    const h = renderHook(() => useApp(), { wrapper: ({ children }) => <AppProvider>{children}</AppProvider> });
    await waitFor(() => expect(h.result.current.liveStatus).toBe('live'));
    expect(fake.channels[0].handlers.map((x) => x.table)).toEqual(['parts']);
    h.unmount();
    fake = createFakeSupabase(seed('cliente')); fake.signedInAs();
    const c = renderHook(() => useApp(), { wrapper: ({ children }) => <AppProvider>{children}</AppProvider> });
    await waitFor(() => expect(c.result.current.user).not.toBeNull());
    await new Promise((r) => setTimeout(r, 50));
    expect(fake.channels).toHaveLength(0);
    expect(c.result.current.liveStatus).toBe('off');
  });

  it('OS alterada por outra pessoa: recarrega só ela e a tela atualiza', async () => {
    const { result } = await mount();
    fake.tables.service_orders[0].model = 'LS 300x';
    fake.emitRealtime('service_orders', { eventType: 'UPDATE', new: { id: 'OS-1' } });
    await waitFor(() => expect(result.current.orders[0].model).toBe('LS 300x'));
  });

  it('vários eventos seguidos viram um recarregamento só', async () => {
    const { result } = await mount();
    const before = orderSelects();
    fake.tables.service_orders[0].model = 'Novo';
    for (let i = 0; i < 6; i++) fake.emitRealtime('service_orders', { eventType: 'UPDATE', new: { id: 'OS-1' } });
    fake.emitRealtime('service_order_items', { eventType: 'INSERT', new: { service_order_id: 'OS-1' } });
    await waitFor(() => expect(result.current.orders[0].model).toBe('Novo'));
    await new Promise((r) => setTimeout(r, 400));
    expect(orderSelects() - before).toBe(1);
  });

  it('OS excluída por outra pessoa some da tela; nova OS aparece', async () => {
    const { result } = await mount();
    fake.tables.service_orders.push({ id: 'OS-2', client_id: 'c1', model: 'Nova', status: 'Recebido', stock_deducted: false, created_at: '2026-02-01' });
    fake.emitRealtime('service_orders', { eventType: 'INSERT', new: { id: 'OS-2' } });
    await waitFor(() => expect(result.current.orders.map((o) => o.id).sort()).toEqual(['OS-1', 'OS-2']));
    fake.emitRealtime('service_orders', { eventType: 'DELETE', old: { id: 'OS-1' } });
    await waitFor(() => expect(result.current.orders.map((o) => o.id)).toEqual(['OS-2']));
  });

  it('mudança de estoque recarrega as peças', async () => {
    const { result } = await mount();
    fake.tables.parts[0].quantity = 3;
    fake.emitRealtime('parts', { eventType: 'UPDATE', new: { id: 'p1' } });
    await waitFor(() => expect(result.current.parts[0].quantity).toBe(3), { timeout: 4000 });
  });

  it('cliente autorizou pelo link: avisa a equipe; o que a própria pessoa gravou não gera aviso', async () => {
    const ok = vi.spyOn(toast, 'success').mockImplementation(() => {});
    const { result } = await mount();
    fake.tables.service_orders[0].status = 'Aguardando Manutenção';
    fake.emitRealtime('service_orders', { eventType: 'UPDATE', new: { id: 'OS-1' } });
    await waitFor(() => expect(ok).toHaveBeenCalledWith(expect.stringMatching(/OS-1: o cliente autorizou/)));

    // mesma transição feita aqui dentro (aprovação manual): sem aviso
    ok.mockClear();
    fake.tables.service_orders[0].status = 'Aguardando Aprovação';
    fake.emitRealtime('service_orders', { eventType: 'UPDATE', new: { id: 'OS-1' } });
    await waitFor(() => expect(result.current.orders[0].status).toBe(OrderStatus.WAITING_APPROVAL));
    await act(async () => { await result.current.updateOrder({ ...result.current.orders[0], status: OrderStatus.WAITING_MAINTENANCE }); });
    fake.tables.service_orders[0].status = 'Aguardando Manutenção';
    fake.emitRealtime('service_orders', { eventType: 'UPDATE', new: { id: 'OS-1' } });
    await new Promise((r) => setTimeout(r, 450));
    expect(ok).not.toHaveBeenCalled();
  });

  it('caiu a conexão: mostra "reconectando" e, ao voltar, recupera o que passou', async () => {
    const { result } = await mount();
    act(() => fake.setRealtimeStatus('CHANNEL_ERROR'));
    await waitFor(() => expect(result.current.liveStatus).toBe('reconnecting'));
    fake.tables.service_orders[0].status = 'Em Reparo'; // mudou enquanto estava fora do ar
    act(() => fake.setRealtimeStatus('SUBSCRIBED'));
    await waitFor(() => expect(result.current.liveStatus).toBe('live'));
    await waitFor(() => expect(result.current.orders[0].status).toBe(OrderStatus.IN_REPAIR));
  });
});
