# Changelog

Mudanças relevantes do projeto, por fase. Formato inspirado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/). Ainda não há versões publicadas.

## [Não publicado] — Fase 6: lançamento controlado (em andamento)

### Adicionado

- **Pessoas autorizadas** (ADR 0034, §15.1): o criador registra quem aparece nos posts, com declaração de maioridade e de autorização de imagem; post com outras pessoas só vai ao ar ligado a autorizações ativas, e revogar uma autorização tira do ar os posts ligados. A moderação vê, na denúncia, quem foi declarado no post.
- **Cadastro só para convidados** (ADR 0035): o super administrador fecha o cadastro em Administração → Acesso, com motivo, e mantém a lista de e-mails convidados. Desligado por padrão.
- `pnpm --filter @pc/api reapply-deletions`: depois de restaurar um backup, anonimiza de novo as contas excluídas depois dele (lista da auditoria do banco antigo ou dos logs). Simula por padrão. A exclusão de conta passa a gerar uma linha de log só com o id.
- `docs/DEPLOY.md` (implantação sem depender de provedor, com SPF, DKIM e DMARC) e `docs/LAUNCH_CHECKLIST.md` (o que falta para o grupo convidado, para cobrar e para abrir ao público).
- `docs/INFRA_PROVIDERS.md` (hospedagem, banco e e-mail) e `docs/SAFETY_PROVIDERS.md` (identidade, idade pelo ECA Digital e varredura de CSAM): comparativos só com páginas oficiais, para as decisões D61, D62, D65, D66, D67 e D73.
- **Segredo entre o site e a API** (ADR 0036): com `SITE_API_SECRET`, a API recusa quem não é o site e passa a receber o IP real dos visitantes mesmo quando o site roda em servidores de endereço variável (ex.: Vercel). Desligado por padrão; ligado nos testes E2E.

### Corrigido

- Post novo que não pôde ser publicado mantinha o endereço de "novo post": recarregar a página criava outro rascunho.

## [Não publicado] — Fase 5: endurecimento (aprovada em 07/12/2026)

### Adicionado

- Relatório de segurança da Fase 5 (`docs/SECURITY_REPORT_PHASE5.md`): revisão de §13 a §15 e achados abertos.
- **Conta → Privacidade:** o titular pede uma cópia dos dados (JSON completo e resumo em texto), gerada em segundo plano, avisada por e-mail e disponível por 7 dias; um pedido a cada 24 horas (`privacy.parameters`).
- **Correção de dados pessoais:** o titular corrige nome e data de nascimento na Conta, com a senha.
- **Exclusão da conta** pelo titular, com anonimização dos dados pessoais e guarda dos registros financeiros (D72); criador com dinheiro a receber precisa pedir o repasse antes.
- Limpeza diária de sessões, links de uso único, contadores de bloqueio e chaves de idempotência vencidos.
- **Contestação da retirada** (ADR 0033): o criador contesta um post retirado em Painel → Moderação, dentro do prazo configurado; outra pessoa da moderação decide em Administração → Contestações e pode devolver o post ao ar.
- **Alertas operacionais** por e-mail (`ALERT_EMAILS`): avisos de pagamento recusados ou parados, jobs com falha, divergências, repasses com falha, contestações no cartão e denúncias críticas, com limites em `alerts.parameters`.
- Teste do orçamento de desempenho (§5.4) nas páginas públicas, no build de produção, com 4G e CPU lenta emulados: LCP, CLS e INP medidos no navegador em desktop e celular.
- Teste de carga das leituras públicas (`scripts/load-test.mjs`) e resultados em `docs/PERFORMANCE.md`.
- Rotação da chave de dados: `pnpm --filter @pc/api reencrypt` recifra 2FA e dados de recebimento com a chave nova, para a antiga poder sair depois de um vazamento.
- Backup do banco com restauração testada: `pnpm db:backup` e `pnpm db:backup:verify` (restaura num banco novo e confere migrations, gatilhos e ledger).
- Runbooks em `docs/runbooks/` e plano de resposta a incidentes, com a comunicação à ANPD e aos titulares (LGPD).
- Interface de verificação de idade (`AgeVerificationProvider`, §15.1) com implementação sandbox de autodeclaração; o método confiável depende da D73.
- Envio de e-mails em paralelo no worker, com esvaziamento de acúmulo (corrige o atraso que derrubava os E2E na primeira execução).
- Limite de requisições por usuário logado em todas as rotas, além do limite por IP (`RATE_LIMIT_USER_PER_MINUTE`).
- CI: auditoria de dependências de produção e varredura de segredos (gitleaks).

