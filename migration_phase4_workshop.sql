-- =============================================================================
-- FASE 4 — Bancada do técnico, histórico/auditoria e estoque avançado
--
-- Rode UMA vez no SQL Editor do Supabase, DEPOIS da migration_phase0. É
-- idempotente (pode repetir).
--
-- O que entra:
--   1. order_events     — histórico imutável de cada OS/OC (quem, o quê, quando).
--                         Preenchido por gatilhos: ninguém consegue esquecer de logar.
--   2. stock_movements  — extrato de cada peça (entrada, baixa, devolução,
--                         ajuste, contagem). Também por gatilho, então cobre
--                         edição manual, importações e as funções de baixa.
--   3. Exclusão de OS/OC devolve ao estoque as peças que já tinham sido baixadas.
--   4. repair_templates / repair_steps — roteiro passo a passo do conserto, com
--                         check por etapa. Fica visível ao cliente no rastreio.
--   5. Contagem de inventário em lote (apply_stock_count).
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 0. Quem está agindo (para o histórico)
-- -----------------------------------------------------------------------------
create or replace function public.current_actor_name()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select p.email from public.profiles p where p.id = auth.uid()),
    auth.jwt() ->> 'email',
    'sistema'
  );
$$;

-- -----------------------------------------------------------------------------
-- 1. Histórico / auditoria
-- -----------------------------------------------------------------------------
create table if not exists public.order_events (
  id          uuid primary key default gen_random_uuid(),
  order_type  text not null check (order_type in ('service', 'purchase')),
  order_id    text not null,            -- sem FK: o histórico sobrevive à exclusão
  kind        text not null,            -- created | status | edited | items | step | steps | stock | deleted | note | notified
  summary     text not null,
  data        jsonb not null default '{}'::jsonb,
  actor_id    uuid default auth.uid(),
  actor_name  text default public.current_actor_name(),
  created_at  timestamptz not null default clock_timestamp()
);
create index if not exists order_events_order_idx
  on public.order_events (order_type, order_id, created_at desc);

alter table public.order_events enable row level security;
drop policy if exists "authenticated_read" on public.order_events;
create policy "authenticated_read" on public.order_events for select to authenticated using (true);
-- Imutável pelo cliente: só leitura. Quem escreve são os gatilhos/funções abaixo.
revoke insert, update, delete on public.order_events from anon, authenticated;

