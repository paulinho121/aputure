-- ============================================================================
-- Fase 21 — Atualização ao vivo (Supabase Realtime)
--
-- Liga o "ao vivo" para as tabelas que a equipe vê em tempo real: OS (e itens), ordens de compra (e itens) e peças.
-- Quando uma pessoa altera algo, as telas das outras recarregam só aquilo, na hora.
--
-- Segurança: o Realtime respeita as regras de acesso (RLS): cada pessoa só recebe o que já poderia ler
-- (clientes do portal não recebem nada de OS; o almoxarife só recebe peças). Nada muda no que cada perfil pode ver.
-- Seguro para rodar mais de uma vez. Para desligar: alter publication supabase_realtime drop table public.<tabela>;
-- ============================================================================
do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['service_orders', 'service_order_items', 'purchase_orders', 'purchase_order_items', 'parts'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
