// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('../lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));

const tv = await import('../lib/tv');

const DAY = 86_400_000;
const now = Date.parse('2026-12-10T12:00:00Z');
const q = (id: string, status: string, daysAgo: number) => ({ id, model: 'LS', status, entryDate: new Date(now - daysAgo * DAY).toISOString(), warranty: false });

beforeEach(() => rpc.mockReset());

describe('painel da TV: regras puras', () => {
  it('agrupa a fila nas colunas por situação, do mais antigo para o mais novo, e esconde o que já saiu', () => {
    const cols = tv.groupQueue([
      q('OS-3', 'Em Reparo', 1), q('OS-1', 'Em Reparo', 5), q('OS-2', 'Recebido', 2), q('OS-4', 'Em Análise', 9),
      q('OS-5', 'Pronto', 0), q('OS-6', 'Entregue', 30), q('OS-7', 'Aguardando Peça', 3),
    ]);
    const by = Object.fromEntries(cols.map((c) => [c.id, c.items.map((i) => i.id)]));
    expect(by.repair).toEqual(['OS-1', 'OS-3']);
    expect(by.analysis).toEqual(['OS-4', 'OS-2']); // Recebido + Em Análise juntos, mais antigo primeiro
    expect(by.ready).toEqual(['OS-5']);
    expect(by.parts).toEqual(['OS-7']);
    expect(Object.values(by).flat()).not.toContain('OS-6'); // entregue não aparece na TV
  });

  it('dias na oficina e rótulo', () => {
    expect(tv.daysInShop(new Date(now - 2.5 * DAY).toISOString(), now)).toBe(2);
    expect(tv.daysInShop('lixo', now)).toBe(0);
    expect(tv.daysLabel(0)).toBe('hoje');
    expect(tv.daysLabel(1)).toBe('há 1 dia');
    expect(tv.daysLabel(7)).toBe('há 7 dias');
  });

  it('há quanto tempo o técnico está na OS', () => {
    expect(tv.workingFor(undefined, now)).toBe('');
    expect(tv.workingFor(new Date(now - 20_000).toISOString(), now)).toBe('agora');
    expect(tv.workingFor(new Date(now - 42 * 60_000).toISOString(), now)).toContain('42');
  });

  it('pagina uma coluna comprida alternando as páginas a cada tick', () => {
    const items = Array.from({ length: 14 }, (_, i) => i);
    expect(tv.pageOf(items, 6, 0)).toMatchObject({ rows: [0, 1, 2, 3, 4, 5], page: 0, pages: 3 });
    expect(tv.pageOf(items, 6, 2).rows).toEqual([12, 13]);
    expect(tv.pageOf(items, 6, 3).page).toBe(0); // volta ao começo
    expect(tv.pageOf([], 6, 5)).toMatchObject({ rows: [], pages: 1 });
  });

  it('o endereço usa # (HashRouter) e a chave', () => {
    expect(tv.tvLink('abc', { origin: 'https://x.com', pathname: '/app/' })).toBe('https://x.com/app/#/tv/abc');
  });
});

describe('painel da TV: banco', () => {
  it('mapeia a resposta e tolera campos ausentes', () => {
    const b = tv.boardFromJson({
      generated_at: '2026-12-10T12:00:00Z',
      queue: [{ id: 'OS-1', model: 'LS', status: 'Pronto', entry_date: '2026-12-01T00:00:00Z', warranty: true }],
      team: [{ name: 'Carlos', order_id: 'OS-1', model: 'LS', steps_done: 2, steps_total: 5, step_phase: 'Reparo', step_title: 'Trocar' }, { name: 'Ana' }],
    });
    expect(b.queue[0]).toMatchObject({ id: 'OS-1', warranty: true });
    expect(b.team[0]).toMatchObject({ name: 'Carlos', orderId: 'OS-1', stepsDone: 2, stepsTotal: 5, stepTitle: 'Trocar' });
    expect(b.team[1]).toMatchObject({ name: 'Ana', orderId: undefined, stepsTotal: 0 });
    expect(tv.boardFromJson(null)).toMatchObject({ queue: [], team: [] });
  });

  it('chave inválida / painel desligado vira null; erro de rede lança', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: null });
    expect(await tv.fetchTvBoard('x')).toBeNull();
    expect(rpc).toHaveBeenCalledWith('tv_board_data', { p_token: 'x' });
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
    await expect(tv.fetchTvBoard('x')).rejects.toThrow('offline');
  });

  it('liga/desliga e troca de chave chamam as funções de administrador', async () => {
    rpc.mockResolvedValue({ data: { enabled: true, token: 't1' }, error: null });
    expect(await tv.setTvEnabled(true)).toEqual({ enabled: true, token: 't1' });
    expect(rpc).toHaveBeenLastCalledWith('tv_set_enabled', { p_enabled: true });
    await tv.rotateTvToken();
    expect(rpc).toHaveBeenLastCalledWith('tv_rotate_token');
    await tv.fetchTvSettings();
    expect(rpc).toHaveBeenLastCalledWith('tv_settings');
  });
});

