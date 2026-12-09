-- =============================================================================
-- FASE 6 — Contas de cliente e cadastro de produto para garantia
-- Rode no SQL Editor do Supabase DEPOIS das migrations das fases 0, 4 e 5.
-- Pode ser repetida sem problema.
--
-- O QUE MUDA (importante):
--   1. Nasce o perfil "cliente". Quem cria conta pelo site vira cliente — nunca equipe.
--      A equipe é promovida pelo administrador, pelo e-mail, na tela Equipe.
--   2. TODAS as tabelas e arquivos internos passam a exigir perfil de equipe no banco.
--      Cliente logado não enxerga OS, estoque, clientes, nem os dados de outros clientes.
--   3. Cliente cadastra o produto + nota fiscal; a equipe aprova e define o prazo.
--   4. Consulta pública de garantia pelo nº de série (sem expor dados pessoais).
--
-- DEPOIS DE RODAR: ligue o cadastro de usuários no Supabase (Authentication →
-- Sign In / Providers → "Allow new users to sign up") e mantenha "Confirm email" ligado.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Perfil "cliente" e padrão seguro para novas contas
-- -----------------------------------------------------------------------------
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('admin', 'tecnico', 'atendente', 'cliente'));

-- Quem se cadastra sozinho NUNCA entra como equipe.
alter table public.profiles alter column role set default 'cliente';

alter table public.profiles add column if not exists phone    text;
alter table public.profiles add column if not exists document text;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, nullif(btrim(new.raw_user_meta_data ->> 'name'), ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Logado sem perfil não é equipe: vale o menor acesso.
create or replace function public.my_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when auth.uid() is null then null
    else coalesce((select case when p.is_master then 'admin' else p.role end
                   from public.profiles p where p.id = auth.uid()), 'cliente')
  end;
$$;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.my_role() in ('admin', 'tecnico', 'atendente'), false);
$$;

-- Admin define perfil (inclui "cliente" = remover da equipe). Nunca zera os administradores.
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
  if p_role not in ('admin', 'tecnico', 'atendente', 'cliente') then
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

-- Promove uma conta existente (criada no Supabase ou pelo próprio site) para a equipe.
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
  if p_role not in ('admin', 'tecnico', 'atendente') then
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

-- Dados de contato do próprio cliente.
create or replace function public.set_my_contact(p_name text, p_phone text, p_document text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.profiles
     set full_name = coalesce(nullif(btrim(p_name), ''), full_name),
         phone = nullif(btrim(p_phone), ''),
         document = nullif(btrim(p_document), ''),
         updated_at = now()
   where id = auth.uid();
$$;

-- -----------------------------------------------------------------------------
-- 2. Tranca: só EQUIPE enxerga/altera as tabelas internas
-- -----------------------------------------------------------------------------
-- Política RESTRITIVA vale em conjunto (E) com as demais: mesmo que uma tabela tenha
-- "authenticated pode tudo", cliente logado fica de fora.
do $$
declare
  t record;
begin
  for t in
    select c.relname as name
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
      and c.relname not in ('profiles', 'product_registrations')
  loop
    execute format('drop policy if exists "staff_only" on public.%I', t.name);
    execute format(
      'create policy "staff_only" on public.%I as restrictive for all to authenticated '
      'using ((select public.is_staff())) with check ((select public.is_staff()))', t.name);
  end loop;

  for t in
    select c.relname as name
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
      and c.relname not in ('profiles', 'product_registrations')
  loop
    raise notice 'ATENÇÃO: public.% está SEM RLS e fica exposta; ative o RLS.', t.name;
  end loop;
end $$;

-- Perfis: cada um lê o próprio; a equipe lê todos. (Antes qualquer logado lia todos.)
drop policy if exists "authenticated_read" on public.profiles;
drop policy if exists "own_or_staff_read" on public.profiles;
create policy "own_or_staff_read" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_staff()));

-- Arquivos: fora o bucket de notas fiscais, só equipe mexe em storage.
drop policy if exists "staff_or_invoices_only" on storage.objects;
create policy "staff_or_invoices_only" on storage.objects as restrictive for all to authenticated
  using ((select public.is_staff()) or bucket_id = 'warranty-invoices')
  with check ((select public.is_staff()) or bucket_id = 'warranty-invoices');

