// @vitest-environment jsdom
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { createFakeSupabase } from './fakeSupabase';

let fake: ReturnType<typeof createFakeSupabase>;
vi.mock('../lib/supabase', () => ({ get supabase() { return fake.client; } }));

const { AppProvider, useApp } = await import('../context/AppContext');

const mountAs = async (profile: Record<string, unknown> | null) => {
  fake = createFakeSupabase({ profiles: profile ? [{ id: 'u1', ...profile }] : [] });
  fake.signedInAs('ana@x.com', 'Nome do login', 'u1');
  const hook = renderHook(() => useApp(), { wrapper: ({ children }) => <AppProvider>{children}</AppProvider> });
  await waitFor(() => expect(hook.result.current.profileReady).toBe(true));
  return hook.result.current;
};

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}));

describe('perfil de acesso vem do banco', () => {
  it('atendente mantém o perfil e usa o nome cadastrado', async () => {
    const app = await mountAs({ role: 'atendente', is_master: false, full_name: 'Ana do Balcão' });
    expect(app.user).toMatchObject({ role: 'atendente', name: 'Ana do Balcão', is_master: false });
  });

  it('is_master sempre vira administrador', async () => {
    const app = await mountAs({ role: 'tecnico', is_master: true });
    expect(app.user?.role).toBe('admin');
    expect(app.user?.is_master).toBe(true);
  });

  it('sem perfil no banco, fica com o acesso mínimo (cliente), nunca equipe nem administrador', async () => {
    const app = await mountAs(null);
    expect(app.user?.role).toBe('cliente');
    expect(app.isStaff).toBe(false);
    expect(app.user?.name).toBe('Nome do login');
  });

  it('perfil com valor desconhecido não vira administrador por acidente', async () => {
    const app = await mountAs({ role: 'superuser', is_master: false });
    expect(app.user?.role).toBe('cliente');
  });
});
