# PROJECT CREATOR — ESPECIFICAÇÃO DO PRODUTO E DA ARQUITETURA

> Este documento descreve O QUE construir e COM QUAIS REGRAS.
> Como trabalhar (ordem, relatórios, pontos de parada) está em `docs/PROMPT.md`.
> Decisões de negócio e seus status estão em `docs/DECISIONS.md` (referenciadas aqui como D01, D02...).
>
> Palavras-chave:
> - **DEVE / NUNCA**: obrigatório.
> - **DEVERIA**: padrão recomendado; mudar exige justificativa registrada em `docs/adr/`.
> - **PODE**: opcional.

## Sumário
1. Visão do produto
2. Stack
3. Arquitetura
4. Áreas do produto
5. Design system e experiência
6. Autenticação e autorização
7. Conteúdo e mídia
8. Descoberta, busca e SEO
9. Assinaturas
10. Pagamentos e sistema financeiro
11. Notificações
12. Analytics e métricas
13. Segurança
14. Privacidade e LGPD
15. Proteção de menores, moderação e denúncias
16. Banco de dados
17. Processamento assíncrono
18. Ambientes, observabilidade e operação
19. Qualidade e testes
20. Documentação
21. Fases e critérios de saída
22. Critério de conclusão do MVP
23. Pós-MVP (Fase 7)

---

## 1. VISÃO DO PRODUTO

Plataforma brasileira e independente de assinaturas para criadores de conteúdo.

- **Criadores:** perfil profissional, posts públicos e exclusivos, planos de assinatura, acompanhamento de assinantes e ganhos, solicitação de repasses.
- **Assinantes:** descobrir criadores, assinar, consumir o conteúdo liberado, gerenciar e cancelar assinaturas.
- **Empresa:** opera tudo por um painel administrativo independente.

Mercado: Brasil. Idioma pt-BR, moeda BRL, fuso `America/Sao_Paulo`. Todos os textos de interface ficam centralizados em arquivos de mensagens (preparado para i18n), nunca espalhados nos componentes. O nome da marca vem de uma única configuração (D01).

**Público:** somente maiores de 18 anos (D04).
**Conteúdo adulto:** proibido no MVP; arquitetura preparada e desligada por feature flag (D06). Habilitar depende de parecer jurídico, provedor de pagamento que aceite a categoria, verificação de idade confiável e aprovação explícita do fundador.

**Referências de mercado** (Patreon, OnlyFans, Apoia.se, Catarse etc.): apenas funcionalidades e modelo de negócio. NUNCA copiar interface, identidade visual, textos, código, nomes de recursos proprietários ou layouts.

**Proposta de valor a reforçar na interface:** pagamento em Pix e cartão, preços em reais, repasse rápido via Pix, suporte e termos em português, transparência total de taxas para o criador.

---

## 2. STACK

### 2.1. Confirmada

| Camada | Tecnologia |
|---|---|
| Linguagem | TypeScript `strict` em todo o projeto |
| Monorepo | pnpm workspaces (+ Turborepo se o cache justificar) |
| Frontend | Next.js (App Router) + React + Tailwind CSS |
| Backend | Node.js + TypeScript, REST, monólito modular, app separado do Next.js |
| Validação | Zod, schemas compartilhados em `packages/contracts` |
| Banco | PostgreSQL + Prisma ORM, migrations versionadas |
| Arquivos | Cloudflare R2 + Cloudflare CDN |
| Monitoramento | Sentry (frontend e backend) com remoção de dados pessoais |
| Testes | Vitest + Playwright |
| CI | GitHub Actions |
| Local | Serviços nativos sem Docker, via `pnpm services:start` (PostgreSQL 17, Mailpit) — ADR 0004. Arquivos: a definir na Fase 2 (R2 de desenvolvimento ou alternativa) |

### 2.2. Recomendada (confirmar na proposta da Fase 1A)
- **Framework do backend:** Fastify (leve, schemas nativos) ou NestJS (estrutura mais opinativa). Comparar em poucas linhas e recomendar um.
- **Filas/jobs:** fila no próprio PostgreSQL (ex.: pg-boss). Redis só com necessidade medida.
- **Hash de senha:** argon2id.
- **Logs:** JSON estruturado (ex.: pino) com `requestId`.
- **Documentação da API:** OpenAPI gerado a partir dos schemas Zod.
- **Formulários no frontend:** biblioteca de formulários integrada ao Zod (ex.: React Hook Form).
- **Busca:** full-text search do PostgreSQL (§8).

### 2.3. Regras de dependências
- Antes de adicionar: manutenção ativa, licença compatível, tamanho, vulnerabilidades. Justificar no commit.
- Nunca adicionar biblioteca para algo que a stack já resolve.
- Somente versões estáveis; versões fixadas pelo lockfile.
- Versões de Node e pnpm fixadas (`.nvmrc` / `engines` / `packageManager`).

---

## 3. ARQUITETURA

### 3.1. Estrutura de pastas

```
project-creator/
├── apps/
│   ├── web/                    # Next.js: público + painéis de assinante, criador e admin
│   └── api/
│       └── src/
│           ├── modules/
│           │   ├── auth/  users/  creators/  profiles/  content/  media/
│           │   ├── discovery/  subscriptions/  payments/  ledger/  payouts/
│           │   ├── kyc/  notifications/  moderation/  admin/  analytics/
│           ├── shared/         # erros, middlewares, guards, utilitários (CPF, dinheiro, datas)
│           ├── jobs/           # workers, agendamentos, outbox
│           ├── providers/      # adaptadores externos: payment, kyc, email, storage, csam
│           └── config/         # variáveis de ambiente validadas
├── packages/
│   ├── db/                     # schema Prisma, migrations, seeds
│   ├── contracts/              # schemas Zod, tipos de request/response, enums
│   ├── ui/                     # design system
│   └── config/                 # tsconfig, eslint, prettier
├── docs/
│   ├── PROMPT.md  PRODUCT_SPEC.md  DECISIONS.md
│   └── adr/
├── docker-compose.yml
├── .env.example
└── CLAUDE.md
```

