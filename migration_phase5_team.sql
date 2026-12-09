-- =============================================================================
-- FASE 5 — Equipe, tempo de trabalho e fotos do reparo
-- Rode no SQL Editor do Supabase DEPOIS de migration_phase0_security_integrity.sql
-- e migration_phase4_workshop.sql. Pode ser repetida sem problema.
--
-- O que muda:
--   1. Perfis de acesso: admin / técnico / atendente (admin = quem já é "master").
--   2. Ações sensíveis passam a ser barradas no BANCO (não só escondidas na tela):
--      excluir OS/OC/peças, editar etapas do reparo, iniciar cronômetro, definir perfis.
--   3. Cronômetro de trabalho por OS e por técnico.
--   4. Fotos por etapa/OS (bucket privado), com opção de mostrar ao cliente no rastreio.
--
-- ATENÇÃO: quem hoje não é master vira "técnico". Depois de rodar, entre como admin,
-- abra "Equipe" e ajuste o perfil de cada pessoa (ex.: balcão = atendente).
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Perfis
-- -----------------------------------------------------------------------------
alter table public.profiles add column if not exists full_name text;
alter table public.profiles add column if not exists role text not null default 'tecnico';
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('admin', 'tecnico', 'atendente'));

-- Quem já era master continua com acesso total.
update public.profiles set role = 'admin' where is_master and role <> 'admin';

-- Usuários criados antes do gatilho de perfis (se houver) ganham um perfil.
insert into public.profiles (id, email)
select u.id, u.email from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id)
on conflict (id) do nothing;

-- is_master e role andam juntos (o app antigo e o SQL antigo ainda usam is_master).
create or replace function public.trg_profile_role_sync()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    if new.is_master then new.role := 'admin';
    else new.is_master := (new.role = 'admin'); end if;
  elsif new.role is distinct from old.role then
    new.is_master := (new.role = 'admin');
  elsif new.is_master is distinct from old.is_master then
    new.role := case when new.is_master then 'admin'
                     when old.role = 'admin' then 'tecnico'
                     else old.role end;
  end if;
  return new;
end;
$$;
drop trigger if exists profile_role_sync on public.profiles;
create trigger profile_role_sync
  before insert or update on public.profiles
  for each row execute function public.trg_profile_role_sync();

-- Perfil de quem está logado ('admin' | 'tecnico' | 'atendente'; nulo se não houver login).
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
                   from public.profiles p where p.id = auth.uid()), 'tecnico')
  end;
$$;

create or replace function public.has_role(variadic p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.my_role() = any (p_roles), false);
$$;

-- Nome de quem age: nome cadastrado, senão e-mail (usado no histórico e nos carimbos).
create or replace function public.current_actor_name()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select nullif(btrim(p.full_name), '') from public.profiles p where p.id = auth.uid()),
    (select p.email from public.profiles p where p.id = auth.uid()),
    auth.jwt() ->> 'email',
    'sistema'
  );
$$;

-- Admin define perfil e nome de alguém. Nunca deixa o sistema sem administrador.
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
  if p_role not in ('admin', 'tecnico', 'atendente') then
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

