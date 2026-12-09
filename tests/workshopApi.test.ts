// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase } from './fakeSupabase';

let fake: ReturnType<typeof createFakeSupabase>;
vi.mock('../lib/supabase', () => ({ get supabase() { return fake.client; } }));

const w = await import('../lib/workshop');

beforeEach(() => {
  fake = createFakeSupabase({
    repair_steps: [
      { id: 's2', order_id: 'OS-1', position: 2, phase: 'Reparo', title: 'Trocar', required: true, visible_to_client: true, done: false },
      { id: 's1', order_id: 'OS-1', position: 1, phase: 'Diagnóstico', title: 'Medir', required: true, visible_to_client: false, done: true, done_by_name: 'tec@x', note: 'interna' },
      { id: 's9', order_id: 'OS-9', position: 1, phase: 'Reparo', title: 'Outra OS', required: false, visible_to_client: true, done: false },
    ],
    order_events: [
      { id: 'e1', order_type: 'service', order_id: 'OS-1', kind: 'created', summary: 'OS criada', created_at: '2026-01-01T10:00:00Z' },
      { id: 'e2', order_type: 'service', order_id: 'OS-1', kind: 'note', summary: 'Anotação', created_at: '2026-01-02T10:00:00Z' },
      { id: 'e3', order_type: 'purchase', order_id: 'OS-1', kind: 'created', summary: 'Venda com mesmo id', created_at: '2026-01-03T10:00:00Z' },
    ],
  });
});

describe('acesso ao banco da bancada', () => {
  it('busca etapas só das OS pedidas, mapeadas e na ordem de posição', async () => {
    const steps = await w.fetchSteps(['OS-1']);
    expect(steps.map((s) => s.id)).toEqual(['s1', 's2']);
    expect(steps[0]).toMatchObject({ orderId: 'OS-1', done: true, visibleToClient: false, doneByName: 'tec@x', note: 'interna' });
    expect(await w.fetchSteps([])).toEqual([]); // sem OS não consulta o banco
  });

  it('histórico filtra por tipo + documento e vem do mais novo para o mais antigo', async () => {
    const ev = await w.fetchEvents('service', 'OS-1');
    expect(ev.map((e) => e.id)).toEqual(['e2', 'e1']);
  });

  it('concluir etapa envia só { done }; o carimbo (quem/quando) é do banco, não do app', async () => {
    await w.setStepDone('s2', true);
    const call = fake.calls.find((c) => c.table === 'repair_steps' && c.op === 'update')!;
    expect(call.payload).toEqual({ done: true });
    expect(call.filters).toEqual([['id', 'eq', 's2']]);
  });

  it('anotação e aviso passam pelo RPC com o tipo certo', async () => {
    await w.addNote('service', 'OS-1', 'Peça chega quinta');
    await w.logNotification('OS-1', 'WhatsApp', 'Olá!');
    expect(fake.rpcCalls).toEqual([
      { name: 'add_order_note', args: { p_order_type: 'service', p_order_id: 'OS-1', p_kind: 'note', p_summary: 'Peça chega quinta' } },
      { name: 'add_order_note', args: expect.objectContaining({ p_kind: 'notified', p_summary: 'Mensagem enviada ao cliente (WhatsApp)' }) },
    ]);
  });

  it('aplicar roteiro e contagem convertem os nomes dos campos', async () => {
    fake.rpcHandlers.apply_repair_template = () => ({ data: 18, error: null });
    fake.rpcHandlers.apply_stock_count = () => ({ data: 2, error: null });
    expect(await w.applyTemplate('OS-1', 'tpl1', true)).toBe(18);
    expect(await w.applyStockCount([{ partId: 'p1', counted: 5 }], 'Prateleira A1')).toBe(2);
    expect(fake.rpcCalls[0].args).toEqual({ p_order_id: 'OS-1', p_template_id: 'tpl1', p_replace: true });
    expect(fake.rpcCalls[1].args).toEqual({ p_counts: [{ part_id: 'p1', counted: 5 }], p_note: 'Prateleira A1' });
  });

  it('erro do banco vira exceção legível (a tela mostra a mensagem)', async () => {
    fake.failOn({ rpc: 'apply_repair_template', message: 'A OS já tem etapas' });
    await expect(w.applyTemplate('OS-1', 'tpl1')).rejects.toThrow('A OS já tem etapas');
  });

  it('nota vazia na etapa é gravada como nulo e o roteiro salva como JSON', async () => {
    await w.updateStep('s1', { note: '' });
    expect(fake.calls.find((c) => c.op === 'update')!.payload).toEqual({ note: null });
    await w.saveTemplate({ name: 'Novo', steps: [{ phase: 'Reparo', title: 'x', required: true }] });
    const ins = fake.calls.find((c) => c.table === 'repair_templates' && c.op === 'insert')!;
    expect(ins.payload).toMatchObject({ name: 'Novo', description: null, steps: [{ phase: 'Reparo', title: 'x', required: true }] });
  });
});
