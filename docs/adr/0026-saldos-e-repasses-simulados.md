# ADR 0026: Saldos e repasses simulados

- **Status:** aceita
- **Data:** 2026-12-09
- **Contexto da tarefa:** Fase 3, T8 (PRODUCT_SPEC §10.7, D33, D34, D35, D38)

## Contexto

O líquido de cada pagamento entrava como saldo pendente do criador e ficava lá. Faltava liberar depois do prazo (D33), deixar o criador cadastrar a chave Pix (D35) e pedir repasse (D34), e a administração aprovar ou recusar. O provedor real (D39) não foi escolhido e o fundador não autorizou repasse real: tudo é simulado.

## Decisão

**Saldos sempre do ledger**, em três contas do criador:

| Operação                    | Lançamentos                                              | Chave                  |
| --------------------------- | -------------------------------------------------------- | ---------------------- |
| Liberação (job, D33)        | `creator_pending` +líquido, `creator_available` −líquido | `payment:{id}:release` |
| Pedido de repasse (reserva) | `creator_available` +valor, `creator_paid_out` −valor    | `payout:{id}:reserve`  |
| Repasse pago                | `creator_paid_out` +valor, `provider_clearing` −valor    | `payout:{id}:settle`   |
| Recusado ou com falha       | estorno da reserva                                       | `payout:{id}:release`  |

`creator_paid_out` guarda o que está **em repasse** (reservado, ainda não pago): pago, o dinheiro sai da conta no provedor. O total já repassado é a soma dos repasses pagos. Reembolso ou contestação depois da liberação sai do disponível, que pode ficar negativo (D38) e é compensado pelas próximas liberações.

**Liberação.** Job `balance-release` a cada hora: pagamentos confirmados há `balanceReleaseDays` dias, um por transação (trava a linha e confere de novo). Um aviso por criador por rodada, no app e por e-mail.

**Dados de recebimento** (`PayoutAccount`): tipo de titular, nome, CPF/CNPJ e chave Pix. Documento e chave ficam cifrados (`DATA_ENCRYPTION_KEYS`); telas, respostas e auditoria só veem a versão mascarada. Nunca são editados: trocar cria uma linha nova e marca a anterior como substituída. Cadastrar ou trocar pede o código do segundo fator e avisa por e-mail; trocar bloqueia repasses por `payoutDetailsLockHours`. Chave CPF ou CNPJ precisa ser o documento do titular. A conferência da chave em nome do titular num provedor real (consulta ao DICT) não existe no sandbox: fica marcada `keyCheck = SANDBOX`.

**Pedido de repasse** (`POST /v1/me/creator/payouts`, com chave de idempotência e código do segundo fator): identidade verificada, 2FA ativo, chave cadastrada e fora do bloqueio, valor entre o mínimo (D34) e o disponível, um aberto por vez (índice parcial no banco). O valor é reservado na hora.

**Decisão da administração.** ADMIN consulta; SUPER_ADMIN aprova ou recusa com motivo (o papel FINANCE chega na Fase 4). Ninguém decide o próprio repasse. Aprovar envia ao provedor com a chave `payout:{id}`, a mesma em toda tentativa: repetir nunca paga duas vezes. Recusa do provedor encerra com falha e devolve o valor. O job `payout-process` (a cada 5 minutos) envia o que ficou para trás. No sandbox o repasse é pago na hora, marcado como teste, e nenhum dinheiro sai.

**Estados** (`REQUESTED → APPROVED → PROCESSING → PAID`, ou `REJECTED`/`FAILED`) conferidos por gatilho no banco; terminado não muda, nada é apagado.

## Alternativas consideradas

- **Saldo sem reserva no pedido** (descontar só ao pagar): dois pedidos ou uma contestação no meio poderiam usar o mesmo dinheiro. A reserva no ledger fecha isso.
- **Conta separada para "em repasse"**: o PRODUCT_SPEC já lista `creator_paid_out` entre as contas mínimas; usá-la como "em repasse" evita uma conta nova sem perder informação.

## Consequências

- Repasse real, conferência da chave no DICT e comparação do nome com a verificação de identidade dependem do provedor (D39) e da autorização do fundador.
- O extrato detalhado por pagamento no painel do criador fica para a T9, junto com as métricas.
- Pagamento excedente (T7) também é liberado no prazo; se for reembolsado depois, sai do disponível.