create or replace function public.log_event(
  p_type text, p_id text, p_kind text, p_summary text, p_data jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.order_events (order_type, order_id, kind, summary, data)
  values (p_type, p_id, p_kind, p_summary, coalesce(p_data, '{}'::jsonb));
$$;
revoke all on function public.log_event(text, text, text, text, jsonb) from public, anon, authenticated;

-- Anotações livres do técnico e registro de mensagens enviadas ao cliente.
create or replace function public.add_order_note(
  p_order_type text, p_order_id text, p_kind text, p_summary text, p_data jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Não autenticado' using errcode = '28000';
  end if;
  if p_kind not in ('note', 'notified') then
    raise exception 'Tipo de evento inválido: %', p_kind using errcode = '22023';
  end if;
  if p_order_type not in ('service', 'purchase') then
    raise exception 'Tipo de documento inválido' using errcode = '22023';
  end if;
  if coalesce(btrim(p_summary), '') = '' or char_length(p_summary) > 2000 then
    raise exception 'Texto vazio ou longo demais' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.service_orders where p_order_type = 'service' and id = p_order_id
    union all
    select 1 from public.purchase_orders where p_order_type = 'purchase' and id = p_order_id
  ) then
    raise exception 'Documento % não encontrado', p_order_id using errcode = 'P0002';
  end if;

  perform public.log_event(p_order_type, p_order_id, p_kind, btrim(p_summary), p_data);
end;
$$;

-- Gatilho da OS ---------------------------------------------------------------
create or replace function public.trg_service_order_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_changed text[] := '{}';
begin
  if tg_op = 'INSERT' then
    perform public.log_event('service', new.id, 'created', 'OS criada',
      jsonb_build_object('model', new.model, 'status', new.status, 'service_type', new.service_type));
    return null;
  end if;

  if tg_op = 'DELETE' then
    perform public.log_event('service', old.id, 'deleted',
      case when coalesce(old.stock_deducted, false)
           then 'OS excluída (peças devolvidas ao estoque)' else 'OS excluída' end,
      jsonb_build_object('model', old.model, 'status', old.status));
    return null;
  end if;

  if new.status is distinct from old.status then
    perform public.log_event('service', new.id, 'status',
      format('Status: %s → %s', old.status, new.status),
      jsonb_build_object('from', old.status, 'to', new.status));
  end if;

  if new.model              is distinct from old.model              then v_changed := array_append(v_changed, 'modelo'::text); end if;
  if new.serial_number      is distinct from old.serial_number      then v_changed := array_append(v_changed, 'nº de série'::text); end if;
  if new.condition          is distinct from old.condition          then v_changed := array_append(v_changed, 'estado físico'::text); end if;
  if new.fault_description  is distinct from old.fault_description  then v_changed := array_append(v_changed, 'defeito'::text); end if;
  if new.service_type       is distinct from old.service_type       then v_changed := array_append(v_changed, 'tipo de serviço'::text); end if;
  if new.labor_cost         is distinct from old.labor_cost         then v_changed := array_append(v_changed, 'mão de obra'::text); end if;
  if new.labor_description  is distinct from old.labor_description  then v_changed := array_append(v_changed, 'descrição do serviço'::text); end if;
  if new.shipping_cost      is distinct from old.shipping_cost      then v_changed := array_append(v_changed, 'frete'::text); end if;
  if new.discount           is distinct from old.discount           then v_changed := array_append(v_changed, 'desconto'::text); end if;
  if new.payment_method     is distinct from old.payment_method     then v_changed := array_append(v_changed, 'forma de pagamento'::text); end if;
  if new.invoice_number     is distinct from old.invoice_number     then v_changed := array_append(v_changed, 'nota fiscal'::text); end if;
  if new.technical_report   is distinct from old.technical_report   then v_changed := array_append(v_changed, 'laudo técnico'::text); end if;

  if array_length(v_changed, 1) > 0 then
    perform public.log_event('service', new.id, 'edited',
      'Editou: ' || array_to_string(v_changed, ', '),
      jsonb_build_object('fields', to_jsonb(v_changed)));
  end if;
  return null;
end;
$$;

drop trigger if exists service_order_audit on public.service_orders;
create trigger service_order_audit
  after insert or update or delete on public.service_orders
  for each row execute function public.trg_service_order_audit();

-- Gatilho da OC ---------------------------------------------------------------
create or replace function public.trg_purchase_order_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_changed text[] := '{}';
begin
  if tg_op = 'INSERT' then
    perform public.log_event('purchase', new.id, 'created', 'Venda criada',
      jsonb_build_object('status', new.status, 'total', new.total_amount));
    return null;
  end if;

  if tg_op = 'DELETE' then
    perform public.log_event('purchase', old.id, 'deleted',
      case when coalesce(old.stock_deducted, false)
           then 'Venda excluída (peças devolvidas ao estoque)' else 'Venda excluída' end,
      jsonb_build_object('status', old.status, 'total', old.total_amount));
    return null;
  end if;

  if new.status is distinct from old.status then
    perform public.log_event('purchase', new.id, 'status',
      format('Status: %s → %s', old.status, new.status),
      jsonb_build_object('from', old.status, 'to', new.status));
  end if;

  if new.total_amount        is distinct from old.total_amount        then v_changed := array_append(v_changed, 'total'::text); end if;
  if new.payment_method      is distinct from old.payment_method      then v_changed := array_append(v_changed, 'forma de pagamento'::text); end if;
  if new.invoice_number      is distinct from old.invoice_number      then v_changed := array_append(v_changed, 'nota fiscal'::text); end if;
  if new.discount_percentage is distinct from old.discount_percentage then v_changed := array_append(v_changed, 'desconto'::text); end if;
  if new.shipping_cost       is distinct from old.shipping_cost       then v_changed := array_append(v_changed, 'frete'::text); end if;

  if array_length(v_changed, 1) > 0 then
    perform public.log_event('purchase', new.id, 'edited',
      'Editou: ' || array_to_string(v_changed, ', '),
      jsonb_build_object('fields', to_jsonb(v_changed)));
  end if;
  return null;
end;
$$;

drop trigger if exists purchase_order_audit on public.purchase_orders;
create trigger purchase_order_audit
  after insert or update or delete on public.purchase_orders
  for each row execute function public.trg_purchase_order_audit();

-- -----------------------------------------------------------------------------
-- 2. Extrato de estoque
-- -----------------------------------------------------------------------------
create table if not exists public.stock_movements (
  id            uuid primary key default gen_random_uuid(),
  part_id       uuid not null,          -- sem FK: o extrato sobrevive à exclusão da peça
  part_name     text,
  part_code     text,
  delta         integer not null,
  balance_after integer not null,
  reason        text not null,          -- initial | manual | service_order | purchase_order | return | count
  ref_id        text,                   -- OS/OC de origem
  note          text,
  actor_id      uuid default auth.uid(),
  actor_name    text default public.current_actor_name(),
  created_at    timestamptz not null default clock_timestamp()
);
create index if not exists stock_movements_part_idx on public.stock_movements (part_id, created_at desc);
create index if not exists stock_movements_ref_idx  on public.stock_movements (ref_id);

alter table public.stock_movements enable row level security;
drop policy if exists "authenticated_read" on public.stock_movements;
create policy "authenticated_read" on public.stock_movements for select to authenticated using (true);
revoke insert, update, delete on public.stock_movements from anon, authenticated;

-- O motivo vem das funções abaixo via set_config (local à transação). Sem nada
-- definido, uma mudança direta na peça é "manual".
create or replace function public.trg_parts_stock_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reason text := nullif(current_setting('app.stock_reason', true), '');
  v_ref    text := nullif(current_setting('app.stock_ref', true), '');
  v_note   text := nullif(current_setting('app.stock_note', true), '');
  v_delta  integer;
begin
  if tg_op = 'INSERT' then
    v_delta := coalesce(new.quantity, 0);
    v_reason := coalesce(v_reason, 'initial');
  else
    v_delta := coalesce(new.quantity, 0) - coalesce(old.quantity, 0);
    v_reason := coalesce(v_reason, 'manual');
  end if;

  if v_delta <> 0 then
    insert into public.stock_movements (part_id, part_name, part_code, delta, balance_after, reason, ref_id, note)
    values (new.id, new.name, new.code, v_delta, coalesce(new.quantity, 0), v_reason, v_ref, v_note);
  end if;
  return null;
end;
$$;

drop trigger if exists parts_stock_audit on public.parts;
create trigger parts_stock_audit
  after insert or update of quantity on public.parts
  for each row execute function public.trg_parts_stock_audit();

-- -----------------------------------------------------------------------------
-- 3. Funções de estoque (substituem as da fase 0, agora com motivo e histórico)
-- -----------------------------------------------------------------------------
create or replace function public.deduct_service_order_stock(p_order_id text)
returns boolean
language plpgsql
set search_path = public
as $$
declare
  v_deducted boolean;
begin
  select stock_deducted into v_deducted
  from public.service_orders where id = p_order_id for update;

  if not found then
    raise exception 'OS % não encontrada', p_order_id using errcode = 'P0002';
  end if;
  if coalesce(v_deducted, false) then
    return false;
  end if;

  perform set_config('app.stock_reason', 'service_order', true);
  perform set_config('app.stock_ref', p_order_id, true);

  update public.parts p
  set quantity = coalesce(p.quantity, 0) - i.qty
  from (
    select part_id, sum(quantity)::int as qty
    from public.service_order_items
    where service_order_id = p_order_id and part_id is not null
    group by part_id
  ) i
  where p.id = i.part_id;

  update public.service_orders set stock_deducted = true where id = p_order_id;
  perform public.log_event('service', p_order_id, 'stock', 'Peças baixadas do estoque');
  return true;
end;
$$;

create or replace function public.deduct_purchase_order_stock(p_order_id text)
returns boolean
language plpgsql
set search_path = public
as $$
declare
  v_deducted boolean;
begin
  select stock_deducted into v_deducted
  from public.purchase_orders where id = p_order_id for update;

  if not found then
    raise exception 'OC % não encontrada', p_order_id using errcode = 'P0002';
  end if;
  if coalesce(v_deducted, false) then
    return false;
  end if;

  perform set_config('app.stock_reason', 'purchase_order', true);
  perform set_config('app.stock_ref', p_order_id, true);

  update public.parts p
  set quantity = coalesce(p.quantity, 0) - i.qty
  from (
    select part_id, sum(quantity)::int as qty
    from public.purchase_order_items
    where purchase_order_id = p_order_id and part_id is not null
    group by part_id
  ) i
  where p.id = i.part_id;

  update public.purchase_orders set stock_deducted = true where id = p_order_id;
  perform public.log_event('purchase', p_order_id, 'stock', 'Peças baixadas do estoque');
  return true;
end;
$$;

-- Troca de itens: ajusta estoque pela diferença e só registra no histórico
-- quando os itens realmente mudaram (o app chama isto a cada salvamento).
create or replace function public.replace_service_order_items(p_order_id text, p_items jsonb)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_deducted boolean;
  v_old jsonb;
  v_new jsonb;
  v_old_n int;
  v_new_n int;
begin
  p_items := coalesce(p_items, '[]'::jsonb);
  if jsonb_typeof(p_items) <> 'array' then
    raise exception 'p_items deve ser uma lista' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) e
    where coalesce((e->>'quantity')::int, 0) < 1
  ) then
    raise exception 'Quantidade inválida em um dos itens' using errcode = '22023';
  end if;

  select stock_deducted into v_deducted
  from public.service_orders where id = p_order_id for update;
  if not found then
    raise exception 'OS % não encontrada', p_order_id using errcode = 'P0002';
  end if;

  select coalesce(jsonb_agg(jsonb_build_array(part_id, quantity, round(unit_price, 2)) order by part_id, quantity, round(unit_price, 2)), '[]'::jsonb),
         count(*)
  into v_old, v_old_n
  from public.service_order_items where service_order_id = p_order_id;

  select coalesce(jsonb_agg(jsonb_build_array((e->>'part_id')::uuid, (e->>'quantity')::int, round((e->>'unit_price')::numeric, 2))
                            order by (e->>'part_id')::uuid, (e->>'quantity')::int, round((e->>'unit_price')::numeric, 2)), '[]'::jsonb),
         count(*)
  into v_new, v_new_n
  from jsonb_array_elements(p_items) e;

  if coalesce(v_deducted, false) then
    perform set_config('app.stock_reason', 'service_order', true);
    perform set_config('app.stock_ref', p_order_id, true);
    perform set_config('app.stock_note', 'Itens da OS alterados', true);

    with old_i as (
      select part_id, sum(quantity)::int as q
      from public.service_order_items
      where service_order_id = p_order_id and part_id is not null
      group by part_id
    ), new_i as (
      select (e->>'part_id')::uuid as part_id, sum((e->>'quantity')::int)::int as q
      from jsonb_array_elements(p_items) e
      group by 1
    ), delta as (
      select coalesce(n.part_id, o.part_id) as part_id,
             coalesce(n.q, 0) - coalesce(o.q, 0) as d
      from new_i n full join old_i o on o.part_id = n.part_id
    )
    update public.parts pt
    set quantity = coalesce(pt.quantity, 0) - delta.d
    from delta
    where pt.id = delta.part_id and delta.d <> 0;
  end if;

  delete from public.service_order_items where service_order_id = p_order_id;

  insert into public.service_order_items (service_order_id, part_id, quantity, unit_price)
  select p_order_id,
         (e->>'part_id')::uuid,
         (e->>'quantity')::int,
         round((e->>'unit_price')::numeric, 2)
  from jsonb_array_elements(p_items) e;

  if v_old is distinct from v_new then
    perform public.log_event('service', p_order_id, 'items',
      format('Peças/itens atualizados (%s linha(s))', v_new_n),
      jsonb_build_object('before', v_old_n, 'after', v_new_n));
  end if;
