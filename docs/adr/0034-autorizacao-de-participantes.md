# ADR 0034: Autorização de quem aparece no conteúdo

- **Status:** aceita
- **Data:** 2026-12-16
- **Contexto da tarefa:** Fase 6 (PRODUCT_SPEC §15.1; achado M4 do relatório de segurança da Fase 5)

## Contexto

O §15.1 exige que toda pessoa identificável no conteúdo seja maior de idade e tenha autorizado o uso da imagem, com o fluxo completo antes de abrir para conteúdo sensível. `ParticipantConsent` existia no banco desde a Fase 1, sem uso. A conferência por documento e prova de vida depende do provedor de verificação (D66), ainda não escolhido.

## Decisão

- **Registro:** o criador registra cada pessoa em Painel → Pessoas autorizadas (`/criador/pessoas`), com o nome e duas declarações obrigatórias: a pessoa tem 18 anos ou mais e autorizou o uso da imagem. A tela orienta a guardar a autorização assinada.
- **No post:** todo post declara quem aparece (`Post.people`): `NO_OTHERS` (só quem cria, ou ninguém identificável; padrão) ou `WITH_PARTICIPANTS`. Com outras pessoas, a publicação, o agendamento e a volta do arquivo exigem ao menos uma autorização ativa ligada (`PostParticipant`). O rascunho pode ficar sem.
- **Revogação:** quando a pessoa pede para sair, o criador revoga. Posts publicados com ela vão para o arquivo; agendados voltam a rascunho. Não voltam ao ar enquanto a autorização revogada estiver ligada, e ela não pode ser ligada de novo: uma nova autorização exige novo registro.
- **Prova:** a autorização nunca é apagada e só muda para registrar a revogação, uma vez (`participant_consent_guard`). O banco também recusa ligar a um post autorização de outro criador ou revogada (`post_participant_guard`).
- **Quem vê os nomes:** só o próprio criador e a moderação (na fila de denúncias, junto do post). A leitura pública do post e quem denunciou nunca veem. A auditoria (`participant.created`, `participant.revoked`) guarda só o id.

## Alternativas consideradas

- **Upload do termo assinado agora:** guardaria documento de terceiros sem conferência e sem provedor. Fica para quando a D66 for decidida (`documentReference` já existe no modelo).
- **Apagar posts na revogação:** destrói evidência que a moderação pode precisar. Arquivar tira do ar e preserva.
- **Exigir a declaração explícita em todo post via API:** quebraria integrações e dados existentes. A API assume `NO_OTHERS` quando o campo falta; a tela sempre mostra a escolha.

## Consequências

- O achado M4 fica resolvido no que não depende de provedor. Falta, com a D66, conferir documento e idade de cada pessoa.
- Na exclusão da conta do criador, as autorizações ficam como prova (D72, provisória), como os registros de moderação.
- A moderação passa a ver, numa denúncia de post, quem o criador declarou que aparece.
