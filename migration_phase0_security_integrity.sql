-- =============================================================================
-- FASE 0 — Segurança e integridade de dados
--
-- Rode UMA vez no SQL Editor do Supabase. É idempotente (pode repetir).
-- Substitui a antiga migration_lock_down_rls.sql, que deixava de fora três
-- políticas públicas criadas por migrações anteriores.
--
-- O que muda:
--   1. Nenhuma tabela do sistema fica legível/gravável sem login (role anon).
--   2. O rastreio público passa a usar funções que devolvem só os dados da OS
--      cujo link (id + token) foi informado — nunca a tabela inteira.
--   3. Numeração de OS/OC e baixa de estoque passam a ser atômicas no banco.
--   4. A troca de itens de uma OS/OC vira uma única transação (sem perder
--      peças se a gravação falhar no meio) e ajusta o estoque pela diferença.
--   5. Bucket privado para comprovantes de pagamento.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. RLS: remove TODAS as políticas atuais e recria só para usuários logados
-- -----------------------------------------------------------------------------
do $$
declare
  p record;
  t text;
  all_tables text[] := array[
    'clients', 'parts', 'service_orders', 'service_order_items',
    'purchase_orders', 'purchase_order_items', 'brands',
    'astera_parts', 'cream_source_parts', 'profiles', 'settings'
  ];
  work_tables text[] := array[
    'clients', 'parts', 'service_orders', 'service_order_items',
    'purchase_orders', 'purchase_order_items', 'brands',
    'astera_parts', 'cream_source_parts'
  ];
begin
  -- Derruba qualquer política existente (inclusive as públicas esquecidas).
  for p in
    select policyname, tablename
    from pg_policies
    where schemaname = 'public' and tablename = any(all_tables)
  loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;

  foreach t in array all_tables loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I enable row level security', t);
    end if;
  end loop;

  -- Tabelas de trabalho: técnico logado tem acesso total.
  foreach t in array work_tables loop
    if to_regclass('public.' || t) is not null then
      execute format(
        'create policy "authenticated_all" on public.%I for all to authenticated using (true) with check (true)',
        t
      );
    end if;
  end loop;

  -- profiles: leitura para logados; ninguém altera pelo cliente
  -- (a política antiga deixava qualquer usuário se marcar como is_master).
  if to_regclass('public.profiles') is not null then
    create policy "authenticated_read" on public.profiles for select to authenticated using (true);
  end if;

  -- settings: dados de contato do técnico (linha 'global').
  if to_regclass('public.settings') is not null then
    create policy "authenticated_read"   on public.settings for select to authenticated using (true);
    create policy "authenticated_insert" on public.settings for insert to authenticated with check (true);
    create policy "authenticated_update" on public.settings for update to authenticated using (true) with check (true);
  end if;
end $$;

-- Defesa em profundidade: o papel anônimo não precisa tocar em tabela nenhuma.
-- O rastreio público usa as funções da seção 6 (que rodam com privilégio do dono).
revoke all on all tables in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;

do $$
begin
  if to_regclass('public.profiles') is not null then
    revoke update, insert, delete on public.profiles from authenticated;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 2. Numeração atômica de documentos (OS-2026-0001, OC-2026-0001)
-- -----------------------------------------------------------------------------
create table if not exists public.document_counters (
  prefix     text    not null,
  year       integer not null,
  last_value integer not null default 0,
  primary key (prefix, year)
);
alter table public.document_counters enable row level security;
-- sem políticas: só as funções abaixo (security definer) escrevem aqui.
revoke all on public.document_counters from anon, authenticated;

-- Parte do maior número já existente, para não repetir nenhuma OS/OC antiga.
insert into public.document_counters (prefix, year, last_value)
select 'OS',
       substring(id from '^OS-(\d{4})-')::int,
       max(substring(id from '-(\d+)$')::int)
from public.service_orders
where id ~ '^OS-\d{4}-\d+$'
group by 2
on conflict (prefix, year)
do update set last_value = greatest(public.document_counters.last_value, excluded.last_value);

insert into public.document_counters (prefix, year, last_value)
select 'OC',
       substring(id from '^OC-(\d{4})-')::int,
       max(substring(id from '-(\d+)$')::int)
from public.purchase_orders
where id ~ '^OC-\d{4}-\d+$'
group by 2
on conflict (prefix, year)
do update set last_value = greatest(public.document_counters.last_value, excluded.last_value);

