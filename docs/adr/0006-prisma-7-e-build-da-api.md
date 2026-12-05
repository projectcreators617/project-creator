# 0006 — Prisma 7.10 estável e build da API com esbuild

- Status: aceita
- Data: 2026-12-04

## Contexto

1. A tag `latest` do Prisma no npm aponta para `8.0.0-rc.40` (release candidate). PRODUCT_SPEC §2.3 exige versões estáveis.
2. O Prisma 7 gera o client em TypeScript dentro do projeto e usa driver adapter (`@prisma/adapter-pg`).
3. Os pacotes internos (`@pc/db`, `@pc/contracts`) são TypeScript sem compilação. O `tsc` da API compila, mas em produção o Node não executa o TypeScript desses pacotes (verificado: `ERR_MODULE_NOT_FOUND`).
4. O pnpm 12 bloqueia scripts de instalação de dependências por padrão.

## Decisão

- Fixar `prisma`, `@prisma/client` e `@prisma/adapter-pg` em **7.10.1** (última estável).
- Client gerado em `packages/db/src/generated` (fora do git), com `importFileExtension = "js"`. Gerado no `postinstall` da raiz e após `db:migrate:dev`.
- `prisma.config.ts` com caminho explícito (`--config`) em todos os scripts, porque o nome padrão do arquivo mudou entre versões.
- Build de produção da API com **esbuild**: empacota `src/` e os pacotes `@pc/*`; bibliotecas de terceiros ficam externas e declaradas no `package.json` da API.
- `allowBuilds` no `pnpm-workspace.yaml` libera apenas `prisma`, `@prisma/engines` e `esbuild`.
- Datas sempre `timestamptz(3)`; UUIDv7 gerado pela aplicação (`@default(uuid(7))`).
- Testes de integração usam o banco `*_test` com `migrate deploy` (não destrutivo) e dados únicos por teste; nenhuma tabela é apagada.

## Consequências

Trocar para Prisma 8 quando sair versão estável: revisar changelog e rodar a suíte completa.
