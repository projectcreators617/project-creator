#!/usr/bin/env node
// Serviços locais de desenvolvimento (PostgreSQL + Mailpit) sem Docker — ver docs/adr/0004.
// Uso: node scripts/services.mjs <start|stop|status>
// Toda configuração vem do .env (modelo em .env.example).
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
  appendFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const isWindows = process.platform === "win32";

function fail(message) {
  process.stderr.write(`\n[services] ERRO: ${message}\n`);
  process.exit(1);
}

function log(message) {
  process.stdout.write(`[services] ${message}\n`);
}

if (!existsSync(".env")) {
  fail("arquivo .env não encontrado. Copie o .env.example para .env e ajuste os caminhos.");
}
process.loadEnvFile(".env");

function required(name) {
  const value = process.env[name];
  if (!value) fail(`variável ${name} ausente no .env (veja .env.example).`);
  return value;
}

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;
function identifier(name) {
  const value = required(name);
  if (!IDENTIFIER.test(value)) fail(`${name} deve conter apenas letras minúsculas, números e _.`);
  return value;
}

function port(name) {
  const value = Number(required(name));
  if (!Number.isInteger(value) || value < 1 || value > 65535)
    fail(`${name} não é uma porta válida.`);
  return value;
}

const cfg = {
  pgBinDir: process.env.PG_BIN_DIR ?? "",
  mailpitBin: required("MAILPIT_BIN"),
  stateDir: required("LOCAL_SERVICES_DIR"),
  pgUser: identifier("POSTGRES_USER"),
  pgPassword: required("POSTGRES_PASSWORD"),
  pgPort: port("POSTGRES_PORT"),
  databases: [identifier("POSTGRES_DB"), identifier("POSTGRES_DB_TEST")],
  smtpPort: port("MAILPIT_SMTP_PORT"),
  uiPort: port("MAILPIT_UI_PORT"),
};

const paths = {
  pgData: join(cfg.stateDir, "pgdata"),
  pgLog: join(cfg.stateDir, "postgres.log"),
  mailpitLog: join(cfg.stateDir, "mailpit.log"),
  mailpitPid: join(cfg.stateDir, "mailpit.pid"),
};

function pgBin(name) {
  const exe = isWindows ? `${name}.exe` : name;
  return cfg.pgBinDir ? join(cfg.pgBinDir, exe) : exe;
}

function run(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, { encoding: "utf8", stdio: "pipe", ...options });
  if (result.error) fail(`não foi possível executar ${cmd}: ${result.error.message}`);
  return result;
}

const pgEnv = { ...process.env, PGPASSWORD: cfg.pgPassword };

// ---------- PostgreSQL ----------

function initDatabaseCluster() {
  log(`criando cluster PostgreSQL em ${paths.pgData} (primeira execução)`);
  const pwfile = join(tmpdir(), `pc-pw-${randomBytes(8).toString("hex")}`);
  writeFileSync(pwfile, cfg.pgPassword, { mode: 0o600 });
  try {
    const result = run(pgBin("initdb"), [
      "-D",
      paths.pgData,
      "-U",
      cfg.pgUser,
      "--pwfile",
      pwfile,
      "--auth",
      "scram-sha-256",
      "--encoding",
      "UTF8",
      "--locale",
      "C",
      "--locale-provider",
      "builtin",
      "--builtin-locale",
      "C.UTF-8",
    ]);
    if (result.status !== 0) fail(`initdb falhou:\n${result.stderr || result.stdout}`);
  } finally {
    rmSync(pwfile, { force: true });
  }
  appendFileSync(
    join(paths.pgData, "postgresql.conf"),
    [
      "",
      "# --- project-creator (scripts/services.mjs) ---",
      "listen_addresses = 'localhost'",
      `port = ${cfg.pgPort}`,
      "timezone = 'UTC'",
      "log_timezone = 'UTC'",
      "",
    ].join("\n"),
  );
}

function postgresRunning() {
  return run(pgBin("pg_ctl"), ["-D", paths.pgData, "status"]).status === 0;
}

function ensureDatabases() {
  for (const db of cfg.databases) {
    const psqlArgs = [
      "-h",
      "localhost",
      "-p",
      String(cfg.pgPort),
      "-U",
      cfg.pgUser,
      "-d",
      "postgres",
      "-tAc",
    ];
    const exists = run(
      pgBin("psql"),
      [...psqlArgs, `SELECT 1 FROM pg_database WHERE datname = '${db}'`],
      { env: pgEnv },
    );
    if (exists.status !== 0) fail(`não foi possível consultar o banco:\n${exists.stderr}`);
    if (exists.stdout.trim() === "1") continue;
    const created = run(pgBin("psql"), [...psqlArgs, `CREATE DATABASE ${db}`], { env: pgEnv });
    if (created.status !== 0) fail(`não foi possível criar o banco ${db}:\n${created.stderr}`);
    log(`banco ${db} criado`);
  }
}

