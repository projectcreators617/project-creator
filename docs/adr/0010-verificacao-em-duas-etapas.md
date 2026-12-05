# 0010 — Verificação em duas etapas (TOTP) com códigos de recuperação

- Status: aceita
- Data: 2026-12-05

## Contexto

PRODUCT_SPEC §6.2 pede 2FA por TOTP com códigos de recuperação, obrigatório para admins (e para criadores antes do primeiro repasse, Fase 3). §4.4 exige 2FA para o painel administrativo. §13 exige segredos de 2FA cifrados na aplicação.

## Decisão

### TOTP sem biblioteca externa

- RFC 6238 com HMAC-SHA1, 6 dígitos e passo de 30 s. São os parâmetros que os aplicativos autenticadores aceitam por padrão.
- Implementado com `node:crypto` em cerca de 60 linhas. Os testes usam os **vetores oficiais** da RFC 6238 (Apêndice B) e da RFC 4226 (Apêndice D). Na execução real, os códigos vieram de um script independente.
- Tolerância de ±1 passo (±30 s) para relógio do celular adiantado ou atrasado.
- **Nenhum código vale duas vezes.** O último passo aceito fica em `lastUsedTimeStep`, e a atualização é condicional (`WHERE lastUsedTimeStep < passo`), o que também cobre requisições simultâneas.
- **Segredo** de 160 bits, cifrado com AES-256-GCM. O contexto `auth:totp-secret:<userId>` impede copiar o segredo cifrado de uma conta para outra.
- O QR Code é gerado pelo frontend a partir do `otpauthUri`. A API devolve também o segredo em texto, para digitar no aplicativo quando não der para ler o QR Code. Essa é a única vez em que ele sai do servidor.

### Códigos de recuperação

- São 10 códigos no formato `xxxxx-xxxxx`, com cerca de 49 bits cada. O alfabeto evita caracteres que se confundem, como 0/O e 1/l.
- São mostrados uma única vez e guardados só como hash SHA-256, que é suficiente porque os códigos têm alta entropia.
- Cada código vale para um acesso. Usar um código envia um alerta dizendo quantos restam.
- Gerar novos códigos anula os anteriores e exige a senha mais um código.

### Login em duas etapas

1. Senha correta numa conta com 2FA: **nenhuma sessão é criada**. A API devolve `{ twoFactorRequired: true, challengeToken }`.
2. `POST /v1/auth/login/two-factor` recebe o desafio e o código (do aplicativo ou de recuperação) e então cria a sessão.

**O desafio:**

- É um texto cifrado e autenticado (AES-256-GCM, contexto próprio). Ele contém o usuário, um carimbo da última troca de senha e a validade de **5 minutos**.
- Não fica guardado no banco.
- Desafio adulterado, vencido ou emitido antes de uma troca de senha recebe 401 `unauthorized`, e o login recomeça.

**Por que um desafio sem estado é seguro aqui:** ele pode ser reapresentado dentro dos 5 minutos, mas cada tentativa ainda precisa de um código válido e não usado. As tentativas são limitadas por IP (10 por minuto). O limite por conta vem na tarefa 10.

### Ativar e desativar

- **Ativar** exige a senha atual. A ativação só vale depois do primeiro código correto. Ao ativar, **as outras sessões são encerradas**: elas foram abertas sem o segundo fator e não podem herdar o acesso ao painel administrativo.
- **Desativar** exige a senha e um código.
- **Contas `ADMIN` e `SUPER_ADMIN` não podem desativar** (403 `two_factor_mandatory`).
- Ativar, desativar, gerar novos códigos e usar um código de recuperação enviam alerta por e-mail e geram registro de auditoria.

### Admins

- O guarda `requireAdmin` (preHandler do futuro painel) exige papel administrativo **e** 2FA ativo. Admin sem 2FA recebe 403 `two_factor_required`.
- O admin sem 2FA consegue entrar, mas só para configurar a verificação. A sessão informa `twoFactorSetupRequired: true` para o frontend levá-lo direto à configuração.

## Consequências

- O frontend (tarefa 11) precisa:
  - da tela do segundo passo do login;
  - da tela de configuração com o QR Code, que exige uma biblioteca de QR Code no frontend, a ser escolhida lá;
  - da exibição única dos códigos de recuperação.
- 2FA obrigatório para criadores antes do primeiro repasse: aplicar na Fase 3, junto com os repasses.
- Rotação da chave de criptografia: segredos de 2FA entram na rotina de recifrar dados (ADR 0007).
