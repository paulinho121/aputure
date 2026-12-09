/**
 * Equipe e tempo de trabalho. Parte pura (formatação e soma de horas) no topo;
 * acesso ao banco abaixo. As horas são gravadas só por funções do banco
 * (start_work / stop_work): ninguém edita tempo pelo navegador.
 */
import { supabase } from './supabase';
import type { Role, TeamMember, WorkSession } from '../types';

/** Teto por sessão: cronômetro esquecido ligado não vira "3 dias de trabalho" (igual ao banco). */
export const MAX_SESSION_SECONDS = 12 * 3600;

export const sessionFromRow = (r: any): WorkSession => ({
  id: r.id,
  orderId: r.order_id,
  userId: r.user_id,
  userName: r.user_name,
  startedAt: r.started_at,
  endedAt: r.ended_at ?? undefined,
});

export const memberFromRow = (r: any): TeamMember => ({
  id: r.id,
  email: r.email ?? '',
  name: r.full_name ?? undefined,
  role: r.is_master ? 'admin' : (r.role ?? 'tecnico'),
});

/** Segundos de uma sessão; se ainda aberta, conta até agora (no máximo 12 h). */
export const sessionSeconds = (s: WorkSession, now: number = Date.now()): number => {
  const start = new Date(s.startedAt).getTime();
  const end = s.endedAt ? new Date(s.endedAt).getTime() : Math.min(now, start + MAX_SESSION_SECONDS * 1000);
  return Math.max(0, Math.floor((end - start) / 1000));
};

export const totalSeconds = (sessions: WorkSession[], now?: number) =>
  sessions.reduce((sum, s) => sum + sessionSeconds(s, now), 0);

/** Tempo por pessoa, do maior para o menor. */
export const secondsByUser = (sessions: WorkSession[], now?: number) => {
  const map = new Map<string, { userId: string; userName: string; seconds: number }>();
  for (const s of sessions) {
    const cur = map.get(s.userId) ?? { userId: s.userId, userName: s.userName, seconds: 0 };
    cur.seconds += sessionSeconds(s, now);
    map.set(s.userId, cur);
  }
  return [...map.values()].sort((a, b) => b.seconds - a.seconds);
};

/** "1 h 05 min", "12 min", "40 s". Com `clock`, vira "01:05:09" (cronômetro). */
export const formatDuration = (seconds: number, clock = false): string => {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (clock) return [h, m, sec].map((n) => String(n).padStart(2, '0')).join(':');
  if (h > 0) return `${h} h ${String(m).padStart(2, '0')} min`;
  if (m > 0) return `${m} min`;
  return `${sec} s`;
};

// ---------- Banco ----------
const must = <T,>(res: { data: T; error: { message: string } | null }): T => {
  if (res.error) throw new Error(res.error.message);
  return res.data;
};

export const fetchWorkSessions = async (orderId: string): Promise<WorkSession[]> =>
  (must(await supabase.from('work_sessions').select('*').eq('order_id', orderId).order('started_at', { ascending: true })) ?? []).map(sessionFromRow);

/** Cronômetros abertos agora (um por pessoa): mostra quem está mexendo em qual OS. */
export const fetchOpenWork = async (): Promise<WorkSession[]> =>
  (must(await supabase.from('work_sessions').select('*').is('ended_at', null)) ?? []).map(sessionFromRow);

export const startWork = async (orderId: string): Promise<void> => {
  must(await supabase.rpc('start_work', { p_order_id: orderId }));
};

export const stopWork = async (): Promise<number> => must(await supabase.rpc('stop_work')) ?? 0;

export interface WorkSummary {
  byUser: { userId: string; userName: string; seconds: number; orders: number }[];
  byOrder: { orderId: string; seconds: number }[];
}

export const workSummary = async (from: Date, to: Date): Promise<WorkSummary> => {
  const data: any = must(await supabase.rpc('work_summary', { p_from: from.toISOString(), p_to: to.toISOString() }));
  return {
    byUser: (data?.by_user ?? []).map((u: any) => ({ userId: u.user_id, userName: u.user_name, seconds: u.seconds, orders: u.orders })),
    byOrder: (data?.by_order ?? []).map((o: any) => ({ orderId: o.order_id, seconds: o.seconds })),
  };
};

export const fetchTeam = async (): Promise<TeamMember[]> =>
  (must(await supabase.from('profiles').select('id, email, full_name, role, is_master').neq('role', 'cliente').order('email', { ascending: true })) ?? []).map(memberFromRow);

/** Promove para a equipe uma conta que já existe (a pessoa criou no site ou foi criada no Supabase). */
export const addStaffMember = async (email: string, role: Exclude<Role, 'cliente'>): Promise<void> => {
  must(await supabase.rpc('add_staff_member', { p_email: email.trim(), p_role: role }));
};

export const setUserRole = async (userId: string, role: Role, name?: string): Promise<void> => {
  must(await supabase.rpc('set_user_role', { p_user_id: userId, p_role: role, p_name: name ?? null }));
};
