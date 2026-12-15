import type { PurchaseOrder, ServiceOrder } from '../types';

/**
 * Única fonte das regras de valor do sistema. Nenhuma tela deve refazer essas
 * contas: se a regra mudar, muda aqui e todas as telas acompanham.
 *
 * Regras:
 *  - O desconto é uma PORCENTAGEM aplicada só sobre as peças (não sobre mão de
 *    obra nem frete).
 *  - Ordem de garantia não é receita: o cliente não paga. O valor do trabalho
 *    é calculado (custo absorvido), mas `billed` é sempre 0.
 */

/** Arredonda para centavos, evitando 0.1 + 0.2 = 0.30000000000000004. */
export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

const toNumber = (n: unknown): number => {
  const v = Number(n);
  return Number.isFinite(v) ? v : 0;
};

/** Limita a porcentagem entre 0 e 100. */
export const clampPercent = (p: unknown): number => Math.min(100, Math.max(0, toNumber(p)));

export interface LineItem {
  quantity: number;
  unitPrice: number;
}

export const sumItems = (items: LineItem[] | undefined | null): number =>
  round2((items ?? []).reduce((acc, i) => acc + toNumber(i.unitPrice) * toNumber(i.quantity), 0));

export interface Breakdown {
  /** Soma das peças, antes do desconto. */
  parts: number;
  /** Valor em R$ do desconto (porcentagem × peças). */
  discountAmount: number;
  /** Peças já com desconto. */
  partsNet: number;
  labor: number;
  shipping: number;
  /** Valor do trabalho: peças líquidas + mão de obra + frete. */
  total: number;
  /** O que o cliente efetivamente paga (0 em garantia). */
  billed: number;
  isWarranty: boolean;
}

type OrderLike = Pick<ServiceOrder, 'items' | 'laborCost' | 'shippingCost' | 'discount' | 'serviceType'>;

export const orderBreakdown = (order: OrderLike): Breakdown => {
  const parts = sumItems(order.items);
  const discountAmount = round2(parts * (clampPercent(order.discount) / 100));
  const partsNet = round2(parts - discountAmount);
  const labor = round2(toNumber(order.laborCost));
  const shipping = round2(toNumber(order.shippingCost));
  const total = round2(partsNet + labor + shipping);
  const isWarranty = order.serviceType === 'Warranty';
  return { parts, discountAmount, partsNet, labor, shipping, total, billed: isWarranty ? 0 : total, isWarranty };
};

type PurchaseLike = Pick<PurchaseOrder, 'items' | 'discountPercentage' | 'shippingCost'>;

/** Venda de peças: desconto % sobre os itens + frete. */
export const purchaseBreakdown = (order: PurchaseLike) => {
  const subtotal = sumItems(order.items);
  const discountAmount = round2(subtotal * (clampPercent(order.discountPercentage) / 100));
  const shipping = round2(toNumber(order.shippingCost));
  return { subtotal, discountAmount, shipping, total: round2(subtotal - discountAmount + shipping) };
};

const brlFormat = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const brl = (n: number): string => brlFormat.format(toNumber(n));

/** Número curto para eixo de gráfico: 850 → "850", 1500 → "1,5 mil", 2000000 → "2 mi" (sem arredondar 1,5 mil para "2 mil"). */
export const compactNumber = (n: number): string => {
  const v = toNumber(n);
  const trim = (x: number) => String(Math.round(x * 10) / 10).replace('.', ',');
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${trim(v / 1_000_000)} mi`;
  if (abs >= 1000) return `${trim(v / 1000)} mil`;
  return String(Math.round(v));
};