describe('fila de manutenção: ordem de aprovação', () => {
  const approved = (id: string, entryDaysAgo: number, approvedDaysAgo?: number) => ({
    id, model: 'LS', status: 'Aguardando Manutenção', entryDate: new Date(now - entryDaysAgo * DAY).toISOString(),
    approvedAt: approvedDaysAgo == null ? undefined : new Date(now - approvedDaysAgo * DAY).toISOString(), warranty: false,
  });

  it('a coluna da manutenção segue a aprovação, não a data de entrada', () => {
    const cols = tv.groupQueue([approved('A', 10, 1), approved('B', 3, 2), approved('C', 7, 5)]);
    const col = cols.find((c) => c.id === 'queue')!;
    expect(col.title).toBe('Aguardando manutenção');
    expect(col.items.map((i) => i.id)).toEqual(['C', 'B', 'A']); // C foi aprovada primeiro
  });

  it('sem data de aprovação vale a data de entrada, e empate desempata pelo número', () => {
    const col = tv.groupQueue([approved('Z', 4), approved('Y', 9), approved('X', 4)]).find((c) => c.id === 'queue')!;
    expect(col.items.map((i) => i.id)).toEqual(['Y', 'X', 'Z']);
  });

  it('a coluna fica entre "Aguardando peça" e "Em reparo", e a aprovação vem do banco', () => {
    expect(tv.TV_COLUMNS.map((c) => c.id)).toEqual(['analysis', 'approval', 'parts', 'queue', 'repair', 'ready']);
    expect(tv.boardFromJson({ queue: [{ id: 'A', model: 'M', status: 'Aguardando Manutenção', entry_date: 'e', approved_at: 'a' }] }).queue[0].approvedAt).toBe('a');
  });
});

describe('painel da TV: OS em que o técnico está trabalhando agora conta como "em reparo"', () => {
  const member = (orderId?: string, name = 'Jonathan') => ({ name, orderId, stepsDone: 0, stepsTotal: 0 });
  const repair = (cols: ReturnType<typeof tv.groupQueue>) => cols.find((c) => c.id === 'repair')!.items;

  it('OS com cronômetro ligado vai para "Em reparo" com o nome do técnico, mesmo sem mudar o status', () => {
    const cols = tv.groupQueue([q('A', 'Recebido', 3), q('B', 'Em Análise', 2), q('C', 'Aguardando Manutenção', 1), q('D', 'Recebido', 5)], [member('A'), member('C', 'Felipe')]);
    expect(repair(cols).map((o) => [o.id, o.workedBy])).toEqual([['A', 'Jonathan'], ['C', 'Felipe']]);
    expect(cols.find((c) => c.id === 'analysis')!.items.map((o) => o.id)).toEqual(['D', 'B']);
    expect(cols.find((c) => c.id === 'queue')!.items).toHaveLength(0);
  });

  it('não mexe em quem está só aguardando (aprovação/peça), pronto, nem em técnico sem OS', () => {
    const cols = tv.groupQueue([q('A', 'Aguardando Aprovação', 3), q('B', 'Aguardando Peça', 2), q('C', 'Pronto', 1)], [member('A'), member('B'), member('C'), member(undefined, 'Paulinho')]);
    expect(repair(cols)).toHaveLength(0);
    expect(cols.find((c) => c.id === 'ready')!.items.map((o) => o.id)).toEqual(['C']);
  });

  it('OS já em "Em Reparo" continua lá; sem equipe o comportamento é o de antes; não altera a lista original', () => {
    const queue = [q('A', 'Em Reparo', 3), q('B', 'Recebido', 2)];
    expect(repair(tv.groupQueue(queue)).map((o) => o.id)).toEqual(['A']);
    expect(repair(tv.groupQueue(queue, [member('A')])).map((o) => [o.id, o.workedBy])).toEqual([['A', 'Jonathan']]);
    tv.groupQueue(queue, [member('B')]);
    expect(queue[1].status).toBe('Recebido');
  });
});
