import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase } from './fakeSupabase';
import { roleCan } from '../lib/permissions';

let fake: ReturnType<typeof createFakeSupabase>;
vi.mock('../lib/supabase', () => ({ get supabase() { return fake.client; } }));
vi.mock('../lib/image', () => ({ prepareImage: async (f: Blob) => ({ full: f, thumb: '' }) }));

const W = await import('../lib/warranty');

// Chave de NF-e válida (DV módulo 11), montada aqui para não depender de dado real.
const makeKey = (base43: string) => {
  let sum = 0, w = 2;
  for (let i = 42; i >= 0; i--) { sum += Number(base43[i]) * w; w = w === 9 ? 2 : w + 1; }
  const r = sum % 11;
  return base43 + String(r < 2 ? 0 : 11 - r);
};
const BASE = '3524' + '03' + '12345678000195' + '55' + '001' + '000001234' + '1' + '12345678'; // 4+2+14+2+3+9+1+8 = 43
const KEY = makeKey(BASE);

describe('regras de garantia', () => {
  it('normaliza o nº de série como o banco (maiúsculas, sem espaços)', () => {
    expect(W.normalizeSerial(' sn 12 ab ')).toBe('SN12AB');
  });

  it('soma meses sem pular de mês (31/01 + 1 = 28/02, ano bissexto = 29/02)', () => {
    expect(W.addMonths('2025-01-31', 1)).toBe('2025-02-28');
    expect(W.addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(W.addMonths('2025-03-15', 12)).toBe('2026-03-15');
    expect(W.addMonths('2025-11-30', 3)).toBe('2026-02-28');
  });

  it('situação: pendente, recusada, ativa e vencida (último dia ainda vale)', () => {
    expect(W.warrantyState({ status: 'pending' }, '2026-01-01')).toBe('pending');
    expect(W.warrantyState({ status: 'rejected' }, '2026-01-01')).toBe('rejected');
    expect(W.warrantyState({ status: 'approved', warrantyEnd: '2026-01-01' }, '2026-01-01')).toBe('active');
    expect(W.warrantyState({ status: 'approved', warrantyEnd: '2025-12-31' }, '2026-01-01')).toBe('expired');
    expect(W.warrantyState({ status: 'approved' }, '2026-01-01')).toBe('expired');
  });

  it('dias restantes, inclusive virando o ano', () => {
    expect(W.daysLeft('2026-01-10', '2025-12-31')).toBe(10);
    expect(W.daysLeft('2025-12-30', '2025-12-31')).toBe(-1);
    expect(W.daysLeft('2026-03-01', '2026-03-01')).toBe(0);
  });

  it('chave da NF-e: valida o dígito verificador e aceita máscara', () => {
    expect(KEY).toHaveLength(44);
    expect(W.isValidNfeKey(KEY)).toBe(true);
    expect(W.isValidNfeKey(KEY.replace(/(\d{4})/g, '$1 '))).toBe(true);
    const bad = KEY.slice(0, 43) + String((Number(KEY[43]) + 1) % 10);
    expect(W.isValidNfeKey(bad)).toBe(false);
    expect(W.isValidNfeKey('123')).toBe(false);
  });

  it('lê da chave o mês de emissão, o CNPJ do emitente e o nº da nota', () => {
    expect(W.parseNfeKey(KEY)).toEqual({ issueMonth: '2024-03', cnpj: '12345678000195', number: '1234' });
    expect(W.parseNfeKey('1'.repeat(44))).toBeNull();
  });

  it('só administrador e atendente aprovam garantia', () => {
    expect(roleCan('admin', 'warranty.review')).toBe(true);
    expect(roleCan('atendente', 'warranty.review')).toBe(true);
    expect(roleCan('tecnico', 'warranty.review')).toBe(false);
    expect(roleCan('cliente', 'warranty.review')).toBe(false);
  });
});

describe('acesso ao banco', () => {
  beforeEach(() => { fake = createFakeSupabase({}); fake.signedInAs('c@x.com', 'Cliente', 'u9'); });

  const input = () => ({
    brand: 'Aputure', model: 'LS 600d', serial: 'SN1', purchaseDate: '2026-01-10', invoiceKey: KEY,
    invoiceFile: new File(['x'], 'nf.png', { type: 'image/png' }), name: 'Cliente', phone: '11999990000',
  });

  it('envia a nota para a pasta do próprio cliente e cria o cadastro', async () => {
    const upload = vi.fn(async () => ({ error: null }));
    (fake.client as any).storage = { from: () => ({ upload, remove: vi.fn() }) };
    fake.rpcHandlers.register_product = () => ({ data: 'reg-1', error: null });
    const id = await W.registerProduct('u9', input());
    expect(id).toBe('reg-1');
    expect((upload.mock.calls[0] as any)[0]).toMatch(/^u9\/[^/]+\.jpg$/);
    const args = fake.rpcCalls.find((c: any) => c.name === 'register_product')!.args;
    expect(args.p_invoice_key).toBe(KEY);
    expect(args.p_invoice_path).toMatch(/^u9\//);
  });

  it('se o cadastro falha, apaga o arquivo enviado (sem órfãos)', async () => {
    const remove = vi.fn(async () => ({}));
    (fake.client as any).storage = { from: () => ({ upload: async () => ({ error: null }), remove }) };
    fake.rpcHandlers.register_product = () => ({ data: null, error: { message: 'Este número de série já tem um cadastro ativo' } });
    await expect(W.registerProduct('u9', input())).rejects.toThrow(/já tem um cadastro/);
    expect(remove).toHaveBeenCalledOnce();
  });

  it('recusa arquivo que não é imagem nem PDF, sem enviar nada', async () => {
    const upload = vi.fn();
    (fake.client as any).storage = { from: () => ({ upload, remove: vi.fn() }) };
    await expect(W.registerProduct('u9', { ...input(), invoiceFile: new File(['x'], 'a.exe', { type: 'application/x-msdownload' }) })).rejects.toThrow(/foto|PDF/i);
    expect(upload).not.toHaveBeenCalled();
  });

  it('consulta pública devolve só marca, modelo, situação e validade', async () => {
    fake.rpcHandlers.check_warranty = () => ({ data: [{ brand: 'Aputure', model: 'LS', state: 'active', warranty_end: '2027-01-10' }], error: null });
    expect(await W.checkWarranty('SN1')).toEqual([{ brand: 'Aputure', model: 'LS', state: 'active', warrantyEnd: '2027-01-10' }]);
  });

  it('aprovar e recusar chamam a função do banco com os parâmetros certos', async () => {
    await W.reviewRegistration('r1', true, { months: 18 });
    await W.reviewRegistration('r2', false, { reason: 'ilegível' });
    const calls = fake.rpcCalls.filter((c: any) => c.name === 'review_registration').map((c: any) => c.args);
    expect(calls[0]).toEqual({ p_id: 'r1', p_approve: true, p_months: 18, p_reason: null });
    expect(calls[1]).toEqual({ p_id: 'r2', p_approve: false, p_months: null, p_reason: 'ilegível' });
  });
});
