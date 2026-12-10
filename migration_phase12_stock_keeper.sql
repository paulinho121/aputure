-- ============================================================================
-- Fase 12 — Perfil "Almoxarife": responsável pelo estoque, vê SÓ o estoque
--
-- O que o almoxarife faz:  ver e editar peças, contar e ajustar saldo (com motivo),
--   registrar recebimento de mercadoria e tirar fotos dos produtos.
-- O que ele NÃO enxerga (o banco bloqueia, não só a tela): OS, orçamentos, clientes,
--   vendas, garantias, relatórios, equipe, nuvem e manutenção.
-- Reservas: ele vê quanto cada peça está reservada, por uma função que devolve só
--   "peça e quantidade" (sem cliente, sem valores de OS).
--
-- Pré-requisito: fases 0 a 11. Rode DEPOIS da fase 11 e não rode de novo as fases 8 e 11
-- (elas voltariam as funções para a versão sem almoxarife). Esta aqui pode repetir.
-- ============================================================================
begin;

-- 1. O perfil existe em perfis e em convites
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('admin', 'tecnico', 'atendente', 'almoxarife', 'cliente'));

alter table public.staff_invites drop constraint if exists staff_invites_role_check;
alter table public.staff_invites add constraint staff_invites_role_check
  check (role in ('admin', 'tecnico', 'atendente', 'almoxarife'));

-- 2. "Equipe do estoque" = equipe geral + almoxarife. is_staff() continua SEM o almoxarife,
--    então todas as tabelas internas seguem fechadas para ele.
create or replace function public.is_stock_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.my_role() in ('admin', 'tecnico', 'atendente', 'almoxarife'), false);
$$;
revoke all on function public.is_stock_staff() from public, anon;
grant execute on function public.is_stock_staff() to authenticated;

-- 3. Só as tabelas do estoque abrem para ele
do $$
declare
  t text;
