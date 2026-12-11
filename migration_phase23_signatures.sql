-- ============================================================================
-- Fase 23 — Assinatura do cliente na tela (entrada e entrega)
--
--  * order_signatures: uma assinatura por OS e tipo ('entry' = entrada do equipamento, 'delivery' = recebimento
--    na entrega). Guarda a imagem (PNG pequeno), o nome de quem assinou, o texto da declaração mostrado na hora,
--    quem coletou, quando e um hash SHA-256 desses dados. Ninguém altera: só se inclui (sign_order) e, antes da
--    entrega, o administrador pode remover uma assinatura coletada por engano (remove_order_signature, com motivo).
--  * Tudo fica no histórico da OS (kind 'signature'). Leitura: operação (admin, técnico, atendente).
--
-- Não é assinatura digital certificada (ICP-Brasil): é o aceite colhido na tela, com data, hora, responsável e hash.
--
-- Pré-requisitos: fases 4, 5 e 19. Seguro para rodar mais de uma vez.
-- ============================================================================
begin;

create table if not exists public.order_signatures (
  id             uuid primary key default gen_random_uuid(),
  order_id       text not null,                 -- sem FK, como o histórico (a limpeza geral não depende dela)
  kind           text not null check (kind in ('entry', 'delivery')),
  signer_name    text not null check (char_length(signer_name) between 2 and 120),
  statement      text not null check (char_length(statement) <= 600),
  image          text not null check (image like 'data:image/png;base64,%' and char_length(image) <= 80000),
  image_hash     text not null,
  signed_by      uuid default auth.uid(),
  signed_by_name text default public.current_actor_name(),
  created_at     timestamptz not null default now(),
  unique (order_id, kind)
);

alter table public.order_signatures enable row level security;
drop policy if exists "ops_read" on public.order_signatures;
create policy "ops_read" on public.order_signatures for select to authenticated
  using (public.has_role('admin', 'tecnico', 'atendente'));
revoke all on public.order_signatures from anon, authenticated;
grant select on public.order_signatures to authenticated;

create or replace function public.sign_order(
  p_order_id text, p_kind text, p_signer_name text, p_image text, p_statement text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  v_name   text := btrim(coalesce(p_signer_name, ''));
  v_id     uuid;
begin
  if auth.uid() is null or not public.has_role('admin', 'tecnico', 'atendente') then
    raise exception 'Sem permissão para coletar assinatura' using errcode = '42501';
  end if;
  if p_kind not in ('entry', 'delivery') then
    raise exception 'Tipo de assinatura inválido' using errcode = '22023';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'Informe o nome de quem assina (2 a 120 letras)' using errcode = '22023';
  end if;
  if p_image is null or p_image not like 'data:image/png;base64,%'
     or char_length(p_image) > 80000 or p_image !~ '^data:image/png;base64,[A-Za-z0-9+/=]+$'
     or char_length(p_image) < 400 then
    raise exception 'Assinatura inválida ou vazia' using errcode = '22023';
  end if;

  select status into v_status from public.service_orders where id = p_order_id;
  if not found then
    raise exception 'OS % não encontrada', p_order_id using errcode = '22023';
  end if;
  if v_status = 'Entregue' then
    raise exception 'OS % já foi entregue: somente leitura.', p_order_id using errcode = '42501';
  end if;
  if exists (select 1 from public.order_signatures where order_id = p_order_id and kind = p_kind) then
    raise exception 'Esta OS já tem a assinatura de %. Peça a um administrador para removê-la se foi coletada por engano.',
      case p_kind when 'entry' then 'entrada' else 'entrega' end using errcode = '23505';
  end if;

  insert into public.order_signatures (order_id, kind, signer_name, statement, image, image_hash)
  values (
    p_order_id, p_kind, v_name, left(coalesce(p_statement, ''), 600), p_image,
    encode(sha256(convert_to(p_order_id || '|' || p_kind || '|' || v_name || '|' || p_image, 'UTF8')), 'hex')
  )
  returning id into v_id;

  perform public.log_event('service', p_order_id, 'signature',
    'Assinatura de ' || case p_kind when 'entry' then 'entrada' else 'entrega' end || ' coletada: ' || v_name,
    jsonb_build_object('kind', p_kind, 'signer', v_name, 'signature_id', v_id));
  return v_id;
end;
$$;

create or replace function public.remove_order_signature(p_order_id text, p_kind text, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
  v_sig    public.order_signatures;
begin
  if auth.uid() is null or not public.has_role('admin') then
    raise exception 'Só o administrador pode remover uma assinatura' using errcode = '42501';
  end if;
  if char_length(v_reason) < 5 then
    raise exception 'Explique o motivo (mínimo 5 letras)' using errcode = '22023';
  end if;
  if public.is_order_delivered(p_order_id) then
    raise exception 'OS % já foi entregue: somente leitura.', p_order_id using errcode = '42501';
  end if;
  delete from public.order_signatures where order_id = p_order_id and kind = p_kind returning * into v_sig;
  if v_sig.id is null then
    raise exception 'Não há assinatura desse tipo nesta OS' using errcode = '22023';
  end if;
  perform public.log_event('service', p_order_id, 'signature',
    'Assinatura de ' || case p_kind when 'entry' then 'entrada' else 'entrega' end || ' removida: ' || v_reason,
    jsonb_build_object('kind', p_kind, 'removed', true, 'signer', v_sig.signer_name, 'hash', v_sig.image_hash));
end;
$$;

revoke all on function public.sign_order(text, text, text, text, text)  from public, anon;
revoke all on function public.remove_order_signature(text, text, text)  from public, anon;
grant execute on function public.sign_order(text, text, text, text, text) to authenticated;
grant execute on function public.remove_order_signature(text, text, text) to authenticated;

commit;
