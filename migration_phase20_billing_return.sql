-- ============================================================================
-- Fase 20 — Orçamento devolvido pelo faturamento para correção
--
-- O faturista pode devolver o orçamento (com o motivo) no sistema de faturamento. O app consulta esse
-- status e marca a OS aqui, para o técnico ver e corrigir. Reenviar o orçamento corrigido limpa a marca.
--
-- Leitura só pela equipe (billing_submissions já é só leitura); escrita só por funções.
-- Pré-requisitos: fases 15, 17 e 18. Seguro para rodar mais de uma vez.
-- ============================================================================
begin;

alter table public.billing_submissions add column if not exists returned_at timestamptz;
alter table public.billing_submissions add column if not exists return_reason text;

-- Marca o orçamento como devolvido (chamada pelo app quando o faturamento informa a devolução).
-- Repetir com o mesmo motivo não faz nada (o app consulta de tempos em tempos).
create or replace function public.record_billing_return(p_external_id text, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order  text;
  v_tipo   text;
  v_nf     timestamptz;
  v_prev   text;
  v_was    timestamptz;
  v_reason text := left(coalesce(nullif(btrim(coalesce(p_reason, '')), ''), 'Sem motivo informado'), 500);
begin
  if auth.uid() is null or not public.is_staff() then
    raise exception 'Não autorizado' using errcode = '28000';
  end if;
  if coalesce(btrim(p_external_id), '') = '' or char_length(p_external_id) > 100 then
    raise exception 'Identificador inválido' using errcode = '22023';
  end if;

  select order_id, tipo, nf_at, return_reason, returned_at
    into v_order, v_tipo, v_nf, v_prev, v_was
    from public.billing_submissions where external_id = btrim(p_external_id) for update;
  if not found then
    raise exception 'Este orçamento não foi enviado ao faturamento por este sistema' using errcode = 'P0002';
  end if;
  if v_tipo <> 'orcamento' then
    raise exception 'Só orçamentos podem ser devolvidos' using errcode = '22023';
  end if;
  if v_nf is not null then
    return; -- NF já emitida: não há o que corrigir
  end if;
  if v_was is not null and v_prev is not distinct from v_reason then
    return; -- já estava marcado com este motivo
  end if;

  update public.billing_submissions
     set returned_at = coalesce(v_was, now()), return_reason = v_reason
   where external_id = btrim(p_external_id);

  perform public.log_event('service', v_order, 'billing',
    'Orçamento devolvido pelo faturamento para correção: ' || v_reason,
    jsonb_build_object('external_id', p_external_id, 'motivo', v_reason));
end;
$$;

revoke all on function public.record_billing_return(text, text) from public, anon;
grant execute on function public.record_billing_return(text, text) to authenticated;

-- Reenviar o orçamento corrigido limpa a devolução (mesma função da fase 17, com a limpeza).
create or replace function public.record_billing_submission(
  p_order_id text, p_tipo text, p_external_id text, p_numero text, p_amount numeric, p_duplicate boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status   text;
  v_approved timestamptz;
  v_label    text;
  v_rev      int;
  v_returned boolean;
begin
  if auth.uid() is null or not public.is_staff() then
    raise exception 'Não autorizado' using errcode = '28000';
  end if;
  if p_tipo not in ('nfe_pecas', 'nfse_servico', 'orcamento') then
    raise exception 'Tipo de nota inválido' using errcode = '22023';
  end if;
  if coalesce(btrim(p_external_id), '') = '' or char_length(p_external_id) > 100 then
    raise exception 'Identificador inválido' using errcode = '22023';
  end if;
  if p_amount is not null and p_amount < 0 then
    raise exception 'Valor inválido' using errcode = '22023';
  end if;

  select status, approved_at into v_status, v_approved from public.service_orders where id = p_order_id;
  if not found then
    raise exception 'OS % não encontrada', p_order_id using errcode = 'P0002';
  end if;

  if p_tipo = 'orcamento' then
    -- só depois que o cliente aprovou
    if not (v_status in ('Aguardando Manutenção', 'Em Reparo', 'Pronto', 'Entregue')
            or (v_status = 'Aguardando Peça' and v_approved is not null)) then
      raise exception 'Só é possível enviar o orçamento ao faturamento depois que o cliente aprovar' using errcode = '22023';
    end if;
  elsif v_status not in ('Pronto', 'Entregue') then
    raise exception 'Só é possível enviar ao faturamento uma OS pronta ou entregue' using errcode = '22023';
  end if;

  v_label := case p_tipo when 'nfe_pecas' then 'NF-e de peças' when 'nfse_servico' then 'NFS-e de serviço' else 'Orçamento' end;

  if p_tipo = 'orcamento' then
    select returned_at is not null into v_returned from public.billing_submissions where external_id = btrim(p_external_id);
    -- reenvio: substitui o registro anterior (mesma OS), conta a revisão e limpa a devolução
    insert into public.billing_submissions (order_id, tipo, external_id, numero, amount, duplicate)
    values (p_order_id, p_tipo, btrim(p_external_id), null, p_amount, false)
    on conflict (external_id) do update
      set amount = excluded.amount, sent_at = now(), sent_by = auth.uid(), sent_by_name = public.current_actor_name(),
          revisions = public.billing_submissions.revisions + 1,
          returned_at = null, return_reason = null
    returning revisions into v_rev;
    perform public.log_event('service', p_order_id, 'billing',
      case when coalesce(v_returned, false) then 'Orçamento corrigido e reenviado ao faturamento (revisão ' || v_rev || ')'
           when v_rev > 1 then 'Orçamento atualizado no faturamento (revisão ' || v_rev || ')'
           else 'Orçamento enviado ao faturamento' end,
      jsonb_build_object('tipo', p_tipo, 'external_id', p_external_id, 'revisao', v_rev));
    return;
  end if;

  insert into public.billing_submissions (order_id, tipo, external_id, numero, amount, duplicate)
  values (p_order_id, p_tipo, btrim(p_external_id), nullif(btrim(coalesce(p_numero, '')), ''), p_amount, coalesce(p_duplicate, false))
  on conflict (external_id) do nothing;

  if found then
    perform public.log_event('service', p_order_id, 'billing',
      v_label || coalesce(' nº ' || nullif(btrim(coalesce(p_numero, '')), ''), '')
        || case when coalesce(p_duplicate, false) then ' (já constava no faturamento)' else ' enviada ao faturamento' end,
      jsonb_build_object('tipo', p_tipo, 'numero', p_numero, 'external_id', p_external_id));
  end if;
end;
$$;

revoke all on function public.record_billing_submission(text, text, text, text, numeric, boolean) from public, anon;
grant execute on function public.record_billing_submission(text, text, text, text, numeric, boolean) to authenticated;

commit;
