/**
 * Painel de acompanhamento da TV (fila da oficina + o que cada técnico está fazendo).
 * Parte pura (mapeamento, agrupamento, tempos) no topo; acesso ao banco abaixo.
 *
 * Privacidade: a TV é pública (protegida só por uma chave no link), então o banco entrega
 * apenas nº da OS, modelo, situação e dias na oficina; do técnico, só o primeiro nome,
 * a OS em andamento e a etapa do roteiro visível ao cliente. Nada de cliente, série ou valores.
 */
import { supabase } from './supabase';
import { formatDuration } from './team';

export interface TvQueueItem {
  id: string;
  model: string;
  status: string;
  entryDate: string;
  /** Quando o orçamento foi aprovado (ordena a coluna de manutenção). */
  approvedAt?: string;
  warranty: boolean;
  /** Técnico (primeiro nome) com o cronômetro ligado nesta OS agora. */
  workedBy?: string;
}

export interface TvMember {
  name: string;
  orderId?: string;
  model?: string;
  startedAt?: string;
  stepPhase?: string;
  stepTitle?: string;
  stepsDone: number;
  stepsTotal: number;
}

export interface TvBoard {
  generatedAt: string;
  queue: TvQueueItem[];
  team: TvMember[];
}

export interface TvSettings {
  enabled: boolean;
  token: string;
}

// ---------- Mapeamento ----------
export const boardFromJson = (j: any): TvBoard => ({
  generatedAt: j?.generated_at ?? new Date().toISOString(),
  queue: (Array.isArray(j?.queue) ? j.queue : []).map((q: any): TvQueueItem => ({
    id: String(q.id),
    model: String(q.model ?? ''),
    status: String(q.status ?? ''),
    entryDate: q.entry_date,
    approvedAt: q.approved_at ?? undefined,
    warranty: !!q.warranty,
  })),
  team: (Array.isArray(j?.team) ? j.team : []).map((t: any): TvMember => ({
    name: String(t.name ?? 'Técnico'),
    orderId: t.order_id ?? undefined,
    model: t.model ?? undefined,
    startedAt: t.started_at ?? undefined,
    stepPhase: t.step_phase ?? undefined,
    stepTitle: t.step_title ?? undefined,
    stepsDone: Number(t.steps_done) || 0,
    stepsTotal: Number(t.steps_total) || 0,
  })),
});

// ---------- Colunas da fila ----------
export type TvTone = 'slate' | 'amber' | 'orange' | 'sky' | 'brand' | 'green';

export interface TvColumnDef {
  id: string;
  title: string;
  statuses: string[];
  tone: TvTone;
}

export const TV_COLUMNS: TvColumnDef[] = [
  { id: 'analysis', title: 'Na fila / em análise', statuses: ['Recebido', 'Em Análise'], tone: 'slate' },
  { id: 'approval', title: 'Aguardando aprovação', statuses: ['Aguardando Aprovação'], tone: 'amber' },
  { id: 'parts', title: 'Aguardando peça', statuses: ['Aguardando Peça'], tone: 'orange' },
  { id: 'queue', title: 'Aguardando manutenção', statuses: ['Aguardando Manutenção'], tone: 'sky' },
  { id: 'repair', title: 'Em reparo', statuses: ['Em Reparo'], tone: 'brand' },
  { id: 'ready', title: 'Prontos para retirada', statuses: ['Pronto'], tone: 'green' },
];

export interface TvColumn extends TvColumnDef {
  items: TvQueueItem[];
}

/** Situações em que uma OS com técnico trabalhando agora conta como "em reparo" (antes do pronto/aprovação/peça). */
const WORKABLE = ['Recebido', 'Em Análise', 'Aguardando Manutenção', 'Em Reparo'];

/**
 * Distribui a fila nas colunas; dentro de cada uma, o mais antigo primeiro (fila justa).
 * Na coluna da manutenção a ordem é a de APROVAÇÃO: o 1º da lista é o próximo a ser consertado.
 *
 * Realidade da oficina: o técnico liga o cronômetro na OS e nem sempre muda o status dela. Por isso, a OS
 * em que alguém está trabalhando AGORA (`team`) aparece em "Em reparo", com o nome do técnico.
 */
export const groupQueue = (queue: TvQueueItem[], team: TvMember[] = []): TvColumn[] => {
  const working = new Map<string, string>();
  for (const m of team) if (m.orderId) working.set(m.orderId, m.name);
  const effective = queue.map((q): TvQueueItem => {
    const who = working.get(q.id);
    return who && WORKABLE.includes(q.status) ? { ...q, status: 'Em Reparo', workedBy: who } : q;
  });
  return TV_COLUMNS.map((c) => {
    const when = (q: TvQueueItem) => new Date(c.id === 'queue' ? q.approvedAt ?? q.entryDate : q.entryDate).getTime();
    return {
      ...c,
      items: effective.filter((q) => c.statuses.includes(q.status)).sort((a, b) => when(a) - when(b) || a.id.localeCompare(b.id)),
    };
  });
};

/** Dias inteiros desde a entrada (0 = hoje). */
export const daysInShop = (entryDate: string, now: number = Date.now()): number => {
  const t = new Date(entryDate).getTime();
  return Number.isNaN(t) ? 0 : Math.max(0, Math.floor((now - t) / 86_400_000));
};

export const daysLabel = (days: number): string => (days === 0 ? 'hoje' : days === 1 ? 'há 1 dia' : `há ${days} dias`);

/** Quanto tempo o técnico está na OS atual ("45 min", "1 h 05 min"). */
export const workingFor = (startedAt: string | undefined, now: number = Date.now()): string => {
  if (!startedAt) return '';
  const secs = Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000));
  return secs < 60 ? 'agora' : formatDuration(secs - (secs % 60));
};

/** Páginas de uma coluna que não cabe na tela: a TV alterna a cada tick. */
export const pageOf = <T,>(items: T[], pageSize: number, tick: number): { rows: T[]; page: number; pages: number } => {
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const page = tick % pages;
  return { rows: items.slice(page * pageSize, page * pageSize + pageSize), page, pages };
};

// ---------- Banco ----------
/** `null` = painel desligado ou chave inválida. Lança erro só se a rede/servidor falhar. */
export const fetchTvBoard = async (token: string): Promise<TvBoard | null> => {
  const { data, error } = await supabase.rpc('tv_board_data', { p_token: token });
  if (error) throw new Error(error.message);
  return data ? boardFromJson(data) : null;
};

const settingsFrom = (j: any): TvSettings => ({ enabled: !!j?.enabled, token: String(j?.token ?? '') });

export const fetchTvSettings = async (): Promise<TvSettings> => {
  const { data, error } = await supabase.rpc('tv_settings');
  if (error) throw new Error(error.message);
  return settingsFrom(data);
};

export const setTvEnabled = async (enabled: boolean): Promise<TvSettings> => {
  const { data, error } = await supabase.rpc('tv_set_enabled', { p_enabled: enabled });
  if (error) throw new Error(error.message);
  return settingsFrom(data);
};

export const rotateTvToken = async (): Promise<TvSettings> => {
  const { data, error } = await supabase.rpc('tv_rotate_token');
  if (error) throw new Error(error.message);
  return settingsFrom(data);
};

/** Endereço que a TV abre (o app usa HashRouter, então a rota vai depois do #). */
export const tvLink = (token: string, base: { origin: string; pathname: string } = window.location): string =>
  `${base.origin}${base.pathname}#/tv/${token}`;
