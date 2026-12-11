import { supabase } from './supabase';
import { NOTIFY_STATUSES, validateTemplate } from './notifications';
import { logNotification } from './workshop';
import { OrderStatus } from '../types';

/** Uma OS que está numa situação em que o cliente espera ser avisado. */
export interface Notice {
  orderId: string;
  status: OrderStatus;
  /** Desde quando está nesta situação. */
  since: string;
  /** Já houve aviso desta situação (depois da última mudança)? */
  notified: boolean;
  lastNoticeAt?: string;
  lastNoticeChannel?: string;
  lastNoticeBy?: string;
}

export const noticeFromRow = (r: any): Notice => ({
  orderId: r.order_id, status: r.status as OrderStatus, since: r.since, notified: !!r.notified,
  lastNoticeAt: r.last_notice_at ?? undefined, lastNoticeChannel: r.last_notice_channel ?? undefined, lastNoticeBy: r.last_notice_by ?? undefined,
});

export const fetchNotices = async (): Promise<Notice[]> => {
  const { data, error } = await supabase.rpc('pending_customer_notices', { p_statuses: NOTIFY_STATUSES });
  if (error) throw new Error(error.message);
  return ((data ?? []) as any[]).map(noticeFromRow);
};

/** "Já avisei por outro meio" (telefone, pessoalmente...): tira da fila e fica no histórico da OS. */
export const markNoticeDone = (orderId: string, status: OrderStatus) =>
  logNotification(orderId, 'outro meio', 'Aviso dado por outro meio (telefone, pessoalmente...).', status);

export type TemplateMap = Partial<Record<OrderStatus, string>>;

export const fetchTemplates = async (): Promise<TemplateMap> => {
  const { data, error } = await supabase.from('message_templates').select('status, body');
  if (error) throw new Error(error.message);
  return Object.fromEntries(((data ?? []) as { status: string; body: string }[]).map((r) => [r.status, r.body]));
};

export const saveTemplate = async (status: OrderStatus, body: string) => {
  const invalid = validateTemplate(body);
  if (invalid) throw new Error(invalid);
  const { error } = await supabase.rpc('save_message_template', { p_status: status, p_body: body.trim() });
  if (error) throw new Error(error.message);
};

export const resetTemplate = async (status: OrderStatus) => {
  const { error } = await supabase.rpc('reset_message_template', { p_status: status });
  if (error) throw new Error(error.message);
};

/** "há 3 dias", "há 2 h", "agora há pouco". */
export const sinceLabel = (iso: string, now = Date.now()): string => {
  const min = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
  if (min < 5) return 'agora há pouco';
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'há 1 dia' : `há ${d} dias`;
};
