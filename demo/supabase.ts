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
});

// "Entrar como" (menu lateral): troca de pessoa/perfil para testar o que cada um vê.
const DEMO_USERS: Record<string, { email: string; name: string }> = {
  'demo-user': { email: 'demo@mci.example', name: 'Técnico Demo' },
  'demo-tec': { email: 'carlos@mci.example', name: 'Carlos Técnico' },
  'demo-bal': { email: 'ana@mci.example', name: 'Ana (balcão)' },
  'demo-cli': { email: 'marina@cliente.example', name: 'Marina Albuquerque' },
};
const asId = (typeof localStorage !== 'undefined' && localStorage.getItem('mci-demo-as')) || 'demo-user';
const me = DEMO_USERS[asId] ? asId : 'demo-user';
fake.signedInAs(DEMO_USERS[me].email, DEMO_USERS[me].name, me);

const T = fake.tables;
const ACTOR = DEMO_USERS[me].email;
const ok = (data: unknown = true) => ({ data, error: null });
const fail = (message: string) => ({ data: null, error: { message } });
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
      log('service', after!.order_id, 'photo', `Foto anexada${after!.caption ? ': ' + after!.caption : ''}`, { photo_id: after!.id });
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
  const old = T[table].filter((i) => i[fk] === id) as Item[];
  if (order.stock_deducted) {
    // ajusta o estoque pela diferença, como a função do banco
    old.forEach((i) => bump(i.part_id, +i.quantity, reason, id, 'Itens alterados'));
    items.forEach((i) => bump(i.part_id, -i.quantity, reason, id, 'Itens alterados'));
  }
  T[table] = T[table].filter((i) => i[fk] !== id);
  items.forEach((i, n) => T[table].push({ id: `${id}-${Date.now()}-${n}`, [fk]: id, ...i }));
  if (signature(old) !== signature(items)) log(type, id, 'items', `Peças/itens atualizados (${items.length} linha(s))`);
  return ok(null);
}

function deduct(table: string, fk: string, parent: string, id: string) {
  const order = T[parent].find((o) => o.id === id);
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
  const deducted = !!order.stock_deducted;
  if (deducted) T[table].filter((i) => i[fk] === id).forEach((i) => bump(i.part_id, +i.quantity, 'return', id, type === 'service' ? 'OS excluída' : 'Venda excluída'));
  T[table] = T[table].filter((i) => i[fk] !== id);
  T[parent] = T[parent].filter((o) => o.id !== id);
  if (type === 'service') T.repair_steps = T.repair_steps.filter((s) => s.order_id !== id);
  const label = type === 'service' ? 'OS' : 'Venda';
  log(type, id, 'deleted', deducted ? `${label} excluída (peças devolvidas ao estoque)` : `${label} excluída`);
  return ok(deducted);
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

  add_order_note: ({ p_order_type, p_order_id, p_kind, p_summary, p_data }: any) => {
    if (!['note', 'notified'].includes(p_kind)) return fail('Tipo de evento inválido: ' + p_kind);
    if (!String(p_summary ?? '').trim()) return fail('Texto vazio ou longo demais');
    log(p_order_type, p_order_id, p_kind, String(p_summary).trim(), p_data ?? {});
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
    const { client_id, tracking_token, payment_method, payment_proof_url, ...order } = o;
    return ok({ order, items, steps, history, settings: T.settings[0] });
  },
  update_order_status_public: ({ p_order_id, p_token, p_new_status }: any) => {
    const o = T.service_orders.find((x) => x.id === p_order_id && x.tracking_token === p_token);
    if (!o || o.status !== 'Aguardando Aprovação' || !['Em Reparo', 'Devolução'].includes(p_new_status)) return ok(false);
    const before = { ...o };
    o.status = p_new_status;
    log('service', o.id, 'status', `Status: ${before.status} → ${o.status}`, { from: before.status, to: o.status });
    if (p_new_status === 'Em Reparo') deduct('service_order_items', 'service_order_id', 'service_orders', o.id);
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
    names.forEach((n) => { const i = files.findIndex((f) => f.name === n); if (i >= 0) files.splice(i, 1); });
    return { data: null, error: null };
  },
  download: async () => ({ data: new Blob(['demo']), error: null }),
  createSignedUrl: async (name: string) => ({
    data: { signedUrl: uploaded.get(name) ?? T.repair_photos.find((p) => p.path === name)?.thumb ?? demoInvoice(name) },
    error: null,
  }),
  getPublicUrl: (name: string) => ({ data: { publicUrl: `about:blank#${name}` } }),
});

export const supabase = Object.assign(fake.client, { storage: { from: bucket } });