-- Cada pessoa pode ajustar o próprio nome (aparece no histórico e nos carimbos).
create or replace function public.set_my_name(p_name text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.profiles set full_name = nullif(btrim(p_name), ''), updated_at = now()
  where id = auth.uid();
$$;

-- -----------------------------------------------------------------------------
-- 2. Barreiras no banco
-- -----------------------------------------------------------------------------
-- Exclusões de documentos e de peças: só admin. (Sessões sem usuário de app, como o
-- SQL Editor, continuam podendo; o visitante anônimo já não tem permissão de apagar.)
create or replace function public.trg_require_admin_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.has_role('admin') then
    raise exception 'Apenas administradores podem excluir (%).', tg_table_name using errcode = '42501';
  end if;
  return old;
end;
$$;

drop trigger if exists require_admin_delete on public.service_orders;
create trigger require_admin_delete before delete on public.service_orders
  for each row execute function public.trg_require_admin_delete();
drop trigger if exists require_admin_delete on public.purchase_orders;
create trigger require_admin_delete before delete on public.purchase_orders
  for each row execute function public.trg_require_admin_delete();
drop trigger if exists require_admin_delete on public.parts;
create trigger require_admin_delete before delete on public.parts
  for each row execute function public.trg_require_admin_delete();

-- Etapas e roteiros: todos leem; só admin e técnico alteram (atendente apenas acompanha).
drop policy if exists "authenticated_all" on public.repair_steps;
drop policy if exists "authenticated_read" on public.repair_steps;
drop policy if exists "workshop_write" on public.repair_steps;
create policy "authenticated_read" on public.repair_steps for select to authenticated using (true);
create policy "workshop_write" on public.repair_steps for all to authenticated
  using (public.has_role('admin', 'tecnico')) with check (public.has_role('admin', 'tecnico'));

drop policy if exists "authenticated_all" on public.repair_templates;
drop policy if exists "authenticated_read" on public.repair_templates;
drop policy if exists "workshop_write" on public.repair_templates;
create policy "authenticated_read" on public.repair_templates for select to authenticated using (true);
create policy "workshop_write" on public.repair_templates for all to authenticated
  using (public.has_role('admin', 'tecnico')) with check (public.has_role('admin', 'tecnico'));

-- -----------------------------------------------------------------------------
-- 3. Cronômetro de trabalho
-- -----------------------------------------------------------------------------
create table if not exists public.work_sessions (
  id         uuid primary key default gen_random_uuid(),
  order_id   text not null references public.service_orders(id) on delete cascade,
  user_id    uuid not null,
  user_name  text not null,
  started_at timestamptz not null default now(),
  ended_at   timestamptz,
  constraint work_sessions_order_ok check (ended_at is null or ended_at >= started_at)
);
create index if not exists work_sessions_order_idx on public.work_sessions (order_id, started_at);
create index if not exists work_sessions_user_idx  on public.work_sessions (user_id, started_at);
-- Cada pessoa só pode ter UM cronômetro aberto por vez.
create unique index if not exists work_sessions_one_open on public.work_sessions (user_id) where ended_at is null;

alter table public.work_sessions enable row level security;
drop policy if exists "authenticated_read" on public.work_sessions;
create policy "authenticated_read" on public.work_sessions for select to authenticated using (true);
-- Só as funções abaixo escrevem; ninguém edita horas pelo cliente.
revoke insert, update, delete on public.work_sessions from anon, authenticated;
grant select on public.work_sessions to authenticated;

-- Um cronômetro esquecido ligado não vira "3 dias de trabalho": limite de 12 h por sessão.
create or replace function public.close_open_work(p_user uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  s record;
  v_end timestamptz;
  v_secs integer := 0;
begin
  for s in select * from public.work_sessions where user_id = p_user and ended_at is null for update loop
    v_end := least(clock_timestamp(), s.started_at + interval '12 hours');
    update public.work_sessions set ended_at = v_end where id = s.id;
    v_secs := floor(extract(epoch from (v_end - s.started_at)))::integer;
    if v_secs >= 60 then
      perform public.log_event('service', s.order_id, 'work',
        'Trabalhou ' || case when v_secs >= 3600
                             then (v_secs / 3600) || ' h ' || lpad(((v_secs % 3600) / 60)::text, 2, '0') || ' min'
                             else (v_secs / 60) || ' min' end
        || ' (' || s.user_name || ')',
        jsonb_build_object('seconds', v_secs, 'user_id', s.user_id));
    end if;
  end loop;
  return v_secs;
end;
$$;

create or replace function public.start_work(p_order_id text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.has_role('admin', 'tecnico') then
    raise exception 'Seu perfil não permite cronometrar trabalho' using errcode = '42501';
  end if;
  if not exists (select 1 from public.service_orders where id = p_order_id) then
    raise exception 'OS % não encontrada', p_order_id using errcode = 'P0002';
  end if;

  perform public.close_open_work(auth.uid());

  insert into public.work_sessions (order_id, user_id, user_name)
  values (p_order_id, auth.uid(), public.current_actor_name())
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.stop_work()
returns integer
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Não autenticado' using errcode = '28000';
  end if;
  return public.close_open_work(auth.uid());
end;
$$;

-- Resumo para a tela Equipe: horas por pessoa e por OS no período.
-- Admin vê todos; os demais veem só o próprio tempo. Sessão aberta conta até agora (máx. 12 h).
create or replace function public.work_summary(p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_admin boolean := public.has_role('admin');
  v_by_user jsonb;
  v_by_order jsonb;
begin
  if auth.uid() is null then
    raise exception 'Não autenticado' using errcode = '28000';
  end if;

  with s as (
    select w.order_id, w.user_id, w.user_name,
           floor(extract(epoch from (
             least(coalesce(w.ended_at, least(now(), w.started_at + interval '12 hours')), p_to)
             - greatest(w.started_at, p_from)
           )))::integer as secs
    from public.work_sessions w
    where w.started_at < p_to
      and coalesce(w.ended_at, w.started_at + interval '12 hours') > p_from
      and (v_admin or w.user_id = auth.uid())
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', user_id, 'user_name', user_name, 'seconds', secs, 'orders', orders
         ) order by secs desc), '[]'::jsonb)
  into v_by_user
  from (select user_id, max(user_name) as user_name, sum(greatest(secs, 0))::integer as secs,
               count(distinct order_id) as orders from s group by user_id) t;

  with s as (
    select w.order_id,
           floor(extract(epoch from (
             least(coalesce(w.ended_at, least(now(), w.started_at + interval '12 hours')), p_to)
             - greatest(w.started_at, p_from)
           )))::integer as secs
    from public.work_sessions w
    where w.started_at < p_to
      and coalesce(w.ended_at, w.started_at + interval '12 hours') > p_from
      and (v_admin or w.user_id = auth.uid())
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'order_id', order_id, 'seconds', secs
         ) order by secs desc), '[]'::jsonb)
  into v_by_order
  from (select order_id, sum(greatest(secs, 0))::integer as secs from s group by order_id
        order by 2 desc limit 15) t;

  return jsonb_build_object('by_user', v_by_user, 'by_order', v_by_order);
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Fotos do reparo
-- -----------------------------------------------------------------------------
create table if not exists public.repair_photos (
  id                uuid primary key default gen_random_uuid(),
  order_id          text not null references public.service_orders(id) on delete cascade,
  step_id           uuid references public.repair_steps(id) on delete set null,
  path              text not null unique,           -- arquivo no bucket privado "repair-photos"
  thumb             text,                           -- miniatura (data URL) usada na tela e no rastreio
  caption           text,
  visible_to_client boolean not null default false,
  created_by        uuid default auth.uid(),
  created_by_name   text default public.current_actor_name(),
  created_at        timestamptz not null default now()
);
create index if not exists repair_photos_order_idx on public.repair_photos (order_id, created_at);

