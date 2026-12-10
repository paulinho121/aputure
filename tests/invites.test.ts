// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { createFakeSupabase } from './fakeSupabase';

const fake = createFakeSupabase({ profiles: [] });
vi.mock('../lib/supabase', () => ({ get supabase() { return fake.client; } }));

const inv = await import('../lib/invites');
const { friendlyAuthError } = await import('../lib/authErrors');
const { useAuthState } = await import('../context/state/useAuthState');

const ORIGIN = 'https://mcitech.vercel.app';

beforeEach(() => { fake.rpcCalls.length = 0; });

describe('convite: link e mensagem', () => {
  it('o link usa a rota com "#" e não deixa sobrar barra no fim do endereço', () => {
    expect(inv.inviteUrl('abc123', ORIGIN)).toBe('https://mcitech.vercel.app/#/convite/abc123');
    expect(inv.inviteUrl('abc123', `${ORIGIN}/`)).toBe('https://mcitech.vercel.app/#/convite/abc123');
  });

  it('a mensagem do WhatsApp traz o primeiro nome, o perfil, a validade e o link', () => {
    const msg = inv.inviteMessage({ token: 'tok', role: 'tecnico', name: 'João da Silva', expiresAt: '2026-12-20T12:00:00Z' }, ORIGIN);
    expect(msg).toContain('Olá, João!');
    expect(msg).toContain('Técnico');
    expect(msg).toContain('https://mcitech.vercel.app/#/convite/tok');
    expect(msg).toContain('vale uma vez');
    expect(inv.inviteMessage({ token: 't', role: 'atendente', expiresAt: '2026-12-20T12:00:00Z' }, ORIGIN)).toMatch(/^Olá! /);
  });

  it('o link do WhatsApp escapa o texto', () => {
    const l = inv.whatsappLink('a b\nhttps://x/#/y');
    expect(l.startsWith('https://wa.me/?text=')).toBe(true);
    expect(l).not.toContain(' ');
    expect(decodeURIComponent(l.split('text=')[1])).toBe('a b\nhttps://x/#/y');
  });

  it('extrai o código de um link colado ou do código puro', () => {
    expect(inv.tokenFromInput(' https://mcitech.vercel.app/#/convite/AbC123xyz ')).toBe('AbC123xyz');
    expect(inv.tokenFromInput('AbC-123 xyz')).toBe('AbC123xyz');
  });

  it('dias restantes arredonda para cima e nunca fica negativo', () => {
    const now = Date.parse('2026-12-10T12:00:00Z');
    expect(inv.daysLeft('2026-12-10T18:00:00Z', now)).toBe(1);
    expect(inv.daysLeft('2026-12-17T12:00:00Z', now)).toBe(7);
    expect(inv.daysLeft('2026-12-01T00:00:00Z', now)).toBe(0);
  });

  it('cada motivo de convite inválido tem uma mensagem própria', () => {
    for (const r of ['not_found', 'used', 'revoked', 'expired'] as const) expect(inv.REASON_MESSAGE[r].length).toBeGreaterThan(20);
    expect(new Set(Object.values(inv.REASON_MESSAGE)).size).toBe(4);
  });
});

