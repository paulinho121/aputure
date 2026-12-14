/**
 * Inventário no celular: confere o saldo e fotografa o produto, peça por peça.
 * A contagem digitada fica num rascunho no próprio aparelho (não se perde se a tela recarregar)
 * e só vira ajuste de saldo quando a pessoa aplica no fim.
 */
import { isRealPhoto } from './partPhotos';
import { matchesLocation } from './stockLocations';
import type { Part } from '../types';

export type TakeFilter = 'all' | 'nophoto' | 'pending' | 'counted' | 'diff';
export type Counts = Record<string, number>;

export const TAKE_FILTER_LABEL: Record<TakeFilter, string> = {
  all: 'Todas', nophoto: 'Sem foto', pending: 'Não contadas', counted: 'Contadas', diff: 'Com diferença',
};

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export const matchesQuery = (p: Part, q: string): boolean => {
  const needle = norm(q.trim());
  if (!needle) return true;
  return [p.name, p.code, p.skuManufacturer, p.location, p.manufacturer].some((v) => v && norm(String(v)).includes(needle));
};

/** "" → ainda não contada; só aceita inteiros ≥ 0. */
export const parseCount = (raw: string): number | undefined => {
  const t = raw.trim();
  if (!/^\d{1,7}$/.test(t)) return undefined;
  return Number(t);
};

export const isDiff = (p: Part, counts: Counts): boolean => counts[p.id] !== undefined && counts[p.id] !== Number(p.quantity);

export const takeList = (
  parts: Part[], counts: Counts, opts: { q: string; filter: TakeFilter; location: string },
): Part[] =>
  parts.filter((p) => {
    if (!matchesLocation(p, opts.location)) return false;
    if (!matchesQuery(p, opts.q)) return false;
    switch (opts.filter) {
      case 'nophoto': return !isRealPhoto(p.imageUrl);
      case 'pending': return counts[p.id] === undefined;
      case 'counted': return counts[p.id] !== undefined;
      case 'diff': return isDiff(p, counts);
      default: return true;
    }
  });

export interface Divergence { part: Part; counted: number; delta: number }

export const divergences = (parts: Part[], counts: Counts): Divergence[] =>
  parts.filter((p) => isDiff(p, counts)).map((part) => ({ part, counted: counts[part.id], delta: counts[part.id] - Number(part.quantity) }));

export const takeProgress = (parts: Part[], counts: Counts) => ({
  total: parts.length,
  counted: parts.filter((p) => counts[p.id] !== undefined).length,
  withPhoto: parts.filter((p) => isRealPhoto(p.imageUrl)).length,
  diffs: parts.filter((p) => isDiff(p, counts)).length,
});

/** Locais distintos (prateleiras) para filtrar a conferência por prateleira. */
export const locationsOf = (parts: Part[]): string[] =>
  [...new Set(parts.map((p) => (p.location || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));

// ---------- Rascunho no aparelho ----------
const KEY = 'mci-stocktake-v1';
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const loadDraft = (store: Store | undefined = typeof localStorage === 'undefined' ? undefined : localStorage): Counts => {
  try {
    const raw = JSON.parse(store?.getItem(KEY) ?? '{}');
    return Object.fromEntries(Object.entries(raw).filter(([, v]) => Number.isInteger(v) && (v as number) >= 0)) as Counts;
  } catch { return {}; }
};

export const saveDraft = (counts: Counts, store: Store | undefined = typeof localStorage === 'undefined' ? undefined : localStorage) => {
  try {
    if (Object.keys(counts).length === 0) store?.removeItem(KEY);
    else store?.setItem(KEY, JSON.stringify(counts));
  } catch { /* sem espaço/privado: segue sem rascunho */ }
};
