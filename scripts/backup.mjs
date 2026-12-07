#!/usr/bin/env node
// Backup do PostgreSQL e restauração testada (PRODUCT_SPEC §18, Fase 5 T6).
//
// Uso:
//   node scripts/backup.mjs dump [--test]          gera .backups/<banco>-<data>.dump (+ .sha256)
//   node scripts/backup.mjs verify <arquivo.dump>  restaura num banco NOVO e confere o resultado
//        [--drop-after]                            apaga o banco de conferência no fim
//
// O verify nunca toca no banco de origem: cria "<banco>_restore_check" e recusa se ele já
// existir. Conferências: integridade do arquivo, migrations completas, gatilhos presentes,
// ledger equilibrado (cada transação soma zero) e contagem das tabelas principais.
// Senha só por variável de ambiente (PGPASSWORD), nunca na linha de comando.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

function fail(message) {
  process.stderr.write(`\n[backup] ERRO: ${message}\n`);
  process.exit(1);
}

function log(message) {
  process.stdout.write(`[backup] ${message}\n`);
}

if (!existsSync(".env")) fail("arquivo .env não encontrado (rode na raiz do projeto).");
process.loadEnvFile(".env");

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;
const binDir = process.env.PG_BIN_DIR ?? "";
const backupDir = resolve(process.env.BACKUP_DIR || ".backups");
const migrationsDir = resolve("packages/db/prisma/migrations");

function pgBin(name) {
  return binDir ? join(binDir, name) : name;
}

function connection(variable) {
  const raw = process.env[variable];
  if (!raw) fail(`variável ${variable} ausente no .env.`);
  const url = new URL(raw);
  const database = decodeURIComponent(url.pathname.slice(1));
  if (!IDENTIFIER.test(database)) fail(`nome de banco inesperado em ${variable}.`);
  return {
    host: url.hostname,
    port: url.port || "5432",
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database,
  };
}

function run(bin, args, conn, options = {}) {
  const result = spawnSync(pgBin(bin), args, {
    encoding: "utf8",
    env: { ...process.env, PGPASSWORD: conn.password },
    ...options,
  });
  if (result.error) fail(`${bin} não executou: ${result.error.message}`);
  if (result.status !== 0) fail(`${bin} falhou:\n${result.stderr}`);
  return result.stdout;
}

function connArgs(conn) {
  return ["-h", conn.host, "-p", conn.port, "-U", conn.user];
}

function query(conn, database, sql) {
  return run(
    "psql",
    [...connArgs(conn), "-d", database, "-At", "-v", "ON_ERROR_STOP=1", "-c", sql],
    conn,
  ).trim();
}

function sha256(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function stamp(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
}

function dump(useTest) {
  const conn = connection(useTest ? "DATABASE_URL_TEST" : "DATABASE_URL");
  mkdirSync(backupDir, { recursive: true });
  const file = join(backupDir, `${conn.database}-${stamp()}.dump`);
  const started = Date.now();
  // Formato custom: comprimido e restaurável por tabela; --no-owner deixa restaurar com outro usuário.
  run(
    "pg_dump",
    [...connArgs(conn), "-d", conn.database, "--format=custom", "--no-owner", "--file", file],
    conn,
  );
  const digest = sha256(file);
  writeFileSync(`${file}.sha256`, `${digest}  ${basename(file)}\n`);
  log(`backup gerado em ${((Date.now() - started) / 1000).toFixed(1)} s: ${file}`);
  log(`sha256 ${digest}`);
}

function verify(file, dropAfter) {
  if (!file || !existsSync(file)) fail("informe o arquivo .dump a conferir.");
  const sumFile = `${file}.sha256`;
  if (!existsSync(sumFile)) fail(`falta ${sumFile} para conferir a integridade.`);
  const expected = readFileSync(sumFile, "utf8").split(/\s+/)[0];
  if (sha256(file) !== expected)
    fail("o arquivo não confere com o sha256 gravado: backup corrompido.");
  log("integridade do arquivo: ok");

  const conn = connection("DATABASE_URL");
  const origin = basename(file).split("-")[0];
  const target = `${origin}_restore_check`;
  if (!IDENTIFIER.test(origin)) fail(`nome de banco inválido no arquivo: ${origin}`);
  const exists = query(conn, "postgres", `SELECT 1 FROM pg_database WHERE datname = '${target}'`);
  if (exists === "1") {
    fail(`o banco ${target} já existe. Apague-o antes (ou rode com --drop-after da próxima vez).`);
  }

  const started = Date.now();
  run("createdb", [...connArgs(conn), target], conn);
  run("pg_restore", [...connArgs(conn), "-d", target, "--no-owner", "--exit-on-error", file], conn);
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  log(`restaurado em ${target} em ${seconds} s`);

  const problems = [];
  const migrations = readdirSync(migrationsDir, { withFileTypes: true }).filter((entry) =>
    entry.isDirectory(),
  ).length;
  const applied = Number(
    query(
      conn,
      target,
      `SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`,
    ),
  );
  log(`migrations aplicadas: ${applied} de ${migrations} no repositório`);
  if (applied !== migrations) problems.push("migrations do backup diferentes das do repositório");

  const triggerSql = `SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace WHERE NOT t.tgisinternal AND n.nspname = 'public'`;
  const triggers = Number(query(conn, target, triggerSql));
  const sourceTriggers = Number(query(conn, origin, triggerSql));
  log(`gatilhos de proteção: ${triggers} (origem: ${sourceTriggers})`);
  if (triggers !== sourceTriggers) problems.push("gatilhos faltando na restauração");

  const unbalanced = Number(
    query(
      conn,
      target,
      `SELECT count(*) FROM (SELECT "transactionId" FROM "LedgerEntry"
        GROUP BY 1 HAVING sum("amountCents") <> 0) AS t`,
    ),
  );
  log(`transações do ledger desequilibradas: ${unbalanced}`);
  if (unbalanced !== 0) problems.push("ledger desequilibrado na restauração");

  for (const table of [
    "User",
    "CreatorProfile",
    "Post",
    "Subscription",
    "Payment",
    "LedgerEntry",
    "AuditLog",
  ]) {
    log(`  ${table}: ${query(conn, target, `SELECT count(*) FROM "${table}"`)} linhas`);
  }

  if (dropAfter) {
    run("dropdb", [...connArgs(conn), target], conn);
    log(`banco de conferência ${target} apagado`);
  } else {
    log(`banco de conferência mantido: ${target} (apague com dropdb quando terminar)`);
  }

  if (problems.length > 0) fail(`restauração com problemas:\n- ${problems.join("\n- ")}`);
  log("restauração conferida: ok");
}

const [command, ...rest] = process.argv.slice(2);
if (command === "dump") dump(rest.includes("--test"));
else if (command === "verify")
  verify(
    rest.find((arg) => !arg.startsWith("--")),
    rest.includes("--drop-after"),
  );
else fail("uso: node scripts/backup.mjs <dump [--test] | verify <arquivo.dump> [--drop-after]>");
