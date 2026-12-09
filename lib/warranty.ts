/**
 * Garantia por cadastro do produto + nota fiscal.
 * Parte pura (datas, nº de série, chave da NF-e) no topo; acesso ao banco abaixo.
 */
import { supabase } from './supabase';
import { fetchAll } from './fetchAll';
import { prepareImage } from './image';
import type { ProductRegistration, RegistrationStatus, WarrantyBrand } from '../types';

// ---------- Regras puras ----------
/** Mesmo critério do banco: maiúsculas e sem espaços. */
export const normalizeSerial = (s: string) => s.replace(/\s+/g, '').toUpperCase();

const pad = (n: number) => String(n).padStart(2, '0');
export const toISODate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayISO = () => toISODate(new Date());

/** Soma meses como o Postgres: 31/01 + 1 mês = 28/02 (não pula para março). */
export const addMonths = (iso: string, months: number): string => {
  const [y, m, d] = iso.split('-').map(Number);
  const target = new Date(y, m - 1 + months, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(d, last));
  return toISODate(target);
};

export type WarrantyState = 'pending' | 'active' | 'expired' | 'rejected';

export const warrantyState = (
  r: Pick<ProductRegistration, 'status' | 'warrantyEnd'>, today: string = todayISO(),
): WarrantyState =>
  r.status === 'pending' ? 'pending'
    : r.status === 'rejected' ? 'rejected'
      : r.warrantyEnd && r.warrantyEnd >= today ? 'active' : 'expired';

/** Dias até o fim da garantia (negativo se já venceu). */
export const daysLeft = (endISO: string, today: string = todayISO()): number => {
  const [y1, m1, d1] = today.split('-').map(Number);
  const [y2, m2, d2] = endISO.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
};

export const fmtDate = (iso?: string | null) => (iso ? iso.split('-').reverse().join('/') : '—');

/** Chave de acesso da NF-e: 44 números; o último é um dígito verificador (módulo 11). */
export const onlyDigits = (s: string) => s.replace(/\D/g, '');

