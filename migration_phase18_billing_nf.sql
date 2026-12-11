-- ============================================================================
-- Fase 18 — XML da NF devolvido pelo faturamento (arquivo do orçamento faturado)
--
-- Depois que o faturista emite a NF de um orçamento, o sistema de faturamento anexa o XML e o
-- disponibiliza por consulta (GET ...?id_externo=OS-...-ORC). A função /api/faturamento busca o XML e
-- esta migração o ARQUIVA aqui, para a OS mostrar "NF emitida" e permitir baixar o XML.
--
-- Leitura só pela equipe; escrita só pela função record_billing_nf.
-- Pré-requisitos: fases 15 e 17 (billing_submissions). Seguro para rodar mais de uma vez.
-- ============================================================================
begin;

alter table public.billing_submissions add column if not exists nf_numero text;
alter table public.billing_submissions add column if not exists nf_at timestamptz;

create table if not exists public.billing_nf_files (
  external_id text primary key references public.billing_submissions (external_id) on delete cascade,
  order_id    text not null,
  numero      text,
  xml_name    text not null,
  xml_base64  text not null,
  fetched_at  timestamptz not null default now(),
  fetched_by  uuid default auth.uid()
);
create index if not exists billing_nf_files_order_idx on public.billing_nf_files (order_id);

alter table public.billing_nf_files enable row level security;
drop policy if exists "staff_read" on public.billing_nf_files;
create policy "staff_read" on public.billing_nf_files for select to authenticated
  using ((select public.is_staff()));
revoke all on public.billing_nf_files from anon, authenticated;
grant select on public.billing_nf_files to authenticated;

-- Arquiva o XML da NF de um orçamento já enviado. Repetir a busca atualiza o arquivo (sem duplicar o evento).
create or replace function public.record_billing_nf(
  p_external_id text, p_numero text, p_xml_name text, p_xml_base64 text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order  text;
  v_tipo   text;
  v_first  boolean;
  v_numero text := nullif(btrim(coalesce(p_numero, '')), '');
begin
  if auth.uid() is null or not public.is_staff() then
    raise exception 'Não autorizado' using errcode = '28000';
  end if;
  if coalesce(btrim(p_external_id), '') = '' or char_length(p_external_id) > 100 then
    raise exception 'Identificador inválido' using errcode = '22023';
  end if;
  if coalesce(p_xml_base64, '') = '' or char_length(p_xml_base64) > 4400000 then
    raise exception 'XML inválido ou grande demais' using errcode = '22023';
  end if;
  if coalesce(btrim(p_xml_name), '') = '' or char_length(p_xml_name) > 140 then
    raise exception 'Nome do arquivo inválido' using errcode = '22023';
  end if;
  if v_numero is not null and v_numero !~ '^[0-9]{1,12}$' then
    raise exception 'Número da nota inválido' using errcode = '22023';
  end if;

  select order_id, tipo into v_order, v_tipo from public.billing_submissions where external_id = btrim(p_external_id);
  if not found then
    raise exception 'Este orçamento não foi enviado ao faturamento por este sistema' using errcode = 'P0002';
  end if;
  if v_tipo <> 'orcamento' then
    raise exception 'Só orçamentos têm o XML arquivado aqui' using errcode = '22023';
  end if;

  v_first := not exists (select 1 from public.billing_nf_files where external_id = btrim(p_external_id));

  insert into public.billing_nf_files (external_id, order_id, numero, xml_name, xml_base64)
  values (btrim(p_external_id), v_order, v_numero, btrim(p_xml_name), p_xml_base64)
  on conflict (external_id) do update
    set numero = excluded.numero, xml_name = excluded.xml_name, xml_base64 = excluded.xml_base64,
        fetched_at = now(), fetched_by = auth.uid();

  update public.billing_submissions
     set nf_numero = v_numero, nf_at = coalesce(nf_at, now())
   where external_id = btrim(p_external_id);

  if v_first then
    perform public.log_event('service', v_order, 'billing',
      'NF emitida pelo faturamento' || coalesce(' (nº ' || v_numero || ')', '') || ' — XML arquivado',
      jsonb_build_object('external_id', p_external_id, 'numero', v_numero));
  end if;
end;
$$;

revoke all on function public.record_billing_nf(text, text, text, text) from public, anon;
grant execute on function public.record_billing_nf(text, text, text, text) to authenticated;

commit;
