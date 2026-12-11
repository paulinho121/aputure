-- ============================================================================
-- Fase 22 — Avisos ao cliente: fila de pendentes + textos das mensagens editáveis
--
--  * pending_customer_notices(statuses): para cada OS nas situações pedidas, diz se o cliente já foi avisado
--    DESTA situação (aviso registrado depois da última mudança de status) e o último aviso (canal, quando, quem).
--  * message_templates: texto da mensagem por situação (o administrador edita; sem linha = texto padrão do sistema).
--    Leitura: equipe da operação. Escrita: só pelas funções abaixo, só administrador.
--
-- Pré-requisitos: fases 4 e 5. Seguro para rodar mais de uma vez.
-- ============================================================================
begin;

create table if not exists public.message_templates (
  status          text primary key,
  body            text not null,
  updated_at      timestamptz not null default now(),
  updated_by_name text
);
alter table public.message_templates enable row level security;
drop policy if exists "ops_read" on public.message_templates;
create policy "ops_read" on public.message_templates for select to authenticated
  using (public.has_role('admin', 'tecnico', 'atendente'));
revoke all on public.message_templates from anon, authenticated;
grant select on public.message_templates to authenticated;

-- Situações da OS (as mesmas do sistema) e variáveis aceitas no texto.
create or replace function public.save_message_template(p_status text, p_body text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_body text := btrim(coalesce(p_body, ''));
  v_bad  text;
begin
  if auth.uid() is null or not public.has_role('admin') then
    raise exception 'Só o administrador pode editar os textos das mensagens' using errcode = '42501';
  end if;
  if p_status not in ('Recebido', 'Em Análise', 'Aguardando Aprovação', 'Aguardando Peça', 'Aguardando Manutenção',
                      'Em Reparo', 'Pronto', 'Devolução', 'Entregue') then
    raise exception 'Situação inválida' using errcode = '22023';
  end if;
  if char_length(v_body) < 10 or char_length(v_body) > 1000 then
    raise exception 'O texto precisa ter de 10 a 1000 caracteres' using errcode = '22023';
  end if;
  select string_agg(distinct m[1], ', ') into v_bad
    from regexp_matches(v_body, '\{([^}]*)\}', 'g') as m
   where m[1] not in ('nome', 'modelo', 'os', 'link', 'tecnico');
  if v_bad is not null then
    raise exception 'Variável desconhecida: {%}. Use {nome}, {modelo}, {os}, {link} e {tecnico}', v_bad using errcode = '22023';
  end if;

  insert into public.message_templates (status, body, updated_by_name)
  values (p_status, v_body, public.current_actor_name())
  on conflict (status) do update
    set body = excluded.body, updated_at = now(), updated_by_name = excluded.updated_by_name;
end;
$$;

create or replace function public.reset_message_template(p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.has_role('admin') then
    raise exception 'Só o administrador pode editar os textos das mensagens' using errcode = '42501';
  end if;
  delete from public.message_templates where status = p_status;
end;
$$;

-- Fila de avisos. "Avisado" = há um aviso registrado para a situação ATUAL feito depois da última mudança de situação.
create or replace function public.pending_customer_notices(p_statuses text[])
returns table (
  order_id         text,
  status           text,
  since            timestamptz,
  notified         boolean,
  last_notice_at   timestamptz,
  last_notice_channel text,
  last_notice_by   text
)
language sql
stable
security definer
set search_path = public
as $$
  select o.id, o.status, s.since,
         coalesce(n.at >= s.since, false),
         n.at, n.channel, n.by
    from public.service_orders o
   cross join lateral (
     select coalesce(max(e.created_at), o.created_at) as since
       from public.order_events e
      where e.order_type = 'service' and e.order_id = o.id and e.kind in ('created', 'status')
   ) s
   left join lateral (
     select e.created_at as at, e.data->>'channel' as channel, e.actor_name as by
       from public.order_events e
      where e.order_type = 'service' and e.order_id = o.id and e.kind = 'notified' and e.data->>'status' = o.status
      order by e.created_at desc
      limit 1
   ) n on true
   where public.has_role('admin', 'tecnico', 'atendente')
     and o.status = any (p_statuses)
   order by s.since;
$$;

revoke all on function public.save_message_template(text, text)    from public, anon;
revoke all on function public.reset_message_template(text)         from public, anon;
revoke all on function public.pending_customer_notices(text[])     from public, anon;
grant execute on function public.save_message_template(text, text) to authenticated;
grant execute on function public.reset_message_template(text)      to authenticated;
grant execute on function public.pending_customer_notices(text[])  to authenticated;

commit;