### 3.2. Regras de módulo
Cada módulo tem:
- `*.routes.ts`: HTTP apenas (parse, validação Zod, chamada ao service, resposta).
- `*.service.ts`: regras de negócio, sem conhecer HTTP.
- `*.repository.ts`: único ponto de acesso ao Prisma para as tabelas do módulo.
- `*.policy.ts`: autorização (quem pode fazer o quê com qual recurso).
- `*.test.ts`: testes junto ao código.

Regras:
- Um módulo NUNCA acessa tabelas de outro; usa o service público do outro módulo.
- Efeitos entre módulos via eventos de domínio com padrão **outbox** (evento gravado na mesma transação, processado por worker).
- Serviços externos SEMPRE atrás de uma interface em `providers/` (`PaymentProvider`, `KycProvider`, `AgeVerificationProvider`, `EmailProvider`, `StorageProvider`, `CsamScanProvider`, `MediaProcessor`), cada uma com implementação `Sandbox*` para desenvolvimento e testes.
- Componentes visuais NUNCA têm regra de negócio.
- Sem microsserviços.

### 3.3. Padrões transversais
- **Erros:** classe base de erro de domínio + handler central no formato RFC 9457 (Problem Details). Nunca expor stack trace. Códigos de erro estáveis e mensagens em pt-BR para o usuário.
- **Paginação:** por cursor em listas que crescem.
- **Datas:** `timestamptz` em UTC; exibição em `America/Sao_Paulo`. Agendamentos informados pelo usuário são interpretados no fuso de São Paulo.
- **IDs:** não sequenciais em URLs (UUIDv7 ou cuid2). Criadores acessados por `@handle` único.
- **API:** prefixo `/v1`.
- **Configuração:** variáveis validadas com Zod na inicialização; a aplicação não sobe com configuração inválida.
- **Feature flags:** tabela de configurações lida com cache curto, para ligar/desligar recursos (ex.: conteúdo adulto, cadastro aberto de criadores, Pix Automático) sem deploy.
- **Concorrência:** operações sensíveis a clique duplo ou corrida (solicitar repasse, assinar, aprovar repasse) usam restrição de unicidade, chave de idempotência ou trava de linha (`SELECT ... FOR UPDATE`).

---

## 4. ÁREAS DO PRODUTO

### 4.1. Plataforma pública
- **Home:** propósito, criadores em destaque, categorias, chamada para virar criador.
- **Descoberta:** busca, categorias, filtros (categoria, faixa de preço), ordenação (relevância, mais novos, mais assinantes — só se o criador permitir exibir contagem).
- **Página do criador (`/@handle`):** capa, avatar, bio, links, planos com benefícios, posts públicos, posts exclusivos mostrados como bloqueados (sem vazar mídia nem texto completo), botão de denúncia.
- **Autenticação:** cadastro, verificação de e-mail, login, recuperação de senha.
- **Checkout:** resumo do plano, preço, periodicidade, data da próxima cobrança, política de cancelamento visível, Pix (QR Code + copia e cola, com status atualizado automaticamente) e cartão.
- **Feed do assinante:** posts dos criadores assinados, em ordem cronológica.
- **Candidatura de criador** (D07): formulário + lista de espera, ou cadastro direto por convite.
- **Páginas legais e de ajuda:** Termos, Privacidade, Política de Conteúdo, Reembolso e Cancelamento, Central de Ajuda (FAQ), canal de denúncia, contato.
- **Erros:** páginas 404 e 500 próprias.

### 4.2. Painel do criador
- **Visão geral:** assinantes ativos, novos e cancelados no período, receita bruta, taxas, comissão, receita líquida, saldo pendente, saldo disponível, posts publicados, gráfico de crescimento.
- **Onboarding guiado** (checklist): perfil → verificação de identidade (KYC) → dados de recebimento → primeiro plano → primeiro post → compartilhar link do perfil.
- Perfil, planos (criar, editar, desativar, até o limite de D11), posts (rascunho, agendar, publicar, editar, arquivar, excluir), biblioteca de mídia.
- Assinantes: lista com nome de exibição, plano, desde quando, status. NUNCA e-mail, CPF ou dados de pagamento do assinante.
- Financeiro: extrato, detalhamento por transação (bruto, taxa, comissão, líquido), saldos, solicitação de repasse, histórico de repasses.
- Verificação (KYC) e pendências.
- Configurações: conta, segurança (2FA, sessões), notificações, privacidade do perfil (ex.: mostrar ou ocultar número de assinantes), encerrar conta de criador (D53).

### 4.3. Painel do assinante
- Visão geral, minhas assinaturas (status, próxima cobrança, valor, forma de pagamento, cancelar, reativar antes do fim do período), favoritos, conteúdo liberado.
- Pagamentos e recibos.
- Notificações e preferências.
- Perfil, senha, 2FA opcional, sessões ativas.
- Privacidade: exportar dados, excluir conta.
- Tornar-se criador.

### 4.4. Painel administrativo
- Acesso apenas para `ADMIN` e `SUPER_ADMIN`, com 2FA obrigatório, em rota separada e sem links a partir da área pública.
- Permissões granulares agrupadas por papel administrativo: `SUPPORT` (consulta), `MODERATOR` (moderação e denúncias), `FINANCE` (pagamentos, reembolsos, repasses, conciliação), `SUPER_ADMIN` (tudo, inclusive permissões e configurações).
- Telas: dashboard de operação e crescimento (§12), usuários, criadores, fila de candidaturas e KYC, assinaturas, pagamentos, reembolsos, chargebacks, repasses (aprovar/rejeitar, com motivo), divergências de conciliação, fila de jobs com falha, comissão e configurações (com histórico), denúncias e moderação, suspensões e banimentos, auditoria (somente leitura).
- Operar sem entrar na conta de ninguém. Personificação, se existir no futuro: somente leitura, com justificativa obrigatória e auditoria.