begin
  foreach t in array array['parts', 'brands', 'stock_movements', 'goods_receipts', 'goods_receipt_items'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists "staff_only" on public.%I', t);
      execute format(
        'create policy "staff_only" on public.%I as restrictive for all to authenticated '
        'using ((select public.is_stock_staff())) with check ((select public.is_stock_staff()))', t);
    end if;
  end loop;
end $$;

drop policy if exists "staff_read" on public.goods_receipts;
create policy "staff_read" on public.goods_receipts for select to authenticated using (public.is_stock_staff());
drop policy if exists "staff_read" on public.goods_receipt_items;
create policy "staff_read" on public.goods_receipt_items for select to authenticated using (public.is_stock_staff());

-- 4. Fotos dos produtos (bucket público de peças): almoxarife também envia e apaga
drop policy if exists "part_photos_insert" on storage.objects;
drop policy if exists "part_photos_delete" on storage.objects;
create policy "part_photos_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'part-photos' and public.has_role('admin', 'tecnico', 'atendente', 'almoxarife'));
create policy "part_photos_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'part-photos' and public.has_role('admin', 'tecnico', 'atendente', 'almoxarife'));

drop policy if exists "staff_or_invoices_only" on storage.objects;
create policy "staff_or_invoices_only" on storage.objects as restrictive for all to authenticated
  using ((select public.is_staff()) or bucket_id = 'warranty-invoices' or (bucket_id = 'part-photos' and (select public.is_stock_staff())))
  with check ((select public.is_staff()) or bucket_id = 'warranty-invoices' or (bucket_id = 'part-photos' and (select public.is_stock_staff())));

-- 5. Funções que ganham o almoxarife (mesmo corpo de antes, só a lista de perfis muda)
create or replace function public.set_user_role(p_user_id uuid, p_role text, p_name text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old text;
begin
  if not public.has_role('admin') then
    raise exception 'Apenas administradores podem alterar perfis' using errcode = '42501';
  end if;
  if p_role not in ('admin', 'tecnico', 'atendente', 'almoxarife', 'cliente') then
    raise exception 'Perfil inválido: %', p_role using errcode = '22023';
  end if;

  select case when is_master then 'admin' else role end into v_old
  from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'Usuário não encontrado' using errcode = 'P0002';
  end if;

  if v_old = 'admin' and p_role <> 'admin'
     and (select count(*) from public.profiles where is_master or role = 'admin') <= 1 then
    raise exception 'O sistema precisa de pelo menos um administrador' using errcode = '23514';
  end if;

  update public.profiles
     set role = p_role,
         full_name = case when p_name is null then full_name else nullif(btrim(p_name), '') end,
         updated_at = now()
   where id = p_user_id;
end;
$$;

create or replace function public.add_staff_member(p_email text, p_role text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.has_role('admin') then
    raise exception 'Apenas administradores podem alterar perfis' using errcode = '42501';
  end if;
  if p_role not in ('admin', 'tecnico', 'atendente', 'almoxarife') then
    raise exception 'Perfil inválido: %', p_role using errcode = '22023';
  end if;

  select id into v_id from public.profiles where lower(email) = lower(btrim(p_email));
  if v_id is null then
    raise exception 'Nenhuma conta com o e-mail %. A pessoa precisa criar a conta (ou você cria em Authentication → Users) antes.', btrim(p_email)
      using errcode = 'P0002';
  end if;

  perform public.set_user_role(v_id, p_role);
  return v_id;
end;
$$;

create or replace function public.adjust_stock(p_part_id uuid, p_new_qty integer, p_note text)
returns integer
language plpgsql
set search_path = public
as $$
declare
  v_old int;
begin
  if not public.has_role('admin', 'tecnico', 'almoxarife') then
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
  if not public.is_stock_staff() then
    raise exception 'Seu perfil não registra recebimentos' using errcode = '42501';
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

create or replace function public.create_staff_invite(
  p_role text, p_email text default null, p_name text default null, p_days integer default 7
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_token text;
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_name  text := nullif(btrim(coalesce(p_name, '')), '');
  v_days  integer := greatest(1, least(coalesce(p_days, 7), 30));
  v_id    uuid;
  v_exp   timestamptz;
begin
  if not public.has_role('admin') then
    raise exception 'Apenas administradores podem convidar' using errcode = '42501';
  end if;
  if p_role not in ('admin', 'tecnico', 'atendente', 'almoxarife') then
    raise exception 'Perfil inválido: %', p_role using errcode = '22023';
  end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'E-mail inválido' using errcode = '22023';
  end if;
  if v_name is not null and char_length(v_name) > 80 then
    raise exception 'Nome muito longo (máximo 80 letras)' using errcode = '22023';
  end if;
  -- Evita encher a tabela: no máximo 50 convites aguardando.
  if (select count(*) from public.staff_invites i
       where i.used_at is null and i.revoked_at is null and i.expires_at > now()) >= 50 then
    raise exception 'Há convites demais aguardando. Cancele os que não vai usar.' using errcode = '54000';
  end if;
  -- Já existe equipe com este e-mail? Não precisa de convite (basta mudar o perfil).
  if v_email is not null and exists (
       select 1 from public.profiles p
        where lower(p.email) = v_email and (p.is_master or p.role in ('admin', 'tecnico', 'atendente', 'almoxarife'))) then
    raise exception 'Este e-mail já faz parte da equipe.' using errcode = '23505';
  end if;

  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_exp := now() + make_interval(days => v_days);

  insert into public.staff_invites (token_hash, role, email, full_name, created_by, expires_at)
  values (public.invite_hash(v_token), p_role, v_email, v_name, auth.uid(), v_exp)
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'token', v_token, 'role', p_role,
                            'email', v_email, 'name', v_name, 'expires_at', v_exp);
end;
$$;

-- 6. Reservas por peça, sem dados de cliente: o que cada OS aberta / venda pendente segura.
--    Devolve [{ "kind": "os"|"oc", "id": "...", "status": "...", "items": [{ "part_id", "qty" }] }]
create or replace function public.stock_reservations()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_stock_staff() then
    raise exception 'Apenas a equipe do estoque vê as reservas' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(d) from (
      select jsonb_build_object('kind', 'os', 'id', o.id, 'status', o.status,
               'items', jsonb_agg(jsonb_build_object('part_id', i.part_id, 'qty', i.quantity - i.consumed_qty))) as d
        from public.service_orders o
        join public.service_order_items i on i.service_order_id = o.id
       where o.status not in ('Entregue', 'Devolução') and i.quantity - i.consumed_qty > 0 and i.part_id is not null
       group by o.id, o.status
      union all
      select jsonb_build_object('kind', 'oc', 'id', o.id, 'status', o.status,
               'items', jsonb_agg(jsonb_build_object('part_id', i.part_id, 'qty', i.quantity)))
        from public.purchase_orders o
        join public.purchase_order_items i on i.purchase_order_id = o.id
       where o.status = 'Pendente' and not coalesce(o.stock_deducted, false) and i.quantity > 0 and i.part_id is not null
       group by o.id, o.status
    ) x
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.stock_reservations() from public, anon;
grant execute on function public.stock_reservations() to authenticated;

commit;
