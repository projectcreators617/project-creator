#!/usr/bin/env node
// Cria/completa o .env local a partir do .env.example. Uso: pnpm setup:env
// - Se .env não existe: copia o .env.example.
// - Variáveis do .env.example que faltam no .env são acrescentadas.
// - Segredos vazios listados em GENERATED são gerados aleatoriamente.
// - NUNCA altera um valor já preenchido (trocar a chave de criptografia tornaria dados ilegíveis).
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const GENERATED = {
  DATA_ENCRYPTION_KEYS: () => `1:${randomBytes(32).toString("base64")}`,
  CSRF_SECRET: () => randomBytes(32).toString("base64url"),
  PAYMENTS_SANDBOX_WEBHOOK_SECRET: () => randomBytes(32).toString("base64url"),
  // Senha das contas fictícias do seed:demo (só local). Aleatória: nunca fica no código.
  DEMO_PASSWORD: () => `Demo-${randomBytes(12).toString("base64url")}`,
};

const example = readFileSync(".env.example", "utf8");
let env = existsSync(".env") ? readFileSync(".env", "utf8") : example;
const created = !existsSync(".env");

const keyOf = (line) => line.match(/^([A-Z0-9_]+)=/)?.[1];
const present = new Set(env.split(/\r?\n/).map(keyOf).filter(Boolean));

const appended = [];
for (const line of example.split(/\r?\n/)) {
  const key = keyOf(line);
  if (key && !present.has(key)) {
    appended.push(line);
    present.add(key);
  }
}
if (appended.length > 0)
  env = `${env.trimEnd()}\n\n# Acrescentado por setup:env\n${appended.join("\n")}\n`;

const generated = [];
env = env
  .split(/\r?\n/)
  .map((line) => {
    const key = keyOf(line);
    if (key && key in GENERATED && line.trim() === `${key}=`) {
      generated.push(key);
      return `${key}=${GENERATED[key]()}`;
    }
    return line;
  })
  .join("\n");

writeFileSync(".env", env);
const log = (m) => process.stdout.write(`[setup:env] ${m}\n`);
log(created ? ".env criado a partir do .env.example" : ".env existente preservado");
if (appended.length) log(`variáveis acrescentadas: ${appended.map(keyOf).join(", ")}`);
if (generated.length) log(`segredos gerados: ${generated.join(", ")}`);
