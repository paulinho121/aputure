// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { createFakeSupabase } from './fakeSupabase';
import { DEFAULT_SLA_DAYS, SLA_STATUSES, limitFor, slaInfo } from '../lib/sla';
import { OrderStatus } from '../types';

let fake: ReturnType<typeof createFakeSupabase>;
vi.mock('../lib/supabase', () => ({ get supabase() { return fake.client; } }));

const sla = await import('../lib/sla');
const { AppProvider } = await import('../context/AppContext');
const Deadlines = (await import('../pages/Deadlines')).default;
const Sidebar = (await import('../components/Sidebar')).default;

const NOW = Date.parse('2026-06-20T12:00:00Z');
const ago = (days: number, extraHours = 0) => new Date(NOW - days * 86_400_000 - extraHours * 3_600_000).toISOString();

describe('regras de prazo', () => {
  it('toda situação do fluxo tem prazo padrão, menos Entregue', () => {
    expect(SLA_STATUSES).not.toContain(OrderStatus.DELIVERED);
    expect(SLA_STATUSES).toHaveLength(8);
    expect(limitFor(OrderStatus.DELIVERED)).toBeNull();
    expect(limitFor(OrderStatus.COMPLETED)).toBe(DEFAULT_SLA_DAYS[OrderStatus.COMPLETED]);
  });

  it('ajuste vale sobre o padrão; null = sem prazo', () => {
    expect(limitFor(OrderStatus.COMPLETED, { [OrderStatus.COMPLETED]: 2 })).toBe(2);
    expect(limitFor(OrderStatus.COMPLETED, { [OrderStatus.COMPLETED]: null })).toBeNull();
    expect(slaInfo(OrderStatus.COMPLETED, ago(400), { [OrderStatus.COMPLETED]: null }, NOW)).toBeNull();
  });

  it('em dia, quase vencendo (75%), atrasada e venceu hoje', () => {
    const r = { [OrderStatus.IN_REPAIR]: 8 }; // 8 dias
    expect(slaInfo(OrderStatus.IN_REPAIR, ago(2), r, NOW)).toMatchObject({ level: 'ok', label: '' });
    // 6 dias = 75% de 8 -> quase vencendo, faltam 2 dias
    expect(slaInfo(OrderStatus.IN_REPAIR, ago(6), r, NOW)).toMatchObject({ level: 'warn', label: 'Vence em 2 dias', limitDays: 8, elapsedDays: 6 });
    expect(slaInfo(OrderStatus.IN_REPAIR, ago(7, 6), r, NOW)).toMatchObject({ level: 'warn', label: 'Vence hoje' });
    expect(slaInfo(OrderStatus.IN_REPAIR, ago(8), r, NOW)).toMatchObject({ level: 'late', label: 'Prazo venceu hoje', overdueDays: 0 });
    expect(slaInfo(OrderStatus.IN_REPAIR, ago(9, 1), r, NOW)).toMatchObject({ level: 'late', label: 'Atrasada há 1 dia', overdueDays: 1 });
    expect(slaInfo(OrderStatus.IN_REPAIR, ago(12), r, NOW)).toMatchObject({ level: 'late', label: 'Atrasada há 4 dias' });
  });

  it('data inválida ou ausente não gera selo; data futura conta como zero', () => {
    expect(slaInfo(OrderStatus.PENDING, undefined, {}, NOW)).toBeNull();
    expect(slaInfo(OrderStatus.PENDING, 'lixo', {}, NOW)).toBeNull();
    expect(slaInfo(OrderStatus.PENDING, new Date(NOW + 86_400_000).toISOString(), {}, NOW)).toMatchObject({ level: 'ok', elapsedDays: 0 });
  });
});

describe('lib: salvar prazos', () => {
  beforeEach(() => { fake = createFakeSupabase({}); fake.signedInAs(); });
  it('valida antes de chamar o banco', async () => {
    for (const bad of [0, 91, 1.5, NaN]) await expect(sla.saveSlaRule(OrderStatus.COMPLETED, bad)).rejects.toThrow(/1 a 90/);
    expect(fake.rpcCalls).toHaveLength(0);
    await sla.saveSlaRule(OrderStatus.COMPLETED, 3);
    await sla.saveSlaRule(OrderStatus.COMPLETED, null);
    expect(fake.rpcCalls.map((c) => c.args)).toEqual([{ p_status: 'Pronto', p_days: 3 }, { p_status: 'Pronto', p_days: null }]);
    await sla.resetSlaRule(OrderStatus.COMPLETED);
    expect(fake.rpcCalls.at(-1)).toEqual({ name: 'reset_sla_rule', args: { p_status: 'Pronto' } });
  });
  it('lê regras com null e mapa de desde-quando', async () => {
    fake = createFakeSupabase({ sla_rules: [{ status: 'Pronto', limit_days: 3 }, { status: 'Em Reparo', limit_days: null }] }); fake.signedInAs();
    expect(await sla.fetchSlaRules()).toEqual({ Pronto: 3, 'Em Reparo': null });
    fake.rpcHandlers.order_status_since = () => ({ data: [{ order_id: 'OS-1', status: 'Pronto', since: '2026-01-01T00:00:00Z' }], error: null });
    expect(await sla.fetchStatusSince()).toEqual({ 'OS-1': { status: 'Pronto', since: '2026-01-01T00:00:00Z' } });
  });
});

