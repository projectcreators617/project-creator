# Arquitetura

Visão geral do sistema ao fim da Fase 2. As decisões e seus motivos ficam nas [ADRs](adr/).

## Peças

```mermaid
flowchart LR
  B[Navegador] -->|HTTPS, mesma origem| W["Site — Next.js<br/>apps/web"]
  W -->|"/api/v1/* repassado<br/>(cabeçalhos permitidos)"| A["API — Fastify<br/>apps/api"]
  A -->|Prisma| P[(PostgreSQL)]
  A -->|"enfileira na mesma transação<br/>(pg-boss, schema pgboss)"| P
  K["Worker<br/>apps/api/src/worker.ts"] -->|consome jobs| P
  K -->|SMTP| M["E-mail<br/>Mailpit local"]
  B -->|"envio direto por URL assinada"| S[("Armazenamento<br/>pasta local · R2 depois")]
  A -->|"URLs assinadas curtas"| S
  K -->|"variantes sem metadados (sharp)"| S
```

- **Site (`apps/web`):** Next.js 16 com App Router, sobre o design system da direção A (ADR 0015). As rotas ficam em grupos: `(public)` (home, `/explorar`, `/categorias/<slug>`, `/@handle`, autenticação e documentos), com barra de navegação e rodapé e renderização no servidor para buscadores; e os painéis `(painel)` (conta, favoritos, notificações, denúncias), `(criador)` e `(admin)`, com menu lateral (gaveta no celular) e `noindex`. Robots, sitemap e endereços canônicos seguem `src/lib/seo.ts`: nada é indexado fora de produção (ADR 0019). Os componentes ficam em `src/components/ds`, os layouts em `src/components/layout`, e o catálogo `/catalogo` mostra tudo fora de produção. O navegador só fala com o site. A rota `/api/v1/[...path]` repassa as chamadas para a API, então o cookie de sessão é de primeira parte e não há CORS no navegador (ADR 0012).
- **API (`apps/api`):** Fastify 5. Valida entrada e saída com Zod e responde erros no formato RFC 9457. Toda autorização acontece aqui.
- **Worker:** processo separado com filas próprias. `email-send` envia e-mails; a API não envia e-mail direto, ela grava um job na **mesma transação** da mudança de dados, e se a transação falhar o job não existe (ADR 0007). `media-process` confere e converte as imagens enviadas (ADR 0016). `post-publish-due` roda a cada minuto e publica os posts agendados (ADR 0017). `payment-webhook` processa avisos de pagamento já validados (ADR 0022). `subscription-pending-expire` (a cada 5 minutos) encerra primeiras cobranças vencidas (ADR 0023). `subscription-billing` (a cada 15 minutos) cuida de renovação, atraso, carência e fim de período, e `subscription-notify` (a cada minuto) envia os e-mails de aviso de assinatura (ADR 0024). `refund-process` (a cada 5 minutos) envia ao provedor os reembolsos pedidos e `reconciliation-run` (todo dia às 4h15) confere as cobranças com o provedor (ADR 0025). `balance-release` (a cada hora) libera o saldo pendente vencido e `payout-process` (a cada 5 minutos) envia os repasses aprovados (ADR 0026). `risk-scan` (a cada hora) abre alertas de fraude na conciliação (ADR 0027).
- **Armazenamento:** pasta local em desenvolvimento e teste; Cloudflare R2 a partir do ambiente hospedado (ADR 0016). O navegador envia o arquivo direto por URL assinada; mídia de post fica no bucket privado e sai só por URL assinada de 5 minutos, depois da conferência de acesso.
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
  providers/        integrações: e-mail, armazenamento e verificação de identidade
  emails/           modelos de e-mail em pt-BR
  openapi/          geração da documentação da API
  seeds/            seed de demonstração
```

Cada módulo concentra a sua área:

- `*.routes.ts`: HTTP e schemas;
- `*.service.ts`: regras de negócio;
- `*.repository.ts`: consultas, quando a área precisa.

Módulos da API hoje: `auth`, `audit`, `settings`, `creators` (candidatura, convite, perfil), `media`, `posts`, `kyc`, `discovery`, `favorites`, `notifications` e `reports`.

Integrações externas ficam atrás de uma interface, sempre com uma implementação sandbox: `EmailProvider`, `StorageProvider` e `KycProvider` (produção recusa o KYC simulado, ADR 0018). `PaymentProvider` entra na Fase 3.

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

- **Fase 3:** planos, pagamentos (Pix e cartão), assinaturas com máquina de estados, webhooks, ledger de partidas dobradas, comissão e repasses simulados. A verificação de assinatura troca a implementação de `SubscriptionAccess` (ADR 0017).
- **Fase 4:** painel administrativo completo e moderação com ações sobre as denúncias.

Cada uma entra como módulo novo na API, sem mudar esta estrutura.
