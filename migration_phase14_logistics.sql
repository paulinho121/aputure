-- ============================================================================
-- Fase 14 — Logística: coleta pedida pelo cliente + envio rastreável
--
--  1) COLETA (cliente -> MCI): o cliente, logado em "Minha conta", pede a coleta do equipamento.
--     A equipe agenda, informa transportadora/código e marca coletado/recebido. O cliente
--     acompanha cada etapa. Tabelas: pickup_requests + pickup_events.
--  2) ENVIO (MCI -> cliente): a equipe registra transportadora + código de rastreio na OS; o
--     link público de acompanhamento passa a mostrar o código e o botão de rastrear.
--
-- Leitura pelo dono ou pela equipe (RLS); toda escrita passa por funções que validam.
-- Pré-requisito: fases 0, 4, 5 e 6 (is_staff, log_event, product_registrations).
-- Seguro para rodar mais de uma vez.
-- ============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. Coletas
-- ---------------------------------------------------------------------------
create sequence if not exists public.pickup_code_seq;

create table if not exists public.pickup_requests (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique
                  default ('COL-' || to_char(now() at time zone 'America/Sao_Paulo', 'YYYY') || '-' || lpad(nextval('public.pickup_code_seq')::text, 4, '0')),
  owner_id        uuid not null references auth.users(id) on delete cascade,
  registration_id uuid references public.product_registrations(id) on delete set null,
  brand           text,
  model           text not null,
  serial_number   text,
  problem         text not null,
  contact_name    text not null,
  contact_phone   text not null,
  zip_code        text not null,
  street          text not null,
  number          text not null,
  complement      text,
  neighborhood    text not null,
  city            text not null,
  state           text not null,
  packages        integer not null default 1 check (packages between 1 and 20),
  preferred_date  date,
  notes           text,
  status          text not null default 'requested'
                  check (status in ('requested', 'scheduled', 'collected', 'received', 'cancelled')),
  scheduled_for   date,
  carrier         text,
  tracking_code   text,
  tracking_url    text,
  order_id        text,
  cancel_reason   text,
  staff_notes     text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists pickup_requests_owner_idx  on public.pickup_requests (owner_id, created_at desc);
create index if not exists pickup_requests_status_idx on public.pickup_requests (status, created_at);

create table if not exists public.pickup_events (
  id          uuid primary key default gen_random_uuid(),
  pickup_id   uuid not null references public.pickup_requests(id) on delete cascade,
  status      text not null,
  summary     text not null,
  actor_name  text,
  created_at  timestamptz not null default clock_timestamp()
);
create index if not exists pickup_events_pickup_idx on public.pickup_events (pickup_id, created_at);

alter table public.pickup_requests enable row level security;
alter table public.pickup_events   enable row level security;

drop policy if exists "owner_or_staff_read" on public.pickup_requests;
create policy "owner_or_staff_read" on public.pickup_requests for select to authenticated
  using (owner_id = (select auth.uid()) or (select public.is_staff()));

drop policy if exists "owner_or_staff_read" on public.pickup_events;
create policy "owner_or_staff_read" on public.pickup_events for select to authenticated
  using ((select public.is_staff())
         or exists (select 1 from public.pickup_requests r where r.id = pickup_id and r.owner_id = (select auth.uid())));

revoke all on public.pickup_requests from anon, authenticated;
revoke all on public.pickup_events   from anon, authenticated;
grant select on public.pickup_requests to authenticated;
grant select on public.pickup_events   to authenticated;

-- O cliente pede a coleta.
create or replace function public.request_pickup(
  p_registration uuid, p_brand text, p_model text, p_serial text, p_problem text,
  p_name text, p_phone text,
  p_zip text, p_street text, p_number text, p_complement text, p_neighborhood text, p_city text, p_state text,
  p_packages integer, p_preferred date, p_notes text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid   uuid := auth.uid();
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_zip   text := regexp_replace(coalesce(p_zip, ''), '\D', '', 'g');
  v_brand text := nullif(btrim(coalesce(p_brand, '')), '');
  v_model text := btrim(coalesce(p_model, ''));
  v_serial text := nullif(btrim(coalesce(p_serial, '')), '');
  v_id    uuid;
begin
  if v_uid is null then
    raise exception 'Entre na sua conta para pedir a coleta' using errcode = '28000';
  end if;

  if p_registration is not null then
    select r.brand, r.model, r.serial_number into v_brand, v_model, v_serial
    from public.product_registrations r where r.id = p_registration and r.owner_id = v_uid;
    if not found then
      raise exception 'Produto não encontrado na sua conta' using errcode = '22023';
    end if;
  end if;

  if char_length(v_model) < 2 or char_length(v_model) > 80 then
    raise exception 'Informe o modelo do equipamento' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_problem, ''))) < 5 or char_length(p_problem) > 1000 then
    raise exception 'Descreva o defeito (mínimo de 5 letras)' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) < 3 or char_length(p_name) > 120 then
    raise exception 'Informe o nome de quem entrega o equipamento' using errcode = '22023';
  end if;
  if char_length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) not between 10 and 13 then
    raise exception 'Informe um telefone com DDD' using errcode = '22023';
  end if;
  if char_length(v_zip) <> 8 then
    raise exception 'CEP inválido' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_street, ''))) < 2 or char_length(btrim(coalesce(p_number, ''))) < 1
     or char_length(btrim(coalesce(p_neighborhood, ''))) < 2 or char_length(btrim(coalesce(p_city, ''))) < 2 then
    raise exception 'Preencha o endereço completo da coleta' using errcode = '22023';
  end if;
  if upper(btrim(coalesce(p_state, ''))) !~ '^[A-Z]{2}$' then
    raise exception 'Estado inválido (use a sigla, ex.: SP)' using errcode = '22023';
  end if;
  if p_packages is null or p_packages not between 1 and 20 then
    raise exception 'Quantidade de volumes inválida' using errcode = '22023';
  end if;
  if p_preferred is not null and (p_preferred < v_today or p_preferred > v_today + 60) then
    raise exception 'Escolha uma data a partir de hoje e dentro de 60 dias' using errcode = '22023';
  end if;
  if char_length(coalesce(p_notes, '')) > 500 then
    raise exception 'Observações longas demais (máximo 500 letras)' using errcode = '22023';
  end if;
  if (select count(*) from public.pickup_requests where owner_id = v_uid and status in ('requested', 'scheduled', 'collected')) >= 5 then
    raise exception 'Você já tem 5 coletas em andamento. Aguarde a conclusão para pedir outra.' using errcode = '53400';
  end if;

  insert into public.pickup_requests (
    owner_id, registration_id, brand, model, serial_number, problem, contact_name, contact_phone,
    zip_code, street, number, complement, neighborhood, city, state, packages, preferred_date, notes
  ) values (
    v_uid, p_registration, v_brand, v_model, v_serial, btrim(p_problem), btrim(p_name), btrim(p_phone),
    v_zip, btrim(p_street), btrim(p_number), nullif(btrim(coalesce(p_complement, '')), ''), btrim(p_neighborhood),
    btrim(p_city), upper(btrim(p_state)), p_packages, p_preferred, nullif(btrim(coalesce(p_notes, '')), '')
  ) returning id into v_id;

  insert into public.pickup_events (pickup_id, status, summary, actor_name)
  values (v_id, 'requested', 'Coleta solicitada', btrim(p_name));
  return v_id;
