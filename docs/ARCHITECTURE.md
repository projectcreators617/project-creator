# Arquitetura

Visão geral do sistema na Fase 1A. As decisões e seus motivos ficam nas [ADRs](adr/).

## Peças

```mermaid
flowchart LR
  B[Navegador] -->|HTTPS, mesma origem| W["Site — Next.js<br/>apps/web"]
  W -->|"/api/v1/* repassado<br/>(cabeçalhos permitidos)"| A["API — Fastify<br/>apps/api"]
  A -->|Prisma| P[(PostgreSQL)]
  A -->|"enfileira na mesma transação<br/>(pg-boss, schema pgboss)"| P
  K["Worker<br/>apps/api/src/worker.ts"] -->|consome jobs| P
  K -->|SMTP| M["E-mail<br/>Mailpit local"]
```

- **Site (`apps/web`):** Next.js 16 com App Router. Telas de autenticação e "Minha conta" sobre o design system da direção A (ADR 0015). As rotas ficam em dois grupos: `(public)`, com barra de navegação e rodapé, e `(painel)`, com menu lateral (gaveta no celular). Os componentes ficam em `src/components/ds`, os layouts em `src/components/layout`, e o catálogo `/catalogo` mostra tudo fora de produção. O navegador só fala com o site. A rota `/api/v1/[...path]` repassa as chamadas para a API, então o cookie de sessão é de primeira parte e não há CORS no navegador (ADR 0012).
- **API (`apps/api`):** Fastify 5. Valida entrada e saída com Zod e responde erros no formato RFC 9457. Toda autorização acontece aqui.
- **Worker:** processo separado que envia e-mails. A API não envia e-mail direto: ela grava um job na **mesma transação** da mudança de dados. Se a transação falhar, o job não existe (ADR 0007).
- **PostgreSQL 17:** dados da aplicação e a fila do pg-boss.
- **Mailpit:** servidor de e-mail de teste no ambiente local. Em produção entra um provedor real (D65, ainda aberta).

## Pacotes compartilhados

| Pacote               | Conteúdo                                                                                                           |
| -------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `packages/contracts` | Schemas Zod das requisições e respostas, usados pela API e pelo site. Também guarda `BRAND` e os limites de senha. |
| `packages/db`        | Schema Prisma, migrations, cliente gerado, seed base e utilitários de teste.                                       |
| `packages/config`    | Configuração base de TypeScript, ESLint e Prettier.                                                                |

## Organização da API

```
apps/api/src/
  app.ts            monta o Fastify: segurança, erros, rotas
  server.ts         processo da API
  worker.ts         processo do worker
  config/env.ts     configuração validada (falha na inicialização se faltar algo)
  modules/<área>/   rotas, serviços e regras de cada área
  shared/           erros, logger, criptografia, datas
  jobs/             fila e jobs
  providers/        integrações (hoje: e-mail)
  emails/           modelos de e-mail em pt-BR
  openapi/          geração da documentação da API
  seeds/            seed de demonstração
```

Cada módulo concentra a sua área:

- `*.routes.ts`: HTTP e schemas;
- `*.service.ts`: regras de negócio;
- `*.repository.ts`: consultas, quando a área precisa.

Integrações externas ficam atrás de uma interface (`EmailProvider` hoje; `PaymentProvider`, `KycProvider` e outras nas próximas fases), sempre com uma implementação sandbox.

## Fluxo de uma requisição autenticada

1. O navegador chama `/api/v1/...` no site com o cookie de sessão e o cabeçalho `X-CSRF-Token`.
2. O site repassa só os cabeçalhos permitidos. Fora do ambiente local, também repassa o IP real do visitante, a partir do cabeçalho da borda de hospedagem.
3. A API aplica o limite de requisições, confere a origem e resolve a sessão pelo hash do token. Se for hora, troca o token (rotação).
4. Nas escritas, confere o token CSRF. Depois valida o corpo com Zod.
5. O serviço executa a regra numa transação, grava a auditoria e enfileira os e-mails necessários.
6. A resposta volta em JSON. Erros voltam como Problem Details com `code` e `requestId`.

## Configuração e ambientes

- **`APP_ENV`:** `local`, `test`, `staging` ou `production`. A configuração recusa combinações inseguras fora do ambiente local, por exemplo cookie sem `Secure` ou provedor de e-mail sandbox.
- **Segredos:** só no `.env`. O `pnpm setup:env` gera os locais.
- **`PAYMENTS_MODE`:** `sandbox` por padrão. `live` exige autorização do fundador (Fase 6).

## O que vem depois

- **Fase 2:** armazenamento de mídia (R2) e URLs assinadas.
- **Fase 3:** pagamentos, com ledger de partidas dobradas e webhooks.
- **Fase 4:** painel administrativo.

Cada uma entra como módulo novo na API, sem mudar esta estrutura.
