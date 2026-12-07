# CLAUDE.md

Plataforma brasileira de assinaturas para criadores. Leia antes de qualquer tarefa: [docs/DECISIONS.md](docs/DECISIONS.md) > [docs/PRODUCT_SPEC.md](docs/PRODUCT_SPEC.md) > [docs/PROMPT.md](docs/PROMPT.md) (nessa ordem de prioridade). Decisões técnicas: [docs/adr/](docs/adr/).

## Fase atual

**6 — lançamento controlado** (branch `feat/phase-6`, criada a partir da `feat/phase-5`). Fase 5 aprovada pelo fundador em 07/12/2026, com A1 (verificação de idade, D73) e A2 (CSAM, D67) registrados como bloqueadores da abertura. Escopo: PRODUCT_SPEC §21 (Fase 6): decisões abertas de DECISIONS §5 e §6, staging e produção, domínio e e-mail (SPF/DKIM/DMARC), provedores reais, textos legais finais, testes operacionais, lançamento para grupo convidado. Quase tudo depende do fundador: avance só no que não depende (código sem provedor, documentação, preparação). Nenhum adaptador real, conta externa ou contratação sem decisão. `PAYMENTS_MODE=sandbox` sempre; `live` só com aprovação explícita.

GitHub: só a conta `projectcreators617` (repositório `projectcreators617/project-creator`). Push só com autorização do fundador.

## Comandos

| Comando                                            | O que faz                                                    |
| -------------------------------------------------- | ------------------------------------------------------------ |
| `pnpm services:start` / `stop` / `status`          | PostgreSQL e Mailpit locais (sem Docker, ADR 0004)           |
| `pnpm db:migrate` / `pnpm db:seed`                 | Aplica migrations / dados base                               |
| `pnpm db:seed:demo`                                | Contas e 10 criadores de demonstração (só local e teste)     |
| `pnpm dev`                                         | Site (3000), API (4000) e worker                             |
| `pnpm lint`, `pnpm format:check`, `pnpm typecheck` | Verificações estáticas                                       |
| `pnpm test`                                        | Unidade e integração (usa `DATABASE_URL_TEST`)               |
| `pnpm test:e2e`                                    | Playwright + axe (API 4200, site 3200)                       |
| `pnpm --filter @pc/api openapi`                    | Regenera `docs/api/openapi.json` e a tabela de `docs/API.md` |

Nova migration: `prisma migrate dev` exige terminal interativo. Use `prisma migrate diff` e depois `pnpm db:migrate` (ver [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)).

## Estrutura

- `apps/api`: Fastify 5 + Zod, módulos em `src/modules/<área>`, provedores (e-mail, armazenamento, KYC) em `src/providers`, worker (e-mail, mídia, publicação agendada) com pg-boss.
- `apps/web`: Next.js 16 (App Router), textos em `src/messages/pt-BR.ts`, E2E em `e2e/`. Design system em `src/components/ds` (tokens em `src/app/globals.css`, ADR 0015), layouts em `src/components/layout`, catálogo em `/catalogo`.
- `packages/db`: schema Prisma 7, migrations, seed base.
- `packages/contracts`: schemas Zod e constantes compartilhados (inclusive `BRAND`).
- `packages/config`: ESLint, Prettier e tsconfig base.

## Regras que não mudam

- Autorização sempre no backend. Nenhum usuário vê dado privado de outro.
- Dinheiro em centavos inteiros, ledger imutável de partidas dobradas, nunca `Float`.
- Assinatura só muda de estado por evento confirmado no backend.
- Parâmetros financeiros vêm de configuração, nunca fixos no código.
- Nunca ative `live`, crie contas externas ou contrate algo pago sem autorização do fundador.
- Nunca versione o `.env` nem segredos. Antes de cada commit, confira o diff.
- Nunca invente integração de provedor: confirme na documentação oficial.
- Comandos destrutivos (`migrate reset`, `DROP`, `push --force`, reescrita de histórico) só com autorização.
- Nada só visual, botão sem ação ou dado fictício fora do `seed:demo`.
- Não copie interface, textos ou identidade de outras plataformas.

## Convenções

- Código e identificadores em inglês; interface e documentação em pt-BR.
- Conventional Commits pequenos; downloads só com autorização.
- Sem `any`, `@ts-ignore`, `eslint-disable` ou `catch` vazio sem justificativa.
- O nome da marca só existe em `packages/contracts/src/brand.ts`.
- Cada tarefa termina com relatório no formato de `docs/PROMPT.md`.
