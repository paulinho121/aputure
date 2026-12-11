import { useCallback, useEffect, useRef, useState } from 'react';
import { photoPathsOf, removePhotoFiles } from '../../lib/photos';
import { supabase } from '../../lib/supabase';
import {
  groupItemsBy, isMissingNewPartColumns, itemsPayload, orderFromRow, orderToRow,
  partToLegacyRow, partToRow, purchaseOrderFromRow, purchaseOrderToRow,
} from '../../lib/mappers';
import { fetchAll } from '../../lib/fetchAll';
import { purchaseDeductsStock } from '../../lib/status';
import { reservationDocsFromJson } from '../../lib/stock';
import { isOrderLocked, LOCKED_MESSAGE } from '../../lib/orderLock';
import { toast } from '../../components/ui/Toast';
import { OrderStatus, type Part, type PurchaseOrder, type ServiceOrder, type ServiceOrderItem } from '../../types';
import { loadFailed } from './loadError';

const errText = (err: any) => err?.message || String(err);

/** Troca (ou insere no topo) um documento na lista, mantendo a ordem. */
const upsert = <T extends { id: string }>(list: T[], item: T): T[] =>
  list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [item, ...list];

export function useOrdersState({ parts, fetchParts }: { parts: Part[]; fetchParts: () => Promise<void> }) {
  const [orders, setOrders] = useState<ServiceOrder[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);

  // As funções abaixo são estáveis, mas precisam ver o estado mais recente.
  const ordersRef = useRef(orders);
  const purchaseRef = useRef(purchaseOrders);
  const partsRef = useRef(parts);
  useEffect(() => {
    ordersRef.current = orders;
    purchaseRef.current = purchaseOrders;
    partsRef.current = parts;
  });

  // ---------- Leitura ----------
  const fetchOrders = useCallback(async () => {
    try {
      const [rows, itemRows] = await Promise.all([
        fetchAll((f, t) => supabase.from('service_orders').select('*').order('created_at', { ascending: false }).order('id').range(f, t)),
        fetchAll((f, t) => supabase.from('service_order_items').select('*').order('id').range(f, t)),
      ]);
      const items = groupItemsBy(itemRows, 'service_order_id');
      setOrders(rows.map((o) => orderFromRow(o, items.get(o.id) ?? [])));
    } catch (err) {
      loadFailed('as ordens de serviço', err);
    }
  }, []);

  const fetchPurchaseOrders = useCallback(async () => {
    try {
      const [rows, itemRows] = await Promise.all([
        fetchAll((f, t) => supabase.from('purchase_orders').select('*').order('created_at', { ascending: false }).order('id').range(f, t)),
        fetchAll((f, t) => supabase.from('purchase_order_items').select('*').order('id').range(f, t)),
      ]);
      const items = groupItemsBy(itemRows, 'purchase_order_id');
      setPurchaseOrders(rows.map((o) => purchaseOrderFromRow(o, items.get(o.id) ?? [])));
    } catch (err) {
      loadFailed('as ordens de compra', err);
    }
  }, []);

  /** Almoxarife: só as reservas (peça e quantidade), sem cliente nem valores. */
  const fetchReservations = useCallback(async () => {
    try {
      const { data, error } = await supabase.rpc('stock_reservations');
      if (error) throw error;
      const r = reservationDocsFromJson(data);
      setOrders(r.orders);
      setPurchaseOrders(r.purchaseOrders);
    } catch (err) {
      loadFailed('as reservas do estoque', err);
    }
  }, []);

  /** Recarrega só um documento (em vez de baixar todos a cada alteração). */
  const refreshOrder = useCallback(async (id: string) => {
    const [{ data: row, error }, { data: itemRows, error: itemsError }] = await Promise.all([
      supabase.from('service_orders').select('*').eq('id', id).maybeSingle(),
      supabase.from('service_order_items').select('*').eq('service_order_id', id),
    ]);
    if (error || itemsError) throw error || itemsError;
    if (!row) return null;
    const next = orderFromRow(row, groupItemsBy(itemRows, 'service_order_id').get(id) ?? []);
    setOrders((prev) => upsert(prev, next));
    return next;
  }, []);

  const refreshPurchaseOrder = useCallback(async (id: string) => {
    const [{ data: row, error }, { data: itemRows, error: itemsError }] = await Promise.all([
      supabase.from('purchase_orders').select('*').eq('id', id).maybeSingle(),
      supabase.from('purchase_order_items').select('*').eq('purchase_order_id', id),
    ]);
    if (error || itemsError) throw error || itemsError;
    if (row) setPurchaseOrders((prev) => upsert(prev, purchaseOrderFromRow(row, groupItemsBy(itemRows, 'purchase_order_id').get(id) ?? [])));
  }, []);

  // O que a própria pessoa acabou de gravar não deve gerar o aviso "o cliente autorizou".
  const localWrites = useRef(new Map<string, number>());
  const markLocalWrite = (id: string) => { localWrites.current.set(id, Date.now()); };
  const announceStatus = useCallback((id: string, before: string | undefined, after: string) => {
    if (Date.now() - (localWrites.current.get(id) ?? 0) < 15_000) return;
    if (before === OrderStatus.WAITING_APPROVAL && after === OrderStatus.WAITING_MAINTENANCE) toast.success(`${id}: o cliente autorizou a manutenção. A OS entrou na fila.`);
    else if (before === OrderStatus.WAITING_APPROVAL && after === OrderStatus.RETURN) toast.info(`${id}: o cliente recusou o orçamento.`);
  }, []);

  /** Alteração feita por outra pessoa (ao vivo): recarrega só essa OS e avisa se o cliente respondeu. */
  const syncOrder = useCallback(async (id: string) => {
    const before = ordersRef.current.find((o) => o.id === id)?.status;
    const next = await refreshOrder(id);
    if (next) announceStatus(id, before, next.status);
  }, [refreshOrder, announceStatus]);

  /** Alteração ao vivo numa ordem de compra. */
  const syncPurchaseOrder = useCallback((id: string) => refreshPurchaseOrder(id), [refreshPurchaseOrder]);

  /** Outra pessoa excluiu: tira da tela (a exclusão no banco já aconteceu). */
  const forgetOrder = useCallback((id: string) => setOrders((prev) => prev.filter((o) => o.id !== id)), []);
  const forgetPurchaseOrder = useCallback((id: string) => setPurchaseOrders((prev) => prev.filter((o) => o.id !== id)), []);

  /**
   * Confere (barato: só id e status) se alguma OS mudou por fora, por exemplo o cliente autorizou o
   * orçamento pelo link, e recarrega só as que mudaram. Avisa quando o cliente responde.
   */
  const syncOrders = useCallback(async () => {
    try {
      const rows = await fetchAll<{ id: string; status: string }>((f, t) =>
        supabase.from('service_orders').select('id,status').order('id').range(f, t));
      const local = new Map(ordersRef.current.map((o) => [o.id, o.status as string]));
      const changed = rows.filter((r) => local.get(r.id) !== r.status);
      if (changed.length === 0) return;
      for (const r of changed) announceStatus(r.id, local.get(r.id), r.status);
      if (changed.length > 15) { await fetchOrders(); return; }
      await Promise.all(changed.map((r) => refreshOrder(r.id).catch(() => {})));
    } catch {
      // Conferência em segundo plano: se falhar (rede), tenta de novo no próximo ciclo.
    }
  }, [fetchOrders, refreshOrder, announceStatus]);

  // ---------- Peças legadas ----------
  // Rede de segurança: se uma peça usada numa OS/OC ainda não existe na tabela
  // `parts` (dados antigos das tabelas por marca), copia do estoque local.
  const ensurePartsExist = useCallback(async (items: ServiceOrderItem[]) => {
    const ids = [...new Set(items.map((i) => i.partId))];
    if (ids.length === 0) return;

    const { data: existingRows } = await supabase.from('parts').select('id').in('id', ids);
    const existingIds = new Set((existingRows || []).map((r: { id: string }) => r.id));

    for (const partId of ids.filter((id) => !existingIds.has(id))) {
      const part = partsRef.current.find((p) => p.id === partId);
      if (!part) continue;

      let { error } = await supabase.from('parts').insert({ id: part.id, ...partToRow({ ...part, manufacturer: part.manufacturer || 'Aputure' }) });
      if (error && isMissingNewPartColumns(error.message)) {
        ({ error } = await supabase.from('parts').insert({ id: part.id, ...partToLegacyRow(part) }));
      }
      if (error) console.error(`Falha ao migrar a peça ${part.name} para "parts":`, error);
    }
  }, []);

  // ---------- Ordens de Serviço ----------
  const addOrder = useCallback(
    async (order: ServiceOrder): Promise<boolean> => {
      markLocalWrite(order.id);
      try {
        const { error: orderError } = await supabase
          .from('service_orders')
          .insert({ id: order.id, entry_date: order.entryDate, ...orderToRow(order) });
        if (orderError) throw orderError;

        if (order.items?.length) {
          await ensurePartsExist(order.items);
          const { error: itemsError } = await supabase.rpc('replace_service_order_items', {
            p_order_id: order.id,
            p_items: itemsPayload(order.items),
          });
          if (itemsError) {
            await supabase.from('service_orders').delete().eq('id', order.id); // não deixa OS sem as peças
            throw itemsError;
          }
        }

        await refreshOrder(order.id);
        return true;
      } catch (err) {
        console.error('Erro ao salvar OS:', err);
        toast.error('Erro ao salvar ordem de serviço: ' + errText(err));
        return false;
      }
    },
    [ensurePartsExist, refreshOrder],
  );

  const updateOrder = useCallback(
    async (order: ServiceOrder): Promise<boolean> => {
      // OS entregue é somente leitura (o banco também recusa; aqui evita a ida e volta).
      if (isOrderLocked(ordersRef.current.find((o) => o.id === order.id))) { toast.error(LOCKED_MESSAGE); return false; }
      markLocalWrite(order.id);
      try {
        const { error: orderError } = await supabase.from('service_orders').update(orderToRow(order)).eq('id', order.id);
        if (orderError) throw orderError;

        const items = order.items || [];
        await ensurePartsExist(items);
        const { error: itemsError } = await supabase.rpc('replace_service_order_items', {
          p_order_id: order.id,
          p_items: itemsPayload(items),
        });
        if (itemsError) throw itemsError;

        // A OS não baixa estoque por mudar de status: a peça sai quando o técnico a confirma na bancada.
        await refreshOrder(order.id);
        return true;
      } catch (err) {
        console.error('Erro ao atualizar OS:', err);
        toast.error('Erro ao atualizar ordem de serviço: ' + errText(err));
        return false;
      }
    },
    [ensurePartsExist, refreshOrder],
  );

  // ---------- Peças usadas na bancada ----------
  // O saldo físico só muda aqui: o técnico confirma cada peça que de fato usou.
  const stockCall = useCallback(
    async (fn: string, args: Record<string, unknown>, orderId: string): Promise<boolean> => {
      const { error } = await supabase.rpc(fn, args);
      if (error) {
        toast.error(errText(error));
        await Promise.all([refreshOrder(orderId).catch(() => {}), fetchParts()]); // mostra o que está valendo no banco
        return false;
      }
      await Promise.all([refreshOrder(orderId), fetchParts()]);
      return true;
    },
    [refreshOrder, fetchParts],
  );

  const confirmPartUsage = useCallback(
    (orderId: string, partId: string, qty: number) => stockCall('confirm_part_usage', { p_order_id: orderId, p_part_id: partId, p_qty: qty }, orderId),
    [stockCall],
  );
  const confirmAllPartUsage = useCallback(
    (orderId: string) => stockCall('confirm_all_part_usage', { p_order_id: orderId }, orderId),
    [stockCall],
  );
  const unconfirmPartUsage = useCallback(
    (orderId: string, partId: string, qty: number, note?: string) =>
      stockCall('unconfirm_part_usage', { p_order_id: orderId, p_part_id: partId, p_qty: qty, p_note: note?.trim() || null }, orderId),
    [stockCall],
  );

  // A exclusão roda no banco numa transação: o que a OS já tinha baixado (peças confirmadas)
  // volta ao estoque (a função devolve true nesse caso).
  const deleteOrder = useCallback(async (orderId: string) => {
    if (isOrderLocked(ordersRef.current.find((o) => o.id === orderId))) { toast.error(LOCKED_MESSAGE); return; }
    try {
      // Os arquivos das fotos não somem sozinhos com a OS: guarda os caminhos para limpar o bucket depois.
      const photoPaths = await photoPathsOf(orderId).catch(() => [] as string[]);
      const { data: returned, error } = await supabase.rpc('delete_service_order', { p_order_id: orderId });
      if (error) throw error;
      setOrders((prev) => prev.filter((o) => o.id !== orderId));
      void removePhotoFiles(photoPaths);
      if (returned === true) {
        await fetchParts();
        toast.info('Peças da OS devolvidas ao estoque.');
      }
    } catch (err) {
      console.error('Erro ao excluir OS:', err);
      toast.error('Erro ao excluir ordem de serviço: ' + errText(err));
    }
  }, [fetchParts]);

  /** Única saída da OS entregue: só o administrador (o banco confere), com motivo; volta para "Pronto". */
  const reopenOrder = useCallback(async (orderId: string, reason: string): Promise<boolean> => {
    try {
      const { error } = await supabase.rpc('reopen_service_order', { p_order_id: orderId, p_reason: reason });
      if (error) throw error;
      await refreshOrder(orderId);
      toast.success('OS reaberta: voltou para "Pronto".');
      return true;
    } catch (err) {
      console.error('Erro ao reabrir OS:', err);
      toast.error('Não consegui reabrir a OS: ' + errText(err));
      return false;
    }
  }, [refreshOrder]);

  // ---------- Ordens de Compra ----------
  const addPurchaseOrder = useCallback(
    async (order: PurchaseOrder): Promise<boolean> => {
      try {
        const { error: orderError } = await supabase
          .from('purchase_orders')
          .insert({ id: order.id, entry_date: order.entryDate, ...purchaseOrderToRow(order) });
        if (orderError) throw orderError;

        if (order.items?.length) {
          await ensurePartsExist(order.items);
          const { error: itemsError } = await supabase.rpc('replace_purchase_order_items', {
            p_order_id: order.id,
            p_items: itemsPayload(order.items),
          });
          if (itemsError) {
            await supabase.from('purchase_orders').delete().eq('id', order.id);
            throw itemsError;
          }
        }

        await refreshPurchaseOrder(order.id);
        return true;
      } catch (err) {
        console.error('Erro ao salvar OC:', err);
        toast.error('Erro ao salvar ordem de compra: ' + errText(err));
        return false;
      }
    },
    [ensurePartsExist, refreshPurchaseOrder],
  );

  const updatePurchaseOrder = useCallback(
    async (order: PurchaseOrder): Promise<boolean> => {
      try {
        const old = purchaseRef.current.find((o) => o.id === order.id);

        const { error: orderError } = await supabase.from('purchase_orders').update(purchaseOrderToRow(order)).eq('id', order.id);
        if (orderError) throw orderError;

        const items = order.items || [];
        await ensurePartsExist(items);
        const { error: itemsError } = await supabase.rpc('replace_purchase_order_items', {
          p_order_id: order.id,
          p_items: itemsPayload(items),
        });
        if (itemsError) throw itemsError;

        if (purchaseDeductsStock(order.status) && !old?.stockDeducted) {
          const { error: stockError } = await supabase.rpc('deduct_purchase_order_stock', { p_order_id: order.id });
          if (stockError) throw stockError;
        }

        await refreshPurchaseOrder(order.id);
        if (purchaseDeductsStock(order.status) || old?.stockDeducted) await fetchParts();
        return true;
      } catch (err) {
        console.error('Erro ao atualizar OC:', err);
        toast.error('Erro ao atualizar ordem de compra: ' + errText(err));
        return false;
      }
    },
    [ensurePartsExist, refreshPurchaseOrder, fetchParts],
  );

  const deletePurchaseOrder = useCallback(async (orderId: string) => {
    try {
      const { data: returned, error } = await supabase.rpc('delete_purchase_order', { p_order_id: orderId });
      if (error) throw error;
      setPurchaseOrders((prev) => prev.filter((o) => o.id !== orderId));
      if (returned === true) {
        await fetchParts();
        toast.info('Peças da venda devolvidas ao estoque.');
      }
    } catch (err) {
      console.error('Erro ao excluir OC:', err);
      toast.error('Erro ao excluir ordem de compra: ' + errText(err));
    }
  }, [fetchParts]);

  const reset = useCallback(() => {
    setOrders([]);
    setPurchaseOrders([]);
  }, []);

  return {
    orders, purchaseOrders, fetchOrders, fetchPurchaseOrders, fetchReservations, syncOrders,
    syncOrder, syncPurchaseOrder, forgetOrder, forgetPurchaseOrder,
    addOrder, updateOrder, deleteOrder, reopenOrder, confirmPartUsage, confirmAllPartUsage, unconfirmPartUsage, addPurchaseOrder, updatePurchaseOrder, deletePurchaseOrder, reset,
  };
}