const seed = (role: string, rules: any[] = []) => ({
  parts: [], service_order_items: [], purchase_orders: [], purchase_order_items: [],
  service_orders: [
    { id: 'OS-1', client_id: 'c1', model: 'LS 600d', status: 'Pronto', stock_deducted: false, created_at: '2026-01-01', tracking_token: 't1' },
    { id: 'OS-2', client_id: 'c2', model: 'Amaran 100x', status: 'Em Reparo', stock_deducted: false, created_at: '2026-01-02', tracking_token: 't2' },
    { id: 'OS-3', client_id: 'c1', model: 'Nova 300', status: 'Em Análise', stock_deducted: false, created_at: '2026-01-03', tracking_token: 't3' },
    { id: 'OS-4', client_id: 'c2', model: 'Titan', status: 'Aguardando Peça', stock_deducted: false, created_at: '2026-01-04', tracking_token: 't4' },
  ],
  clients: [{ id: 'c1', name: 'Ana Souza' }, { id: 'c2', name: 'Beto Lima' }],
  profiles: [{ id: 'u1', role, is_master: false, full_name: 'Fulano' }],
  sla_rules: rules,
});
const recent = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
const since = [
  { order_id: 'OS-1', status: 'Pronto', since: recent(9) },            // prazo 5 -> atrasada há 4 dias
  { order_id: 'OS-2', status: 'Em Reparo', since: recent(5.5) },       // prazo 7 -> vence em 2 dias
  { order_id: 'OS-3', status: 'Em Análise', since: recent(1) },        // prazo 3 -> em dia
  { order_id: 'OS-4', status: 'Aguardando Peça', since: recent(20) },  // prazo 15 -> atrasada há 5 dias
];

const mount = async (role = 'atendente', rules: any[] = [], lateExpected = 2) => {
  fake = createFakeSupabase(seed(role, rules)); fake.signedInAs();
  fake.rpcHandlers.order_status_since = () => ({ data: since, error: null });
  const view = render(<MemoryRouter><AppProvider><Deadlines /><Sidebar /></AppProvider></MemoryRouter>);
  await screen.findByText(new RegExp(`Atrasadas \\(${lateExpected}\\)`));
  return view;
};

beforeEach(() => {
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false, onchange: null })) as unknown as typeof window.matchMedia;
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute('open'); };
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('tela Prazos', () => {
  it('lista atrasadas primeiro (mais atrasada no topo), depois as quase vencendo; em dia fica de fora', async () => {
    await mount();
    const items = screen.getAllByRole('listitem').filter((li) => /OS-\d/.test(li.textContent ?? ''));
    expect(items.map((li) => li.textContent!.match(/OS-\d/)![0])).toEqual(['OS-4', 'OS-1', 'OS-2']);
    expect(screen.getByText('Atrasada há 5 dias')).toBeTruthy();
    expect(screen.getByText('Atrasada há 4 dias')).toBeTruthy();
    expect(screen.getByText('Vence em 2 dias')).toBeTruthy();
    expect(screen.getByText(/Atrasadas \(2\) · Quase vencendo \(1\)/)).toBeTruthy();
    expect(screen.getByLabelText('2 OS atrasadas')).toBeTruthy(); // contador no menu
    expect(screen.queryByText(/OS-3/)).toBeNull();
  });

  it('"Só atrasadas" esconde as quase vencendo', async () => {
    await mount();
    fireEvent.click(screen.getByRole('button', { name: 'Só atrasadas' }));
    expect(screen.queryByText('Vence em 2 dias')).toBeNull();
    expect(screen.getByText('Atrasada há 5 dias')).toBeTruthy();
  });

  it('prazo ajustado muda o resultado: Pronto sem prazo tira a OS da lista', async () => {
    await mount('atendente', [{ status: 'Pronto', limit_days: null }], 1);
    // sem o ajuste seriam 2 atrasadas; com Pronto sem prazo, só a de peça
    expect(screen.queryByText('Atrasada há 4 dias')).toBeNull();
    expect(screen.getByText('Atrasada há 5 dias')).toBeTruthy();
  });

  it('atendente não vê o editor; administrador vê e salva um novo prazo', async () => {
    await mount('atendente');
    expect(screen.queryByText('Prazos por situação')).toBeNull();
    cleanup();
    await mount('admin');
    expect(await screen.findByText('Prazos por situação')).toBeTruthy();
    const box = screen.getByLabelText('Prazo em dias para Pronto') as HTMLInputElement;
    expect(box.value).toBe('5');
    fireEvent.change(box, { target: { value: '0' } });
    expect(screen.getByRole('alert').textContent).toMatch(/1 a 90/);
    fireEvent.change(box, { target: { value: '9' } });
    const row = box.closest('li')!;
    fireEvent.click(within(row).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(fake.rpcCalls.some((c) => c.name === 'save_sla_rule' && (c.args as any).p_status === 'Pronto' && (c.args as any).p_days === 9)).toBe(true));
  });
});
