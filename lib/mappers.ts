import { normalizeNcm } from './ncm';
import { isRealPhoto } from './partPhotos';
import type {
  Brand, Client, OrderStatus, Part, PurchaseOrder, ServiceOrder, ServiceOrderItem, Settings,
} from '../types';

/** Linha crua do Supabase. As colunas variam entre migrações antigas, por isso `any`. */
type Row = Record<string, any>;

const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : fallback;
};

// ---------- Peças ----------
export const partFromRow = (p: Row): Part => ({
  id: p.id,
  name: p.name || 'Sem nome',
  code: p.code || 'S/C',
  skuManufacturer: p.sku_manufacturer || undefined,
  ncm: p.ncm || undefined,
  cost: num(p.cost),
  brandId: p.brand_id,
  category: p.category || 'Geral',
  quantity: num(p.quantity),
  minStock: num(p.min_stock),
  price: num(p.price),
  location: p.location || '',
  imageUrl: isRealPhoto(p.image_url) ? p.image_url : '',
  manufacturer: p.brands?.name || p.manufacturer || 'Aputure',
  unitsPerPackage: num(p.units_per_package, 1),
});

export const partToRow = (p: Partial<Part>) => ({
  name: p.name,
  code: p.code,
  sku_manufacturer: p.skuManufacturer?.trim() || null,
  ncm: normalizeNcm(p.ncm) || null,
  category: p.category,
  quantity: p.quantity,
  min_stock: p.minStock,
  price: p.price,
  location: p.location,
  image_url: p.imageUrl || null,
  manufacturer: p.manufacturer,
  brand_id: p.brandId,
  units_per_package: p.unitsPerPackage || 1,
});

/**
 * Gravação de uma peça JÁ cadastrada: sem o saldo. O saldo só muda por movimentação
 * (baixa na OS, recebimento, ajuste, contagem), nunca por edição do cadastro.
 */
export const partToUpdateRow = (p: Partial<Part>) => {
  const { quantity: _quantity, ...row } = partToRow(p);
  return row;
};

/** Subconjunto aceito em esquemas antigos (sem manufacturer/units_per_package/SKU/NCM). */
export const partToLegacyRow = (p: Partial<Part>) => ({
  name: p.name,
  code: p.code,
  category: p.category,
  quantity: p.quantity,
  min_stock: p.minStock,
  price: p.price,
  location: p.location,
  image_url: p.imageUrl || null,
});

export const isMissingNewPartColumns = (message: string) =>
  /column "(manufacturer|units_per_package|sku_manufacturer|ncm|cost)" does not exist/.test(message);

// ---------- Marcas ----------
export const brandFromRow = (b: Row): Brand => ({ id: b.id, name: b.name, logoUrl: b.logo_url });

// ---------- Clientes ----------
export const clientFromRow = (c: Row): Client => ({
  id: c.id,
  name: c.name,
  document: c.document,
  email: c.email || '',
  phone: c.phone || '',
  address: c.address || '',
  zipCode: c.zip_code,
  street: c.street,
  number: c.number,
  complement: c.complement,
  neighborhood: c.neighborhood,
  city: c.city,
  state: c.state,
  notes: c.notes,
});

export const clientToRow = (c: Client) => ({
  name: c.name,
  document: c.document,
  email: c.email,
  phone: c.phone,
  address: c.address,
  zip_code: c.zipCode,
  street: c.street,
  number: c.number,
  complement: c.complement,
  neighborhood: c.neighborhood,
  city: c.city,
  state: c.state,
  notes: c.notes,
});

// ---------- Configurações ----------
export const settingsFromRow = (s: Row): Settings => ({
  id: s.id,
  techName: s.tech_name,
  techEmail: s.tech_email,
  techPhone: s.tech_phone,
});