---

## 5. DESIGN SYSTEM E EXPERIÊNCIA

### 5.1. Identidade
Original, moderna, profissional; transmite confiança, exclusividade, tecnologia. Deve parecer SaaS pronto para venda.
Na Fase 1B, propor **duas direções visuais** (paleta, tipografia, botão, input, card, página do criador em miniatura, em desktop e mobile) e aguardar a escolha (D03).

### 5.2. Tokens
Cores (marca, neutros e semânticas: sucesso, alerta, erro, informação), tipografia, espaçamentos, raios, sombras, z-index, durações de animação, breakpoints. Modo claro e escuro previstos nos tokens.

### 5.3. Componentes
Button, IconButton, Input, Textarea, Select, Checkbox, Radio, Switch, FormField (rótulo, ajuda, erro), Card, Modal, Drawer, DropdownMenu, Tabs, Table (com ordenação e paginação), Badge, Avatar, Toast, Tooltip, Skeleton, EmptyState, ErrorState, Pagination, Navbar, Sidebar, Uploader (com progresso e cancelamento), MoneyDisplay, StatCard, Chart simples, ConfirmDialog, Stepper (onboarding), LockedContent (post bloqueado).
Estados obrigatórios: padrão, hover, foco visível, desabilitado, carregando, erro.

### 5.4. Regras
- Mobile-first; desktop e mobile são entregáveis.
- Acessibilidade WCAG 2.2 AA: contraste, teclado, foco visível, rótulos, `alt`, `prefers-reduced-motion`. Verificação automática (ex.: axe) nos testes E2E.
- Estados de carregamento, vazio e erro sempre desenhados.
- Toda ação com retorno visual.
- Dinheiro: `Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })`. Datas no padrão brasileiro.
- Pouca decoração: sem excesso de gradientes e sombras.
- Ações destrutivas pedem confirmação explicando a consequência.
- Sem padrões enganosos: cancelar é tão fácil quanto assinar; preço total e recorrência sempre visíveis antes de pagar.
- **Desempenho (orçamento):** LCP < 2,5 s, CLS < 0,1, INP < 200 ms em conexão 4G nas páginas públicas. Imagens otimizadas e com dimensões declaradas.

---

## 6. AUTENTICAÇÃO E AUTORIZAÇÃO

### 6.1. Papéis
`USER`, `CREATOR`, `ADMIN`, `SUPER_ADMIN` (+ papéis administrativos de §4.4). Criador é um usuário com `CreatorProfile` vinculado, não uma conta separada.

### 6.2. Requisitos
- Cadastro: nome, e-mail, senha, data de nascimento (bloqueia menores de 18), aceite dos termos (versão registrada).
- Verificação de e-mail obrigatória antes de assinar ou publicar.
- Senhas: argon2id, mínimo 10 caracteres, checagem contra senhas comuns.
- Sessões no servidor; cookie `httpOnly`, `Secure`, `SameSite=Lax`; expiração e rotação; logout invalida no servidor; troca de senha encerra outras sessões; lista de sessões ativas com opção de encerrar.
- CSRF em requisições que alteram estado.
- Recuperação de senha: token de uso único, validade curta, armazenado como hash; resposta não revela se o e-mail existe.
- 2FA (TOTP) com códigos de recuperação: obrigatório para admins e para criadores antes do primeiro repasse; opcional para os demais.
- Rate limiting e bloqueio progressivo em login, cadastro, recuperação, 2FA e verificação de e-mail.
- E-mail de alerta em: novo login de dispositivo desconhecido, troca de senha, troca de e-mail, alteração de dados de recebimento.
- Login social: fora do MVP.

### 6.3. Autorização (regra de ouro)
- Toda verificação de permissão no backend. O frontend só esconde botões.
- Toda consulta a recurso de usuário filtra pelo dono ou passa pela policy. Ex.: `where: { id, creatorId: session.creatorId }`, nunca só `where: { id }`.
- Um teste automatizado de acesso indevido (IDOR) para cada endpoint que recebe ID de recurso.
- Papel e permissões nunca vêm do corpo da requisição.

---

## 7. CONTEÚDO E MÍDIA

### 7.1. Posts
- Tipos combináveis: texto, imagens (até 20 por post, configurável), vídeo (1 por post no MVP).
- Visibilidade: `PUBLIC`, `ALL_SUBSCRIBERS`, ou planos específicos.
- Estados: `DRAFT`, `SCHEDULED`, `PUBLISHED`, `ARCHIVED`, `REMOVED_BY_MODERATION`.
- Classificação: `GENERAL`, `SENSITIVE` (aviso antes de exibir), `ADULT` (desligado, D06).
- Agendamento via job; exclusão lógica.
- Texto com formatação básica, sanitizado por lista de permissão.
- Aviso ao criador (sem bloquear) quando o texto contiver padrões de dados pessoais: CPF, telefone, e-mail, chave Pix.
- Prévia de post bloqueado: título e trecho inicial do texto opcionais, definidos pelo criador; mídia nunca.

### 7.2. Upload
- Upload direto do navegador para o R2 via URL pré-assinada, emitida após checar permissão, tipo e tamanho declarados.
- Depois do upload, o backend valida o arquivo real (magic bytes) antes de `READY`.
- Limites (configuráveis): imagem até 20 MB (JPEG, PNG, WebP, HEIC convertido), vídeo até 1 GB (MP4, MOV) (D64).
- Imagens: remover metadados EXIF (inclusive GPS), gerar variantes (miniatura, média, original), em job assíncrono.
- Vídeos: miniatura gerada; transcodificação/HLS fora do MVP, atrás da interface `MediaProcessor`.
- Varredura de CSAM por hash (interface `CsamScanProvider`) antes de `READY` (§15).
- Estados: `PENDING_UPLOAD`, `PROCESSING`, `READY`, `REJECTED`, `QUARANTINED`, `DELETED`.
- Uploads abandonados em `PENDING_UPLOAD` são limpos por job diário.
- Cota de armazenamento por criador configurável.

