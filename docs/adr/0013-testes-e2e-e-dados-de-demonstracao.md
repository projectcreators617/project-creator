# 0013 — Testes de ponta a ponta e dados de demonstração

- Status: aceita
- Data: 2026-12-05

## Contexto

A Fase 1A exige autenticação coberta por testes E2E (PRODUCT_SPEC §21), com verificação de acessibilidade e em desktop e celular (§18). Exige também um `seed:demo` com dados fictícios marcados, nunca em produção (§16.2).

## Decisão

### Testes E2E (Playwright + axe)

- **Pacotes:** `@playwright/test` 1.65.2 e `@axe-core/playwright` 4.14.1, em `apps/web`. Navegador: só o Chromium sem janela (`playwright install --only-shell chromium`). Downloads autorizados pelo fundador.
- **Ambiente isolado.** `pnpm test:e2e` sobe uma API, um worker e um site próprios (portas 4200 e 3200) sobre o **banco de teste**. O site sobe em **build de produção**, então a CSP testada é a estrita, sem `unsafe-inline` e sem `unsafe-eval`. Os e-mails reais são lidos no Mailpit.
- **Isolamento entre execuções:**
  - cada execução gera um `CSRF_SECRET` novo; como a chave dos bloqueios é um HMAC desse segredo (ADR 0011), bloqueios de execuções anteriores não interferem;
  - a API nova começa com o rate limit em memória zerado;
  - cada teste usa e-mails únicos.
- **O que cobre:**
  - cadastro, incluindo validação, menor de 18 anos e e-mail repetido sem revelar contas;
  - confirmação de e-mail e link inválido;
  - login e saída;
  - verificação em duas etapas: ativação, código errado, login com código do aplicativo e com código de recuperação, e reuso de código recusado;
  - troca de e-mail com sessão aberta (confirma o envio do token CSRF);
  - "sair dos outros dispositivos", conferindo que a outra sessão recebe 401;
  - redefinição de senha, incluindo link usado duas vezes e senha antiga recusada;
  - acesso a `/conta` sem sessão;
  - cabeçalhos de segurança e nonce diferente a cada resposta;
  - recusa de outra origem;
  - nenhuma violação de CSP ou erro de JavaScript no console nos fluxos principais.
- **Acessibilidade:** axe com regras WCAG 2.x A/AA em todas as telas públicas e em "Minha conta". O teste falha em violação séria ou crítica.
- **Celular:** o projeto `mobile` (Pixel 7) roda as telas, a acessibilidade, os cabeçalhos e o fluxo de cadastro. Os demais fluxos rodam só no desktop, porque localmente todos os acessos vêm do mesmo IP e o cadastro aceita 10 por hora por IP (ADR 0008). A suíte usa 9 cadastros por execução. O limite da API **não** foi afrouxado para os testes.
- Os testes rodam em série (`workers: 1`), pelo mesmo motivo.

### `seed:demo`

- **Contas:** uma de cada papel: `user@demo.local`, `creator@demo.local`, `admin@demo.local` e `superadmin@demo.local`.
- **Marcação:** nova coluna `User.isDemo` (migração `20261205160000_user_is_demo`) e "(demonstração)" no nome. A coluna permite que fases futuras excluam dados fictícios de métricas e repasses.
- **Senha:** vem de `DEMO_PASSWORD` no `.env` local, gerada aleatoriamente por `pnpm setup:env`. Nunca fica no código, e passa pela mesma política de senha do cadastro.
- **Ambientes:** recusa rodar fora de `APP_ENV=local|test`.
- **Repetição:** é idempotente e nunca altera uma conta real que tenha o mesmo e-mail; nesse caso, para com erro.
- **Termos:** as contas de demonstração não recebem registros de aceite de termos (`ConsentRecord`), porque são prova legal e não devem ser fabricados.
- **Admins:** as contas administrativas precisam ativar a verificação em duas etapas no primeiro acesso, como qualquer admin (ADR 0010).
- **O que fica para depois:** criadores com planos e posts, assinaturas e transações sandbox entram no `seed:demo` nas Fases 2 e 3, quando esses módulos existirem.

## Consequências

- `pnpm test:e2e` exige PostgreSQL e Mailpit ligados (`pnpm services:start`) e leva cerca de 1 minuto, incluindo o build do site.
- Ao adicionar testes que cadastram contas, é preciso respeitar o teto de 10 por execução, ou isolar o novo teste em outra execução.
- A instalação do navegador removeu de `%LOCALAPPDATA%\ms-playwright` duas versões antigas do Chromium do Playwright (1248), que ele considerou sem uso. É o comportamento padrão da ferramenta. Quem precisar delas em outro projeto pode baixá-las de novo com `playwright install` naquele projeto.
