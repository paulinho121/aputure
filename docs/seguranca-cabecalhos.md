# Cabeçalhos de segurança e política CSP

Configurados em `vercel.json` (valem para o site e para `/api/*`).

## O que já está valendo (bloqueando)
- **HSTS**: o navegador só abre o site por https.
- **X-Content-Type-Options: nosniff**, **Referrer-Policy: strict-origin-when-cross-origin**.
- **Permissions-Policy**: só a câmera (fotos da OS no celular); microfone, localização, pagamento e USB desligados.
- **X-Frame-Options: DENY** e CSP `frame-ancestors 'none'`: o site não pode ser embutido em outro site (clickjacking).
- CSP `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`.

## O que está em modo relatório (não bloqueia ainda)
`Content-Security-Policy-Report-Only` com a política completa: scripts só do próprio site (sem inline, sem eval, sem CDN),
conexões só para o próprio site, Supabase (`*.supabase.co`, inclusive websocket), ViaCEP e Sentry, imagens do site/`data:`/`blob:`/https,
workers do site. Cada violação é enviada para `/api/csp-report`, que escreve uma linha `[csp] ...` no log da Vercel
(Deployments > escolha o deploy > Logs; filtre por `csp`). A URL no relatório vem sem `?consulta` e sem `#fragmento`.

## Como ativar o bloqueio
1. Deixe o relatório ligado por alguns dias de uso real (entrada de OS, bancada, fotos, assinatura, etiqueta, faturamento, importação de PDF/planilha, rastreio do cliente).
2. Se não houver linhas `[csp]` (ou só as de extensões do navegador), em `vercel.json` troque a chave
   `Content-Security-Policy-Report-Only` por `Content-Security-Policy` (e apague a antiga linha curta de `Content-Security-Policy`).
3. Faça o deploy. Se algo quebrar, volte a troca: o relatório diz exatamente o que a política barrou.

Se um dia o Supabase passar a usar domínio próprio, ou entrar um novo serviço externo, acrescente a origem em `connect-src`/`img-src`.
`tests/securityHeaders.test.ts` protege o essencial (nada de script inline, `eval` ou CDN de terceiros no código).
