/**
 * Substitui lib/supabase quando o app roda com `npm run dev:demo`.
 * Tudo vive na memória do navegador e some ao recarregar: nenhum dado real é
 * lido ou gravado. Só entra no build com --mode demo (ver vite.config.ts).
 *
 * Emula também o que o banco real faz sozinho por gatilho (histórico das OS,
 * extrato de estoque, carimbo de quem concluiu cada etapa).
 */
import { createFakeSupabase } from '../tests/fakeSupabase';
import * as seed from './seed';

const fake = createFakeSupabase({
  brands: seed.brands, parts: seed.parts, clients: seed.clients,
  service_orders: seed.service_orders, service_order_items: seed.service_order_items,
  purchase_orders: seed.purchase_orders, purchase_order_items: seed.purchase_order_items,
  settings: seed.settings, profiles: seed.profiles,
  repair_templates: seed.repair_templates, repair_steps: seed.repair_steps,
  order_events: [...seed.order_events, ...seed.completion_events], stock_movements: [...seed.stock_movements, ...seed.extra_movements],
  warranty_part_requests: seed.warranty_part_requests,
  work_sessions: seed.work_sessions, repair_photos: seed.repair_photos,
  product_registrations: seed.product_registrations,
  pickup_requests: seed.pickup_requests, pickup_events: seed.pickup_events, billing_submissions: seed.billing_submissions, billing_nf_files: [] as any[],
  goods_receipts: seed.goods_receipts, goods_receipt_items: seed.goods_receipt_items,
  message_templates: [] as any[],
  order_signatures: [] as any[],
  sla_rules: [] as any[],
});

// "Entrar como" (menu lateral): troca de pessoa/perfil para testar o que cada um vê.
const DEMO_USERS: Record<string, { email: string; name: string }> = {
  'demo-user': { email: 'demo@mci.example', name: 'Técnico Demo' },
  'demo-tec': { email: 'carlos@mci.example', name: 'Carlos Técnico' },
  'demo-bal': { email: 'ana@mci.example', name: 'Ana (balcão)' },
  'demo-alm': { email: 'jose@mci.example', name: 'José (almoxarife)' },
  'demo-cli': { email: 'marina@cliente.example', name: 'Marina Albuquerque' },
};
const asId = (typeof localStorage !== 'undefined' && localStorage.getItem('mci-demo-as')) || 'demo-user';
const me = DEMO_USERS[asId] ? asId : 'demo-user';
fake.signedInAs(DEMO_USERS[me].email, DEMO_USERS[me].name, me);

const T = fake.tables;
const ACTOR = DEMO_USERS[me].email;
const ok = (data: unknown = true) => ({ data, error: null });
// Painel da TV: ligado de fábrica no demo, com uma chave fixa para o link de exemplo.
const tv = { enabled: true, token: '11111111-2222-4333-8444-555555555555' };
const fail = (message: string) => ({ data: null, error: { message } });
type DemoInvite = { id: string; token: string; role: string; email: string | null; name: string | null; created_at: string; expires_at: string; used_at: string | null; used_by: string | null; revoked_at: string | null };
const invites: DemoInvite[] = [];
const inviteState = (i: DemoInvite) => (i.used_at ? 'used' : i.revoked_at ? 'revoked' : new Date(i.expires_at).getTime() <= Date.now() ? 'expired' : 'pending');
const counters: Record<string, number> = { OS: 13, OC: 3 };

// Relógio estritamente crescente: eventos do mesmo instante mantêm a ordem.
let tick = 0;
const stamp = () => new Date(Date.now() + tick++).toISOString();
let seq = 0;

type Item = { part_id: string; quantity: number; unit_price: number };

// ---------- Histórico e extrato (o que os gatilhos do banco fazem) ----------
const log = (order_type: 'service' | 'purchase', order_id: string, kind: string, summary: string, data: object = {}) => {
  T.order_events.push({ id: `ev-${seq++}`, order_type, order_id, kind, summary, data, actor_name: ACTOR, created_at: stamp() });
};

const setQty = (partId: string, qty: number, reason: string, ref?: string, note?: string) => {
  const p = T.parts.find((x) => x.id === partId);
  if (!p) return;
  const delta = qty - Number(p.quantity);
  p.quantity = qty;
  if (delta !== 0) {
    T.stock_movements.push({
      id: `mv-${seq++}`, part_id: p.id, part_name: p.name, part_code: p.code, delta, balance_after: qty,
      reason, ref_id: ref ?? null, note: note ?? null, actor_name: ACTOR, created_at: stamp(),
    });
  }
};
const bump = (partId: string, delta: number, reason: string, ref?: string, note?: string) => {
  const p = T.parts.find((x) => x.id === partId);
  if (p) setQty(partId, Number(p.quantity) + delta, reason, ref, note);
};
const roleNow = () => T.profiles.find((p) => p.id === me)?.role as string | undefined;
const isStaffNow = () => ['admin', 'tecnico', 'atendente'].includes(roleNow() ?? '');
const isStockStaffNow = () => isStaffNow() || roleNow() === 'almoxarife';

const FIELDS: Record<string, string> = {
  model: 'modelo', serial_number: 'nº de série', condition: 'estado físico', fault_description: 'defeito',
  service_type: 'tipo de serviço', labor_cost: 'mão de obra', labor_description: 'descrição do serviço',
  shipping_cost: 'frete', discount: 'desconto', payment_method: 'forma de pagamento',
  invoice_number: 'nota fiscal', technical_report: 'laudo técnico',
};
const PO_FIELDS: Record<string, string> = {
  total_amount: 'total', payment_method: 'forma de pagamento', invoice_number: 'nota fiscal',
  discount_percentage: 'desconto', shipping_cost: 'frete',
};
const differs = (a: unknown, b: unknown) => (a ?? null) !== (b ?? null);

fake.onWrite((table, op, before, after) => {
  if (table === 'service_orders' || table === 'purchase_orders') {
    const type = table === 'service_orders' ? 'service' : 'purchase';
    const label = type === 'service' ? 'OS' : 'Venda';
    if (op === 'insert') return log(type, after!.id, 'created', `${label} criada`, { status: after!.status });
    if (op === 'delete') return log(type, before!.id, 'deleted', `${label} excluída`);
    if (type === 'service') {
      // O banco carimba a aprovação (e ninguém altera essa data): aqui o demo faz o mesmo.
      after!.approved_at = before!.approved_at ?? null;
      if (differs(before!.status, after!.status) && (after!.status === 'Aguardando Manutenção' || (before!.status === 'Aguardando Aprovação' && ['Aguardando Peça', 'Em Reparo'].includes(after!.status)))) {
        after!.approved_at = before!.approved_at ?? stamp();
      }
    }
    if (differs(before!.status, after!.status)) {
      log(type, after!.id, 'status', `Status: ${before!.status} → ${after!.status}`, { from: before!.status, to: after!.status });
    }
    const changed = Object.entries(type === 'service' ? FIELDS : PO_FIELDS).filter(([c]) => differs(before![c], after![c])).map(([, l]) => l);
    if (changed.length) log(type, after!.id, 'edited', `Editou: ${changed.join(', ')}`, { fields: changed });
  }
  if (table === 'repair_steps' && op === 'update' && before!.done !== after!.done) {
    after!.done_at = after!.done ? stamp() : null;
    after!.done_by = after!.done ? 'demo-user' : null;
    after!.done_by_name = after!.done ? ACTOR : null;
    log('service', after!.order_id, 'step', `${after!.done ? 'Concluiu' : 'Reabriu'}: ${after!.title}`, { step_id: after!.id, done: after!.done });
  }
  if (table === 'repair_photos') {
    if (op === 'insert') {
      after!.created_by_name ??= ACTOR;
      after!.created_at ??= stamp();
      const label = after!.kind === 'entry' ? 'Foto de entrada' : after!.kind === 'exit' ? 'Foto de saída' : 'Foto';
      log('service', after!.order_id, 'photo', `${label} anexada${after!.caption ? ': ' + after!.caption : ''}`, { photo_id: after!.id });
    }
    if (op === 'update' && before!.visible_to_client !== after!.visible_to_client) {
      log('service', after!.order_id, 'photo', `${after!.visible_to_client ? 'Foto liberada para o cliente' : 'Foto ocultada do cliente'}${after!.caption ? ': ' + after!.caption : ''}`, { photo_id: after!.id });
    }
  }
  if (table === 'parts') {
    if (op === 'insert' && Number(after!.quantity)) {
      T.stock_movements.push({ id: `mv-${seq++}`, part_id: after!.id, part_name: after!.name, part_code: after!.code, delta: Number(after!.quantity), balance_after: Number(after!.quantity), reason: 'initial', ref_id: null, note: null, actor_name: ACTOR, created_at: stamp() });
    }
    if (op === 'update' && Number(before!.quantity) !== Number(after!.quantity)) {
      const delta = Number(after!.quantity) - Number(before!.quantity);
      T.stock_movements.push({ id: `mv-${seq++}`, part_id: after!.id, part_name: after!.name, part_code: after!.code, delta, balance_after: Number(after!.quantity), reason: 'manual', ref_id: null, note: null, actor_name: ACTOR, created_at: stamp() });
    }
  }
});

