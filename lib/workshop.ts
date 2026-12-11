/**
 * Bancada do técnico, histórico e extrato de estoque.
 * Parte pura (mapeadores e regras) no topo; acesso ao banco logo abaixo.
 */
import { supabase } from './supabase';
import { fetchAll } from './fetchAll';
import {
  REPAIR_PHASES,
  type OrderEvent, type RepairStep, type RepairTemplate, type RepairTemplateStep, type StockMovement,
} from '../types';

// ---------- Mapeadores ----------
export const stepFromRow = (r: any): RepairStep => ({
  id: r.id,
  orderId: r.order_id,
  position: r.position,
  phase: r.phase,
  title: r.title,
  hint: r.hint ?? undefined,
  required: r.required !== false,
  visibleToClient: r.visible_to_client !== false,
  done: !!r.done,
  doneAt: r.done_at ?? undefined,
  doneByName: r.done_by_name ?? undefined,
  note: r.note ?? undefined,
});

export const templateFromRow = (r: any): RepairTemplate => ({
  id: r.id,
  name: r.name,
  description: r.description ?? undefined,
  steps: Array.isArray(r.steps) ? r.steps : [],
});

export const eventFromRow = (r: any): OrderEvent => ({
  id: r.id,
  orderType: r.order_type,
  orderId: r.order_id,
  kind: r.kind,
  summary: r.summary,
  data: r.data ?? undefined,
  actorName: r.actor_name ?? undefined,
  createdAt: r.created_at,
});

export const movementFromRow = (r: any): StockMovement => ({
  id: r.id,
  partId: r.part_id,
  delta: r.delta,
  balanceAfter: r.balance_after,
  reason: r.reason,
  refId: r.ref_id ?? undefined,
  note: r.note ?? undefined,
  actorName: r.actor_name ?? undefined,
  createdAt: r.created_at,
});

// ---------- Regras ----------
export interface Progress {
  done: number;
  total: number;
  percent: number;
  requiredPending: number;
  /** Pode marcar a OS como Pronta: todas as etapas obrigatórias concluídas. */
  canFinish: boolean;
}

export const stepsProgress = (steps: RepairStep[]): Progress => {
  const total = steps.length;
  const done = steps.filter((s) => s.done).length;
  const requiredPending = steps.filter((s) => s.required && !s.done).length;
  return {
    done,
    total,
    percent: total === 0 ? 0 : Math.round((done / total) * 100),
    requiredPending,
    canFinish: total > 0 && requiredPending === 0,
  };
};

const phaseRank = (p: string) => {
  const i = (REPAIR_PHASES as readonly string[]).indexOf(p);
  return i < 0 ? REPAIR_PHASES.length : i;
};

/** Agrupa por fase mantendo a ordem natural do conserto e a posição dentro da fase. */
export const groupByPhase = (steps: RepairStep[]): { phase: string; steps: RepairStep[] }[] => {
  const groups = new Map<string, RepairStep[]>();
  [...steps].sort((a, b) => a.position - b.position).forEach((s) => {
    groups.set(s.phase, [...(groups.get(s.phase) ?? []), s]);
  });
  return [...groups.entries()]
    .map(([phase, list]) => ({ phase, steps: list }))
    .sort((a, b) => phaseRank(a.phase) - phaseRank(b.phase));
};

/** Editor de roteiro em texto: uma etapa por linha — `Fase | Título | dica (opcional)`; `?` no fim = opcional. */
export const parseTemplateText = (text: string): RepairTemplateStep[] =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [phaseRaw, titleRaw, hintRaw] = line.split('|').map((x) => x.trim());
      const hasPhase = titleRaw !== undefined;
      let title = hasPhase ? titleRaw : phaseRaw;
      const optional = title.endsWith('?');
      if (optional) title = title.slice(0, -1).trim();
      const phase = hasPhase && phaseRaw ? phaseRaw : 'Reparo';
      return { phase, title, ...(hintRaw ? { hint: hintRaw } : {}), required: !optional };
    })
    .filter((s) => s.title);

export const templateToText = (steps: RepairTemplateStep[]): string =>
  steps
    .map((s) => `${s.phase} | ${s.title}${s.required === false ? '?' : ''}${s.hint ? ` | ${s.hint}` : ''}`)
    .join('\n');

