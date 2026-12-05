# Plataforma de assinaturas para criadores

Plataforma brasileira em que criadores publicam conteúdo e recebem por assinatura. O nome da marca ainda é provisório (DECISIONS D01) e fica numa única constante, `packages/contracts/src/brand.ts`.

**Fase atual:** 1A (infraestrutura e autenticação). Pagamentos ficam sempre em `PAYMENTS_MODE=sandbox`.

## Rodar localmente

### Pré-requisitos (uma vez por máquina)

1. **Node.js 24** e **pnpm 12** (a versão exata está no campo `packageManager` do `package.json`).
2. **PostgreSQL 17** (binários portáteis oficiais da EnterpriseDB) e **Mailpit** (release oficial no GitHub), numa pasta fora do repositório e fora do OneDrive, por exemplo `C:\dev\tools`. O projeto não usa Docker no ambiente local (ADR 0004).

### Primeira vez

```
pnpm install
pnpm setup:env
```

O `setup:env` cria o `.env` a partir do `.env.example` e gera os segredos aleatórios. Confira no `.env` os caminhos `PG_BIN_DIR`, `MAILPIT_BIN` e `LOCAL_SERVICES_DIR`. Nunca versione o `.env`.

### Subir tudo

```
pnpm services:start
pnpm db:migrate
pnpm db:seed
pnpm dev
```

| O quê                             | Endereço              |
| --------------------------------- | --------------------- |
| Site                              | http://localhost:3000 |
| API                               | http://localhost:4000 |
| E-mails enviados (Mailpit)        | http://localhost:8025 |
| PostgreSQL (dev e banco de teste) | localhost:5432        |

O `pnpm dev` sobe o site, a API e o worker (que envia os e-mails). Para desligar os serviços: `pnpm services:stop`.

### Contas de demonstração (opcional)

```
pnpm db:seed:demo
```

Cria uma conta por papel (`user`, `creator`, `admin` e `superadmin`, todas `@demo.local`), marcadas como demonstração. A senha é o `DEMO_PASSWORD` do seu `.env`. Só roda em ambiente local ou de teste.

## Verificar

```
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm test:e2e
```

Os testes de integração usam o banco de teste. Os E2E sobem uma API, um worker e um build do site em portas próprias (4200 e 3200). O CI roda os mesmos comandos (`.github/workflows/ci.yml`).

## Documentação

- [CLAUDE.md](CLAUDE.md): resumo para quem desenvolve (comandos, convenções, fase atual).
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): visão geral do sistema.
- [docs/DATABASE.md](docs/DATABASE.md): modelo de dados.
- [docs/API.md](docs/API.md): endpoints e formato de erros (OpenAPI em `docs/api/openapi.json`).
- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md): convenções, git e como criar um módulo.
- [SECURITY.md](SECURITY.md): modelo de ameaças e como reportar vulnerabilidades.
- [docs/PRIVACY.md](docs/PRIVACY.md): mapa de dados pessoais (LGPD).
- [CHANGELOG.md](CHANGELOG.md): o que mudou.
- [docs/adr/](docs/adr/): decisões técnicas registradas.
- Fontes da verdade do produto: [docs/DECISIONS.md](docs/DECISIONS.md) > [docs/PRODUCT_SPEC.md](docs/PRODUCT_SPEC.md) > [docs/PROMPT.md](docs/PROMPT.md).
