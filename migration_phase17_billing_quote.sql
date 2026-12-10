-- ============================================================================
-- Fase 17 — Orçamento da OS enviado ao faturamento (tipo "orcamento")
--
-- Depois que o cliente aprova, a equipe envia o orçamento (peças + serviço) ao sistema de
-- faturamento. Reenviar o mesmo orçamento SUBSTITUI o anterior enquanto ele estiver pendente lá
-- (o faturamento responde 200 "atualizado"); aqui contamos as revisões.
--
-- Pré-requisito: fase 15 (tabela billing_submissions). Seguro para rodar mais de uma vez.
-- ============================================================================
begin;

-- aceita o tipo novo e guarda quantas vezes o orçamento foi enviado
alter table public.billing_submissions drop constraint if exists billing_submissions_tipo_check;
alter table public.billing_submissions
  add constraint billing_submissions_tipo_check check (tipo in ('nfe_pecas', 'nfse_servico', 'orcamento'));
alter table public.billing_submissions add column if not exists revisions int not null default 1;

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
    -- reenvio: substitui o registro anterior (mesma OS) e conta a revisão
    insert into public.billing_submissions (order_id, tipo, external_id, numero, amount, duplicate)
    values (p_order_id, p_tipo, btrim(p_external_id), null, p_amount, false)
    on conflict (external_id) do update
      set amount = excluded.amount, sent_at = now(), sent_by = auth.uid(), sent_by_name = public.current_actor_name(),
          revisions = public.billing_submissions.revisions + 1
    returning revisions into v_rev;
    perform public.log_event('service', p_order_id, 'billing',
      case when v_rev > 1 then 'Orçamento atualizado no faturamento (revisão ' || v_rev || ')' else 'Orçamento enviado ao faturamento' end,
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