-- Funções "definer" que só pedem login passam a pedir equipe.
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
  if auth.uid() is null or not public.is_staff() then
    raise exception 'Não autorizado' using errcode = '28000';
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

create or replace function public.add_order_note(
  p_order_type text, p_order_id text, p_kind text, p_summary text, p_data jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_staff() then
    raise exception 'Não autorizado' using errcode = '28000';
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

-- -----------------------------------------------------------------------------
-- 3. Prazo padrão de garantia por marca
-- -----------------------------------------------------------------------------
alter table public.brands add column if not exists warranty_months integer not null default 12;
alter table public.brands drop constraint if exists brands_warranty_months_check;
alter table public.brands add constraint brands_warranty_months_check check (warranty_months between 1 and 120);

-- Lista pública para o formulário do cliente (só nome, logo e prazo).
create or replace function public.list_warranty_brands()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', b.id, 'name', b.name, 'logo_url', b.logo_url, 'warranty_months', b.warranty_months
         ) order by b.name), '[]'::jsonb)
  from public.brands b;
$$;

-- -----------------------------------------------------------------------------
-- 4. Produtos cadastrados pelos clientes
-- -----------------------------------------------------------------------------
create table if not exists public.product_registrations (
  id                uuid primary key default gen_random_uuid(),
  owner_id          uuid not null references auth.users(id) on delete cascade,
  brand             text not null,
  model             text not null,
  serial_number     text not null,
  serial_norm       text not null,                 -- maiúsculas, sem espaços (para achar e evitar duplicata)
  purchase_date     date not null,
  store             text,
  invoice_number    text,
  invoice_key       text check (invoice_key is null or invoice_key ~ '^[0-9]{44}$'),
  invoice_path      text not null,                 -- arquivo no bucket privado "warranty-invoices"
  customer_name     text not null,
  customer_phone    text not null,
  customer_email    text,
  customer_document text,
  status            text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reject_reason     text,
  warranty_months   integer check (warranty_months is null or warranty_months between 1 and 120),
  warranty_end      date,
  reviewed_by       uuid,
  reviewed_by_name  text,
  reviewed_at       timestamptz,
  created_at        timestamptz not null default now()
);
create index if not exists product_registrations_owner_idx  on public.product_registrations (owner_id, created_at desc);
create index if not exists product_registrations_status_idx on public.product_registrations (status, created_at);
-- O mesmo nº de série não pode ter dois cadastros ativos (evita nota emprestada / duplicata).
create unique index if not exists product_registrations_serial_active
  on public.product_registrations (lower(brand), serial_norm) where status in ('pending', 'approved');

alter table public.product_registrations enable row level security;
drop policy if exists "owner_or_staff_read" on public.product_registrations;
create policy "owner_or_staff_read" on public.product_registrations for select to authenticated
  using (owner_id = (select auth.uid()) or (select public.is_staff()));
-- Escrita só pelas funções abaixo: ninguém "se aprova" nem edita prazo direto.
revoke insert, update, delete on public.product_registrations from anon, authenticated;
revoke all on public.product_registrations from anon;
grant select on public.product_registrations to authenticated;

-- Bucket privado das notas fiscais.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('warranty-invoices', 'warranty-invoices', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update
  set public = false, file_size_limit = 10485760,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

-- Cada cliente guarda na própria pasta (<id do usuário>/arquivo) e só vê os seus.
drop policy if exists "invoices_owner_read"   on storage.objects;
drop policy if exists "invoices_staff_read"   on storage.objects;
drop policy if exists "invoices_owner_insert" on storage.objects;
drop policy if exists "invoices_owner_delete" on storage.objects;
create policy "invoices_owner_read" on storage.objects for select to authenticated
  using (bucket_id = 'warranty-invoices' and split_part(name, '/', 1) = (select auth.uid())::text);
create policy "invoices_staff_read" on storage.objects for select to authenticated
  using (bucket_id = 'warranty-invoices' and (select public.is_staff()));
create policy "invoices_owner_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'warranty-invoices' and split_part(name, '/', 1) = (select auth.uid())::text);
-- Só apaga o arquivo se nenhum cadastro (principalmente um aprovado) ainda depender dele.
create policy "invoices_owner_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'warranty-invoices'
         and split_part(name, '/', 1) = (select auth.uid())::text
         and not exists (select 1 from public.product_registrations r where r.invoice_path = name));