### Corrigido

- Quem estava logado era mandado para o login quando a leitura da sessão recebia um 429 ou um erro passageiro do servidor; agora só o 401 encerra a sessão na tela, e as outras falhas são tentadas de novo.
- Os limites das rotas logadas da conta (2FA, senha, e-mail, dados pessoais) contam por usuário, não por IP: pessoas atrás do mesmo endereço não dividem mais a cota.
- Limite de login configurável (`RATE_LIMIT_LOGIN_PER_MINUTE`, padrão 20).
- Logs da API sem query string nem token de armazenamento na URL (a busca do painel podia levar e-mail ao log).
- O worker caía ao iniciar porque a fila de limpeza diária não era criada; agora toda fila declarada é criada e um teste confere.
- Dependência `effect` (usada pelo Prisma) forçada para versão sem a vulnerabilidade GHSA-7589-6fvf-x4pw.

## [Não publicado] — Fase 4: administração e moderação (aprovada em 07/12/2026)

### Adicionado

- **Papéis administrativos** (ADR 0028): suporte (consulta), moderação (candidaturas, convites e denúncias), financeiro (reembolsos, divergências e repasses) e super administrador (tudo, inclusive configurações e equipe). A API confere a permissão em cada decisão e o painel só mostra os botões de quem pode.
- **Administração → Equipe:** o super administrador dá e tira papéis com motivo, registrado na auditoria.
- **Administração → Usuários** (ADR 0029): busca por nome, e-mail ou @, detalhe da conta e histórico; a moderação suspende, bane ou reativa com motivo. Suspender encerra as sessões; criador suspenso não recebe novas assinaturas nem renovações, e quem já pagou mantém o acesso até o fim do período (D53).
- **Moderação das denúncias** (ADR 0030): a moderação descarta, retira o post do ar ou adverte o criador, sempre com motivo. O criador recebe o motivo; quem denunciou recebe o resultado. Advertências acumuladas ficam registradas, e o painel recomenda avaliar a suspensão ao chegar ao limite configurado (`moderation.parameters`).
- **Administração → Assinaturas** (ADR 0031): busca de assinaturas com histórico de estados e cobranças, só consulta.
- **Administração → Jobs com falha:** tarefas em segundo plano que esgotaram as tentativas, só com a mensagem do erro; o super administrador repete, com auditoria.
- **Administração → Visão geral** (ADR 0032): assinantes, novas assinaturas, cancelamentos, churn, MRR, GMV, receita da plataforma e ARPU, globais ou de um criador, sem dados de teste por padrão.
- **Administração → Auditoria:** registro somente leitura com filtros por ação, pessoa e item; só super administrador.
- **Teste de cobertura da auditoria:** toda rota administrativa que muda algo precisa ter ação de auditoria declarada, gravada pelo código e conferida por um teste de integração; rota nova sem isso quebra a suíte.

### Alterado

- Reembolsos, divergências e repasses passam a ser decididos também pela equipe financeira, não só pelo super administrador. Administradores existentes ficaram com o papel de moderação.

### Corrigido

- A conferência financeira disparada à mão pelo painel passa a ficar na auditoria (`reconciliation.run.manual`).

## [Não publicado] — Fase 3: monetização (aprovada em 06/12/2026)

O provedor de pagamento (D39) ainda não foi escolhido: tudo roda em sandbox, sem adaptador real.

### Adicionado

