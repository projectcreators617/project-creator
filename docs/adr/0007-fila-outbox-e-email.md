# 0007 — Fila (pg-boss) como outbox, worker separado e e-mail cifrado na fila

- Status: aceita
- Data: 2026-12-04

## Contexto

PRODUCT_SPEC §3.2 exige efeitos entre módulos via padrão outbox; §2.2 recomenda fila no próprio PostgreSQL (pg-boss); §17 exige jobs idempotentes com retentativas e fila de falhas visível.

## Decisão

- **pg-boss 12** no schema `pgboss`. Jobs são criados **dentro da transação do Prisma** (`fromPrisma(tx)`): o job só existe se a transação confirmar. Isso cumpre o papel do outbox sem tabela e despachante próprios (testado: transação desfeita não deixa job).
  - O adaptador `fromPrisma` do pg-boss usa `$queryRawUnsafe` internamente com SQL fixo e parâmetros posicionais; nosso código não chama esse método (a regra de lint continua valendo).
- **Worker em processo separado** (`src/worker.ts`). A API só enfileira; o `/ready` da API checa banco e existência da fila.
- Fila `email-send`: 6 tentativas com espera exponencial (30 s até 1 h), expiração de 60 s por tentativa, exclusão após 1 dia, falhas definitivas vão para `dead-letter` (retida 30 dias, para o admin na Fase 4).
- **Conteúdo do job de e-mail cifrado** (AES-256-GCM, contexto `job:email-send`): o link de verificação contém token de uso único que no banco existe apenas como hash; guardá-lo em claro na fila anularia essa proteção.
- `EmailProvider` com `SmtpEmailProvider` (Mailpit local; serve a maioria dos provedores reais — D65 continua ABERTA) e `SandboxEmailProvider` (testes; proibido em staging e produção pela validação da configuração).
- Chaves de criptografia versionadas (`DATA_ENCRYPTION_KEYS`), geradas localmente por `pnpm setup:env`, que nunca sobrescreve chave existente.

## Consequências

- Rotação de chave: adicionar nova versão, tornar ativa, recifrar dados antigos (rotina a criar quando houver dados reais) e só então remover a chave antiga.
- Se a fila crescer a ponto de impactar o banco principal, mover o pg-boss para um banco separado sem mudar a API dos jobs.