// ---------- Banco ----------
const must = <T>(res: { data: T; error: { message: string } | null }): T => {
  if (res.error) throw new Error(res.error.message);
  return res.data;
};

export const fetchEvents = async (orderType: 'service' | 'purchase', orderId: string): Promise<OrderEvent[]> => {
  const rows = must(
    await supabase.from('order_events').select('*').eq('order_type', orderType).eq('order_id', orderId).order('created_at', { ascending: false }),
  );
  return (rows ?? []).map(eventFromRow);
};

/** Etapas das OS informadas (ou de todas). Paginado: várias OS x ~18 etapas passam fácil de 1.000 linhas. */
export const fetchSteps = async (orderIds?: string[]): Promise<RepairStep[]> => {
  if (orderIds && orderIds.length === 0) return [];
  const rows = await fetchAll((from, to) => {
    const q = supabase.from('repair_steps').select('*');
    return (orderIds ? q.in('order_id', orderIds) : q).order('order_id').order('position').order('id').range(from, to);
  });
  return rows.map(stepFromRow);
};

export const setStepDone = async (stepId: string, done: boolean) =>
  must(await supabase.from('repair_steps').update({ done }).eq('id', stepId));

export const updateStep = async (stepId: string, patch: Partial<Pick<RepairStep, 'note' | 'required' | 'visibleToClient' | 'title' | 'hint'>>) =>
  must(
    await supabase.from('repair_steps').update({
      ...(patch.note !== undefined && { note: patch.note || null }),
      ...(patch.required !== undefined && { required: patch.required }),
      ...(patch.visibleToClient !== undefined && { visible_to_client: patch.visibleToClient }),
      ...(patch.title !== undefined && { title: patch.title }),
      ...(patch.hint !== undefined && { hint: patch.hint || null }),
    }).eq('id', stepId),
  );

export const addStep = async (orderId: string, phase: string, title: string, position: number) =>
  must(await supabase.from('repair_steps').insert({ order_id: orderId, phase, title, position, required: true }));

export const deleteStep = async (stepId: string) => must(await supabase.from('repair_steps').delete().eq('id', stepId));

export const applyTemplate = async (orderId: string, templateId: string, replace = false): Promise<number> =>
  must(await supabase.rpc('apply_repair_template', { p_order_id: orderId, p_template_id: templateId, p_replace: replace }));

export const fetchTemplates = async (): Promise<RepairTemplate[]> => {
  const rows = must(await supabase.from('repair_templates').select('*').order('name', { ascending: true }));
  return (rows ?? []).map(templateFromRow);
};

export const saveTemplate = async (t: { id?: string; name: string; description?: string; steps: RepairTemplateStep[] }) => {
  const row = { name: t.name, description: t.description || null, steps: t.steps, updated_at: new Date().toISOString() };
  return must(t.id ? await supabase.from('repair_templates').update(row).eq('id', t.id) : await supabase.from('repair_templates').insert(row));
};

export const deleteTemplate = async (id: string) => must(await supabase.from('repair_templates').delete().eq('id', id));

export const addNote = async (orderType: 'service' | 'purchase', orderId: string, text: string) =>
  must(await supabase.rpc('add_order_note', { p_order_type: orderType, p_order_id: orderId, p_kind: 'note', p_summary: text }));

/** `status` = situação da OS que o aviso cobre: é o que tira a OS da fila de "Avisos pendentes". */
export const logNotification = async (orderId: string, channel: string, preview: string, status?: string) =>
  must(
    await supabase.rpc('add_order_note', {
      p_order_type: 'service', p_order_id: orderId, p_kind: 'notified',
      p_summary: `Mensagem enviada ao cliente (${channel})`, p_data: { channel, preview: preview.slice(0, 300), ...(status ? { status } : {}) },
    }),
  );

export const fetchMovements = async (partId: string): Promise<StockMovement[]> => {
  const rows = must(await supabase.from('stock_movements').select('*').eq('part_id', partId).order('created_at', { ascending: false }));
  return (rows ?? []).map(movementFromRow);
};

export const applyStockCount = async (counts: { partId: string; counted: number }[], note?: string): Promise<number> =>
  must(
    await supabase.rpc('apply_stock_count', {
      p_counts: counts.map((c) => ({ part_id: c.partId, counted: c.counted })),
      p_note: note ?? null,
    }),
  );
