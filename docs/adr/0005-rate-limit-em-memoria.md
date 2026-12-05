# 0005 — Rate limit global em memória

- Status: aceita (reversível, baixo impacto)
- Data: 2026-12-04

## Contexto

PRODUCT_SPEC §13 exige rate limit por IP e usuário. §2.2 diz "Redis só com necessidade medida".

## Decisão

- O limite **global** por IP usa o armazenamento em memória do `@fastify/rate-limit` (padrão 300 req/min, configurável em `RATE_LIMIT_GLOBAL_PER_MINUTE`).
- Os limites que protegem contra força bruta (login, cadastro, recuperação, 2FA, verificação de e-mail) e o bloqueio progressivo ficarão no **PostgreSQL** (tabela `AuthThrottle`, tarefa 10), para valer mesmo com várias instâncias da API.
- `/health` fica fora do limite (monitoramento).

## Consequências

Com mais de uma instância, o limite global passa a ser "por instância". Aceitável no MVP; se a medição mostrar necessidade, trocar o store por PostgreSQL ou Redis sem mudar as rotas.
