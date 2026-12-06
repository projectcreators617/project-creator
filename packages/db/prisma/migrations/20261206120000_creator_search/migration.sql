-- Busca de criadores (PRODUCT_SPEC §8): full-text em português, sem acentos, tolerante a
-- erros de digitação. Os índices usam expressões que o Prisma não representa no schema;
-- a consulta que os aproveita fica em apps/api/src/modules/discovery.

CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- unaccent() é STABLE (depende do dicionário padrão) e não pode entrar em índice. Esta
-- versão fixa o dicionário e é IMMUTABLE, como o PostgreSQL exige para índices.
CREATE OR REPLACE FUNCTION pc_unaccent(text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
  AS $$ SELECT public.unaccent('public.unaccent'::regdictionary, $1) $$;

-- Texto pesquisável do perfil: nome, @handle e bio, em minúsculas e sem acentos. Nomes
-- sempre com o schema: o índice é calculado com search_path restrito.
CREATE OR REPLACE FUNCTION pc_creator_search_document(public_name text, handle text, bio text)
  RETURNS tsvector
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  AS $$
    SELECT setweight(to_tsvector('portuguese'::regconfig, public.pc_unaccent(lower(coalesce(public_name, '')))), 'A')
        || setweight(to_tsvector('simple'::regconfig, lower(coalesce(handle, ''))), 'A')
        || setweight(to_tsvector('portuguese'::regconfig, public.pc_unaccent(lower(coalesce(bio, '')))), 'B')
  $$;

CREATE INDEX "CreatorProfile_search_document_idx" ON "CreatorProfile"
  USING GIN (public.pc_creator_search_document("publicName", "handle", "bio"));

-- Erros de digitação no nome e no @handle (operador <% de pg_trgm).
CREATE INDEX "CreatorProfile_public_name_trgm_idx" ON "CreatorProfile"
  USING GIN (public.pc_unaccent(lower("publicName")) gin_trgm_ops);
CREATE INDEX "CreatorProfile_handle_trgm_idx" ON "CreatorProfile"
  USING GIN ("handle" gin_trgm_ops);