// ---------- Funções do banco ----------
function closeOpenWork() {
  let secs = 0;
  for (const w of T.work_sessions.filter((x) => x.user_id === me && !x.ended_at)) {
    const s = new Date(w.started_at).getTime();
    const end = Math.min(Date.now(), s + 12 * 3600_000);
    w.ended_at = new Date(end).toISOString();
    secs = Math.floor((end - s) / 1000);
    if (secs >= 60) log('service', w.order_id, 'work', `Trabalhou ${secs >= 3600 ? `${Math.floor(secs / 3600)} h ${String(Math.floor((secs % 3600) / 60)).padStart(2, '0')} min` : `${Math.floor(secs / 60)} min`} (${w.user_name})`, { seconds: secs });
  }
  return secs;
}

const signature = (items: Item[]) =>
  JSON.stringify(items.map((i) => [i.part_id, Number(i.quantity), Number(i.unit_price)]).sort());

function replaceItems(table: string, fk: string, parent: string, id: string, items: Item[]) {
  const order = T[parent].find((o) => o.id === id);
  if (!order) return fail('Documento não encontrado');
  if (items.some((i) => !(i.quantity >= 1))) return fail('Quantidade deve ser maior que zero');
  const type = parent === 'service_orders' ? 'service' : 'purchase';
  const reason = type === 'service' ? 'service_order' : 'purchase_order';
  const old = T[table].filter((i) => i[fk] === id) as (Item & { consumed_qty?: number })[];
  const consumedBy = new Map<string, number>();
  if (type === 'service') {
    // peça já confirmada na bancada não some nem diminui por aqui
    old.forEach((i) => consumedBy.set(i.part_id, (consumedBy.get(i.part_id) ?? 0) + Number(i.consumed_qty ?? 0)));
    for (const [partId, c] of consumedBy) {
      const want = items.filter((i) => i.part_id === partId).reduce((s, i) => s + Number(i.quantity), 0);
      if (c > 0 && want < c) return fail(`Já foram confirmadas na bancada: ${T.parts.find((p) => p.id === partId)?.name} (confirmadas: ${c}). Desfaça a confirmação antes de remover ou reduzir.`);
    }
  } else if (order.stock_deducted) {
    // vendas: ajusta o estoque pela diferença, como a função do banco
    old.forEach((i) => bump(i.part_id, +i.quantity, reason, id, 'Itens alterados'));
    items.forEach((i) => bump(i.part_id, -i.quantity, reason, id, 'Itens alterados'));
  }
  T[table] = T[table].filter((i) => i[fk] !== id);
  const left = new Map(consumedBy);
  items.forEach((i, n) => {
    const take = Math.min(Number(i.quantity), left.get(i.part_id) ?? 0);
    left.set(i.part_id, (left.get(i.part_id) ?? 0) - take);
    T[table].push({ id: `${id}-${Date.now()}-${n}`, [fk]: id, ...i, ...(type === 'service' ? { consumed_qty: take } : {}) });
  });
  if (signature(old) !== signature(items)) log(type, id, 'items', `Peças/itens atualizados (${items.length} linha(s))`);
  return ok(null);
}

function deduct(table: string, fk: string, parent: string, id: string) {
  const order = T[parent].find((o) => o.id === id);
  if (parent === 'service_orders') return ok(false); // OS: a baixa é por peça confirmada na bancada
  if (!order || order.stock_deducted) return ok(false);
  const type = parent === 'service_orders' ? 'service' : 'purchase';
  T[table].filter((i) => i[fk] === id).forEach((i) => bump(i.part_id, -i.quantity, type === 'service' ? 'service_order' : 'purchase_order', id));
  order.stock_deducted = true;
  log(type, id, 'stock', 'Peças baixadas do estoque');
  return ok(true);
}

function removeOrder(table: string, fk: string, parent: string, id: string) {
  const order = T[parent].find((o) => o.id === id);
  if (!order) return fail('Documento não encontrado');
  const type = parent === 'service_orders' ? 'service' : 'purchase';
  const rows = T[table].filter((i) => i[fk] === id);
  const deducted = type === 'service' ? rows.some((i) => Number(i.consumed_qty) > 0) : !!order.stock_deducted;
  if (deducted) rows.forEach((i) => { const q = type === 'service' ? Number(i.consumed_qty ?? 0) : Number(i.quantity); if (q > 0) bump(i.part_id, +q, 'return', id, type === 'service' ? 'OS excluída' : 'Venda excluída'); });
  T[table] = T[table].filter((i) => i[fk] !== id);
  T[parent] = T[parent].filter((o) => o.id !== id);
  if (type === 'service') T.repair_steps = T.repair_steps.filter((s) => s.order_id !== id);
  const label = type === 'service' ? 'OS' : 'Venda';
  log(type, id, 'deleted', deducted ? `${label} excluída (peças devolvidas ao estoque)` : `${label} excluída`);
  return ok(deducted);
}

function confirmUsage(orderId: string, partId: string, qty: number) {
  if (!['admin', 'tecnico'].includes(roleNow() ?? '')) return fail('Seu perfil não confirma peças na bancada');
  if (!(qty >= 1)) return fail('Quantidade inválida');
  const o = T.service_orders.find((x) => x.id === orderId);
  if (!o) return fail(`OS ${orderId} não encontrada`);
  if (['Entregue', 'Devolução'].includes(o.status)) return fail(`A OS ${orderId} já está encerrada (${String(o.status).toLowerCase()})`);
  const rows = T.service_order_items.filter((i) => i.service_order_id === orderId && i.part_id === partId);
  if (rows.length === 0) return fail('Essa peça não está no orçamento da OS');
  const pending = rows.reduce((s, i) => s + Number(i.quantity) - Number(i.consumed_qty ?? 0), 0);
  if (qty > pending) return fail(`Só faltam ${pending} unidade(s) para confirmar dessa peça`);
  const part = T.parts.find((x) => x.id === partId);
  if (!part) return fail('A peça não existe mais no estoque');
  if (Number(part.quantity) < qty) return fail(`Saldo insuficiente de ${part.name} (${part.code}): saldo ${part.quantity}, precisa de ${qty}`);
  let left = qty;
  for (const r of rows) { const take = Math.min(Number(r.quantity) - Number(r.consumed_qty ?? 0), left); r.consumed_qty = Number(r.consumed_qty ?? 0) + take; left -= take; }
  bump(partId, -qty, 'service_order', orderId, 'Peça confirmada na bancada');
  log('service', orderId, 'stock', `Peça confirmada: ${qty}× ${part.name} (${part.code})`);
  return ok(Number(part.quantity));
}

