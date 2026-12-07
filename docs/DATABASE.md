# Banco de dados

PostgreSQL 17 com Prisma 7. O schema fica em [`packages/db/prisma/schema.prisma`](../packages/db/prisma/schema.prisma) e as migrations em `packages/db/prisma/migrations/`.

## Convenções

- **Chaves:** UUIDv7 gerado pela aplicação (`@default(uuid(7))`), que mantém a ordem de criação.
- **Datas:** sempre `timestamptz(3)`, em UTC. Toda tabela tem `createdAt` e `updatedAt`.
- **Segredos e tokens:** nunca em texto. Tokens de link e códigos de recuperação ficam como hash SHA-256. O segredo de 2FA fica cifrado (AES-256-GCM), com a versão da chave (`keyVersion`) para permitir rotação.
- **Exclusão:** contas usam exclusão lógica (`deletedAt`). Dados ligados a consentimento e auditoria usam `onDelete: Restrict`: não somem junto com o usuário.
- **Auditoria imutável:** um gatilho no banco recusa `UPDATE`, `DELETE` e `TRUNCATE` em `AuditLog`.
- **Dinheiro (a partir da Fase 3):** centavos inteiros (`Int`/`BigInt`), nunca `Float`, em ledger de partidas dobradas.
- **Dados de demonstração:** `User.isDemo = true`, criados só pelo `pnpm db:seed:demo` (4 contas, uma por papel, e 10 criadores fictícios com posts, marcados com "(demo)" no nome).

## Contas e autenticação (Fase 1A)

```mermaid
erDiagram
  User ||--o{ Session : "tem"
  User ||--o{ EmailVerificationToken : "recebe"
  User ||--o{ PasswordResetToken : "recebe"
  User ||--o{ EmailChangeToken : "pede"
  User ||--o| TwoFactorSecret : "configura"
  User ||--o{ RecoveryCode : "guarda"
  User ||--o{ ConsentRecord : "aceita"
  User |o--o{ AuditLog : "executa (ator)"

  User {
    uuid id PK
    string email UK
    string passwordHash "argon2id"
    string displayName
    date birthDate
    timestamptz emailVerifiedAt
    Role role "USER, CREATOR, ADMIN, SUPER_ADMIN"
    UserStatus status "ACTIVE, SUSPENDED, BANNED"
    timestamptz passwordChangedAt
    boolean isDemo
    timestamptz deletedAt
  }
  Session {
    uuid id PK
    string tokenHash UK
    string previousTokenHash UK "aceito por 2 min após a rotação"
    uuid userId FK
    timestamptz expiresAt
    timestamptz lastSeenAt
    timestamptz tokenRotatedAt
    timestamptz revokedAt
    string revokedReason
    string ipAddress
    string userAgent
  }
  EmailVerificationToken {
    uuid id PK
    string tokenHash UK
    uuid userId FK
    timestamptz expiresAt
    timestamptz usedAt
  }
  PasswordResetToken {
    uuid id PK
    string tokenHash UK
    uuid userId FK
    timestamptz expiresAt
    timestamptz usedAt
  }
  EmailChangeToken {
    uuid id PK
    string tokenHash UK
    uuid userId FK
    string newEmail
    timestamptz expiresAt
    timestamptz usedAt
  }
  TwoFactorSecret {
    uuid id PK
    uuid userId FK,UK
    string secretEncrypted "AES-256-GCM"
    int keyVersion
    timestamptz confirmedAt
    int lastUsedTimeStep "impede reuso do código"
  }
  RecoveryCode {
    uuid id PK
    uuid userId FK
    string codeHash
    timestamptz usedAt
  }
  ConsentRecord {
    uuid id PK
    uuid userId FK
    ConsentKind kind "TERMS_OF_USE, PRIVACY_POLICY, AGE_DECLARATION_18, CONTENT_POLICY"
    string version
    timestamptz acceptedAt
    string ipAddress
    string userAgent
  }
  AuditLog {
    uuid id PK
    ActorType actorType "USER, ADMIN, SYSTEM"
    uuid actorUserId FK
    string action
    string resourceType
    string resourceId
    json before
    json after
    string ipAddress
    string userAgent
    string requestId
  }
```

