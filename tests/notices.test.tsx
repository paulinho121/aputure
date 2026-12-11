// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { createFakeSupabase } from './fakeSupabase';
import {
  DEFAULT_TEMPLATES, NOTIFY_STATUSES, buildMessage, renderTemplate, unknownVars, validateTemplate, SAMPLE_VARS,
} from '../lib/notifications';
import { OrderStatus, type ServiceOrder } from '../types';

let fake: ReturnType<typeof createFakeSupabase>;
vi.mock('../lib/supabase', () => ({ get supabase() { return fake.client; } }));

const notices = await import('../lib/notices');
const { AppProvider } = await import('../context/AppContext');
const Notices = (await import('../pages/Notices')).default;
const Sidebar = (await import('../components/Sidebar')).default;

const order = (over: Partial<ServiceOrder> = {}): ServiceOrder => ({
  id: 'OS-1', clientId: 'c1', model: 'LS 600d', serialNumber: 'X', condition: '', faultDescription: '', accessories: [],
  entryDate: '2026-01-01', status: OrderStatus.WAITING_APPROVAL, serviceType: 'Paid', items: [], laborCost: 0, discount: 0, photos: [],
  trackingToken: 'tok', ...over,
});

describe('textos das mensagens', () => {
  it('o texto padrão é o mesmo de antes (nome, modelo, OS e link)', () => {
    const msg = buildMessage({ order: order({ status: OrderStatus.COMPLETED }), client: { name: 'beatriz nogueira', phone: '', email: '' }, trackingUrl: 'https://x/#/t' });
    expect(msg).toBe('Olá, Beatriz! Seu LS 600d (OS-1) está pronto! Todos os testes foram concluídos. Combine conosco a retirada ou o envio. Detalhes: https://x/#/t');
    for (const s of Object.values(OrderStatus)) expect(DEFAULT_TEMPLATES[s]).toBeTruthy();
  });

  it('texto editado vale; situação sem edição usa o padrão', () => {
    const templates = { [OrderStatus.COMPLETED]: 'Oi {nome}, o {modelo} ({os}) ficou pronto. {link} — {tecnico}' };
    const base = { order: order({ status: OrderStatus.COMPLETED }), client: { name: 'Ana Souza', phone: '', email: '' }, trackingUrl: 'U', settings: { techName: 'Loja X' }, templates };
    expect(buildMessage(base)).toBe('Oi Ana, o LS 600d (OS-1) ficou pronto. U — Loja X');
    expect(buildMessage({ ...base, order: order({ status: OrderStatus.WAITING_APPROVAL }) })).toBe(buildMessage({ ...base, order: order({ status: OrderStatus.WAITING_APPROVAL }), templates: undefined }));
  });

  it('dados com símbolos especiais não quebram a troca das variáveis', () => {
    expect(renderTemplate('{modelo} e {nome}', { ...SAMPLE_VARS, modelo: 'Fonte $& $1 {os}', nome: 'João' })).toBe('Fonte $& $1 {os} e João');
  });

  it('valida como o banco: tamanho e variáveis desconhecidas', () => {
    expect(validateTemplate('curto')).toMatch(/10 a 1000/);
    expect(validateTemplate('x'.repeat(1001))).toMatch(/10 a 1000/);
    expect(validateTemplate('Olá {cliente}, seu {modelo} está pronto')).toMatch(/\{cliente\}/);
    expect(validateTemplate('Olá {nome}, seu {modelo} ({os}) está pronto. {link} — {tecnico}')).toBeNull();
    expect(unknownVars('{nome} {x} {x} {y}')).toEqual(['x', 'y']);
  });

  it('só as situações em que o cliente espera aviso entram na fila', () => {
    expect(NOTIFY_STATUSES).toContain(OrderStatus.WAITING_APPROVAL);
    expect(NOTIFY_STATUSES).toContain(OrderStatus.COMPLETED);
    expect(NOTIFY_STATUSES).not.toContain(OrderStatus.DELIVERED);
    expect(NOTIFY_STATUSES).not.toContain(OrderStatus.IN_REPAIR);
  });
});

