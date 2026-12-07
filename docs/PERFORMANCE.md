# Desempenho e carga

Fase 5 (PRODUCT_SPEC §5.4 e §21). Medições locais, numa máquina de desenvolvimento com Windows. Servem de linha de base: em produção os números dependem da hospedagem, ainda não contratada.

## Orçamento das páginas públicas (§5.4)

`apps/web/e2e/performance.spec.ts` mede no build de produção, com rede 4G (150 ms, 1,6 Mbps) e CPU 4x mais lenta emuladas pelo Chrome, em desktop e celular (Pixel 7). O teste falha se uma página passar do orçamento.

| Página               | LCP (orçamento 2,5 s) | CLS (orçamento 0,1) | INP (orçamento 200 ms) |
| -------------------- | --------------------- | ------------------- | ---------------------- |
| `/`                  | 0,72–0,74 s           | 0,004               | 16 ms                  |
| `/explorar`          | 0,77–0,80 s           | 0,001–0,002         | 16–24 ms               |
| `/entrar`            | 0,70–0,73 s           | 0,002–0,003         | 16 ms                  |
| `/criar-conta`       | 0,76–0,79 s           | 0,001–0,005         | 16–24 ms               |
| `/termos`            | 0,71–0,75 s           | 0,002–**0,071**     | 16–24 ms               |
| Perfil de um criador | 0,70–0,76 s           | 0,002–0,011         | 16 ms                  |

Medido em 07/12/2026. O CLS de `/termos` no celular (0,071) é o mais perto do limite: o texto longo se reorganiza quando a fonte carrega. Vale olhar se crescer.

Limites da medição:

- servidor local, sem CDN e sem distância real;
- o INP vem de interações de teclado (Tab), não de cliques reais.

Em produção, o número que vale é o de usuários reais (RUM), que depende do monitoramento contratado.

## Carga da API (leituras públicas)

`scripts/load-test.mjs`, sem dependências: N clientes concorrentes repetem, por um tempo fixo, uma mistura de vitrine, perfil, posts e planos de um criador, categorias e `/ready`.

```powershell
# API de teste com o limite por IP aumentado (a máquina toda vira um IP só)
$env:API_PORT="4300"; $env:RATE_LIMIT_GLOBAL_PER_MINUTE="100000000"; pnpm --filter @pc/api exec node --env-file-if-exists=../../.env --import tsx src/server.ts
```

```powershell
node scripts/load-test.mjs --base http://127.0.0.1:4300 --concurrency 50 --duration 30
```

Resultados de 07/12/2026: um processo da API, banco de desenvolvimento com os dados de demonstração, cliente de carga na mesma máquina.

| Clientes | Vazão    | p50    | p95    | p99    | Erros |
| -------- | -------- | ------ | ------ | ------ | ----- |
| 50       | 1.305 /s | 43 ms  | 77 ms  | 97 ms  | 0     |
| 200      | 1.294 /s | 172 ms | 303 ms | 365 ms | 0     |

- A vazão para em cerca de 1.300 requisições por segundo: é o teto de um processo Node nesta máquina. Mais clientes só aumentam a fila.
- A rota mais cara é a lista de posts do perfil (p95 340 ms com 200 clientes).
- A busca `/v1/creators` tem limite próprio de 120 por minuto por IP, por desenho. No teste, quase tudo nela volta 429 e não conta como erro.
- Nenhum erro 5xx nem conexão recusada.

Para produção: rodar de novo contra o ambiente de staging, com o cliente em outra máquina, antes do lançamento (Fase 6).