### 7.3. Proteção de conteúdo exclusivo
- Bucket R2 privado para mídia exclusiva. Bucket/rota pública apenas para avatares, capas e prévias públicas.
- Fluxo: cliente pede a mídia → backend verifica direito de acesso (assinatura válida no servidor) → devolve URL assinada de curta duração (padrão 5 minutos).
- Alterar URL, ID ou parâmetro nunca libera conteúdo.
- Mídia exclusiva nunca em cache público de CDN.
- Prévias são arquivos separados escolhidos pelo criador, nunca o original "borrado por CSS".
- Marca d'água: fora do MVP; prever ponto de extensão.

---

## 8. DESCOBERTA, BUSCA E SEO

- Busca com full-text do PostgreSQL (`tsvector` com configuração `portuguese`, extensão `unaccent` e `pg_trgm` para tolerar erros de digitação) sobre nome, `@handle`, bio e categorias.
- Destaques da home: curadoria manual pelo admin no MVP.
- Criador suspenso ou com KYC pendente não aparece na descoberta.
- **SEO:** páginas públicas renderizadas no servidor; `title`, descrição e Open Graph (imagem de compartilhamento) por criador; `sitemap.xml` e `robots.txt`; URLs canônicas. Conteúdo exclusivo nunca no HTML, metadados ou sitemap. Painéis com `noindex`.

---

## 9. ASSINATURAS

### 9.1. Planos
- Nome, descrição, benefícios, preço em centavos (limites em D37), periodicidade (mensal no MVP, modelo pronto para outras), status `ACTIVE`/`INACTIVE`.
- Mudança de preço cria nova `PlanPrice`; assinaturas existentes mantêm o preço contratado até regra explícita (assinante deve ser avisado com antecedência antes de qualquer reajuste).
- Plano com assinantes não é excluído, só desativado para novas assinaturas.
- Uma assinatura ativa por usuário por criador. Troca de plano: fora do MVP (o usuário cancela e assina outro); modelo preparado.

### 9.2. Máquina de estados

```
PENDING_PAYMENT ──pagamento confirmado──▶ ACTIVE
PENDING_PAYMENT ──prazo esgotado──▶ EXPIRED
ACTIVE ──renovação paga──▶ ACTIVE (novo período)
ACTIVE ──falha na cobrança──▶ PAST_DUE ──pagou na carência──▶ ACTIVE
                                       └─carência esgotada──▶ EXPIRED
ACTIVE ──usuário cancelou──▶ CANCELED_AT_PERIOD_END ──fim do período──▶ EXPIRED
CANCELED_AT_PERIOD_END ──usuário reativou──▶ ACTIVE
ACTIVE | CANCELED_AT_PERIOD_END ──reembolso──▶ REFUNDED (acesso revogado)
ACTIVE | CANCELED_AT_PERIOD_END ──chargeback──▶ CHARGEBACK (acesso revogado)
```

- Transições codificadas explicitamente; qualquer outra é erro. Teste para cada transição válida e para as inválidas.
- Estado muda SOMENTE por evento confirmado no backend (webhook validado ou consulta ao provedor). Nunca pelo frontend ou pelo redirecionamento do checkout.
- Acesso = `status ∈ {ACTIVE, PAST_DUE, CANCELED_AT_PERIOD_END}` e `now < currentPeriodEnd` (+ carência para `PAST_DUE`). Calculado no servidor a cada acesso. A política de `PAST_DUE` manter ou não acesso é configurável (padrão: mantém durante a carência).
- Histórico (`SubscriptionEvent`) de toda transição: de, para, motivo, evento de origem, ator.
- Renovação e expiração por jobs idempotentes.
- Pix sem recorrência automática: gerar cobrança da renovação 3 dias antes do vencimento e avisar por e-mail e dentro do app; Pix Automático quando o provedor suportar (D12).
- Cartão: avisar o assinante antes de cartão vencer, quando o provedor informar.

### 9.3. Reembolso e cancelamento
Regras configuráveis conforme D50–D53. A política exibida ao usuário é gerada da configuração, nunca escrita à mão em tela.

---

## 10. PAGAMENTOS E SISTEMA FINANCEIRO

### 10.1. Escolha do provedor (D39)
- NÃO invente integrações nem endpoints. Leia a documentação oficial dos candidatos e entregue tabela comparativa: marketplace/split, subcontas e KYC de subcontas, Pix, Pix Automático, cartão recorrente com tokenização, 3-D Secure, reembolso parcial e total, chargeback e disputa, transferência/repasse a terceiros, sandbox, webhooks assinados, idempotência, taxas publicadas, prazos de recebimento, categorias de negócio aceitas, qualidade do SDK.
- A escolha é do fundador.

### 10.2. Abstração
Interface `PaymentProvider`: criar cliente, cobrança Pix, assinatura/cobrança de cartão, cancelar, reembolsar (total/parcial), consultar status, validar e interpretar webhook, criar repasse, consultar repasse, listar transações para conciliação. Primeiro `SandboxPaymentProvider` (com cenários simuláveis: aprovado, recusado, atrasado, reembolso, chargeback, webhook duplicado, webhook fora de ordem), depois o adaptador real em modo de teste.