end;
$$;

-- O cliente cancela enquanto ainda não foi coletada.
create or replace function public.cancel_my_pickup(p_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.pickup_requests%rowtype;
begin
  if v_uid is null then
    raise exception 'Entre na sua conta' using errcode = '28000';
  end if;
  select * into v_row from public.pickup_requests where id = p_id and owner_id = v_uid for update;
  if not found then
    raise exception 'Coleta não encontrada' using errcode = 'P0002';
  end if;
  if v_row.status not in ('requested', 'scheduled') then
    raise exception 'Esta coleta já foi realizada e não pode mais ser cancelada. Fale com a assistência.' using errcode = '22023';
  end if;

  update public.pickup_requests
     set status = 'cancelled', cancel_reason = nullif(left(btrim(coalesce(p_reason, '')), 300), ''), updated_at = now()
   where id = p_id;
  insert into public.pickup_events (pickup_id, status, summary, actor_name)
  values (p_id, 'cancelled', 'Cancelada pelo cliente', v_row.contact_name);
end;
$$;

-- A equipe atualiza a coleta (agenda, transportadora, código, recebimento).
create or replace function public.staff_update_pickup(
  p_id uuid, p_status text, p_carrier text, p_tracking_code text, p_tracking_url text,
  p_scheduled_for date, p_order_id text, p_message text, p_staff_notes text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row     public.pickup_requests%rowtype;
  v_actor   text := public.current_actor_name();
  v_carrier text := nullif(left(btrim(coalesce(p_carrier, '')), 60), '');
  v_code    text := nullif(upper(regexp_replace(coalesce(p_tracking_code, ''), '\s+', '', 'g')), '');
  v_url     text := nullif(btrim(coalesce(p_tracking_url, '')), '');
  v_msg     text := nullif(left(btrim(coalesce(p_message, '')), 300), '');
  v_summary text;
begin
  if auth.uid() is null or not public.is_staff() then
    raise exception 'Não autorizado' using errcode = '28000';
  end if;
  if p_status not in ('requested', 'scheduled', 'collected', 'received', 'cancelled') then
    raise exception 'Situação inválida' using errcode = '22023';
  end if;
  if v_url is not null and v_url !~* '^https://[^\s]+$' then
    raise exception 'O link de rastreio deve começar com https://' using errcode = '22023';
  end if;
  if v_code is not null and char_length(v_code) > 60 then
    raise exception 'Código de rastreio longo demais' using errcode = '22023';
  end if;
  if p_status = 'scheduled' and p_scheduled_for is null then
    raise exception 'Informe a data da coleta' using errcode = '22023';
  end if;
  if p_status = 'cancelled' and v_msg is null then
    raise exception 'Informe o motivo do cancelamento (o cliente verá)' using errcode = '22023';
  end if;
  if p_order_id is not null and btrim(p_order_id) <> ''
     and not exists (select 1 from public.service_orders where id = btrim(p_order_id)) then
    raise exception 'OS % não encontrada', p_order_id using errcode = 'P0002';
  end if;

  select * into v_row from public.pickup_requests where id = p_id for update;
  if not found then
    raise exception 'Coleta não encontrada' using errcode = 'P0002';
  end if;

  update public.pickup_requests set
    status        = p_status,
    carrier       = v_carrier,
    tracking_code = v_code,
    tracking_url  = v_url,
    scheduled_for = p_scheduled_for,
    order_id      = nullif(btrim(coalesce(p_order_id, '')), ''),
    cancel_reason = case when p_status = 'cancelled' then v_msg else null end,
    staff_notes   = nullif(left(btrim(coalesce(p_staff_notes, '')), 1000), ''),
    updated_at    = now()
  where id = p_id;

  if p_status is distinct from v_row.status then
    v_summary := case p_status
      when 'requested' then 'Coleta voltou para "solicitada"'
      when 'scheduled' then 'Coleta agendada para ' || to_char(p_scheduled_for, 'DD/MM/YYYY') || coalesce(' · ' || v_carrier, '')
      when 'collected' then 'Equipamento coletado' || coalesce(' · ' || v_carrier, '') || coalesce(' · rastreio ' || v_code, '')
      when 'received'  then 'Equipamento recebido na MCI' || coalesce(' · OS ' || nullif(btrim(coalesce(p_order_id, '')), ''), '')
      else 'Coleta cancelada: ' || v_msg
    end;
    insert into public.pickup_events (pickup_id, status, summary, actor_name) values (p_id, p_status, v_summary, v_actor);
  elsif v_code is distinct from v_row.tracking_code and v_code is not null then
    insert into public.pickup_events (pickup_id, status, summary, actor_name)
    values (p_id, p_status, 'Código de rastreio informado: ' || v_code, v_actor);
  elsif p_scheduled_for is distinct from v_row.scheduled_for and p_scheduled_for is not null then
    insert into public.pickup_events (pickup_id, status, summary, actor_name)
    values (p_id, p_status, 'Nova data da coleta: ' || to_char(p_scheduled_for, 'DD/MM/YYYY'), v_actor);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Envio da OS ao cliente (rastreável)
-- ---------------------------------------------------------------------------
alter table public.service_orders add column if not exists shipping_carrier       text;
alter table public.service_orders add column if not exists shipping_tracking_code  text;
alter table public.service_orders add column if not exists shipping_tracking_url   text;
alter table public.service_orders add column if not exists shipped_at              timestamptz;
alter table public.service_orders add column if not exists delivery_eta            date;

-- Registra (ou corrige) o envio. Transportadora em branco = desfazer o envio.
create or replace function public.register_shipment(
  p_order_id text, p_carrier text, p_code text, p_url text, p_eta date
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_carrier text := nullif(left(btrim(coalesce(p_carrier, '')), 60), '');
  v_code    text := nullif(upper(regexp_replace(coalesce(p_code, ''), '\s+', '', 'g')), '');
  v_url     text := nullif(btrim(coalesce(p_url, '')), '');
  v_had     boolean;
begin
  if auth.uid() is null or not public.is_staff() then
    raise exception 'Não autorizado' using errcode = '28000';
  end if;
  select shipped_at is not null into v_had from public.service_orders where id = p_order_id;
  if not found then
    raise exception 'OS % não encontrada', p_order_id using errcode = 'P0002';
  end if;

  if v_carrier is null then
    update public.service_orders
       set shipping_carrier = null, shipping_tracking_code = null, shipping_tracking_url = null,
           shipped_at = null, delivery_eta = null
     where id = p_order_id;
    if v_had then
      perform public.log_event('service', p_order_id, 'shipment', 'Envio desfeito', '{}'::jsonb);
    end if;
    return;
  end if;

  if v_url is not null and v_url !~* '^https://[^\s]+$' then
    raise exception 'O link de rastreio deve começar com https://' using errcode = '22023';
  end if;
  if v_code is not null and char_length(v_code) > 60 then
    raise exception 'Código de rastreio longo demais' using errcode = '22023';
  end if;
  if p_eta is not null and p_eta < current_date - 30 then
    raise exception 'Previsão de entrega inválida' using errcode = '22023';
  end if;

  update public.service_orders
     set shipping_carrier = v_carrier, shipping_tracking_code = v_code, shipping_tracking_url = v_url,
         shipped_at = coalesce(shipped_at, now()), delivery_eta = p_eta
   where id = p_order_id;

  perform public.log_event('service', p_order_id, 'shipment',
    'Enviado por ' || v_carrier || coalesce(' · rastreio ' || v_code, ''),
    jsonb_build_object('carrier', v_carrier, 'code', v_code, 'eta', p_eta));
end;
$$;

-- Link público de acompanhamento: passa a mostrar o envio.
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
      'technical_report',  v_order.technical_report,
      'shipping_carrier',  v_order.shipping_carrier,
      'shipping_code',     v_order.shipping_tracking_code,
      'shipping_url',      v_order.shipping_tracking_url,
      'shipped_at',        v_order.shipped_at,
      'delivery_eta',      v_order.delivery_eta
    ),
    'items',    v_items,
    'steps',    v_steps,
    'history',  v_history,
    'settings', coalesce(v_settings, '{}'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Permissões
-- ---------------------------------------------------------------------------
revoke all on function public.request_pickup(uuid, text, text, text, text, text, text, text, text, text, text, text, text, text, integer, date, text) from public, anon;
revoke all on function public.cancel_my_pickup(uuid, text)                                         from public, anon;
revoke all on function public.staff_update_pickup(uuid, text, text, text, text, date, text, text, text) from public, anon;
revoke all on function public.register_shipment(text, text, text, text, date)                      from public, anon;
grant execute on function public.request_pickup(uuid, text, text, text, text, text, text, text, text, text, text, text, text, text, integer, date, text) to authenticated;
grant execute on function public.cancel_my_pickup(uuid, text)                                      to authenticated;
grant execute on function public.staff_update_pickup(uuid, text, text, text, text, date, text, text, text) to authenticated;
grant execute on function public.register_shipment(text, text, text, text, date)                   to authenticated;
revoke all on function public.get_tracking_order(text, uuid) from public;
grant execute on function public.get_tracking_order(text, uuid) to anon, authenticated;

commit;
