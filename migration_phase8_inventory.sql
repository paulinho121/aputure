-- =============================================================================
-- FASE 8 — Estoque real: SKUs, NCM, baixa por peça confirmada e recebimento
-- Rode no SQL Editor do Supabase DEPOIS das migrations das fases 0, 4, 5, 6 e 7.
-- Pode ser repetida sem problema.
--
-- O que muda:
--   1. Cadastro da peça: SKU do fabricante, NCM (8 dígitos) e custo médio.
--      O campo "code" continua sendo o SKU INTERNO (único).
--   2. Baixa por peça confirmada: o orçamento só RESERVA; a baixa acontece quando o
--      técnico confirma a peça usada na bancada (service_order_items.consumed_qty).
--      OS "Pronto/Entregue" só fecham com todas as peças confirmadas.
--   3. O saldo só muda por função do banco (OS, venda, recebimento, ajuste, contagem);
--      mudar a quantidade direto na tabela é recusado. Saldo nunca fica negativo.
--   4. Recebimento de mercadoria (entrada por nota fiscal) com custo médio e estorno.
--   5. Ajuste manual de saldo com motivo obrigatório.
--
-- Nas OS que já tinham baixado estoque (modelo antigo), as peças contam como confirmadas.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 0. Correção: log_event precisa ser chamável pelas funções da equipe
--    Na fase 4 ele foi revogado de "authenticated", então as funções (não-definer)
--    que registram histórico — troca de itens, baixa de venda, roteiro da bancada —
--    falhavam com "permission denied for function log_event". Agora a equipe pode
--    chamar (direto ou por dentro de uma função); clientes logados não; os gatilhos
--    do histórico continuam funcionando para qualquer pessoa.
-- -----------------------------------------------------------------------------
create or replace function public.log_event(
  p_type text, p_id text, p_kind text, p_summary text, p_data jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if pg_trigger_depth() = 0 and auth.uid() is not null and not public.is_staff() then
    raise exception 'Apenas a equipe registra eventos' using errcode = '42501';
  end if;
  insert into public.order_events (order_type, order_id, kind, summary, data)
  values (p_type, p_id, p_kind, p_summary, coalesce(p_data, '{}'::jsonb));
end;
$$;
revoke all on function public.log_event(text, text, text, text, jsonb) from public, anon;
grant execute on function public.log_event(text, text, text, text, jsonb) to authenticated;

-- -----------------------------------------------------------------------------
-- 1. Cadastro da peça
-- -----------------------------------------------------------------------------
alter table public.parts add column if not exists sku_manufacturer text;
alter table public.parts add column if not exists ncm text;
alter table public.parts add column if not exists cost numeric(12, 4) not null default 0;

-- Normaliza ao gravar: NCM só com dígitos (aceita 8539.50.00), SKUs sem espaços nas pontas.
create or replace function public.trg_parts_normalize()
returns trigger
language plpgsql
as $$
begin
  new.code := btrim(new.code);
  new.sku_manufacturer := nullif(btrim(coalesce(new.sku_manufacturer, '')), '');
  new.ncm := nullif(regexp_replace(coalesce(new.ncm, ''), '\D', '', 'g'), '');
  return new;
end;
$$;
drop trigger if exists parts_normalize on public.parts;
create trigger parts_normalize
  before insert or update on public.parts
  for each row execute function public.trg_parts_normalize();

update public.parts set code = btrim(code), sku_manufacturer = nullif(btrim(coalesce(sku_manufacturer, '')), ''), ncm = nullif(regexp_replace(coalesce(ncm, ''), '\D', '', 'g'), '') where true; -- (safeupdate do Supabase exige WHERE)

-- SKU interno único no estoque inteiro (antes era único só por código + fabricante).
do $$
begin
  if exists (select 1 from public.parts group by lower(code) having count(*) > 1) then
    raise notice 'Há peças com o mesmo SKU interno (código): a regra de unicidade geral não foi criada. Corrija os duplicados e rode esta migration de novo.';
  else
    create unique index if not exists parts_code_uq on public.parts (lower(code));
  end if;
end $$;

alter table public.parts drop constraint if exists parts_ncm_check;
alter table public.parts add constraint parts_ncm_check check (ncm is null or ncm ~ '^[0-9]{8}$');
alter table public.parts drop constraint if exists parts_cost_check;
alter table public.parts add constraint parts_cost_check check (cost >= 0);

create index if not exists parts_sku_manufacturer_idx on public.parts (lower(sku_manufacturer));
create index if not exists parts_ncm_idx on public.parts (ncm);

-- SKU do fabricante único por marca (só cria se os dados atuais permitirem).
do $$
begin
  if exists (
    select 1 from public.parts where sku_manufacturer is not null
    group by brand_id, lower(sku_manufacturer) having count(*) > 1
  ) then
    raise notice 'Há peças com o mesmo SKU de fabricante na mesma marca: a regra de unicidade não foi criada. Corrija os duplicados e rode esta migration de novo.';
  else
    create unique index if not exists parts_brand_sku_manufacturer_uq
      on public.parts (brand_id, lower(sku_manufacturer)) where sku_manufacturer is not null;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 2. Peça confirmada por item da OS
-- -----------------------------------------------------------------------------
alter table public.service_order_items add column if not exists consumed_qty integer not null default 0;
alter table public.service_order_items drop constraint if exists service_order_items_consumed_check;
alter table public.service_order_items add constraint service_order_items_consumed_check
  check (consumed_qty >= 0 and consumed_qty <= quantity);

-- OS do modelo antigo que já baixaram estoque: as peças contam como confirmadas.
do $$
begin
  perform set_config('app.stock_reason', 'migration', true);
  update public.service_order_items i
  set consumed_qty = i.quantity
  from public.service_orders o
  where o.id = i.service_order_id and coalesce(o.stock_deducted, false) and i.consumed_qty <> i.quantity;
end $$;

-- -----------------------------------------------------------------------------
-- 3. Trava do saldo: só muda por função do banco, e nunca fica negativo
-- -----------------------------------------------------------------------------
create or replace function public.trg_parts_quantity_guard()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    if coalesce(new.quantity, 0) < 0 then
      raise exception 'O saldo inicial não pode ser negativo' using errcode = '22023';
    end if;
    return new;
  end if;

  if new.quantity is distinct from old.quantity then
    if coalesce(nullif(current_setting('app.stock_reason', true), ''), '') = '' then
      raise exception 'O saldo só muda por movimentação (baixa na OS, venda, recebimento, ajuste ou contagem).' using errcode = '42501';
    end if;
    if coalesce(new.quantity, 0) < 0 and coalesce(new.quantity, 0) < coalesce(old.quantity, 0) then
      raise exception 'Saldo insuficiente de % (%): saldo %, tentativa de baixar %',
        old.name, old.code, coalesce(old.quantity, 0), coalesce(old.quantity, 0) - coalesce(new.quantity, 0)
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists parts_quantity_guard on public.parts;
create trigger parts_quantity_guard
  before insert or update of quantity on public.parts
  for each row execute function public.trg_parts_quantity_guard();

-- "Confirmada" não pode ser forjada: só as funções de estoque mexem em consumed_qty.
create or replace function public.trg_items_consumed_guard()
returns trigger
language plpgsql
as $$
begin
  if coalesce(nullif(current_setting('app.stock_reason', true), ''), '') = '' then
    if tg_op = 'INSERT' and coalesce(new.consumed_qty, 0) <> 0 then
      raise exception 'Peça confirmada só pela bancada' using errcode = '42501';
    elsif tg_op = 'UPDATE' and new.consumed_qty is distinct from old.consumed_qty then
      raise exception 'Peça confirmada só pela bancada' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists service_order_items_consumed_guard on public.service_order_items;
create trigger service_order_items_consumed_guard
  before insert or update of consumed_qty on public.service_order_items
  for each row execute function public.trg_items_consumed_guard();

-- OS só fica Pronta/Entregue com todas as peças confirmadas.
create or replace function public.trg_service_order_require_confirmed()
returns trigger
language plpgsql
as $$
declare
  v_missing text;
begin
  if new.status in ('Pronto', 'Entregue') and new.status is distinct from old.status then
    select string_agg(format('%s× %s', i.q - i.c, coalesce(p.name, 'peça removida')), ', ')
      into v_missing
    from (
      select part_id, sum(quantity) as q, sum(consumed_qty) as c
      from public.service_order_items where service_order_id = new.id
      group by part_id having sum(quantity) > sum(consumed_qty)
    ) i
    left join public.parts p on p.id = i.part_id;

    if v_missing is not null then
      raise exception 'Confirme na bancada as peças usadas antes de concluir a OS (faltam: %)', v_missing using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists service_order_require_confirmed on public.service_orders;
create trigger service_order_require_confirmed
  before update of status on public.service_orders
  for each row execute function public.trg_service_order_require_confirmed();

-- -----------------------------------------------------------------------------
-- 4. Confirmar / desfazer peça usada na bancada
-- -----------------------------------------------------------------------------
create or replace function public.confirm_part_usage(p_order_id text, p_part_id uuid, p_qty integer)
returns integer
language plpgsql
set search_path = public
as $$
declare
  v_status text;
  v_total int;
  v_used int;
  v_part public.parts%rowtype;
  v_left int := p_qty;
  r record;
  v_take int;
begin
  if not public.has_role('admin', 'tecnico') then
    raise exception 'Seu perfil não confirma peças na bancada' using errcode = '42501';
  end if;
  if p_qty is null or p_qty < 1 then
    raise exception 'Quantidade inválida' using errcode = '22023';
  end if;

  select status into v_status from public.service_orders where id = p_order_id for update;
  if not found then
    raise exception 'OS % não encontrada', p_order_id using errcode = 'P0002';
  end if;
  if v_status in ('Entregue', 'Devolução') then
    raise exception 'A OS % já está encerrada (%)', p_order_id, lower(v_status) using errcode = '22023';
  end if;

  select coalesce(sum(quantity), 0), coalesce(sum(consumed_qty), 0) into v_total, v_used
  from public.service_order_items where service_order_id = p_order_id and part_id = p_part_id;
  if v_total = 0 then
    raise exception 'Essa peça não está no orçamento da OS' using errcode = 'P0002';
  end if;
  if p_qty > v_total - v_used then
    raise exception 'Só faltam % unidade(s) para confirmar dessa peça', v_total - v_used using errcode = '22023';
  end if;

  select * into v_part from public.parts where id = p_part_id for update;
  if not found then
    raise exception 'A peça não existe mais no estoque' using errcode = 'P0002';
  end if;
  if coalesce(v_part.quantity, 0) < p_qty then
    raise exception 'Saldo insuficiente de % (%): saldo %, precisa de %', v_part.name, v_part.code, coalesce(v_part.quantity, 0), p_qty
      using errcode = '23514';
  end if;

  perform set_config('app.stock_reason', 'service_order', true);
  perform set_config('app.stock_ref', p_order_id, true);
  perform set_config('app.stock_note', 'Peça confirmada na bancada', true);

  update public.parts set quantity = coalesce(quantity, 0) - p_qty where id = p_part_id;

  for r in select id, quantity - consumed_qty as room from public.service_order_items
           where service_order_id = p_order_id and part_id = p_part_id and consumed_qty < quantity order by id
  loop
    exit when v_left <= 0;
    v_take := least(r.room, v_left);
    update public.service_order_items set consumed_qty = consumed_qty + v_take where id = r.id;
    v_left := v_left - v_take;
  end loop;

  perform public.log_event('service', p_order_id, 'stock',
    format('Peça confirmada: %s× %s (%s)', p_qty, v_part.name, v_part.code),
    jsonb_build_object('part_id', p_part_id, 'qty', p_qty));
  return coalesce(v_part.quantity, 0) - p_qty;
end;
$$;

create or replace function public.unconfirm_part_usage(p_order_id text, p_part_id uuid, p_qty integer, p_note text default null)
returns integer
language plpgsql
set search_path = public
as $$
declare
  v_status text;
  v_used int;
  v_part public.parts%rowtype;
  v_left int := p_qty;
  r record;
  v_take int;
begin
  if not public.has_role('admin', 'tecnico') then
    raise exception 'Seu perfil não desfaz confirmação de peças' using errcode = '42501';
  end if;
  if p_qty is null or p_qty < 1 then
    raise exception 'Quantidade inválida' using errcode = '22023';
  end if;

  select status into v_status from public.service_orders where id = p_order_id for update;
  if not found then
    raise exception 'OS % não encontrada', p_order_id using errcode = 'P0002';
  end if;
  if v_status in ('Pronto', 'Entregue', 'Devolução') then
    raise exception 'A OS está %: volte o status para "Em Reparo" antes de desfazer a confirmação', lower(v_status) using errcode = '22023';
  end if;

  select coalesce(sum(consumed_qty), 0) into v_used
  from public.service_order_items where service_order_id = p_order_id and part_id = p_part_id;
  if p_qty > v_used then
    raise exception 'Só há % unidade(s) confirmada(s) dessa peça', v_used using errcode = '22023';
  end if;

  select * into v_part from public.parts where id = p_part_id for update;
  if not found then
    raise exception 'A peça não existe mais no estoque' using errcode = 'P0002';
  end if;

  perform set_config('app.stock_reason', 'return', true);
  perform set_config('app.stock_ref', p_order_id, true);
  perform set_config('app.stock_note', coalesce(nullif(btrim(p_note), ''), 'Confirmação desfeita na bancada'), true);

  update public.parts set quantity = coalesce(quantity, 0) + p_qty where id = p_part_id;

  for r in select id, consumed_qty from public.service_order_items
           where service_order_id = p_order_id and part_id = p_part_id and consumed_qty > 0 order by id desc
  loop
    exit when v_left <= 0;
    v_take := least(r.consumed_qty, v_left);
    update public.service_order_items set consumed_qty = consumed_qty - v_take where id = r.id;
    v_left := v_left - v_take;
  end loop;

  perform public.log_event('service', p_order_id, 'stock',
    format('Peça devolvida ao estoque: %s× %s (%s)', p_qty, v_part.name, v_part.code),
    jsonb_build_object('part_id', p_part_id, 'qty', p_qty));
  return coalesce(v_part.quantity, 0) + p_qty;
end;
$$;

-- Confirma de uma vez tudo que falta na OS (tudo ou nada: se uma peça não tiver saldo, nada é baixado).
create or replace function public.confirm_all_part_usage(p_order_id text)
returns integer
language plpgsql
set search_path = public
as $$
declare
  r record;
  v_count int := 0;
begin
  if not public.has_role('admin', 'tecnico') then
    raise exception 'Seu perfil não confirma peças na bancada' using errcode = '42501';
  end if;
  for r in
    select part_id, sum(quantity - consumed_qty)::int as pending
    from public.service_order_items
    where service_order_id = p_order_id and part_id is not null
    group by part_id having sum(quantity - consumed_qty) > 0
    order by part_id
  loop
    perform public.confirm_part_usage(p_order_id, r.part_id, r.pending);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Troca de itens da OS (preserva o que já foi confirmado)
-- -----------------------------------------------------------------------------
create or replace function public.replace_service_order_items(p_order_id text, p_items jsonb)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_old_n int;
  v_new_n int;
  v_bad text;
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

  perform 1 from public.service_orders where id = p_order_id for update;
  if not found then
    raise exception 'OS % não encontrada', p_order_id using errcode = 'P0002';
  end if;

  -- Peça já confirmada na bancada não some nem diminui por aqui.
  select string_agg(format('%s (confirmadas: %s)', coalesce(p.name, o.part_id::text), o.c), ', ')
    into v_bad
  from (
    select part_id, sum(consumed_qty)::int as c
    from public.service_order_items where service_order_id = p_order_id and consumed_qty > 0 group by part_id
  ) o
  left join (
    select (e->>'part_id')::uuid as part_id, sum((e->>'quantity')::int)::int as q
    from jsonb_array_elements(p_items) e group by 1
  ) n on n.part_id = o.part_id
  left join public.parts p on p.id = o.part_id
  where coalesce(n.q, 0) < o.c;
  if v_bad is not null then
    raise exception 'Já foram confirmadas na bancada: %. Desfaça a confirmação antes de remover ou reduzir.', v_bad using errcode = '22023';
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

  if v_old is distinct from v_new then
    -- Guarda o confirmado por peça, troca as linhas e redistribui o confirmado nas novas.
    create temp table if not exists _consumed_keep (part_id uuid primary key, c int not null) on commit drop;
    delete from _consumed_keep where true; -- safeupdate do Supabase exige WHERE
    insert into _consumed_keep select part_id, sum(consumed_qty)::int from public.service_order_items
      where service_order_id = p_order_id and consumed_qty > 0 and part_id is not null group by part_id;

    perform set_config('app.stock_reason', 'items', true); -- libera o consumed_qty nas linhas recriadas
    delete from public.service_order_items where service_order_id = p_order_id;

    insert into public.service_order_items (service_order_id, part_id, quantity, unit_price, consumed_qty)
    select p_order_id, t.part_id, t.quantity, t.unit_price,
           least(t.quantity, greatest(0, coalesce(k.c, 0) - coalesce(
             sum(t.quantity) over (partition by t.part_id order by t.ord rows between unbounded preceding and 1 preceding), 0)))
    from (
      select (e->>'part_id')::uuid as part_id, (e->>'quantity')::int as quantity, round((e->>'unit_price')::numeric, 2) as unit_price, o as ord
      from jsonb_array_elements(p_items) with ordinality as x(e, o)
    ) t
    left join _consumed_keep k on k.part_id = t.part_id;
    perform set_config('app.stock_reason', '', true); -- a liberação vale só para o insert acima

    perform public.log_event('service', p_order_id, 'items',
      format('Peças/itens atualizados (%s linha(s))', v_new_n),
      jsonb_build_object('before', v_old_n, 'after', v_new_n));
  end if;
end;
$$;

-- Função do modelo antigo (baixa em bloco): fica só para telas desatualizadas não quebrarem.
create or replace function public.deduct_service_order_stock(p_order_id text)
returns boolean
language sql
as $$ select false $$;

-- Excluir a OS devolve só o que foi confirmado (de fato saiu do estoque).
create or replace function public.delete_service_order(p_order_id text)
returns boolean
language plpgsql
set search_path = public
as $$
declare
  v_returned boolean := false;
begin
  perform 1 from public.service_orders where id = p_order_id for update;
  if not found then
    raise exception 'OS % não encontrada', p_order_id using errcode = 'P0002';
  end if;

  if exists (select 1 from public.service_order_items where service_order_id = p_order_id and consumed_qty > 0) then
    perform set_config('app.stock_reason', 'return', true);
    perform set_config('app.stock_ref', p_order_id, true);
    perform set_config('app.stock_note', 'OS excluída', true);

    update public.parts p
    set quantity = coalesce(p.quantity, 0) + i.qty
    from (
      select part_id, sum(consumed_qty)::int as qty
      from public.service_order_items
      where service_order_id = p_order_id and part_id is not null and consumed_qty > 0
      group by part_id
    ) i
    where p.id = i.part_id;
    v_returned := true;
  end if;

  delete from public.service_order_items where service_order_id = p_order_id;
  delete from public.service_orders where id = p_order_id;  -- etapas saem por cascade
  return v_returned;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Ajuste manual de saldo (motivo obrigatório)
-- -----------------------------------------------------------------------------
create or replace function public.adjust_stock(p_part_id uuid, p_new_qty integer, p_note text)
returns integer
language plpgsql
set search_path = public
as $$
declare
  v_old int;
begin
  if not public.has_role('admin', 'tecnico') then
    raise exception 'Seu perfil não ajusta o estoque' using errcode = '42501';
  end if;
  if p_new_qty is null or p_new_qty < 0 then
    raise exception 'Informe uma quantidade válida (zero ou mais)' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_note, ''))) < 3 then
    raise exception 'Informe o motivo do ajuste' using errcode = '22023';
  end if;

  select coalesce(quantity, 0) into v_old from public.parts where id = p_part_id for update;
  if not found then
    raise exception 'Peça não encontrada' using errcode = 'P0002';
  end if;
  if v_old = p_new_qty then
    return v_old;
  end if;

  perform set_config('app.stock_reason', 'manual', true);
  perform set_config('app.stock_note', btrim(p_note), true);
  update public.parts set quantity = p_new_qty where id = p_part_id;
  return p_new_qty;
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Recebimento de mercadoria
-- -----------------------------------------------------------------------------
create sequence if not exists public.goods_receipt_seq;

