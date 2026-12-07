# API

A especificação completa (OpenAPI 3) fica em [`docs/api/openapi.json`](api/openapi.json). Ela é gerada a partir das rotas reais e dos schemas Zod, então não é escrita à mão:

```
pnpm --filter @pc/api openapi
```

O comando também atualiza a tabela de endpoints abaixo. Um teste (`apps/api/src/openapi/openapi.test.ts`) falha se a especificação ou a tabela versionadas ficarem diferentes das rotas. Ao mudar uma rota, rode o comando e versione o resultado.

Para ler a especificação de forma visual, abra o arquivo em qualquer visualizador de OpenAPI. A API não expõe a documentação em produção.

## Convenções

- **Base:** todas as rotas de negócio ficam em `/v1`.
- **Infraestrutura:** `GET /health` (o processo responde) e `GET /ready` (banco e fila prontos) ficam fora da versão e fora da especificação, porque servem a monitores, não ao site.
- **Formato:** JSON. Os nomes de campos são em inglês. As mensagens para o usuário são em pt-BR.
- **Datas:** ISO 8601 em UTC. Datas de nascimento são `AAAA-MM-DD`.
- **Dinheiro:** sempre em centavos inteiros (a partir da Fase 2).
- **Site:** o site chama a API pelo próprio domínio, em `/api/v1/...`, e uma rota do Next repassa para a API (ADR 0012).

## Sessão e CSRF

- **Login e cadastro** criam uma sessão no servidor. O cookie (`__Host-pc_session` com HTTPS, `pc_session` em desenvolvimento) é `HttpOnly` e `SameSite=Lax`, e leva só um token aleatório. O banco guarda apenas o hash.
- **CSRF:** toda requisição `POST`, `PUT`, `PATCH` ou `DELETE` com sessão precisa do cabeçalho `X-CSRF-Token`. O valor vem de `GET /v1/auth/session`. As únicas exceções são as rotas públicas que criam sessão (login e cadastro), que conferem a origem.
- **Autorização:** é sempre verificada no backend. O frontend nunca decide o que o usuário pode ver.

## Erros

Os erros seguem a RFC 9457 (Problem Details), com `Content-Type: application/problem+json`:

```json
{
  "type": "urn:problem:validation_failed",
  "title": "Os dados enviados são inválidos.",
  "status": 400,
  "code": "validation_failed",
  "requestId": "…",
  "errors": [{ "field": "body.email", "message": "…" }]
}
```

- **`code`** é estável: o frontend decide o que fazer por ele, nunca pelo texto.
- **`title`** é a mensagem para o usuário, em pt-BR.
- **`errors`** aparece só em erros de validação, um item por campo.
- **`requestId`** também volta no cabeçalho `X-Request-Id` e aparece nos logs, para encontrar a requisição.
- **Limite de tentativas:** a resposta `429` traz `Retry-After` em segundos.

Códigos atuais: `validation_failed`, `not_found`, `method_not_allowed`, `unauthorized`, `forbidden`, `conflict`, `rate_limited`, `payload_too_large`, `unsupported_media_type`, `bad_request`, `invalid_credentials`, `invalid_token`, `account_unavailable`, `two_factor_invalid`, `two_factor_required`, `two_factor_mandatory`, `csrf_failed` e `internal_error`. A lista oficial fica em `apps/api/src/shared/errors.ts`.

## Endpoints

<!-- endpoints:inicio (gerado por `pnpm --filter @pc/api openapi`) -->

