# 0004 — Serviços locais sem Docker

- Status: aceita (decisão do fundador em 2026-12-04)
- Substitui: "Local: Docker Compose" em PRODUCT_SPEC §2.1 (tecnologia confirmada, troca aprovada pelo fundador)

## Contexto

O fundador preferiu não instalar o Docker Desktop. O ambiente local precisa de PostgreSQL e de um servidor SMTP de teste (Mailpit).

## Decisão

- PostgreSQL 17 (binários oficiais da EnterpriseDB, versão portátil) e Mailpit (release oficial no GitHub) ficam em uma pasta fora do repositório e do OneDrive (`C:\dev\tools` nesta máquina).
- `scripts/services.mjs` liga, desliga e mostra o status: `pnpm services:start | stop | status`. Na primeira execução cria o cluster (`scram-sha-256`, UTF-8, locale `builtin` C.UTF-8, fuso UTC, apenas `localhost`) e os bancos de desenvolvimento e de teste.
- Caminhos, portas e credenciais vêm do `.env` (modelo em `.env.example`); nada fixo no código.
- Nenhum serviço do Windows é registrado e nada sobe sozinho com o sistema.
- No CI (GitHub Actions) o PostgreSQL continua vindo de container de serviço do próprio runner.

## Verificação dos binários (2026-12-04)

- Mailpit v1.34.1: SHA-256 idêntico ao `digest` publicado pelo GitHub para o asset.
- PostgreSQL 17.12-3: 67 executáveis e DLLs com assinatura Authenticode válida de "EnterpriseDB Corporation".
- Windows Defender: nenhuma ameaça nas pastas extraídas.

## Consequências

- Critério de saída da Fase 1A passa a ser `pnpm install && pnpm services:start && pnpm db:migrate && pnpm db:seed && pnpm dev`.
- Cada desenvolvedor novo instala os dois binários manualmente (documentado no README). Em macOS/Linux, `PG_BIN_DIR` pode ficar vazio se o PostgreSQL estiver no PATH.
- Armazenamento de arquivos (MinIO/R2 de desenvolvimento) fica para decisão na Fase 2.
- Reversível: voltar ao Docker Compose não afeta o código da aplicação, só o jeito de subir os serviços.
