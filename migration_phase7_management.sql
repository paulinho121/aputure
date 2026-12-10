-- =============================================================================
-- FASE 7 — Gestão: pedidos de peças de garantia (à Aputure) e acompanhamento
-- Rode no SQL Editor do Supabase DEPOIS das migrations das fases 0, 4, 5 e 6.
-- Pode ser repetida sem problema.
--
-- O que muda:
--   1. Tabela warranty_part_requests: pedido de peças ligado a uma OS, com nº do pedido
--      no portal da Aputure, status, rastreio e previsão de chegada.
--   2. Só a equipe lê; quem escreve são as funções abaixo (com histórico na OS).
--
-- Obs.: os relatórios (estoque, serviços, garantia) usam tabelas que já existem.
-- =============================================================================

begin;

create table if not exists public.warranty_part_requests (
  id              uuid primary key default gen_random_uuid(),
  order_id        text not null references public.service_orders(id) on delete cascade,
  portal_ref      text,                      -- nº do pedido/ticket no portal da Aputure
  status          text not null default 'requested'
                  check (status in ('requested', 'approved', 'shipped', 'received', 'cancelled')),
  items           jsonb not null default '[]'::jsonb
                  check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 30),
  tracking_code   text,
  carrier         text,
  eta             date,                      -- previsão de chegada
  notes           text,
  requested_at    timestamptz not null default clock_timestamp(),
  approved_at     timestamptz,
  shipped_at      timestamptz,
  received_at     timestamptz,
  created_by      uuid default auth.uid(),
  created_by_name text default public.current_actor_name(),
  updated_at      timestamptz not null default clock_timestamp()
);
create index if not exists warranty_part_requests_order_idx  on public.warranty_part_requests (order_id);
create index if not exists warranty_part_requests_status_idx on public.warranty_part_requests (status, requested_at desc);

alter table public.warranty_part_requests enable row level security;

drop policy if exists "staff_read" on public.warranty_part_requests;
create policy "staff_read" on public.warranty_part_requests for select to authenticated using (public.is_staff());

-- Barreira: quem não é da equipe (cliente) não enxerga nada, mesmo que alguém crie outra política.
drop policy if exists "staff_only" on public.warranty_part_requests;
create policy "staff_only" on public.warranty_part_requests as restrictive to authenticated using (public.is_staff());

revoke insert, update, delete on public.warranty_part_requests from anon, authenticated;
grant select on public.warranty_part_requests to authenticated;

-- Texto curto dos itens, para o histórico da OS ("2× Fonte 24V, 1× Placa").
create or replace function public.part_request_summary(p_items jsonb)
returns text
language sql
immutable
as $$
  select coalesce(string_agg(format('%s× %s', i->>'qty', i->>'name'), ', '), '')
  from jsonb_array_elements(p_items) i;
$$;