describe('convite: chamadas ao banco', () => {
  it('gerar convite manda perfil, e-mail e nome limpos e a validade padrão', async () => {
    fake.rpcHandlers.create_staff_invite = (args: any) => ({ data: { id: 'i1', token: 'T', role: args.p_role, email: args.p_email, name: args.p_name, expires_at: '2026-12-17T00:00:00Z' }, error: null });
    const c = await inv.createInvite('tecnico', { email: '  novo@mci.com ', name: ' ', days: undefined });
    expect(fake.rpcCalls.at(-1)).toMatchObject({ name: 'create_staff_invite', args: { p_role: 'tecnico', p_email: 'novo@mci.com', p_name: null, p_days: 7 } });
    expect(c).toMatchObject({ id: 'i1', token: 'T', role: 'tecnico', email: 'novo@mci.com', expiresAt: '2026-12-17T00:00:00Z' });
  });

  it('erro do banco vira exceção com a mensagem original', async () => {
    fake.rpcHandlers.create_staff_invite = () => ({ data: null, error: { message: 'Apenas administradores podem convidar' } });
    await expect(inv.createInvite('admin')).rejects.toThrow('Apenas administradores podem convidar');
  });

  it('lista mapeia o estado e esconde o e-mail de quem aceitou quando vazio', async () => {
    fake.rpcHandlers.list_staff_invites = () => ({ data: [
      { id: 'a', role: 'tecnico', email: null, name: 'Ana', state: 'pending', created_at: 'c', expires_at: 'e', used_at: null, used_by: null },
      { id: 'b', role: 'atendente', email: 'b@x.com', name: null, state: 'used', created_at: 'c', expires_at: 'e', used_at: 'u', used_by: 'b@x.com' },
    ], error: null });
    const rows = await inv.listInvites();
    expect(rows[0]).toMatchObject({ id: 'a', name: 'Ana', state: 'pending', email: undefined, usedBy: undefined });
    expect(rows[1]).toMatchObject({ state: 'used', usedBy: 'b@x.com', usedAt: 'u' });
  });

  it('info do convite: válido, e cada motivo de recusa; resposta estranha vira "não existe"', async () => {
    fake.rpcHandlers.invite_info = () => ({ data: { valid: true, role: 'tecnico', email: 'a@b.c', name: null, expires_at: 'x' }, error: null });
    expect(await inv.fetchInviteInfo('t')).toEqual({ valid: true, role: 'tecnico', email: 'a@b.c', name: undefined, expiresAt: 'x' });
    for (const reason of ['used', 'revoked', 'expired']) {
      fake.rpcHandlers.invite_info = () => ({ data: { valid: false, reason }, error: null });
      expect(await inv.fetchInviteInfo('t')).toEqual({ valid: false, reason });
    }
    fake.rpcHandlers.invite_info = () => ({ data: null, error: null });
    expect(await inv.fetchInviteInfo('t')).toEqual({ valid: false, reason: 'not_found' });
  });

  it('aceitar e cancelar chamam as funções certas', async () => {
    fake.rpcHandlers.accept_staff_invite = () => ({ data: 'tecnico', error: null });
    fake.rpcHandlers.revoke_staff_invite = () => ({ data: null, error: null });
    expect(await inv.acceptInvite('tok')).toBe('tecnico');
    await inv.revokeInvite('i1');
    expect(fake.rpcCalls.map((c: any) => c.name)).toEqual(['accept_staff_invite', 'revoke_staff_invite']);
    expect(fake.rpcCalls[0].args).toEqual({ p_token: 'tok' });
  });
});

describe('cadastro com convite', () => {
  it('manda o código do convite junto do cadastro; sem convite não manda nada', async () => {
    const { result } = renderHook(() => useAuthState());
    await act(async () => { await result.current.signUp('a@b.c', 'senha-forte', 'Ana', 'CODIGO'); });
    await act(async () => { await result.current.signUp('c@d.e', 'senha-forte', 'Caio'); });
    const calls = fake.calls.filter((c: any) => c.table === 'auth' && c.op === 'signUp');
    expect(calls[0].payload.options.data).toEqual({ name: 'Ana', invite_token: 'CODIGO' });
    expect(calls[1].payload.options.data).toEqual({ name: 'Caio' });
  });
});

describe('mensagens de erro de login', () => {
  it('traduz os casos comuns', () => {
    expect(friendlyAuthError('Invalid login credentials')).toBe('E-mail ou senha incorretos.');
    expect(friendlyAuthError('User already registered')).toMatch(/Já tenho conta/);
    expect(friendlyAuthError('Password should be at least 8 characters')).toMatch(/8 caracteres/);
    expect(friendlyAuthError(undefined)).toMatch(/Tente novamente/);
  });
});
