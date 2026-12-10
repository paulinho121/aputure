-- =============================================================================
-- FASE 9 — Painel de acompanhamento da TV
-- Rode no SQL Editor do Supabase DEPOIS das fases 0, 4 e 5. Pode ser repetida.
--
-- O que muda:
--   1. Tabela tv_board (uma linha): liga/desliga o painel e guarda a CHAVE do link.
--   2. tv_board_data(chave): devolve, para quem tem a chave, só o que é seguro mostrar
--      numa TV de sala de espera: nº da OS, modelo, situação, dias na oficina e, por
--      técnico (só o primeiro nome), a OS em que trabalha e a etapa atual do roteiro.
--      Nunca devolve cliente, série, defeito, valores ou e-mails.
--   3. tv_settings / tv_set_enabled / tv_rotate_token: só administrador.
-- =============================================================================

begin;

create table if not exists public.tv_board (
  id         boolean primary key default true check (id),   -- sempre uma única linha
  enabled    boolean not null default false,
  token      uuid    not null default gen_random_uuid(),
  updated_at timestamptz not null default now()
);
insert into public.tv_board (id) values (true) on conflict (id) do nothing;

-- Ninguém lê nem grava direto: só as funções abaixo (que conferem a chave ou o perfil).
alter table public.tv_board enable row level security;
revoke all on public.tv_board from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Administração (só admin)
-- ---------------------------------------------------------------------------
create or replace function public.tv_settings()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_role('admin') then
    raise exception 'Apenas administradores gerenciam o painel da TV' using errcode = '42501';
  end if;
  return (select jsonb_build_object('enabled', enabled, 'token', token) from public.tv_board where id);
end;
$$;

create or replace function public.tv_set_enabled(p_enabled boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_role('admin') then
    raise exception 'Apenas administradores gerenciam o painel da TV' using errcode = '42501';
  end if;
  update public.tv_board set enabled = coalesce(p_enabled, false), updated_at = now() where id;
  return (select jsonb_build_object('enabled', enabled, 'token', token) from public.tv_board where id);
end;
$$;

-- Gera uma chave nova: o link antigo (e qualquer TV com ele) para de funcionar na hora.
create or replace function public.tv_rotate_token()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_role('admin') then
    raise exception 'Apenas administradores gerenciam o painel da TV' using errcode = '42501';
  end if;
  update public.tv_board set token = gen_random_uuid(), updated_at = now() where id;
  return (select jsonb_build_object('enabled', enabled, 'token', token) from public.tv_board where id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Dados da TV (chamada pública, protegida pela chave)
-- ---------------------------------------------------------------------------
create or replace function public.tv_board_data(p_token uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_ok boolean;
begin
  select (enabled and token = p_token) into v_ok from public.tv_board where id;
  if not coalesce(v_ok, false) then
    return null;
  end if;

  return jsonb_build_object(
    'generated_at', now(),

    -- Fila: tudo que ainda está na oficina, do mais antigo para o mais novo.
    'queue', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', q.id, 'model', q.model, 'status', q.status,
               'entry_date', q.entry_date, 'warranty', q.service_type = 'Warranty')
             order by q.entry_date, q.id)
      from (
        select o.id, o.model, o.status, o.entry_date, o.service_type
        from public.service_orders o
        where o.status not in ('Entregue', 'Devolução')
        order by o.entry_date, o.id
        limit 120
      ) q
    ), '[]'::jsonb),

    -- Equipe: quem está cronometrando agora (com OS e etapa) e quem está disponível.
    'team', coalesce((
      select jsonb_agg(t.j order by t.working desc, t.name)
      from (
        select
          initcap(split_part(split_part(coalesce(nullif(btrim(p.full_name), ''), p.email, 'Técnico'), '@', 1), ' ', 1)) as name,
          (w.order_id is not null) as working,
          jsonb_build_object(
            'name', initcap(split_part(split_part(coalesce(nullif(btrim(p.full_name), ''), p.email, 'Técnico'), '@', 1), ' ', 1)),
            'order_id', w.order_id,
            'model', o.model,
            'started_at', w.started_at,
            'step_phase', st.phase,
            'step_title', st.title,
            'steps_done', coalesce(pr.done, 0),
            'steps_total', coalesce(pr.total, 0)
          ) as j
        from public.profiles p
        left join lateral (
          select s.order_id, s.started_at
          from public.work_sessions s
          where s.user_id = p.id and s.ended_at is null and s.started_at > now() - interval '12 hours'
          order by s.started_at desc limit 1
        ) w on true
        left join public.service_orders o on o.id = w.order_id
        -- Etapa atual = primeira ainda não feita que o cliente pode ver.
        left join lateral (
          select rs.phase, rs.title
          from public.repair_steps rs
          where rs.order_id = w.order_id and not rs.done and rs.visible_to_client
          order by rs.position limit 1
        ) st on true
        left join lateral (
          select count(*) filter (where rs.done) as done, count(*) as total
          from public.repair_steps rs where rs.order_id = w.order_id
        ) pr on true
        where p.role = 'tecnico'
           or w.order_id is not null
           or exists (select 1 from public.work_sessions s2 where s2.user_id = p.id and s2.started_at > now() - interval '14 days')
      ) t
    ), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Permissões
-- ---------------------------------------------------------------------------
revoke all on function public.tv_settings()              from public, anon;
revoke all on function public.tv_set_enabled(boolean)    from public, anon;
revoke all on function public.tv_rotate_token()          from public, anon;
revoke all on function public.tv_board_data(uuid)        from public;
grant execute on function public.tv_settings()           to authenticated;
grant execute on function public.tv_set_enabled(boolean) to authenticated;
grant execute on function public.tv_rotate_token()       to authenticated;
grant execute on function public.tv_board_data(uuid)     to anon, authenticated;

commit;
