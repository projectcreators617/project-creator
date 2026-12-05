# 0014 — Integração contínua (GitHub Actions)

- Status: aceita (aguardando o repositório no GitHub para a primeira execução)
- Data: 2026-12-05

## Contexto

A Fase 1A exige CI verde (PRODUCT_SPEC §21). O fundador vai criar o repositório no GitHub. Até lá, o workflow não pode rodar no GitHub.

## Decisão

Um único job, `.github/workflows/ci.yml`, roda os mesmos comandos usados localmente:

1. `pnpm install --frozen-lockfile`.
2. `pnpm setup:env`: gera um `.env` descartável a partir do `.env.example`, com segredos aleatórios.
3. `pnpm lint`, `pnpm format:check`, `pnpm typecheck` e `pnpm test`.
4. Build da API.
5. Instalação do Chromium sem janela e `pnpm test:e2e`.
6. Em caso de falha, o relatório do Playwright fica disponível por 7 dias.

- **Gatilhos:** push em `main` e `feat/**`, e pull request para `main`. Uma execução nova cancela a anterior do mesmo branch.
- **Serviços:** PostgreSQL 17 (`postgres:17`, mesma versão do ambiente local) e Mailpit (`axllent/mailpit:v1.34.1`, mesma versão do ambiente local), como _service containers_ do GitHub. O Docker existe só na máquina do CI. Localmente continua valendo a ADR 0004 (sem Docker).
- **Credenciais do banco:** descartáveis e iguais às do `.env.example`. Só existem dentro do CI, e o CI não usa nenhum segredo real.
- **Permissões mínimas:** `contents: read`, e o checkout não guarda credenciais (`persist-credentials: false`).
- **Versões das ações:** conferidas nos repositórios oficiais em 2026-12-05:
  - `actions/checkout@v7`;
  - `pnpm/action-setup@v6`, que suporta pnpm até a v12 e lê a versão do campo `packageManager`;
  - `actions/setup-node@v7`, com `cache: pnpm`;
  - `actions/upload-artifact@v7`.

## Verificação feita antes do repositório existir

- **Clone limpo:** clonei o repositório numa pasta temporária, instalei sem baixar nada (`--offline`) e rodei os passos do workflow. Todos passaram: lint, formatação, tipos, 197 testes de unidade e integração, build da API e 29 testes E2E com `CI=true`.
- **Do zero:** apontei o clone para um banco novo e vazio (`project_creator_fromzero`) e rodei `pnpm services:start`, `pnpm db:migrate`, `pnpm db:seed` e `pnpm dev`. O site respondeu, a API ficou pronta (`/ready`: banco e fila ok) e um cadastro gerou o e-mail de confirmação, entregue pelo worker ao Mailpit.

## Consequências

- **Primeira execução no GitHub:** pode revelar diferenças do Linux que o Windows esconde, como maiúsculas e minúsculas em nomes de arquivo. "CI verde" só fica comprovado depois do primeiro push, que depende do repositório e da autorização do fundador.
- **Tempo:** o job leva alguns minutos, a maior parte no build do site e nos E2E.
