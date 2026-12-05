# Changelog

Mudanças relevantes do projeto, por fase. Formato inspirado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/). Ainda não há versões publicadas.

## [Não publicado] — Fase 1B: design system

### Adicionado

- **Tokens da direção A, "Estúdio claro"** (D03, ADR 0015): cores, tipografia, espaçamento, cantos, sombras, camadas e durações, com modo claro e modo escuro previsto. O contraste WCAG de cada par de cores é conferido por teste.
- **Fontes Inter e Manrope** servidas pelo próprio site (sem Google Fonts).
- **Componentes** em `apps/web/src/components/ds`:
  - botões (com estado de carregamento), campos, select, checkbox, radio e switch;
  - card, badge, avatar, skeleton, estado vazio, estado de erro, valor em reais, indicador, conteúdo bloqueado e alertas;
  - modal, gaveta, confirmação de ação destrutiva, menu, dica, abas e avisos (toasts);
  - tabela com ordenação, paginação, gráfico de barras com versão em tabela, etapas e envio de arquivos com progresso e cancelamento.
- **Formatação pt-BR** de reais (centavos inteiros), datas no fuso de São Paulo e números.
- **Catálogo** em `/catalogo` (fora de produção), com modo escuro e testes E2E de teclado e acessibilidade.
- **Layouts base:** barra de navegação e rodapé do site público; moldura dos painéis do assinante, do criador e da administração, com menu lateral e gaveta no celular.

### Alterado

- Telas de entrar, criar conta, esqueci a senha, redefinir senha, confirmar e-mail, confirmar novo e-mail, termos, privacidade e "Minha conta" refeitas sobre o design system. Rótulos, endereços e comportamento não mudaram.
- Rotas organizadas nos grupos `(public)` e `(painel)`, sem mudar endereços.

## [Não publicado] — Fase 1A: infraestrutura e autenticação

### Adicionado

- **Monorepo** pnpm com TypeScript estrito, ESLint e Prettier compartilhados (`packages/config`).
- **Serviços locais sem Docker:** `pnpm services:start | stop | status` para PostgreSQL 17 e Mailpit (ADR 0004).
- **API (Fastify 5):**
  - configuração validada na inicialização;
  - erros no formato RFC 9457 com `code` estável;
  - logs sem dados pessoais;
  - cabeçalhos de segurança, CORS restrito e limite de requisições;
  - `/health` e `/ready` (banco e fila).
- **Banco (Prisma 7):** usuários, sessões, tokens, 2FA, consentimentos, bloqueios, auditoria somente de inserção, configurações e feature flags, com seed base.
- **Fila e e-mail:** outbox com pg-boss e worker separado; e-mails transacionais em pt-BR (ADR 0007).
- **Autenticação completa:**
  - cadastro com idade mínima de 18 anos e aceite de termos;
  - confirmação de e-mail;
  - login e logout; sessões no servidor com rotação; CSRF em três camadas (ADR 0008);
  - recuperação e troca de senha, e troca de e-mail com confirmação (ADR 0009);
  - verificação em duas etapas por TOTP com códigos de recuperação, obrigatória para admins (ADR 0010);
  - bloqueio progressivo por conta, IP e destinatário (ADR 0011);
  - lista e encerramento de sessões;
  - alertas de segurança por e-mail e auditoria de todos os eventos.
- **Site (Next.js 16):**
  - telas de criar conta, entrar (com 2FA), confirmar e-mail, esqueci a senha, redefinir senha, confirmar novo e-mail e "Minha conta";
  - rascunhos de Termos e Privacidade marcados como não válidos juridicamente;
  - CSP com nonce e repasse para a API pelo próprio domínio (ADR 0012).
- **Testes:**
  - unidade e integração com banco de teste real;
  - E2E com Playwright e verificação de acessibilidade (axe) no desktop e no celular (ADR 0013);
  - `seed:demo` com uma conta marcada por papel.
- **CI** no GitHub Actions com lint, formatação, tipos, testes, build e E2E (ADR 0014). Aguarda o repositório para a primeira execução.
- **Documentação:** README, CLAUDE.md, SECURITY, ARCHITECTURE, DATABASE, API (OpenAPI gerado das rotas), DEVELOPMENT, PRIVACY e ADRs 0001 a 0014.

### Alterado

- Ambiente local sem Docker (ADR 0004). O critério de saída da Fase 1A passou a ser `pnpm install && pnpm services:start && pnpm db:migrate && pnpm db:seed && pnpm dev`.
