# ADR 0036: Segredo compartilhado entre o site e a API

- **Status:** aceita
- **Data:** 2026-12-07
- **Contexto da tarefa:** Fase 6, preparação para hospedar site e API em provedores diferentes (D60, D61)

## Contexto

O ADR 0012 supõe que só o site alcança a API, por rede interna, e que a API confia no `x-forwarded-for` só quando ele vem do endereço do site (`TRUST_PROXY`). O [comparativo de infraestrutura](../INFRA_PROVIDERS.md) mostra que a combinação mais barata com tudo em São Paulo põe o site na Vercel e a API em outro provedor. Nesse caso:

- a API precisa de endereço público, e qualquer um poderia chamá-la direto, sem passar pelo site;
- o site sai por endereços que mudam, então `TRUST_PROXY` por IP não serve, e sem ele todos os visitantes aparecem com o IP do servidor do site, e o limite por IP passaria a valer para todo mundo junto.

## Decisão

- **`SITE_API_SECRET`** (mínimo 32 caracteres), o mesmo valor na API e no site. Vazio desliga tudo e mantém o comportamento do ADR 0012.
- **Site:** envia o segredo no cabeçalho `x-site-auth` (`SITE_AUTH_HEADER`, em `@pc/contracts`) nas três saídas para a API: o proxy `/api/v1`, a leitura pública no servidor (`fetchPublic`) e o repasse do armazenamento local.
- **API:** um gancho `onRequest`, antes do limite por IP, recusa com 403 o que chega sem o segredo certo. A comparação é em tempo constante (resumo SHA-256 dos dois lados). O cabeçalho é removido dos logs.
- **IP do visitante:** com o segredo certo, a API usa o primeiro endereço do `x-forwarded-for`. O site monta esse cabeçalho do zero a partir de `CLIENT_IP_HEADER`, e a hospedagem da API só acrescenta endereços depois dele. Sem o segredo, a requisição já foi recusada, então ninguém de fora consegue escolher o próprio IP.
- **Ficam de fora:** `/health` e `/ready` (o monitor chama a API direto e não recebe dado nenhum) e `/v1/webhooks/` (o provedor chama direto e cada webhook prova a origem com a própria assinatura).

## Alternativas consideradas

- **Lista de IPs do site:** não funciona com hospedagens que mudam de endereço.
- **Site e API no mesmo provedor, em rede privada:** continua possível e dispensa o segredo, mas limita a escolha de D61.
- **TLS mútuo (certificado do cliente):** mais forte, mas exige gerenciar certificados e nem toda hospedagem de site deixa enviar um.

## Consequências

- Os testes E2E rodam com o segredo ligado: toda a suíte passa por ele.
- Trocar o segredo exige atualizar site e API juntos. Durante a troca, as chamadas falham com 403; faça numa janela curta (só um valor é aceito por vez).
- Um webhook novo precisa ficar sob `/v1/webhooks/` e ter assinatura própria.
