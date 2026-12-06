# ADR 0024: Renovação, atraso, cancelamento e avisos da assinatura

- **Status:** aceita
- **Data:** 2026-12-07
- **Contexto da tarefa:** Fase 3, T6 (PRODUCT_SPEC §9.2, D36, D50)

## Contexto

A T5 criou a assinatura, a primeira cobrança e a máquina de estados. Falta o ciclo mensal: cobrar a renovação, tratar o atraso com carência (D36), deixar o assinante cancelar em dois cliques e desfazer (D50), encerrar no fim do período e avisar por e-mail e no app. O provedor real (D39) ainda não foi escolhido; tudo roda no simulador.

## Decisão

**Um job de cobrança** (`subscription-billing`, a cada 15 minutos) percorre as assinaturas em páginas e faz, em ordem:

1. Cancelada no fim do período cujo período terminou → `PERIOD_ENDED` → encerrada.
2. Pix: `pixRenewalLeadDays` antes do vencimento, gera a cobrança da renovação, válida até o fim da carência, e avisa.
3. Cartão: no vencimento, cobra com o token do provedor guardado na assinatura (`providerPaymentToken`, só para cartão, CHECK no banco). O número do cartão nunca passa pela plataforma.
4. Venceu sem renovação confirmada → `RENEWAL_FAILED` → atrasada, com aviso.
5. Atrasada sem cobrança pendente (cartão recusado, Pix expirado) → gera um Pix válido até o fim da carência.
6. Carência esgotada (`pastDueGraceDays`) → cancela no provedor o que estiver pendente, aplica a resposta (um pagamento de último instante ainda renova) e, se continua atrasada, `GRACE_ENDED` → encerrada.

**Idempotência.** Cada cobrança de renovação guarda o início do período que paga (`Payment.periodStart`, imutável). A chave da cobrança é `subscription:{id}:renewal:{período}:{método}:{tentativa}`: repetir o job, ou dois workers ao mesmo tempo, devolve a mesma cobrança. Cada transição trava a linha e confere estado e período antes de mudar.

**Pagamento da renovação.** Confirmado com `periodStart` igual ao fim do período atual, em assinatura ativa ou atrasada → `RENEWAL_PAID`: novo período de um mês a partir do anterior. Confirmado para um período que já foi pago é pagamento em duplicidade: fica na auditoria (`subscription.duplicate_payment.alert` ou `.refund`, conforme `duplicatePaymentAction`) para a conciliação da T7. Confirmado depois do fim da assinatura: `subscription.payment_after_end`. Nunca reabre assinatura.

**Cancelar e reativar** (`POST /v1/me/subscriptions/:id/cancel` e `/reactivate`): só o dono, com CSRF e limite por usuário. Cancelar vale para o fim do período pago e cancela no provedor a cobrança de renovação pendente. Reativar só antes do fim do período. A resposta traz `canCancel` e `canReactivate`, e a tela mostra só o que a API aceita. Ambos auditados.

**Avisos.** Cada mudança relevante (ativada, pagamento não confirmado, cobrança da renovação, atrasada, cancelada, encerrada) grava, na mesma transação, a notificação no app e uma linha em `SubscriptionNotice` (outbox). O job `subscription-notify` (a cada minuto) envia os e-mails e marca `emailSentAt`, uma vez só (gatilho no banco). O criador recebe novo assinante, cancelamento e encerramento.

## Alternativas consideradas

- **Recorrência no provedor** (assinatura criada lá): depende do provedor escolhido (D39). Com o ciclo na plataforma, o adaptador real só precisa cobrar com token; se o provedor escolhido tiver recorrência própria, este job vira conferência.
- **E-mail direto na transação da mudança:** misturaria envio com regra de negócio; o outbox deixa reenviar sem duplicar.

## Consequências

- Aviso de "cartão vai vencer" não é possível no simulador (não há data de validade no token). Fica para o adaptador real, se o provedor informar.
- A primeira cobrança no cartão grava o token do teste; trocar o cartão da assinatura fica para quando houver SDK de cartão do provedor.
- Reembolso de pagamento em duplicidade e conciliação: feitos na T7 ([ADR 0025](0025-reembolso-contestacao-e-conciliacao.md)).