let receiptSeq = 2;
function receiveGoods(a: any) {
  if (!isStockStaffNow()) return fail('Seu perfil não registra recebimentos');
  const items = a.p_items;
  if (!Array.isArray(items) || items.length < 1 || items.length > 300) return fail('Informe de 1 a 300 itens');
  const key = String(a.p_invoice_key ?? '').replace(/\D/g, '') || null;
  if (key && key.length !== 44) return fail('A chave da NF-e precisa ter 44 números');
  const today = new Date().toISOString().slice(0, 10);
  if (!a.p_received_on || a.p_received_on > today) return fail('Data de recebimento inválida');
  const dup = key && T.goods_receipts.find((r) => r.invoice_key === key && !r.voided_at);
  if (dup) return fail(`Esta nota já foi lançada no recebimento ${dup.number}`);
  // valida tudo antes de mexer (o banco faz numa transação)
  const newCodes = new Set<string>();
  for (const e of items) {
    if (!(Number.isInteger(e.qty) && e.qty >= 1 && e.qty <= 100000)) return fail('Quantidade inválida em um dos itens');
    if (e.unit_cost != null && e.unit_cost < 0) return fail('Custo inválido em um dos itens');
    if (e.new_part && !e.part_id) {
      const code = String(e.new_part.code ?? '').trim();
      if (String(e.new_part.name ?? '').trim().length < 2 || !code) return fail('Peça nova precisa de nome e SKU interno');
      if (T.parts.some((p) => p.code.toLowerCase() === code.toLowerCase()) || newCodes.has(code.toLowerCase())) return fail(`Já existe uma peça com o SKU "${code}" (ou SKU de fabricante repetido na marca)`);
      const ncm = String(e.new_part.ncm ?? '').replace(/\D/g, '');
      if (ncm && ncm.length !== 8) return fail('O NCM tem 8 dígitos');
      newCodes.add(code.toLowerCase());
    } else if (!T.parts.some((p) => p.id === e.part_id)) return fail('Peça não encontrada em um dos itens');
  }
  const number = `ENT-${new Date().getFullYear()}-${String(++receiptSeq).padStart(4, '0')}`;
  const id = `gr-${seq++}`;
  let total = 0;
  for (const e of items) {
    let part = T.parts.find((p) => p.id === e.part_id);
    if (!part) {
      const n = e.new_part;
      part = {
        id: `p-${seq++}`, name: String(n.name).trim(), code: String(n.code).trim(), sku_manufacturer: String(n.sku_manufacturer ?? '').trim() || null,
        ncm: String(n.ncm ?? '').replace(/\D/g, '') || null, cost: 0, category: n.category || 'Geral', quantity: 0, min_stock: n.min_stock ?? 0,
        price: n.price ?? 0, location: '', brand_id: n.brand_id ?? null, units_per_package: 1, image_url: null, manufacturer: n.manufacturer ?? null,
      };
      T.parts.push(part);
    }
    const cost = e.unit_cost == null ? null : Number(e.unit_cost);
    const qtyBefore = Number(part.quantity);
    if (cost) part.cost = qtyBefore <= 0 || !Number(part.cost) ? cost : Math.round(((qtyBefore * Number(part.cost) + e.qty * cost) / (qtyBefore + e.qty)) * 10000) / 10000;
    part.ncm ??= String(e.ncm ?? '').replace(/\D/g, '') || null;
    part.sku_manufacturer ??= String(e.sku_manufacturer ?? '').trim() || null;
    bump(part.id, e.qty, 'receipt', number, [a.p_invoice_number && 'NF ' + a.p_invoice_number, a.p_supplier].filter(Boolean).join(' · ') || 'Recebimento de mercadoria');
    T.goods_receipt_items.push({ id: `gri-${seq++}`, receipt_id: id, part_id: part.id, part_name: part.name, part_code: part.code, qty: e.qty, unit_cost: cost });
    total += e.qty * (cost ?? 0);
  }
  T.goods_receipts.push({
    id, number, supplier: a.p_supplier || null, invoice_number: a.p_invoice_number || null, invoice_key: key, received_on: a.p_received_on,
    notes: a.p_notes || null, total_cost: Math.round(total * 100) / 100, created_by_name: ACTOR, created_at: stamp(), voided_at: null, voided_by_name: null, void_reason: null,
  });
  return ok(id);
}