### 10.3. Modo de pagamento
- `PAYMENTS_MODE=sandbox|live`, padrão `sandbox`.
- Em `sandbox`: faixa fixa "AMBIENTE DE TESTE — nenhuma cobrança real"; registros com `isTest = true`, excluídos de relatórios reais.
- `live` só com credenciais de produção completas E aprovação explícita do fundador; a aplicação recusa subir em `live` com configuração incompleta.
- NUNCA armazenar número de cartão, CVV ou dados completos de cartão. Apenas tokens do provedor, tokenizados no navegador pelo SDK oficial.

### 10.4. Antifraude básico
- Rate limit específico no checkout por usuário, IP e cartão (contra teste de cartões).
- 3-D Secure quando o provedor suportar.
- Bloqueio de assinatura do próprio criador por si mesmo.
- Alerta ao admin para padrões suspeitos: muitos cartões recusados de um usuário, muitas assinaturas novas de contas recém-criadas para o mesmo criador, taxa de chargeback alta por criador.

### 10.5. Dinheiro no banco
- Sempre centavos inteiros (`Int`/`BigInt`) + campo de moeda. NUNCA `Float`.
- Utilitário único de dinheiro em `shared/` (soma, percentual, arredondamento, formatação), com 100% de cobertura de testes.
- Arredondamento conforme D32.
- **Ledger de partidas dobradas:** toda movimentação gera lançamentos que somam zero. Contas mínimas: `provider_clearing`, `platform_revenue`, `provider_fees`, `creator_pending:{id}`, `creator_available:{id}`, `creator_paid_out:{id}`, `refunds`, `chargebacks`.
- Lançamentos imutáveis; correções por estorno.
- Saldos derivados do ledger (saldo materializado atualizado na mesma transação, se necessário).
- Toda operação financeira em transação de banco com isolamento adequado.
- Teste de invariante: a soma de todos os lançamentos é sempre zero.

### 10.6. Cálculo por transação
Registrar de forma imutável: valor bruto, taxa do provedor (valor real informado pelo provedor), comissão (percentual vigente gravado junto), líquido do criador. Comissão conforme D30 (global e por criador, com histórico), NUNCA fixa no código. Taxa conforme D31.

### 10.7. Saldos e repasses
- Saldo: `PENDING` → `AVAILABLE` (após prazo D33, por job) → `PAID_OUT`.
- Repasse: mínimo D34; exige KYC aprovado, 2FA ativo, chave Pix validada em nome do titular (D35); uma solicitação aberta por vez.
- Estados: `REQUESTED`, `APPROVED`, `PROCESSING`, `PAID`, `FAILED`, `REJECTED`.
- Alteração de dados de recebimento bloqueia repasses por 48 h (configurável) e envia alerta por e-mail.
- Até aprovação explícita, repasses são SIMULADOS e identificados como tal.
- Saldo negativo conforme D38.

### 10.8. Webhooks e idempotência
- Assinatura validada conforme a documentação do provedor; inválidos rejeitados e registrados.
- `WebhookEvent` com unicidade em `(provider, eventId)`; duplicado é ignorado com resposta de sucesso.
- Endpoint responde rápido e enfileira.
- Eventos fora de ordem tratados (comparar estado e data do evento; nunca regredir estado com evento antigo).
- Chave de idempotência em toda criação (nossa API e chamadas ao provedor).
- Pagamento duplicado para o mesmo período: detectar e gerar reembolso automático ou alerta, conforme configuração.

### 10.9. Conciliação
Job diário compara ledger × relatório do provedor; divergências viram itens na fila do admin. Reembolsos e chargebacks geram estornos, ajustam saldo e revogam acesso (§9.2).

### 10.10. Fiscal (D40)
Modelo preparado: tipo de pessoa (PF/PJ), CPF/CNPJ validado, regime informado. NENHUM cálculo tributário ou emissão de nota até definição do contador.

### 10.11. Validações brasileiras
Utilitários testados para: CPF e CNPJ (dígitos verificadores), chave Pix (CPF, CNPJ, e-mail, telefone, aleatória), telefone brasileiro (E.164). Documentos armazenados criptografados e exibidos mascarados (ex.: `***.456.789-**`).

---

## 11. NOTIFICAÇÕES

Canais no MVP: e-mail + central dentro do app (D20). Cada evento tem preferência própria, exceto os obrigatórios (segurança e cobrança).

| Evento | Destinatário | Canais | Obrigatório |
|---|---|---|---|
| Confirmação de e-mail, recuperação de senha | Usuário | E-mail | Sim |
| Novo login em dispositivo desconhecido, troca de senha/e-mail | Usuário | E-mail | Sim |
| Assinatura ativada | Assinante e criador | E-mail + app | Sim (assinante) |
| Cobrança de renovação gerada (Pix) / próxima cobrança | Assinante | E-mail + app | Sim |
| Falha de pagamento / `PAST_DUE` | Assinante | E-mail + app | Sim |
| Assinatura cancelada / expirada | Assinante e criador | E-mail + app | Não |
| Novo post de criador assinado | Assinante | App (e-mail em resumo diário opcional) | Não |
| Saldo liberado, repasse aprovado/pago/falhou | Criador | E-mail + app | Sim |
| Alteração de dados de recebimento | Criador | E-mail | Sim |
| Resultado de KYC | Criador | E-mail + app | Sim |
| Conteúdo removido, advertência, suspensão | Afetado | E-mail + app | Sim |
| Resposta a denúncia | Denunciante | App | Não |

- E-mails em templates próprios, responsivos, com versão texto, sem dados sensíveis.
- E-mails de marketing: fora do MVP; se existirem, exigem consentimento separado e link de descadastro.
- Configuração de SPF, DKIM e DMARC do domínio documentada para a Fase 6.

---

## 12. ANALYTICS E MÉTRICAS

Definições únicas, implementadas em um só lugar e testadas. Valores sempre excluem `isTest = true`.