-- -----------------------------------------------------------------------------
-- Criar pedido
-- p_items: [{ "code": "AP-PS-600", "name": "Fonte 24V", "qty": 2 }, ...]
-- -----------------------------------------------------------------------------
create or replace function public.create_part_request(
  p_order_id text, p_items jsonb, p_portal_ref text default null, p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_items jsonb;
  v_id uuid;
begin
  if not public.is_staff() then
    raise exception 'Apenas a equipe pode pedir peças' using errcode = '42501';
  end if;
  if not exists (select 1 from public.service_orders where id = p_order_id) then
    raise exception 'OS % não encontrada', p_order_id using errcode = 'P0002';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30 then
    raise exception 'Informe de 1 a 30 peças' using errcode = '22023';
  end if;

  -- Normaliza e valida cada peça (nome obrigatório, quantidade inteira de 1 a 999).
  select jsonb_agg(jsonb_build_object(
           'code', nullif(btrim(coalesce(i->>'code', '')), ''),
           'name', btrim(i->>'name'),
           'qty',  (i->>'qty')::int))
    into v_items
  from jsonb_array_elements(p_items) i
  where true;

  if exists (
    select 1 from jsonb_array_elements(v_items) i
    where coalesce(i->>'name', '') = '' or char_length(i->>'name') > 120
       or (i->>'qty')::int not between 1 and 999
  ) then
    raise exception 'Cada peça precisa de nome (até 120 letras) e quantidade de 1 a 999' using errcode = '22023';
  end if;
  if char_length(coalesce(p_notes, '')) > 2000 or char_length(coalesce(p_portal_ref, '')) > 80 then
    raise exception 'Texto longo demais' using errcode = '22023';
  end if;

  insert into public.warranty_part_requests (order_id, portal_ref, items, notes)
  values (p_order_id, nullif(btrim(coalesce(p_portal_ref, '')), ''), v_items, nullif(btrim(coalesce(p_notes, '')), ''))
  returning id into v_id;

  perform public.log_event('service', p_order_id, 'parts',
    'Peças de garantia solicitadas: ' || public.part_request_summary(v_items),
    jsonb_build_object('request_id', v_id, 'portal_ref', p_portal_ref));
  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Atualizar pedido (status, rastreio, previsão...). Os campos são substituídos pelos
-- valores enviados; a tela manda o valor atual de quem não mudou.
-- Pedido recebido ou cancelado não volta atrás.
-- -----------------------------------------------------------------------------
create or replace function public.update_part_request(
  p_id uuid, p_status text, p_portal_ref text default null, p_tracking text default null,
  p_carrier text default null, p_eta date default null, p_notes text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.warranty_part_requests%rowtype;
  v_rank_old int;
  v_rank_new int;
  v_label constant jsonb := '{"requested":"Solicitado","approved":"Aprovado","shipped":"Enviado","received":"Recebido","cancelled":"Cancelado"}';
begin
  if not public.is_staff() then
    raise exception 'Apenas a equipe pode atualizar pedidos de peças' using errcode = '42501';
  end if;
  select * into r from public.warranty_part_requests where id = p_id for update;
  if not found then
    raise exception 'Pedido não encontrado' using errcode = 'P0002';
  end if;
  if p_status not in ('requested', 'approved', 'shipped', 'received', 'cancelled') then
    raise exception 'Status inválido' using errcode = '22023';
  end if;
  if char_length(coalesce(p_notes, '')) > 2000 or char_length(coalesce(p_portal_ref, '')) > 80
     or char_length(coalesce(p_tracking, '')) > 80 or char_length(coalesce(p_carrier, '')) > 60 then
    raise exception 'Texto longo demais' using errcode = '22023';
  end if;
  if r.status in ('received', 'cancelled') and p_status <> r.status then
    raise exception 'Pedido % já está %: não dá para mudar o status', coalesce(r.portal_ref, left(r.id::text, 8)), lower(v_label->>r.status)
      using errcode = '22023';
  end if;

  v_rank_old := array_position(array['requested', 'approved', 'shipped', 'received'], r.status);
  v_rank_new := array_position(array['requested', 'approved', 'shipped', 'received'], p_status);
  if p_status <> 'cancelled' and v_rank_new < v_rank_old then
    raise exception 'O status não pode voltar de % para %', lower(v_label->>r.status), lower(v_label->>p_status)
      using errcode = '22023';
  end if;

  update public.warranty_part_requests set
    status        = p_status,
    portal_ref    = nullif(btrim(coalesce(p_portal_ref, '')), ''),
    tracking_code = nullif(btrim(coalesce(p_tracking, '')), ''),
    carrier       = nullif(btrim(coalesce(p_carrier, '')), ''),
    eta           = p_eta,
    notes         = nullif(btrim(coalesce(p_notes, '')), ''),
    approved_at   = case when p_status in ('approved', 'shipped', 'received') then coalesce(approved_at, clock_timestamp()) else approved_at end,
    shipped_at    = case when p_status in ('shipped', 'received') then coalesce(shipped_at, clock_timestamp()) else shipped_at end,
    received_at   = case when p_status = 'received' then coalesce(received_at, clock_timestamp()) else received_at end,
    updated_at    = clock_timestamp()
  where id = p_id;

  if p_status is distinct from r.status then
    perform public.log_event('service', r.order_id, 'parts',
      format('Pedido de peças%s: %s → %s%s',
             case when coalesce(nullif(btrim(coalesce(p_portal_ref, r.portal_ref, '')), ''), '') <> ''
                  then ' ' || coalesce(nullif(btrim(p_portal_ref), ''), r.portal_ref) else '' end,
             v_label->>r.status, v_label->>p_status,
             case when p_status = 'shipped' and coalesce(btrim(p_tracking), '') <> ''
                  then ' (rastreio ' || btrim(p_tracking) || ')' else '' end),
      jsonb_build_object('request_id', p_id, 'from', r.status, 'to', p_status));
  elsif p_tracking is distinct from r.tracking_code and coalesce(btrim(p_tracking), '') <> '' then
    perform public.log_event('service', r.order_id, 'parts',
      'Rastreio do pedido de peças: ' || btrim(p_tracking),
      jsonb_build_object('request_id', p_id));
  end if;
end;
$$;

revoke all on function public.create_part_request(text, jsonb, text, text) from public, anon;
revoke all on function public.update_part_request(uuid, text, text, text, text, date, text) from public, anon;
grant execute on function public.create_part_request(text, jsonb, text, text) to authenticated;
grant execute on function public.update_part_request(uuid, text, text, text, text, date, text) to authenticated;

commit;