end;
$$;

create or replace function public.replace_purchase_order_items(p_order_id text, p_items jsonb)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_deducted boolean;
  v_old jsonb;
  v_new jsonb;
  v_old_n int;
  v_new_n int;
begin
  p_items := coalesce(p_items, '[]'::jsonb);
  if jsonb_typeof(p_items) <> 'array' then
    raise exception 'p_items deve ser uma lista' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) e
    where coalesce((e->>'quantity')::int, 0) < 1
  ) then
    raise exception 'Quantidade inválida em um dos itens' using errcode = '22023';
  end if;

  select stock_deducted into v_deducted
  from public.purchase_orders where id = p_order_id for update;
  if not found then
    raise exception 'OC % não encontrada', p_order_id using errcode = 'P0002';
  end if;

  select coalesce(jsonb_agg(jsonb_build_array(part_id, quantity, round(unit_price, 2)) order by part_id, quantity, round(unit_price, 2)), '[]'::jsonb),
         count(*)
  into v_old, v_old_n
  from public.purchase_order_items where purchase_order_id = p_order_id;

  select coalesce(jsonb_agg(jsonb_build_array((e->>'part_id')::uuid, (e->>'quantity')::int, round((e->>'unit_price')::numeric, 2))
                            order by (e->>'part_id')::uuid, (e->>'quantity')::int, round((e->>'unit_price')::numeric, 2)), '[]'::jsonb),
         count(*)
  into v_new, v_new_n
  from jsonb_array_elements(p_items) e;

  if coalesce(v_deducted, false) then
    perform set_config('app.stock_reason', 'purchase_order', true);
    perform set_config('app.stock_ref', p_order_id, true);
    perform set_config('app.stock_note', 'Itens da venda alterados', true);

    with old_i as (
      select part_id, sum(quantity)::int as q
      from public.purchase_order_items
      where purchase_order_id = p_order_id and part_id is not null
      group by part_id
    ), new_i as (
      select (e->>'part_id')::uuid as part_id, sum((e->>'quantity')::int)::int as q
      from jsonb_array_elements(p_items) e
      group by 1
    ), delta as (
      select coalesce(n.part_id, o.part_id) as part_id,
             coalesce(n.q, 0) - coalesce(o.q, 0) as d
      from new_i n full join old_i o on o.part_id = n.part_id
    )
    update public.parts pt
    set quantity = coalesce(pt.quantity, 0) - delta.d
    from delta
    where pt.id = delta.part_id and delta.d <> 0;
  end if;

  delete from public.purchase_order_items where purchase_order_id = p_order_id;

  insert into public.purchase_order_items (purchase_order_id, part_id, quantity, unit_price)
  select p_order_id,
         (e->>'part_id')::uuid,
         (e->>'quantity')::int,
         round((e->>'unit_price')::numeric, 2)
  from jsonb_array_elements(p_items) e;

  if v_old is distinct from v_new then
    perform public.log_event('purchase', p_order_id, 'items',
      format('Itens atualizados (%s linha(s))', v_new_n),
      jsonb_build_object('before', v_old_n, 'after', v_new_n));
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Excluir OS/OC devolvendo ao estoque o que já tinha sido baixado
-- -----------------------------------------------------------------------------
create or replace function public.delete_service_order(p_order_id text)
returns boolean
language plpgsql
set search_path = public
as $$
declare
  v_deducted boolean;
