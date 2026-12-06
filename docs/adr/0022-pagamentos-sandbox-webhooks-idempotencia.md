# 0022 — Provedor de pagamento, simulador, webhooks e idempotência

- Status: aceita
- Data: 2026-12-06

## Contexto

A §10.2 pede uma interface `PaymentProvider` e primeiro um simulador com cenários (aprovado, recusado, atrasado, webhook duplicado, webhook fora de ordem). A §10.8 pede webhooks assinados, sem duplicidade, processados em fila, sem regredir estado, e chave de idempotência em toda criação. O provedor real (D39) ainda não foi escolhido, então nada pode depender dele.

## Decisão

**Interface** (`apps/api/src/providers/payments`): criar cobrança Pix e de cartão, cancelar, consultar, listar para conciliação, validar e traduzir aviso. Ficam para quando forem usadas: reembolso e chargeback (T7, feitos: [ADR 0025](0025-reembolso-contestacao-e-conciliacao.md)), repasse (T8) e cobrança recorrente de cartão (T6). Cartão só chega como token gerado no navegador pelo SDK do provedor; nenhum dado de cartão passa ou fica na plataforma.

**Simulador (`SandboxPaymentProvider`).**

- Guarda o "lado do provedor" na tabela `SandboxCharge`.
- Cobra taxas FICTÍCIAS configuráveis (`payments.sandbox`): não são as de nenhum provedor.
- Assina os avisos com HMAC-SHA256 (`t=<unix>,v1=<hex>` sobre `<t>.<corpo>`) usando `PAYMENTS_SANDBOX_WEBHOOK_SECRET`, gerado por `pnpm setup:env`.
- Entrega os avisos pelo mesmo caminho do endpoint de webhook.
- No cartão, o token decide o resultado (`tok_sandbox_approve`, `_decline`, `_pending`).
- Todo registro sai com `isTest = true`.

**Cobrança (`Payment`).**

- Estados: `PENDING`, `CONFIRMED`, `FAILED`, `EXPIRED` e `CANCELED`.
- O estado só muda pelo que o provedor confirma: resposta da criação, aviso validado ou consulta.
- Regras:
  - Pendente vai para qualquer estado final.
  - Confirmado nunca volta.
  - Aviso mais antigo que o último aplicado é ignorado.
  - Valor divergente nunca é aplicado.
  - Dinheiro que entra depois de expirar, cancelar ou recusar é aplicado e marcado `lateConfirmation` (a assinatura decide na T5/T7).
- A confirmação grava a taxa real informada e os lançamentos do ledger na mesma transação. CHECK no banco: não existe cobrança confirmada sem lançamentos.
- A cobrança nunca é apagada.

**Avisos (`WebhookEvent`)** — `POST /v1/webhooks/payments/:provider`:

1. Corpo cru, limite de 64 KB, sem sessão nem CSRF: quem autentica é a assinatura.
2. Assinatura ausente, adulterada, de outro segredo ou com mais de 5 minutos: resposta 401 e registro `REJECTED` (sem o corpo, só o tamanho).
3. Válido: guardado uma vez por (provedor, id do evento). O job da fila é criado na mesma transação e a resposta é 200. Repetido: 200 sem fazer nada.
4. O worker trava o aviso e a cobrança, aplica e marca `PROCESSED` ou `IGNORED` com o motivo. Já processado não é aplicado de novo.
5. O conteúdo recebido não muda nem é apagado (gatilho).

**Idempotência da nossa API** (`shared/idempotency.ts`):

- Cabeçalho `Idempotency-Key` obrigatório nas criações que usam o recurso. Agora: criação de plano. A seguir: o checkout.
- Guardado por usuário + rota + chave, com hash do corpo.
- Repetir devolve a resposta guardada com `idempotent-replayed: true`. Mesma chave com outro corpo: 409. Em andamento: 409.
- Só respostas de sucesso ficam guardadas (24 h); depois de erro, a mesma chave pode ser usada de novo.
- O site gera uma chave por tentativa de criação. O proxy do site repassa os dois cabeçalhos.
- Chamadas ao provedor também levam chave (`payment:<id>`).

## Consequências

- O checkout (T5) só precisa chamar `createCharge` e ligar a cobrança à assinatura.
- O adaptador real, quando D39 for decidido, implementa a mesma interface e confere a assinatura conforme a documentação oficial do provedor.
- Faltam: a limpeza periódica das chaves vencidas (hoje vencida vale como nova) e a tela de avisos com falha (fila morta, Fase 4).
