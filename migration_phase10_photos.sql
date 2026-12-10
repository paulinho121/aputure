-- =============================================================================
-- FASE 10 — Fotos de entrada/saída da OS, fotos do estoque e controle de espaço
-- Rode no SQL Editor do Supabase DEPOIS das fases 0, 4 e 5. Pode ser repetida.
--
-- Cuidado com o plano grátis (500 MB de banco, 1 GB de arquivos):
--   * o app comprime cada foto no aparelho (≈ 100–140 KB na OS, ≈ 40–60 KB na peça);
--   * no BANCO fica só uma miniatura minúscula (≤ 20 KB, na prática ≈ 6 KB) por foto;
--   * o SERVIDOR também barra: tamanho máximo por arquivo, nº de fotos por OS e miniaturas grandes;
--   * a Manutenção mostra o espaço usado e permite apagar fotos de OS entregues há muito tempo.
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Fotos da OS: tipo (reparo, entrada, saída)
-- ---------------------------------------------------------------------------
alter table public.repair_photos add column if not exists kind text not null default 'repair';
alter table public.repair_photos drop constraint if exists repair_photos_kind_chk;
alter table public.repair_photos add constraint repair_photos_kind_chk check (kind in ('repair', 'entry', 'exit'));
create index if not exists repair_photos_kind_idx on public.repair_photos (order_id, kind);

-- Bancada (admin/técnico) mexe em tudo; o balcão (atendente) só nas fotos de entrada e saída.
drop policy if exists "counter_insert" on public.repair_photos;
drop policy if exists "counter_update" on public.repair_photos;
drop policy if exists "counter_delete" on public.repair_photos;
create policy "counter_insert" on public.repair_photos for insert to authenticated
  with check (kind in ('entry', 'exit') and public.has_role('atendente'));
create policy "counter_update" on public.repair_photos for update to authenticated
  using (kind in ('entry', 'exit') and public.has_role('atendente'))
  with check (kind in ('entry', 'exit') and public.has_role('atendente'));
create policy "counter_delete" on public.repair_photos for delete to authenticated
  using (kind in ('entry', 'exit') and public.has_role('atendente'));

-- Limites no servidor (o app já respeita; isto protege o banco de qualquer envio fora do app).
create or replace function public.trg_repair_photo_limits()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total integer;
  v_kind  integer;
begin
  select count(*), count(*) filter (where kind = new.kind)
    into v_total, v_kind
    from public.repair_photos where order_id = new.order_id;

  if v_total >= 40 then
    raise exception 'Limite de 40 fotos por OS atingido. Exclua alguma antes de enviar mais.' using errcode = '54000';
  end if;
  if new.kind in ('entry', 'exit') and v_kind >= 12 then
    raise exception 'Limite de 12 fotos de % por OS atingido.',
      case when new.kind = 'entry' then 'entrada' else 'saída' end using errcode = '54000';
  end if;
  if new.thumb is not null and length(new.thumb) > 20000 then
    raise exception 'Miniatura grande demais (máx. 20 KB).' using errcode = '54000';
  end if;
  return new;
end;
$$;
drop trigger if exists repair_photo_limits on public.repair_photos;
create trigger repair_photo_limits
  before insert on public.repair_photos
  for each row execute function public.trg_repair_photo_limits();

-- Histórico: diferencia entrada, saída e reparo.
create or replace function public.trg_repair_photo_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_label text := case new.kind when 'entry' then 'Foto de entrada' when 'exit' then 'Foto de saída' else 'Foto' end;
begin
  if tg_op = 'INSERT' then
    perform public.log_event('service', new.order_id, 'photo',
      v_label || ' anexada' || coalesce(': ' || nullif(btrim(new.caption), ''), ''),
      jsonb_build_object('photo_id', new.id, 'step_id', new.step_id, 'visible', new.visible_to_client, 'kind', new.kind));
  elsif new.visible_to_client is distinct from old.visible_to_client then
    perform public.log_event('service', new.order_id, 'photo',
      case when new.visible_to_client then 'Foto liberada para o cliente' else 'Foto ocultada do cliente' end
      || coalesce(': ' || nullif(btrim(new.caption), ''), ''),
      jsonb_build_object('photo_id', new.id, 'visible', new.visible_to_client));
  end if;
  return new;
end;
$$;

-- Bucket das fotos da OS: arquivos de até 400 KB (o app envia ≈ 100–140 KB).
-- Caminhos novos: <OS>/<entry|exit|repair>/<id>.webp — o balcão só grava em entry/exit.
update storage.buckets
   set file_size_limit = 409600,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
 where id = 'repair-photos';