| Métrica | Definição |
|---|---|
| Assinantes ativos | Assinaturas com acesso válido no instante da consulta |
| Novas assinaturas (período) | Assinaturas que entraram em `ACTIVE` pela primeira vez no período |
| Cancelamentos (período) | Assinaturas que passaram a `CANCELED_AT_PERIOD_END` no período |
| Churn mensal | Assinaturas que expiraram no mês ÷ assinantes ativos no início do mês |
| MRR | Soma do valor mensal normalizado das assinaturas com acesso válido |
| Receita bruta / líquida (período) | Soma dos lançamentos do ledger no período (por data de confirmação) |
| ARPU | Receita bruta do mês ÷ assinantes pagantes no mês |
| Conversão do perfil | Assinaturas iniciadas ÷ visualizações únicas do perfil no período |
| GMV da plataforma | Soma do valor bruto confirmado no período |
| Receita da plataforma | Soma das comissões no período, menos estornos |

- Visualizações de perfil e de post registradas de forma agregada e sem dados pessoais desnecessários.
- Painel do criador vê apenas as próprias métricas; admin vê globais e por criador.
- Ferramenta de analytics de produto (terceiros): fora do MVP; se entrar, exige consentimento (§14).

---

## 13. SEGURANÇA

- SQL Injection: apenas Prisma/queries parametrizadas; `$queryRawUnsafe` proibido.
- XSS: escape do React; HTML de posts sanitizado; `dangerouslySetInnerHTML` só com conteúdo sanitizado.
- Cabeçalhos: CSP restritiva, HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `frame-ancestors 'none'`, `Permissions-Policy`.
- CSRF; CORS restrito às origens da aplicação.
- Rate limiting por IP e usuário em todos os endpoints, mais rígido em autenticação, upload, checkout e denúncia.
- Uploads: validação real de tipo, nomes gerados pelo servidor, servidos de domínio separado da aplicação.
- Criptografia em repouso, no nível da aplicação, para: documentos de KYC, CPF/CNPJ, dados de recebimento, segredos de 2FA. Chave fora do banco, com rotação documentada.
- Segredos só em variáveis de ambiente; `.env` no `.gitignore`; `.env.example` sem valores reais; varredura de segredos e auditoria de dependências no CI.
- Logs e Sentry sem dados pessoais (e-mail, CPF, tokens, cookies, payloads de pagamento).
- Auditoria (`AuditLog`, somente inserção): logins e falhas, mudanças de permissão, ações administrativas, moderação, comissão e configurações, decisões de KYC, repasses, dados de recebimento, exportação e exclusão de dados. Campos: ator, ação, recurso, antes/depois (sem dados sensíveis), IP, user agent, data.
- `SECURITY.md` com modelo de ameaças resumido (STRIDE por área: autenticação, mídia, pagamentos, admin) e canal para reporte de vulnerabilidades.
- Plano de resposta a incidentes (Fase 5), incluindo comunicação de incidente de dados pessoais conforme a LGPD.

---

## 14. PRIVACIDADE E LGPD

- Mapeamento de dados pessoais em `PRIVACY.md`: dado, finalidade, base legal, onde fica, quem acessa, retenção.
- Minimização: coletar só o necessário.
- Consentimento e aceite de termos registrados com versão e data (`ConsentRecord`).
- Banner de cookies apenas se houver cookies não essenciais; cookies essenciais documentados.
- Direitos do titular pelo painel: acesso e exportação (JSON + leitura humana, gerado por job e entregue por link temporário), correção, exclusão.
- Exclusão: dados pessoais anonimizados; registros financeiros e fiscais mantidos pelo prazo legal (D72). Conteúdo do criador excluído; evidências de violação grave preservadas com acesso restrito (§15).
- Assinantes visíveis ao criador apenas pelo nome de exibição.
- Encarregado de dados (D71) exibido na Política de Privacidade.

---

## 15. PROTEÇÃO DE MENORES, MODERAÇÃO E DENÚNCIAS

### 15.1. Menores (inegociável)
- Plataforma exclusiva para maiores de 18 anos.
- A Lei 15.211/2025 (ECA Digital), em vigor desde 17/03/2026 e fiscalizada pela ANPD, exige verificação de idade confiável (autodeclaração não basta para conteúdo inadequado a menores). Método definido com jurídico (D73); interface `AgeVerificationProvider` pronta desde já.
- Criadores: verificação de identidade e idade (documento + prova de vida) via `KycProvider` antes de publicar conteúdo exclusivo ou receber repasse. Nome do titular da verificação deve coincidir com o titular da chave Pix.
- Toda pessoa identificável no conteúdo deve ser maior e ter autorizado o uso da imagem. Entidade `ParticipantConsent` modelada desde já; fluxo completo obrigatório antes de qualquer abertura a conteúdo sensível.
- Varredura de CSAM por hash na pipeline de mídia (D67).
- Resposta a suspeita: bloqueio imediato do conteúdo (`QUARANTINED`), preservação com acesso restrito, suspensão da conta, retenção de repasses, escalonamento para comunicação às autoridades competentes conforme orientação jurídica. NUNCA excluir definitivamente esse tipo de evidência.

### 15.2. Moderação
- Fila com prioridade: menores e exploração sexual (crítica) > violência e ameaça > fraude e golpe > direitos autorais > spam e outros.
- Ações: ocultar, remover, advertir, suspender (temporária), banir. Toda ação com motivo, responsável e notificação ao afetado (exceto quando prejudicar investigação).
- Sistema de advertências acumuladas com limites configuráveis.
- Contestação de remoção pelo criador, revisada por outro moderador.
- Moderação preventiva PODE ser ativada por criador (posts entram em revisão antes de publicar) — útil para contas novas ou com histórico.

### 15.3. Denúncias
- Qualquer usuário (inclusive visitante, com limite) denuncia perfil ou post, com categoria e descrição.
- Confirmação de recebimento e número de protocolo.
- Fluxo de notificação de violação de direitos autorais, com contranotificação.
- Política de Conteúdo do MVP aceita pelo criador antes da primeira publicação.

