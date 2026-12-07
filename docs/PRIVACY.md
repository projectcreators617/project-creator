# Privacidade e dados pessoais (LGPD)

Mapa inicial dos dados pessoais tratados na Fase 1A (PRODUCT_SPEC §14). Ele cresce a cada fase.

> **Status: rascunho técnico.** As bases legais e os prazos são propostas da engenharia e precisam ser validados pelo jurídico. O encarregado de dados e o e-mail de contato ainda não foram definidos (DECISIONS D71), nem os prazos de retenção (D72). As páginas de Termos e Privacidade do site são rascunhos marcados como não válidos juridicamente.

## Mapa de dados

| Dado                                                              | Finalidade                                                                      | Base legal proposta (LGPD art. 7º)                              | Onde fica                                                                      | Quem acessa                                                        | Retenção                                                       |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------ | -------------------------------------------------------------- |
| E-mail                                                            | Login, confirmação de conta, alertas de segurança                               | Execução de contrato (V)                                        | `User.email`                                                                   | O próprio usuário; admins (Fase 4)                                 | Enquanto a conta existir; anonimizado na exclusão (D72)        |
| Senha                                                             | Autenticação                                                                    | Execução de contrato (V)                                        | `User.passwordHash`, só o hash argon2id                                        | Ninguém: a senha não pode ser recuperada                           | Enquanto a conta existir                                       |
| Nome de exibição                                                  | Identificar o usuário na plataforma                                             | Execução de contrato (V)                                        | `User.displayName`                                                             | O próprio usuário; outros usuários verão o nome nas próximas fases | Enquanto a conta existir; anonimizado na exclusão              |
| Data de nascimento                                                | Garantir que só maiores de 18 anos usam a plataforma                            | Obrigação legal (II), proteção de menores (ECA Digital)         | `User.birthDate`                                                               | O próprio usuário; admins (Fase 4)                                 | Enquanto a conta existir                                       |
| Aceite de termos, privacidade e maioridade                        | Provar o aceite, com versão e data                                              | Obrigação legal (II) e exercício regular de direitos (VI)       | `ConsentRecord`, com IP e navegador                                            | Admins (Fase 4)                                                    | Mantido mesmo após a exclusão da conta, pelo prazo legal (D72) |
| Sessões: IP, navegador, último acesso                             | Manter o usuário conectado; permitir que ele veja e encerre as próprias sessões | Execução de contrato (V) e legítimo interesse em segurança (IX) | `Session`                                                                      | O próprio usuário (lista de sessões)                               | Até expirar ou ser encerrada; limpeza automática pendente      |
| Segredo de 2FA e códigos de recuperação                           | Segunda etapa de login                                                          | Execução de contrato (V)                                        | `TwoFactorSecret`, cifrado com AES-256-GCM; `RecoveryCode`, só o hash          | Ninguém em texto: o segredo só é mostrado ao usuário na ativação   | Até a 2FA ser desativada                                       |
| Tokens de link (confirmar e-mail, redefinir senha, trocar e-mail) | Comprovar acesso ao e-mail                                                      | Execução de contrato (V)                                        | Tabelas `*Token`, só o hash. O novo e-mail fica em `EmailChangeToken.newEmail` | Ninguém                                                            | Válidos por 1 a 48 h; limpeza automática pendente              |
| Registros de auditoria: ator, ação, IP, navegador                 | Segurança, investigação de incidentes, prova de ações                           | Legítimo interesse (IX) e exercício regular de direitos (VI)    | `AuditLog`, só inserção e sem senhas ou tokens                                 | Admins com permissão de auditoria (Fase 4)                         | A definir com o jurídico (D72); nunca apagado por usuário      |
| Contadores de bloqueio                                            | Impedir força bruta                                                             | Legítimo interesse em segurança (IX)                            | `AuthThrottle`, com HMAC no lugar do e-mail e do IP                            | Ninguém                                                            | Zera em 1 a 24 h; limpeza automática pendente                  |
| IP e navegador nos logs da aplicação                              | Diagnóstico e segurança                                                         | Legítimo interesse (IX)                                         | Saída de log do servidor. E-mails, tokens, cookies e senhas são removidos      | Equipe técnica                                                     | Conforme a hospedagem (Fase 6)                                 |
| Conteúdo dos e-mails na fila                                      | Entregar e-mails transacionais                                                  | Execução de contrato (V)                                        | Fila `pgboss`, cifrado com AES-256-GCM                                         | Ninguém em texto                                                   | Removido 1 dia após o envio; falhas ficam 30 dias              |

