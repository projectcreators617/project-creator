# Banco de dados

PostgreSQL 17 com Prisma 7. O schema fica em [`packages/db/prisma/schema.prisma`](../packages/db/prisma/schema.prisma) e as migrations em `packages/db/prisma/migrations/`.

## Convenções

- **Chaves:** UUIDv7 gerado pela aplicação (`@default(uuid(7))`), que mantém a ordem de criação.
- **Datas:** sempre `timestamptz(3)`, em UTC. Toda tabela tem `createdAt` e `updatedAt`.
- **Segredos e tokens:** nunca em texto. Tokens de link e códigos de recuperação ficam como hash SHA-256. O segredo de 2FA fica cifrado (AES-256-GCM), com a versão da chave (`keyVersion`) para permitir rotação.
- **Exclusão:** contas usam exclusão lógica (`deletedAt`). Dados ligados a consentimento e auditoria usam `onDelete: Restrict`: não somem junto com o usuário.
- **Auditoria imutável:** um gatilho no banco recusa `UPDATE`, `DELETE` e `TRUNCATE` em `AuditLog`.
- **Dinheiro (a partir da Fase 3):** centavos inteiros (`Int`/`BigInt`), nunca `Float`, em ledger de partidas dobradas.
- **Dados de demonstração:** `User.isDemo = true`, criados só pelo `pnpm db:seed:demo`.

## Modelo atual (Fase 1A)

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
    ConsentKind kind "TERMS_OF_USE, PRIVACY_POLICY, AGE_DECLARATION_18"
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

## Bancos

| Banco                  | Uso                                                                                                           |
| ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| `project_creator`      | Desenvolvimento (`DATABASE_URL`)                                                                              |
| `project_creator_test` | Testes de integração e E2E (`DATABASE_URL_TEST`). Os testes não apagam tabelas: cada teste cria dados únicos. |

## Migrations

- **Aplicar:** `pnpm db:migrate` (`prisma migrate deploy`). Não destrói dados.
- **Criar:** veja [DEVELOPMENT.md](DEVELOPMENT.md#nova-migration).
- **Nunca** rode `prisma migrate reset` ou `DROP` sem autorização do fundador.