-- Cliente cadastra o produto.
create or replace function public.register_product(
  p_brand text, p_model text, p_serial text, p_purchase_date date, p_store text,
  p_invoice_number text, p_invoice_key text, p_invoice_path text,
  p_name text, p_phone text, p_document text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid    uuid := auth.uid();
  v_brand  text;
  v_norm   text := upper(regexp_replace(coalesce(p_serial, ''), '\s+', '', 'g'));
  v_today  date := (now() at time zone 'America/Sao_Paulo')::date;
  v_email  text;
  v_id     uuid;
begin
  if v_uid is null then
    raise exception 'Entre na sua conta para cadastrar o produto' using errcode = '28000';
  end if;

  select b.name into v_brand from public.brands b where lower(b.name) = lower(btrim(p_brand));
  if v_brand is null then
    raise exception 'Marca inválida' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_model, ''))) < 2 or char_length(p_model) > 80 then
    raise exception 'Informe o modelo do produto' using errcode = '22023';
  end if;
  if char_length(v_norm) < 3 or char_length(v_norm) > 40 then
    raise exception 'Número de série inválido' using errcode = '22023';
  end if;
  if p_purchase_date is null or p_purchase_date > v_today or p_purchase_date < v_today - interval '15 years' then
    raise exception 'Data da compra inválida' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) < 3 then
    raise exception 'Informe seu nome completo' using errcode = '22023';
  end if;
  if char_length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) < 10 then
    raise exception 'Informe um telefone com DDD' using errcode = '22023';
  end if;
  if p_invoice_key is not null and p_invoice_key !~ '^[0-9]{44}$' then
    raise exception 'A chave da nota deve ter 44 números' using errcode = '22023';
  end if;
  if p_invoice_path is null or split_part(p_invoice_path, '/', 1) <> v_uid::text
     or not exists (select 1 from storage.objects o where o.bucket_id = 'warranty-invoices' and o.name = p_invoice_path) then
    raise exception 'Envie a foto ou o PDF da nota fiscal' using errcode = '22023';
  end if;
  if (select count(*) from public.product_registrations where owner_id = v_uid) >= 100 then
    raise exception 'Limite de cadastros atingido. Fale com a assistência.' using errcode = '53400';
  end if;

  select email into v_email from public.profiles where id = v_uid;

  begin
    insert into public.product_registrations (
      owner_id, brand, model, serial_number, serial_norm, purchase_date, store,
      invoice_number, invoice_key, invoice_path,
      customer_name, customer_phone, customer_email, customer_document
    ) values (
      v_uid, v_brand, btrim(p_model), btrim(p_serial), v_norm, p_purchase_date, nullif(btrim(p_store), ''),
      nullif(btrim(p_invoice_number), ''), nullif(p_invoice_key, ''), p_invoice_path,
      btrim(p_name), btrim(p_phone), v_email, nullif(btrim(p_document), '')
    ) returning id into v_id;
  exception when unique_violation then
    raise exception 'Este número de série já tem um cadastro ativo. Se o produto é seu, fale com a assistência.' using errcode = '23505';
  end;

  update public.profiles
     set full_name = coalesce(full_name, btrim(p_name)),
         phone = btrim(p_phone),
         document = coalesce(nullif(btrim(p_document), ''), document),
         updated_at = now()
   where id = v_uid;

  return v_id;
end;
$$;

