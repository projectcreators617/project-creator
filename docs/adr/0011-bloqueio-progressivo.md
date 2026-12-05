# 0011 — Bloqueio progressivo de autenticação

- Status: aceita
- Data: 2026-12-05

## Contexto

PRODUCT_SPEC §6.2 pede rate limiting **e bloqueio progressivo** em login, cadastro, recuperação de senha, 2FA e verificação de e-mail.

O rate limit por rota (ADR 0005, 0008) conta só por IP, fica em memória e não cresce com a insistência. Ele não protege uma conta de tentativas vindas de muitos IPs.

## Decisão

Os bloqueios ficam na tabela `AuthThrottle`:

- **Chave:** HMAC-SHA256 do valor com rótulo do escopo. Nunca o e-mail ou o IP em texto.
- **Bloqueio:** começa ao atingir o limite e **dobra a cada nova falha**, até um teto.
- **Contagem:** a atualização trava a linha (`SELECT ... FOR UPDATE`) para requisições simultâneas não perderem contagem.
- **Resposta:** quem está bloqueado recebe 429 com `Retry-After`, **antes** de a senha ou o código serem conferidos.
- **Auditoria:** cada bloqueio que começa gera `auth.throttle.locked`, com escopo, falhas e duração. Nunca guarda a chave nem o valor.

| Escopo                 | Conta o quê                                                                | Limite | 1º bloqueio | Teto | Zera após |
| ---------------------- | -------------------------------------------------------------------------- | ------ | ----------- | ---- | --------- |
| `login:account`        | Senha errada para um e-mail (também a senha atual errada em ações logadas) | 5      | 1 min       | 1 h  | 24 h      |
| `login:ip`             | Senha errada vinda do mesmo IP, em qualquer conta                          | 30     | 5 min       | 1 h  | 1 h       |
| `two_factor:account`   | Código de 2FA errado (login, ativação, desativação, novos códigos)         | 5      | 1 min       | 1 h  | 24 h      |
| `token:ip`             | Link inválido (confirmar e-mail, redefinir senha, confirmar novo e-mail)   | 10     | 5 min       | 1 h  | 1 h       |
| `email:verification`   | E-mails de confirmação por destinatário                                    | 3      | 15 min      | 6 h  | 1 h       |
| `email:password_reset` | E-mails de redefinição por destinatário                                    | 3      | 15 min      | 6 h  | 1 h       |
| `email:account_exists` | Avisos de "já tem conta" por destinatário                                  | 2      | 1 h         | 24 h | 24 h      |

### Como cada caso se comporta

- **E-mail sem conta é bloqueado igual a um com conta.** O bloqueio não revela quais contas existem.
- **Senha certa zera o contador da conta.** O contador do IP não zera.
- **Limites de e-mail não mudam a resposta.** Acima do limite, a API responde igual (202) e simplesmente não envia. Isso impede usar a plataforma para lotar a caixa de alguém, sem revelar nada.
- **IPv6 é agrupado por bloco /64**, o mesmo critério do `@fastify/rate-limit`. Sem isso, um atacante trocaria de endereço dentro do próprio bloco para escapar do bloqueio. IPv4 mapeado em IPv6 (`::ffff:a.b.c.d`) vira IPv4.
- **Os parâmetros ficam numa tabela no código** (`THROTTLE` em `throttle.service.ts`). São de segurança, não financeiros. Se for preciso ajustar em produção sem deploy, dá para movê-los para `PlatformSetting`.
- **O segredo do HMAC é o `CSRF_SECRET`, com rótulo de domínio próprio.** Assim não é preciso criar mais um segredo. Trocar esse segredo zera todos os bloqueios, o que é aceitável.

### Auditoria dos eventos de autenticação

Ações registradas:

- **Cadastro e e-mail:** cadastro (novo e e-mail existente), confirmação e reenvio.
- **Login:** sucesso (com o método: senha, TOTP ou código de recuperação), falha, conta indisponível, 2FA pendente e 2FA errada.
- **Sessões:** logout e encerramento de sessões.
- **Senha:** pedido de redefinição, redefinição e troca.
- **Troca de e-mail:** pedido e troca.
- **2FA:** início, ativação, desativação e novos códigos.
- **Bloqueios.**

Há um teste que percorre os fluxos e confirma que nenhum registro contém e-mail, senha, token ou cookie de sessão.

## Consequências

- **Risco aceito:** alguém pode bloquear a conta de outra pessoa errando a senha de propósito. A mitigação: o bloqueio começa curto (1 min) e tem teto de 1 h, a redefinição de senha continua funcionando e quem já está logado não é afetado.
- A tabela `AuthThrottle` cresce com o tempo. Uma limpeza periódica das linhas antigas (`updatedAt` mais velho que 30 dias) deve entrar quando houver tarefas agendadas no worker.
- Os testes usam um bloco IPv6 aleatório por requisição. Assim, bloqueios gravados por execuções anteriores no banco de teste nunca interferem: a suíte passou duas vezes seguidas.
