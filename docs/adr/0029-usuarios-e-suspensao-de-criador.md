# ADR 0029: Usuários, suspensão e banimento no painel

- **Status:** aceita
- **Data:** 2026-12-12
- **Contexto da tarefa:** Fase 4, T2 (PRODUCT_SPEC §4.4, D53)

## Contexto

A administração precisava buscar contas, ver o essencial de cada uma e suspender ou banir com motivo. Para criador suspenso, a D53 diz: sem novas assinaturas, renovações canceladas e assinantes com acesso até o fim do período pago.

## Decisão

**Consulta** (`GET /v1/admin/users`, `GET /v1/admin/users/:id`, toda a administração): busca por nome, e-mail ou @, filtro por situação e só criadores, 30 por página. O detalhe mostra e-mail confirmado, 2FA, assinaturas em andamento, perfil de criador (situação, identidade, assinantes com acesso) e o histórico de situação, lido da auditoria.

**Mudança de situação** (`POST /v1/admin/users/:id/status`, permissão `moderation.act`, ADR 0028), sempre com motivo:

- Ninguém altera a própria conta nem a de um super administrador; conta da equipe só o super administrador altera; banimento só o super administrador desfaz.
- Suspender ou banir encerra todas as sessões (o login já recusava conta não ativa).
- Conta de criador: o perfil fica `SUSPENDED`. Reativar devolve `ACTIVE` (identidade verificada) ou `ONBOARDING`.
- Cada mudança vai para a auditoria (`admin.user.status.updated`) com situação antes e depois, do perfil também, e o motivo.

**D53 na assinatura:** novo evento `CREATOR_SUSPENDED` na máquina de estados. Ativa vira `CANCELED_AT_PERIOD_END` (acesso até o fim do período, nada mais cobrado); em atraso vira `EXPIRED` (o período não foi pago). Renovações Pix já geradas são canceladas no provedor. Uma assinatura por transação, depois da mudança da conta.

**Acesso ao conteúdo:** criador suspenso some do perfil, da busca e dos posts para todos, menos para quem tem assinatura aberta com ele; para esses, os posts continuam abrindo e o direito a cada exclusivo segue a mesma conferência de sempre.

## Alternativas consideradas

- **Suspensão só do perfil, sem mexer na conta:** não impediria o criador de entrar e operar. O §4.4 trata suspensão e banimento da conta; o perfil acompanha.
- **Esconder tudo do criador suspenso, inclusive dos assinantes:** contraria a D53.

## Consequências

- Assinantes ainda não recebem um aviso específico de que o criador foi suspenso; recebem o de fim de acesso quando o período termina.
- Reembolso proporcional em violação grave (D53) continua manual, pelo Financeiro.
- Cobrança inicial pendente no momento da suspensão não é cancelada: se for paga, a assinatura ativa e precisa de reembolso manual.
