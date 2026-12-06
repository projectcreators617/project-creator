# 0023 — Assinaturas, checkout e acesso por plano

- Status: aceita
- Data: 2026-12-06

## Contexto

A §9.2 define a máquina de estados da assinatura e diz que o estado só muda por evento confirmado no backend. A §7.1 pede posts liberados para todos os assinantes ou para planos específicos. A §4.1 descreve o checkout (resumo, próxima cobrança, política de cancelamento, Pix e cartão). A §10.4 bloqueia a assinatura do próprio perfil. O provedor real (D39) ainda não foi escolhido: tudo roda no simulador (ADR 0022).

## Decisão

**Modelo.**

- `Subscription`: assinante, criador, plano, preço contratado (`PlanPrice`), valor, forma de pagamento, estado, período atual, datas de ativação, cancelamento e fim. Marcada como teste no sandbox.
- `SubscriptionEvent`: histórico imutável de toda transição (de, para, motivo, origem, id da origem, ator).
- `Payment.subscriptionId` liga a cobrança à assinatura que ela paga.
- `PostPlan` liga um post de visibilidade `PLANS` aos planos que o liberam.

**Regras no banco.**

- Índice único parcial: uma assinatura em aberto (`PENDING_PAYMENT`, `ACTIVE`, `PAST_DUE`, `CANCELED_AT_PERIOD_END`) por usuário e criador.
- CHECKs: assinatura com acesso tem período e data de ativação; pendente não tem período; terminada tem `endedAt`.
- Gatilho `pc_subscription_guard`: plano do criador, preço do plano, ninguém assina a si mesmo e dados contratados não mudam depois.
- Gatilho `pc_payment_subscription_guard`: cobrança da assinatura tem o mesmo pagador e criador, e não troca de assinatura.
- Gatilho `pc_post_plan_guard`: post só liga a plano do próprio criador.
- Assinatura e histórico nunca são apagados.

**Máquina de estados** (`subscription-state.ts`): tabela explícita evento → (origem → destino), exatamente a da §9.2. Qualquer outra combinação lança erro, e o teste confere todas as combinações. `transitionSubscription` trava a linha, aplica a tabela, grava histórico e auditoria na mesma transação.

**Quem muda o estado.**

- Primeira cobrança confirmada (resposta, aviso ou consulta ao provedor) → `ACTIVE`, com período de um mês (mesmo dia do mês seguinte, ou o último dia se o mês for mais curto).
- Primeira cobrança recusada, expirada ou cancelada → `EXPIRED`. O usuário pode assinar de novo.
- Job a cada 5 minutos: assinatura pendente além de `firstPaymentExpiryHours` é conferida no provedor; se continua pendente, a cobrança é cancelada lá e a resposta aplicada.
- Dinheiro que chega depois de a assinatura terminar não reabre a assinatura (transição inexistente): fica na auditoria (`subscription.payment_after_end`) para reembolso na conciliação (T7, feito: [ADR 0025](0025-reembolso-contestacao-e-conciliacao.md)).
- Renovação, atraso, cancelamento e reativação usam a mesma tabela: ver [ADR 0024](0024-renovacao-atraso-e-cancelamento.md).

**Acesso** (§9.2): calculado no servidor a cada leitura, a partir do estado e do período (`subscriptionGrantsAccess`). `PAST_DUE` dá acesso só durante a carência e se `pastDueKeepsAccess`. Post `ALL_SUBSCRIBERS`: qualquer plano com acesso. Post `PLANS`: um dos planos ligados. O criador vê tudo do próprio perfil. Uma consulta por criador por página, não por post.

**Checkout.**

- `GET /v1/checkout/plans/:planId`: resumo, próxima cobrança se pagar hoje, política (dias de reembolso e prazo do Pix vindos da configuração) e o que impede assinar (`self`, `exists`, `unavailable`). Plano fora de venda responde 404.
- `POST /v1/checkout`: exige `Idempotency-Key` e tem limite por usuário (10 a cada 10 minutos). Cria a assinatura pendente com o preço vigente e a primeira cobrança.
- `GET /v1/me/subscriptions/:id`: só do próprio usuário (404 para os outros). A tela pergunta de novo a cada 3 segundos enquanto está pendente.
- `POST /v1/sandbox/payments/:paymentId/simulate`: só no sandbox e só para o próprio pagador. Fora do sandbox responde 404.
- Cartão: no sandbox, o usuário escolhe um dos cartões de teste (token). Sem provedor real não há SDK de cartão, então fora do sandbox a tela diz que cartão não está disponível.

## Consequências

- Nenhuma tela ou chamada do navegador ativa assinatura; o teste de ponta a ponta confirma que o post só libera depois do aviso processado pela fila.
- O QR Code do Pix ainda não aparece: exige uma biblioteca de geração de QR (download a autorizar). Por ora, só o "copia e cola".
- A tela "Minhas assinaturas" do assinante, cancelamento e reativação: feitos na T6 ([ADR 0024](0024-renovacao-atraso-e-cancelamento.md)).
