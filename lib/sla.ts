/**
 * Prazos (SLA) por situação da OS: quantos dias ela pode ficar em cada situação antes de ser considerada atrasada.
 * O administrador ajusta os prazos; sem ajuste vale o padrão abaixo. "Quase vencendo" = passou de 75% do prazo.
 */
import { supabase } from './supabase';
import { OrderStatus } from '../types';

/** Prazo padrão, em dias corridos, por situação (Entregue não tem prazo). */
export const DEFAULT_SLA_DAYS: Partial<Record<OrderStatus, number>> = {
  [OrderStatus.PENDING]: 1,
  [OrderStatus.DIAGNOSING]: 3,
  [OrderStatus.WAITING_APPROVAL]: 5,
  [OrderStatus.WAITING_PARTS]: 15,
  [OrderStatus.WAITING_MAINTENANCE]: 7,
  [OrderStatus.IN_REPAIR]: 7,
  [OrderStatus.COMPLETED]: 5,
  [OrderStatus.RETURN]: 5,
};

/** Situações que têm prazo, na ordem do fluxo. */
export const SLA_STATUSES = Object.keys(DEFAULT_SLA_DAYS) as OrderStatus[];

/** Ajustes salvos: número = prazo próprio; null = sem prazo nessa situação; ausente = padrão. */
export type SlaRules = Partial<Record<OrderStatus, number | null>>;

export type SlaLevel = 'ok' | 'warn' | 'late';
export interface SlaInfo {
  level: SlaLevel;
  /** Desde quando está nesta situação. */
  since: string;
  limitDays: number;
  /** Dias inteiros na situação. */
  elapsedDays: number;
  /** Dias inteiros além do prazo (0 se ainda não passou ou venceu hoje). */
  overdueDays: number;
  /** Texto curto para o selo ("Atrasada há 3 dias", "Vence em 2 dias"); vazio se está tudo bem. */
  label: string;
}

const MS_DAY = 86_400_000;
const WARN_AT = 0.75;
const plural = (n: number) => `${n} ${n === 1 ? 'dia' : 'dias'}`;

export const limitFor = (status: OrderStatus, rules: SlaRules = {}): number | null =>
  status in rules ? rules[status] ?? null : DEFAULT_SLA_DAYS[status] ?? null;

export const slaInfo = (status: OrderStatus, since: string | undefined, rules: SlaRules = {}, now = Date.now()): SlaInfo | null => {
  const limit = limitFor(status, rules);
  const t = since ? new Date(since).getTime() : NaN;
  if (limit == null || Number.isNaN(t)) return null;
  const elapsed = Math.max(0, now - t);
  const limitMs = limit * MS_DAY;
  const elapsedDays = Math.floor(elapsed / MS_DAY);
  if (elapsed >= limitMs) {
    const overdueDays = Math.floor((elapsed - limitMs) / MS_DAY);
    return { level: 'late', since: since!, limitDays: limit, elapsedDays, overdueDays, label: overdueDays === 0 ? 'Prazo venceu hoje' : `Atrasada há ${plural(overdueDays)}` };
  }
  if (elapsed >= limitMs * WARN_AT) {
    const left = Math.ceil((limitMs - elapsed) / MS_DAY);
    return { level: 'warn', since: since!, limitDays: limit, elapsedDays, overdueDays: 0, label: left <= 1 ? 'Vence hoje' : `Vence em ${plural(left)}` };
  }
  return { level: 'ok', since: since!, limitDays: limit, elapsedDays, overdueDays: 0, label: '' };
};

export const fetchStatusSince = async (): Promise<Record<string, { status: string; since: string }>> => {
  const { data, error } = await supabase.rpc('order_status_since');
  if (error) throw new Error(error.message);
  return Object.fromEntries(((data ?? []) as any[]).map((r) => [r.order_id, { status: r.status, since: r.since }]));
};

export const fetchSlaRules = async (): Promise<SlaRules> => {
  const { data, error } = await supabase.from('sla_rules').select('status, limit_days');
  if (error) throw new Error(error.message);
  return Object.fromEntries(((data ?? []) as any[]).map((r) => [r.status, r.limit_days ?? null]));
};

/** `days` nulo = sem prazo nessa situação. */
export const saveSlaRule = async (status: OrderStatus, days: number | null) => {
  if (days != null && (!Number.isInteger(days) || days < 1 || days > 90)) throw new Error('O prazo precisa ser de 1 a 90 dias.');
  const { error } = await supabase.rpc('save_sla_rule', { p_status: status, p_days: days });
  if (error) throw new Error(error.message);
};

export const resetSlaRule = async (status: OrderStatus) => {
  const { error } = await supabase.rpc('reset_sla_rule', { p_status: status });
  if (error) throw new Error(error.message);
};