// ---------- Itens (agrupados uma vez, em vez de um filter por pedido) ----------
export const groupItemsBy = (rows: Row[] | null | undefined, key: string): Map<string, ServiceOrderItem[]> => {
  const map = new Map<string, ServiceOrderItem[]>();
  for (const r of rows ?? []) {
    const list = map.get(r[key]) ?? [];
    list.push({ partId: r.part_id, quantity: r.quantity, unitPrice: num(r.unit_price), consumedQty: num(r.consumed_qty) });
    map.set(r[key], list);
  }
  return map;
};

/** Itens como o RPC `replace_*_items` espera. */
export const itemsPayload = (items: ServiceOrderItem[]) =>
  items.map((i) => ({ part_id: i.partId, quantity: i.quantity, unit_price: i.unitPrice }));

// ---------- Ordens de Serviço ----------
export const orderFromRow = (o: Row, items: ServiceOrderItem[]): ServiceOrder => ({
  id: o.id,
  clientId: o.client_id,
  model: o.model,
  serialNumber: o.serial_number || '',
  condition: o.condition || '',
  faultDescription: o.fault_description || '',
  accessories: o.accessories || [],
  entryDate: o.entry_date,
  approvedAt: o.approved_at ?? undefined,
  shippingCarrier: o.shipping_carrier ?? undefined,
  shippingCode: o.shipping_tracking_code ?? undefined,
  shippingUrl: o.shipping_tracking_url ?? undefined,
  shippedAt: o.shipped_at ?? undefined,
  deliveryEta: o.delivery_eta ?? undefined,
  status: o.status as OrderStatus,
  serviceType: o.service_type as 'Paid' | 'Warranty',
  items,
  laborCost: num(o.labor_cost),
  laborDescription: o.labor_description || '',
  shippingMethod: o.shipping_method,
  shippingCost: num(o.shipping_cost),
  discount: num(o.discount),
  paymentMethod: o.payment_method,
  paymentProofUrl: o.payment_proof_url,
  invoiceNumber: o.invoice_number,
  technicalReport: o.technical_report || '',
  stockDeducted: o.stock_deducted || false,
  trackingToken: o.tracking_token,
  photos: o.photos || [],
});

/**
 * Colunas graváveis. `stock_deducted` fica de fora de propósito: quem controla é
 * o banco (funções deduct_*), para um valor velho do cliente nunca sobrescrevê-lo.
 */
export const orderToRow = (o: ServiceOrder) => ({
  client_id: o.clientId,
  model: o.model,
  serial_number: o.serialNumber,
  condition: o.condition,
  fault_description: o.faultDescription,
  accessories: o.accessories,
  status: o.status,
  labor_cost: o.laborCost,
  labor_description: o.laborDescription,
  service_type: o.serviceType,
  shipping_method: o.shippingMethod,
  shipping_cost: o.shippingCost,
  discount: o.discount,
  payment_method: o.paymentMethod,
  payment_proof_url: o.paymentProofUrl,
  invoice_number: o.invoiceNumber,
  technical_report: o.technicalReport,
  tracking_token: o.trackingToken,
  photos: o.photos,
});

// ---------- Ordens de Compra ----------
export const purchaseOrderFromRow = (o: Row, items: ServiceOrderItem[]): PurchaseOrder => ({
  id: o.id,
  clientId: o.client_id,
  entryDate: o.entry_date,
  status: o.status,
  items,
  totalAmount: num(o.total_amount),
  paymentMethod: o.payment_method,
  paymentProofUrl: o.payment_proof_url,
  invoiceNumber: o.invoice_number,
  stockDeducted: o.stock_deducted || false,
  discountPercentage: num(o.discount_percentage),
  shippingCost: num(o.shipping_cost),
  shippingType: o.shipping_type,
});

export const purchaseOrderToRow = (o: PurchaseOrder) => ({
  client_id: o.clientId,
  status: o.status,
  total_amount: o.totalAmount,
  payment_method: o.paymentMethod,
  payment_proof_url: o.paymentProofUrl,
  invoice_number: o.invoiceNumber,
  discount_percentage: o.discountPercentage,
  shipping_cost: o.shippingCost,
  shipping_type: o.shippingType,
});