| Método   | Caminho                                          | Respostas documentadas |
| -------- | ------------------------------------------------ | ---------------------- |
| `GET`    | `/v1/admin/access`                               | 200                    |
| `PUT`    | `/v1/admin/access/invite-only`                   | 200                    |
| `POST`   | `/v1/admin/access/invites`                       | 200                    |
| `POST`   | `/v1/admin/access/invites/{id}/revoke`           | 200                    |
| `GET`    | `/v1/admin/appeals`                              | 200                    |
| `POST`   | `/v1/admin/appeals/{id}/decision`                | 200                    |
| `GET`    | `/v1/admin/audit`                                | 200                    |
| `GET`    | `/v1/admin/commission`                           | 200                    |
| `GET`    | `/v1/admin/commission/creators/{handle}`         | 200                    |
| `PUT`    | `/v1/admin/commission/creators/{handle}`         | 200                    |
| `PUT`    | `/v1/admin/commission/global`                    | 200                    |
| `GET`    | `/v1/admin/creator-applications`                 | 200                    |
| `POST`   | `/v1/admin/creator-applications/{id}/approve`    | 200                    |
| `POST`   | `/v1/admin/creator-applications/{id}/reject`     | 200                    |
| `POST`   | `/v1/admin/creator-invites`                      | 202                    |
| `POST`   | `/v1/admin/jobs/{id}/retry`                      | 200                    |
| `GET`    | `/v1/admin/jobs/failed`                          | 200                    |
| `GET`    | `/v1/admin/metrics`                              | 200                    |
| `GET`    | `/v1/admin/payments`                             | 200                    |
| `POST`   | `/v1/admin/payments/{id}/refund`                 | 200                    |
| `GET`    | `/v1/admin/payouts`                              | 200                    |
| `POST`   | `/v1/admin/payouts/{id}/approve`                 | 200                    |
| `POST`   | `/v1/admin/payouts/{id}/reject`                  | 200                    |
| `GET`    | `/v1/admin/reconciliation`                       | 200                    |
| `POST`   | `/v1/admin/reconciliation/{id}/resolve`          | 204                    |
| `POST`   | `/v1/admin/reconciliation/run`                   | 200                    |
| `GET`    | `/v1/admin/reports`                              | 200                    |
| `POST`   | `/v1/admin/reports/{id}/decision`                | 200                    |
| `GET`    | `/v1/admin/staff`                                | 200                    |
| `PUT`    | `/v1/admin/staff`                                | 200                    |
| `GET`    | `/v1/admin/subscriptions`                        | 200                    |
| `GET`    | `/v1/admin/subscriptions/{id}`                   | 200                    |
| `GET`    | `/v1/admin/users`                                | 200                    |
| `GET`    | `/v1/admin/users/{id}`                           | 200                    |
| `POST`   | `/v1/admin/users/{id}/status`                    | 200                    |
| `POST`   | `/v1/auth/email/change`                          | 202                    |
| `POST`   | `/v1/auth/email/confirm`                         | 200                    |
| `POST`   | `/v1/auth/login`                                 | 200                    |
| `POST`   | `/v1/auth/login/two-factor`                      | 200                    |
| `POST`   | `/v1/auth/logout`                                | 204                    |
| `POST`   | `/v1/auth/password/change`                       | 200                    |
| `POST`   | `/v1/auth/password/forgot`                       | 202                    |
| `POST`   | `/v1/auth/password/reset`                        | 200                    |
| `POST`   | `/v1/auth/profile`                               | 200                    |
| `POST`   | `/v1/auth/register`                              | 202                    |
| `POST`   | `/v1/auth/resend-verification`                   | 202                    |
| `GET`    | `/v1/auth/session`                               | 200                    |
| `GET`    | `/v1/auth/sessions`                              | 200                    |
| `DELETE` | `/v1/auth/sessions/{id}`                         | 204                    |
| `POST`   | `/v1/auth/sessions/revoke-others`                | 200                    |
| `POST`   | `/v1/auth/two-factor/confirm`                    | 200                    |
| `POST`   | `/v1/auth/two-factor/disable`                    | 200                    |
| `POST`   | `/v1/auth/two-factor/recovery-codes`             | 200                    |
| `POST`   | `/v1/auth/two-factor/setup`                      | 200                    |
| `POST`   | `/v1/auth/verify-email`                          | 200                    |
| `GET`    | `/v1/categories`                                 | 200                    |
| `GET`    | `/v1/categories/{slug}`                          | 200                    |
| `POST`   | `/v1/checkout`                                   | 201                    |
| `GET`    | `/v1/checkout/plans/{planId}`                    | 200                    |
| `GET`    | `/v1/creators`                                   | 200                    |
| `GET`    | `/v1/creators/{handle}`                          | 200                    |
| `GET`    | `/v1/creators/{handle}/plans`                    | 200                    |
| `GET`    | `/v1/creators/{handle}/posts`                    | 200                    |
| `POST`   | `/v1/me/account/delete`                          | 200                    |
| `GET`    | `/v1/me/content-policy`                          | 200                    |
| `POST`   | `/v1/me/content-policy/accept`                   | 200                    |
| `GET`    | `/v1/me/creator`                                 | 200                    |
| `POST`   | `/v1/me/creator/application`                     | 201                    |
| `POST`   | `/v1/me/creator/application/withdraw`            | 200                    |
| `GET`    | `/v1/me/creator/finance`                         | 200                    |
| `POST`   | `/v1/me/creator/invite/accept`                   | 201                    |
| `GET`    | `/v1/me/creator/kyc`                             | 200                    |
| `POST`   | `/v1/me/creator/kyc`                             | 200                    |
| `POST`   | `/v1/me/creator/kyc/sandbox-decision`            | 200                    |
| `GET`    | `/v1/me/creator/metrics`                         | 200                    |
| `PUT`    | `/v1/me/creator/payout-account`                  | 200                    |
| `POST`   | `/v1/me/creator/payouts`                         | 201                    |
| `GET`    | `/v1/me/creator/profile`                         | 200                    |
| `PATCH`  | `/v1/me/creator/profile`                         | 200                    |
| `GET`    | `/v1/me/creator/removed-posts`                   | 200                    |
| `POST`   | `/v1/me/creator/removed-posts/{reportId}/appeal` | 201                    |
| `GET`    | `/v1/me/creator/statement`                       | 200                    |
| `GET`    | `/v1/me/data-exports`                            | 200                    |
| `POST`   | `/v1/me/data-exports`                            | 202                    |
| `GET`    | `/v1/me/data-exports/{id}/download`              | 200                    |
| `GET`    | `/v1/me/favorites`                               | 200                    |
| `GET`    | `/v1/me/favorites/{handle}`                      | 200                    |
| `PUT`    | `/v1/me/favorites/{handle}`                      | 200                    |
| `DELETE` | `/v1/me/favorites/{handle}`                      | 200                    |
| `GET`    | `/v1/me/notifications`                           | 200                    |
| `POST`   | `/v1/me/notifications/{id}/read`                 | 200                    |
| `POST`   | `/v1/me/notifications/read-all`                  | 200                    |
| `GET`    | `/v1/me/notifications/unread-count`              | 200                    |
| `GET`    | `/v1/me/participants`                            | 200                    |
| `POST`   | `/v1/me/participants`                            | 201                    |
| `POST`   | `/v1/me/participants/{id}/revoke`                | 200                    |
| `GET`    | `/v1/me/plans`                                   | 200                    |
| `POST`   | `/v1/me/plans`                                   | 201                    |
| `PUT`    | `/v1/me/plans/{id}`                              | 200                    |
| `POST`   | `/v1/me/plans/{id}/activate`                     | 200                    |
| `POST`   | `/v1/me/plans/{id}/deactivate`                   | 200                    |
| `GET`    | `/v1/me/posts`                                   | 200                    |
| `POST`   | `/v1/me/posts`                                   | 201                    |
| `GET`    | `/v1/me/posts/{id}`                              | 200                    |
| `PUT`    | `/v1/me/posts/{id}`                              | 200                    |
| `DELETE` | `/v1/me/posts/{id}`                              | 200                    |
| `POST`   | `/v1/me/posts/{id}/archive`                      | 200                    |
| `POST`   | `/v1/me/posts/{id}/publish`                      | 200                    |
| `POST`   | `/v1/me/posts/{id}/unarchive`                    | 200                    |
| `POST`   | `/v1/me/posts/{id}/unschedule`                   | 200                    |
| `GET`    | `/v1/me/reports`                                 | 200                    |
| `GET`    | `/v1/me/subscriptions`                           | 200                    |
| `GET`    | `/v1/me/subscriptions/{id}`                      | 200                    |
| `POST`   | `/v1/me/subscriptions/{id}/cancel`               | 200                    |
| `POST`   | `/v1/me/subscriptions/{id}/reactivate`           | 200                    |
| `POST`   | `/v1/me/subscriptions/{id}/refund`               | 200                    |
| `GET`    | `/v1/media/{id}`                                 | 200                    |
| `DELETE` | `/v1/media/{id}`                                 | 200                    |
| `POST`   | `/v1/media/{id}/complete`                        | 200                    |
| `GET`    | `/v1/media/{id}/url`                             | 200                    |
| `POST`   | `/v1/media/uploads`                              | 201                    |
| `GET`    | `/v1/posts/{id}`                                 | 200                    |
| `GET`    | `/v1/posts/{id}/media/{mediaId}/url`             | 200                    |
| `POST`   | `/v1/reports`                                    | 201                    |
| `POST`   | `/v1/sandbox/payments/{paymentId}/simulate`      | 202                    |
| `GET`    | `/v1/sitemap`                                    | 200                    |
| `PUT`    | `/v1/storage/local/{token}`                      | 200                    |
| `GET`    | `/v1/storage/local/{token}`                      | 200                    |
| `GET`    | `/v1/storage/public/{*}`                         | 200                    |
| `POST`   | `/v1/webhooks/payments/{provider}`               | 200                    |

<!-- endpoints:fim -->
