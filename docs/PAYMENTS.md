# Pagamentos e fluxo do dinheiro

Documento vivo da Fase 3. **Provedor de pagamento ainda não escolhido (D39):** tudo roda em sandbox (`PAYMENTS_MODE=sandbox`) e nenhum adaptador real existe. Comparativo em [PAYMENT_PROVIDERS.md](PAYMENT_PROVIDERS.md).

## Regras que não mudam

- Dinheiro em centavos inteiros (`Int`), nunca `Float`. Utilitário único em `packages/contracts/src/money.ts`.
- Parâmetros financeiros vêm da configuração (`finance.parameters`, `plan.limits` e `CommissionRule`), nunca fixos no código.
- Lançamentos imutáveis; correção é estorno.

## Divisão de um pagamento (§10.6, D30–D32)

`líquido do criador = bruto − taxa do provedor − comissão`

- A taxa é o valor real informado pelo provedor e é paga pelo criador (D31).
- A comissão é o percentual vigente na data do pagamento, arredondado para baixo; o centavo que sobra fica com o criador (D32).
- Exemplo: R$ 19,90 com taxa de R$ 1,00 e 15% → comissão R$ 2,98 (de 2,985), líquido R$ 15,92.

## Comissão (D30)

Global e por criador, com histórico. Só `SUPER_ADMIN` altera, em **Administração → Comissão**, com motivo e auditoria. Detalhes no [ADR 0021](adr/0021-ledger-e-comissao.md).

## Provedor e simulador (§10.2, §10.3)

Interface `PaymentProvider` e simulador `SandboxPaymentProvider` ([ADR 0022](adr/0022-pagamentos-sandbox-webhooks-idempotencia.md)). O simulador:

- usa taxas fictícias da configuração `payments.sandbox`;
- marca tudo como teste;
- assina os avisos que envia;
- simula pagamento, recusa, expiração, aviso duplicado e aviso fora de ordem.

O Pix do simulador mostra um "copia e cola" que não paga nada.

### Cobrança

| De                          | Para       | Quando                                            |
| --------------------------- | ---------- | ------------------------------------------------- |
| Pendente                    | Confirmada | Provedor confirma (aviso, resposta ou consulta)   |
| Pendente                    | Recusada   | Cartão recusado                                   |
| Pendente                    | Expirada   | Pix não pago no prazo (`firstPaymentExpiryHours`) |
| Pendente                    | Cancelada  | Cancelada no provedor                             |
| Recusada/Expirada/Cancelada | Confirmada | Dinheiro chegou fora de hora: aplicado e marcado  |

Confirmada nunca volta. Aviso mais antigo que o último aplicado é ignorado.

### Avisos (webhooks)

`POST /v1/webhooks/payments/:provider`. A assinatura é conferida sobre o corpo cru. Inválido: 401 e registro da recusa. Válido: guardado uma vez, processado na fila. Repetido: 200 sem efeito.

### Idempotência

Criações da API exigem o cabeçalho `Idempotency-Key` (hoje: plano e checkout). Repetir devolve a mesma resposta.

## Assinatura (§9.2)

Detalhes em [ADR 0023](adr/0023-assinaturas-checkout-e-acesso.md). O estado só muda por evento confirmado no backend; o histórico fica em `SubscriptionEvent`.

| De                        | Para                     | Quando                                        | Tarefa |
| ------------------------- | ------------------------ | --------------------------------------------- | ------ |
| Aguardando pagamento      | Ativa                    | Primeira cobrança confirmada                  | T5     |
| Aguardando pagamento      | Encerrada                | Primeira cobrança recusada, expirada ou prazo | T5     |
| Ativa ou atrasada         | Ativa (novo período)     | Renovação paga                                | T6     |
| Ativa                     | Atrasada                 | Falha na renovação                            | T6     |
| Atrasada                  | Encerrada                | Carência esgotada (D36)                       | T6     |
| Ativa                     | Cancelada no fim         | Assinante cancelou (D50)                      | T6     |
| Cancelada no fim          | Ativa                    | Assinante reativou                            | T6     |
| Cancelada no fim          | Encerrada                | Fim do período                                | T6     |
| Ativa ou cancelada no fim | Reembolsada / Contestada | Reembolso ou chargeback (acesso revogado)     | T7     |

**Acesso:** ativa ou cancelada no fim até o fim do período; atrasada só na carência, se a configuração permitir. Calculado no servidor a cada leitura.

**Renovação e atraso** ([ADR 0024](adr/0024-renovacao-atraso-e-cancelamento.md)), pelo job `subscription-billing` a cada 15 minutos:

- Pix: cobrança gerada `pixRenewalLeadDays` antes do vencimento, válida até o fim da carência.
- Cartão: cobrado no vencimento com o token do provedor guardado na assinatura.
- Sem pagamento no vencimento: atrasada. Sem cobrança pendente (cartão recusado, Pix expirado), um novo Pix até o fim da carência.
- Carência (`pastDueGraceDays`) esgotada: cobranças pendentes canceladas no provedor; se nada foi pago, encerrada.
- Cada cobrança de renovação guarda o período que paga (`periodStart`); pagamento para um período já pago é excedente (ver Reembolso abaixo).

