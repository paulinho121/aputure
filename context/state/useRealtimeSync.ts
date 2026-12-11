import { useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';

/** off = desligado · connecting = conectando · live = ao vivo · reconnecting = caiu, tentando de novo (a verificação periódica cobre). */
export type LiveStatus = 'off' | 'connecting' | 'live' | 'reconnecting';

export interface RealtimeHandlers {
  /** OS criada/alterada por outra pessoa (ou excluída: deleted = true). */
  onOrder: (id: string, deleted: boolean) => void;
  onPurchaseOrder: (id: string, deleted: boolean) => void;
  /** Mudou o estoque ou o cadastro de peças. */
  onParts: () => void;
  /** Voltou a conectar depois de uma queda: recarregar para recuperar o que passou. */
  onReconnect: () => void;
}

const ORDER_DEBOUNCE_MS = 300;
const PARTS_DEBOUNCE_MS = 1500;

/**
 * Atualização ao vivo (Supabase Realtime): quando outra pessoa mexe numa OS, ordem de compra ou peça, a tela
 * recarrega só aquilo, na hora. As regras de acesso (RLS) valem também aqui: cada pessoa só recebe o que já poderia ler.
 * Eventos em sequência são agrupados (um recarregamento por OS, não um por linha alterada).
 */
export function useRealtimeSync(opts: { orders: boolean; parts: boolean }, handlers: RealtimeHandlers): LiveStatus {
  const [status, setStatus] = useState<LiveStatus>('off');
  const h = useRef(handlers);
  h.current = handlers;
  const enabled = opts.orders || opts.parts;

  useEffect(() => {
    if (!enabled || typeof supabase.channel !== 'function') { setStatus('off'); return; }
    setStatus('connecting');

    const orderIds = new Map<string, boolean>(); // id -> excluída?
    const poIds = new Map<string, boolean>();
    let partsTimer: number | undefined;
    let orderTimer: number | undefined;
    let wasLive = false;
    let closed = false;

    const flush = () => {
      orderTimer = undefined;
      for (const [id, del] of orderIds) h.current.onOrder(id, del);
      for (const [id, del] of poIds) h.current.onPurchaseOrder(id, del);
      orderIds.clear(); poIds.clear();
    };
    const queue = (map: Map<string, boolean>, id: string | undefined, deleted: boolean) => {
      if (!id) return;
      map.set(id, deleted); // vale o último evento do grupo
      if (orderTimer === undefined) orderTimer = window.setTimeout(flush, ORDER_DEBOUNCE_MS);
    };
    const touchParts = () => {
      if (partsTimer !== undefined) return;
      partsTimer = window.setTimeout(() => { partsTimer = undefined; h.current.onParts(); }, PARTS_DEBOUNCE_MS);
    };

    let channel = supabase.channel('mci-live');
    const on = (table: string, cb: (p: any) => void) => {
      channel = channel.on('postgres_changes' as any, { event: '*', schema: 'public', table }, cb);
    };

    if (opts.orders) {
      on('service_orders', (p) => queue(orderIds, (p.new?.id ?? p.old?.id) as string, p.eventType === 'DELETE'));
      // Itens: o evento traz o id da OS (a exclusão não traz, mas a troca de itens sempre insere em seguida).
      on('service_order_items', (p) => { if (p.eventType !== 'DELETE') queue(orderIds, p.new?.service_order_id, false); });
      on('purchase_orders', (p) => queue(poIds, (p.new?.id ?? p.old?.id) as string, p.eventType === 'DELETE'));
      on('purchase_order_items', (p) => { if (p.eventType !== 'DELETE') queue(poIds, p.new?.purchase_order_id, false); });
    }
    if (opts.parts) on('parts', touchParts);

    channel.subscribe((s: string) => {
      if (closed) return;
      if (s === 'SUBSCRIBED') {
        setStatus('live');
        if (wasLive) h.current.onReconnect(); // voltou depois de cair: recupera o que passou
        wasLive = true;
      } else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT' || s === 'CLOSED') {
        setStatus('reconnecting');
      }
    });

    return () => {
      closed = true;
      window.clearTimeout(orderTimer); window.clearTimeout(partsTimer);
      void supabase.removeChannel(channel);
      setStatus('off');
    };
  }, [enabled, opts.orders, opts.parts]);

  return status;
}
