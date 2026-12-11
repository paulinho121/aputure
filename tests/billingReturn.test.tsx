// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { createFakeSupabase } from './fakeSupabase';
import { interpretConsult } from '../api/faturamento';

let fake: ReturnType<typeof createFakeSupabase>;
vi.mock('../lib/supabase', () => ({ get supabase() { return fake.client; } }));

const billing = await import('../lib/billing');
const { useBillingReturns } = await import('../context/state/useBillingReturns');
const { AppProvider } = await import('../context/AppContext');
const { BillingReturnBadge, BillingReturnBanner } = await import('../components/billing/BillingReturnBanner');

describe('faturamento devolveu o orçamento (servidor)', () => {
  it('status "devolvido" vira devolução com o motivo, venha como 200 ou 404', () => {
    for (const http of [200, 404]) {
      const r = interpretConsult(http, { ok: false, status: 'Devolvido', motivo: '  Faltou o CNPJ ' }, 'OS-1-ORC');
      expect(r).toEqual({ http: 200, body: { ok: true, found: false, returned: true, returnReason: 'Faltou o CNPJ', faturamentoStatus: 'devolvido' } });
    }
  });
  it('aceita outros nomes do campo de motivo, limita o tamanho e funciona sem motivo', () => {
    expect(interpretConsult(200, { status: 'devolvido', motivo_devolucao: 'A' }, 'x').body.returnReason).toBe('A');
    expect(interpretConsult(200, { status: 'devolvida', mensagem: 'B' }, 'x').body.returnReason).toBe('B');
    expect((interpretConsult(200, { status: 'devolvido', motivo: 'x'.repeat(900) }, 'x').body.returnReason as string).length).toBe(500);
    const none = interpretConsult(200, { status: 'devolvido' }, 'x');
    expect(none.body).toMatchObject({ ok: true, returned: true });
    expect(none.body.returnReason).toBeUndefined();
  });
  it('não confunde com pendente/faturado, e 401/500 seguem sendo erro', () => {
    expect(interpretConsult(200, { ok: true, status: 'pendente' }, 'x').body).toMatchObject({ pending: true });
    for (const http of [401, 500]) {
      const r = interpretConsult(http, { status: 'devolvido' }, 'x');
      expect(r.http).not.toBe(200);
      expect(r.body.returned).toBeUndefined();
    }
  });
});

const sub = (over: Record<string, unknown> = {}) => ({ id: 's1', order_id: 'OS-1', tipo: 'orcamento', external_id: 'OS-1-ORC', sent_at: '2026-01-02', nf_at: null, returned_at: null, return_reason: null, ...over });
const mockApi = (body: unknown, status = 200) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })));

beforeEach(() => {
  fake = createFakeSupabase({ billing_submissions: [sub(), sub({ id: 's2', order_id: 'OS-2', external_id: 'OS-2-ORC', returned_at: '2026-01-03', return_reason: 'Valor errado' }), sub({ id: 's3', order_id: 'OS-3', external_id: 'OS-3-ORC', nf_at: '2026-01-03' })] });
  fake.signedInAs();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('marcação da devolução (navegador)', () => {
  it('lista só os devolvidos, com o motivo', async () => {
    expect(await billing.fetchBillingReturns()).toEqual({ 'OS-2': { reason: 'Valor errado', at: '2026-01-03' } });
  });

  it('a consulta que volta "devolvido" grava a marca no banco com o motivo', async () => {
    mockApi({ ok: true, found: false, returned: true, returnReason: 'Faltou o CNPJ' });
    const r = await billing.checkQuoteNf('OS-1');
    expect(r).toMatchObject({ ok: true, returned: true });
    expect(fake.rpcCalls.at(-1)).toEqual({ name: 'record_billing_return', args: { p_external_id: 'OS-1-ORC', p_reason: 'Faltou o CNPJ' } });
  });

  it('se não conseguir gravar a marca, avisa (não finge que deu certo)', async () => {
    mockApi({ ok: true, found: false, returned: true, returnReason: 'x' });
    fake.failOn({ rpc: 'record_billing_return', message: 'permissão negada' });
    const r = await billing.checkQuoteNf('OS-1');
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/devolvido.*permissão negada/);
  });

  it('a rodada automática só consulta orçamentos sem NF e ainda não devolvidos', async () => {
    const f = vi.fn(async (_url: unknown) => new Response(JSON.stringify({ ok: true, found: false, pending: true }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', f);
    expect(await billing.syncPendingQuotes()).toBe(0);
    const urls = f.mock.calls.map((c) => String(c[0]));
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain('OS-1-ORC');
  });

  it('a rodada automática conta as mudanças e segue mesmo se uma consulta falhar', async () => {
    fake.tables.billing_submissions.push(sub({ id: 's4', order_id: 'OS-4', external_id: 'OS-4-ORC', sent_at: '2026-01-01' }));
    let n = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      n++;
      if (n === 1) throw new Error('rede');
      return new Response(JSON.stringify({ ok: true, found: false, returned: true, returnReason: 'Corrigir' }), { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    expect(await billing.syncPendingQuotes()).toBe(1);
    expect(fake.rpcCalls.filter((c) => c.name === 'record_billing_return')).toHaveLength(1);
  });
});

describe('selo e faixa para o técnico', () => {
  it('hook: carrega a lista ao ligar e não faz nada desligado', async () => {
    const off = renderHook(() => useBillingReturns(false));
    expect(off.result.current.returns).toEqual({});
    off.unmount();
    const on = renderHook(() => useBillingReturns(true));
    await waitFor(() => expect(on.result.current.returns['OS-2']?.reason).toBe('Valor errado'));
  });

  it('selo e faixa só aparecem para a OS devolvida', async () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => <MemoryRouter><AppProvider>{children}</AppProvider></MemoryRouter>;
    fake.tables.profiles = [{ id: 'u1', role: 'tecnico', is_master: false, full_name: 'Téc' }];
    render(<><BillingReturnBadge orderId="OS-2" /><BillingReturnBadge orderId="OS-1" /><BillingReturnBanner orderId="OS-2" link /><BillingReturnBanner orderId="OS-1" /></>, { wrapper });
    await waitFor(() => expect(screen.getAllByText(/Devolvido p\/ correção/)).toHaveLength(1));
    expect(screen.getByText(/Motivo: Valor errado/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Abrir orçamento' }).getAttribute('href')).toBe('/quotes?orderId=OS-2');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    await act(async () => {});
  });
});
