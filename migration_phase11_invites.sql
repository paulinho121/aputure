-- ============================================================================
-- Fase 11 — Acesso da equipe somente por convite
--
-- Como funciona:
--   1. O administrador gera um convite em Equipe (perfil + e-mail/nome opcionais) e recebe um LINK.
--   2. A pessoa abre o link, cria a conta e já nasce com o perfil do convite.
--   3. O link vale UMA vez e expira (padrão 7 dias). Pode ser cancelado antes de usar.
--
-- Segurança:
--   - O banco só guarda o HASH do código; o código em si aparece uma única vez, para o admin.
--   - A regra mora no banco (gatilho de criação de usuário), não na tela: quem chamar a API
--     direto, sem convite válido, continua entrando como "cliente" (sem acesso ao sistema).
--   - Se o convite tiver e-mail, só vale para aquele e-mail.
--
-- Pré-requisito: fases 0, 5 e 6. Seguro para rodar mais de uma vez.
-- ============================================================================
begin;

create table if not exists public.staff_invites (
  id          uuid primary key default gen_random_uuid(),
  token_hash  text not null unique,
  role        text not null check (role in ('admin', 'tecnico', 'atendente')),
  email       text,
  full_name   text,
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  used_at     timestamptz,
  used_by     uuid references auth.users(id) on delete set null,
  revoked_at  timestamptz,
  constraint staff_invites_email_len check (email is null or char_length(email) <= 254),
  constraint staff_invites_name_len  check (full_name is null or char_length(full_name) <= 80)
);

-- Tudo passa pelas funções abaixo: sem política = ninguém lê/escreve a tabela direto.
alter table public.staff_invites enable row level security;
revoke all on public.staff_invites from anon, authenticated;

create index if not exists staff_invites_created_idx on public.staff_invites (created_at desc);

-- Hash do código (o que fica gravado).
create or replace function public.invite_hash(p_token text)
returns text
language sql
immutable
set search_path = public
as $$
  select encode(sha256(convert_to(btrim(coalesce(p_token, '')), 'UTF8')), 'hex');
$$;

-- Estado de um convite: 'pending' | 'used' | 'revoked' | 'expired'.
create or replace function public.invite_state(i public.staff_invites)
returns text
language sql
stable
set search_path = public
as $$
  select case
    when i.used_at is not null    then 'used'
    when i.revoked_at is not null then 'revoked'
    when i.expires_at <= now()    then 'expired'
    else 'pending'
  end;
$$;

-- ---------------------------------------------------------------------------
-- Admin: gerar convite. Devolve o código UMA vez (guarda só o hash).
-- ---------------------------------------------------------------------------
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
  if p_role not in ('admin', 'tecnico', 'atendente') then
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
        where lower(p.email) = v_email and (p.is_master or p.role in ('admin', 'tecnico', 'atendente'))) then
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

-- Admin: lista (recentes primeiro). Nunca devolve o código nem o hash.
create or replace function public.list_staff_invites()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.has_role('admin') then
    raise exception 'Apenas administradores podem ver convites' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', i.id, 'role', i.role, 'email', i.email, 'name', i.full_name,
             'state', public.invite_state(i), 'created_at', i.created_at,
             'expires_at', i.expires_at, 'used_at', i.used_at,
             'used_by', (select coalesce(u.email, '') from auth.users u where u.id = i.used_by)
           ) order by i.created_at desc)
      from (select * from public.staff_invites order by created_at desc limit 100) i
  ), '[]'::jsonb);
end;
$$;