begin
  select stock_deducted into v_deducted
  from public.service_orders where id = p_order_id for update;
  if not found then
    raise exception 'OS % não encontrada', p_order_id using errcode = 'P0002';
  end if;

  if coalesce(v_deducted, false) then
    perform set_config('app.stock_reason', 'return', true);
    perform set_config('app.stock_ref', p_order_id, true);
    perform set_config('app.stock_note', 'OS excluída', true);

    update public.parts p
    set quantity = coalesce(p.quantity, 0) + i.qty
    from (
      select part_id, sum(quantity)::int as qty
      from public.service_order_items
      where service_order_id = p_order_id and part_id is not null
      group by part_id
    ) i
    where p.id = i.part_id;
  end if;

  delete from public.service_order_items where service_order_id = p_order_id;
  delete from public.service_orders where id = p_order_id;  -- etapas saem por cascade
  return coalesce(v_deducted, false);
end;
$$;

create or replace function public.delete_purchase_order(p_order_id text)
returns boolean
language plpgsql
set search_path = public
as $$
declare
  v_deducted boolean;
begin
  select stock_deducted into v_deducted
  from public.purchase_orders where id = p_order_id for update;
  if not found then
    raise exception 'OC % não encontrada', p_order_id using errcode = 'P0002';
  end if;

  if coalesce(v_deducted, false) then
    perform set_config('app.stock_reason', 'return', true);
    perform set_config('app.stock_ref', p_order_id, true);
    perform set_config('app.stock_note', 'Venda excluída', true);

    update public.parts p
    set quantity = coalesce(p.quantity, 0) + i.qty
    from (
      select part_id, sum(quantity)::int as qty
      from public.purchase_order_items
      where purchase_order_id = p_order_id and part_id is not null
      group by part_id
    ) i
    where p.id = i.part_id;
  end if;

  delete from public.purchase_order_items where purchase_order_id = p_order_id;
  delete from public.purchase_orders where id = p_order_id;
  return coalesce(v_deducted, false);
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Contagem de inventário em lote: [{ "part_id": "...", "counted": 12 }, ...]
-- -----------------------------------------------------------------------------
create or replace function public.apply_stock_count(p_counts jsonb, p_note text default null)
returns integer
language plpgsql
set search_path = public
as $$
declare
  v_adjusted integer;
