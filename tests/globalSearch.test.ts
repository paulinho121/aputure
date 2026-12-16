import { describe, expect, it } from 'vitest';
import { normalize, searchAll } from '../lib/globalSearch';
import type { Client, Part, ServiceOrder } from '../types';

const clients = [
  { id: 'c1', name: 'Estúdio Luz & Cena Ltda', document: '12.345.678/0001-90', email: 'contato@luzecena.com.br', phone: '(11) 98765-4321' },
  { id: 'c2', name: 'João Pereira', document: '123.456.789-00', email: '', phone: '(21) 91111-2222' },
] as Client[];
const orders = [
  { id: 'OS-2026-0001', clientId: 'c1', model: 'LS 600d Pro', serialNumber: 'SN123', status: 'Recebido', entryDate: '2026-01-02' },
  { id: 'OS-2026-0002', clientId: 'c2', model: 'Nova 300c', serialNumber: '', status: 'Em Reparo', entryDate: '2026-02-02' },
] as ServiceOrder[];
const parts = [
  { id: 'p1', name: 'Bateria V-Mount adaptador', code: 'MCI-0013', skuManufacturer: 'AM-VM', ncm: '8507.60.00', location: 'C2-04', manufacturer: 'Amaran', quantity: 7 },
  { id: 'p2', name: 'Cabo de Energia 5m', code: 'MCI-0005', location: 'B1-01', quantity: 40 },
] as Part[];
const pages = [{ to: '/', label: 'Painel' }, { to: '/quotes', label: 'Orçamentos' }, { to: '/inventory', label: 'Estoque' }];
const base = { pages, orders, clients, parts, canDocs: true, canParts: true };

describe('busca global', () => {
  it('normalize tira acentos e caixa', () => expect(normalize('Orçamentos Ç')).toBe('orcamentos c'));

  it('sem texto lista só os atalhos de página', () => {
    const hits = searchAll({ ...base, term: '' });
    expect(hits.map((h) => h.group)).toEqual(['Ir para', 'Ir para', 'Ir para']);
  });

  it('acha página sem acento e OS pelo número, modelo, série ou cliente', () => {
    expect(searchAll({ ...base, term: 'orcamento' })[0]).toMatchObject({ group: 'Ir para', to: '/quotes' });
    expect(searchAll({ ...base, term: '0002' }).find((h) => h.group === 'Ordens de serviço')?.title).toContain('Nova 300c');
    expect(searchAll({ ...base, term: 'sn123' }).some((h) => h.key === 'o:OS-2026-0001')).toBe(true);
    expect(searchAll({ ...base, term: 'luz cena 600d' }).some((h) => h.key === 'o:OS-2026-0001')).toBe(true);
  });

  it('OS abre o detalhe na lista "todas" (mesmo entregue)', () => {
    expect(searchAll({ ...base, term: '0001' }).find((h) => h.group === 'Ordens de serviço')?.to).toBe('/orders?filtro=todas&os=OS-2026-0001');
  });

  it('cliente por nome, CPF/CNPJ só com números e telefone', () => {
    expect(searchAll({ ...base, term: 'joao' }).some((h) => h.key === 'c:c2')).toBe(true);
    expect(searchAll({ ...base, term: '12345678000190' }).some((h) => h.key === 'c:c1')).toBe(true);
    expect(searchAll({ ...base, term: '911112222' }).some((h) => h.key === 'c:c2')).toBe(true);
  });

  it('peça por nome, SKU, SKU do fabricante, NCM e local', () => {
    for (const t of ['bateria', 'mci-0013', 'am-vm', '8507', 'c2-04']) {
      expect(searchAll({ ...base, term: t }).some((h) => h.key === 's:p1')).toBe(true);
    }
    expect(searchAll({ ...base, term: 'cabo' }).find((h) => h.group === 'Peças')?.to).toBe('/inventory?peca=p2');
  });

  it('respeita as permissões: almoxarife não busca OS nem clientes; quem não vê estoque não busca peças', () => {
    const alm = searchAll({ ...base, term: 'a', canDocs: false });
    expect(alm.some((h) => h.group === 'Ordens de serviço' || h.group === 'Clientes')).toBe(false);
    expect(alm.some((h) => h.group === 'Peças')).toBe(true);
    expect(searchAll({ ...base, term: 'bateria', canParts: false }).some((h) => h.group === 'Peças')).toBe(false);
  });

  it('limita o número de resultados por grupo', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ ...orders[0], id: `OS-X-${i}` })) as ServiceOrder[];
    expect(searchAll({ ...base, orders: many, term: 'os-x', limit: 4 }).filter((h) => h.group === 'Ordens de serviço')).toHaveLength(4);
  });
});
