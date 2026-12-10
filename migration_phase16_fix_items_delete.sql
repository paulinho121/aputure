-- ============================================================================
-- Fase 16 — Correção: "DELETE requires a WHERE clause" ao salvar peças do orçamento
--
-- O Supabase ativa a trava "safeupdate" (recusa DELETE/UPDATE sem WHERE). A função
-- replace_service_order_items (fase 8) limpava a tabela temporária com `delete from _consumed_keep;`
-- sem WHERE, então qualquer mudança nas peças de uma OS falhava com:
--   "Erro ao atualizar ordem de serviço: DELETE requires a WHERE clause".
--
-- Esta migração recria SÓ essa função, igual à da fase 8, com `where true` nessa linha.
-- Segura para rodar mais de uma vez. NÃO rode de novo a fase 8 (ela desfaria correções posteriores).
-- ============================================================================
begin;

create or replace function public.replace_service_order_items(p_order_id text, p_items jsonb)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_old_n int;
  v_new_n int;
  v_bad text;
begin
  p_items := coalesce(p_items, '[]'::jsonb);
  if jsonb_typeof(p_items) <> 'array' then
    raise exception 'p_items deve ser uma lista' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) e
    where coalesce((e->>'quantity')::int, 0) < 1
  ) then
    raise exception 'Quantidade inválida em um dos itens' using errcode = '22023';
  end if;

  perform 1 from public.service_orders where id = p_order_id for update;
  if not found then
    raise exception 'OS % não encontrada', p_order_id using errcode = 'P0002';
  end if;

  -- Peça já confirmada na bancada não some nem diminui por aqui.
  select string_agg(format('%s (confirmadas: %s)', coalesce(p.name, o.part_id::text), o.c), ', ')
    into v_bad
  from (
    select part_id, sum(consumed_qty)::int as c
    from public.service_order_items where service_order_id = p_order_id and consumed_qty > 0 group by part_id
  ) o
  left join (
    select (e->>'part_id')::uuid as part_id, sum((e->>'quantity')::int)::int as q
    from jsonb_array_elements(p_items) e group by 1
  ) n on n.part_id = o.part_id
  left join public.parts p on p.id = o.part_id
  where coalesce(n.q, 0) < o.c;
  if v_bad is not null then
    raise exception 'Já foram confirmadas na bancada: %. Desfaça a confirmação antes de remover ou reduzir.', v_bad using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(jsonb_build_array(part_id, quantity, round(unit_price, 2)) order by part_id, quantity, round(unit_price, 2)), '[]'::jsonb),
         count(*)
  into v_old, v_old_n
  from public.service_order_items where service_order_id = p_order_id;

  select coalesce(jsonb_agg(jsonb_build_array((e->>'part_id')::uuid, (e->>'quantity')::int, round((e->>'unit_price')::numeric, 2))
                            order by (e->>'part_id')::uuid, (e->>'quantity')::int, round((e->>'unit_price')::numeric, 2)), '[]'::jsonb),
         count(*)
  into v_new, v_new_n
  from jsonb_array_elements(p_items) e;

  if v_old is distinct from v_new then
    -- Guarda o confirmado por peça, troca as linhas e redistribui o confirmado nas novas.
    create temp table if not exists _consumed_keep (part_id uuid primary key, c int not null) on commit drop;
    delete from _consumed_keep where true; -- o Supabase recusa DELETE sem WHERE (safeupdate)
    insert into _consumed_keep select part_id, sum(consumed_qty)::int from public.service_order_items
      where service_order_id = p_order_id and consumed_qty > 0 and part_id is not null group by part_id;

    perform set_config('app.stock_reason', 'items', true); -- libera o consumed_qty nas linhas recriadas
    delete from public.service_order_items where service_order_id = p_order_id;

    insert into public.service_order_items (service_order_id, part_id, quantity, unit_price, consumed_qty)
    select p_order_id, t.part_id, t.quantity, t.unit_price,
           least(t.quantity, greatest(0, coalesce(k.c, 0) - coalesce(
             sum(t.quantity) over (partition by t.part_id order by t.ord rows between unbounded preceding and 1 preceding), 0)))
    from (
      select (e->>'part_id')::uuid as part_id, (e->>'quantity')::int as quantity, round((e->>'unit_price')::numeric, 2) as unit_price, o as ord
      from jsonb_array_elements(p_items) with ordinality as x(e, o)
    ) t
    left join _consumed_keep k on k.part_id = t.part_id;
    perform set_config('app.stock_reason', '', true); -- a liberação vale só para o insert acima

    perform public.log_event('service', p_order_id, 'items',
      format('Peças/itens atualizados (%s linha(s))', v_new_n),
      jsonb_build_object('before', v_old_n, 'after', v_new_n));
  end if;
end;
$$;

commit;
