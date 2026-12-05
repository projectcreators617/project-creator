# 0012 — Site Next.js: proxy da API, IP do visitante e CSP

- Status: aceita
- Data: 2026-12-05

## Contexto

A Fase 1A pede telas de autenticação simples em Next.js (PRODUCT_SPEC §21). Três questões precisavam de decisão:

1. Como o navegador fala com a API sem perder o cookie de sessão de primeira parte e sem abrir CORS.
2. Como a API fica sabendo o IP real do visitante. O rate limit e o bloqueio progressivo (ADR 0005 e 0011) dependem disso.
3. Como aplicar a Content Security Policy pedida em §13.

## Decisão

### 1. Proxy da API no próprio site

O navegador chama sempre `/api/v1/...` no domínio do site. Um _route handler_ (`apps/web/src/app/api/v1/[...path]/route.ts`) repassa a chamada para a API (`API_INTERNAL_URL`).

- **Cabeçalhos de entrada:** só uma lista fechada é repassada (cookie, origin, sec-fetch-site, x-csrf-token, content-type, user-agent e poucos outros).
- **Respostas:** voltam o status, o corpo, os `set-cookie` e uma lista fechada de cabeçalhos.
- **Limites:** corpo de até 1 MB e 30 s de espera.
- **API fora do ar:** o site responde 503 no mesmo formato de erro da API, sem detalhes internos.

O cookie de sessão continua `HttpOnly` e de primeira parte. A conferência de origem e o token CSRF da API (ADR 0008) seguem valendo sem mudança.

### 2. IP do visitante

- **A API só confia em proxies explícitos.** `TRUST_PROXY` aceita `false` ou uma lista de IPs/CIDRs (ex.: `10.0.0.0/8`). `true` e contagem de saltos são recusados na inicialização: com eles, qualquer cliente escreveria o próprio IP no `X-Forwarded-For` e escaparia dos bloqueios. A documentação do Fastify faz o mesmo alerta.
- **Em staging e produção, o site lê o IP de `CLIENT_IP_HEADER`.** Esse é o cabeçalho que a hospedagem define (ex.: `x-real-ip`), e o site o repassa à API como `X-Forwarded-For`, com um único valor. O site **não inicia** em staging/produção sem essa variável.
- **No ambiente local, o site não repassa IP nenhum.** Verifiquei que o Next.js mantém um `X-Forwarded-For` enviado pelo próprio cliente. Num teste, um IP forjado (`203.0.113.9`) chegou à auditoria. Por isso, localmente a API usa o endereço da conexão (a própria máquina) e `TRUST_PROXY=false`.

Fica para a Fase 6 (hospedagem, D60 provisória): confirmar na documentação oficial da hospedagem qual cabeçalho ela garante e de quais endereços o site chama a API, e então configurar `CLIENT_IP_HEADER` e `TRUST_PROXY`.

### 3. Content Security Policy com nonce

O guia oficial do Next.js (`node_modules/next/dist/docs/app/guides/content-security-policy.md`) é seguido via `src/proxy.ts`, que substitui o antigo `middleware` no Next 16. Um nonce novo é gerado a cada requisição.

A política:

- `script-src 'self' 'nonce-…' 'strict-dynamic'`.
- `style-src` com nonce.
- `img-src 'self' blob: data:`: o QR Code do 2FA é gerado no navegador, e o segredo não sai para serviço externo.
- `connect-src 'self'`.
- `frame-ancestors 'none'`.
- `form-action 'self'`.
- `object-src 'none'`.
- `upgrade-insecure-requests`.

Em desenvolvimento, e só nele, entram `'unsafe-eval'` e `'unsafe-inline'` para estilos, exigência da recarga ao vivo do Next.js descrita no mesmo guia.

Todas as páginas são renderizadas a cada requisição (`connection()` no layout), condição para o nonce. O custo é não haver cache estático das páginas, aceitável nesta fase.

### Outras decisões

- **Links de e-mail exigem um clique.** Confirmar o e-mail e confirmar o novo e-mail pedem um botão: abrir o link não basta. Assim, antivírus de e-mail que abrem links não confirmam nada sozinhos. O token vem no fragmento (`#token=`), é lido uma vez e apagado da barra de endereço.
- **O token CSRF vai em toda requisição.** O cliente da API o envia sempre que há sessão. A API exige o token em toda alteração com sessão aberta, inclusive nos links de e-mail.
- **Imports internos do `@pc/contracts`.** O pacote usa `#src/*`, o campo `imports` do `package.json`. O Turbopack não converte `./x.js` em `./x.ts`, e o `imports` funciona igual no Node, no TypeScript (NodeNext), no Vitest e no esbuild.
- **Páginas jurídicas são rascunho.** `/termos` e `/privacidade` aparecem marcadas "RASCUNHO — NÃO VÁLIDO JURIDICAMENTE" (DECISIONS D70), versão `0-rascunho`. Descrevem só o que o sistema já faz.

## Consequências

- O site acrescenta um salto entre navegador e API. Em troca, há uma única origem para o navegador e nenhum CORS a manter.
- Localmente, todo acesso conta como vindo da mesma máquina para os bloqueios por IP. Isso é aceitável em desenvolvimento. Os testes E2E (tarefa 12) precisam levar isso em conta.
- A configuração de produção depende de `CLIENT_IP_HEADER` e `TRUST_PROXY` corretos. Ambas são validadas na inicialização.