create table if not exists public.goods_receipts (
  id              uuid primary key default gen_random_uuid(),
  number          text not null unique,
  supplier        text,
  invoice_number  text,
  invoice_key     text check (invoice_key is null or invoice_key ~ '^[0-9]{44}$'),
  received_on     date not null default current_date,
  notes           text,
  total_cost      numeric(14, 2) not null default 0,
  created_by      uuid default auth.uid(),
  created_by_name text default public.current_actor_name(),
  created_at      timestamptz not null default clock_timestamp(),
  voided_at       timestamptz,
  voided_by_name  text,
  void_reason     text
);
create unique index if not exists goods_receipts_key_uq on public.goods_receipts (invoice_key) where invoice_key is not null and voided_at is null;
create index if not exists goods_receipts_date_idx on public.goods_receipts (received_on desc, created_at desc);

create table if not exists public.goods_receipt_items (
  id          uuid primary key default gen_random_uuid(),
  receipt_id  uuid not null references public.goods_receipts(id) on delete cascade,
  part_id     uuid,                      -- sem FK: o registro sobrevive à exclusão da peça
  part_name   text not null,
  part_code   text,
  qty         integer not null check (qty > 0),
  unit_cost   numeric(12, 4) check (unit_cost is null or unit_cost >= 0)
);
create index if not exists goods_receipt_items_receipt_idx on public.goods_receipt_items (receipt_id);

