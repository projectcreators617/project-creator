# ADR 0030: Moderação das denúncias e advertências

- **Status:** aceita
- **Data:** 2026-12-13
- **Contexto da tarefa:** Fase 4, T3 (PRODUCT_SPEC §15.2, §15.3)

## Contexto

Desde a Fase 2 as denúncias chegavam numa fila só de leitura. O §15.2 pede ações com motivo, responsável e aviso ao afetado, e advertências acumuladas com limite configurável.

## Decisão

**Decisão por denúncia** (`POST /v1/admin/reports/:id/decision`, permissão `moderation.act`, ADR 0028), com motivo obrigatório:

| Ação          | Efeito                                                                                                                                                                |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DISMISS`     | Denúncia encerrada sem ação.                                                                                                                                          |
| `REMOVE_POST` | Post vira `REMOVED_BY_MODERATION` (some para todos, preservado como evidência); pode também advertir. As outras denúncias abertas do mesmo post são resolvidas junto. |
| `WARN`        | Advertência ao criador, sem retirar conteúdo.                                                                                                                         |

A denúncia guarda a ação, a nota, quem decidiu e quando (CHECK no banco: decisão completa ou nenhuma). Decidida, não muda mais (409).

**Advertências** (`CreatorWarning`): só inserção (gatilho recusa alterar ou apagar), ligadas à denúncia de origem. Ao chegar a `moderation.parameters.warningsAlertThreshold` (padrão 3, provisório), o painel recomenda avaliar a suspensão; a decisão continua humana, em Usuários (ADR 0029).

**Avisos:** o criador recebe o motivo quando um post é retirado e quando é advertido. Quem denunciou com conta recebe só o resultado (sem a nota interna). Tudo vai para a auditoria (`moderation.report.decided`).

**Ocultar e remover:** no MVP são a mesma ação (retirar do ar e preservar). Suspensão e banimento são ações sobre a conta, já existentes em Usuários.

## Alternativas consideradas

- **Suspensão automática no limite de advertências:** regra simples demais para tirar alguém do ar sem olhar o caso. Fica a recomendação.
- **Status separado para "oculto":** não traria efeito diferente de "retirado" enquanto não houver contestação.

## Consequências

- Contestação da retirada pelo criador (revisada por outro moderador), direitos autorais com contranotificação e moderação preventiva ficam para depois do MVP do painel.
- Post retirado não volta pela tela; restaurar exige uma nova tarefa (junto com a contestação).
