-- ============================================================================
-- Fase 24 — Prazos (SLA) por situação da OS
--
--  * sla_rules: prazo máximo, em dias, que uma OS pode ficar em cada situação. Sem linha = prazo padrão do sistema;
--    linha com limit_days nulo = "sem prazo" nessa situação. Leitura: operação. Escrita: só administrador (funções abaixo).
--  * order_status_since(): para cada OS em aberto, desde quando ela está na situação atual (último evento de criação
--    ou mudança de status). É o que o app usa para destacar as OS atrasadas.
--
-- Pré-requisitos: fases 4 e 5. Seguro para rodar mais de uma vez.
-- ============================================================================
begin;

create table if not exists public.sla_rules (
  status          text primary key,
  limit_days      integer check (limit_days between 1 and 90),
  updated_at      timestamptz not null default now(),
  updated_by_name text
);
alter table public.sla_rules enable row level security;
drop policy if exists "ops_read" on public.sla_rules;
create policy "ops_read" on public.sla_rules for select to authenticated
  using (public.has_role('admin', 'tecnico', 'atendente'));
revoke all on public.sla_rules from anon, authenticated;
grant select on public.sla_rules to authenticated;

create or replace function public.save_sla_rule(p_status text, p_days integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.has_role('admin') then
    raise exception 'Só o administrador pode editar os prazos' using errcode = '42501';
  end if;
  if p_status not in ('Recebido', 'Em Análise', 'Aguardando Aprovação', 'Aguardando Peça', 'Aguardando Manutenção',
                      'Em Reparo', 'Pronto', 'Devolução') then
    raise exception 'Situação inválida' using errcode = '22023';
  end if;
  if p_days is not null and (p_days < 1 or p_days > 90) then
    raise exception 'O prazo precisa ser de 1 a 90 dias' using errcode = '22023';
  end if;
  insert into public.sla_rules (status, limit_days, updated_by_name)
  values (p_status, p_days, public.current_actor_name())
  on conflict (status) do update
    set limit_days = excluded.limit_days, updated_at = now(), updated_by_name = excluded.updated_by_name;
end;
$$;

create or replace function public.reset_sla_rule(p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.has_role('admin') then
    raise exception 'Só o administrador pode editar os prazos' using errcode = '42501';
  end if;
  delete from public.sla_rules where status = p_status;
end;
$$;

create or replace function public.order_status_since()
returns table (order_id text, status text, since timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select o.id, o.status,
         coalesce((select max(e.created_at) from public.order_events e
                    where e.order_type = 'service' and e.order_id = o.id and e.kind in ('created', 'status')),
                  o.created_at)
    from public.service_orders o
   where public.has_role('admin', 'tecnico', 'atendente')
     and o.status <> 'Entregue';
$$;

revoke all on function public.save_sla_rule(text, integer) from public, anon;
revoke all on function public.reset_sla_rule(text)          from public, anon;
revoke all on function public.order_status_since()          from public, anon;
grant execute on function public.save_sla_rule(text, integer) to authenticated;
grant execute on function public.reset_sla_rule(text)         to authenticated;
grant execute on function public.order_status_since()         to authenticated;

commit;
