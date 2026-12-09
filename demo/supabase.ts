/**
 * Substitui lib/supabase quando o app roda com `npm run dev:demo`.
 * Tudo vive na memória do navegador e some ao recarregar: nenhum dado real é
 * lido ou gravado. Só entra no build com --mode demo (ver vite.config.ts).
 */
import { createFakeSupabase } from '../tests/fakeSupabase';
import * as seed from './seed';

const fake = createFakeSupabase({
  brands: seed.brands, parts: seed.parts, clients: seed.clients,
  service_orders: seed.service_orders, service_order_items: seed.service_order_items,
  purchase_orders: seed.purchase_orders, purchase_order_items: seed.purchase_order_items,
  settings: seed.settings, profiles: seed.profiles,
});
fake.signedInAs('demo@mci.example', 'Técnico Demo', 'demo-user');

const T = fake.tables;
const ok = (data: unknown = true) => ({ data, error: null });
const fail = (message: string) => ({ data: null, error: { message } });
const counters: Record<string, number> = { OS: 13, OC: 3 };

type Item = { part_id: string; quantity: number; unit_price: number };

const bump = (partId: string, delta: number) => {
  const p = T.parts.find((x) => x.id === partId);
  if (p) p.quantity = Number(p.quantity) + delta;
};

function replaceItems(table: string, fk: string, parent: string, id: string, items: Item[]) {
  const order = T[parent].find((o) => o.id === id);
  if (!order) return fail('Documento não encontrado');
  if (items.some((i) => !(i.quantity >= 1))) return fail('Quantidade deve ser maior que zero');
  if (order.stock_deducted) {
    // ajusta o estoque pela diferença, como a função do banco
    T[table].filter((i) => i[fk] === id).forEach((i) => bump(i.part_id, +i.quantity));
    items.forEach((i) => bump(i.part_id, -i.quantity));
  }
  T[table] = T[table].filter((i) => i[fk] !== id);
  items.forEach((i, n) => T[table].push({ id: `${id}-${Date.now()}-${n}`, [fk]: id, ...i }));
  return ok(null);
}

function deduct(table: string, fk: string, parent: string, id: string) {
  const order = T[parent].find((o) => o.id === id);
  if (!order || order.stock_deducted) return ok(false);
  T[table].filter((i) => i[fk] === id).forEach((i) => bump(i.part_id, -i.quantity));
  order.stock_deducted = true;
  return ok(true);
}

Object.assign(fake.rpcHandlers, {
  next_document_id: ({ p_prefix }: any) => {
    counters[p_prefix] = (counters[p_prefix] ?? 0) + 1;
    return ok(`${p_prefix}-${new Date().getFullYear()}-${String(counters[p_prefix]).padStart(4, '0')}`);
  },
  replace_service_order_items: (a: any) => replaceItems('service_order_items', 'service_order_id', 'service_orders', a.p_order_id, a.p_items),
  replace_purchase_order_items: (a: any) => replaceItems('purchase_order_items', 'purchase_order_id', 'purchase_orders', a.p_order_id, a.p_items),
  deduct_service_order_stock: (a: any) => deduct('service_order_items', 'service_order_id', 'service_orders', a.p_order_id),
  deduct_purchase_order_stock: (a: any) => deduct('purchase_order_items', 'purchase_order_id', 'purchase_orders', a.p_order_id),
  get_tracking_order: ({ p_order_id, p_token }: any) => {
    const o = T.service_orders.find((x) => x.id === p_order_id && x.tracking_token === p_token);
    if (!o) return ok(null);
    const items = T.service_order_items
      .filter((i) => i.service_order_id === o.id)
      .map((i) => {
        const p = T.parts.find((x) => x.id === i.part_id);
        return { quantity: i.quantity, unit_price: i.unit_price, part_name: p?.name, part_code: p?.code };
      });
    const { client_id, tracking_token, payment_method, payment_proof_url, ...order } = o;
    return ok({ order, items, settings: T.settings[0] });
  },
  update_order_status_public: ({ p_order_id, p_token, p_new_status }: any) => {
    const o = T.service_orders.find((x) => x.id === p_order_id && x.tracking_token === p_token);
    if (!o || o.status !== 'Aguardando Aprovação' || !['Em Reparo', 'Devolução'].includes(p_new_status)) return ok(false);
    o.status = p_new_status;
    if (p_new_status === 'Em Reparo') deduct('service_order_items', 'service_order_id', 'service_orders', o.id);
    return ok(true);
  },
});

// Armazenamento de arquivos (Nuvem e comprovantes), só em memória.
const files = [...seed.storageFiles];
const bucket = () => ({
  list: async () => ({ data: files, error: null }),
  upload: async (name: string, file: File) => {
    files.unshift({ name, id: `f${files.length + 1}`, created_at: new Date().toISOString(), metadata: { size: file.size, mimetype: file.type } });
    return { data: { path: name }, error: null };
  },
  remove: async (names: string[]) => {
    names.forEach((n) => { const i = files.findIndex((f) => f.name === n); if (i >= 0) files.splice(i, 1); });
    return { data: null, error: null };
  },
  download: async () => ({ data: new Blob(['demo']), error: null }),
  createSignedUrl: async () => ({ data: { signedUrl: 'about:blank' }, error: null }),
  getPublicUrl: (name: string) => ({ data: { publicUrl: `about:blank#${name}` } }),
});

export const supabase = Object.assign(fake.client, { storage: { from: bucket } });
