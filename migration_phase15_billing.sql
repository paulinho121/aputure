-- ============================================================================
-- Fase 15 — Envio da OS para o faturamento (integração)
--
-- Quando o equipamento está pronto, a equipe envia a nota fiscal (NF-e de peças ou NFS-e de
-- serviço) ao sistema de faturamento. O envio em si acontece no servidor (função /api/faturamento,
-- que guarda o segredo). Esta migração só guarda o REGISTRO do envio, para a OS mostrar
-- "enviado ao faturamento" e não enviar duas vezes.
--
-- Leitura só pela equipe; escrita só pela função record_billing_submission.
-- Pré-requisitos: fases 4 (log_event) e 6 (is_staff). Seguro para rodar mais de uma vez.
-- ============================================================================
begin;

create table if not exists public.billing_submissions (
  id           uuid primary key default gen_random_uuid(),
  order_id     text not null,                       -- sem FK: o registro sobrevive à exclusão da OS
  tipo         text not null check (tipo in ('nfe_pecas', 'nfse_servico')),
  external_id  text not null unique,                -- mesmo id enviado ao faturamento (trava de duplicidade)
  numero       text,                                -- nº da nota
  amount       numeric(12, 2),                      -- valor da nota (informativo)
  duplicate    boolean not null default false,      -- o faturamento já tinha recebido (resposta 409)
  note         text,
  sent_by      uuid default auth.uid(),
  sent_by_name text default public.current_actor_name(),
  sent_at      timestamptz not null default now()
);
create index if not exists billing_submissions_order_idx on public.billing_submissions (order_id, sent_at desc);

alter table public.billing_submissions enable row level security;
drop policy if exists "staff_read" on public.billing_submissions;
create policy "staff_read" on public.billing_submissions for select to authenticated
  using ((select public.is_staff()));
revoke all on public.billing_submissions from anon, authenticated;
grant select on public.billing_submissions to authenticated;

-- Registra que a nota foi aceita pelo faturamento (201) ou que já estava lá (409).
create or replace function public.record_billing_submission(
  p_order_id text, p_tipo text, p_external_id text, p_numero text, p_amount numeric, p_duplicate boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
begin
  if auth.uid() is null or not public.is_staff() then
    raise exception 'Não autorizado' using errcode = '28000';
  end if;
  if p_tipo not in ('nfe_pecas', 'nfse_servico') then
    raise exception 'Tipo de nota inválido' using errcode = '22023';
  end if;
  if coalesce(btrim(p_external_id), '') = '' or char_length(p_external_id) > 100 then
    raise exception 'Identificador inválido' using errcode = '22023';
  end if;
  if p_amount is not null and p_amount < 0 then
    raise exception 'Valor inválido' using errcode = '22023';
  end if;

  select status into v_status from public.service_orders where id = p_order_id;
  if not found then
    raise exception 'OS % não encontrada', p_order_id using errcode = 'P0002';
  end if;
  if v_status not in ('Pronto', 'Entregue') then
    raise exception 'Só é possível enviar ao faturamento uma OS pronta ou entregue' using errcode = '22023';
  end if;

  insert into public.billing_submissions (order_id, tipo, external_id, numero, amount, duplicate)
  values (p_order_id, p_tipo, btrim(p_external_id), nullif(btrim(coalesce(p_numero, '')), ''), p_amount, coalesce(p_duplicate, false))
  on conflict (external_id) do nothing;

  if found then
    perform public.log_event('service', p_order_id, 'billing',
      case p_tipo when 'nfe_pecas' then 'NF-e de peças' else 'NFS-e de serviço' end
        || coalesce(' nº ' || nullif(btrim(coalesce(p_numero, '')), ''), '')
        || case when coalesce(p_duplicate, false) then ' (já constava no faturamento)' else ' enviada ao faturamento' end,
      jsonb_build_object('tipo', p_tipo, 'numero', p_numero, 'external_id', p_external_id));
  end if;
end;
$$;

revoke all on function public.record_billing_submission(text, text, text, text, numeric, boolean) from public, anon;
grant execute on function public.record_billing_submission(text, text, text, text, numeric, boolean) to authenticated;

commit;
