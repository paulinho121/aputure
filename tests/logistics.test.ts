import { describe, expect, it } from 'vitest';
import {
  addDaysISO, canCancelPickup, formatCep, isCorreiosCode, normalizeCode, pickupFromRow, pickupMessage, shipmentMessage,
  trackingLink, validatePickup, type PickupForm,
} from '../lib/logistics';
import { can, roleCan } from '../lib/permissions';
import type { PickupRequest } from '../types';

const form = (over: Partial<PickupForm> = {}): PickupForm => ({
  registrationId: '', brand: 'Aputure', model: 'LS 600d Pro', serial: 'AP1', problem: 'Não liga, sem resposta',
  name: 'Ana Cliente', phone: '(11) 98888-7766', zip: '01310-100', street: 'Av. Paulista', number: '1000', complement: '',
  neighborhood: 'Bela Vista', city: 'São Paulo', state: 'sp', packages: 1, preferred: '', notes: '', ...over,
});

describe('rastreio', () => {
  it('normaliza o código e reconhece o formato dos Correios', () => {
    expect(normalizeCode(' aa 123 456 789 br ')).toBe('AA123456789BR');
    expect(isCorreiosCode('aa123456789br')).toBe(true);
    expect(isCorreiosCode('10000234567')).toBe(false);
  });

  it('Correios: monta o link pelo código; outras: só com o link informado (https)', () => {
    expect(trackingLink({ carrier: 'Correios', code: 'aa123456789br' })).toContain('AA123456789BR');
    expect(trackingLink({ carrier: 'Outra', code: 'AA123456789BR' })).toContain('AA123456789BR'); // formato dos Correios
    expect(trackingLink({ carrier: 'Jadlog', code: '10000234567' })).toBeNull();
    expect(trackingLink({ carrier: 'Jadlog', code: '1', url: 'https://jadlog.example/t/1' })).toBe('https://jadlog.example/t/1');
  });

  it('nunca devolve link que não seja https (javascript:, http:)', () => {
    expect(trackingLink({ carrier: 'Jadlog', code: '1', url: 'javascript:alert(1)' })).toBeNull();
    expect(trackingLink({ carrier: 'Jadlog', code: '1', url: 'http://inseguro.example' })).toBeNull();
  });
});

describe('pedido de coleta', () => {
  it('formulário completo é válido', () => {
    expect(validatePickup(form())).toEqual({});
  });

  it('aponta cada campo inválido', () => {
    const e = validatePickup(form({ model: '', problem: 'ruim', name: 'A', phone: '119', zip: '123', street: '', number: '', neighborhood: '', city: '', state: 'S1', packages: 0 }));
    expect(Object.keys(e).sort()).toEqual(['city', 'model', 'name', 'neighborhood', 'number', 'packages', 'phone', 'problem', 'state', 'street', 'zip']);
  });

  it('data preferida: de hoje até 60 dias', () => {
    const today = '2026-12-10';
    expect(validatePickup(form({ preferred: '2026-12-10' }), today).preferred).toBeUndefined();
    expect(validatePickup(form({ preferred: '2026-12-09' }), today).preferred).toBeDefined();
    expect(validatePickup(form({ preferred: addDaysISO(61, new Date('2026-12-10T12:00:00')) }), today).preferred).toBeDefined();
    expect(validatePickup(form({ preferred: addDaysISO(60, new Date('2026-12-10T12:00:00')) }), today).preferred).toBeUndefined();
  });

  it('CEP formatado e só cancela antes de sair', () => {
    expect(formatCep('01310100')).toBe('01310-100');
    expect(formatCep('0131')).toBe('0131');
    expect(canCancelPickup('requested')).toBe(true);
    expect(canCancelPickup('scheduled')).toBe(true);
    expect(canCancelPickup('collected')).toBe(false);
    expect(canCancelPickup('received')).toBe(false);
  });
});

describe('mensagens e linhas do banco', () => {
  const row = {
    id: 'p1', code: 'COL-2026-0001', owner_id: 'u1', model: 'LS 600d Pro', problem: 'x', contact_name: 'marina albuquerque', contact_phone: '(11) 99999-0000',
    zip_code: '01310100', street: 'Av. Paulista', number: '1000', neighborhood: 'Bela Vista', city: 'São Paulo', state: 'SP', packages: 1,
    status: 'collected', carrier: 'Correios', tracking_code: 'AA123456789BR', created_at: 'a', updated_at: 'b',
  };

  it('converte a linha do banco (campos vazios viram undefined)', () => {
    const p = pickupFromRow(row);
    expect(p.trackingCode).toBe('AA123456789BR');
    expect(p.scheduledFor).toBeUndefined();
    expect(p.complement).toBeUndefined();
  });

  it('mensagem de coleta traz o código e o link de rastreio', () => {
    const msg = pickupMessage(pickupFromRow(row) as PickupRequest);
    expect(msg).toContain('Marina');
    expect(msg).toContain('AA123456789BR');
    expect(msg).toContain('https://');
  });

  it('mensagem de envio traz transportadora, código, previsão e os dois links', () => {
    const msg = shipmentMessage({ nome: 'roberto lima', modelo: 'LS 300x', os: 'OS-1', carrier: 'Correios', code: 'AA1BR', eta: '2026-12-15', trackLink: 'https://x.example/AA1BR', osLink: 'https://app/#/tracking/OS-1' });
    expect(msg).toContain('Roberto');
    expect(msg).toContain('Correios');
    expect(msg).toContain('AA1BR');
    expect(msg).toContain('15/12/2026');
    expect(msg).toContain('https://x.example/AA1BR');
    expect(msg).toContain('https://app/#/tracking/OS-1');
  });
});

describe('permissões da logística', () => {
  it('equipe de balcão/bancada trata a logística; almoxarife e cliente não', () => {
    expect(roleCan('admin', 'logistics.manage')).toBe(true);
    expect(roleCan('tecnico', 'logistics.manage')).toBe(true);
    expect(roleCan('atendente', 'logistics.manage')).toBe(true);
    expect(can({ role: 'almoxarife' }, 'logistics.manage')).toBe(false);
    expect(can({ role: 'cliente' }, 'logistics.manage')).toBe(false);
  });
});