export const isValidNfeKey = (raw: string): boolean => {
  const k = onlyDigits(raw);
  if (k.length !== 44) return false;
  let sum = 0;
  let weight = 2;
  for (let i = 42; i >= 0; i--) {
    sum += Number(k[i]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  const rest = sum % 11;
  const dv = rest < 2 ? 0 : 11 - rest;
  return dv === Number(k[43]);
};

/** O que a chave informa: mês de emissão, CNPJ do emitente e nº da nota. */
export const parseNfeKey = (raw: string) => {
  const k = onlyDigits(raw);
  if (!isValidNfeKey(k)) return null;
  const yy = Number(k.slice(2, 4));
  return {
    issueMonth: `${2000 + yy}-${k.slice(4, 6)}`,
    cnpj: k.slice(6, 20),
    number: String(Number(k.slice(25, 34))),
  };
};

export const STATE_LABEL: Record<WarrantyState, string> = {
  pending: 'Em análise',
  active: 'Garantia ativa',
  expired: 'Garantia vencida',
  rejected: 'Cadastro recusado',
};

// ---------- Mapeadores ----------
export const registrationFromRow = (r: any): ProductRegistration => ({
  id: r.id,
  ownerId: r.owner_id,
  brand: r.brand,
  model: r.model,
  serialNumber: r.serial_number,
  purchaseDate: r.purchase_date,
  store: r.store ?? undefined,
  invoiceNumber: r.invoice_number ?? undefined,
  invoiceKey: r.invoice_key ?? undefined,
  invoicePath: r.invoice_path,
  customerName: r.customer_name,
  customerPhone: r.customer_phone,
  customerEmail: r.customer_email ?? undefined,
  customerDocument: r.customer_document ?? undefined,
  status: r.status,
  rejectReason: r.reject_reason ?? undefined,
  warrantyMonths: r.warranty_months ?? undefined,
  warrantyEnd: r.warranty_end ?? undefined,
  reviewedByName: r.reviewed_by_name ?? undefined,
  reviewedAt: r.reviewed_at ?? undefined,
  createdAt: r.created_at,
});

// ---------- Banco ----------
const BUCKET = 'warranty-invoices';
const MAX_INVOICE_BYTES = 10 * 1024 * 1024;

const must = <T,>(res: { data: T; error: { message: string } | null }): T => {
  if (res.error) throw new Error(res.error.message);
  return res.data;
};

export const fetchWarrantyBrands = async (): Promise<WarrantyBrand[]> =>
  ((must(await supabase.rpc('list_warranty_brands')) as any[]) ?? []).map((b) => ({
    id: b.id, name: b.name, logoUrl: b.logo_url ?? undefined, months: b.warranty_months,
  }));

/** O banco já só entrega os cadastros do próprio cliente; o filtro aqui é uma segunda trava. */
export const fetchMyRegistrations = async (userId: string): Promise<ProductRegistration[]> =>
  (must(await supabase.from('product_registrations').select('*').eq('owner_id', userId).order('created_at', { ascending: false })) ?? []).map(registrationFromRow);

/** Fila da equipe (todos os cadastros, mais antigos primeiro dentro de cada situação). */
export const fetchAllRegistrations = async (): Promise<ProductRegistration[]> =>
  (await fetchAll((from, to) => supabase.from('product_registrations').select('*').order('created_at', { ascending: false }).order('id').range(from, to)))
    .map(registrationFromRow);

export interface RegisterInput {
  brand: string; model: string; serial: string; purchaseDate: string; store?: string;
  invoiceNumber?: string; invoiceKey?: string; invoiceFile: File;
  name: string; phone: string; document?: string;
}

const uuid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;

/** Envia a nota ao bucket privado (na pasta do cliente) e cria o cadastro pendente. */
export async function registerProduct(userId: string, i: RegisterInput): Promise<string> {
  const file = i.invoiceFile;
  if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(file.type)) {
    throw new Error('Envie a nota como foto (JPG, PNG, WebP) ou PDF.');
  }
  if (file.size > MAX_INVOICE_BYTES * 4) throw new Error('Arquivo grande demais (máximo 10 MB).');

  let body: Blob = file;
  let ext = 'pdf';
  if (file.type !== 'application/pdf') {
    body = (await prepareImage(file, 2000)).full; // nota precisa ficar legível
    ext = 'jpg';
  }
  if (body.size > MAX_INVOICE_BYTES) throw new Error('Arquivo maior que 10 MB. Reduza o tamanho e tente de novo.');

  const path = `${userId}/${uuid()}.${ext}`;
  const up = await supabase.storage.from(BUCKET).upload(path, body, { contentType: ext === 'pdf' ? 'application/pdf' : 'image/jpeg', upsert: false });
  if (up.error) throw new Error(up.error.message);

  const res = await supabase.rpc('register_product', {
    p_brand: i.brand, p_model: i.model, p_serial: i.serial, p_purchase_date: i.purchaseDate, p_store: i.store || null,
    p_invoice_number: i.invoiceNumber || null, p_invoice_key: i.invoiceKey ? onlyDigits(i.invoiceKey) : null, p_invoice_path: path,
    p_name: i.name, p_phone: i.phone, p_document: i.document || null,
  });
  if (res.error) {
    await supabase.storage.from(BUCKET).remove([path]); // não deixa arquivo órfão
    throw new Error(res.error.message);
  }
  return res.data as string;
}

export async function deleteMyRegistration(id: string): Promise<void> {
  const path = must(await supabase.rpc('delete_my_registration', { p_id: id })) as string;
  if (path) await supabase.storage.from(BUCKET).remove([path]).catch(() => {});
}

export const reviewRegistration = async (id: string, approve: boolean, opts: { months?: number; reason?: string } = {}) =>
  must(await supabase.rpc('review_registration', { p_id: id, p_approve: approve, p_months: opts.months ?? null, p_reason: opts.reason ?? null }));

/** Link assinado (curto) para abrir a nota fiscal. */
export async function invoiceUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 300);
  if (error || !data?.signedUrl) throw new Error(error?.message || 'Não foi possível abrir a nota fiscal.');
  return data.signedUrl;
}

export interface WarrantyCheck { brand: string; model: string; state: 'pending' | 'active' | 'expired'; warrantyEnd?: string }

/** Consulta pública por nº de série (sem dados pessoais). */
export const checkWarranty = async (serial: string, brand?: string): Promise<WarrantyCheck[]> =>
  ((must(await supabase.rpc('check_warranty', { p_serial: serial, p_brand: brand ?? null })) as any[]) ?? []).map((r) => ({
    brand: r.brand, model: r.model, state: r.state, warrantyEnd: r.warranty_end ?? undefined,
  }));

/** Para a OS: garantia aprovada deste nº de série (só equipe enxerga a tabela). */
export const findApprovedBySerial = async (serial: string): Promise<ProductRegistration | null> => {
  const norm = normalizeSerial(serial);
  if (norm.length < 3) return null;
  const rows = must(await supabase.from('product_registrations').select('*').eq('serial_norm', norm).eq('status', 'approved')) ?? [];
  return rows[0] ? registrationFromRow(rows[0]) : null;
};

export const setBrandWarrantyMonths = async (brandId: string, months: number) =>
  must(await supabase.from('brands').update({ warranty_months: months }).eq('id', brandId));

export type { RegistrationStatus };

/** Dados de contato já guardados no perfil do cliente (para pré-preencher o formulário). */
export const fetchMyContact = async (userId: string): Promise<{ name?: string; phone?: string; document?: string }> => {
  const row: any = must(await supabase.from('profiles').select('full_name, phone, document').eq('id', userId).maybeSingle());
  return { name: row?.full_name ?? undefined, phone: row?.phone ?? undefined, document: row?.document ?? undefined };
};
