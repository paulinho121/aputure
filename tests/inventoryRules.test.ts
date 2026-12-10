// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { formatNcm, isValidNcm, ncmError, normalizeNcm } from '../lib/ncm';
import { NfeError, parseNfe } from '../lib/nfe';
import { matchPart, receiptTotal, validateReceipt, linesPayload, type ReceiptLine } from '../lib/receiving';
import { partFromRow, partToRow, partToUpdateRow, groupItemsBy, isMissingNewPartColumns } from '../lib/mappers';
import type { Part } from '../types';

const part = (over: Partial<Part>): Part => ({ id: 'p', name: 'Fonte', code: 'MCI-1', category: 'x', quantity: 1, minStock: 0, price: 1, location: '', ...over });

describe('NCM', () => {
  it('normaliza, formata e valida 8 dígitos', () => {
    expect(normalizeNcm('8539.50.00')).toBe('85395000');
    expect(normalizeNcm('85395000999')).toBe('85395000');
    expect(formatNcm('85395000')).toBe('8539.50.00');
    expect(formatNcm('8539')).toBe('8539');
    expect(formatNcm('853950')).toBe('8539.50');
    expect(isValidNcm('8539.50.00')).toBe(true);
    expect(isValidNcm('8539.50')).toBe(false);
    expect(isValidNcm('853950001')).toBe(false); // 9 dígitos
  });
  it('NCM é opcional, mas se vier precisa estar completo', () => {
    expect(ncmError('')).toBeNull();
    expect(ncmError(undefined)).toBeNull();
    expect(ncmError('1234')).toMatch(/8 dígitos/);
    expect(ncmError('8539.50.00')).toBeNull();
  });
});

describe('cadastro da peça (SKU interno, SKU do fabricante, NCM)', () => {
  it('lê e grava os três campos', () => {
    const p = partFromRow({ id: '1', name: 'Fonte', code: 'MCI-1', sku_manufacturer: 'AP-PS-600', ncm: '85044090', cost: '12.5', quantity: 3 });
    expect(p).toMatchObject({ code: 'MCI-1', skuManufacturer: 'AP-PS-600', ncm: '85044090', cost: 12.5 });
    const row = partToRow({ ...p, skuManufacturer: '  AP-PS-600 ', ncm: '8504.40.90' });
    expect(row).toMatchObject({ code: 'MCI-1', sku_manufacturer: 'AP-PS-600', ncm: '85044090' });
    expect(partToRow({ name: 'x', code: 'y' })).toMatchObject({ sku_manufacturer: null, ncm: null });
  });
  it('edição do cadastro nunca envia o saldo', () => {
    const row = partToUpdateRow(part({ quantity: 99 }));
    expect(row).not.toHaveProperty('quantity');
    expect(row).toHaveProperty('sku_manufacturer');
  });
  it('reconhece bancos sem as colunas novas', () => {
    expect(isMissingNewPartColumns('column "ncm" does not exist')).toBe(true);
    expect(isMissingNewPartColumns('column "sku_manufacturer" does not exist')).toBe(true);
  });
  it('itens da OS trazem o quanto já foi confirmado', () => {
    const m = groupItemsBy([{ service_order_id: 'OS', part_id: 'p', quantity: 3, unit_price: '10', consumed_qty: 2 }, { service_order_id: 'OS', part_id: 'q', quantity: 1, unit_price: '5' }], 'service_order_id');
    expect(m.get('OS')).toEqual([{ partId: 'p', quantity: 3, unitPrice: 10, consumedQty: 2 }, { partId: 'q', quantity: 1, unitPrice: 5, consumedQty: 0 }]);
  });
});

const NFE = `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe Id="NFe35260112345678000190550010000012341000012345" versao="4.00">
<ide><nNF>1234</nNF><serie>1</serie><dhEmi>2026-03-10T10:20:00-03:00</dhEmi></ide>
<emit><CNPJ>12345678000190</CNPJ><xNome>APUTURE IMAGING LTDA</xNome></emit>
<det nItem="1"><prod><cProd>AP-PS-600</cProd><xProd>FONTE 24V 600D</xProd><NCM>85044090</NCM><uCom>UN</uCom><qCom>2.0000</qCom><vUnCom>310.5000</vUnCom></prod></det>
<det nItem="2"><prod><cProd>AP-FAN-1</cProd><xProd>VENTOINHA</xProd><NCM>84145990</NCM><uCom>UN</uCom><qCom>1.5000</qCom><vUnCom>20.00</vUnCom></prod></det>
<det nItem="3"><prod><cProd>ZERO</cProd><xProd>SEM QTD</xProd><NCM>00000000</NCM><qCom>0.0000</qCom><vUnCom>1</vUnCom></prod></det>
</infNFe></NFe></nfeProc>`;