describe('fila de avisos (lib)', () => {
  beforeEach(() => { fake = createFakeSupabase({}); fake.signedInAs(); });

  it('lê a fila passando as situações que pedem aviso', async () => {
    fake.rpcHandlers.pending_customer_notices = () => ({ data: [{ order_id: 'OS-1', status: 'Pronto', since: '2026-01-02T10:00:00Z', notified: false, last_notice_at: null, last_notice_channel: null, last_notice_by: null }], error: null });
    const r = await notices.fetchNotices();
    expect(fake.rpcCalls.at(-1)).toEqual({ name: 'pending_customer_notices', args: { p_statuses: NOTIFY_STATUSES } });
    expect(r).toEqual([{ orderId: 'OS-1', status: 'Pronto', since: '2026-01-02T10:00:00Z', notified: false, lastNoticeAt: undefined, lastNoticeChannel: undefined, lastNoticeBy: undefined }]);
  });

  it('"já avisei" grava o aviso com a situação (é isso que tira da fila)', async () => {
    await notices.markNoticeDone('OS-1', OrderStatus.WAITING_APPROVAL);
    const c = fake.rpcCalls.at(-1)!;
    expect(c.name).toBe('add_order_note');
    expect(c.args).toMatchObject({ p_order_id: 'OS-1', p_kind: 'notified', p_data: { channel: 'outro meio', status: 'Aguardando Aprovação' } });
  });

  it('salvar texto inválido nem chega ao banco; válido vai aparado', async () => {
    await expect(notices.saveTemplate(OrderStatus.COMPLETED, 'curto')).rejects.toThrow(/10 a 1000/);
    expect(fake.rpcCalls.filter((c) => c.name === 'save_message_template')).toHaveLength(0);
    await notices.saveTemplate(OrderStatus.COMPLETED, '  Olá {nome}, seu {modelo} está pronto {link}  ');
    expect(fake.rpcCalls.at(-1)).toEqual({ name: 'save_message_template', args: { p_status: 'Pronto', p_body: 'Olá {nome}, seu {modelo} está pronto {link}' } });
    fake.failOn({ rpc: 'save_message_template', message: 'Só o administrador pode editar os textos das mensagens' });
    await expect(notices.saveTemplate(OrderStatus.COMPLETED, 'Olá {nome}, texto válido aqui')).rejects.toThrow(/Só o administrador/);
  });

  it('rótulo de tempo', () => {
    const now = Date.parse('2026-01-10T12:00:00Z');
    const ago = (min: number) => new Date(now - min * 60000).toISOString();
    expect([ago(1), ago(30), ago(180), ago(60 * 24), ago(60 * 24 * 3)].map((i) => notices.sinceLabel(i, now)))
      .toEqual(['agora há pouco', 'há 30 min', 'há 3 h', 'há 1 dia', 'há 3 dias']);
  });
});

const seed = (role: string) => ({
  parts: [],
  service_orders: [
    { id: 'OS-1', client_id: 'c1', model: 'LS 600d', status: 'Aguardando Aprovação', stock_deducted: false, created_at: '2026-01-01', tracking_token: 't1' },
    { id: 'OS-2', client_id: 'c2', model: 'Amaran 100x', status: 'Pronto', stock_deducted: false, created_at: '2026-01-02', tracking_token: 't2' },
    { id: 'OS-3', client_id: 'c1', model: 'Nova 300', status: 'Aguardando Peça', stock_deducted: false, created_at: '2026-01-03', tracking_token: 't3' },
  ],
  service_order_items: [], purchase_orders: [], purchase_order_items: [],
  clients: [{ id: 'c1', name: 'Ana Souza', phone: '(11) 98765-4321' }, { id: 'c2', name: 'Beto Lima', phone: '' }],
  profiles: [{ id: 'u1', role, is_master: false, full_name: 'Fulano' }],
  message_templates: [],
});
const queue = [
  { order_id: 'OS-1', status: 'Aguardando Aprovação', since: '2026-01-05T10:00:00Z', notified: false },
  { order_id: 'OS-2', status: 'Pronto', since: '2026-01-04T10:00:00Z', notified: false },
  { order_id: 'OS-3', status: 'Aguardando Peça', since: '2026-01-06T10:00:00Z', notified: true, last_notice_at: '2026-01-06T11:00:00Z', last_notice_channel: 'WhatsApp', last_notice_by: 'Ana' },
];

const mountPage = async (role = 'atendente') => {
  fake = createFakeSupabase(seed(role)); fake.signedInAs();
  fake.rpcHandlers.pending_customer_notices = () => ({ data: queue.map((q) => ({ last_notice_at: null, last_notice_channel: null, last_notice_by: null, ...q })), error: null });
  const view = render(<MemoryRouter><AppProvider><Notices /><Sidebar /></AppProvider></MemoryRouter>);
  await screen.findByText(/Pendentes \(2\)/);
  return view;
};