drop policy if exists "repair_photos_insert" on storage.objects;
drop policy if exists "repair_photos_delete" on storage.objects;
create policy "repair_photos_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'repair-photos' and (
    public.has_role('admin', 'tecnico')
    or (public.has_role('atendente') and (storage.foldername(name))[2] in ('entry', 'exit'))
  ));
create policy "repair_photos_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'repair-photos' and (
    public.has_role('admin', 'tecnico')
    or (public.has_role('atendente') and (storage.foldername(name))[2] in ('entry', 'exit'))
  ));

-- ---------------------------------------------------------------------------
-- 2. Fotos do estoque (bucket público: só fotos de peças, sem dados de clientes)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('part-photos', 'part-photos', true, 153600, array['image/webp', 'image/jpeg'])
on conflict (id) do update
  set public = true, file_size_limit = 153600, allowed_mime_types = array['image/webp', 'image/jpeg'];

drop policy if exists "part_photos_read"   on storage.objects;
drop policy if exists "part_photos_insert" on storage.objects;
drop policy if exists "part_photos_delete" on storage.objects;
create policy "part_photos_read"   on storage.objects for select to authenticated
  using (bucket_id = 'part-photos');
create policy "part_photos_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'part-photos' and public.has_role('admin', 'tecnico', 'atendente'));
create policy "part_photos_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'part-photos' and public.has_role('admin', 'tecnico', 'atendente'));

-- parts.image_url guarda só o endereço (≈ 100 caracteres). Impede colar uma imagem inteira ali.
alter table public.parts drop constraint if exists parts_image_url_len;
alter table public.parts add constraint parts_image_url_len
  check (image_url is null or length(image_url) <= 500) not valid;  -- vale para novos registros

-- ---------------------------------------------------------------------------
-- 3. Controle de espaço (só administrador)
-- ---------------------------------------------------------------------------
create or replace function public.storage_usage()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, storage
as $$
begin
  if not public.has_role('admin') then
    raise exception 'Apenas administradores veem o uso de espaço' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'db_bytes', pg_database_size(current_database()),
    'buckets', coalesce((
      select jsonb_agg(jsonb_build_object('bucket', bucket_id, 'files', n, 'bytes', b) order by b desc)
      from (
        select bucket_id, count(*) as n, coalesce(sum((metadata->>'size')::bigint), 0) as b
        from storage.objects group by bucket_id
      ) s
    ), '[]'::jsonb),
    'photo_rows', (select count(*) from public.repair_photos),
    'photo_thumb_bytes', (select coalesce(sum(length(thumb)), 0) from public.repair_photos)
  );
end;
$$;

-- Fotos de OS já ENTREGUES há mais de N dias (para liberar espaço). Devolve caminhos e tamanho.
create or replace function public.old_order_photos(p_days integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, storage
as $$
begin
  if not public.has_role('admin') then
    raise exception 'Apenas administradores podem limpar fotos' using errcode = '42501';
  end if;
  if coalesce(p_days, 0) < 30 then
    raise exception 'Informe pelo menos 30 dias' using errcode = '22023';
  end if;
  return (
    select jsonb_build_object(
      'count', count(*),
      'bytes', coalesce(sum(x.size), 0),
      'paths', coalesce(jsonb_agg(x.path), '[]'::jsonb)
    )
    from (
      select ph.path, coalesce((o.metadata->>'size')::bigint, 0) as size
      from public.repair_photos ph
      join public.service_orders so on so.id = ph.order_id
      left join storage.objects o on o.bucket_id = 'repair-photos' and o.name = ph.path
      where so.status = 'Entregue' and so.entry_date < now() - make_interval(days => p_days)
    ) x
  );
end;
$$;

-- Apaga os REGISTROS (o app remove os arquivos do bucket antes de chamar isto).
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
  with d as (
    delete from public.repair_photos ph
    using public.service_orders so
    where so.id = ph.order_id and so.status = 'Entregue' and so.entry_date < now() - make_interval(days => p_days)
    returning 1
  )
  select count(*) into v_n from d;
  return v_n;
end;
$$;

revoke all on function public.storage_usage()                   from public, anon;
revoke all on function public.old_order_photos(integer)         from public, anon;
revoke all on function public.purge_old_order_photos(integer)   from public, anon;
grant execute on function public.storage_usage()                 to authenticated;
grant execute on function public.old_order_photos(integer)       to authenticated;
grant execute on function public.purge_old_order_photos(integer) to authenticated;

commit;
