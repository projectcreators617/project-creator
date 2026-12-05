# 0008 — Sessões no servidor, proteção CSRF e cadastro que não revela contas

- Status: aceita
- Data: 2026-12-05

## Contexto

PRODUCT_SPEC §6.2 e §13 pedem:

- sessões revogáveis no servidor, com expiração absoluta e por inatividade, rotação do token e listagem e encerramento de sessões;
- proteção CSRF;
- bloqueio de menores de 18 anos e registro de consentimentos;
- respostas que não revelem se um e-mail tem conta.

## Decisão

### Sessão

**Cookie.**

- É HttpOnly com `SameSite=Lax`.
- Em staging e produção é `__Host-pc_session` com `Secure`. A configuração recusa `COOKIE_SECURE=false` nesses ambientes.
- Localmente, em HTTP, é `pc_session`.

**Token.**

- O token tem 256 bits aleatórios. O banco guarda só o hash SHA-256.

**Expiração.** Os prazos vêm da configuração:

- absoluta: 30 dias (`SESSION_ABSOLUTE_TTL_HOURS`);
- por inatividade: 7 dias (`SESSION_IDLE_TTL_HOURS`).

`lastSeenAt` é atualizado no máximo a cada 5 minutos, para não gravar no banco a cada requisição.

**Rotação.**

- O token é trocado a cada 24 h (`SESSION_ROTATION_HOURS`), e a API devolve o cookie novo.
- O token anterior (`previousTokenHash`) continua aceito por **2 minutos**. Assim, requisições simultâneas do mesmo navegador não derrubam a sessão.
- A troca usa `UPDATE ... WHERE tokenHash = <atual>`. Se duas requisições tentarem rotacionar ao mesmo tempo, só uma consegue.

**Revogação.**

- O login revoga a sessão anterior do mesmo navegador. Isso evita fixação de sessão.
- Logout, encerrar uma sessão e encerrar as demais revogam no servidor.
- Conta suspensa, banida ou excluída perde a sessão na próxima requisição.

**Proteção contra IDOR.** `DELETE /v1/auth/sessions/:id` filtra por `userId`. O id de outra pessoa recebe 404, e a sessão dela continua intacta.

### CSRF, em três camadas

1. **SameSite=Lax** no cookie.
2. **Verificação de origem.** Em requisições `POST`, `PUT`, `PATCH` e `DELETE`, a API recusa com 403 (`csrf_failed`) um cabeçalho `Origin` fora de `CORS_ORIGINS` ou `Sec-Fetch-Site: cross-site`. Isso vale também para quem não tem sessão, o que protege o login e o cadastro.
3. **Token CSRF.**
   - O token é o HMAC-SHA256 do id da sessão com `CSRF_SECRET`, então nada precisa ser guardado.
   - O frontend recebe o token em `GET /v1/auth/session` ou no login e o envia em `X-CSRF-Token`.
   - Ele é exigido em toda requisição autenticada que altera estado. Só as rotas de login e cadastro desligam essa exigência (`config.csrf = false`), porque ainda não há sessão nelas.

### Cadastro e login sem revelar contas

**Cadastro.**

- Responde sempre **202** com a mesma mensagem.
- Se o e-mail já tem conta confirmada, o dono recebe um aviso com links para entrar e para criar nova senha.
- Se a conta ainda não foi confirmada, um novo link de confirmação é enviado.
- A senha é sempre transformada em hash, para que o tempo de resposta seja parecido nos dois casos.
- Cadastros simultâneos com o mesmo e-mail caem na restrição de unicidade do banco e recebem a mesma resposta.

**Login.**

- E-mail inexistente e senha errada dão o mesmo 401 (`invalid_credentials`). Quando o e-mail não existe, a senha é comparada com um hash fictício, para o tempo ser o mesmo.
- "Conta indisponível" (403) só aparece para quem acertou a senha.

**Validação da senha nova.**

- Mínimo de 10 e máximo de 128 caracteres.
- Recusa senhas da lista das 10 mil mais comuns (SecLists, MIT) mais um complemento pt-BR, inclusive em variações como `Flamengo2024!`.
- Recusa senhas com poucos caracteres distintos ou que contenham o e-mail ou o nome da pessoa.

**Idade.** É calculada no fuso de São Paulo. Quem completa 18 anos hoje pode se cadastrar; quem completa amanhã não pode.

**Consentimentos.** Termos de Uso, Política de Privacidade e declaração de 18+ são gravados com a versão vigente (`legal.document_versions`), o IP e o navegador.

**Link de confirmação.**

- O token vai no fragmento (`/verificar-email#token=...`), então não aparece em logs de servidor nem no cabeçalho Referer.
- É de uso único: o `UPDATE` só vale se `usedAt` ainda estiver vazio. Expira em 48 h.
- Um reenvio invalida os links anteriores.

### Rate limit por rota

Os limites são por IP e ficam em memória (ADR 0005):

| Rota                 | Limite        |
| -------------------- | ------------- |
| Cadastro             | 10 por hora   |
| Login                | 20 por minuto |
| Verificar e-mail     | 20 por minuto |
| Reenviar confirmação | 5 por hora    |

O bloqueio progressivo por conta (`AuthThrottle`) chega na tarefa 10.

### Migrations criadas sem `prisma migrate dev`

Neste ambiente, `prisma migrate dev` exige terminal interativo e falha. As migrations são geradas com:

```
prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script
```

O SQL vai para uma pasta com carimbo de data, é revisado à mão e aplicado com `pnpm db:migrate` (`migrate deploy`). Para conferir, `migrate diff --exit-code` deve retornar 0.

## Consequências

- O frontend precisa buscar o token CSRF depois do login e enviá-lo em todas as requisições que alteram estado. A tarefa 11 cuida disso.
- Os testes de integração mandam cada requisição de um IP diferente, para não esbarrar no rate limit. Um teste próprio confere o 429.
- O rate limit em memória não é compartilhado entre instâncias. Isso deve ser revisto antes de rodar mais de uma réplica (ADR 0005).
