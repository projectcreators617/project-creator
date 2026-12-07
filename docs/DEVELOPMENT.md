# Desenvolvimento

Como trabalhar no projeto. Para subir o ambiente, veja o [README](../README.md).

## Convenções

- **Idiomas:** código, identificadores e commits em inglês. Interface, mensagens de erro e documentação em pt-BR.
- **TypeScript estrito.** Sem `any`, `@ts-ignore`, `eslint-disable` ou `catch` vazio, a não ser com justificativa escrita no próprio código.
- **Textos de interface** ficam centralizados: `apps/web/src/messages/pt-BR.ts` no site e `ERROR_TITLES` em `apps/api/src/shared/errors.ts` na API.
- **Marca:** o nome só existe em `packages/contracts/src/brand.ts`. Nenhum outro arquivo de código escreve o nome.
- **Configuração:** toda variável nova entra em `apps/api/src/config/env.ts` (validada com Zod) e no `.env.example`, sem valor real. Se for segredo, o `scripts/setup-env.mjs` passa a gerá-lo.
- **Dinheiro:** centavos inteiros, nunca `Float`. Parâmetros financeiros vêm de `PlatformSetting`.
- **Dependências:** antes de adicionar, confira se é mantida e se a versão é estável. Downloads e instalações novas precisam de autorização do fundador.

## Interface (design system)

- **Use os componentes de `apps/web/src/components/ds`** (botões, campos, cards, diálogos, tabela, gráfico e outros) antes de criar algo novo. O catálogo em `/catalogo` mostra cada um com todos os estados, nos modos claro e escuro.
- **Cores só por token:** `bg-surface`, `text-text-muted`, `bg-brand`, `border-border-strong` e os demais definidos em `src/app/globals.css`. A paleta padrão do Tailwind está desligada, então `text-red-700` não tem efeito.
- **Cor nova ou alterada** entra no `:root` e no `[data-theme="dark"]`, e o par de contraste vai para `src/design/tokens.test.ts`.
- **Nenhum `style={...}`:** a CSP bloqueia estilos inline em produção. Use classes.
- **Textos** em `src/messages/pt-BR.ts`. Valores em reais com `formatBRL` (centavos inteiros) e datas com `formatDate`, de `src/lib/format.ts`.
- **Testes E2E:** os avisos globais (toasts) e o menu lateral ficam fora do `<main>`. Procure mensagens de status, alertas e itens de lista dentro de `page.getByRole("main")`.

## Git

