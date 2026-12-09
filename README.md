# Aputure Tech Assist

Sistema de gestão da assistência técnica MCI (Aputure, Amaran, Creamsource e Astera):
ordens de serviço, orçamentos, estoque, vendas de peças, clientes e rastreio para o cliente.

Stack: React 19 + Vite + Supabase (Postgres, Auth e Storage).

## Rodar localmente

**Pré-requisito:** Node.js

1. Instale as dependências: `npm install`
2. Copie `.env.example` para `.env.local` e preencha com as chaves do seu projeto Supabase
3. Rode: `npm run dev` (abre em http://localhost:3000)

## Banco de dados

Os arquivos `migration_*.sql` na raiz são aplicados no SQL Editor do Supabase.
A migração mais recente, `migration_phase0_security_integrity.sql`, fecha o acesso
sem login, cria as funções de numeração/estoque/rastreio e o bucket de comprovantes.
Ela é idempotente (pode ser executada de novo sem dano).
