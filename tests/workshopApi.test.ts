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

describe('equipe, cronômetro e fotos', async () => {
  const team = await import('../lib/team');
  const photos = await import('../lib/photos');

  it('iniciar/pausar passam só pelas funções do banco (ninguém grava horas direto)', async () => {
    await team.startWork('OS-1');
    await team.stopWork();
    expect(fake.rpcCalls).toEqual([
      { name: 'start_work', args: { p_order_id: 'OS-1' } },
      { name: 'stop_work', args: undefined },
    ]);
    expect(fake.calls.some((c) => c.table === 'work_sessions' && c.op !== 'select')).toBe(false);
  });

  it('cronômetros abertos = sessões sem término', async () => {
    fake.tables.work_sessions = [
      { id: 'a', order_id: 'OS-1', user_id: 'u1', user_name: 'Ana', started_at: '2026-01-01T10:00:00Z', ended_at: null },
      { id: 'b', order_id: 'OS-1', user_id: 'u2', user_name: 'Beto', started_at: '2026-01-01T09:00:00Z', ended_at: '2026-01-01T10:00:00Z' },
    ];
    const open = await team.fetchOpenWork();
    expect(open.map((s) => s.id)).toEqual(['a']);
    expect(open[0]).toMatchObject({ orderId: 'OS-1', userName: 'Ana', endedAt: undefined });
  });

  it('resumo de horas converte o formato do banco', async () => {
    fake.rpcHandlers.work_summary = () => ({ data: { by_user: [{ user_id: 'u1', user_name: 'Ana', seconds: 3600, orders: 2 }], by_order: [{ order_id: 'OS-1', seconds: 3600 }] }, error: null });
    const s = await team.workSummary(new Date('2026-01-01'), new Date('2026-01-08'));
    expect(s).toEqual({ byUser: [{ userId: 'u1', userName: 'Ana', seconds: 3600, orders: 2 }], byOrder: [{ orderId: 'OS-1', seconds: 3600 }] });
    expect(fake.rpcCalls[0].args).toEqual({ p_from: '2026-01-01T00:00:00.000Z', p_to: '2026-01-08T00:00:00.000Z' });
  });

  it('mudar perfil chama a função do banco (que só admin consegue)', async () => {
    await team.setUserRole('u9', 'atendente', 'Bia');
    expect(fake.rpcCalls[0]).toEqual({ name: 'set_user_role', args: { p_user_id: 'u9', p_role: 'atendente', p_name: 'Bia' } });
    fake.failOn({ rpc: 'set_user_role', message: 'Apenas administradores podem alterar perfis' });
    await expect(team.setUserRole('u9', 'admin')).rejects.toThrow('Apenas administradores');
  });

  it('foto: arquivo vai ao bucket e a linha guarda caminho + miniatura', async () => {
    vi.doMock('../lib/image', () => ({ ORDER_PHOTO: {}, compressPhoto: async () => ({ full: new Blob(['x']), thumb: 'data:image/webp;base64,AAA', mime: 'image/webp', ext: 'webp' }) }));
    vi.resetModules();
    const p = await import('../lib/photos');
    const uploaded: string[] = [];
    (fake.client as any).storage = { from: () => ({ upload: async (path: string) => { uploaded.push(path); return { error: null }; }, remove: async () => ({ error: null }) }) };

    await p.uploadPhoto('OS-1', new File(['x'], 'f.png', { type: 'image/png' }), { stepId: 's1', caption: '  Fonte  ', visibleToClient: true });
    const ins = fake.calls.find((c) => c.table === 'repair_photos' && c.op === 'insert')!;
    expect(uploaded).toHaveLength(1);
    expect(uploaded[0]).toMatch(/^OS-1\/repair\/[0-9a-f-]{36}\.webp$/);
    expect(ins.payload).toMatchObject({ order_id: 'OS-1', step_id: 's1', path: uploaded[0], thumb: 'data:image/webp;base64,AAA', kind: 'repair', caption: 'Fonte', visible_to_client: true });
  });

  it('foto: se o banco recusar, o arquivo enviado é removido (sem órfão)', async () => {
    vi.doMock('../lib/image', () => ({ ORDER_PHOTO: {}, compressPhoto: async () => ({ full: new Blob(['x']), thumb: 't', mime: 'image/webp', ext: 'webp' }) }));
    vi.resetModules();
    const p = await import('../lib/photos');
    const removed: string[][] = [];
    (fake.client as any).storage = { from: () => ({ upload: async () => ({ error: null }), remove: async (paths: string[]) => { removed.push(paths); return { error: null }; } }) };
    fake.failOn({ table: 'repair_photos', op: 'insert', message: 'new row violates row-level security policy' });

    await expect(p.uploadPhoto('OS-1', new File(['x'], 'f.png', { type: 'image/png' }))).rejects.toThrow('row-level security');
    expect(removed).toHaveLength(1);
    expect(removed[0][0]).toMatch(/^OS-1\//);
  });

  it('fotos: mapeia linha → modelo e liberar/ocultar só envia o que mudou', async () => {
    expect(photos.photoFromRow({ id: 'p', order_id: 'OS-1', path: 'x', thumb: 't', visible_to_client: true, created_at: 'd', caption: null }))
      .toMatchObject({ id: 'p', orderId: 'OS-1', visibleToClient: true, caption: undefined });
    await photos.updatePhoto('p', { visibleToClient: false });
    expect(fake.calls.find((c) => c.table === 'repair_photos' && c.op === 'update')!.payload).toEqual({ visible_to_client: false });
  });
});
