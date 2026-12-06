# ADR 0025: Reembolso, contestação no cartão e conciliação com o provedor

- **Status:** aceita
- **Data:** 2026-12-08
- **Contexto da tarefa:** Fase 3, T7 (PRODUCT_SPEC §10.8, §10.9, D51, D52)

## Contexto

As T5 e T6 deixaram três pontas para esta tarefa: o reembolso da primeira cobrança pelo próprio assinante (D51), o reembolso concedido pela administração (D52) e o dinheiro que chega quando não devia (pagamento em duplicidade ou depois do fim da assinatura). Também faltavam a contestação no cartão (chargeback) e a conferência diária com o provedor, para pegar avisos que não chegaram. O provedor real (D39) ainda não foi escolhido; tudo roda no simulador.

## Decisão

**O estado da cobrança continua mudando num lugar só** (`applyChargeUpdate`). Reembolso e contestação são dois estados novos da cobrança (`REFUNDED`, `CHARGED_BACK`), aceitos só a partir de `CONFIRMED`. Ao aplicar, a mesma transação grava o estorno no ledger, marca a data, conclui o reembolso ou registra a contestação e avisa a assinatura.

**Ledger.** `recordPaymentReturn` desfaz a divisão do pagamento original, com chave idempotente `payment:{id}:refund` ou `payment:{id}:chargeback`:

| Conta                      | Valor     |
| -------------------------- | --------- |
| `refunds` ou `chargebacks` | −bruto    |
| `provider_fees`            | +taxa     |
| `platform_revenue`         | +comissão |
| `creator_pending`          | +líquido  |

O líquido sai do saldo pendente do criador, que pode ficar negativo (D38). A separação entre pendente e disponível é da T8.

**Pedido de reembolso como outbox.** O pedido é gravado primeiro (`Refund`, estado `REQUESTED`) e só depois enviado ao provedor, com a chave `refund:{id}:{tentativa}`. Se o provedor recusa, o reembolso fica `FAILED`, abre uma divergência `REFUND_FAILED` e pode ser pedido de novo (volta a `REQUESTED`, nova tentativa). O que não sai na hora (rede, worker parado) o job `refund-process` envia a cada 5 minutos. O reembolso só fica `SUCCEEDED` quando o provedor confirma, com o lançamento no ledger (CHECK no banco).

**Quem pode reembolsar.**

- **Assinante** (D51): reembolso integral da primeira cobrança dentro de `firstChargeRefundDays` da confirmação, enquanto a assinatura ainda está no primeiro período e com acesso. Vale uma vez por plano. `POST /v1/me/subscriptions/:id/refund`, com CSRF, limite por usuário e auditoria. A tela mostra o prazo e o botão só quando a API aceita.
- **Administração** (D52, inclusive renovações): qualquer cobrança confirmada, com motivo de 10 a 500 caracteres. Só super administrador, porque o papel financeiro chega na Fase 4. `POST /v1/admin/payments/:id/refund`, auditado.

**Assinatura.** Reembolso ou contestação da cobrança que garante o período atual encerra a assinatura (`REFUNDED` ou `CHARGEBACK`) e revoga o acesso na hora. Reembolso de outra cobrança (uma renovação já superada, um excedente) não muda a assinatura; o assinante recebe um aviso de pagamento devolvido. Assinante e criador são avisados no app e por e-mail.

**Pagamento excedente.** Pagamento em duplicidade, ou que chega depois do fim da assinatura, é marcado `surplus`. Conforme `duplicatePaymentAction`: `REFUND` grava o reembolso automático (`DUPLICATE_PAYMENT`) para o job enviar; `ALERT` abre uma divergência `DUPLICATE_PAYMENT` para a administração decidir.

**Contestação no cartão.** O simulador ganhou o cenário "contestação" (só cartão confirmado), que manda o aviso como o provedor faria. `Chargeback` é imutável. Ganhar ou perder a disputa e a tarifa de contestação ficam para o provedor real.

**Conciliação** (`reconciliation-run`, todo dia às 4h15; também pelo botão "Conferir agora"). Compara cada cobrança das últimas 48 horas no provedor com a nossa:

- Estado diferente e aceito pelas regras: aplica (era um aviso perdido) e conta como corrigido.
- Estado diferente e não aceito (o aviso é mais antigo, a transição não existe): abre `STATUS_MISMATCH`.
- Valor diferente: abre `AMOUNT_MISMATCH`, nunca aplica.
- Cobrança que não conhecemos: abre `UNKNOWN_CHARGE`.
- Ledger que não fecha em zero: abre `LEDGER_UNBALANCED`.

Cada divergência tem uma chave única (`dedupeKey`): rodar de novo não duplica. A administração vê a fila em **Administração → Financeiro** e o super administrador marca como resolvida com uma nota (auditado). Depois de resolvida, não muda mais (gatilho no banco).

## Alternativas consideradas

- **Reembolso parcial:** depende do provedor escolhido; sem ele, o simulador inventaria comportamento. Fica com D39.
- **Chamar o provedor dentro da transação:** prenderia a linha durante a chamada de rede e, se a transação caísse depois do provedor aceitar, perderia o registro. O outbox deixa repetir com a mesma chave.
- **Reembolso automático sempre para excedente:** a configuração `duplicatePaymentAction` já existia; o padrão continua sendo alertar, para a administração conferir antes de devolver.

## Consequências

- No simulador, a taxa do provedor volta no reembolso. É provisório: cada provedor tem regra própria, a confirmar na documentação oficial quando D39 for decidido.
- A tarifa de contestação e o resultado da disputa não existem ainda; quando existirem, entram como lançamentos novos, sem mudar os anteriores.
- O saldo do criador pode ficar negativo depois de um reembolso; a T8 decide como isso aparece e como desconta dos próximos repasses.
- A lista de pagamentos da administração pagina por cursor (50 por página). Filas com busca e atribuição ficam para a Fase 4.