Tabelas sem relação com `User`:

| Tabela            | Para quê                                                                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `AuthThrottle`    | Contadores do bloqueio progressivo (ADR 0011). A chave é um HMAC: nunca guarda e-mail ou IP em texto. Única por `(scope, key)`.            |
| `PlatformSetting` | Configurações da plataforma (chave → JSON), como as versões dos documentos legais. Parâmetros financeiros vão morar aqui, nunca no código. |
| `FeatureFlag`     | Liga e desliga funcionalidades. O seed base cria `adult_content`, `creator_open_signup` e `pix_automatic`, todas desligadas.               |

A fila de jobs do pg-boss fica no schema `pgboss`, criado e mantido pela própria biblioteca.

## Núcleo da plataforma (Fase 2)

```mermaid
erDiagram
  User ||--o{ CreatorApplication : "candidata-se"
  User ||--o{ CreatorInvite : "cria ou usa"
  User ||--o| CreatorProfile : "é criador"
  User ||--o{ MediaAsset : "envia"
  User ||--o{ Favorite : "favorita"
  User ||--o{ Notification : "recebe"
  User |o--o{ Report : "denuncia (vazio se visitante)"
  CreatorProfile ||--o{ CreatorCategory : "está em"
  Category ||--o{ CreatorCategory : "agrupa"
  CreatorProfile ||--o{ KycVerification : "verifica identidade"
  CreatorProfile ||--o{ Post : "publica"
  CreatorProfile ||--o{ ParticipantConsent : "registra"
  CreatorProfile |o--o| MediaAsset : "avatar e capa"
  Post ||--o{ PostMedia : "contém"
  MediaAsset ||--o| PostMedia : "usada em"
  MediaAsset |o--o| PostMedia : "capa de vídeo"
  Post |o--o| MediaAsset : "imagem de prévia"
  CreatorProfile ||--o{ Favorite : "é favoritado"
  CreatorProfile ||--o{ Report : "é denunciado"
  Post |o--o{ Report : "é denunciado"

  CreatorApplication {
    uuid id PK
    uuid userId FK
    string desiredHandle
    string pitch
    json links
    string[] categorySlugs
    CreatorApplicationStatus status "PENDING, APPROVED, REJECTED, WITHDRAWN"
    uuid reviewedById FK
    string decisionReason
  }
  CreatorInvite {
    uuid id PK
    string tokenHash UK
    string email
    uuid createdById FK
    timestamptz expiresAt
    uuid usedById FK
    timestamptz revokedAt
  }
  CreatorProfile {
    uuid id PK
    uuid userId FK,UK
    string handle UK "minúsculo (CHECK)"
    string publicName
    string bio
    json links
    boolean showSubscriberCount
    CreatorStatus status "ONBOARDING, ACTIVE, SUSPENDED, CLOSED"
    timestamptz kycApprovedAt
    uuid avatarId FK,UK
    uuid coverId FK,UK
  }
  Category {
    uuid id PK
    string slug UK
    string name
    int sortOrder
    boolean active
  }
  CreatorCategory {
    uuid creatorId PK,FK
    uuid categoryId PK,FK
  }
  KycVerification {
    uuid id PK
    uuid creatorId FK "uma PENDING por criador (índice parcial)"
    string provider
    string providerReference "único por provedor"
    KycStatus status "PENDING, APPROVED, REJECTED"
    string rejectionReason
    timestamptz decidedAt
  }
  MediaAsset {
    uuid id PK
    uuid ownerId FK
    MediaKind kind "IMAGE, VIDEO"
    MediaPurpose purpose "AVATAR, COVER, POST, POST_PREVIEW"
    MediaStatus status "PENDING_UPLOAD, PROCESSING, READY, REJECTED, QUARANTINED, DELETED"
    StorageBucket bucket "PUBLIC, PRIVATE"
    string storageKey UK "sem id de usuário"
    json variants
    string sha256
  }
  Post {
    uuid id PK
    uuid creatorId FK
    PostStatus status "DRAFT, SCHEDULED, PUBLISHED, ARCHIVED, REMOVED_BY_MODERATION"
    PostVisibility visibility "PUBLIC, ALL_SUBSCRIBERS"
    PostRating rating "GENERAL, SENSITIVE"
    string title
    string bodySource
    string bodyHtml "sanitizado"
    string previewTitle
    string previewText
    uuid previewImageId FK,UK
    timestamptz scheduledAt
    timestamptz publishedAt
    timestamptz deletedAt
  }
  PostMedia {
    uuid postId PK,FK
    uuid mediaId PK,FK,UK
    int position
    uuid posterId FK,UK "capa do vídeo (D64)"
  }
  ParticipantConsent {
    uuid id PK
    uuid creatorId FK
    string participantName
    timestamptz adultDeclaredAt
    string documentReference
    timestamptz revokedAt
  }
  Favorite {
    uuid userId PK,FK
    uuid creatorId PK,FK
  }
  Notification {
    uuid id PK
    uuid userId FK
    NotificationType type
    string title
    string body
    string link "só caminho interno (CHECK)"
    timestamptz readAt
  }
  Report {
    uuid id PK
    string protocol UK "DEN-AAAA-NNNNNNNN"
    uuid reporterUserId FK
    ReportTargetType targetType "PROFILE, POST"
    uuid creatorId FK
    uuid postId FK
    ReportCategory category
    int priority "1 = crítica"
    string description
    ReportStatus status "OPEN, IN_REVIEW, RESOLVED, DISMISSED"
    timestamptz resolvedAt
  }
```

