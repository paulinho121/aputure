// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { createFakeSupabase } from './fakeSupabase';
import { OrderStatus, type ServiceOrder } from '../types';
import { isOrderLocked } from '../lib/orderLock';
import { can } from '../lib/permissions';

let fake: ReturnType<typeof createFakeSupabase>;
vi.mock('../lib/supabase', () => ({ get supabase() { return fake.client; } }));

const { AppProvider, useApp } = await import('../context/AppContext');
const { LockedOrderBanner } = await import('../components/workshop/LockedOrderBanner');
const { toast } = await import('../components/ui/Toast');

const order = (over: Partial<ServiceOrder> = {}): ServiceOrder => ({
  id: 'OS-2026-0001', clientId: 'c1', model: 'LS 600d', serialNumber: 'X', condition: '', faultDescription: '',
  accessories: [], entryDate: '2026-01-01', status: OrderStatus.DELIVERED, serviceType: 'Paid',
  items: [], laborCost: 0, discount: 0, photos: [], ...over,
});

const seed = (role: string) => ({
  parts: [],
  service_orders: [{ id: 'OS-2026-0001', client_id: 'c1', model: 'LS 600d', status: 'Entregue', stock_deducted: false, created_at: '2026-01-01' }],
  service_order_items: [],
  clients: [{ id: 'c1', name: 'Ana' }],
  profiles: [{ id: 'u1', role, is_master: false, full_name: 'Fulano' }],
});

const wrapper = ({ children }: { children: React.ReactNode }) => <AppProvider>{children}</AppProvider>;
const mount = async () => {
  const hook = renderHook(() => useApp(), { wrapper });
  await waitFor(() => expect(hook.result.current.orders.length).toBeGreaterThan(0));
  return hook;
};

beforeEach(() => {
  // jsdom não implementa <dialog>: o Modal do app usa showModal/close.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute('open'); };
  fake = createFakeSupabase(seed('admin'));
  fake.signedInAs();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('OS entregue = somente leitura', () => {
  it('só "Entregue" trava; as demais situações continuam editáveis', () => {
    expect(isOrderLocked(order())).toBe(true);
    for (const s of Object.values(OrderStatus).filter((s) => s !== OrderStatus.DELIVERED)) expect(isOrderLocked(order({ status: s }))).toBe(false);
    expect(isOrderLocked(undefined)).toBe(false);
  });

  it('só o administrador reabre', () => {
    expect(can({ role: 'admin' }, 'orders.reopen')).toBe(true);
    for (const role of ['tecnico', 'atendente', 'almoxarife', 'cliente'] as const) expect(can({ role }, 'orders.reopen')).toBe(false);
  });

  it('não grava alteração nem exclusão de OS entregue (nem chega ao banco)', async () => {
    const { result } = await mount();
    const err = vi.spyOn(toast, 'error').mockImplementation(() => {});
    const before = fake.calls.length;
    let ok = true;
    await act(async () => { ok = await result.current.updateOrder(order({ model: 'Outro' })); });
    expect(ok).toBe(false);
    await act(async () => { await result.current.deleteOrder('OS-2026-0001'); });
    expect(err).toHaveBeenCalledTimes(2);
    expect(err.mock.calls[0][0]).toMatch(/somente leitura/);
    expect(fake.calls.length).toBe(before);
    expect(fake.rpcCalls.filter((c) => ['replace_service_order_items', 'delete_service_order'].includes(c.name))).toHaveLength(0);
    expect(result.current.orders).toHaveLength(1);
  });

  it('reabrir chama o banco com o motivo e recarrega a OS (volta a ser editável)', async () => {
    const { result } = await mount();
    fake.rpcHandlers.reopen_service_order = () => { fake.tables.service_orders[0].status = 'Pronto'; return { data: null, error: null }; };
    let ok = false;
    await act(async () => { ok = await result.current.reopenOrder('OS-2026-0001', 'Entrega registrada por engano'); });
    expect(ok).toBe(true);
    expect(fake.rpcCalls.at(-1)).toEqual({ name: 'reopen_service_order', args: { p_order_id: 'OS-2026-0001', p_reason: 'Entrega registrada por engano' } });
    await waitFor(() => expect(result.current.orders[0].status).toBe(OrderStatus.COMPLETED));
    await act(async () => { ok = await result.current.updateOrder({ ...result.current.orders[0], model: 'Ajustado' }); });
    expect(ok).toBe(true);
  });

  it('se o banco recusar a reabertura, mostra o motivo e segue travada', async () => {
    const { result } = await mount();
    const err = vi.spyOn(toast, 'error').mockImplementation(() => {});
    fake.failOn({ rpc: 'reopen_service_order', message: 'Só o administrador pode reabrir uma OS entregue' });
    let ok = true;
    await act(async () => { ok = await result.current.reopenOrder('OS-2026-0001', 'qualquer motivo'); });
    expect(ok).toBe(false);
    expect(err.mock.calls[0][0]).toMatch(/Só o administrador/);
    expect(result.current.orders[0].status).toBe(OrderStatus.DELIVERED);
  });
});

describe('aviso de OS entregue', () => {
  const show = async () => {
    const view = render(<AppProvider><LockedOrderBanner order={order()} /></AppProvider>);
    await waitFor(() => expect(screen.getByText(/somente leitura/i)).toBeTruthy());
    return view;
  };

  it('administrador vê "Reabrir OS" e precisa de um motivo com 5+ caracteres', async () => {
    await show();
    fireEvent.click(await screen.findByRole('button', { name: 'Reabrir OS' }));
    const box = await screen.findByLabelText(/Motivo da reabertura/i);
    const confirm = screen.getAllByRole('button', { name: 'Reabrir OS' }).at(-1)!;
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(box, { target: { value: 'erro' } });
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(box, { target: { value: 'Entrega por engano' } });
    expect((confirm as HTMLButtonElement).disabled).toBe(false);
  });

  it('técnico e atendente só veem o aviso, sem botão para reabrir', async () => {
    for (const role of ['tecnico', 'atendente']) {
      fake = createFakeSupabase(seed(role)); fake.signedInAs();
      const view = await show();
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Reabrir OS' })).toBeNull());
      view.unmount();
    }
  });
});