-- Admin: cancelar um convite que ainda não foi usado.
create or replace function public.revoke_staff_invite(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_role('admin') then
    raise exception 'Apenas administradores podem cancelar convites' using errcode = '42501';
  end if;
  update public.staff_invites
     set revoked_at = now()
   where id = p_id and used_at is null and revoked_at is null;
  if not found then
    raise exception 'Convite não encontrado ou já utilizado' using errcode = 'P0002';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Público: o que a tela do link mostra antes de a pessoa criar a conta.
-- Não revela nada de quem convidou; o código tem 256 bits, então não há como adivinhar.
-- ---------------------------------------------------------------------------
create or replace function public.invite_info(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  i public.staff_invites;
  v_state text;
begin
  select * into i from public.staff_invites where token_hash = public.invite_hash(p_token);
  if not found then
    return jsonb_build_object('valid', false, 'reason', 'not_found');
  end if;
  v_state := public.invite_state(i);
  if v_state <> 'pending' then
    return jsonb_build_object('valid', false, 'reason', v_state);
  end if;
  return jsonb_build_object('valid', true, 'role', i.role, 'email', i.email,
                            'name', i.full_name, 'expires_at', i.expires_at);
end;
$$;

-- ---------------------------------------------------------------------------
-- Pessoa que já tem conta (ex.: criou como cliente) e abriu o link logada.
-- ---------------------------------------------------------------------------
create or replace function public.accept_staff_invite(p_token text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  i public.staff_invites;
  v_mail text;
begin
  if auth.uid() is null then
    raise exception 'Entre na sua conta para aceitar o convite' using errcode = '42501';
  end if;

  select * into i from public.staff_invites
   where token_hash = public.invite_hash(p_token) for update;
  if not found or public.invite_state(i) <> 'pending' then
    raise exception 'Convite inválido, usado ou expirado. Peça um novo ao administrador.' using errcode = 'P0002';
  end if;

  select lower(u.email) into v_mail from auth.users u where u.id = auth.uid();
  if i.email is not null and i.email <> v_mail then
    raise exception 'Este convite é para outro e-mail (%).', i.email using errcode = '42501';
  end if;

  insert into public.profiles (id, email, full_name, role)
  values (auth.uid(), v_mail, i.full_name, i.role)
  on conflict (id) do update
    set role = excluded.role,
        full_name = coalesce(public.profiles.full_name, excluded.full_name),
        updated_at = now();

  update public.staff_invites set used_at = now(), used_by = auth.uid() where id = i.id;
  return i.role;
end;
$$;

-- ---------------------------------------------------------------------------
-- Gatilho de criação de conta: se vier um convite válido, a conta já nasce com o perfil.
-- Sem convite (ou convite ruim) continua como "cliente" — nunca vira equipe sozinho.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  i public.staff_invites;
  v_token text := nullif(btrim(new.raw_user_meta_data ->> 'invite_token'), '');
  v_name  text := nullif(btrim(new.raw_user_meta_data ->> 'name'), '');
begin
  if v_token is not null then
    select * into i from public.staff_invites
     where token_hash = public.invite_hash(v_token) for update;
    if found
       and public.invite_state(i) = 'pending'
       and (i.email is null or i.email = lower(coalesce(new.email, ''))) then
      insert into public.profiles (id, email, full_name, role)
      values (new.id, new.email, coalesce(v_name, i.full_name), i.role)
      on conflict (id) do nothing;
      update public.staff_invites set used_at = now(), used_by = new.id where id = i.id;
      return new;
    end if;
  end if;

  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, v_name)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Permissões das funções
-- ---------------------------------------------------------------------------
revoke all on function public.invite_hash(text)                               from public, anon, authenticated;
revoke all on function public.invite_state(public.staff_invites)              from public, anon, authenticated;
revoke all on function public.create_staff_invite(text, text, text, integer)  from public, anon;
revoke all on function public.list_staff_invites()                            from public, anon;
revoke all on function public.revoke_staff_invite(uuid)                       from public, anon;
revoke all on function public.accept_staff_invite(text)                       from public, anon;
revoke all on function public.invite_info(text)                               from public;
grant execute on function public.create_staff_invite(text, text, text, integer) to authenticated;
grant execute on function public.list_staff_invites()                           to authenticated;
grant execute on function public.revoke_staff_invite(uuid)                      to authenticated;
grant execute on function public.accept_staff_invite(text)                      to authenticated;
grant execute on function public.invite_info(text)                              to anon, authenticated;

commit;
