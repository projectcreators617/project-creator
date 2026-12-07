# ADR 0035: Cadastro só para convidados no lançamento controlado

- **Status:** aceita
- **Data:** 2026-12-16
- **Contexto da tarefa:** Fase 6 (PRODUCT_SPEC §21: "lançamento para grupo convidado")

## Contexto

A Fase 6 abre a plataforma para um grupo convidado antes do público geral. Criadores já entram só por convite ou candidatura (D07); faltava controlar quem cria conta como assinante.

## Decisão

- **Chave:** flag `signup_invite_only` (`FeatureFlag`), desligada por padrão. Desligada, nada muda.
- **Lista:** `SignupInvite`, um e-mail normalizado por linha, com observação e quem convidou. Retirar o convite marca `revokedAt`; convidar de novo reativa.
- **Cadastro:** com a flag ligada, `POST /auth/register` recusa e-mail fora da lista com erro no campo de e-mail. A conferência vem antes de procurar a conta, então quem tem conta e não está na lista recebe a mesma resposta: a recusa não revela contas. Login, recuperação de senha e contas existentes não mudam.
- **Quem decide:** só super administrador (`settings.manage`, com 2FA), em Administração → Acesso. Ligar e desligar exige motivo. Auditoria: `access.invite_only.updated` (antes, depois e motivo), `access.invites.added` (contagens, sem os e-mails) e `access.invite.revoked`.
- **Aviso às pessoas:** nenhum e-mail é enviado pela plataforma ao convidar. O fundador avisa pelo canal que preferir; e-mail de convite pode entrar quando o provedor de e-mail (D65) e o texto estiverem definidos.

## Alternativas consideradas

- **Código de convite no cadastro:** mais um campo e um segredo para distribuir. A lista por e-mail resolve o grupo pequeno do lançamento.
- **Bloquear também o login de quem não está na lista:** atrapalharia contas de teste e da equipe e não protege nada a mais.

## Consequências

- O fundador decide quando fechar e abrir o cadastro, sem deploy.
- Na abertura ao público, basta desligar a flag; a lista fica como histórico.
