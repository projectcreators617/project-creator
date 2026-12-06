# 0019 — Descoberta, busca e SEO

- Status: aceita
- Data: 2026-12-06

## Contexto

PRODUCT_SPEC §8 pede busca com full-text do PostgreSQL (português, `unaccent`, `pg_trgm`) sobre nome, @handle, bio e categorias; criador suspenso ou com KYC pendente fora da descoberta; páginas públicas renderizadas no servidor, sitemap, robots e URLs canônicas, e painéis com `noindex`.

## Decisão

**Quem aparece.** Perfil `ACTIVE`, com `kycApprovedAt` preenchido, e conta `ACTIVE` não excluída. A mesma regra vale para a busca, as páginas de categoria e o sitemap.

**Busca no banco, sem serviço externo.**

- Migration `20261206120000_creator_search`: extensões `unaccent` e `pg_trgm`, a função `pc_unaccent` (versão IMMUTABLE, exigida em índice) e `pc_creator_search_document` (nome e @handle com peso A, bio com peso B).
- Índices GIN: o documento de busca, trigramas do nome sem acento e trigramas do @handle (este declarado no schema; os de expressão só existem na migration).
- Um criador entra no resultado quando o texto casa com o documento, quando a palavra se parece com o nome ou o @handle (erros de digitação, operador `<%`) ou quando casa com o nome de uma categoria dele.
- Ordem: relevância (pontuação do texto somada à semelhança com nome e @handle) ou mais novos. Sem texto, sempre mais novos.
- Paginação por página (24 por página, até 50 páginas), porque a ordem por relevância não tem cursor estável.
- Filtro por faixa de preço e ordem por número de assinantes ficam para a Fase 3, quando existirem planos e assinaturas.

**Páginas.** `/explorar` (formulário GET, funciona sem JavaScript) e `/categorias/<slug>`, renderizadas no servidor. A home lista as categorias.

**Indexação só em produção.** `lib/seo.ts` concentra a regra:

- local, teste e staging: `noindex` em tudo e `robots.txt` com `Disallow: /`;
- produção: páginas públicas indexáveis; resultado de busca filtrado, perfil em configuração, painéis e páginas com token ficam com `noindex`;
- endereços canônicos absolutos (`APP_WEB_URL`).

**Sitemap** com home, explorar, documentos legais, categorias ativas e perfis encontráveis. Nunca inclui posts.

## Consequências

- Os índices de expressão não aparecem no schema do Prisma. O `migrate diff` continua limpo porque o Prisma ignora o que não representa.
- Destaques da home com curadoria do admin (§8) ainda não existem: dependem de uma tela administrativa própria.
- A pontuação de relevância é simples. Ajustes de peso podem ser feitos na função sem mudar a API.