begin
  if jsonb_typeof(coalesce(p_counts, 'null'::jsonb)) <> 'array' then
    raise exception 'p_counts deve ser uma lista' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_counts) e
    where coalesce((e->>'counted')::int, -1) < 0
  ) then
    raise exception 'Quantidade contada inválida' using errcode = '22023';
  end if;

  perform set_config('app.stock_reason', 'count', true);
  perform set_config('app.stock_note', coalesce(nullif(btrim(p_note), ''), 'Contagem de inventário'), true);

  with c as (
    select (e->>'part_id')::uuid as part_id, (e->>'counted')::int as counted
    from jsonb_array_elements(p_counts) e
  ), upd as (
    update public.parts p
    set quantity = c.counted
    from c
    where p.id = c.part_id and coalesce(p.quantity, 0) <> c.counted
    returning 1
  )
  select count(*) into v_adjusted from upd;

  return v_adjusted;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Bancada: roteiros e etapas do conserto
-- -----------------------------------------------------------------------------
create table if not exists public.repair_templates (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  description text,
  -- [{ "phase": "Diagnóstico", "title": "...", "hint": "...", "required": true, "visible": true }]
  steps       jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.repair_steps (
  id                uuid primary key default gen_random_uuid(),
  order_id          text not null references public.service_orders(id) on delete cascade,
  position          integer not null,
  phase             text not null default 'Reparo',
  title             text not null,
  hint              text,
  required          boolean not null default true,
  visible_to_client boolean not null default true,
  done              boolean not null default false,
  done_at           timestamptz,
  done_by           uuid,
  done_by_name      text,
  note              text,   -- interna: nunca vai para o rastreio público
  created_at        timestamptz not null default now()
);
create index if not exists repair_steps_order_idx on public.repair_steps (order_id, position);

alter table public.repair_templates enable row level security;
alter table public.repair_steps     enable row level security;
drop policy if exists "authenticated_all" on public.repair_templates;
drop policy if exists "authenticated_all" on public.repair_steps;
create policy "authenticated_all" on public.repair_templates for all to authenticated using (true) with check (true);
create policy "authenticated_all" on public.repair_steps     for all to authenticated using (true) with check (true);

-- Carimba quem/quando concluiu e registra no histórico.
create or replace function public.trg_repair_step_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.done is distinct from old.done then
    if new.done then
      new.done_at := now();
      new.done_by := auth.uid();
      new.done_by_name := public.current_actor_name();
    else
      new.done_at := null;
      new.done_by := null;
      new.done_by_name := null;
    end if;
    perform public.log_event('service', new.order_id, 'step',
      (case when new.done then 'Concluiu: ' else 'Reabriu: ' end) || new.title,
      jsonb_build_object('step_id', new.id, 'phase', new.phase, 'done', new.done));
  end if;
  return new;
end;
$$;

drop trigger if exists repair_step_audit on public.repair_steps;
create trigger repair_step_audit
  before update on public.repair_steps
  for each row execute function public.trg_repair_step_audit();

-- Aplica um roteiro a uma OS. Com p_replace = false recusa se já houver etapas.
create or replace function public.apply_repair_template(
  p_order_id text, p_template_id uuid, p_replace boolean default false
)
returns integer
language plpgsql
set search_path = public
as $$
declare
  v_tpl public.repair_templates%rowtype;
  v_start integer;
  v_count integer;
begin
  select * into v_tpl from public.repair_templates where id = p_template_id;
  if not found then
    raise exception 'Roteiro não encontrado' using errcode = 'P0002';
  end if;
  perform 1 from public.service_orders where id = p_order_id for update;
  if not found then
    raise exception 'OS % não encontrada', p_order_id using errcode = 'P0002';
  end if;

  if p_replace then
    delete from public.repair_steps where order_id = p_order_id;
  elsif exists (select 1 from public.repair_steps where order_id = p_order_id) then
    raise exception 'A OS já tem etapas' using errcode = '23505';
  end if;

  select coalesce(max(position), 0) into v_start from public.repair_steps where order_id = p_order_id;

  insert into public.repair_steps (order_id, position, phase, title, hint, required, visible_to_client)
  select p_order_id,
         v_start + t.ord,
         coalesce(nullif(t.e->>'phase', ''), 'Reparo'),
         t.e->>'title',
         nullif(t.e->>'hint', ''),
         coalesce((t.e->>'required')::boolean, true),
         coalesce((t.e->>'visible')::boolean, true)
  from jsonb_array_elements(v_tpl.steps) with ordinality as t(e, ord)
  where coalesce(btrim(t.e->>'title'), '') <> '';
  get diagnostics v_count = row_count;

  perform public.log_event('service', p_order_id, 'steps',
    format('Roteiro aplicado: %s (%s etapas)', v_tpl.name, v_count),
    jsonb_build_object('template', v_tpl.name, 'steps', v_count));
  return v_count;
end;
$$;

-- Roteiros iniciais (só se ainda não existir nenhum).
insert into public.repair_templates (name, description, steps)
select * from (values
  (
    'Reparo geral — iluminador LED',
    'Roteiro completo: diagnóstico, reparo, testes finais e entrega.',
    '[
      {"phase":"Diagnóstico","title":"Inspeção visual externa e conferência de acessórios","hint":"Fotografe avarias antes de abrir."},
      {"phase":"Diagnóstico","title":"Teste de energização e reprodução do defeito","hint":"Anote tensão de entrada e comportamento."},
      {"phase":"Diagnóstico","title":"Medição de tensões da fonte/driver","hint":"Compare entrada e saída com o esperado."},
      {"phase":"Diagnóstico","title":"Verificação de controladora, display e conectores"},
      {"phase":"Diagnóstico","title":"Teste de ventoinhas e temperatura"},
      {"phase":"Diagnóstico","title":"Defeito confirmado registrado no laudo técnico"},
      {"phase":"Reparo","title":"Abertura do equipamento com registro fotográfico"},
      {"phase":"Reparo","title":"Troca ou reparo das peças aprovadas no orçamento"},
      {"phase":"Reparo","title":"Limpeza interna e reaperto de conexões"},
      {"phase":"Reparo","title":"Atualização de firmware","hint":"Se houver versão nova disponível.","required":false},
      {"phase":"Testes","title":"Teste de potência e brilho em todos os níveis"},
      {"phase":"Testes","title":"Teste de temperatura de cor, cores e controles (DMX / app)"},
      {"phase":"Testes","title":"Burn-in: ligado sob carga por pelo menos 30 minutos"},
      {"phase":"Testes","title":"Verificação de ruído e ventilação"},
      {"phase":"Entrega","title":"Fechamento e aperto de todos os parafusos"},
      {"phase":"Entrega","title":"Limpeza externa e embalagem"},
      {"phase":"Entrega","title":"Conferência dos acessórios recebidos"},
      {"phase":"Entrega","title":"Laudo técnico final preenchido"}
    ]'::jsonb
  ),
  (
    'Troca de fonte / driver',
    'Para equipamentos que não ligam ou oscilam por problema na alimentação.',
    '[
      {"phase":"Diagnóstico","title":"Inspeção visual e teste de energização"},
      {"phase":"Diagnóstico","title":"Medição de tensões na fonte/driver"},
      {"phase":"Reparo","title":"Substituição da fonte/driver"},
      {"phase":"Reparo","title":"Conferência de conectores e aterramento"},
      {"phase":"Testes","title":"Teste de potência máxima por 30 minutos"},
      {"phase":"Testes","title":"Teste de oscilação em brilho baixo (flicker)"},
      {"phase":"Entrega","title":"Fechamento, limpeza e laudo técnico"}
    ]'::jsonb
  ),
  (
    'Revisão e limpeza preventiva',
    'Manutenção sem defeito específico.',
    '[
      {"phase":"Diagnóstico","title":"Inspeção visual e teste de funcionamento"},
      {"phase":"Reparo","title":"Limpeza interna (ventilação, dissipadores, conectores)"},
      {"phase":"Reparo","title":"Verificação de parafusos, cabos e conectores"},
      {"phase":"Testes","title":"Teste de brilho, cor e ventilação"},
      {"phase":"Entrega","title":"Fechamento, limpeza externa e laudo técnico"}
    ]'::jsonb
  )
) as seed(name, description, steps)
where not exists (select 1 from public.repair_templates);

