/**
 * Leitura de planilhas de peças (.xlsx e .csv). Substitui a biblioteca `xlsx`, que tem falhas de segurança
 * conhecidas e sem correção. O .xlsx é lido por `read-excel-file` (carregado só quando alguém importa),
 * o .csv por um leitor próprio. Formato antigo (.xls) não é suportado: salvar como .xlsx.
 */
export type SheetRow = Record<string, string | number | boolean | Date>;

const norm = (v: unknown): string | number | boolean | Date | undefined => {
  if (v == null) return undefined;
  if (typeof v === 'string') { const s = v.trim(); return s === '' ? undefined : s; }
  return v as number | boolean | Date;
};

/** Primeira linha = cabeçalhos; devolve um objeto por linha (células vazias ficam de fora, linhas vazias somem). */
export const rowsToObjects = (matrix: unknown[][]): SheetRow[] => {
  const [head, ...body] = matrix;
  if (!head) return [];
  const keys = head.map((h) => String(norm(h) ?? '').trim());
  const out: SheetRow[] = [];
  for (const cells of body) {
    const row: SheetRow = {};
    keys.forEach((k, i) => { const v = norm(cells[i]); if (k && v !== undefined) row[k] = v; });
    if (Object.keys(row).length) out.push(row);
  }
  return out;
};

/** CSV com aspas, vírgula/ponto e vírgula/tab e quebras de linha dentro de aspas (padrão do Excel brasileiro: `;`). */
export const parseCsv = (text: string): string[][] => {
  const src = text.replace(/^\uFEFF/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const count = (c: string) => (firstLine.match(new RegExp(c === '\t' ? '\t' : `\\${c}`, 'g')) ?? []).length;
  const delim = [';', ',', '\t'].sort((a, b) => count(b) - count(a))[0];
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = ''; rows.push(row); row = [];
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
};

const MAX_BYTES = 10 * 1024 * 1024;

export async function readSpreadsheet(file: File): Promise<SheetRow[]> {
  if (file.size > MAX_BYTES) throw new Error('Arquivo grande demais (máximo 10 MB).');
  const name = file.name.toLowerCase();
  if (name.endsWith('.xls')) throw new Error('Formato .xls (Excel antigo) não é aceito. Abra no Excel e salve como .xlsx ou .csv.');
  if (name.endsWith('.xlsx')) {
    const { readSheet } = await import('read-excel-file/universal-single-thread');
    return rowsToObjects(await readSheet(file) as unknown[][]);
  }
  return rowsToObjects(parseCsv(await file.text()));
}