Object.assign(fake.rpcHandlers, {
  next_document_id: ({ p_prefix }: any) => {
    // Nunca repete um número que já exista nos dados de exemplo (o banco de verdade garante isso com o contador).
    const taken = new Set<string>([...T.service_orders, ...T.purchase_orders].map((o: any) => o.id));
    let id: string;
    do {
      counters[p_prefix] = (counters[p_prefix] ?? 0) + 1;
      id = `${p_prefix}-${new Date().getFullYear()}-${String(counters[p_prefix]).padStart(4, '0')}`;
    } while (taken.has(id));
    return ok(id);
  },
  replace_service_order_items: (a: any) => replaceItems('service_order_items', 'service_order_id', 'service_orders', a.p_order_id, a.p_items),
  replace_purchase_order_items: (a: any) => replaceItems('purchase_order_items', 'purchase_order_id', 'purchase_orders', a.p_order_id, a.p_items),
  deduct_service_order_stock: (a: any) => deduct('service_order_items', 'service_order_id', 'service_orders', a.p_order_id),
  deduct_purchase_order_stock: (a: any) => deduct('purchase_order_items', 'purchase_order_id', 'purchase_orders', a.p_order_id),
  delete_service_order: (a: any) => removeOrder('service_order_items', 'service_order_id', 'service_orders', a.p_order_id),
  delete_purchase_order: (a: any) => removeOrder('purchase_order_items', 'purchase_order_id', 'purchase_orders', a.p_order_id),

  // ----- Fase 5: cronômetro, equipe e fotos -----
  start_work: ({ p_order_id }: any) => {
    if (!['admin', 'tecnico'].includes(T.profiles.find((p) => p.id === me)?.role)) return fail('Seu perfil não permite cronometrar trabalho');
    if (!T.service_orders.some((o) => o.id === p_order_id)) return fail(`OS ${p_order_id} não encontrada`);
    closeOpenWork();
    const id = `ws-${seq++}`;
    T.work_sessions.push({ id, order_id: p_order_id, user_id: me, user_name: ACTOR, started_at: stamp(), ended_at: null });
    return ok(id);
  },
  stop_work: () => ok(closeOpenWork()),
  work_summary: ({ p_from, p_to }: any) => {
    const admin = T.profiles.find((p) => p.id === me)?.is_master;
    const from = new Date(p_from).getTime(), to = new Date(p_to).getTime(), now = Date.now();
    const rows = T.work_sessions.filter((w) => admin || w.user_id === me).map((w): any => {
      const s = new Date(w.started_at).getTime();
      const e = w.ended_at ? new Date(w.ended_at).getTime() : Math.min(now, s + 12 * 3600_000);
      return { ...w, secs: Math.max(0, Math.floor((Math.min(e, to) - Math.max(s, from)) / 1000)) };
    }).filter((w) => w.secs > 0);
    const users = new Map<string, any>(); const orders = new Map<string, number>();
    rows.forEach((w) => {
      const u = users.get(w.user_id) ?? { user_id: w.user_id, user_name: w.user_name, seconds: 0, ids: new Set() };
      u.seconds += w.secs; u.ids.add(w.order_id); users.set(w.user_id, u);
      orders.set(w.order_id, (orders.get(w.order_id) ?? 0) + w.secs);
    });
    return ok({
      by_user: [...users.values()].map(({ ids, ...u }) => ({ ...u, orders: ids.size })).sort((a, b) => b.seconds - a.seconds),
      by_order: [...orders].map(([order_id, seconds]) => ({ order_id, seconds })).sort((a, b) => b.seconds - a.seconds),
    });
  },
  set_user_role: ({ p_user_id, p_role, p_name }: any) => {
    if (!T.profiles.find((p) => p.id === me)?.is_master) return fail('Apenas administradores podem alterar perfis');
    const p = T.profiles.find((x) => x.id === p_user_id);
    if (!p) return fail('Usuário não encontrado');
    if (p.is_master && p_role !== 'admin' && T.profiles.filter((x) => x.is_master).length <= 1) return fail('O sistema precisa de pelo menos um administrador');
    p.role = p_role; p.is_master = p_role === 'admin';
    if (p_name != null) p.full_name = String(p_name).trim() || null;
    return ok(null);
  },
  // ----- Fase 6: contas de cliente e garantia -----
  list_warranty_brands: () => ok(T.brands.map((b) => ({ id: b.id, name: b.name, logo_url: b.logo_url, warranty_months: b.warranty_months ?? 12 }))),
  register_product: (a: any) => {
    const brand = T.brands.find((b) => b.name.toLowerCase() === String(a.p_brand).toLowerCase());
    if (!brand) return fail('Marca inválida');
    const norm = String(a.p_serial ?? '').replace(/\s+/g, '').toUpperCase();
    if (norm.length < 3) return fail('Número de série inválido');
    if (!a.p_invoice_path?.startsWith(me + '/') || !uploadedNames.has(a.p_invoice_path)) return fail('Envie a foto ou o PDF da nota fiscal');
    if (T.product_registrations.some((r) => r.serial_norm === norm && r.brand.toLowerCase() === brand.name.toLowerCase() && r.status !== 'rejected')) {
      return fail('Este número de série já tem um cadastro ativo. Se o produto é seu, fale com a assistência.');
    }
    const id = `reg-${seq++}`;
    T.product_registrations.push({
      id, owner_id: me, brand: brand.name, model: a.p_model, serial_number: a.p_serial, serial_norm: norm, purchase_date: a.p_purchase_date,
      store: a.p_store, invoice_number: a.p_invoice_number, invoice_key: a.p_invoice_key, invoice_path: a.p_invoice_path,
      customer_name: a.p_name, customer_phone: a.p_phone, customer_email: DEMO_USERS[me].email, customer_document: a.p_document,
      status: 'pending', reject_reason: null, warranty_months: null, warranty_end: null, reviewed_by_name: null, reviewed_at: null, created_at: stamp(),
    });
    const p = T.profiles.find((x) => x.id === me);
    if (p) { p.phone = a.p_phone; if (a.p_document) p.document = a.p_document; }
    return ok(id);
  },
  delete_my_registration: ({ p_id }: any) => {
    const r = T.product_registrations.find((x) => x.id === p_id && x.owner_id === me && x.status !== 'approved');
    if (!r) return fail('Cadastro não encontrado ou já aprovado (fale com a assistência para alterá-lo)');
    T.product_registrations = T.product_registrations.filter((x) => x.id !== p_id);
    return ok(r.invoice_path);
  },
  review_registration: ({ p_id, p_approve, p_months, p_reason }: any) => {
    if (!['admin', 'atendente'].includes(T.profiles.find((p) => p.id === me)?.role)) return fail('Seu perfil não permite aprovar garantias');
    const r = T.product_registrations.find((x) => x.id === p_id);
    if (!r) return fail('Cadastro não encontrado');
    if (p_approve) {
      const months = p_months ?? T.brands.find((b) => b.name === r.brand)?.warranty_months ?? 12;
      const d = new Date(r.purchase_date + 'T12:00:00'); d.setMonth(d.getMonth() + months);
      Object.assign(r, { status: 'approved', reject_reason: null, warranty_months: months, warranty_end: d.toISOString().slice(0, 10) });
    } else {
      if (String(p_reason ?? '').trim().length < 3) return fail('Informe o motivo da recusa (o cliente verá)');
      Object.assign(r, { status: 'rejected', reject_reason: String(p_reason).trim(), warranty_months: null, warranty_end: null });
    }
    Object.assign(r, { reviewed_by_name: ACTOR, reviewed_at: stamp() });
    return ok(null);
  },
  record_billing_submission: (a: any) => {
    if (!['admin', 'tecnico', 'atendente'].includes(T.profiles.find((p) => p.id === me)?.role)) return fail('Não autorizado');
    const o = T.service_orders.find((x) => x.id === a.p_order_id);
    if (!o) return fail(`OS ${a.p_order_id} não encontrada`);
    if (a.p_tipo === 'orcamento') {
      const approved = ['Aguardando Manutenção', 'Em Reparo', 'Pronto', 'Entregue'].includes(o.status) || (o.status === 'Aguardando Peça' && o.approved_at);
      if (!approved) return fail('Só é possível enviar o orçamento ao faturamento depois que o cliente aprovar');
      const prev = T.billing_submissions.find((s) => s.external_id === a.p_external_id);
      if (prev) {
        const wasReturned = !!prev.returned_at;
        Object.assign(prev, { amount: a.p_amount, sent_at: stamp(), sent_by_name: ACTOR, revisions: (prev.revisions ?? 1) + 1, returned_at: null, return_reason: null });
        log('service', a.p_order_id, 'billing', wasReturned ? `Orçamento corrigido e reenviado ao faturamento (revisão ${prev.revisions})` : `Orçamento atualizado no faturamento (revisão ${prev.revisions})`);
        return ok(null);
      }
      T.billing_submissions.push({ id: `bs-${seq++}`, order_id: a.p_order_id, tipo: 'orcamento', external_id: a.p_external_id, numero: null, amount: a.p_amount, duplicate: false, revisions: 1, note: null, sent_by_name: ACTOR, sent_at: stamp() });
      log('service', a.p_order_id, 'billing', 'Orçamento enviado ao faturamento');
      return ok(null);
    }
    if (!['Pronto', 'Entregue'].includes(o.status)) return fail('Só é possível enviar ao faturamento uma OS pronta ou entregue');
    if (!T.billing_submissions.some((s) => s.external_id === a.p_external_id)) {
      T.billing_submissions.push({
        id: `bs-${seq++}`, order_id: a.p_order_id, tipo: a.p_tipo, external_id: a.p_external_id, numero: a.p_numero, amount: a.p_amount,
        duplicate: !!a.p_duplicate, note: null, sent_by_name: ACTOR, sent_at: stamp(),
      });
      log('service', a.p_order_id, 'billing', `${a.p_tipo === 'nfe_pecas' ? 'NF-e de peças' : 'NFS-e de serviço'}${a.p_numero ? ' nº ' + a.p_numero : ''}${a.p_duplicate ? ' (já constava no faturamento)' : ' enviada ao faturamento'}`);
    }
    return ok(null);
  },
  record_billing_return: (a: any) => {
    if (!['admin', 'tecnico', 'atendente'].includes(T.profiles.find((p) => p.id === me)?.role)) return fail('Não autorizado');
    const sub = T.billing_submissions.find((s) => s.external_id === a.p_external_id && s.tipo === 'orcamento');
    if (!sub) return fail('Este orçamento não foi enviado ao faturamento por este sistema');
    if (sub.nf_at) return ok(null);
    const reason = String(a.p_reason ?? '').trim().slice(0, 500) || 'Sem motivo informado';
    if (sub.returned_at && sub.return_reason === reason) return ok(null);
    Object.assign(sub, { returned_at: sub.returned_at ?? stamp(), return_reason: reason });
    log('service', sub.order_id, 'billing', `Orçamento devolvido pelo faturamento para correção: ${reason}`);
    return ok(null);
  },
  reopen_service_order: (a: any) => {
    if (T.profiles.find((p) => p.id === me)?.role !== 'admin') return fail('Só o administrador pode reabrir uma OS entregue');
    const reason = String(a.p_reason ?? '').trim();
    if (reason.length < 5 || reason.length > 500) return fail('Informe o motivo da reabertura (de 5 a 500 caracteres)');
    const o = T.service_orders.find((x) => x.id === a.p_order_id);
    if (!o) return fail(`OS ${a.p_order_id} não encontrada`);
    if (o.status !== 'Entregue') return fail(`A OS ${a.p_order_id} não está entregue`);
    o.status = 'Pronto';
    log('service', a.p_order_id, 'status', `OS reaberta pelo administrador (voltou para Pronto): ${reason}`);
    return ok(null);
  },
  record_billing_nf: (a: any) => {
    if (!['admin', 'tecnico', 'atendente'].includes(T.profiles.find((p) => p.id === me)?.role)) return fail('Não autorizado');
    const sub = T.billing_submissions.find((s) => s.external_id === a.p_external_id && s.tipo === 'orcamento');
    if (!sub) return fail('Este orçamento não foi enviado ao faturamento por este sistema');
    const first = !T.billing_nf_files.some((f) => f.external_id === a.p_external_id);
    T.billing_nf_files = T.billing_nf_files.filter((f) => f.external_id !== a.p_external_id);
    T.billing_nf_files.push({ external_id: a.p_external_id, order_id: sub.order_id, numero: a.p_numero, xml_name: a.p_xml_name, xml_base64: a.p_xml_base64, fetched_at: stamp() });
    Object.assign(sub, { nf_numero: a.p_numero, nf_at: sub.nf_at ?? stamp() });
    if (first) log('service', sub.order_id, 'billing', `NF emitida pelo faturamento${a.p_numero ? ` (nº ${a.p_numero})` : ''} — XML arquivado`);
    return ok(null);
  },
  request_pickup: (a: any) => {
    const open = T.pickup_requests.filter((r) => r.owner_id === me && ['requested', 'scheduled', 'collected'].includes(r.status));
    if (open.length >= 5) return fail('Você já tem 5 coletas em andamento. Aguarde a conclusão para pedir outra.');
    const reg = a.p_registration ? T.product_registrations.find((r) => r.id === a.p_registration && r.owner_id === me) : null;
    if (a.p_registration && !reg) return fail('Produto não encontrado na sua conta');
    const id = `pk-${seq++}`;
    const code = `COL-2026-${String(T.pickup_requests.length + 1).padStart(4, '0')}`;
    T.pickup_requests.push({
      id, code, owner_id: me, registration_id: a.p_registration ?? null, brand: reg?.brand ?? a.p_brand ?? null, model: reg?.model ?? a.p_model,
      serial_number: reg?.serial_number ?? a.p_serial ?? null, problem: a.p_problem, contact_name: a.p_name, contact_phone: a.p_phone,
      zip_code: a.p_zip, street: a.p_street, number: a.p_number, complement: a.p_complement ?? null, neighborhood: a.p_neighborhood, city: a.p_city,
      state: String(a.p_state).toUpperCase(), packages: a.p_packages, preferred_date: a.p_preferred ?? null, notes: a.p_notes ?? null, status: 'requested',
      scheduled_for: null, carrier: null, tracking_code: null, tracking_url: null, order_id: null, cancel_reason: null, staff_notes: null, created_at: stamp(), updated_at: stamp(),
    });
    T.pickup_events.push({ id: `pe-${seq++}`, pickup_id: id, status: 'requested', summary: 'Coleta solicitada', actor_name: a.p_name, created_at: stamp() });
    return ok(id);
  },
  cancel_my_pickup: ({ p_id, p_reason }: any) => {
    const r = T.pickup_requests.find((x) => x.id === p_id && x.owner_id === me);
    if (!r) return fail('Coleta não encontrada');
    if (!['requested', 'scheduled'].includes(r.status)) return fail('Esta coleta já foi realizada e não pode mais ser cancelada. Fale com a assistência.');
    Object.assign(r, { status: 'cancelled', cancel_reason: p_reason || null, updated_at: stamp() });
    T.pickup_events.push({ id: `pe-${seq++}`, pickup_id: p_id, status: 'cancelled', summary: 'Cancelada pelo cliente', actor_name: r.contact_name, created_at: stamp() });
    return ok(null);
  },
  staff_update_pickup: (a: any) => {
    if (!['admin', 'tecnico', 'atendente'].includes(T.profiles.find((p) => p.id === me)?.role)) return fail('Não autorizado');
    const r = T.pickup_requests.find((x) => x.id === a.p_id);
    if (!r) return fail('Coleta não encontrada');
    if (a.p_status === 'scheduled' && !a.p_scheduled_for) return fail('Informe a data da coleta');
    if (a.p_status === 'cancelled' && !a.p_message) return fail('Informe o motivo do cancelamento (o cliente verá)');
    if (a.p_tracking_url && !/^https:\/\/\S+$/i.test(a.p_tracking_url)) return fail('O link de rastreio deve começar com https://');
    if (a.p_order_id && !T.service_orders.some((o) => o.id === a.p_order_id)) return fail(`OS ${a.p_order_id} não encontrada`);
    const code = a.p_tracking_code ? String(a.p_tracking_code).replace(/\s+/g, '').toUpperCase() : null;
    const changed = r.status !== a.p_status;
    Object.assign(r, {
      status: a.p_status, carrier: a.p_carrier ?? null, tracking_code: code, tracking_url: a.p_tracking_url ?? null,
      scheduled_for: a.p_scheduled_for ?? null, order_id: a.p_order_id ?? null, cancel_reason: a.p_status === 'cancelled' ? a.p_message : null,
      staff_notes: a.p_staff_notes ?? null, updated_at: stamp(),
    });
    if (changed) {
      const label: Record<string, string> = {
        requested: 'Coleta voltou para "solicitada"', scheduled: `Coleta agendada para ${String(a.p_scheduled_for).split('-').reverse().join('/')}${a.p_carrier ? ' · ' + a.p_carrier : ''}`,
        collected: `Equipamento coletado${a.p_carrier ? ' · ' + a.p_carrier : ''}${code ? ' · rastreio ' + code : ''}`,
        received: `Equipamento recebido na MCI${a.p_order_id ? ' · OS ' + a.p_order_id : ''}`, cancelled: `Coleta cancelada: ${a.p_message}`,
      };
      T.pickup_events.push({ id: `pe-${seq++}`, pickup_id: r.id, status: a.p_status, summary: label[a.p_status], actor_name: ACTOR, created_at: stamp() });
    }
    return ok(null);
  },
  register_shipment: ({ p_order_id, p_carrier, p_code, p_url, p_eta }: any) => {
    if (!['admin', 'tecnico', 'atendente'].includes(T.profiles.find((p) => p.id === me)?.role)) return fail('Não autorizado');
    const o = T.service_orders.find((x) => x.id === p_order_id);
    if (!o) return fail(`OS ${p_order_id} não encontrada`);
    if (!String(p_carrier ?? '').trim()) {
      const had = !!o.shipped_at;
      Object.assign(o, { shipping_carrier: null, shipping_tracking_code: null, shipping_tracking_url: null, shipped_at: null, delivery_eta: null });
      if (had) log('service', o.id, 'shipment', 'Envio desfeito');
      return ok(null);
    }
    if (p_url && !/^https:\/\/\S+$/i.test(p_url)) return fail('O link de rastreio deve começar com https://');
    const code = p_code ? String(p_code).replace(/\s+/g, '').toUpperCase() : null;
    Object.assign(o, { shipping_carrier: p_carrier, shipping_tracking_code: code, shipping_tracking_url: p_url ?? null, shipped_at: o.shipped_at ?? stamp(), delivery_eta: p_eta ?? null });
    log('service', o.id, 'shipment', `Enviado por ${p_carrier}${code ? ' · rastreio ' + code : ''}`, { carrier: p_carrier, code });
    return ok(null);
  },
  check_warranty: ({ p_serial, p_brand }: any) => {
    const norm = String(p_serial ?? '').replace(/\s+/g, '').toUpperCase();
    if (norm.length < 3) return ok([]);
    const today = new Date().toISOString().slice(0, 10);
    return ok(T.product_registrations
      .filter((r) => r.serial_norm === norm && r.status !== 'rejected' && (!p_brand || r.brand.toLowerCase() === String(p_brand).toLowerCase()))
      .map((r) => ({ brand: r.brand, model: r.model, state: r.status === 'pending' ? 'pending' : r.warranty_end >= today ? 'active' : 'expired', warranty_end: r.warranty_end })));
  },
  add_staff_member: ({ p_email, p_role }: any) => {
    if (!T.profiles.find((p) => p.id === me)?.is_master) return fail('Apenas administradores podem alterar perfis');
    const p = T.profiles.find((x) => x.email?.toLowerCase() === String(p_email).trim().toLowerCase());
    if (!p) return fail(`Nenhuma conta com o e-mail ${p_email}. A pessoa precisa criar a conta antes.`);
    p.role = p_role; p.is_master = p_role === 'admin';
    return ok(p.id);
  },

  // ----- Fase 7: pedidos de peças de garantia -----
  create_part_request: ({ p_order_id, p_items, p_portal_ref, p_notes }: any) => {
    if (!T.service_orders.some((o) => o.id === p_order_id)) return fail(`OS ${p_order_id} não encontrada`);
    if (!Array.isArray(p_items) || p_items.length < 1 || p_items.length > 30) return fail('Informe de 1 a 30 peças');
    if (p_items.some((i: any) => !String(i.name ?? '').trim() || !(i.qty >= 1 && i.qty <= 999))) return fail('Cada peça precisa de nome (até 120 letras) e quantidade de 1 a 999');
    const id = `wp-${seq++}`;
    T.warranty_part_requests.push({
      id, order_id: p_order_id, portal_ref: p_portal_ref, status: 'requested', items: p_items, tracking_code: null, carrier: null, eta: null,
      notes: p_notes, requested_at: stamp(), approved_at: null, shipped_at: null, received_at: null, created_by_name: ACTOR,
    });
    log('service', p_order_id, 'parts', 'Peças de garantia solicitadas: ' + p_items.map((i: any) => `${i.qty}× ${i.name}`).join(', '));
    return ok(id);
  },
  update_part_request: ({ p_id, p_status, p_portal_ref, p_tracking, p_carrier, p_eta, p_notes }: any) => {
    const r = T.warranty_part_requests.find((x) => x.id === p_id);
    if (!r) return fail('Pedido não encontrado');
    const flow = ['requested', 'approved', 'shipped', 'received'];
    if (['received', 'cancelled'].includes(r.status) && p_status !== r.status) return fail('Pedido já finalizado: não dá para mudar o status');
    if (p_status !== 'cancelled' && flow.indexOf(p_status) < flow.indexOf(r.status)) return fail('O status não pode voltar atrás');
    const now = stamp();
    const changed = p_status !== r.status;
    Object.assign(r, {
      status: p_status, portal_ref: p_portal_ref, tracking_code: p_tracking, carrier: p_carrier, eta: p_eta, notes: p_notes,
      approved_at: r.approved_at ?? (['approved', 'shipped', 'received'].includes(p_status) ? now : null),
      shipped_at: r.shipped_at ?? (['shipped', 'received'].includes(p_status) ? now : null),
      received_at: r.received_at ?? (p_status === 'received' ? now : null),
    });
    if (changed) log('service', r.order_id, 'parts', `Pedido de peças${p_portal_ref ? ' ' + p_portal_ref : ''}: → ${p_status}`);
    return ok(null);
  },

  get_tracking_photos: ({ p_order_id, p_token }: any) => {
    const o = T.service_orders.find((x) => x.id === p_order_id && x.tracking_token === p_token);
    if (!o) return ok([]);
    return ok(T.repair_photos.filter((p) => p.order_id === o.id && p.visible_to_client && p.thumb).map((p) => ({
      caption: p.caption, at: p.created_at, step: T.repair_steps.find((s) => s.id === p.step_id)?.title ?? null, image: p.thumb,
    })));
  },

  // ----- Fase 24: prazos (SLA) -----
  order_status_since: () => {
    if (!['admin', 'tecnico', 'atendente'].includes(T.profiles.find((p) => p.id === me)?.role)) return ok([]);
    return ok(T.service_orders.filter((o) => o.status !== 'Entregue').map((o) => {
      const since = T.order_events.filter((e) => e.order_type === 'service' && e.order_id === o.id && (e.kind === 'created' || e.kind === 'status')).map((e) => e.created_at).sort().at(-1) ?? o.created_at;
      return { order_id: o.id, status: o.status, since };
    }));
  },
  save_sla_rule: ({ p_status, p_days }: any) => {
    if (T.profiles.find((p) => p.id === me)?.role !== 'admin') return fail('Só o administrador pode editar os prazos');
    if (p_days != null && (p_days < 1 || p_days > 90)) return fail('O prazo precisa ser de 1 a 90 dias');
    const row = T.sla_rules.find((r) => r.status === p_status);
    if (row) row.limit_days = p_days; else T.sla_rules.push({ status: p_status, limit_days: p_days });
    return ok(null);
  },
  reset_sla_rule: ({ p_status }: any) => {
    if (T.profiles.find((p) => p.id === me)?.role !== 'admin') return fail('Só o administrador pode editar os prazos');
    T.sla_rules = T.sla_rules.filter((r) => r.status !== p_status);
    return ok(null);
  },

  // ----- Fase 23: assinatura do cliente -----
  sign_order: ({ p_order_id, p_kind, p_signer_name, p_image, p_statement }: any) => {
    if (!['admin', 'tecnico', 'atendente'].includes(T.profiles.find((p) => p.id === me)?.role)) return fail('Sem permissão para coletar assinatura');
    if (!['entry', 'delivery'].includes(p_kind)) return fail('Tipo de assinatura inválido');
    const name = String(p_signer_name ?? '').trim();
    if (name.length < 2) return fail('Informe o nome de quem assina (2 a 120 letras)');
    if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(String(p_image ?? '')) || String(p_image).length < 400) return fail('Assinatura inválida ou vazia');
    const o = T.service_orders.find((x) => x.id === p_order_id);
    if (!o) return fail(`OS ${p_order_id} não encontrada`);
    if (o.status === 'Entregue') return fail(`OS ${p_order_id} já foi entregue: somente leitura.`);
    if (T.order_signatures.some((s) => s.order_id === p_order_id && s.kind === p_kind)) return fail(`Esta OS já tem a assinatura de ${p_kind === 'entry' ? 'entrada' : 'entrega'}. Peça a um administrador para removê-la se foi coletada por engano.`);
    const id = `sig-${seq++}`;
    T.order_signatures.push({ id, order_id: p_order_id, kind: p_kind, signer_name: name, statement: String(p_statement ?? '').slice(0, 600), image: p_image, image_hash: Array.from({ length: 64 }, (_, i) => ((i * 7 + name.length * 3 + seq) % 16).toString(16)).join(''), signed_by_name: ACTOR, created_at: stamp() });
    log('service', p_order_id, 'signature', `Assinatura de ${p_kind === 'entry' ? 'entrada' : 'entrega'} coletada: ${name}`, { kind: p_kind, signer: name });
    return ok(id);
  },
  remove_order_signature: ({ p_order_id, p_kind, p_reason }: any) => {
    if (T.profiles.find((p) => p.id === me)?.role !== 'admin') return fail('Só o administrador pode remover uma assinatura');
    if (String(p_reason ?? '').trim().length < 5) return fail('Explique o motivo (mínimo 5 letras)');
    if (T.service_orders.find((x) => x.id === p_order_id)?.status === 'Entregue') return fail(`OS ${p_order_id} já foi entregue: somente leitura.`);
    const before = T.order_signatures.length;
    T.order_signatures = T.order_signatures.filter((s) => !(s.order_id === p_order_id && s.kind === p_kind));
    if (T.order_signatures.length === before) return fail('Não há assinatura desse tipo nesta OS');
    log('service', p_order_id, 'signature', `Assinatura de ${p_kind === 'entry' ? 'entrada' : 'entrega'} removida: ${String(p_reason).trim()}`, { kind: p_kind, removed: true });
    return ok(null);
  },

  // ----- Fase 22: avisos ao cliente -----
  pending_customer_notices: ({ p_statuses }: any) => {
    if (!['admin', 'tecnico', 'atendente'].includes(T.profiles.find((p) => p.id === me)?.role)) return ok([]);
    const events = (id: string) => T.order_events.filter((e) => e.order_type === 'service' && e.order_id === id);
    return ok(T.service_orders.filter((o) => (p_statuses as string[]).includes(o.status)).map((o) => {
      const since = events(o.id).filter((e) => e.kind === 'created' || e.kind === 'status').map((e) => e.created_at).sort().at(-1) ?? o.created_at;
      const n = events(o.id).filter((e) => e.kind === 'notified' && e.data?.status === o.status).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
      return { order_id: o.id, status: o.status, since, notified: !!n && n.created_at >= since, last_notice_at: n?.created_at ?? null, last_notice_channel: n?.data?.channel ?? null, last_notice_by: n?.actor_name ?? null };
    }).sort((a, b) => a.since.localeCompare(b.since)));
  },
  save_message_template: ({ p_status, p_body }: any) => {
    if (T.profiles.find((p) => p.id === me)?.role !== 'admin') return fail('Só o administrador pode editar os textos das mensagens');
    const body = String(p_body ?? '').trim();
    if (body.length < 10 || body.length > 1000) return fail('O texto precisa ter de 10 a 1000 caracteres');
    const bad = [...body.matchAll(/\{([^}]*)\}/g)].map((m) => m[1]).find((v) => !['nome', 'modelo', 'os', 'link', 'tecnico'].includes(v));
    if (bad) return fail(`Variável desconhecida: {${bad}}. Use {nome}, {modelo}, {os}, {link} e {tecnico}`);
    const row = T.message_templates.find((r) => r.status === p_status);
    if (row) Object.assign(row, { body, updated_at: stamp() }); else T.message_templates.push({ status: p_status, body, updated_at: stamp(), updated_by_name: ACTOR });
    return ok(null);
  },
  reset_message_template: ({ p_status }: any) => {
    if (T.profiles.find((p) => p.id === me)?.role !== 'admin') return fail('Só o administrador pode editar os textos das mensagens');
    T.message_templates = T.message_templates.filter((r) => r.status !== p_status);
    return ok(null);
  },

  add_order_note: ({ p_order_type, p_order_id, p_kind, p_summary, p_data }: any) => {
    if (!['note', 'notified'].includes(p_kind)) return fail('Tipo de evento inválido: ' + p_kind);
    if (!String(p_summary ?? '').trim()) return fail('Texto vazio ou longo demais');
    log(p_order_type, p_order_id, p_kind, String(p_summary).trim(), p_data ?? {});
    return ok(null);
  },

  // ----- Fase 8: estoque real -----
  confirm_part_usage: ({ p_order_id, p_part_id, p_qty }: any) => confirmUsage(p_order_id, p_part_id, p_qty),
  confirm_all_part_usage: ({ p_order_id }: any) => {
    const pend = new Map<string, number>();
    T.service_order_items.filter((i) => i.service_order_id === p_order_id).forEach((i) => pend.set(i.part_id, (pend.get(i.part_id) ?? 0) + Number(i.quantity) - Number(i.consumed_qty ?? 0)));
    for (const [partId, q] of pend) {
      const p = T.parts.find((x) => x.id === partId);
      if (q > 0 && (!p || Number(p.quantity) < q)) return fail(`Saldo insuficiente de ${p?.name} (${p?.code}): saldo ${p?.quantity}, precisa de ${q}`);
    }
    let n = 0;
    for (const [partId, q] of pend) if (q > 0) { const r = confirmUsage(p_order_id, partId, q); if (r.error) return r; n++; }
    return ok(n);
  },
  unconfirm_part_usage: ({ p_order_id, p_part_id, p_qty, p_note }: any) => {
    if (!['admin', 'tecnico'].includes(roleNow() ?? '')) return fail('Seu perfil não desfaz confirmação de peças');
    const o = T.service_orders.find((x) => x.id === p_order_id);
    if (!o) return fail(`OS ${p_order_id} não encontrada`);
    if (['Pronto', 'Entregue', 'Devolução'].includes(o.status)) return fail(`A OS está ${String(o.status).toLowerCase()}: volte o status para "Em Reparo" antes de desfazer a confirmação`);
    const rows = T.service_order_items.filter((i) => i.service_order_id === p_order_id && i.part_id === p_part_id);
    const used = rows.reduce((s, i) => s + Number(i.consumed_qty ?? 0), 0);
    if (!(p_qty >= 1)) return fail('Quantidade inválida');
    if (p_qty > used) return fail(`Só há ${used} unidade(s) confirmada(s) dessa peça`);
    let left = p_qty;
    for (const r of [...rows].reverse()) { const take = Math.min(Number(r.consumed_qty ?? 0), left); r.consumed_qty = Number(r.consumed_qty ?? 0) - take; left -= take; }
    const part = T.parts.find((x) => x.id === p_part_id);
    bump(p_part_id, +p_qty, 'return', p_order_id, p_note?.trim() || 'Confirmação desfeita na bancada');
    log('service', p_order_id, 'stock', `Peça devolvida ao estoque: ${p_qty}× ${part?.name} (${part?.code})`);
    return ok(Number(part?.quantity));
  },
  adjust_stock: ({ p_part_id, p_new_qty, p_note }: any) => {
    if (!['admin', 'tecnico', 'almoxarife'].includes(roleNow() ?? '')) return fail('Seu perfil não ajusta o estoque');
    if (!(Number.isInteger(p_new_qty) && p_new_qty >= 0)) return fail('Informe uma quantidade válida (zero ou mais)');
    if (String(p_note ?? '').trim().length < 3) return fail('Informe o motivo do ajuste');
    const p = T.parts.find((x) => x.id === p_part_id);
    if (!p) return fail('Peça não encontrada');
    setQty(p_part_id, p_new_qty, 'manual', undefined, String(p_note).trim());
    return ok(p_new_qty);
  },
  receive_goods: (a: any) => receiveGoods(a),
  void_goods_receipt: ({ p_id, p_reason }: any) => {
    if (roleNow() !== 'admin') return fail('Apenas o administrador estorna recebimentos');
    if (String(p_reason ?? '').trim().length < 3) return fail('Informe o motivo do estorno');
    const r = T.goods_receipts.find((x) => x.id === p_id);
    if (!r) return fail('Recebimento não encontrado');
    if (r.voided_at) return fail('Este recebimento já foi estornado');
    const items = T.goods_receipt_items.filter((i) => i.receipt_id === p_id && i.part_id);
    for (const i of items) {
      const p = T.parts.find((x) => x.id === i.part_id);
      if (p && Number(p.quantity) < i.qty) return fail('Não dá para estornar: parte das peças já foi usada (saldo menor que a entrada)');
    }
    items.forEach((i) => bump(i.part_id, -i.qty, 'receipt_void', r.number, 'Estorno: ' + String(p_reason).trim()));
    Object.assign(r, { voided_at: stamp(), voided_by_name: ACTOR, void_reason: String(p_reason).trim() });
    return ok(null);
  },

  apply_repair_template: ({ p_order_id, p_template_id, p_replace }: any) => {
    const tpl = T.repair_templates.find((t) => t.id === p_template_id);
    if (!tpl) return fail('Roteiro não encontrado');
    if (!T.service_orders.some((o) => o.id === p_order_id)) return fail(`OS ${p_order_id} não encontrada`);
    if (p_replace) T.repair_steps = T.repair_steps.filter((s) => s.order_id !== p_order_id);
    else if (T.repair_steps.some((s) => s.order_id === p_order_id)) return fail('A OS já tem etapas');
    const start = Math.max(0, ...T.repair_steps.filter((s) => s.order_id === p_order_id).map((s) => s.position));
    const steps = (tpl.steps as any[]).filter((s) => String(s.title ?? '').trim());
    steps.forEach((s, i) => T.repair_steps.push({
      id: `st-${seq++}`, order_id: p_order_id, position: start + i + 1, phase: s.phase || 'Reparo', title: s.title, hint: s.hint ?? null,
      required: s.required !== false, visible_to_client: s.visible !== false, done: false, done_at: null, done_by: null, done_by_name: null,
      note: null, created_at: stamp(),
    }));
    log('service', p_order_id, 'steps', `Roteiro aplicado: ${tpl.name} (${steps.length} etapas)`);
    return ok(steps.length);
  },

  apply_stock_count: ({ p_counts, p_note }: any) => {
    let adjusted = 0;
    for (const c of p_counts as { part_id: string; counted: number }[]) {
      if (!(c.counted >= 0)) return fail('Quantidade contada inválida');
      const p = T.parts.find((x) => x.id === c.part_id);
      if (p && Number(p.quantity) !== c.counted) { setQty(c.part_id, c.counted, 'count', undefined, p_note || 'Contagem de inventário'); adjusted++; }
    }
    return ok(adjusted);
  },

  // ---- Espaço usado (fotos) ----
  storage_usage: () => {
    if (roleNow() !== 'admin') return fail('Apenas administradores veem o uso de espaço');
    const sz = (f: any) => Number(f.metadata?.size) || 0;
    const photoBytes = T.repair_photos.length * 118_000 + files.filter((f) => /^OS-/.test(f.name)).reduce((n, f) => n + sz(f), 0);
    return ok({
      db_bytes: 41_300_000 + T.repair_photos.length * 6_000,
      buckets: [
        { bucket: 'repair-photos', files: T.repair_photos.length, bytes: photoBytes },
        { bucket: 'payment-proofs', files: 3, bytes: 612_000 },
      ],
      photo_rows: T.repair_photos.length,
      photo_thumb_bytes: T.repair_photos.reduce((n: number, p: any) => n + String(p.thumb || '').length, 0),
    });
  },
  old_order_photos: ({ p_days }: any) => {
    if (roleNow() !== 'admin') return fail('Apenas administradores podem limpar fotos');
    if (!(p_days >= 30)) return fail('Informe pelo menos 30 dias');
    const cut = Date.now() - p_days * 86_400_000;
    const ids = new Set(T.service_orders.filter((o) => o.status === 'Entregue' && new Date(o.entry_date).getTime() < cut).map((o) => o.id));
    const rows = T.repair_photos.filter((p) => ids.has(p.order_id));
    return ok({ count: rows.length, bytes: rows.length * 118_000, paths: rows.map((p) => p.path) });
  },
  purge_old_order_photos: ({ p_days }: any) => {
    if (roleNow() !== 'admin') return fail('Apenas administradores podem limpar fotos');
    const cut = Date.now() - p_days * 86_400_000;
    const ids = new Set(T.service_orders.filter((o) => o.status === 'Entregue' && new Date(o.entry_date).getTime() < cut).map((o) => o.id));
    const before = T.repair_photos.length;
    T.repair_photos = T.repair_photos.filter((p) => !ids.has(p.order_id));
    return ok(before - T.repair_photos.length);
  },

  // ---- Reservas do estoque (só peça e quantidade, sem cliente) ----
  stock_reservations: () => {
    if (!isStockStaffNow()) return fail('Apenas a equipe do estoque vê as reservas');
    const open = (s: string) => !['Entregue', 'Devolução'].includes(s);
    const os = T.service_orders.filter((o) => open(o.status)).map((o) => ({
      kind: 'os', id: o.id, status: o.status,
      items: T.service_order_items.filter((i) => i.service_order_id === o.id && i.quantity - (i.consumed_qty ?? 0) > 0).map((i) => ({ part_id: i.part_id, qty: i.quantity - (i.consumed_qty ?? 0) })),
    })).filter((d) => d.items.length);
    const oc = T.purchase_orders.filter((o) => o.status === 'Pendente' && !o.stock_deducted).map((o) => ({
      kind: 'oc', id: o.id, status: o.status,
      items: T.purchase_order_items.filter((i) => i.purchase_order_id === o.id && i.quantity > 0).map((i) => ({ part_id: i.part_id, qty: i.quantity })),
    })).filter((d) => d.items.length);
    return ok([...os, ...oc]);
  },

  // ---- Painel da TV ----
  tv_settings: () => {
    if (roleNow() !== 'admin') return fail('Apenas administradores gerenciam o painel da TV');
    return ok({ ...tv });
  },
  tv_set_enabled: ({ p_enabled }: any) => {
    if (roleNow() !== 'admin') return fail('Apenas administradores gerenciam o painel da TV');
    tv.enabled = !!p_enabled;
    return ok({ ...tv });
  },
  tv_rotate_token: () => {
    if (roleNow() !== 'admin') return fail('Apenas administradores gerenciam o painel da TV');
    tv.token = crypto.randomUUID();
    return ok({ ...tv });
  },
  // ---- Convites de acesso da equipe (no demo o código fica em memória; no banco só o hash) ----
  create_staff_invite: ({ p_role, p_email, p_name, p_days }: any) => {
    if (roleNow() !== 'admin') return fail('Apenas administradores podem convidar');
    if (!['admin', 'tecnico', 'atendente', 'almoxarife'].includes(p_role)) return fail(`Perfil inválido: ${p_role}`);
    const email = String(p_email ?? '').trim().toLowerCase() || null;
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail('E-mail inválido');
    if (email && T.profiles.some((p) => p.email?.toLowerCase() === email && ['admin', 'tecnico', 'atendente', 'almoxarife'].includes(p.role))) return fail('Este e-mail já faz parte da equipe.');
    const days = Math.max(1, Math.min(Number(p_days) || 7, 30));
    const inv = {
      id: crypto.randomUUID(), token: crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, ''),
      role: p_role, email, name: String(p_name ?? '').trim() || null,
      created_at: stamp(), expires_at: new Date(Date.now() + days * 86_400_000).toISOString(), used_at: null as string | null, used_by: null as string | null, revoked_at: null as string | null,
    };
    invites.unshift(inv);
    return ok({ id: inv.id, token: inv.token, role: inv.role, email: inv.email, name: inv.name, expires_at: inv.expires_at });
  },
  list_staff_invites: () => {
    if (roleNow() !== 'admin') return fail('Apenas administradores podem ver convites');
    return ok(invites.map((i) => ({ id: i.id, role: i.role, email: i.email, name: i.name, state: inviteState(i), created_at: i.created_at, expires_at: i.expires_at, used_at: i.used_at, used_by: i.used_by ?? '' })));
  },
  revoke_staff_invite: ({ p_id }: any) => {
    if (roleNow() !== 'admin') return fail('Apenas administradores podem cancelar convites');
    const i = invites.find((x) => x.id === p_id && !x.used_at && !x.revoked_at);
    if (!i) return fail('Convite não encontrado ou já utilizado');
    i.revoked_at = stamp();
    return ok(true);
  },
  invite_info: ({ p_token }: any) => {
    const i = invites.find((x) => x.token === p_token);
    if (!i) return ok({ valid: false, reason: 'not_found' });
    const s = inviteState(i);
    return ok(s === 'pending' ? { valid: true, role: i.role, email: i.email, name: i.name, expires_at: i.expires_at } : { valid: false, reason: s });
  },
  accept_staff_invite: ({ p_token }: any) => {
    const i = invites.find((x) => x.token === p_token);
    if (!i || inviteState(i) !== 'pending') return fail('Convite inválido, usado ou expirado. Peça um novo ao administrador.');
    if (i.email && i.email !== ACTOR.toLowerCase()) return fail(`Este convite é para outro e-mail (${i.email}).`);
    const p = T.profiles.find((x) => x.id === me);
    if (p) { p.role = i.role; p.is_master = i.role === 'admin'; }
    i.used_at = stamp(); i.used_by = ACTOR;
    return ok(i.role);
  },

  tv_board_data: ({ p_token }: any) => {
    if (!tv.enabled || p_token !== tv.token) return ok(null);
    const first = (s: string) => {
      const base = String(s || 'Técnico').split('@')[0].trim().split(' ')[0];
      return base.charAt(0).toUpperCase() + base.slice(1).toLowerCase();
    };
    const queue = T.service_orders
      .filter((o) => !['Entregue', 'Devolução'].includes(o.status))
      .sort((a, b) => String(a.entry_date).localeCompare(String(b.entry_date)))
      .map((o) => ({ id: o.id, model: o.model, status: o.status, entry_date: o.entry_date, approved_at: o.approved_at ?? null, warranty: o.service_type === 'Warranty' }));
    const cutoff = Date.now() - 14 * 86_400_000;
    const team = T.profiles
      .filter((p) => p.role === 'tecnico' || T.work_sessions.some((w) => w.user_id === p.id && new Date(w.started_at).getTime() > cutoff))
      .map((p) => {
        const w = T.work_sessions.find((x) => x.user_id === p.id && !x.ended_at);
        const o = w ? T.service_orders.find((x) => x.id === w.order_id) : undefined;
        const steps = w ? T.repair_steps.filter((s) => s.order_id === w.order_id).sort((a, b) => a.position - b.position) : [];
        const cur = steps.find((s) => !s.done && s.visible_to_client);
        return {
          name: first(p.full_name || p.email), order_id: w?.order_id ?? null, model: o?.model ?? null, started_at: w?.started_at ?? null,
          step_phase: cur?.phase ?? null, step_title: cur?.title ?? null,
          steps_done: steps.filter((s) => s.done).length, steps_total: steps.length,
        };
      })
      .sort((a, b) => Number(!!b.order_id) - Number(!!a.order_id) || a.name.localeCompare(b.name));
    return ok({ generated_at: new Date().toISOString(), queue, team });
  },

  get_tracking_order: ({ p_order_id, p_token }: any) => {
    const o = T.service_orders.find((x) => x.id === p_order_id && x.tracking_token === p_token);
    if (!o) return ok(null);
    const items = T.service_order_items
      .filter((i) => i.service_order_id === o.id)
      .map((i) => {
        const p = T.parts.find((x) => x.id === i.part_id);
        return { quantity: i.quantity, unit_price: i.unit_price, part_name: p?.name, part_code: p?.code };
      });
    const steps = T.repair_steps
      .filter((s) => s.order_id === o.id && s.visible_to_client)
      .sort((a, b) => a.position - b.position)
      .map((s) => ({ phase: s.phase, title: s.title, done: s.done, done_at: s.done_at })); // sem nota interna nem autor
    const history = T.order_events
      .filter((e) => e.order_type === 'service' && e.order_id === o.id && e.kind === 'status')
      .sort((a, b) => (a.created_at > b.created_at ? 1 : -1))
      .map((e) => ({ status: e.data?.to, at: e.created_at }));
    const { client_id, tracking_token, payment_method, payment_proof_url, shipping_tracking_code, shipping_tracking_url, ...order } = o;
    // O banco real expõe o envio como shipping_code / shipping_url.
    return ok({ order: { ...order, shipping_code: shipping_tracking_code, shipping_url: shipping_tracking_url }, items, steps, history, settings: T.settings[0] });
  },
  update_order_status_public: ({ p_order_id, p_token, p_new_status }: any) => {
    const o = T.service_orders.find((x) => x.id === p_order_id && x.tracking_token === p_token);
    if (!o || o.status !== 'Aguardando Aprovação' || !['Aguardando Manutenção', 'Em Reparo', 'Devolução'].includes(p_new_status)) return ok(false);
    const before = { ...o };
    o.status = p_new_status === 'Devolução' ? 'Devolução' : 'Aguardando Manutenção';
    if (o.status === 'Aguardando Manutenção') o.approved_at = stamp();
    log('service', o.id, 'status', `Status: ${before.status} → ${o.status}`, { from: before.status, to: o.status });
    return ok(true);
  },
});

