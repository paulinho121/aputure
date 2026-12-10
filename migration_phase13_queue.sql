-- ============================================================================
-- Fase 13 — Fila de manutenção: novo status "Aguardando Manutenção"
--
-- Fluxo:  Em Análise → Aguardando Aprovação → (Aguardando Peça) → AGUARDANDO MANUTENÇÃO → Em Reparo
--
-- O equipamento aprovado entra na fila e a ordem da fila é a ORDEM DE APROVAÇÃO
-- (quem foi aprovado primeiro é consertado primeiro). O banco carimba `approved_at`
-- sozinho; ninguém altera essa data pelo navegador.
--
-- O status é um texto livre (não há trava de lista), então nada de antigo quebra.
-- Pré-requisito: fases 0, 4 e 9. Seguro para rodar mais de uma vez.
-- ============================================================================
begin;

alter table public.service_orders add column if not exists approved_at timestamptz;

-- Quem já passou pela aprovação ganha a data do primeiro "aprovado" registrado no histórico.
update public.service_orders o
   set approved_at = x.at
  from (
    select e.order_id, min(e.created_at) as at
      from public.order_events e
     where e.order_type = 'service' and e.kind = 'status'
       and e.data ->> 'from' = 'Aguardando Aprovação'
       and e.data ->> 'to' in ('Aguardando Manutenção', 'Aguardando Peça', 'Em Reparo')
     group by e.order_id
  ) x
 where o.id = x.order_id and o.approved_at is null;

create index if not exists service_orders_queue_idx
  on public.service_orders (approved_at, id) where status = 'Aguardando Manutenção';

-- Carimbo da aprovação: a primeira vez que a OS sai de "Aguardando Aprovação" aprovada,
-- ou entra na fila. Depois disso a data não muda (voltar da peça mantém o lugar na fila).
create or replace function public.trg_service_order_approval_stamp()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    new.approved_at := case when new.status = 'Aguardando Manutenção' then now() else null end;
    return new;
  end if;

  new.approved_at := old.approved_at;  -- a data só muda por esta regra
  if new.status is distinct from old.status
     and (new.status = 'Aguardando Manutenção'
          or (old.status = 'Aguardando Aprovação' and new.status in ('Aguardando Peça', 'Em Reparo'))) then
    new.approved_at := coalesce(old.approved_at, now());
  end if;
  return new;
end;
$$;

drop trigger if exists service_order_approval_stamp on public.service_orders;
create trigger service_order_approval_stamp
  before insert or update on public.service_orders
  for each row execute function public.trg_service_order_approval_stamp();

-- Aprovar/recusar pelo link público: aprovado agora entra na FILA (Aguardando Manutenção).
-- Aceita 'Em Reparo' também, para telas antigas abertas no navegador não pararem de funcionar.
create or replace function public.update_order_status_public(
  p_order_id text, p_token uuid, p_new_status text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_new_status not in ('Aguardando Manutenção', 'Em Reparo', 'Devolução') then
    return false;
  end if;

  update public.service_orders
     set status = case when p_new_status = 'Devolução' then 'Devolução' else 'Aguardando Manutenção' end
   where id = p_order_id
     and tracking_token = p_token
     and status = 'Aguardando Aprovação';

  return found;
end;
$$;
revoke all on function public.update_order_status_public(text, uuid, text) from public;
grant execute on function public.update_order_status_public(text, uuid, text) to anon, authenticated;

-- Painel da TV: a fila passa a trazer a data de aprovação (ordena a coluna da manutenção).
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
               'entry_date', q.entry_date, 'approved_at', q.approved_at, 'warranty', q.service_type = 'Warranty')
             order by q.entry_date, q.id)
      from (
        select o.id, o.model, o.status, o.entry_date, o.approved_at, o.service_type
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

commit;