-- -----------------------------------------------------------------------------
-- 7. Rastreio público: agora mostra o andamento (etapas + histórico de status).
--    Notas internas, quem fez e dados financeiros continuam fora.
-- -----------------------------------------------------------------------------
create or replace function public.get_tracking_order(p_order_id text, p_token uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_order    public.service_orders%rowtype;
  v_items    jsonb;
  v_settings jsonb;
  v_steps    jsonb;
  v_history  jsonb;
begin
  select * into v_order
  from public.service_orders
  where id = p_order_id and tracking_token = p_token;

  if not found then
    return null;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'quantity',   i.quantity,
           'unit_price', i.unit_price,
           'part_name',  coalesce(p.name, 'Item Diverso'),
           'part_code',  coalesce(p.code, '-')
         ) order by i.created_at), '[]'::jsonb)
  into v_items
  from public.service_order_items i
  left join public.parts p on p.id = i.part_id
  where i.service_order_id = v_order.id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'phase',   s.phase,
           'title',   s.title,
           'done',    s.done,
           'done_at', s.done_at
         ) order by s.position, s.created_at), '[]'::jsonb)
  into v_steps
  from public.repair_steps s
  where s.order_id = v_order.id and s.visible_to_client;

  select coalesce(jsonb_agg(jsonb_build_object(
           'status', e.data->>'to',
           'at',     e.created_at
         ) order by e.created_at), '[]'::jsonb)
  into v_history
  from public.order_events e
  where e.order_type = 'service' and e.order_id = v_order.id and e.kind = 'status';

  select jsonb_build_object(
           'tech_name',  s.tech_name,
           'tech_email', s.tech_email,
           'tech_phone', s.tech_phone
         )
  into v_settings
  from public.settings s where s.id = 'global';

  return jsonb_build_object(
    'order', jsonb_build_object(
      'id',                v_order.id,
      'model',             v_order.model,
      'serial_number',     v_order.serial_number,
      'condition',         v_order.condition,
      'fault_description', v_order.fault_description,
      'accessories',       to_jsonb(coalesce(v_order.accessories, '{}'::text[])),
      'entry_date',        v_order.entry_date,
      'status',            v_order.status,
      'service_type',      v_order.service_type,
      'labor_cost',        v_order.labor_cost,
      'labor_description', v_order.labor_description,
      'shipping_cost',     v_order.shipping_cost,
      'shipping_method',   v_order.shipping_method,
      'discount',          v_order.discount,
      'photos',            to_jsonb(coalesce(v_order.photos, '{}'::text[])),
      'technical_report',  v_order.technical_report
    ),
    'items',    v_items,
    'steps',    v_steps,
    'history',  v_history,
    'settings', coalesce(v_settings, '{}'::jsonb)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 8. Permissões
-- -----------------------------------------------------------------------------
revoke all on function public.add_order_note(text, text, text, text, jsonb)       from public, anon;
revoke all on function public.delete_service_order(text)                          from public, anon;
revoke all on function public.delete_purchase_order(text)                         from public, anon;
revoke all on function public.apply_stock_count(jsonb, text)                      from public, anon;
revoke all on function public.apply_repair_template(text, uuid, boolean)          from public, anon;
revoke all on function public.current_actor_name()                                from public, anon;
grant execute on function public.add_order_note(text, text, text, text, jsonb)    to authenticated;
grant execute on function public.delete_service_order(text)                       to authenticated;
grant execute on function public.delete_purchase_order(text)                      to authenticated;
grant execute on function public.apply_stock_count(jsonb, text)                   to authenticated;
grant execute on function public.apply_repair_template(text, uuid, boolean)       to authenticated;
grant execute on function public.current_actor_name()                             to authenticated;

-- Privilégios de tabela explícitos (o RLS acima é quem restringe as linhas).
grant select on public.order_events, public.stock_movements to authenticated;
grant select, insert, update, delete on public.repair_templates, public.repair_steps to authenticated;

revoke all on function public.get_tracking_order(text, uuid) from public;
grant execute on function public.get_tracking_order(text, uuid) to anon, authenticated;

commit;
