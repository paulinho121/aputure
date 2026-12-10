/** Busca no banco os dados extras dos relatórios (extrato de estoque e histórico de status). */
import { supabase } from './supabase';
import { fetchAll } from './fetchAll';
import { eventFromRow, movementFromRow } from './workshop';
import type { OrderEvent, StockMovement } from '../types';

const DAY = 86_400_000;

/** Extrato de estoque desde a data (com folga de 120 dias para achar peças paradas). */
export const fetchMovementsSince = async (from: Date, now: Date = new Date()): Promise<StockMovement[]> => {
  const since = new Date(Math.min(from.getTime(), now.getTime() - 120 * DAY)).toISOString();
  return (await fetchAll((a, b) =>
    supabase.from('stock_movements').select('*').gte('created_at', since).order('created_at', { ascending: false }).order('id').range(a, b),
  )).map(movementFromRow);
};

/** Mudanças de status das OS desde a data: base do prazo de conclusão. */
export const fetchStatusEventsSince = async (from: Date): Promise<OrderEvent[]> =>
  (await fetchAll((a, b) =>
    supabase.from('order_events').select('*').eq('order_type', 'service').eq('kind', 'status')
      .gte('created_at', from.toISOString()).order('created_at', { ascending: false }).order('id').range(a, b),
  )).map(eventFromRow);