- **Base financeira:** utilitários de dinheiro em centavos (soma, porcentagem com arredondamento para baixo, divisão bruto/taxa/comissão/líquido, formato e leitura de valores em reais), validação de CPF, CNPJ (inclusive alfanumérico), telefone e chave Pix.
- **Parâmetros financeiros configuráveis** (`finance.parameters`): faixa de preço dos planos, prazos de liberação de saldo e de saque, carência de inadimplência e reembolso, entre outros, com valores provisórios marcados como tal.
- **Planos de assinatura:** o criador cria, edita, desativa e reativa planos mensais com nome, descrição, benefícios e preço dentro da faixa configurada; limite de planos ativos configurável (`plan.limits`). Mudar o preço vale para novas assinaturas. Tudo auditado.
- **Planos no perfil público** `/@handle`, só para criador ativo com identidade verificada.
- **Painel do criador:** item "Planos" no menu e "Criar o primeiro plano de assinatura" nos primeiros passos.
- **Dados de demonstração:** os 10 criadores fictícios ganharam dois planos cada.
- **Comissão da plataforma** (D30): global e por criador, com histórico e motivo; tela **Administração → Comissão** (só super administrador altera, com confirmação e auditoria). Regra inicial de 15% no seed:base.
- **Ledger de partidas dobradas** (ADR 0021): contas, transações idempotentes, lançamentos imutáveis e estorno; o banco recusa transação que não soma zero. Pagamento confirmado grava a divisão bruto/taxa/comissão/líquido com o percentual usado.
- **Planos:** o criador vê a comissão que vale para ele e quanto recebe por pagamento, antes da taxa do provedor.
- `docs/PAYMENTS.md` com o fluxo do dinheiro.
- **Provedor de pagamento e simulador** (ADR 0022): interface única e simulador com Pix e cartão por token, taxas fictícias configuráveis, cenários de aprovado, recusado, pendente, expirado, aviso duplicado e fora de ordem. Tudo marcado como teste.
- **Cobranças:** estado só muda pelo que o provedor confirma; confirmada grava taxa real e lançamentos no ledger; aviso antigo não volta o estado; dinheiro que chega fora de hora é registrado e marcado.
- **Avisos do provedor (webhooks)** com assinatura conferida, recusa registrada, sem duplicidade e processamento em fila.
- **Idempotência** nas criações: cabeçalho `Idempotency-Key` obrigatório para criar plano (o site envia sozinho).
- **Assinaturas e checkout** (ADR 0023): botão "Assinar" nos planos do perfil, tela de checkout com resumo, próxima cobrança e política de cancelamento e reembolso vinda da configuração; pagamento por Pix ("copia e cola") ou cartão de teste. A assinatura só fica ativa quando o provedor confirma; a tela da assinatura se atualiza sozinha e, no ambiente de teste, tem um simulador de pagamento.
- **Máquina de estados da assinatura** com todas as transições da §9.2, histórico imutável e auditoria. Assinatura cuja primeira cobrança passa do prazo é encerrada por um job.
- **Posts por plano:** o criador escolhe os planos que liberam cada post; quem assina outro plano vê só a prévia, com o botão para assinar o plano certo.
- **Acesso aos posts exclusivos** calculado no servidor pela assinatura válida (estado e período).
- Ninguém assina o próprio perfil, e só há uma assinatura em aberto por pessoa e criador (regras na API e no banco).
- **Renovação mensal** (ADR 0024): Pix gerado alguns dias antes do vencimento e cartão cobrado no vencimento com o token do provedor, por um job a cada 15 minutos. Sem pagamento, a assinatura fica atrasada, recebe um Pix para quitar durante a carência e é encerrada quando a carência acaba.
- **Cancelar e desfazer:** o assinante cancela em dois cliques (vale até o fim do período pago, sem nova cobrança) e pode desfazer até lá. Assinatura cancelada termina sozinha no fim do período.
- **Minhas assinaturas** (Conta → Assinaturas): lista com estado, próxima cobrança ou fim do acesso; a tela da assinatura mostra o Pix da renovação e o prazo da carência.
- **Avisos de assinatura** no app e por e-mail: ativação, Pix da renovação, atraso, cancelamento e encerramento, e para o criador novo assinante, cancelamento e encerramento. Cada e-mail sai uma vez só.
- Pagamento em duplicidade para o mesmo período fica registrado na auditoria para reembolso.
- **Reembolso da primeira cobrança** (ADR 0025): o assinante pede na tela da assinatura, dentro do prazo configurado e uma vez por plano; a assinatura é encerrada e o acesso termina quando o provedor confirma.
- **Reembolso pela administração**, com motivo, e **contestação no cartão** (cenário novo no simulador). Ambos desfazem a divisão do pagamento no ledger e avisam assinante e criador.
- **Pagamento excedente** (em duplicidade ou depois do fim da assinatura): reembolso automático ou alerta, conforme a configuração.
- **Conciliação diária** com o provedor: aviso perdido é aplicado sozinho; estado ou valor diferente, cobrança desconhecida e ledger desequilibrado viram divergência.
- **Saldos e repasses simulados** (ADR 0026): o saldo pendente fica disponível depois do prazo configurado; o criador cadastra a chave Pix (com código do 2FA e aviso por e-mail; trocar bloqueia repasses por um tempo) e pede repasse em **Painel do criador → Financeiro**; o super administrador aprova ou recusa com motivo. Repasses do ambiente de teste são simulados.
- **Antifraude básico** (ADR 0027): checkout no cartão bloqueado depois de muitas recusas na última hora; alertas de recusas, assinaturas de contas novas e taxa de contestação na fila de conciliação. Limites em `risk.parameters`.
- **Métricas do criador** (assinantes, receita bruta e líquida, comissão, devoluções, posts e crescimento em 7, 30 ou 90 dias) na visão geral, e **extrato** por lançamento em Financeiro.
- **Dados de demonstração:** a conta de assinante fictícia assina três criadores pelo simulador.
- **Administração → Financeiro:** divergências da conciliação (resolver com nota, conferir agora) e lista de pagamentos com filtro e reembolso. Consultar é de toda a administração; agir, só do super administrador.

