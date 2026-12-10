import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase } from './fakeSupabase';

let fake: ReturnType<typeof createFakeSupabase>;
vi.mock('../lib/supabase', () => ({ get supabase() { return fake.client; } }));

const P = await import('../lib/partRequests');

beforeEach(() => { fake = createFakeSupabase({}); fake.signedInAs('a@x.com', 'Ana', 'u1'); });

describe('pedidos de peças de garantia (API)', () => {
  it('envia as peças limpas (sem espaços e sem código vazio) e o nº do portal', async () => {
    fake.rpcHandlers.create_part_request = () => ({ data: 'req-1', error: null });
    const id = await P.createPartRequest('OS-1', [{ name: '  Fonte 24V ', code: '', qty: 2 }], ' RMA-9 ', ' urgente ');
    expect(id).toBe('req-1');
    expect(fake.rpcCalls.find((c) => c.name === 'create_part_request')!.args).toEqual({
      p_order_id: 'OS-1', p_items: [{ code: null, name: 'Fonte 24V', qty: 2 }], p_portal_ref: 'RMA-9', p_notes: 'urgente',
    });
  });

  it('atualização manda status e campos vazios como nulo', async () => {
    await P.updatePartRequest('r1', { status: 'shipped', trackingCode: 'BR1', eta: '2026-07-01' });
    expect(fake.rpcCalls.find((c) => c.name === 'update_part_request')!.args).toEqual({
      p_id: 'r1', p_status: 'shipped', p_portal_ref: null, p_tracking: 'BR1', p_carrier: null, p_eta: '2026-07-01', p_notes: null,
    });
  });

  it('mostra a mensagem do banco quando ele recusa', async () => {
    fake.rpcHandlers.update_part_request = () => ({ data: null, error: { message: 'O status não pode voltar de enviado para solicitado' } });
    await expect(P.updatePartRequest('r1', { status: 'requested' })).rejects.toThrow(/não pode voltar/);
  });

  it('lê todas as linhas e converte para o formato do app', async () => {
    fake = createFakeSupabase({ warranty_part_requests: [{ id: 'r1', order_id: 'OS-1', status: 'shipped', items: [{ name: 'X', qty: 1 }], requested_at: '2026-06-01T10:00:00Z', tracking_code: 'BR1', eta: '2026-06-10' }] });
    const [r] = await P.fetchPartRequests();
    expect(r).toMatchObject({ id: 'r1', orderId: 'OS-1', status: 'shipped', trackingCode: 'BR1', eta: '2026-06-10' });
    expect(P.itemsText(r.items)).toBe('1× X');
  });
});