Regras importantes desta parte:

- **Busca de criadores** (ADR 0019): extensões `unaccent` e `pg_trgm`, funções `pc_unaccent` e `pc_creator_search_document` e índices GIN de expressão. Esses índices só existem na migration `20261206120000_creator_search`, porque o Prisma não os representa; o de trigramas do @handle está no schema.
- **Mídia:** arquivos de post ficam no bucket privado e saem só por URL assinada curta. Mídia em quarentena nunca é apagada (§15.1). Detalhes no ADR 0016.
- **Posts:** exclusão lógica; post removido pela moderação fica preservado. Acesso decidido no servidor (ADR 0017).
- **Denúncias e consentimentos** usam `Restrict`: não somem junto com o usuário, o perfil ou o post.
- **CHECKs escritos à mão** (no fim de cada migration): tamanhos de texto, datas de agendamento e publicação coerentes com a situação, decisão da verificação de identidade, link interno das notificações, formato do protocolo e alvo da denúncia.

## Monetização (Fase 3)

```mermaid
erDiagram
  CreatorProfile ||--o{ Plan : "oferece"
  Plan ||--|{ PlanPrice : "histórico de preços"
  Plan {
    uuid id PK
    uuid creatorId FK "Restrict"
    string name "1 a 60"
    string description "1 a 500 ou nulo"
    string[] benefits "até 20, cada um 1 a 120"
    PlanStatus status "ACTIVE, INACTIVE"
    int position ">= 0"
  }
  PlanPrice {
    uuid id PK
    uuid planId FK "Restrict"
    int amountCents "> 0"
    string currency "só BRL"
    BillingInterval interval "MONTHLY"
    timestamptz createdAt
  }
```

Regras importantes desta parte:

- **Plano nunca é apagado:** só desativado. Trigger `plan_no_delete` e `plan_no_truncate`.
- **Preço é imutável:** mudar o preço cria um novo `PlanPrice`; o vigente é o mais recente. Quem já assina continua no preço contratado (a assinatura vai apontar para o `PlanPrice`, não para o plano). Triggers `plan_price_immutable` e `plan_price_no_truncate`, com a função `pc_block_mutation`.
- **Dinheiro em centavos inteiros** (`Int`), nunca `Float`. Faixa de preço (D37) e limite de planos ativos vêm de `PlatformSetting` (`finance.parameters` e `plan.limits`), não do código.
- **CHECKs escritos à mão** na migration `20261206200000_plans` (tamanhos, benefícios pela função `pc_plan_benefits_ok`, valor positivo, moeda).

```mermaid
erDiagram
  CreatorProfile ||--o{ CommissionRule : "exceções"
  CommissionRule ||--o{ RevenueSplit : "usada em"
  LedgerTransaction ||--|{ LedgerEntry : "lançamentos"
  LedgerAccount ||--o{ LedgerEntry : "movimenta"
  LedgerTransaction ||--o| RevenueSplit : "divisão"
  LedgerTransaction ||--o| LedgerTransaction : "estorna"
  CommissionRule {
    uuid id PK
    CommissionScope scope "GLOBAL, CREATOR"
    uuid creatorId FK "só em CREATOR"
    int basisPoints "0 a 10000; nulo = volta à global"
    timestamptz effectiveFrom
    string reason
  }
  LedgerAccount {
    uuid id PK
    string code UK "tipo ou tipo:criador"
    LedgerAccountType type
    uuid creatorId FK
  }
  LedgerTransaction {
    uuid id PK
    LedgerTransactionKind kind "PAYMENT_CAPTURED, REVERSAL"
    string idempotencyKey UK
    uuid reversesId FK,UK
    timestamptz occurredAt
  }
  LedgerEntry {
    uuid id PK
    uuid transactionId FK
    uuid accountId FK
    int amountCents "débito +, crédito −, nunca 0"
  }
  RevenueSplit {
    uuid transactionId PK,FK
    uuid creatorId FK
    int grossCents
    int providerFeeCents
    int commissionBasisPoints
    int commissionCents
    int creatorNetCents
  }
```

- **Ledger imutável** (ADR 0021): UPDATE, DELETE e TRUNCATE bloqueados em comissão, contas, transações, lançamentos e divisões.
- **Partida dobrada conferida pelo banco** no COMMIT (gatilhos adiados `ledger_transaction_balanced` e `ledger_entry_balanced`, função `pc_ledger_check_transaction`): ao menos dois lançamentos, soma zero, pagamento sempre com divisão. `pc_ledger_same_xact` impede lançamento novo em transação já gravada.
- **Divisão conferida por CHECK:** bruto = taxa + comissão + líquido, comissão arredondada para baixo (D32).

```mermaid
erDiagram
  User ||--o{ Payment : "paga"
  CreatorProfile ||--o{ Payment : "recebe"
  Payment |o--o| LedgerTransaction : "confirmação"
  User ||--o{ IdempotencyKey : "chaves"
  Payment {
    uuid id PK
    PaymentMethod method "PIX, CARD"
    PaymentStatus status "PENDING, CONFIRMED, FAILED, EXPIRED, CANCELED"
    int amountCents
    bool isTest
    string provider
    string providerChargeId "único por provedor"
    int providerFeeCents "taxa real"
    timestamptz lastEventAt "não regride"
    bool lateConfirmation
    string idempotencyKey UK
  }
  WebhookEvent {
    uuid id PK
    string provider
    string eventId "único por provedor; nulo se recusado"
    WebhookEventStatus status "RECEIVED, PROCESSED, IGNORED, REJECTED"
    json payload "não muda"
  }
  IdempotencyKey {
    uuid id PK
    uuid userId FK
    string scope "método e rota"
    string key
    string requestHash "SHA-256"
    int responseStatus
    json responseBody
  }
  SandboxCharge {
    string id PK "sbx_ch_..."
    int amountCents
    int feeCents "taxa fictícia"
    SandboxChargeStatus status
  }
```

