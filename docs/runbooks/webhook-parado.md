# Webhook parado

Os avisos do provedor de pagamento (`POST /v1/webhooks/payments/:provider`) não chegam ou não são processados. Detalhes do fluxo em [PAYMENTS.md](../PAYMENTS.md) e na [ADR 0022](../adr/0022-pagamentos-sandbox-webhooks-idempotencia.md).

## Sintomas

- Assinantes pagam e a assinatura continua pendente.
- Administração → Jobs com falha mostra `payment-webhook` acumulando.
- A conciliação diária abre divergências de "aviso perdido" em série.

## Confirmar

1. `GET /ready` responde 200? Se não, o problema é banco ou fila: siga [Provedor fora do ar](provedor-fora-do-ar.md) ou [Restaurar backup](restaurar-backup.md).
2. Últimos avisos recebidos (somente leitura):
   ```sql
   SELECT status, count(*), max("receivedAt")
   FROM "WebhookEvent"
   WHERE "receivedAt" > now() - interval '6 hours'
   GROUP BY status;
   ```
   - **Nenhum recente:** o provedor não está entregando (endereço, DNS, firewall ou o provedor parado).
   - **Muitos `REJECTED`:** assinatura inválida. O segredo do webhook mudou de um lado só (veja a nota do evento).
   - **`RECEIVED` parados:** chegam, mas o worker não processa.
3. Worker vivo? Nos logs, procure `"process":"worker"` recentes. Sem nenhum: o worker caiu (veja o erro de início).

## Conter

- O dinheiro não se perde: cada cobrança fica no provedor. Não marque nada à mão como pago.
- Se o worker caiu, os jobs esperam na fila e são processados quando ele volta.

## Corrigir

| Causa                       | Ação                                                                                                                                                                                                    |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Worker caído                | Corrija o erro de início e reinicie o worker **(depende da hospedagem)**. Os `RECEIVED` são processados na sequência.                                                                                   |
| Segredo divergente          | Confira o segredo cadastrado no painel do provedor e a variável do ambiente; corrija o lado errado. Os rejeitados não voltam: o provedor reenvia ou a conciliação aplica.                               |
| Provedor não entrega        | Confira o endereço cadastrado no provedor e o status público dele. Enquanto isso, rode **Administração → Financeiro → Conferir agora** (conciliação): ela consulta o provedor e aplica o aviso perdido. |
| Jobs falhando repetidamente | Leia o erro em Administração → Jobs com falha, corrija a causa e use **Reenviar**.                                                                                                                      |

## Depois

- Rode a conciliação de novo e confirme zero divergências abertas de "aviso perdido".
- Assinaturas que ficaram pendentes por mais que `firstPaymentExpiryHours` podem ter expirado: confira caso a caso na conciliação antes de qualquer reembolso.
- Registre no relatório quantas cobranças atrasaram e por quanto tempo.
