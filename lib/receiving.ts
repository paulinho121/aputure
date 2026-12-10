/** Recebimento de mercadoria: entrada de estoque com nota fiscal. */
import { supabase } from './supabase';
import { fetchAll } from './fetchAll';
import { normalizeNcm } from './ncm';
import type { GoodsReceipt, GoodsReceiptItem, Part } from '../types';

/** Linha do formulário: ou uma peça já cadastrada, ou uma peça nova a cadastrar no ato. */
export interface ReceiptLine {
  key: string;
  partId?: string;
  newPart?: { name: string; code: string; skuManufacturer?: string; ncm?: string; brandId?: string; manufacturer?: string; category?: string; price?: number; minStock?: number };
  qty: number;
  unitCost?: number;
  /** Só informativo (veio do XML): ajuda a conferir a linha. */
  supplierCode?: string;
  supplierName?: string;
}

export interface ReceiptHeader {
  supplier?: string;
  invoiceNumber?: string;
  invoiceKey?: string;
  receivedOn: string;
  notes?: string;
}

export const lineTotal = (l: Pick<ReceiptLine, 'qty' | 'unitCost'>) => (Number(l.qty) || 0) * (Number(l.unitCost) || 0);
export const receiptTotal = (lines: Pick<ReceiptLine, 'qty' | 'unitCost'>[]) => lines.reduce((s, l) => s + lineTotal(l), 0);

/** Procura a peça de um item de nota: SKU do fabricante, depois SKU interno (sem diferenciar maiúsculas). */
export const matchPart = (parts: Part[], supplierCode: string, brandId?: string): Part | undefined => {
  const c = supplierCode.trim().toLowerCase();
  if (!c) return undefined;
  const bySku = parts.filter((p) => p.skuManufacturer?.toLowerCase() === c);
  const hit = (brandId && bySku.find((p) => p.brandId === brandId)) || bySku[0];
  return hit ?? parts.find((p) => p.code.toLowerCase() === c);
};

/** O que impede o envio (null = pronto). */
export const validateReceipt = (header: ReceiptHeader, lines: ReceiptLine[], today: string): string | null => {
  if (lines.length === 0) return 'Adicione ao menos um item.';
  if (!header.receivedOn || header.receivedOn > today) return 'A data de recebimento não pode ser no futuro.';
  const key = (header.invoiceKey ?? '').replace(/\D/g, '');
  if (key && key.length !== 44) return 'A chave da NF-e tem 44 números.';
  for (const [i, l] of lines.entries()) {
    const n = i + 1;
    if (!l.partId && !l.newPart) return `Item ${n}: escolha a peça ou cadastre uma nova.`;
    if (!(l.qty >= 1) || !Number.isInteger(l.qty)) return `Item ${n}: a quantidade precisa ser um número inteiro de 1 em diante.`;
    if (l.unitCost != null && l.unitCost < 0) return `Item ${n}: custo inválido.`;
    if (l.newPart && (l.newPart.name.trim().length < 2 || !l.newPart.code.trim())) return `Item ${n}: peça nova precisa de nome e SKU interno.`;
    if (l.newPart?.ncm && normalizeNcm(l.newPart.ncm).length !== 8) return `Item ${n}: o NCM tem 8 dígitos.`;
  }
  const codes = lines.filter((l) => l.newPart).map((l) => l.newPart!.code.trim().toLowerCase());
  if (new Set(codes).size !== codes.length) return 'Há dois itens novos com o mesmo SKU interno.';
  return null;
};

const itemFromRow = (r: any): GoodsReceiptItem => ({
  id: r.id, partId: r.part_id ?? undefined, partName: r.part_name, partCode: r.part_code ?? undefined,
  qty: r.qty, unitCost: r.unit_cost == null ? undefined : Number(r.unit_cost),
});

export const receiptFromRow = (r: any, items: GoodsReceiptItem[]): GoodsReceipt => ({
  id: r.id, number: r.number, supplier: r.supplier ?? undefined, invoiceNumber: r.invoice_number ?? undefined,
  invoiceKey: r.invoice_key ?? undefined, receivedOn: r.received_on, notes: r.notes ?? undefined,
  totalCost: Number(r.total_cost) || 0, createdByName: r.created_by_name ?? undefined, createdAt: r.created_at,
  voidedAt: r.voided_at ?? undefined, voidedByName: r.voided_by_name ?? undefined, voidReason: r.void_reason ?? undefined, items,
});

export const fetchReceipts = async (): Promise<GoodsReceipt[]> => {
  const [rows, itemRows] = await Promise.all([
    fetchAll((f, t) => supabase.from('goods_receipts').select('*').order('created_at', { ascending: false }).order('id').range(f, t)),
    fetchAll((f, t) => supabase.from('goods_receipt_items').select('*').order('id').range(f, t)),
  ]);
  const byReceipt = new Map<string, GoodsReceiptItem[]>();
  for (const r of itemRows) byReceipt.set(r.receipt_id, [...(byReceipt.get(r.receipt_id) ?? []), itemFromRow(r)]);
  return rows.map((r) => receiptFromRow(r, byReceipt.get(r.id) ?? []));
};

const must = <T,>(res: { data: T; error: { message: string } | null }): T => {
  if (res.error) throw new Error(res.error.message);
  return res.data;
};

export const linesPayload = (lines: ReceiptLine[]) =>
  lines.map((l) => ({
    ...(l.partId ? { part_id: l.partId } : {}),
    ...(l.newPart ? {
      new_part: {
        name: l.newPart.name.trim(), code: l.newPart.code.trim(),
        sku_manufacturer: l.newPart.skuManufacturer?.trim() || null, ncm: normalizeNcm(l.newPart.ncm) || null,
        brand_id: l.newPart.brandId || null, manufacturer: l.newPart.manufacturer || null,
        category: l.newPart.category || null, price: l.newPart.price ?? 0, min_stock: l.newPart.minStock ?? 0,
      },
    } : {}),
    qty: l.qty,
    unit_cost: l.unitCost ?? null,
  }));

export const receiveGoods = async (header: ReceiptHeader, lines: ReceiptLine[]): Promise<string> =>
  must(await supabase.rpc('receive_goods', {
    p_supplier: header.supplier?.trim() || null,
    p_invoice_number: header.invoiceNumber?.trim() || null,
    p_invoice_key: header.invoiceKey?.replace(/\D/g, '') || null,
    p_received_on: header.receivedOn,
    p_notes: header.notes?.trim() || null,
    p_items: linesPayload(lines),
  })) as string;

export const voidReceipt = async (id: string, reason: string): Promise<void> => {
  must(await supabase.rpc('void_goods_receipt', { p_id: id, p_reason: reason.trim() }));
};