---

## 16. BANCO DE DADOS

### 16.1. Entidades
`User`, `Session`, `EmailVerificationToken`, `PasswordResetToken`, `TwoFactorSecret`, `RecoveryCode`, `ConsentRecord`, `CreatorProfile`, `CreatorApplication`, `CreatorInvite`, `KycVerification`, `ParticipantConsent`, `PayoutAccount`, `Category`, `CreatorCategory`, `SubscriptionPlan`, `PlanPrice`, `Subscription`, `SubscriptionEvent`, `Post`, `PostMedia`, `MediaAsset`, `Favorite`, `ProfileView` (agregado), `Payment` (com `type`: `SUBSCRIPTION | TIP | PPV`), `Refund`, `Chargeback`, `WebhookEvent`, `IdempotencyKey`, `LedgerAccount`, `LedgerEntry`, `LedgerTransaction`, `CreatorBalance`, `Payout`, `CommissionRule`, `Notification`, `NotificationPreference`, `Report`, `ModerationAction`, `Strike`, `Appeal`, `ReconciliationIssue`, `OutboxEvent`, `PlatformSetting`, `FeatureFlag`, `AuditLog`.
Diagrama ER (Mermaid) em `DATABASE.md`.

### 16.2. Regras
- FKs com `onDelete` explícito e justificado.
- Índices para consultas frequentes, ex.: `Subscription(userId, creatorId, status)`, `Subscription(status, currentPeriodEnd)`, `Post(creatorId, status, publishedAt)`, `LedgerEntry(accountId, createdAt)`, `Notification(userId, readAt, createdAt)`.
- Unicidade de regras de negócio: assinatura com acesso por usuário/criador (índice parcial), `WebhookEvent(provider, eventId)`, `CreatorProfile(handle)` case-insensitive, `User(email)` case-insensitive, um `Payout` aberto por criador (índice parcial).
- `CHECK` constraints onde fizer sentido (valores ≥ 0, percentuais entre 0 e 100).
- `createdAt`/`updatedAt` em todas as tabelas.
- Exclusão lógica para contas e conteúdo; NUNCA para lançamentos financeiros.
- Enums do Prisma para estados.
- Migrations geradas, revisadas, versionadas, nunca editadas depois de aplicadas; mudanças destrutivas em etapas (expandir → migrar dados → contrair).
- Seeds:
  - `seed:base`: categorias, configurações, comissão inicial, feature flags.
  - `seed:demo`: dados fictícios marcados como demonstração, NUNCA em produção. Inclui uma conta de cada papel (`user@demo.local`, `creator@demo.local`, `admin@demo.local`, `superadmin@demo.local`), 10 criadores com planos e posts, assinaturas em todos os estados e transações sandbox. Senhas de demonstração definidas no `.env` local, nunca no código.

---

## 17. PROCESSAMENTO ASSÍNCRONO

- Jobs: e-mails, notificações, processamento e varredura de mídia, webhooks, outbox, liberação de saldo, renovações, expirações, cobranças Pix de renovação, publicação agendada, conciliação, exportação de dados, limpeza de uploads abandonados e tokens expirados.
- Todo job idempotente, com retentativas e espera progressiva; após o limite vai para fila de falhas visível no admin.
- Jobs agendados com proteção contra execução duplicada simultânea.
- Cache só com necessidade medida; nunca cachear resposta dependente de permissão sem o usuário na chave.
- `/health` (vivo) e `/ready` (banco e fila acessíveis) na API.

---

## 18. AMBIENTES, OBSERVABILIDADE E OPERAÇÃO

- Ambientes: `local`, `staging`, `production`, totalmente separados (banco, buckets, credenciais, provedor em sandbox no staging).
- Deploy automatizado a partir do GitHub; migrations aplicadas no deploy de forma controlada; rollback documentado.
- Logs estruturados com `requestId` propagado do frontend ao backend e aos jobs.
- Sentry com releases e source maps (sem expor source maps publicamente).
- Alertas (para e-mail ou canal do fundador): taxa de erro 5xx acima do normal, API fora do ar, falhas de webhook, fila de jobs com falha crescendo, divergência na conciliação, repasse com falha, pico de chargebacks, pico de denúncias críticas.
- Backups automáticos do PostgreSQL, retenção definida, restauração testada e documentada (meta: perda máxima de 24 h no MVP, restauração em até 4 h).
- Runbooks em `docs/runbooks/`: webhook parado, provedor fora do ar, restaurar backup, conteúdo ilegal detectado, vazamento de credencial.

---

## 19. QUALIDADE E TESTES

### 19.1. Estratégia
- **Unidade (Vitest):** regras de negócio, utilitário de dinheiro (100%), comissão e arredondamento (100%), máquinas de estado (todas as transições), policies, validadores brasileiros.
- **Integração (Vitest + PostgreSQL real (local via `pnpm services:start`; no CI, container de serviço)):** repositórios, transações financeiras, invariante do ledger, webhooks (válido, inválido, duplicado, fora de ordem), idempotência, concorrência (duas solicitações de repasse simultâneas), IDOR.
- **E2E (Playwright):** fluxo do MVP (§22), autenticação, cancelamento, conteúdo exclusivo inacessível por URL direta, acessibilidade (axe), em viewport desktop e mobile.
- **Carga (Fase 5):** login, feed, página do criador, endpoint de webhook.
- Mocks só para serviços externos, nunca para regra de negócio.
- Metas de cobertura: 80% geral na API; 100% em `ledger`, `payments`, `subscriptions` (lógica de estado) e utilitário de dinheiro.

### 19.2. CI
Em todo push/PR: install, lint, typecheck, testes de unidade e integração, build, auditoria de dependências, varredura de segredos, verificação de migrations pendentes. E2E na branch principal e em PRs que tocam fluxos críticos.

