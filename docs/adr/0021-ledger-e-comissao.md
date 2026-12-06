# 0021 — Ledger de partidas dobradas e comissão

- Status: aceita
- Data: 2026-12-06

## Contexto

A Fase 3 exige ledger imutável de partidas dobradas (PRODUCT_SPEC §10.5), divisão gravada de cada pagamento (§10.6) e comissão global e por criador com histórico (D30). O provedor de pagamento (D39) ainda não foi escolhido, então esta parte não pode depender dele.

## Decisão

**Comissão (`CommissionRule`).**

- Uma regra por mudança, só inserção: nada é editado nem apagado (gatilhos no banco).
- Regra global e exceções por criador, em pontos-base (1500 = 15%), de 0 a 10000.
- Vale a regra mais recente com `effectiveFrom` até a data do pagamento: a do criador, se houver e não for nula; senão a global. Exceção nula = "volta à global".
- O seed:base cria a regra inicial de 15% (D30, provisória) só se ainda não houver regra global.
- A administração consulta; só `SUPER_ADMIN` altera (§4.4: configurações), sempre com motivo, confirmação na tela e auditoria (`commission.global.updated`, `commission.creator.updated`, `commission.creator.cleared`).
- A mudança vale a partir do momento em que é salva. Pagamentos anteriores não mudam, porque cada um grava a regra e o percentual que usou.

**Ledger.**

- `LedgerAccount`: uma conta por tipo (e por criador, nas contas de saldo). O código é derivado (`provider_clearing`, `creator_pending:<id>`) e conferido por CHECK, garantindo uma única conta por tipo e criador.
- `LedgerTransaction`: um fato financeiro com chave de idempotência única. Repetir a mesma operação devolve o que já foi gravado; duas tentativas simultâneas com a mesma chave esperam uma pela outra (trava de transação do PostgreSQL).
- `LedgerEntry`: valor em centavos inteiros, nunca zero. Convenção: positivo = débito, negativo = crédito. Contas de saldo do criador são de crédito; o saldo exibido é o oposto da soma.
- **O banco garante a partida dobrada.** Gatilhos adiados para o COMMIT recusam transação com menos de dois lançamentos, com soma diferente de zero ou pagamento sem divisão. Outro gatilho recusa lançamento novo numa transação já gravada.
- Nada muda nem some: UPDATE, DELETE e TRUNCATE bloqueados. Correção é estorno (`REVERSAL`), que espelha os lançamentos do original. Cada transação só pode ser estornada uma vez (`reversesId` único).

**Pagamento confirmado.** Os lançamentos são:

| Conta                  | Valor                               |
| ---------------------- | ----------------------------------- |
| `provider_clearing`    | + bruto (a receber do provedor)     |
| `provider_fees`        | − taxa real informada pelo provedor |
| `platform_revenue`     | − comissão                          |
| `creator_pending:<id>` | − líquido do criador                |

A divisão fica em `RevenueSplit`: bruto, taxa, percentual, comissão, líquido e a regra usada. CHECKs no banco conferem que bruto = taxa + comissão + líquido e que a comissão é o percentual arredondado para baixo (D32). Taxa ou comissão zero não viram lançamento.

## Consequências

- O invariante "soma de todos os lançamentos = 0" vale por construção e tem teste.
- A lógica fica pronta para o adaptador de pagamento (T4/T5) só chamar `recordPaymentCapture` na mesma transação que confirma o pagamento.
- Liberação de saldo (D33), repasses, reembolsos e chargebacks entram nas próximas tarefas como novos tipos de transação (`LedgerTransactionKind`), sem mudar o modelo.
- Uma correção na função de conferência entrou como migration própria (`20261206211000_ledger_check_fix`) porque a primeira versão já tinha sido aplicada no banco local; nenhum banco foi recriado.