-- Cliente remove cadastro que ainda não foi aprovado (devolve o caminho do arquivo).
create or replace function public.delete_my_registration(p_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_path text;
begin
  delete from public.product_registrations
   where id = p_id and owner_id = auth.uid() and status <> 'approved'
  returning invoice_path into v_path;
  if v_path is null then
    raise exception 'Cadastro não encontrado ou já aprovado (fale com a assistência para alterá-lo)' using errcode = 'P0002';
  end if;
  return v_path;
end;
$$;

-- Equipe aprova (define o prazo) ou recusa (com motivo).
create or replace function public.review_registration(
  p_id uuid, p_approve boolean, p_months integer default null, p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.product_registrations%rowtype;
  v_months integer;
begin
  if not public.has_role('admin', 'atendente') then
    raise exception 'Seu perfil não permite aprovar garantias' using errcode = '42501';
  end if;

  select * into r from public.product_registrations where id = p_id for update;
  if not found then
    raise exception 'Cadastro não encontrado' using errcode = 'P0002';
  end if;

  begin
    if p_approve then
      v_months := coalesce(p_months, (select b.warranty_months from public.brands b where lower(b.name) = lower(r.brand)), 12);
      if v_months < 1 or v_months > 120 then
        raise exception 'Prazo inválido' using errcode = '22023';
      end if;
      update public.product_registrations
         set status = 'approved', reject_reason = null, warranty_months = v_months,
             warranty_end = (r.purchase_date + make_interval(months => v_months))::date,
             reviewed_by = auth.uid(), reviewed_by_name = public.current_actor_name(), reviewed_at = now()
       where id = p_id;
    else
      if char_length(btrim(coalesce(p_reason, ''))) < 3 then
        raise exception 'Informe o motivo da recusa (o cliente verá)' using errcode = '22023';
      end if;
      update public.product_registrations
         set status = 'rejected', reject_reason = btrim(p_reason), warranty_months = null, warranty_end = null,
             reviewed_by = auth.uid(), reviewed_by_name = public.current_actor_name(), reviewed_at = now()
       where id = p_id;
    end if;
  exception when unique_violation then
    raise exception 'Já existe outro cadastro ativo para este número de série' using errcode = '23505';
  end;
end;
$$;

-- Consulta pública por nº de série: só marca, modelo, situação e data final (sem dados pessoais).
create or replace function public.check_warranty(p_serial text, p_brand text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_norm  text := upper(regexp_replace(coalesce(p_serial, ''), '\s+', '', 'g'));
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if char_length(v_norm) < 3 or char_length(v_norm) > 40 then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'brand', r.brand,
             'model', r.model,
             'state', case when r.status = 'pending' then 'pending'
                           when r.warranty_end >= v_today then 'active' else 'expired' end,
             'warranty_end', r.warranty_end
           ))
    from public.product_registrations r
    where r.serial_norm = v_norm
      and r.status in ('pending', 'approved')
      and (p_brand is null or lower(r.brand) = lower(p_brand))
  ), '[]'::jsonb);
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Permissões
-- -----------------------------------------------------------------------------
revoke all on function public.is_staff()                                          from public, anon;
revoke all on function public.add_staff_member(text, text)                        from public, anon;
revoke all on function public.set_my_contact(text, text, text)                    from public, anon;
revoke all on function public.register_product(text, text, text, date, text, text, text, text, text, text, text) from public, anon;
revoke all on function public.delete_my_registration(uuid)                        from public, anon;
revoke all on function public.review_registration(uuid, boolean, integer, text)   from public, anon;
revoke all on function public.list_warranty_brands()                              from public;
revoke all on function public.check_warranty(text, text)                          from public;
revoke all on function public.next_document_id(text)                              from public, anon;
revoke all on function public.add_order_note(text, text, text, text, jsonb)       from public, anon;
grant execute on function public.is_staff()                                       to authenticated;
grant execute on function public.add_staff_member(text, text)                     to authenticated;
grant execute on function public.set_my_contact(text, text, text)                 to authenticated;
grant execute on function public.register_product(text, text, text, date, text, text, text, text, text, text, text) to authenticated;
grant execute on function public.delete_my_registration(uuid)                     to authenticated;
grant execute on function public.review_registration(uuid, boolean, integer, text) to authenticated;
grant execute on function public.list_warranty_brands()                           to anon, authenticated;
grant execute on function public.check_warranty(text, text)                       to anon, authenticated;
grant execute on function public.next_document_id(text)                           to authenticated;
grant execute on function public.add_order_note(text, text, text, text, jsonb)    to authenticated;

commit;
