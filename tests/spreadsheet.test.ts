// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCsv, readSpreadsheet, rowsToObjects } from '../lib/spreadsheet';

const file = (content: BlobPart, name: string) => new File([content], name);

describe('leitura de planilhas de peças', () => {
  it('.xlsx: cabeçalho vira chave, valores mantêm o tipo e linhas vazias somem', async () => {
    const rows = await readSpreadsheet(file(readFileSync('tests/fixtures/pecas.xlsx'), 'pecas.xlsx'));
    expect(rows).toEqual([
      { 'SKU interno': 'F-001', Nome: 'Fonte 600W', 'Preço': 890.5, Qtd: 3, NCM: '8504.40.90' },
      { 'SKU interno': 'F-002', Nome: 'Capacitor 400V', 'Preço': 'R$ 12,50', Qtd: '10' },
      { 'SKU interno': 'F-003', Nome: 'Cabo Força', 'Preço': 45, Qtd: 0 },
    ]);
  });

  it('.csv com ponto e vírgula (Excel brasileiro), aspas, acentos, BOM e linha vazia', async () => {
    const csv = '\uFEFFCódigo;Nome;Preço\r\nA1;"Fonte; 600W";"1.234,50"\r\n\r\nA2;"Cabo ""especial""";9\r\n';
    expect(await readSpreadsheet(file(csv, 'p.csv'))).toEqual([
      { 'Código': 'A1', Nome: 'Fonte; 600W', 'Preço': '1.234,50' },
      { 'Código': 'A2', Nome: 'Cabo "especial"', 'Preço': '9' },
    ]);
  });

  it('.csv com vírgula e com tab; quebra de linha dentro de aspas', () => {
    expect(parseCsv('a,b\n1,2')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCsv('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCsv('a;b\n"x\ny";2')).toEqual([['a', 'b'], ['x\ny', '2']]);
  });

  it('colunas sem título e células em branco são ignoradas; vazio devolve lista vazia', () => {
    expect(rowsToObjects([['SKU', '', 'Nome'], ['1', 'lixo', '  '], [null, null, null]])).toEqual([{ SKU: '1' }]);
    expect(rowsToObjects([])).toEqual([]);
  });

  it('recusa .xls antigo e arquivo grande demais, com mensagem clara', async () => {
    await expect(readSpreadsheet(file('x', 'antigo.xls'))).rejects.toThrow(/\.xlsx/);
    const big = file('x', 'g.csv'); Object.defineProperty(big, 'size', { value: 11 * 1024 * 1024 });
    await expect(readSpreadsheet(big)).rejects.toThrow(/grande demais/);
  });

  it('arquivo que não é planilha dá erro em vez de travar', async () => {
    await expect(readSpreadsheet(file('isto não é um zip', 'ruim.xlsx'))).rejects.toThrow();
  });
});