alter table public.repair_photos enable row level security;
drop policy if exists "authenticated_read" on public.repair_photos;
drop policy if exists "workshop_write" on public.repair_photos;
create policy "authenticated_read" on public.repair_photos for select to authenticated using (true);
create policy "workshop_write" on public.repair_photos for all to authenticated
  using (public.has_role('admin', 'tecnico')) with check (public.has_role('admin', 'tecnico'));
grant select, insert, update, delete on public.repair_photos to authenticated;

create or replace function public.trg_repair_photo_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.log_event('service', new.order_id, 'photo',
      'Foto anexada' || coalesce(': ' || nullif(btrim(new.caption), ''), ''),
      jsonb_build_object('photo_id', new.id, 'step_id', new.step_id, 'visible', new.visible_to_client));
  elsif new.visible_to_client is distinct from old.visible_to_client then
    perform public.log_event('service', new.order_id, 'photo',
      case when new.visible_to_client then 'Foto liberada para o cliente' else 'Foto ocultada do cliente' end
      || coalesce(': ' || nullif(btrim(new.caption), ''), ''),
      jsonb_build_object('photo_id', new.id, 'visible', new.visible_to_client));
  end if;
  return new;
end;
$$;
drop trigger if exists repair_photo_audit on public.repair_photos;
create trigger repair_photo_audit
  after insert or update on public.repair_photos
  for each row execute function public.trg_repair_photo_audit();

-- Bucket privado: só quem trabalha na bancada envia/apaga; todo usuário logado visualiza.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('repair-photos', 'repair-photos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false, file_size_limit = 10485760,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "repair_photos_read"   on storage.objects;
drop policy if exists "repair_photos_insert" on storage.objects;
drop policy if exists "repair_photos_delete" on storage.objects;
create policy "repair_photos_read"   on storage.objects for select to authenticated
  using (bucket_id = 'repair-photos');
create policy "repair_photos_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'repair-photos' and public.has_role('admin', 'tecnico'));
create policy "repair_photos_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'repair-photos' and public.has_role('admin', 'tecnico'));

-- Rastreio público: miniaturas das fotos liberadas, mediante o mesmo token da OS.
-- (Não se abre o bucket ao público: assim ninguém consegue listar fotos de outros clientes.)
create or replace function public.get_tracking_photos(p_order_id text, p_token uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.service_orders where id = p_order_id and tracking_token = p_token) then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'caption', ph.caption,
             'at',      ph.created_at,
             'step',    s.title,
             'image',   ph.thumb
           ) order by ph.created_at)
    from (select * from public.repair_photos
          where order_id = p_order_id and visible_to_client and thumb is not null
          order by created_at limit 24) ph
    left join public.repair_steps s on s.id = ph.step_id
  ), '[]'::jsonb);
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Permissões
-- -----------------------------------------------------------------------------
revoke all on function public.my_role()                                  from public, anon;
revoke all on function public.has_role(text[])                           from public, anon;
revoke all on function public.set_user_role(uuid, text, text)            from public, anon;
revoke all on function public.set_my_name(text)                          from public, anon;
revoke all on function public.close_open_work(uuid)                      from public, anon, authenticated;
revoke all on function public.start_work(text)                           from public, anon;
revoke all on function public.stop_work()                                from public, anon;
revoke all on function public.work_summary(timestamptz, timestamptz)     from public, anon;
revoke all on function public.get_tracking_photos(text, uuid)            from public;
grant execute on function public.my_role()                               to authenticated;
grant execute on function public.has_role(text[])                        to authenticated;
grant execute on function public.set_user_role(uuid, text, text)         to authenticated;
grant execute on function public.set_my_name(text)                       to authenticated;
grant execute on function public.start_work(text)                        to authenticated;
grant execute on function public.stop_work()                             to authenticated;
grant execute on function public.work_summary(timestamptz, timestamptz)  to authenticated;
grant execute on function public.get_tracking_photos(text, uuid)         to anon, authenticated;

commit;
