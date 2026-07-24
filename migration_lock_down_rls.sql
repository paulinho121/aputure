-- Restringe as políticas de RLS para exigir usuário autenticado.
-- Antes, "using (true)" sem "to authenticated" liberava as tabelas também
-- para a role "anon" (ou seja, qualquer requisição feita só com a chave
-- pública do projeto, sem login nenhum, conseguia ler/escrever os dados).
-- Sistema é de uso privado (um técnico) — aqui só fechamos a porta para
-- quem não tem uma conta autenticada; quem já loga continua com acesso total.

-- Clients
drop policy if exists "Enable all for authenticated users" on public.clients;
create policy "Enable all for authenticated users" on public.clients for all to authenticated using (true) with check (true);

-- Parts
drop policy if exists "Enable all for authenticated users" on public.parts;
create policy "Enable all for authenticated users" on public.parts for all to authenticated using (true) with check (true);

-- Service Orders
drop policy if exists "Enable all for authenticated users" on public.service_orders;
create policy "Enable all for authenticated users" on public.service_orders for all to authenticated using (true) with check (true);

-- Service Order Items
drop policy if exists "Enable all for authenticated users" on public.service_order_items;
create policy "Enable all for authenticated users" on public.service_order_items for all to authenticated using (true) with check (true);

-- Astera Parts
drop policy if exists "Enable all for authenticated users" on public.astera_parts;
create policy "Enable all for authenticated users" on public.astera_parts for all to authenticated using (true) with check (true);

-- Cream Source Parts
drop policy if exists "Enable all for authenticated users" on public.cream_source_parts;
create policy "Enable all for authenticated users" on public.cream_source_parts for all to authenticated using (true) with check (true);

-- Brands
drop policy if exists "Enable all for authenticated users" on public.brands;
create policy "Enable all for authenticated users" on public.brands for all to authenticated using (true) with check (true);

-- Purchase Orders
drop policy if exists "Enable all for authenticated users" on public.purchase_orders;
create policy "Enable all for authenticated users" on public.purchase_orders for all to authenticated using (true) with check (true);

-- Purchase Order Items
drop policy if exists "Enable all for authenticated users" on public.purchase_order_items;
create policy "Enable all for authenticated users" on public.purchase_order_items for all to authenticated using (true) with check (true);

-- Profiles: leitura estava liberada para QUALQUER visitante, sem login
-- (expunha nome, e-mail e status de master de todas as contas)
drop policy if exists "Profiles are viewable by everyone" on public.profiles;
create policy "Profiles are viewable by authenticated users" on public.profiles for select to authenticated using (true);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile" on public.profiles for update to authenticated using (auth.uid() = id);

-- Settings: leitura estava liberada para QUALQUER visitante, sem login
drop policy if exists "Allow read access to everyone" on public.settings;
create policy "Allow read for authenticated users" on public.settings for select to authenticated using (true);