### 19.3. Definição de pronto (toda tarefa)
- [ ] Funciona de ponta a ponta (UI → API → banco) sem dados fictícios disfarçados.
- [ ] Validação no frontend e no backend.
- [ ] Autorização no backend, com teste de acesso indevido.
- [ ] Estados de carregamento, vazio e erro.
- [ ] Responsivo (mobile e desktop) e acessível por teclado.
- [ ] Testes escritos e passando; lint e tipos limpos.
- [ ] Nenhum botão sem ação, link quebrado ou `TODO` crítico escondido.
- [ ] Documentação afetada atualizada.
- [ ] Executado e verificado de verdade, com o comando e o resultado registrados.

---

## 20. DOCUMENTAÇÃO

`README.md` (rodar localmente em poucos comandos), `CLAUDE.md`, `ARCHITECTURE.md`, `DATABASE.md`, `API.md` (OpenAPI), `SECURITY.md`, `PRIVACY.md`, `PAYMENTS.md` (fluxo do dinheiro, ledger, estados, conciliação, sandbox), `MODERATION.md` (políticas e fluxos), `DEVELOPMENT.md` (convenções, git, como criar um módulo), `CHANGELOG.md`, `docs/adr/`, `docs/runbooks/`.

---

## 21. FASES E CRITÉRIOS DE SAÍDA

Não avance de fase sem cumprir os critérios de saída e sem aprovação do fundador.

**Fase 1A — Infraestrutura e autenticação**
Monorepo, serviços locais (ADR 0004), configuração validada, API base (erros, logger, healthcheck, rate limit), Prisma com schema inicial (usuários, sessões, tokens, consentimento, auditoria, configurações), autenticação completa (§6), Next.js com telas de autenticação simples (sem design final), CI, `CLAUDE.md`, documentação inicial.
Saída: projeto sobe do zero com `pnpm install && pnpm services:start && pnpm db:migrate && pnpm db:seed && pnpm dev`; autenticação coberta por testes de unidade, integração e E2E; CI verde.

**Fase 1B — Design system**
Duas direções visuais → escolha do fundador (D03) → tokens, componentes de §5.3 com todos os estados, página de catálogo de componentes, telas de autenticação refeitas com o design system, layouts base dos quatro ambientes.
Saída: catálogo navegável em desktop e mobile; verificação de acessibilidade sem violações graves.

**Fase 2 — Núcleo da plataforma**
Candidatura/convite de criadores, perfil, categorias, descoberta e busca, SEO, posts, upload para R2, processamento de imagem, controle de acesso ao conteúdo, favoritos, notificações dentro do app e por e-mail (eventos já disponíveis), denúncia básica, KYC em sandbox.
Saída: criador publica post público e exclusivo; exclusivo inacessível sem permissão, inclusive por URL direta (testado).

**Fase 3 — Monetização**
Comparativo de provedores → decisão (D39). `PaymentProvider` + sandbox + adaptador real em teste, planos, checkout Pix e cartão, máquina de estados, webhooks, ledger, comissão, saldos, repasses simulados, conciliação, antifraude básico, métricas do criador.
Saída: itens 5 a 10 e 12 da §22 passando em testes automatizados; invariante do ledger verde.

**Fase 4 — Administração e moderação**
Painel admin completo (§4.4), permissões granulares, fila de KYC e candidaturas, moderação e advertências, contestação, gestão financeira, métricas globais, fila de jobs com falha.
Saída: item 11 da §22; nenhuma ação admin sem auditoria (testado).

**Fase 5 — Endurecimento**
Revisão item a item de §13 a §15, testes de carga, acessibilidade, desempenho (orçamento de §5.4), alertas, backups com restauração testada, runbooks, plano de resposta a incidentes.
Saída: relatório de segurança sem achados críticos ou altos abertos.

**Fase 6 — Lançamento controlado**
Decisões abertas de §5 e §6 de `DECISIONS.md` resolvidas, staging e produção, domínio e e-mail (SPF/DKIM/DMARC), provedores reais configurados, textos legais finais, testes operacionais, lançamento para grupo convidado. `PAYMENTS_MODE=live` somente com aprovação explícita.

---

## 22. CRITÉRIO DE CONCLUSÃO DO MVP

Fluxo de ponta a ponta em ambiente de teste, coberto por E2E automatizado:

1. Usuário cria conta e verifica o e-mail.
2. Criador é aprovado/convidado, configura perfil e conclui KYC (sandbox, identificado).
3. Criador cria um plano e publica um post público e um exclusivo.
4. Visitante vê o público e vê o exclusivo como bloqueado; acesso direto à mídia exclusiva é negado.
5. Assinante paga em ambiente de teste, por Pix e por cartão.
6. Assinatura só fica `ACTIVE` após webhook validado.
7. Conteúdo exclusivo é liberado.
8. Ledger registra bruto, taxa, comissão e líquido corretos, e a soma dos lançamentos é zero.
9. Criador vê o ganho como pendente e, após o prazo, disponível; solicita repasse simulado.
10. Assinante cancela; o acesso continua até o fim do período e depois é revogado.
11. Admin vê pagamento, assinatura, repasse e auditoria, e modera o post.
12. Webhook duplicado não gera cobrança, ativação ou lançamento em dobro.

---

## 23. PÓS-MVP (FASE 7)

Somente após o MVP estável e com aprovação: gorjetas, posts pagos avulsos, mensagens diretas (com moderação e denúncia próprias), cupons e teste grátis, planos trimestrais/anuais e troca de plano, notificações push e PWA, streaming de vídeo (HLS) e marca d'água, login social, programa de indicação, boleto, analytics de produto com consentimento.
O modelo de dados já previsto (§16) deve permitir esses itens sem reescrita.