- **Branches:** uma por fase ou tarefa grande, como `feat/phase-1a`. Nada vai direto para `main`.
- **Commits:** [Conventional Commits](https://www.conventionalcommits.org/pt-br/v1.0.0/), pequenos e com um assunto só: `feat(api): ...`, `fix(web): ...`, `docs(adr): ...`, `test(...)`, `ci: ...`.
- **Antes de cada commit:** confira que o `.env` não está no stage e que nenhum segredo aparece no diff.
- **Proibido sem autorização:** `git push --force`, reescrever histórico, `prisma migrate reset` e `DROP`.
- **CI:** o GitHub Actions roda tudo em cada push para `main` e `feat/**` e em cada pull request.

## Antes de entregar

```
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm test:e2e
```

Se alguma rota mudou, rode também `pnpm --filter @pc/api openapi` e versione o resultado (há um teste que confere).

## Como criar um módulo na API

1. **Contrato:** escreva os schemas Zod de entrada e saída em `packages/contracts/src/<área>.ts` e exporte em `index.ts`. O site usa os mesmos schemas nos formulários.
2. **Pasta:** crie `apps/api/src/modules/<área>/`, com:
   - `<área>.routes.ts`: um `FastifyPluginAsyncZod`, com `schema` (body, params, response) em toda rota;
   - `<área>.service.ts`: as regras de negócio, recebendo dependências por parâmetro (Prisma, fila, configuração);
   - `<área>.repository.ts`: só se as consultas forem reaproveitadas.
3. **Autorização:** use `requireAuth` ou `requireAdmin` (`modules/auth/auth.plugin.ts`) e filtre **toda** consulta pelo usuário da sessão. Nunca confie em id vindo do cliente para decidir posse.
4. **Escritas:** numa transação (`prisma.$transaction`). Registre auditoria com `recordAudit` e enfileire e-mails ou jobs com o `tx` da transação, para que só existam se ela confirmar.
5. **Erros:** lance as classes de `shared/errors.ts` (`ValidationError`, `NotFoundError`, `ForbiddenError` e outras). Código novo de erro entra em `ERROR_TITLES`, com texto em pt-BR.
6. **Registro:** registre as rotas dentro do bloco `/v1` em `apps/api/src/app.ts`.
7. **Testes:**
   - unidade (`*.test.ts`) para regras puras;
   - integração (`*.integration.test.ts`) com `app.inject()` e o banco de teste, cobrindo também o acesso negado a dados de outra pessoa;
   - E2E em `apps/web/e2e/` quando houver tela.
8. **Documentação:** regenere o OpenAPI. Se a decisão não for óbvia, escreva uma ADR em `docs/adr/NNNN-titulo.md`.

## Nova migration

O `prisma migrate dev` exige terminal interativo, que não está disponível para o assistente de código. O caminho usado no projeto (ADR 0008):

1. Altere `packages/db/prisma/schema.prisma`.
2. Gere o SQL comparando o banco de desenvolvimento com o schema. Rode dentro de `packages/db`:
   ```
   pnpm exec prisma migrate diff --config prisma.config.ts --from-config-datasource --to-schema prisma/schema.prisma --script
   ```
3. Salve a saída em `prisma/migrations/<AAAAMMDDHHMMSS>_<nome>/migration.sql` e revise o SQL à mão.
4. Aplique com `pnpm db:migrate` e regenere o cliente com `pnpm db:generate`.
5. Confira que não sobrou diferença: o mesmo `migrate diff` com `--exit-code` deve retornar 0.

Cuidados que já apareceram:

- **Regras que o Prisma não expressa** (CHECK, índice parcial, índice de expressão) vão escritas à mão no fim do `migration.sql`. O `migrate diff` ignora o que o Prisma não representa; um índice simples com operador especial (como `gin_trgm_ops`) precisa estar declarado no schema, senão o diff pede para apagá-lo.
- **Funções usadas em índice** precisam ser `IMMUTABLE` e chamar outras funções com o schema (`public.pc_unaccent`): o PostgreSQL calcula o índice com `search_path` restrito.
- **Migration que falhou no meio:** corrija o SQL de modo que possa rodar de novo (`CREATE OR REPLACE`, `IF NOT EXISTS`), marque a tentativa com `pnpm exec prisma migrate resolve --config prisma.config.ts --rolled-back <nome>` e rode `pnpm db:migrate`. Isso só atualiza o registro de migrations; não apaga dados.

Quem tem terminal interativo pode usar `pnpm db:migrate:dev`. O banco de teste recebe as migrations automaticamente quando os testes rodam.

## Testes

- **Unidade e integração:** Vitest. Os testes de integração usam `DATABASE_URL_TEST`. Cada teste cria dados únicos e nenhuma tabela é apagada.
- **E2E:** Playwright (`apps/web/e2e/`).
  - Sobe API, worker e build do site em portas próprias (4200 e 3200), no banco de teste.
  - Lê os e-mails no Mailpit e verifica acessibilidade com axe: violação grave ou crítica reprova.
  - Os testes marcados `@mobile` rodam também com a tela de um celular.
  - Todos os cadastros vêm do mesmo IP. A API dos testes E2E aceita 500 cadastros por hora (a suíte cria bem mais que 60 contas; com o limite baixo, os testes do celular, que rodam por último, recebiam "Muitas tentativas") (`RATE_LIMIT_REGISTER_PER_HOUR`); em qualquer outro ambiente o padrão é 10. O mesmo vale para o login: 200 tentativas por minuto nos E2E (`RATE_LIMIT_LOGIN_PER_MINUTE`), 20 fora deles.
- **Dados de demonstração:** `pnpm db:seed:demo` (só local e teste), idempotente. A senha de todas as contas é o `DEMO_PASSWORD` do `.env`. Com `PAYMENTS_SANDBOX_WEBHOOK_SECRET` definido, `user@demo.local` também assina três criadores pelo simulador.
  - `user@demo.local`, `admin@demo.local` e `superadmin@demo.local` (a área administrativa pede ativar o 2FA no primeiro acesso);
  - `creator@demo.local`, com o perfil `@demo_criador` em configuração, para testar o onboarding e o simulador de verificação de identidade;
  - 10 criadores ativos (`ceramica@demo.local`, `violao@demo.local` etc., perfis `@demo_*`), com categorias e três posts cada (dois públicos e um exclusivo). Não têm foto: o envio de imagens é testado pela tela.
- **Aviso conhecido:** os testes de integração e os E2E usam o mesmo banco de teste. O worker dos E2E pode registrar `ENOENT` ao tentar processar mídias que os testes de integração deixaram na fila (os arquivos deles ficam numa pasta temporária). Não afeta os resultados.