alter table public.goods_receipts enable row level security;
alter table public.goods_receipt_items enable row level security;
drop policy if exists "staff_read" on public.goods_receipts;
create policy "staff_read" on public.goods_receipts for select to authenticated using (public.is_staff());
drop policy if exists "staff_read" on public.goods_receipt_items;
create policy "staff_read" on public.goods_receipt_items for select to authenticated using (public.is_staff());
drop policy if exists "staff_only" on public.goods_receipts;
create policy "staff_only" on public.goods_receipts as restrictive to authenticated using (public.is_staff());
drop policy if exists "staff_only" on public.goods_receipt_items;
create policy "staff_only" on public.goods_receipt_items as restrictive to authenticated using (public.is_staff());
revoke all on public.goods_receipts, public.goods_receipt_items from anon, authenticated;
grant select on public.goods_receipts, public.goods_receipt_items to authenticated;

-- p_items: [{ "part_id": "...", "qty": 5, "unit_cost": 12.5 }
--           { "new_part": { "name","code","sku_manufacturer","ncm","brand_id","category","price","min_stock" }, "qty": 2, "unit_cost": 9 }]
-- Em peça existente, SKU do fabricante e NCM só são preenchidos se estiverem vazios.
create or replace function public.receive_goods(
  p_supplier text, p_invoice_number text, p_invoice_key text, p_received_on date, p_notes text, p_items jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_number text;
  v_key text := nullif(regexp_replace(coalesce(p_invoice_key, ''), '\D', '', 'g'), '');
  e jsonb;
  v_part public.parts%rowtype;
  v_qty int;
  v_cost numeric;
  v_new jsonb;
  v_total numeric := 0;
  v_dup text;
  v_ncm text;
  v_sku text;
begin
  if not public.is_staff() then
    raise exception 'Apenas a equipe registra recebimentos' using errcode = '42501';
  end if;
  if jsonb_typeof(coalesce(p_items, 'null'::jsonb)) <> 'array' or jsonb_array_length(p_items) not between 1 and 300 then
    raise exception 'Informe de 1 a 300 itens' using errcode = '22023';
  end if;
  if v_key is not null and v_key !~ '^[0-9]{44}$' then
    raise exception 'A chave da NF-e precisa ter 44 números' using errcode = '22023';
  end if;
  if p_received_on is null or p_received_on > current_date then
    raise exception 'Data de recebimento inválida' using errcode = '22023';
  end if;
  if v_key is not null then
    select number into v_dup from public.goods_receipts where invoice_key = v_key and voided_at is null;
    if v_dup is not null then
      raise exception 'Esta nota já foi lançada no recebimento %', v_dup using errcode = '23505';
    end if;
  end if;

  v_number := 'ENT-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.goods_receipt_seq')::text, 4, '0');
  insert into public.goods_receipts (number, supplier, invoice_number, invoice_key, received_on, notes)
  values (v_number, nullif(btrim(coalesce(p_supplier, '')), ''), nullif(btrim(coalesce(p_invoice_number, '')), ''), v_key, p_received_on, nullif(btrim(coalesce(p_notes, '')), ''))
  returning id into v_id;

  perform set_config('app.stock_reason', 'receipt', true);
  perform set_config('app.stock_ref', v_number, true);
  perform set_config('app.stock_note', coalesce(
    nullif(btrim(concat_ws(' · ', case when coalesce(p_invoice_number, '') <> '' then 'NF ' || btrim(p_invoice_number) end, nullif(btrim(coalesce(p_supplier, '')), ''))), ''),
    'Recebimento de mercadoria'), true);

  for e in select * from jsonb_array_elements(p_items) loop
    v_qty := (e->>'qty')::int;
    v_cost := nullif(e->>'unit_cost', '')::numeric;
    if v_qty is null or v_qty < 1 or v_qty > 100000 then
      raise exception 'Quantidade inválida em um dos itens' using errcode = '22023';
    end if;
    if v_cost is not null and v_cost < 0 then
      raise exception 'Custo inválido em um dos itens' using errcode = '22023';
    end if;

    v_new := e->'new_part';
    if v_new is not null and jsonb_typeof(v_new) = 'object' and (e->>'part_id') is null then
      if char_length(btrim(coalesce(v_new->>'name', ''))) < 2 or char_length(btrim(coalesce(v_new->>'code', ''))) < 1 then
        raise exception 'Peça nova precisa de nome e SKU interno' using errcode = '22023';
      end if;
      begin
        insert into public.parts (name, code, sku_manufacturer, ncm, brand_id, category, price, min_stock, quantity, manufacturer)
        values (btrim(v_new->>'name'), btrim(v_new->>'code'),
                nullif(btrim(coalesce(v_new->>'sku_manufacturer', '')), ''),
                nullif(regexp_replace(coalesce(v_new->>'ncm', ''), '\D', '', 'g'), ''),
                nullif(v_new->>'brand_id', '')::uuid,
                coalesce(nullif(btrim(coalesce(v_new->>'category', '')), ''), 'Geral'),
                coalesce(nullif(v_new->>'price', '')::numeric, 0),
                coalesce(nullif(v_new->>'min_stock', '')::int, 0), 0,
                nullif(btrim(coalesce(v_new->>'manufacturer', '')), ''))
        returning * into v_part;
      exception when unique_violation then
        raise exception 'Já existe uma peça com o SKU "%" (ou SKU de fabricante repetido na marca)', btrim(v_new->>'code') using errcode = '23505';
      end;
    else
      select * into v_part from public.parts where id = (e->>'part_id')::uuid for update;
      if not found then
        raise exception 'Peça não encontrada em um dos itens' using errcode = 'P0002';
      end if;
    end if;

    -- Custo médio ponderado (só quando o custo foi informado).
    update public.parts set
      quantity = coalesce(quantity, 0) + v_qty,
      cost = case
        when v_cost is null or v_cost = 0 then cost
        when coalesce(quantity, 0) <= 0 or cost = 0 then v_cost
        else round((coalesce(quantity, 0) * cost + v_qty * v_cost) / (coalesce(quantity, 0) + v_qty), 4)
      end,
      ncm = coalesce(ncm, nullif(regexp_replace(coalesce(e->>'ncm', ''), '\D', '', 'g'), '')),
      sku_manufacturer = coalesce(sku_manufacturer, nullif(btrim(coalesce(e->>'sku_manufacturer', '')), ''))
    where id = v_part.id;

    insert into public.goods_receipt_items (receipt_id, part_id, part_name, part_code, qty, unit_cost)
    values (v_id, v_part.id, v_part.name, v_part.code, v_qty, v_cost);
    v_total := v_total + v_qty * coalesce(v_cost, 0);
  end loop;

  update public.goods_receipts set total_cost = round(v_total, 2) where id = v_id;
  return v_id;