- **Cobrança confirmada** só com data, taxa e lançamentos no ledger (CHECK). Cobrança e aviso nunca são apagados; o conteúdo do aviso não muda (`pc_webhook_event_guard`).
- **`SandboxCharge`** é o lado do provedor no simulador, nunca cobrança real.

### Assinaturas

```mermaid
erDiagram
  User ||--o{ Subscription : "assina"
  CreatorProfile ||--o{ Subscription : "recebe"
  Plan ||--o{ Subscription : "plano"
  PlanPrice ||--o{ Subscription : "preço contratado"
  Subscription ||--o{ SubscriptionEvent : "histórico"
  Subscription ||--o{ Payment : "cobranças"
  Subscription ||--o{ SubscriptionNotice : "avisos"
  Post ||--o{ PostPlan : "liberado para"
  Plan ||--o{ PostPlan : "libera"
  Subscription {
    uuid id PK
    SubscriptionStatus status "7 estados (§9.2)"
    int amountCents "preço contratado"
    PaymentMethod method "PIX, CARD"
    bool isTest
    timestamptz currentPeriodStart
    timestamptz currentPeriodEnd
    timestamptz activatedAt
    timestamptz canceledAt
    timestamptz endedAt
    string providerPaymentToken "só cartão"
  }
  SubscriptionNotice {
    uuid id PK
    SubscriptionNoticeKind kind
    uuid paymentId "nulo se não há cobrança"
    timestamptz emailSentAt "outbox"
  }
  SubscriptionEvent {
    uuid id PK
    SubscriptionStatus fromStatus "nulo na criação"
    SubscriptionStatus toStatus
    string reason
    SubscriptionEventSource source "PAYMENT, USER, SYSTEM, ADMIN"
    string sourceId
    timestamptz occurredAt
  }
  PostPlan {
    uuid postId PK
    uuid planId PK
  }
```

- **Uma assinatura em aberto** por usuário e criador (índice único parcial `Subscription_one_open_per_creator`).
- **Período e estado coerentes** (CHECK): com acesso, há período e data de ativação; aguardando pagamento, não há período; terminada tem `endedAt`.
- **`pc_subscription_guard`**: plano do criador, preço do plano, ninguém assina a si mesmo; depois de criada, dono, criador, plano, preço e valor não mudam.
- **`pc_payment_subscription_guard`**: cobrança da assinatura com o mesmo pagador e criador; não troca de assinatura.
- **`pc_post_plan_guard`**: post só liga a plano do próprio criador. Visibilidade `PLANS` ganhou valor no enum `PostVisibility`.
- Assinatura e histórico nunca são apagados; o histórico também não muda.
- **Renovação:** `Payment.periodStart` diz qual período a cobrança paga (só em cobrança de assinatura, CHECK; não muda depois). `Subscription.providerPaymentToken` é o token do cartão no provedor, nunca o número (CHECK: só em assinatura de cartão).
- **`SubscriptionNotice`** é o outbox dos e-mails de assinatura: nunca apagado; `pc_subscription_notice_guard` só deixa marcar `emailSentAt` uma vez.

### Reembolso, contestação e conciliação

```mermaid
erDiagram
  Payment ||--o| Refund : "reembolso"
  Payment ||--o| Chargeback : "contestação"
  Payment ||--o{ ReconciliationIssue : "divergências"
  LedgerTransaction ||--o| Refund : "estorno"
  LedgerTransaction ||--o| Chargeback : "estorno"
  Refund {
    uuid id PK
    uuid paymentId UK
    RefundReason reason "FIRST_CHARGE_WINDOW, ADMIN_GRANTED, DUPLICATE_PAYMENT"
    RefundStatus status "REQUESTED, SUCCEEDED, FAILED"
    int amountCents "igual ao pagamento"
    int attempts
    string note "motivo da administração"
    uuid ledgerTransactionId UK "só quando concluído"
  }
  Chargeback {
    uuid id PK
    uuid paymentId UK
    int amountCents
    uuid ledgerTransactionId UK
    timestamptz occurredAt
  }
  ReconciliationIssue {
    uuid id PK
    ReconciliationIssueKind kind
    ReconciliationIssueStatus status "OPEN, RESOLVED"
    string dedupeKey UK
    json details
    string resolutionNote
  }
```