create or replace function public.next_document_id(p_prefix text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_year integer := extract(year from (now() at time zone 'America/Sao_Paulo'))::integer;
  v_next integer;
begin
  if auth.uid() is null then
    raise exception 'Não autenticado' using errcode = '28000';
  end if;
  if p_prefix not in ('OS', 'OC') then
    raise exception 'Prefixo inválido: %', p_prefix using errcode = '22023';
  end if;

  insert into public.document_counters as c (prefix, year, last_value)
  values (p_prefix, v_year, 1)
  on conflict (prefix, year) do update set last_value = c.last_value + 1
  returning c.last_value into v_next;

  return format('%s-%s-%s', p_prefix, v_year, lpad(v_next::text, 4, '0'));
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Baixa de estoque atômica (idempotente: só desconta uma vez por documento)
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
  return true;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Troca de itens em uma única transação + ajuste de estoque pela diferença
--    (se o documento já baixou estoque e o técnico acrescenta/remove peças,
--    o estoque acompanha — antes ele ficava desatualizado).
-- -----------------------------------------------------------------------------
create or replace function public.replace_service_order_items(p_order_id text, p_items jsonb)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_deducted boolean;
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

  if coalesce(v_deducted, false) then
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
end;
$$;

create or replace function public.replace_purchase_order_items(p_order_id text, p_items jsonb)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_deducted boolean;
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

  if coalesce(v_deducted, false) then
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
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Rastreio público: o cliente só enxerga a OS do link (id + token)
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

  select jsonb_build_object(
           'tech_name',  s.tech_name,
           'tech_email', s.tech_email,
           'tech_phone', s.tech_phone
         )
  into v_settings
  from public.settings s where s.id = 'global';

  -- Só campos que o cliente precisa ver: sem client_id, pagamento ou token.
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
    'settings', coalesce(v_settings, '{}'::jsonb)
  );
end;
$$;

-- Aprovar/recusar orçamento pelo link público. Antes aceitava QUALQUER status
-- (quem tinha o token podia marcar a OS como "Entregue"). Agora só permite
-- Aguardando Aprovação -> Em Reparo | Devolução, e baixa o estoque ao aprovar.
create or replace function public.update_order_status_public(
  p_order_id text, p_token uuid, p_new_status text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_new_status not in ('Em Reparo', 'Devolução') then
    return false;
  end if;

  update public.service_orders
  set status = p_new_status
  where id = p_order_id
    and tracking_token = p_token
    and status = 'Aguardando Aprovação';

  if not found then
    return false;
  end if;

  if p_new_status = 'Em Reparo' then
    perform public.deduct_service_order_stock(p_order_id);
  end if;

  return true;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Permissões das funções (no Supabase, funções novas nascem executáveis
--    por anon — aqui fica explícito quem pode chamar o quê).
-- -----------------------------------------------------------------------------
revoke all on function public.next_document_id(text)                 from public, anon;
revoke all on function public.deduct_service_order_stock(text)       from public, anon;
revoke all on function public.deduct_purchase_order_stock(text)      from public, anon;
revoke all on function public.replace_service_order_items(text, jsonb)  from public, anon;
revoke all on function public.replace_purchase_order_items(text, jsonb) from public, anon;
grant execute on function public.next_document_id(text)                 to authenticated;
grant execute on function public.deduct_service_order_stock(text)       to authenticated;
grant execute on function public.deduct_purchase_order_stock(text)      to authenticated;
grant execute on function public.replace_service_order_items(text, jsonb)  to authenticated;
grant execute on function public.replace_purchase_order_items(text, jsonb) to authenticated;

revoke all on function public.get_tracking_order(text, uuid)                  from public;
revoke all on function public.update_order_status_public(text, uuid, text)    from public;
grant execute on function public.get_tracking_order(text, uuid)               to anon, authenticated;
grant execute on function public.update_order_status_public(text, uuid, text) to anon, authenticated;

-- -----------------------------------------------------------------------------
-- 7. Storage
-- -----------------------------------------------------------------------------
-- Comprovantes de pagamento: bucket PRIVADO (acesso por link assinado).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'payment-proofs', 'payment-proofs', false, 10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "payment_proofs_read"   on storage.objects;
drop policy if exists "payment_proofs_insert" on storage.objects;
drop policy if exists "payment_proofs_delete" on storage.objects;
create policy "payment_proofs_read"   on storage.objects for select to authenticated using (bucket_id = 'payment-proofs');
create policy "payment_proofs_insert" on storage.objects for insert to authenticated with check (bucket_id = 'payment-proofs');
create policy "payment_proofs_delete" on storage.objects for delete to authenticated using (bucket_id = 'payment-proofs');

-- Nuvem (manuais/firmwares): a listagem deixa de ser pública. Links diretos de
-- arquivos continuam funcionando porque o bucket segue marcado como público.
drop policy if exists "Public Access" on storage.objects;
drop policy if exists "aputure_cloud_read" on storage.objects;
create policy "aputure_cloud_read" on storage.objects
  for select to authenticated using (bucket_id = 'aputure-cloud');

commit;