beforeEach(() => {
  // jsdom não tem matchMedia (o tema da barra lateral usa).
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false, onchange: null })) as unknown as typeof window.matchMedia;
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute('open'); };
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('tela Avisos', () => {
  it('lista os pendentes do mais antigo ao mais novo, com o que avisar, e o contador no menu', async () => {
    await mountPage();
    const items = screen.getAllByRole('listitem').filter((li) => /OS-\d/.test(li.textContent ?? ''));
    expect(items.map((li) => li.textContent!.match(/OS-\d/)![0])).toEqual(['OS-2', 'OS-1']);
    expect(screen.getByText(/Pronto: combinar a retirada ou o envio/)).toBeTruthy();
    expect(screen.getByText(/Orçamento pronto: pedir a aprovação/)).toBeTruthy();
    expect(screen.getByLabelText('2 avisos pendentes')).toBeTruthy();
    expect(within(items[0]).getByText('Sem telefone')).toBeTruthy(); // Beto não tem telefone
    expect(within(items[1]).queryByText('Sem telefone')).toBeNull();
  });

  it('"Já avisei" registra o aviso com a situação e recarrega a fila', async () => {
    await mountPage();
    const li = screen.getAllByRole('listitem').find((x) => x.textContent!.includes('OS-1'))!;
    fireEvent.click(within(li).getByRole('button', { name: /Já avisei/ }));
    await waitFor(() => expect(fake.rpcCalls.some((c) => c.name === 'add_order_note' && (c.args as any).p_data.status === 'Aguardando Aprovação')).toBe(true));
    await waitFor(() => expect(fake.rpcCalls.filter((c) => c.name === 'pending_customer_notices').length).toBeGreaterThan(1));
  });

  it('"Avisar" abre a mensagem pronta (com o texto editado) e o envio entra no histórico com a situação', async () => {
    fake = createFakeSupabase({ ...seed('atendente'), message_templates: [{ status: 'Aguardando Aprovação', body: 'Oi {nome}! Orçamento do {modelo} pronto: {link}' }] }); fake.signedInAs();
    fake.rpcHandlers.pending_customer_notices = () => ({ data: queue.map((q) => ({ last_notice_at: null, last_notice_channel: null, last_notice_by: null, ...q })), error: null });
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    render(<MemoryRouter><AppProvider><Notices /></AppProvider></MemoryRouter>);
    await screen.findByText(/Pendentes \(2\)/);
    const li = screen.getAllByRole('listitem').find((x) => x.textContent!.includes('OS-1'))!;
    fireEvent.click(within(li).getByRole('button', { name: /^Avisar$/ }));
    const box = await screen.findByLabelText('Mensagem ao cliente') as HTMLTextAreaElement;
    expect(box.value).toMatch(/^Oi Ana! Orçamento do LS 600d pronto: .*#\/tracking\/OS-1\?token=t1$/);
    fireEvent.click(screen.getByRole('button', { name: /WhatsApp/ }));
    expect(open).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/wa\.me\/5511987654321\?text=Oi%20Ana/), '_blank', 'noopener,noreferrer');
    await waitFor(() => expect(fake.rpcCalls.some((c) => c.name === 'add_order_note' && (c.args as any).p_data.status === 'Aguardando Aprovação' && (c.args as any).p_data.channel === 'WhatsApp')).toBe(true));
  });

  it('já avisados ficam recolhidos e mostram canal e quem avisou', async () => {
    await mountPage();
    expect(screen.queryByText(/Avisado por WhatsApp/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar' }));
    expect(screen.getByText(/Avisado por WhatsApp \(Ana\)/)).toBeTruthy();
  });

  it('só o administrador vê o editor de textos', async () => {
    await mountPage('atendente');
    expect(screen.queryByText('Textos das mensagens')).toBeNull();
    cleanup();
    await mountPage('admin');
    expect(await screen.findByText('Textos das mensagens')).toBeTruthy();
    expect(screen.getAllByLabelText(/Texto da mensagem para/)).toHaveLength(9);
  });

  it('editar: pré-visualiza com dados de exemplo, bloqueia variável desconhecida e salva', async () => {
    await mountPage('admin');
    const box = await screen.findByLabelText('Texto da mensagem para Pronto');
    fireEvent.change(box, { target: { value: 'Olá {cliente}, está pronto o aparelho' } });
    expect(screen.getByRole('alert').textContent).toMatch(/\{cliente\}/);
    expect((screen.getAllByRole('button', { name: 'Salvar texto' })[0] as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(box, { target: { value: 'Olá {nome}! O {modelo} ({os}) ficou pronto. {link}' } });
    expect(screen.getByText(/Olá Beatriz! O Amaran 100x \(OS-2026-0001\) ficou pronto/)).toBeTruthy();
    const save = screen.getAllByRole('button', { name: 'Salvar texto' }).find((b) => !(b as HTMLButtonElement).disabled)!;
    fireEvent.click(save);
    await waitFor(() => expect(fake.rpcCalls.some((c) => c.name === 'save_message_template' && (c.args as any).p_status === 'Pronto')).toBe(true));
  });
});
