# Segurança

## Como reportar uma vulnerabilidade

Se você encontrou uma falha de segurança, **não abra uma issue pública** e não teste em contas de outras pessoas.

- **Canal atual:** o aviso privado de vulnerabilidade do GitHub ("Report a vulnerability", na aba Security do repositório), assim que o repositório for publicado e o recurso for ativado pelo fundador. Até lá, fale diretamente com o fundador.
- **Canal definitivo:** o e-mail de segurança depende do domínio (DECISIONS D02 e D71) e será publicado aqui na Fase 6.

Inclua no relato: o que encontrou, como reproduzir e qual o impacto. Respondemos confirmando o recebimento e avisamos quando a correção sair. Não pagamos recompensa por enquanto.

## Modelo de ameaças (STRIDE)

Legenda: **S** falsificação de identidade, **T** adulteração, **R** repúdio, **I** vazamento de informação, **D** negação de serviço, **E** elevação de privilégio.

Estado: ✅ implementado e testado na Fase 1A · 🔜 planejado (fase indicada).

### Autenticação e contas (Fase 1A)

|     | Ameaça                            | Controles                                                                                                                                                                                                                                                              |
| --- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S   | Adivinhar ou reaproveitar senha   | ✅ argon2id (parâmetros mínimos da OWASP); política de senha com lista de senhas comuns e checagem contra e-mail e nome; bloqueio progressivo por conta e por IP (ADR 0011); 2FA por TOTP, obrigatória para admins (ADR 0010)                                          |
| S   | Roubo ou fixação de sessão        | ✅ cookie `HttpOnly`, `SameSite=Lax` e `__Host-`/`Secure` fora do ambiente local; o banco guarda só o hash do token; rotação a cada 24 h; login revoga a sessão anterior do navegador (ADR 0008)                                                                       |
| S   | Falsificar o IP de origem         | ✅ a API só confia em `X-Forwarded-For` vindo de proxies listados em `TRUST_PROXY`; o site só repassa IP de `CLIENT_IP_HEADER` (ADR 0012)                                                                                                                              |
| T   | CSRF                              | ✅ `SameSite=Lax`, checagem de `Origin`/`Sec-Fetch-Site` e token CSRF por sessão (HMAC) em toda escrita                                                                                                                                                                |
| T   | Reaproveitar links e códigos      | ✅ tokens de 256 bits guardados só como hash, uso único e prazo curto; nenhum código TOTP vale duas vezes                                                                                                                                                              |
| R   | Negar uma ação feita              | ✅ `AuditLog` só aceita inserção (gatilho no banco bloqueia `UPDATE`, `DELETE` e `TRUNCATE`); registra ator, ação, IP, navegador e `requestId`                                                                                                                         |
| I   | Descobrir quais e-mails têm conta | ✅ cadastro, "esqueci a senha" e troca de e-mail respondem igual com ou sem conta; bloqueios iguais para e-mails inexistentes                                                                                                                                          |
| I   | Dados sensíveis em logs           | ✅ cookies, `Authorization`, token CSRF, senhas, tokens, e-mails, CPF/CNPJ e códigos de 2FA são removidos dos logs, e a URL registrada vai sem query string nem token de armazenamento (Fase 5); segredos de 2FA cifrados com AES-256-GCM e chave com versão (rotação) |
| I   | Ver dado de outra pessoa (IDOR)   | ✅ toda consulta filtra pelo usuário da sessão; sessão de outra pessoa responde 404                                                                                                                                                                                    |
| D   | Força bruta e spam de e-mails     | ✅ limite global por IP e por usuário logado (Fase 5); limites mais rígidos em autenticação; teto de e-mails por destinatário sem mudar a resposta                                                                                                                     |
| E   | Ganhar papel de admin             | ✅ papel só muda no servidor; admin sem 2FA não acessa a área administrativa; o frontend nunca decide permissão                                                                                                                                                        |

### Mídia (Fase 2)

|     | Ameaça                              | Controles                                                                                                     |
| --- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| S/T | Arquivo malicioso disfarçado        | 🔜 validação real do tipo, nome gerado pelo servidor, processamento antes de publicar                         |
| I   | Acessar conteúdo exclusivo pela URL | 🔜 liberação só após verificação no servidor e via URL assinada de curta duração, servida de domínio separado |
| I/E | Conteúdo com menores                | 🔜 varredura por hash (D67), quarentena imediata e preservação de evidência (nunca apagada)                   |
| D   | Uploads enormes                     | 🔜 limites de tamanho e de taxa por usuário                                                                   |

### Pagamentos (Fase 3)

|     | Ameaça                           | Controles                                                                                                   |
| --- | -------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| S/T | Webhook falso ou reenviado       | 🔜 validação de assinatura do provedor, idempotência por id de evento, confirmação por consulta ao provedor |
| T   | Alterar valores ou saldo         | 🔜 centavos inteiros, ledger de partidas dobradas imutável, invariante de soma zero testada                 |
| E   | Liberar assinatura pelo frontend | 🔜 estado da assinatura só muda por evento confirmado no backend                                            |
| I   | Dados de cartão                  | 🔜 nunca armazenados; só tokens do provedor                                                                 |
| R   | Contestar um repasse             | 🔜 auditoria de repasses e dados de recebimento; conciliação                                                |

### Administração (Fase 4)

|     | Ameaça                                        | Controles                                                                                   |
| --- | --------------------------------------------- | ------------------------------------------------------------------------------------------- |
| E   | Admin com permissão demais                    | ✅ papéis com permissões por ação (ADR 0028), conferidas na API; 2FA obrigatória            |
| R   | Ação administrativa sem rastro                | ✅ toda rota admin que muda algo grava auditoria; teste quebra se surgir rota sem ela       |
| I   | Admin vendo dados financeiros sem necessidade | ✅ acesso mínimo por papel; auditoria só para super administrador; dados sensíveis cifrados |

## Outras medidas da Fase 1A

- **Cabeçalhos:** CSP com nonce por requisição, `frame-ancestors 'none'`, HSTS, `X-Content-Type-Options`, `Referrer-Policy` e `Permissions-Policy` (API via helmet; site via `next.config.ts` e `src/proxy.ts`).
- **CORS** restrito a `CORS_ORIGINS`.
- **Banco:** só Prisma e consultas parametrizadas (`$queryRawUnsafe` proibido).
- **Segredos:** só no `.env`, que nunca é versionado. O `.env.example` não tem valores reais. O CI gera segredos descartáveis a cada execução.

## Pendências conhecidas

- Auditoria de dependências (`pnpm audit`) e varredura de segredos (gitleaks) no CI desde a Fase 5.
- Limpeza periódica da tabela `AuthThrottle`.
- Plano de resposta a incidentes (Fase 5).
