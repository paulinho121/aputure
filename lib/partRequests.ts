/** Pedidos de peças de garantia (à Aputure): regras e acesso ao banco. */
import { supabase } from './supabase';
import { fetchAll } from './fetchAll';
import type { PartRequest, PartRequestItem, PartRequestStatus } from '../types';

export const REQUEST_STATUSES: PartRequestStatus[] = ['requested', 'approved', 'shipped', 'received', 'cancelled'];

export const REQUEST_LABEL: Record<PartRequestStatus, string> = {
  requested: 'Solicitado',
  approved: 'Aprovado',
  shipped: 'Enviado',
  received: 'Recebido',
  cancelled: 'Cancelado',
};

export const REQUEST_TONE = { requested: 'warning', approved: 'info', shipped: 'brand', received: 'success', cancelled: 'neutral' } as const;

/** Pedido ainda em aberto (não chegou nem foi cancelado). */
export const isOpenRequest = (r: Pick<PartRequest, 'status'>) => r.status !== 'received' && r.status !== 'cancelled';

const DAY = 86_400_000;
const dayStart = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

/** Dias desde a solicitação (até o recebimento, se já chegou). */
export const waitingDays = (r: Pick<PartRequest, 'requestedAt' | 'receivedAt' | 'status'>, now: Date = new Date()): number => {
  const end = r.receivedAt ? dayStart(r.receivedAt) : new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.max(0, Math.round((end - dayStart(r.requestedAt)) / DAY));
};

/** Atrasado: ainda em aberto e a previsão de chegada já passou. */
export const isLate = (r: Pick<PartRequest, 'status' | 'eta'>, todayISO: string): boolean =>
  isOpenRequest(r) && !!r.eta && r.eta < todayISO;

/** Quando todos os pedidos da OS foram resolvidos (recebidos ou cancelados) e há ao menos um recebido. */
export const allResolved = (orderRequests: Pick<PartRequest, 'status'>[]): boolean =>
  orderRequests.length > 0 && orderRequests.every((r) => !isOpenRequest(r)) && orderRequests.some((r) => r.status === 'received');

export const itemsText = (items: PartRequestItem[]) => items.map((i) => `${i.qty}× ${i.name}`).join(', ');

export const requestFromRow = (r: any): PartRequest => ({
  id: r.id,
  orderId: r.order_id,
  portalRef: r.portal_ref ?? undefined,
  status: r.status,
  items: Array.isArray(r.items) ? r.items : [],
  trackingCode: r.tracking_code ?? undefined,
  carrier: r.carrier ?? undefined,
  eta: r.eta ?? undefined,
  notes: r.notes ?? undefined,
  requestedAt: r.requested_at,
  approvedAt: r.approved_at ?? undefined,
  shippedAt: r.shipped_at ?? undefined,
  receivedAt: r.received_at ?? undefined,
  createdByName: r.created_by_name ?? undefined,
});

const must = <T,>(res: { data: T; error: { message: string } | null }): T => {
  if (res.error) throw new Error(res.error.message);
  return res.data;
};

export const fetchPartRequests = async (): Promise<PartRequest[]> =>
  (await fetchAll((from, to) => supabase.from('warranty_part_requests').select('*').order('requested_at', { ascending: false }).order('id').range(from, to)))
    .map(requestFromRow);

export const createPartRequest = async (orderId: string, items: PartRequestItem[], portalRef?: string, notes?: string): Promise<string> =>
  must(await supabase.rpc('create_part_request', {
    p_order_id: orderId,
    p_items: items.map((i) => ({ code: i.code || null, name: i.name.trim(), qty: i.qty })),
    p_portal_ref: portalRef?.trim() || null,
    p_notes: notes?.trim() || null,
  })) as string;

export interface PartRequestPatch {
  status: PartRequestStatus;
  portalRef?: string;
  trackingCode?: string;
  carrier?: string;
  eta?: string;
  notes?: string;
}

export const updatePartRequest = async (id: string, p: PartRequestPatch): Promise<void> => {
  must(await supabase.rpc('update_part_request', {
    p_id: id,
    p_status: p.status,
    p_portal_ref: p.portalRef || null,
    p_tracking: p.trackingCode || null,
    p_carrier: p.carrier || null,
    p_eta: p.eta || null,
    p_notes: p.notes || null,
  }));
};