| Nome de quem aparece no conteúdo (terceiros) | Provar a autorização de uso de imagem (§15.1) | Exercício regular de direitos (VI) e obrigação legal (II) | `ParticipantConsent`, sem documento | O criador que registrou; moderação (na denúncia do post) | Mantido como prova, também após revogação ou exclusão (D72) |
| E-mails convidados para o lançamento | Permitir o cadastro durante o lançamento controlado | Legítimo interesse (IX) | `SignupInvite` | Super administradores | Até a abertura ao público; depois, a definir (D72) |

## Cookies

| Cookie                                               | Tipo      | Para quê        | Duração                        |
| ---------------------------------------------------- | --------- | --------------- | ------------------------------ |
| `__Host-pc_session` (`pc_session` no ambiente local) | Essencial | Manter a sessão | Até 30 dias, ou 7 dias sem uso |

Não há cookies de análise, publicidade ou terceiros. Por isso não há banner de cookies (PRODUCT_SPEC §14).

## Minimização

- O cadastro pede só e-mail, senha, nome de exibição e data de nascimento.
- CPF, dados bancários e documentos só serão pedidos a criadores, quando forem necessários (KYC e repasses, Fases 2 e 3). Ficarão cifrados no nível da aplicação.
- Assinantes vão aparecer para o criador apenas pelo nome de exibição.

## Cópia dos dados (Fase 5)

Em Conta → Privacidade o titular pede uma cópia de tudo o que a plataforma guarda sobre ele. Um job gera dois arquivos no armazenamento privado: JSON completo e resumo em texto. O titular é avisado por e-mail e baixa pelo painel, logado, com link assinado de 5 minutos. Os arquivos são apagados depois do prazo de `privacy.parameters.exportRetentionDays` (7 dias); um novo pedido só depois de `exportCooldownHours` (24 h). Ficam de fora segredos (hash de senha, tokens, 2FA) e dados de recebimento completos (só a versão mascarada). Pedido e download ficam na auditoria.

## Correção (Fase 5)

Em Conta → Corrigir dados pessoais, com a senha: nome de exibição e data de nascimento (continua exigindo 18 anos ou mais). Criador com identidade verificada corrige a data pelo suporte, porque ela precisa bater com a verificação. E-mail e senha têm telas próprias. A auditoria (`account.profile.updated`) guarda só quais campos mudaram, sem os valores.

## Exclusão da conta (Fase 5)

Em Conta → Privacidade, com senha, código da verificação em duas etapas (se ativa) e a palavra EXCLUIR. A conta não é apagada fisicamente: nome, e-mail e data de nascimento são substituídos, a senha deixa de valer, sessões são encerradas (sem IP nem navegador guardados), tokens, 2FA, favoritos e notificações são apagados, e as cópias de dados pendentes somem. Assinaturas do titular deixam de renovar. Se for criador: posts, planos e mídia saem do ar, o perfil fica fechado com o @ reservado e os assinantes mantêm o acesso até o fim do período pago. Ficam: registros financeiros (pagamentos, ledger, repasses e dados de recebimento cifrados), aceites de termos, auditoria e posts retirados pela moderação (evidência, §15), conforme D72 (provisória). Recusada para a equipe administrativa e para criador com saldo pendente, disponível ou repasse em andamento.

## Limpeza automática (Fase 5)

Um job diário (03:50) apaga: sessões encerradas ou vencidas há mais de 30 dias; links de confirmação, redefinição e troca de e-mail usados ou vencidos há mais de 7 dias; contadores de bloqueio de login sem atividade há 2 dias (fora de bloqueio ativo); chaves de idempotência vencidas.

## Backups (Fase 5)

Backups do banco guardam os dados como estavam no dia: uma conta excluída continua neles até o backup vencer pela retenção (proposta: 30 diários e 12 mensais, a confirmar). Restaurar um backup refaz a exclusão das contas excluídas depois dele, pela auditoria (`privacy.account.deleted`). Procedimento em [restaurar backup](runbooks/restaurar-backup.md).

## Ainda não implementado

- **Encarregado de dados e canal de contato** (D71), exibidos na Política de Privacidade.
- **Textos legais finais**, revisados pelo jurídico (Fase 6).