function startPostgres() {
  if (!existsSync(join(paths.pgData, "PG_VERSION"))) initDatabaseCluster();
  if (postgresRunning()) {
    log("PostgreSQL já está rodando");
  } else {
    const result = run(
      pgBin("pg_ctl"),
      ["-D", paths.pgData, "-l", paths.pgLog, "-w", "-t", "60", "start"],
      {
        stdio: "ignore",
      },
    );
    if (result.status !== 0) fail(`PostgreSQL não iniciou. Veja o log: ${paths.pgLog}`);
    log(`PostgreSQL rodando em localhost:${cfg.pgPort}`);
  }
  ensureDatabases();
}

function stopPostgres() {
  if (!existsSync(join(paths.pgData, "PG_VERSION")) || !postgresRunning()) {
    log("PostgreSQL não está rodando");
    return;
  }
  const result = run(pgBin("pg_ctl"), ["-D", paths.pgData, "-m", "fast", "-w", "stop"]);
  if (result.status !== 0) fail(`falha ao parar o PostgreSQL:\n${result.stderr}`);
  log("PostgreSQL parado");
}

// ---------- Mailpit ----------

async function mailpitReady() {
  try {
    const response = await fetch(`http://127.0.0.1:${cfg.uiPort}/readyz`, {
      signal: AbortSignal.timeout(1000),
    });
    return response.ok;
  } catch {
    // Conexão recusada = não está rodando; é o resultado esperado nesse caso.
    return false;
  }
}

function readMailpitPid() {
  if (!existsSync(paths.mailpitPid)) return null;
  const pid = Number(readFileSync(paths.mailpitPid, "utf8").trim());
  return Number.isInteger(pid) && pid > 0 ? pid : null;
}

function pidIsMailpit(pid) {
  if (isWindows) {
    const result = run("tasklist", ["/FI", `PID eq ${pid}`, "/NH", "/FO", "CSV"]);
    return result.stdout.toLowerCase().includes("mailpit");
  }
  const result = run("ps", ["-p", String(pid), "-o", "comm="]);
  return result.stdout.toLowerCase().includes("mailpit");
}

async function startMailpit() {
  if (await mailpitReady()) {
    log("Mailpit já está rodando");
    return;
  }
  const out = openSync(paths.mailpitLog, "a");
  const child = spawn(
    cfg.mailpitBin,
    ["--smtp", `127.0.0.1:${cfg.smtpPort}`, "--listen", `127.0.0.1:${cfg.uiPort}`, "--max", "5000"],
    { detached: true, stdio: ["ignore", out, out], windowsHide: true },
  );
  child.on("error", (error) => fail(`não foi possível iniciar o Mailpit: ${error.message}`));
  if (!child.pid) fail("não foi possível iniciar o Mailpit (verifique MAILPIT_BIN).");
  writeFileSync(paths.mailpitPid, String(child.pid));
  child.unref();
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (await mailpitReady()) {
      log(
        `Mailpit rodando: SMTP 127.0.0.1:${cfg.smtpPort}, interface http://localhost:${cfg.uiPort}`,
      );
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  fail(`Mailpit não respondeu. Veja o log: ${paths.mailpitLog}`);
}

async function stopMailpit() {
  const pid = readMailpitPid();
  if (pid && pidIsMailpit(pid)) {
    process.kill(pid);
    log("Mailpit parado");
  } else if (await mailpitReady()) {
    fail(`há um Mailpit respondendo na porta ${cfg.uiPort} que não foi iniciado por este script.`);
  } else {
    log("Mailpit não está rodando");
  }
  rmSync(paths.mailpitPid, { force: true });
}

// ---------- CLI ----------

const command = process.argv[2];
mkdirSync(cfg.stateDir, { recursive: true });

switch (command) {
  case "start":
    startPostgres();
    await startMailpit();
    break;
  case "stop":
    await stopMailpit();
    stopPostgres();
    break;
  case "status": {
    const pg = existsSync(join(paths.pgData, "PG_VERSION")) && postgresRunning();
    const mp = await mailpitReady();
    log(`PostgreSQL: ${pg ? "rodando" : "parado"}`);
    log(`Mailpit:    ${mp ? "rodando" : "parado"}`);
    process.exitCode = pg && mp ? 0 : 3;
    break;
  }
  default:
    fail("comando inválido. Use: start | stop | status");
}