### Alterado

- Nova variável `PAYMENTS_SANDBOX_WEBHOOK_SECRET`: rode `pnpm setup:env` para gerar o valor local.

## [Não publicado] — Fase 2: núcleo da plataforma

### Adicionado

- **Candidatura e convite de criadores** (D07): formulário com lista de espera, fila de revisão na administração (aprovar ou recusar com motivo) e convite por e-mail para cadastro direto.
- **Perfil do criador:** nome, bio, links, categorias, foto e capa; página pública `/@handle` renderizada no servidor, com título, descrição e imagem de compartilhamento.
- **Painel do criador** com primeiros passos (perfil, identidade, primeiro post), editor de perfil, posts e verificação.
- **Mídia** (ADR 0016): envio direto por URL assinada, armazenamento em pasta local (R2 depois), conferência do arquivo, variantes WebP sem metadados (sharp), bucket privado para mídia de post e quarentena preservada.
- **Posts** (ADR 0017):
  - texto com marcação simples, convertido e sanitizado no servidor;
  - imagens e vídeo, com capa escolhida pelo criador (D64) e aviso sobre os dados internos do arquivo de vídeo; público ou exclusivo; conteúdo sensível com aviso;
  - rascunho, agendamento no horário de Brasília, arquivamento e exclusão lógica;
  - Política de Conteúdo aceita antes da primeira publicação.
- **Controle de acesso ao conteúdo:** post exclusivo sai da API sem texto nem mídia, só com a prévia escolhida pelo criador; a URL direta da mídia responde 403 sem permissão.
- **Verificação de identidade em sandbox** (ADR 0018): simulador identificado como teste, aprovação libera conteúdo exclusivo e ativa o perfil; produção recusa o modo simulado.
- **Descoberta e busca** (ADR 0019): `/explorar` com busca sem acentos e tolerante a erros de digitação (PostgreSQL, `unaccent` e `pg_trgm`), filtro por categoria e ordem; páginas `/categorias/<slug>`; categorias na home.
- **SEO:** `robots.txt`, `sitemap.xml`, endereços canônicos e `noindex` em painéis, links com token e resultados de busca; nada é indexado fora de produção.
- **Favoritos, central de notificações e denúncias** (ADR 0020): sino com não lidas, avisos de candidatura, verificação e denúncia; denúncia de perfil ou post (também por visitantes) com protocolo, "Minhas denúncias" e fila só leitura para a equipe.
- **Dados de demonstração:** 10 criadores fictícios com posts, além das contas de cada papel.

### Alterado

- Home com chamada para explorar, categorias e convite para criadores.
- Barra superior com "Explorar" e o sino de notificações para quem está logado.

### Fica para as próximas fases

- Planos, assinaturas e pagamentos (Fase 3): até lá, conteúdo exclusivo só é visto pelo próprio criador. Filtro por preço e ordem por número de assinantes também chegam com os planos.
- Preferências de notificação (com o primeiro aviso opcional, Fase 3).
- Ações de moderação, resposta ao denunciante e direitos autorais com contranotificação (Fase 4).
- Destaques da home com curadoria da equipe (Fase 4).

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