end;
$$;

-- Estorno (lançamento errado): só administrador, e só se o saldo ainda cobrir a entrada.
create or replace function public.void_goods_receipt(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.goods_receipts%rowtype;
  i record;
begin
  if not public.has_role('admin') then
    raise exception 'Apenas o administrador estorna recebimentos' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Informe o motivo do estorno' using errcode = '22023';
  end if;
  select * into r from public.goods_receipts where id = p_id for update;
  if not found then
    raise exception 'Recebimento não encontrado' using errcode = 'P0002';
  end if;
  if r.voided_at is not null then
    raise exception 'Este recebimento já foi estornado' using errcode = '22023';
  end if;

  perform set_config('app.stock_reason', 'receipt_void', true);
  perform set_config('app.stock_ref', r.number, true);
  perform set_config('app.stock_note', 'Estorno: ' || btrim(p_reason), true);

  for i in select part_id, sum(qty)::int as q from public.goods_receipt_items where receipt_id = p_id and part_id is not null group by part_id loop
    if exists (select 1 from public.parts where id = i.part_id and coalesce(quantity, 0) < i.q) then
      raise exception 'Não dá para estornar: parte das peças já foi usada (saldo menor que a entrada)' using errcode = '23514';
    end if;
    update public.parts set quantity = coalesce(quantity, 0) - i.q where id = i.part_id;
  end loop;

  update public.goods_receipts
  set voided_at = clock_timestamp(), voided_by_name = public.current_actor_name(), void_reason = btrim(p_reason)
  where id = p_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 8. Permissões
-- -----------------------------------------------------------------------------
revoke all on function public.confirm_part_usage(text, uuid, integer)          from public, anon;
revoke all on function public.unconfirm_part_usage(text, uuid, integer, text)  from public, anon;
revoke all on function public.confirm_all_part_usage(text)                     from public, anon;
revoke all on function public.adjust_stock(uuid, integer, text)                from public, anon;
revoke all on function public.receive_goods(text, text, text, date, text, jsonb) from public, anon;
revoke all on function public.void_goods_receipt(uuid, text)                   from public, anon;
grant execute on function public.confirm_part_usage(text, uuid, integer)         to authenticated;
grant execute on function public.unconfirm_part_usage(text, uuid, integer, text) to authenticated;
grant execute on function public.confirm_all_part_usage(text)                    to authenticated;
grant execute on function public.adjust_stock(uuid, integer, text)               to authenticated;
grant execute on function public.receive_goods(text, text, text, date, text, jsonb) to authenticated;
grant execute on function public.void_goods_receipt(uuid, text)                  to authenticated;

commit;
