# 0002 — TypeScript 6.0.x (não 7.x)

- Status: aceita
- Data: 2026-12-04

## Contexto

A versão `latest` do TypeScript é a 7.0.x, mas o `typescript-eslint` 8.74 declara peer `typescript >=4.8.4 <6.1.0`.

## Decisão

Fixar `typescript@~6.0.3` em todo o monorepo. Reavaliar quando o `typescript-eslint` (e Next.js/Prisma) suportarem oficialmente a 7.x.

## Consequências

Reversível: troca de versão em um único lugar por pacote; nenhum recurso exclusivo da 7.x é usado.