// Armazenamento de arquivos (Nuvem e comprovantes), só em memória.
const files = [...seed.storageFiles];
/** Nota fiscal de exemplo para os cadastros do seed (que não têm arquivo de verdade). */
const demoInvoice = (name: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="260"><rect width="400" height="260" fill="#fff" stroke="#ccc"/><text x="20" y="50" font-family="sans-serif" font-size="20" fill="#222">NOTA FISCAL (exemplo)</text><text x="20" y="90" font-family="sans-serif" font-size="13" fill="#666">${name.split('/').pop()}</text></svg>`)}`;
const uploadedNames = new Set<string>(); // notas enviadas nesta sessão (o banco confere que o arquivo existe)
const uploaded = new Map<string, string>(); // arquivo enviado nesta sessão → link local para exibir
const bucket = () => ({
  list: async () => ({ data: files, error: null }),
  upload: async (name: string, file: File) => {
    if (file instanceof Blob) uploaded.set(name, URL.createObjectURL(file));
    uploadedNames.add(name);
    files.unshift({ name, id: `f${files.length + 1}`, created_at: new Date().toISOString(), metadata: { size: file.size, mimetype: file.type } });
    return { data: { path: name }, error: null };
  },
  remove: async (names: string[]) => {
    names.forEach((n) => { const i = files.findIndex((f) => f.name === n); if (i >= 0) files.splice(i, 1); uploaded.delete(n); });
    return { data: null, error: null };
  },
  download: async () => ({ data: new Blob(['demo']), error: null }),
  createSignedUrl: async (name: string) => ({
    data: { signedUrl: uploaded.get(name) ?? T.repair_photos.find((p) => p.path === name)?.thumb ?? demoInvoice(name) },
    error: null,
  }),
  getPublicUrl: (name: string) => ({ data: { publicUrl: uploaded.get(name) ?? `about:blank#${name}` } }),
});

export const supabase = Object.assign(fake.client, { storage: { from: bucket } });

// Só no demo: permite simular uma alteração feita por outra pessoa (no console: __demoLive('service_orders', { id: 'OS-2026-0004' })).
(globalThis as any).__demoLive = (table: string, row: Record<string, unknown>, eventType = 'UPDATE') =>
  fake.emitRealtime(table, { eventType: eventType as 'UPDATE', new: eventType === 'DELETE' ? undefined : row, old: eventType === 'DELETE' ? row : undefined });
(globalThis as any).__demoTables = fake.tables;
