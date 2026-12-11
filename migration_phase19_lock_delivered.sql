-- ============================================================================
-- Fase 19 — OS entregue = somente leitura
--
-- Quando o processo termina (status "Entregue"), a OS não pode mais ser alterada nem excluída:
-- nem os dados, nem as peças, as etapas do roteiro, as fotos ou as anotações. A trava fica no
-- BANCO (vale para qualquer tela, API ou usuário, inclusive administrador).
--
-- O que continua funcionando numa OS entregue:
--   * consultar tudo (telas, impressão, acompanhamento do cliente);
--   * o faturamento: enviar orçamento/nota e arquivar o XML da NF (tabelas próprias);
--   * eventos automáticos do sistema no histórico (ex.: "NF emitida pelo faturamento");
--   * fechar o cronômetro de um técnico que ainda estava aberto na OS.
--
-- Única saída: reopen_service_order(OS, motivo) — só administrador, com motivo, volta para "Pronto"
-- e deixa o registro no histórico. A limpeza de fotos antigas (admin) também é permitida.
--
-- Pré-requisitos: fases 4 (order_events/log_event), 5 (work_sessions, repair_photos), 10 (purge de fotos).
-- Seguro para rodar mais de uma vez.
-- ============================================================================
begin;

-- Chave de exceção, ligada só dentro das funções abaixo (vale apenas na transação atual).
create or replace function public.order_unlock_on()
returns boolean
language sql
stable
as $$ select coalesce(current_setting('app.order_unlock', true), '') = 'on' $$;

-- A OS (pela linha) está entregue?
create or replace function public.is_order_delivered(p_order_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$ select exists (select 1 from public.service_orders where id = p_order_id and status = 'Entregue') $$;

revoke all on function public.is_order_delivered(text) from public, anon;
grant execute on function public.is_order_delivered(text) to authenticated;

-- 1) A própria OS: não altera nem exclui.
create or replace function public.trg_service_order_lock()
returns trigger
language plpgsql
as $$
begin
  if old.status = 'Entregue' and not public.order_unlock_on() then
    raise exception 'OS % já foi entregue: somente leitura. Um administrador pode reabri-la, se necessário.', old.id
      using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists service_order_lock on public.service_orders;
create trigger service_order_lock
  before update or delete on public.service_orders
  for each row execute function public.trg_service_order_lock();

-- 2) Itens da OS: peças, etapas do roteiro e fotos. O nome da coluna da OS vem como argumento do gatilho.
create or replace function public.trg_order_child_lock()
returns trigger
language plpgsql
as $$
declare
  v_order text := case when tg_op = 'DELETE' then to_jsonb(old) ->> tg_argv[0] else to_jsonb(new) ->> tg_argv[0] end;
begin
  if not public.order_unlock_on() and public.is_order_delivered(v_order) then
    raise exception 'OS % já foi entregue: somente leitura.', v_order using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists service_order_items_lock on public.service_order_items;
create trigger service_order_items_lock
  before insert or update or delete on public.service_order_items
  for each row execute function public.trg_order_child_lock('service_order_id');

drop trigger if exists repair_steps_lock on public.repair_steps;
create trigger repair_steps_lock
  before insert or update or delete on public.repair_steps
  for each row execute function public.trg_order_child_lock('order_id');

drop trigger if exists repair_photos_lock on public.repair_photos;
create trigger repair_photos_lock
  before insert or update or delete on public.repair_photos
  for each row execute function public.trg_order_child_lock('order_id');

-- Cronômetro: não se começa a trabalhar numa OS entregue (fechar uma sessão aberta continua permitido).
drop trigger if exists work_sessions_lock on public.work_sessions;
create trigger work_sessions_lock
  before insert on public.work_sessions
  for each row execute function public.trg_order_child_lock('order_id');

-- 3) Anotações e avisos ao cliente feitos pela equipe (os eventos automáticos do sistema seguem livres).
create or replace function public.trg_order_event_lock()
returns trigger
language plpgsql
as $$
begin
  if new.order_type = 'service' and new.kind in ('note', 'notified')
     and not public.order_unlock_on() and public.is_order_delivered(new.order_id) then
    raise exception 'OS % já foi entregue: somente leitura.', new.order_id using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists order_event_lock on public.order_events;
create trigger order_event_lock
  before insert on public.order_events
  for each row execute function public.trg_order_event_lock();

-- 4) Reabrir (única saída): administrador, com motivo. Volta para "Pronto".
create or replace function public.reopen_service_order(p_order_id text, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if auth.uid() is null or not public.has_role('admin') then
    raise exception 'Só o administrador pode reabrir uma OS entregue' using errcode = '42501';
  end if;
  if char_length(v_reason) < 5 or char_length(v_reason) > 500 then
    raise exception 'Informe o motivo da reabertura (de 5 a 500 caracteres)' using errcode = '22023';
  end if;

  select status into v_status from public.service_orders where id = p_order_id for update;
  if not found then
    raise exception 'OS % não encontrada', p_order_id using errcode = 'P0002';
  end if;
  if v_status <> 'Entregue' then
    raise exception 'A OS % não está entregue', p_order_id using errcode = '22023';
  end if;

  perform set_config('app.order_unlock', 'on', true);
  update public.service_orders set status = 'Pronto' where id = p_order_id;
  perform set_config('app.order_unlock', 'off', true);

  perform public.log_event('service', p_order_id, 'status',
    'OS reaberta pelo administrador (voltou para Pronto): ' || v_reason,
    jsonb_build_object('reopened', true, 'reason', v_reason));
end;
$$;

revoke all on function public.reopen_service_order(text, text) from public, anon;
grant execute on function public.reopen_service_order(text, text) to authenticated;

-- 5) Limpeza de fotos antigas (admin) apaga fotos de OS entregues por desenho: libera a exceção só aqui.
create or replace function public.purge_old_order_photos(p_days integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n integer;
begin
  if not public.has_role('admin') then
    raise exception 'Apenas administradores podem limpar fotos' using errcode = '42501';
  end if;
  if coalesce(p_days, 0) < 30 then
    raise exception 'Informe pelo menos 30 dias' using errcode = '22023';
  end if;
  perform set_config('app.order_unlock', 'on', true);
  with d as (
    delete from public.repair_photos ph
    using public.service_orders so
    where so.id = ph.order_id and so.status = 'Entregue' and so.entry_date < now() - make_interval(days => p_days)
    returning 1
  )
  select count(*) into v_n from d;
  perform set_config('app.order_unlock', 'off', true);
  return v_n;
end;
$$;

revoke all on function public.purge_old_order_photos(integer) from public, anon;
grant execute on function public.purge_old_order_photos(integer) to authenticated;

commit;