describe('leitura da NF-e', () => {
  it('extrai cabeçalho e itens (NCM, SKU do fornecedor, quantidade inteira)', () => {
    const n = parseNfe(NFE);
    expect(n).toMatchObject({ key: '35260112345678000190550010000012341000012345', number: '1234', series: '1', issuedOn: '2026-03-10', supplier: 'APUTURE IMAGING LTDA', supplierDocument: '12345678000190' });
    expect(n.items).toHaveLength(2); // o item com quantidade 0 é ignorado
    expect(n.items[0]).toMatchObject({ supplierCode: 'AP-PS-600', name: 'FONTE 24V 600D', ncm: '85044090', qty: 2, unitCost: 310.5 });
    expect(n.items[0].rounded).toBeUndefined();
    expect(n.items[1]).toMatchObject({ qty: 2, rounded: true }); // 1,5 arredonda e avisa
  });
  it('recusa evento, XML quebrado e nota sem itens', () => {
    expect(() => parseNfe('<procEventoNFe xmlns="http://www.portalfiscal.inf.br/nfe"></procEventoNFe>')).toThrow(NfeError);
    expect(() => parseNfe('<a><b></a>')).toThrow(/XML válido/);
    expect(() => parseNfe('<nfeProc><NFe><infNFe></infNFe></NFe></nfeProc>')).toThrow(/itens/);
  });
});

describe('recebimento de mercadoria', () => {
  const parts = [part({ id: '1', code: 'MCI-1', skuManufacturer: 'AP-PS-600', brandId: 'b1' }), part({ id: '2', code: 'MCI-2', skuManufacturer: 'AP-PS-600', brandId: 'b2' }), part({ id: '3', code: 'ABC' })];
  it('casa o item da nota: SKU do fabricante (da marca), depois SKU interno', () => {
    expect(matchPart(parts, 'ap-ps-600', 'b2')?.id).toBe('2');
    expect(matchPart(parts, 'AP-PS-600')?.id).toBe('1');
    expect(matchPart(parts, 'abc')?.id).toBe('3');
    expect(matchPart(parts, 'nada')).toBeUndefined();
    expect(matchPart(parts, '  ')).toBeUndefined();
  });
  const header = { receivedOn: '2026-03-10' };
  const ok: ReceiptLine = { key: 'a', partId: '1', qty: 2, unitCost: 10 };
  it('valida antes de enviar', () => {
    const t = '2026-03-10';
    expect(validateReceipt(header, [], t)).toMatch(/ao menos um item/);
    expect(validateReceipt({ receivedOn: '2026-03-11' }, [ok], t)).toMatch(/futuro/);
    expect(validateReceipt({ ...header, invoiceKey: '123' }, [ok], t)).toMatch(/44 números/);
    expect(validateReceipt(header, [{ key: 'a', qty: 1 }], t)).toMatch(/escolha a peça/);
    expect(validateReceipt(header, [{ ...ok, qty: 0 }], t)).toMatch(/quantidade/);
    expect(validateReceipt(header, [{ ...ok, qty: 1.5 }], t)).toMatch(/inteiro/);
    expect(validateReceipt(header, [{ ...ok, unitCost: -1 }], t)).toMatch(/custo/);
    expect(validateReceipt(header, [{ key: 'n', qty: 1, newPart: { name: 'A', code: '' } }], t)).toMatch(/nome e SKU/);
    expect(validateReceipt(header, [{ key: 'n', qty: 1, newPart: { name: 'Lente', code: 'L1', ncm: '1234' } }], t)).toMatch(/NCM/);
    const dup = (k: string): ReceiptLine => ({ key: k, qty: 1, newPart: { name: 'Lente', code: 'l1' } });
    expect(validateReceipt(header, [dup('x'), dup('y')], t)).toMatch(/mesmo SKU interno/);
    expect(validateReceipt({ ...header, invoiceKey: '1'.repeat(44) }, [ok, { key: 'n', qty: 3, newPart: { name: 'Lente', code: 'L1', ncm: '9002.19.00' } }], t)).toBeNull();
  });
  it('soma o total da nota e monta o payload do banco', () => {
    expect(receiptTotal([{ qty: 2, unitCost: 10.5 }, { qty: 3 }])).toBe(21);
    const p = linesPayload([ok, { key: 'n', qty: 1, newPart: { name: ' Lente ', code: ' L1 ', ncm: '9002.19.00', skuManufacturer: 'AP-L' } }]);
    expect(p[0]).toEqual({ part_id: '1', qty: 2, unit_cost: 10 });
    expect(p[1]).toMatchObject({ qty: 1, unit_cost: null, new_part: { name: 'Lente', code: 'L1', ncm: '90021900', sku_manufacturer: 'AP-L' } });
  });
});
