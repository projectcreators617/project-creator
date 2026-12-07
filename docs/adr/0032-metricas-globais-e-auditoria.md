# ADR 0032: Métricas da administração e auditoria somente leitura

- **Status:** aceita
- **Data:** 2026-12-13
- **Contexto da tarefa:** Fase 4, T5 (PRODUCT_SPEC §4.4, §12)

## Contexto

O §4.4 pede um dashboard de operação e crescimento e uma tela de auditoria somente leitura. O §12 define as métricas e manda excluir dados de teste.

## Decisão

**Métricas** (`GET /v1/admin/metrics?days=7|30|90&creator=@x&includeTest=`, toda a administração), num único serviço, globais ou de um criador:

| Métrica                        | Definição usada                                                              |
| ------------------------------ | ---------------------------------------------------------------------------- |
| Assinantes com acesso          | Assinaturas ACTIVE, PAST_DUE ou CANCELED_AT_PERIOD_END agora                 |
| Novas assinaturas              | Ativadas pela primeira vez no período (`activatedAt`)                        |
| Cancelamentos                  | Canceladas no período (`canceledAt`)                                         |
| Churn do mês                   | Expiradas no mês corrente ÷ com acesso no início do mês (pontos-base)        |
| MRR                            | Soma do valor mensal das assinaturas com acesso                              |
| GMV                            | Soma do bruto do ledger dos pagamentos confirmados no período                |
| Líquido dos criadores          | Soma do líquido do ledger no mesmo recorte                                   |
| Receita da plataforma          | Comissão do período menos a comissão de reembolsos e contestações do período |
| ARPU                           | GMV do período ÷ pagantes distintos no período                               |
| Criadores ativos, novas contas | Só na visão global                                                           |

Por padrão, dados de teste ficam de fora (§12). Como no sandbox tudo é teste, a tela tem "Incluir dados de teste", com aviso visível de que os números não são reais. A conversão do perfil (§12) fica de fora: visualizações de perfil ainda não são registradas.

**Auditoria** (`GET /v1/admin/audit`, só super administrador): filtro por começo da ação, e-mail de quem fez e id do item; 50 por página, mais recentes primeiro. Mostra antes e depois (que já nunca guardam senha, token ou documento) e IP. Restrita ao super administrador porque reúne IP e navegador de todos.

**Painel:** `/admin` passa a abrir a Visão geral, e o menu ganha Auditoria.

## Alternativas consideradas

- **Guardar métricas prontas (tabelas de resumo):** mais rápido em escala, mas duplicaria a verdade. Com o volume do MVP, consultar o ledger e as assinaturas na hora basta; revisar na Fase 5 (desempenho).

## Consequências

- Conversão do perfil depende de registrar visualizações agregadas (§12), em tarefa futura.
- O fuso usado para o "mês corrente" é o de São Paulo (UTC−3).
