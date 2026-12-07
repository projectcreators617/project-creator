#!/usr/bin/env node
// Teste de carga das leituras públicas da API (PRODUCT_SPEC §21, Fase 5 T4), sem dependências:
// N clientes concorrentes repetem uma mistura de rotas por um tempo e o script mostra vazão,
// latências (p50, p95, p99) e erros por rota.
//
// Uso: node scripts/load-test.mjs [--base http://127.0.0.1:4000] [--concurrency 50]
//        [--duration 30] [--handle <@ de um criador>] [--max-p95 300] [--max-error-rate 0.01]
//
// O limite por IP da API (RATE_LIMIT_GLOBAL_PER_MINUTE) barra uma máquina só: rode contra uma
// API local com o limite aumentado (ver docs/runbooks/README.md → Teste de carga). Respostas
// 429 aparecem separadas e não contam como erro do servidor.

function option(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

const base = option("base", "http://127.0.0.1:4000").replace(/\/$/, "");
const concurrency = Number(option("concurrency", "50"));
const durationSeconds = Number(option("duration", "30"));
const maxP95 = Number(option("max-p95", "300"));
const maxErrorRate = Number(option("max-error-rate", "0.01"));

if (!Number.isInteger(concurrency) || concurrency < 1 || !(durationSeconds > 0)) {
  process.stderr.write("--concurrency e --duration precisam ser positivos.\n");
  process.exit(1);
}

async function firstHandle() {
  const response = await fetch(`${base}/v1/creators`);
  if (!response.ok) throw new Error(`GET /v1/creators respondeu ${response.status}`);
  const body = await response.json();
  const list = body.creators ?? body.items ?? [];
  const handle = list[0]?.handle;
  if (!handle) throw new Error("nenhum criador público para testar (rode pnpm db:seed:demo).");
  return handle;
}

const handle = option("handle", "") || (await firstHandle());

// Mistura aproximada do tráfego público: muita vitrine e perfil, pouca categoria.
const ROUTES = [
  { name: "GET /v1/creators", path: "/v1/creators", weight: 3 },
  { name: "GET /v1/creators/{handle}", path: `/v1/creators/${handle}`, weight: 4 },
  { name: "GET /v1/creators/{handle}/posts", path: `/v1/creators/${handle}/posts`, weight: 4 },
  { name: "GET /v1/creators/{handle}/plans", path: `/v1/creators/${handle}/plans`, weight: 2 },
  { name: "GET /v1/categories", path: "/v1/categories", weight: 1 },
  { name: "GET /ready", path: "/ready", weight: 1 },
];
const wheel = ROUTES.flatMap((route) => Array(route.weight).fill(route));

const stats = new Map(
  ROUTES.map((route) => [route.name, { latencies: [], errors: 0, limited: 0, statuses: {} }]),
);

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

const deadline = Date.now() + durationSeconds * 1000;
let cursor = 0;

async function client() {
  while (Date.now() < deadline) {
    const route = wheel[cursor++ % wheel.length];
    const entry = stats.get(route.name);
    const started = performance.now();
    try {
      const response = await fetch(`${base}${route.path}`);
      await response.arrayBuffer();
      const elapsed = performance.now() - started;
      entry.statuses[response.status] = (entry.statuses[response.status] ?? 0) + 1;
      if (response.status === 429) entry.limited += 1;
      else if (response.status >= 500 || !response.ok) entry.errors += 1;
      else entry.latencies.push(elapsed);
    } catch {
      // Conexão recusada ou derrubada conta como erro (o servidor não atendeu).
      entry.errors += 1;
    }
  }
}

process.stdout.write(
  `[carga] ${concurrency} clientes por ${durationSeconds} s contra ${base} (criador @${handle})\n`,
);
const startedAt = Date.now();
await Promise.all(Array.from({ length: concurrency }, client));
const seconds = (Date.now() - startedAt) / 1000;

let total = 0;
let errors = 0;
let limited = 0;
const all = [];
const rows = [];
for (const [name, entry] of stats) {
  const sorted = [...entry.latencies].sort((a, b) => a - b);
  all.push(...sorted);
  const count = sorted.length + entry.errors + entry.limited;
  total += count;
  errors += entry.errors;
  limited += entry.limited;
  rows.push({
    rota: name,
    requisições: count,
    "p50 (ms)": Math.round(percentile(sorted, 50)),
    "p95 (ms)": Math.round(percentile(sorted, 95)),
    "p99 (ms)": Math.round(percentile(sorted, 99)),
    erros: entry.errors,
    "barradas (429)": entry.limited,
  });
}
all.sort((a, b) => a - b);
const columns = Object.keys(rows[0]);
const widths = columns.map((column) =>
  Math.max(column.length, ...rows.map((row) => String(row[column]).length)),
);
const line = (cells) => cells.map((cell, i) => String(cell).padEnd(widths[i])).join("  ");
process.stdout.write(`${line(columns)}
`);
for (const row of rows)
  process.stdout.write(`${line(columns.map((column) => row[column]))}
`);
const p95 = percentile(all, 95);
const errorRate = total === 0 ? 1 : errors / total;
process.stdout.write(
  `[carga] ${total} requisições em ${seconds.toFixed(1)} s (${(total / seconds).toFixed(0)}/s); ` +
    `p50 ${Math.round(percentile(all, 50))} ms, p95 ${Math.round(p95)} ms, p99 ${Math.round(percentile(all, 99))} ms; ` +
    `erros ${(errorRate * 100).toFixed(2)}%; 429: ${limited}\n`,
);

const failures = [];
if (p95 > maxP95) failures.push(`p95 ${Math.round(p95)} ms acima de ${maxP95} ms`);
if (errorRate > maxErrorRate) failures.push(`taxa de erro acima de ${maxErrorRate * 100}%`);
if (limited > total / 2)
  failures.push("mais da metade barrada pelo limite (429): aumente o limite da API de teste");
if (failures.length > 0) {
  process.stderr.write(`[carga] REPROVADO: ${failures.join("; ")}\n`);
  process.exit(1);
}
process.stdout.write("[carga] aprovado\n");
