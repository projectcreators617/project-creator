# 0001 — Fastify como framework do backend

- Status: aceita (aprovada pelo fundador em 2026-12-04)
- Contexto: PRODUCT_SPEC §2.2 pede escolher entre Fastify e NestJS.

## Decisão

Usar **Fastify** em `apps/api`.

## Motivos

- Integração direta com Zod (`fastify-type-provider-zod`) e geração de OpenAPI a partir dos mesmos schemas de `packages/contracts`.
- Logger pino com `requestId` nativo; `inject()` para testes sem rede.
- Plugins oficiais para cookie, rate limit, helmet, CORS.
- A convenção de módulos da §3.2 (routes/service/repository/policy) é nossa; o NestJS imporia DI e decorators próprios e favorece class-validator em vez de Zod.

## Consequências

A estrutura de módulos e a injeção de dependências são mantidas por convenção e revisão, não pelo framework.
