/**
 * Cabeçalho com o segredo compartilhado entre o site e a API (ADR 0036). O site o envia em
 * toda chamada; com `SITE_API_SECRET` configurado, a API recusa o que vier sem ele.
 */
export const SITE_AUTH_HEADER = "x-site-auth";
