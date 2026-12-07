# ADR 0027: Antifraude básico, métricas e extrato do criador

- **Status:** aceita
- **Data:** 2026-12-10
- **Contexto da tarefa:** Fase 3, T9 (PRODUCT_SPEC §10.10, §11)

## Contexto

Faltavam, para fechar a Fase 3, sinais simples de fraude, números para o criador acompanhar o próprio negócio e o extrato por pagamento prometido na ADR 0026. O provedor real (D39) não foi escolhido, então nada disso pode depender dele.

## Decisão

**Limites em configuração.** `risk.parameters` (PlatformSetting separado de `finance.parameters`, criado pelo seed:base sem sobrescrever o que existe): cartões recusados por hora no checkout, recusas por dia para alerta, idade de "conta nova", assinaturas de contas novas por dia, mínimo de contestações e taxa de contestação (em pontos-base).

**Bloqueio no checkout.** Antes de cobrar no cartão, conta as cobranças recusadas do assinante na última hora; passou do limite, responde 409 com mensagem clara. Pix não entra: não há recusa de cartão a contar.

**Alertas, não bloqueios.** Job `risk-scan` (a cada hora) procura três padrões e abre um alerta na conciliação (ADR 0025), com chave de deduplicação por dia ou mês:

| Tipo                        | Quando                                                       |
| --------------------------- | ------------------------------------------------------------ |
| `CARD_DECLINES`             | um assinante com muitas recusas no dia                       |
| `NEW_ACCOUNT_SUBSCRIPTIONS` | um criador com muitas assinaturas de contas novas no dia     |
| `CHARGEBACK_RATE`           | um criador com contestações acima do mínimo e da taxa no mês |

Quem decide é a administração, na tela de Financeiro que já existe. Nenhuma conta é suspensa automaticamente.

**Métricas** (`GET /v1/me/creator/metrics?days=7|30|90`): assinantes ativos, novos e cancelados no período, bruto, taxa, comissão, líquido e devolvido (somados dos pagamentos confirmados e do ledger, nunca de valores guardados à parte), posts publicados e crescimento dos últimos 6 meses. Diz se inclui dados de teste.

**Extrato** (`GET /v1/me/creator/statement`): lançamentos do ledger nas contas do criador, 30 por página com cursor, cada um com tipo, valor e o pagamento ou repasse de origem. Só o próprio criador vê.

**Demonstração.** O `seed:demo` assina três criadores fictícios com a conta de assinante fictícia, pelo simulador e pelo mesmo caminho do checkout, para as telas terem números. Roda só com o simulador e não repete.

## Alternativas consideradas

- **Bloquear automaticamente** contas suspeitas: com regras tão simples, o risco de barrar gente honesta é alto. Fica o alerta para decisão humana.
- **Tabela própria de alertas de risco:** a fila de conciliação já tem estado, responsável e resolução auditada; reaproveitar evita uma segunda tela.

## Consequências

- Antifraude do provedor (análise de cartão, 3-D Secure) depende da escolha do provedor (D39).
- Os limites iniciais são provisórios e o fundador pode ajustá-los.
