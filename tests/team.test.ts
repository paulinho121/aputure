import { describe, expect, it } from 'vitest';
import { PERMISSIONS, ROLES, can, isStaffRole, roleCan, type Permission } from '../lib/permissions';
import { MAX_SESSION_SECONDS, formatDuration, memberFromRow, secondsByUser, sessionSeconds, totalSeconds } from '../lib/team';
import { fitWithin } from '../lib/image';
import type { WorkSession } from '../types';

const at = (iso: string) => new Date(iso).getTime();
const sess = (over: Partial<WorkSession>): WorkSession => ({
  id: 's', orderId: 'OS-1', userId: 'u1', userName: 'Ana', startedAt: '2026-03-01T10:00:00Z', endedAt: '2026-03-01T11:30:00Z', ...over,
});

describe('perfis de acesso', () => {
  it('administrador pode tudo', () => {
    for (const p of Object.keys(PERMISSIONS) as Permission[]) expect(roleCan('admin', p)).toBe(true);
  });

  it('técnico trabalha na bancada mas não exclui, não vê relatórios nem gere equipe', () => {
    expect(roleCan('tecnico', 'bench.work')).toBe(true);
    expect(roleCan('tecnico', 'inventory.adjust')).toBe(true);
    for (const p of ['delete', 'reports.view', 'team.manage', 'maintenance'] as Permission[]) expect(roleCan('tecnico', p)).toBe(false);
  });

  it('atendente atende no balcão mas só acompanha a bancada', () => {
    expect(roleCan('atendente', 'orders.manage')).toBe(true);
    expect(roleCan('atendente', 'reports.view')).toBe(true);
    for (const p of ['bench.work', 'delete', 'inventory.adjust', 'team.manage'] as Permission[]) expect(roleCan('atendente', p)).toBe(false);
  });

  it('sem usuário ou sem perfil, nada é permitido', () => {
    expect(can(null, 'orders.manage')).toBe(false);
    expect(can(undefined, 'orders.manage')).toBe(false);
    expect(roleCan(undefined, 'orders.manage')).toBe(false);
  });

  it('só ações que o banco realmente barra são marcadas como garantidas', () => {
    const enforced = (Object.keys(PERMISSIONS) as Permission[]).filter((p) => PERMISSIONS[p].enforced).sort();
    expect(enforced).toEqual(['bench.work', 'billing.send', 'delete', 'inventory.adjust', 'inventory.photo', 'logistics.manage', 'messages.edit', 'orders.reopen', 'shop.access', 'signature.collect', 'signature.remove', 'sla.edit', 'stock.receive', 'stock.view', 'team.manage', 'warranty.review']);
    expect(ROLES).toEqual(['admin', 'tecnico', 'atendente', 'almoxarife']); // só perfis da equipe; "cliente" não entra na gestão
  });

  it('almoxarife enxerga e mexe SÓ no estoque', () => {
    const stock: Permission[] = ['stock.view', 'stock.receive', 'inventory.adjust', 'inventory.photo'];
    for (const p of Object.keys(PERMISSIONS) as Permission[]) expect(roleCan('almoxarife', p)).toBe(stock.includes(p));
    expect(isStaffRole('almoxarife')).toBe(true); // não é mandado para a área do cliente
  });

  it('a operação (OS, clientes, bancada...) segue com admin, técnico e atendente; o estoque é de todos os quatro', () => {
    for (const r of ['admin', 'tecnico', 'atendente'] as const) {
      expect(roleCan(r, 'shop.access')).toBe(true);
      expect(roleCan(r, 'stock.view')).toBe(true);
    }
    expect(roleCan('cliente', 'shop.access')).toBe(false);
    expect(roleCan('cliente', 'stock.view')).toBe(false);
  });

  it('is_master do banco sempre vira administrador, mesmo com role desatualizado', () => {
    expect(memberFromRow({ id: '1', email: 'a@x', is_master: true, role: 'tecnico' }).role).toBe('admin');
    expect(memberFromRow({ id: '2', email: 'b@x', is_master: false, role: 'atendente', full_name: 'Bia' })).toMatchObject({ role: 'atendente', name: 'Bia' });
    expect(memberFromRow({ id: '3', email: 'c@x' }).role).toBe('tecnico');
  });
});

describe('tempo de trabalho', () => {
  it('soma a sessão fechada', () => {
    expect(sessionSeconds(sess({}))).toBe(5400);
  });

  it('sessão aberta conta até agora', () => {
    expect(sessionSeconds(sess({ endedAt: undefined }), at('2026-03-01T10:20:00Z'))).toBe(1200);
  });

  it('cronômetro esquecido ligado para de contar em 12 h (igual ao banco)', () => {
    expect(sessionSeconds(sess({ endedAt: undefined }), at('2026-03-05T10:00:00Z'))).toBe(MAX_SESSION_SECONDS);
  });

  it('nunca dá tempo negativo', () => {
    expect(sessionSeconds(sess({ endedAt: undefined }), at('2026-03-01T09:00:00Z'))).toBe(0);
  });

  it('total e por pessoa, do maior para o menor', () => {
    const list = [
      sess({ id: '1' }),
      sess({ id: '2', userId: 'u2', userName: 'Beto', endedAt: '2026-03-01T14:00:00Z' }),
      sess({ id: '3', startedAt: '2026-03-02T10:00:00Z', endedAt: '2026-03-02T10:30:00Z' }),
    ];
    expect(totalSeconds(list)).toBe(5400 + 14400 + 1800);
    expect(secondsByUser(list)).toEqual([
      { userId: 'u2', userName: 'Beto', seconds: 14400 },
      { userId: 'u1', userName: 'Ana', seconds: 7200 },
    ]);
  });

  it('formata duração', () => {
    expect(formatDuration(40)).toBe('40 s');
    expect(formatDuration(12 * 60)).toBe('12 min');
    expect(formatDuration(3600 + 5 * 60)).toBe('1 h 05 min');
    expect(formatDuration(3600 + 5 * 60 + 9, true)).toBe('01:05:09');
    expect(formatDuration(-5)).toBe('0 s');
  });
});

describe('redimensionamento de fotos', () => {
  it('reduz mantendo a proporção e nunca amplia', () => {
    expect(fitWithin(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 });
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(0, 0, 1600)).toEqual({ width: 1, height: 1 });
  });
});