**Cancelar e reativar:** pelo assinante, em dois cliques (botão e confirmação). Vale para o fim do período pago, cancela a renovação pendente no provedor e pode ser desfeito até lá. Tela em **Conta → Assinaturas**.

**Avisos:** ativação, cobrança da renovação, atraso, cancelamento e encerramento avisam no app na hora e por e-mail pelo job `subscription-notify` (outbox `SubscriptionNotice`, um envio por aviso).

**Checkout:** resumo, próxima cobrança, política vinda da configuração, Pix ("copia e cola") ou cartão por token. No sandbox, a tela da assinatura tem um simulador para aprovar, expirar ou recusar a cobrança. Ninguém assina o próprio perfil, e há só uma assinatura em aberto por pessoa e criador.

## Reembolso, contestação e conciliação (§10.8, §10.9)

Detalhes em [ADR 0025](adr/0025-reembolso-contestacao-e-conciliacao.md).

- **Assinante** (D51): reembolso integral da primeira cobrança em até `firstChargeRefundDays` da confirmação, ainda no primeiro período; uma vez por plano. Botão "Pedir reembolso" na tela da assinatura.
- **Administração** (D52): qualquer cobrança confirmada, com motivo, só super administrador, em **Administração → Financeiro**.
- O pedido é gravado antes de ir ao provedor (`Refund`); recusado, fica como falha e abre divergência; o job `refund-process` (a cada 5 minutos) envia o que ficou para trás.
- Reembolso ou contestação da cobrança que paga o período atual encerra a assinatura e revoga o acesso. De outra cobrança, a assinatura continua e o assinante é avisado.
- **Excedente** (pagamento em duplicidade ou depois do fim): marcado `surplus`; `duplicatePaymentAction` decide entre reembolso automático (`REFUND`) e divergência para a administração (`ALERT`, padrão).
- **Contestação no cartão:** no sandbox, cenário "contestação" do simulador. Resultado da disputa e tarifa ficam para o provedor real.
- **Conciliação** (`reconciliation-run`, todo dia às 4h15, ou "Conferir agora"): cobranças das últimas 48 horas comparadas com o provedor. Aviso perdido é aplicado; estado ou valor que não bate, cobrança desconhecida e ledger desequilibrado viram divergência, sem duplicar.

## Saldos e repasses (§10.7)

Detalhes em [ADR 0026](adr/0026-saldos-e-repasses-simulados.md).

- **Pendente → disponível:** job `balance-release` (a cada hora) libera o líquido dos pagamentos confirmados há `balanceReleaseDays` dias (D33) e avisa o criador.
- **Chave Pix** (Painel do criador → Financeiro): titular, CPF/CNPJ e chave, cifrados e mostrados mascarados; pede o código do 2FA; trocar bloqueia repasses por `payoutDetailsLockHours` e avisa por e-mail.
- **Pedido:** identidade verificada, 2FA, chave fora do bloqueio, mínimo `payoutMinCents` (D34), até o disponível, um aberto por vez. O valor fica reservado ("em repasse").
- **Decisão:** a equipe financeira ou o super administrador ([ADR 0028](adr/0028-papeis-administrativos.md)) aprova ou recusa com motivo em Administração → Financeiro; ninguém decide o próprio. No sandbox, aprovar paga um repasse simulado na hora.
- Reembolso ou contestação depois da liberação sai do disponível, que pode ficar negativo (D38).

## Antifraude, métricas e extrato (§10.10, §11)

Detalhes em [ADR 0027](adr/0027-antifraude-metricas-e-extrato.md). Limites em `risk.parameters`.

- **Checkout no cartão** bloqueado (409) quando o assinante passa de `checkoutDeclinesPerHour` recusas na última hora.
- **Alertas** (job `risk-scan`, a cada hora) na fila de conciliação: recusas de cartão no dia, assinaturas de contas novas num criador e taxa de contestação do mês. Só alertam; quem decide é a administração.
- **Métricas do criador** (7, 30 ou 90 dias) e **extrato** do ledger, em Painel do criador → Visão geral e → Financeiro.

## Ledger (§10.5)

Contas: `provider_clearing`, `provider_fees`, `platform_revenue`, `refunds`, `chargebacks` e, por criador, `creator_pending`, `creator_available` e `creator_paid_out`. Positivo = débito, negativo = crédito; cada transação soma zero, o que o banco confere no COMMIT. Código em `apps/api/src/modules/ledger`.

| Operação               | Situação                      |
| ---------------------- | ----------------------------- |
| Pagamento confirmado   | Pronto (T3, usado desde a T5) |
| Estorno de lançamento  | Pronto (T3)                   |
| Liberação de saldo     | Pronto (T8)                   |
| Reembolso e chargeback | Pronto (T7)                   |
| Repasse simulado       | Pronto (T8)                   |
