# 0009 — Recuperação de senha, troca de senha e de e-mail, alertas de segurança

- Status: aceita
- Data: 2026-12-05

## Contexto

PRODUCT_SPEC §6.2 pede:

- recuperação de senha com token de uso único, validade curta, guardado como hash, e resposta que não revele se o e-mail existe;
- troca de senha que encerre as outras sessões;
- alertas por e-mail em novo dispositivo, troca de senha e troca de e-mail.

## Decisão

### Recuperação de senha

- `POST /v1/auth/password/forgot` responde sempre **202** com a mesma mensagem.
- Só contas ativas recebem o link `/redefinir-senha#token=...`.
- O link vale **60 minutos** (`PASSWORD_RESET_TTL_MINUTES`). Um novo pedido anula os anteriores.
- `POST /v1/auth/password/reset` valida a força da senha **antes** de consumir o token. Uma senha fraca não gasta o link.
- Ao redefinir:
  - **todas** as sessões são encerradas, inclusive a do navegador atual;
  - o e-mail passa a contar como confirmado, porque o link chegou a ele;
  - um alerta é enviado.

### Troca de senha (logado)

- Exige a senha atual. A nova precisa ser diferente e passar na mesma política de senha do cadastro.
- A sessão atual continua. As **outras** são encerradas.
- Links de redefinição pendentes são anulados. Um alerta é enviado.
- Senha atual errada é um erro de validação no campo (400). Não usamos 401 aqui: o frontend entenderia que a pessoa saiu da conta.

### Troca de e-mail

**Pedido** (`POST /v1/auth/email/change`):

- Exige a senha atual.
- O novo endereço recebe um link `/confirmar-novo-email#token=...`, válido por 24 h (`EMAIL_CHANGE_TTL_HOURS`).
- O endereço atual recebe um aviso, com o novo e-mail **mascarado** (`re***@dominio`).
- Até a confirmação, nada muda.

**Se o novo e-mail já tem conta:** a resposta é a mesma e **nada é enviado** a ele, para a troca não servir para descobrir contas. O dono da conta atual ainda recebe o aviso do pedido.

**Confirmação** (`POST /v1/auth/email/confirm`):

- Troca o e-mail e marca como confirmado.
- Anula links pendentes que foram para o endereço antigo.
- Avisa o endereço antigo.
- Se outra conta passou a usar o endereço nesse meio tempo, o link deixa de valer. Isso inclui a corrida tratada pela restrição de unicidade do banco.

**Sessões:** a troca de e-mail não encerra sessões. A senha não mudou, e quem confirma comprovou acesso ao novo endereço.

### Alerta de novo dispositivo

No login, a API compara o `User-Agent` com as **50 sessões mais recentes** da conta. Se nenhuma bate, um alerta é enviado com a descrição do navegador e do sistema (ex.: "Firefox no macOS") e o horário de Brasília.

O primeiro login da conta não gera alerta. Essa heurística é simples de propósito: ela não identifica o aparelho com certeza, só avisa quando aparece um navegador diferente dos já usados.

### Rate limit por rota (por IP)

| Rota                  | Limite               |
| --------------------- | -------------------- |
| Esqueci a senha       | 5 por hora           |
| Redefinir senha       | 10 a cada 15 minutos |
| Trocar senha          | 10 a cada 15 minutos |
| Pedir troca de e-mail | 5 por hora           |
| Confirmar novo e-mail | 20 por minuto        |

## Consequências

- O frontend (tarefa 11) precisa das páginas `/redefinir-senha`, `/confirmar-novo-email` e `/esqueci-a-senha`, que já aparecem nos links dos e-mails. A página `/verificar-email` vem da tarefa 7.
- Os e-mails de alerta mandam a pessoa "falar com o suporte". O canal de suporte ainda não existe e deve estar pronto antes do lançamento.
- O alerta de dispositivo novo pode avisar quando o navegador se atualiza, porque o `User-Agent` muda. É melhor avisar a mais do que deixar de avisar.
