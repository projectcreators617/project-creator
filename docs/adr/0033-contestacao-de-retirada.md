# ADR 0033: Contestação da retirada pelo criador

- **Status:** aceita
- **Data:** 2026-12-14
- **Contexto da tarefa:** Fase 5, T2 (PRODUCT_SPEC §15.2; pendência da ADR 0030)

## Contexto

O §15.2 garante ao criador contestar a retirada de um post, com revisão por outro moderador. A ADR 0030 deixou isso para depois e registrou que post retirado não voltava pela tela.

## Decisão

- **Onde:** Painel do criador → Moderação (`/criador/moderacao`) lista os posts retirados, com o motivo, e aceita uma contestação por retirada (`ModerationAppeal`, ligada à denúncia que retirou). Várias denúncias do mesmo post contam como uma retirada só.
- **Prazo:** `moderation.parameters.appealWindowDays` (padrão 14 dias, provisório), contado da decisão. Depois disso a tela mostra o prazo encerrado e a API devolve 409.
- **Quem decide:** moderação ou super administrador (`moderation.act`) em Administração → Contestações, com nota para o criador. Quem retirou o post vê a contestação, mas não decide: a API devolve 409 e um gatilho no banco recusa do mesmo jeito.
- **Efeito:** "devolver" volta o post para `PUBLISHED` se ele continua retirado e o criador não o apagou; "manter" não muda nada. O criador recebe a decisão e a nota por notificação.
- **Registro:** decidida, a contestação não muda nem é apagada (gatilhos). Auditoria: `moderation.appeal.created` e `moderation.appeal.decided`.

## Alternativas consideradas

- **Contestar advertências também:** a advertência não tira nada do ar, e o §15.2 fala da retirada. Fica para quando houver demanda.
- **Prazo fixo no código:** viola a regra de parâmetros vindos de configuração.

## Consequências

- O prazo de 14 dias é provisório e entra nas perguntas ao fundador.
- Direitos autorais com contranotificação e moderação preventiva continuam pendentes (§15.2).
