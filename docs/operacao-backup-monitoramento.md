# Operação: CI, monitoramento de erros e backup

Três coisas rodam sozinhas depois de configuradas. Nenhuma guarda segredo no código: tudo fica em
**Settings > Secrets and variables > Actions** do GitHub e em **Environment Variables** da Vercel.

## 1. CI (já funciona, não precisa configurar)
A cada push e pull request o GitHub roda tipos, testes e build (`.github/workflows/ci.yml`).
Se falhar, chega e-mail do GitHub. Aba **Actions** mostra o resultado.

## 2. Monitoramento de erros (Sentry) — 10 minutos
1. Crie uma conta grátis em sentry.io > **Create Project** > plataforma **React**.
2. Copie o **DSN** (algo como `https://abc123@o123.ingest.sentry.io/456`).
3. Na Vercel: Project > Settings > Environment Variables > nova variável
   `VITE_SENTRY_DSN` = o DSN, em **Production**. Faça um novo deploy (Redeploy).
4. Em Sentry > Alerts, deixe o alerta padrão "novo problema" ligado para o seu e-mail.

Privacidade: o sistema não envia e-mail, IP, cookies, cabeçalhos, corpo de requisições nem trechos de endereço
com chaves (acompanhamento, convite, recuperação). Só vão a mensagem do erro (sem e-mails/chaves), a tela, o navegador,
o id interno e o perfil de quem foi afetado. Sem a variável, nada é enviado e nada é baixado.

## 3. Backup diário do banco — 15 minutos
O backup copia o banco (dados da oficina **e os logins**), criptografa com AES-256 e guarda num
**repositório privado** como "release". Mantém os últimos 30 dias. Roda todo dia às 03:30 (Brasília).
**As fotos (arquivos do Storage) não entram**: ficam no Supabase Storage.

### Configuração (uma vez)
1. **Repositório privado**: no GitHub crie `aputure-backups` (Private, marque "Add a README").
2. **Token**: GitHub > Settings (da sua conta) > Developer settings > Fine-grained tokens > Generate.
   - Repository access: **Only select repositories** > `aputure-backups`
   - Permissions: **Contents: Read and write**
   - Validade: 1 ano (anote na agenda para renovar).
3. **Conexão com o banco**: Supabase > Connect > **Session pooler** (não use a "Direct connection": ela não funciona no GitHub,
   que só tem IPv4). Copie a URL e troque `[YOUR-PASSWORD]` pela senha do banco
   (Project Settings > Database > Reset database password, se não souber).
4. **Frase secreta**: invente uma com 20+ caracteres e **guarde num gerenciador de senhas**. Sem ela o backup não abre.
5. No repositório do sistema: Settings > Secrets and variables > Actions > **New repository secret**, quatro vezes:

| Nome | Valor |
|---|---|
| `SUPABASE_DB_URL` | a URL do passo 3 |
| `BACKUP_PASSPHRASE` | a frase do passo 4 |
| `BACKUP_REPO_TOKEN` | o token do passo 2 |
| `BACKUP_REPO` | `paulinho121/aputure-backups` |

6. Aba **Actions** > **Backup do banco** > **Run workflow**. Em 1–2 minutos deve ficar verde e aparecer
   um *release* `backup-AAAA-MM-DD` no repositório privado. **Teste a restauração (abaixo) ao menos uma vez.**

### Restaurar (desastre ou teste)
Faça sempre num **projeto Supabase novo** (nunca por cima do que está em uso, a menos que seja certeza).
1. Baixe o arquivo `.dump.gpg` do release mais recente.
2. Abra: `gpg --decrypt mci-AAAA-MM-DD.dump.gpg > mci.dump` (pede a frase secreta).
3. Instale o PostgreSQL 17 (cliente) e rode, com a URL do **novo** projeto:
   `pg_restore -d "<URL do novo banco>" --no-owner --no-privileges mci.dump`
4. O erro `schema "public" already exists` é normal e pode ser ignorado.
5. Aponte a Vercel para o novo projeto (`VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`) e refaça o deploy.
6. Restaure as fotos do Storage à parte, se tiver cópia (o backup não as inclui).

Testado: o ciclo cópia > criptografia > restauração devolve tabelas, funções, gatilhos e políticas de segurança idênticos.

### Alertas
Se o backup falhar (senha do banco trocada, token vencido...), o GitHub manda e-mail de "workflow failed". Não ignore: sem
aviso, um backup quebrado só aparece quando faz falta.