- **`Payment`** ganhou os estados `REFUNDED` e `CHARGED_BACK` (CHECK: só com `refundedAt`/`chargedBackAt` e depois de confirmado), e `surplus` (pagamento excedente, só em cobrança confirmada ou devolvida).
- **`pc_refund_guard`**: valor e marca de teste iguais aos do pagamento, que precisa estar confirmado; dados centrais não mudam; estados só `REQUESTED → SUCCEEDED`, `REQUESTED → FAILED` e `FAILED → REQUESTED`. CHECK: concluído tem data e lançamento; falha tem motivo; reembolso da administração tem quem pediu e nota. Nunca apagado.
- **`Chargeback`** não muda nem é apagado.
- **`ReconciliationIssue`**: uma por `dedupeKey`; o que foi encontrado não muda; depois de resolvida, nada muda (`pc_reconciliation_issue_guard`); resolvida exige data, quem resolveu e nota. Nunca apagada.

### Saldos e repasses

- **`PayoutAccount`**: dados de recebimento do criador (titular, CPF/CNPJ e chave Pix cifrados, versões mascaradas). Um atual por criador (índice parcial); nunca editado nem apagado, só substituído (`pc_payout_account_guard`). CHECK: chave CPF só para pessoa física e CNPJ só para jurídica.
- **`Payout`**: repasse com a reserva no ledger desde o pedido; um aberto por criador (índice parcial); cada estado com seus dados (CHECK: pago com data e lançamento, recusado com motivo, falha com motivo, recusado/falha com o estorno da reserva). `pc_payout_guard`: só para os dados de recebimento atuais do próprio criador, dados centrais imutáveis, transições válidas, terminado não muda. Nunca apagado.
- **`Payment.balanceReleasedAt` / `releaseTransactionId`**: liberação do saldo (D33), juntos, só em cobrança confirmada, uma vez (`pc_payment_release_guard`).

### Contestação de retirada (Fase 5)

- **`ModerationAppeal`**: uma por denúncia que retirou um post (`reportId` único), com motivo de 10 a 2.000 caracteres. CHECK: pendente sem decisão; decidida com quem, quando e nota. `moderation_appeal_guard`: decidida não muda, e quem retirou o post não decide. `moderation_appeal_no_delete`: nunca apagada (ADR 0033).

### Autorização de participantes (Fase 6)

- **`ParticipantConsent`**: pessoa identificável que o criador declarou maior de idade e autorizada (§15.1). `participant_consent_guard`: nunca apagada; só muda para registrar a revogação, uma vez.
- **`Post.people`** (`NO_OTHERS` | `WITH_PARTICIPANTS`) e **`PostParticipant`** (post × autorização). `post_participant_guard`: só autorização ativa do próprio criador (ADR 0034).

### Lançamento controlado (Fase 6)

- **`SignupInvite`**: e-mail (único, normalizado) que pode criar conta quando a flag `signup_invite_only` está ligada; `revokedAt` retira o convite (ADR 0035).

## Bancos

| Banco                  | Uso                                                                                                           |
| ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| `project_creator`      | Desenvolvimento (`DATABASE_URL`)                                                                              |
| `project_creator_test` | Testes de integração e E2E (`DATABASE_URL_TEST`). Os testes não apagam tabelas: cada teste cria dados únicos. |

## Migrations

- **Aplicar:** `pnpm db:migrate` (`prisma migrate deploy`). Não destrói dados.
- **Criar:** veja [DEVELOPMENT.md](DEVELOPMENT.md#nova-migration).
- **Nunca** rode `prisma migrate reset` ou `DROP` sem autorização do fundador.
