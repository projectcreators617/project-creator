# ADR 0031: Assinaturas e jobs com falha no painel

- **Status:** aceita
- **Data:** 2026-12-13
- **Contexto da tarefa:** Fase 4, T4 (PRODUCT_SPEC §4.4)

## Contexto

O §4.4 lista telas de assinaturas, pagamentos e fila de jobs com falha. Pagamentos, reembolsos, contestações e conciliação já estavam em Financeiro (ADR 0025); faltavam assinaturas e jobs.

## Decisão

**Assinaturas** (`GET /v1/admin/subscriptions`, `GET /v1/admin/subscriptions/:id`, toda a administração): busca por e-mail ou nome do assinante ou @ do criador, filtro por situação, 30 por página. O detalhe mostra o histórico de estados (`SubscriptionEvent`, com origem) e as cobranças. Só leitura: estado muda só por evento confirmado, e reembolso fica em Financeiro.

**Jobs com falha** (`GET /v1/admin/jobs/failed`, toda a administração; `POST /v1/admin/jobs/:id/retry`, só super administrador): usa apenas a API pública do pg-boss (`findJobs` e `retry`), nunca as tabelas internas, que podem mudar entre versões. Olha até 1.000 jobs por fila e mostra até 200 com falha, mais recentes primeiro. Sai só a fila, as tentativas, as datas e a mensagem do erro (até 300 caracteres): os dados do job (e-mails, ids) e a pilha ficam no banco e nos logs. A fila de mortos (dead letter) fica de fora, porque repetir lá não roda nada. Repetir é auditado (`admin.job.retried`).

## Alternativas consideradas

- **Consultar `pgboss.job` direto em SQL:** mais rápido e com filtro por estado, mas preso ao formato interno da biblioteca.
- **Financeiro repete jobs:** repetir mexe na operação inteira (e-mails, mídia, cobranças), por isso ficou com o super administrador.

## Consequências

- Com muitas filas cheias, a varredura de 1.000 por fila pode deixar de ver falhas antigas; o alerta de falhas (Fase 5) cobre a operação.
