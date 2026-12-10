/** Leitura do XML da NF-e (modelo 55) para o recebimento de mercadoria. */

export interface NfeItem {
  /** cProd: o código da peça no fornecedor (normalmente o SKU do fabricante). */
  supplierCode: string;
  name: string;
  ncm: string;
  qty: number;
  unitCost: number;
  unit?: string;
  /** A quantidade veio fracionada na nota e foi arredondada. */
  rounded?: boolean;
}

export interface Nfe {
  key?: string;
  number?: string;
  series?: string;
  issuedOn?: string;
  supplier?: string;
  supplierDocument?: string;
  items: NfeItem[];
}

export class NfeError extends Error {}

const text = (el: Element | Document | null | undefined, tag: string): string => {
  if (!el) return '';
  const hit = (el as Element).getElementsByTagNameNS?.('*', tag)?.[0] ?? (el as Element).getElementsByTagName(tag)[0];
  return (hit?.textContent ?? '').trim();
};

const toNumber = (v: string): number => {
  const n = parseFloat(v.replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};

export function parseNfe(xml: string): Nfe {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) throw new NfeError('O arquivo não é um XML válido.');

  const all = (tag: string) => Array.from(doc.getElementsByTagNameNS('*', tag));
  if (all('procEventoNFe').length > 0 || all('evento').length > 0) {
    throw new NfeError('Este XML é um evento (ciência/cancelamento) e não traz os itens. Use o XML completo da NF-e.');
  }

  const dets = all('det');
  if (dets.length === 0) throw new NfeError('Não encontrei itens neste XML. Use o XML completo da NF-e (modelo 55).');

  const inf = all('infNFe')[0];
  const id = inf?.getAttribute('Id') ?? '';
  const key = /^NFe\d{44}$/.test(id) ? id.slice(3) : text(doc, 'chNFe').replace(/\D/g, '') || undefined;
  const ide = all('ide')[0];
  const emit = all('emit')[0];
  const issued = text(ide, 'dhEmi') || text(ide, 'dEmi');

  const items: NfeItem[] = [];
  for (const det of dets) {
    const prod = det.getElementsByTagNameNS('*', 'prod')[0];
    if (!prod) continue;
    const raw = toNumber(text(prod, 'qCom'));
    const qty = Math.round(raw);
    const code = text(prod, 'cProd');
    if (!code || qty < 1) continue;
    items.push({
      supplierCode: code,
      name: text(prod, 'xProd') || code,
      ncm: text(prod, 'NCM').replace(/\D/g, '').slice(0, 8),
      qty,
      unitCost: toNumber(text(prod, 'vUnCom')),
      unit: text(prod, 'uCom') || undefined,
      rounded: Math.abs(raw - qty) > 0.0001 || undefined,
    });
  }
  if (items.length === 0) throw new NfeError('Nenhum item com quantidade válida neste XML.');

  return {
    key: key && /^\d{44}$/.test(key) ? key : undefined,
    number: text(ide, 'nNF') || undefined,
    series: text(ide, 'serie') || undefined,
    issuedOn: issued ? issued.slice(0, 10) : undefined,
    supplier: text(emit, 'xNome') || undefined,
    supplierDocument: text(emit, 'CNPJ') || text(emit, 'CPF') || undefined,
    items,
  };
}
