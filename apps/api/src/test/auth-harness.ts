/**
 * Ambiente de teste de integração da autenticação: app real, banco de TESTE e fila.
 * Chame setupAuthHarness() no topo do arquivo de teste. NUNCA importar em código de produção.
 */
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, expect } from "vitest";
import type { InjectOptions, LightMyRequestResponse } from "fastify";
import type { PgBoss } from "pg-boss";
import { createPrismaClient, type PrismaClient } from "@pc/db";
import { prepareTestDatabase, seedBase, uniqueEmail } from "@pc/db/testing";
import { buildApp, type App, type BuildAppOptions } from "../app.js";
import type { AuthDeps } from "../modules/auth/auth.service.js";
import { createQueue, ensureQueues, QUEUE } from "../jobs/queue.js";
import { DecryptionError } from "../shared/security/encryption.js";
import { createEncryptor } from "../shared/security/index.js";
import { createStorageProvider } from "../providers/storage/index.js";
import { totpAt } from "../modules/auth/two-factor/totp.js";
import { testConfig } from "./config.js";

export const ORIGIN = "http://localhost:3000";
export const COOKIE = "pc_session";
export const PASSWORD = "Ventania-azul-42";
export const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36";

export let prisma: PrismaClient;
export let boss: PgBoss;
export let app: App;
export const config = testConfig();
export const encryptor = createEncryptor(config);
export const storage = createStorageProvider(config);
const startedAt = new Date();

export function setupAuthHarness(options: Pick<BuildAppOptions, "registerV1"> = {}): void {
  beforeAll(async () => {
    const url = prepareTestDatabase();
    prisma = createPrismaClient(url);
    await seedBase(prisma);
    boss = createQueue({
      connectionString: url,
      role: "api",
      onError: (error) => {
        throw error;
      },
    });
    await boss.start();
    await ensureQueues(boss);
    app = await buildApp(testConfig({ DATABASE_URL: url }), {
      logger: false,
      readinessChecks: {},
      deps: { prisma, boss, encryptor, storage },
      ...options,
    });
  });

  afterAll(async () => {
    // Remove só os jobs de e-mail criados por este arquivo (banco de teste): nenhum worker os
    // processa aqui, e deixá-los atrasaria o teste do worker em jobs.integration.test.ts.
    if (prisma && boss) {
      const ids = await prisma.$queryRaw<{ id: string }[]>`
      SELECT id::text FROM pgboss.job WHERE name = ${QUEUE.emailSend} AND created_on >= ${startedAt}`;
      if (ids.length > 0)
        await boss.deleteJob(
          QUEUE.emailSend,
          ids.map((row) => row.id),
        );
    }
    await app?.close();
    await boss?.stop({ graceful: false });
    await prisma?.$disconnect();
  });
}

let ipCounter = 0;
// IPv6 aleatório por execução, com o contador dentro dos primeiros 64 bits: os limites
// por IP agrupam IPv6 por bloco /64, então cada requisição precisa de um bloco próprio.
// Bloqueios gravados no banco de teste por execuções anteriores nunca atingem esta.
const RUN_IP_PREFIX = `fd${randomBytes(1).toString("hex")}:${randomBytes(2).toString("hex")}:${randomBytes(2).toString("hex")}`;

/** IP de teste único (nesta execução e entre execuções), em um bloco /64 próprio. */
export function uniqueIp(): string {
  ipCounter += 1;
  return `${RUN_IP_PREFIX}:${ipCounter.toString(16)}::1`;
}

/** Cada requisição de teste vem de um IP diferente, para não esbarrar nos limites por IP. */
export function send(options: InjectOptions): Promise<LightMyRequestResponse> {
  return app.inject({ remoteAddress: uniqueIp(), ...options });
}

/** E-mails enfileirados (cifrados) para um destinatário nesta execução. */
export async function emailsTo(to: string): Promise<{ subject: string; text: string }[]> {
  const rows = await prisma.$queryRaw<{ data: { encrypted: string } }[]>`
    SELECT data FROM pgboss.job
    WHERE name = 'email-send' AND created_on >= ${startedAt}
    ORDER BY created_on`;
  const found: { to: string; subject: string; text: string }[] = [];
  for (const row of rows) {
    try {
      found.push(JSON.parse(encryptor.decrypt(row.data.encrypted, "job:email-send")));
    } catch (error) {
      // Jobs de outros arquivos de teste usam outra chave (gerada por execução).
      if (!(error instanceof DecryptionError)) throw error;
    }
  }
  return found.filter((message) => message.to === to);
}

export function tokenFrom(text: string): string {
  const match = /token=([A-Za-z0-9_-]+)/.exec(text);
  if (!match?.[1]) throw new Error("token não encontrado no e-mail");
  return match[1];
}

export function birthDateYearsAgo(years: number, extraDays = 0): string {
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() - years);
  date.setUTCDate(date.getUTCDate() + extraDays);
  return date.toISOString().slice(0, 10);
}

export function registerBody(email: string, overrides: Record<string, unknown> = {}) {
  return {
    displayName: "Pessoa Exemplo",
    email,
    password: PASSWORD,
    birthDate: "1990-05-10",
    acceptTerms: true,
    declareAdult: true,
    ...overrides,
  };
}

export async function registerUser(email = uniqueEmail()) {
  const res = await send({
    method: "POST",
    url: "/v1/auth/register",
    headers: { origin: ORIGIN },
    payload: registerBody(email),
  });
  expect(res.statusCode).toBe(202);
  return email;
}

export async function loginAs(
  email: string,
  password = PASSWORD,
): Promise<{ res: LightMyRequestResponse; token: string; csrf: string }> {
  const res = await send({
    method: "POST",
    url: "/v1/auth/login",
    headers: { origin: ORIGIN, "user-agent": UA },
    payload: { email, password },
  });
  const cookie = res.cookies.find((c) => c.name === COOKIE);
  return {
    res,
    token: cookie?.value ?? "",
    csrf: res.statusCode === 200 ? res.json().csrfToken : "",
  };
}

export function authed(token: string, csrf?: string) {
  return {
    origin: ORIGIN,
    cookie: `${COOKIE}=${token}`,
    ...(csrf ? { "x-csrf-token": csrf } : {}),
  };
}

/** Dependências reais (mesmas do app) para chamar serviços diretamente nos testes. */
export function authDeps(): AuthDeps {
  return { config, prisma, boss, encryptor };
}

/** Conta cadastrada e com e-mail confirmado (direto no banco de teste), já com sessão. */
export async function verifiedSession(email = uniqueEmail()) {
  await registerUser(email);
  await prisma.user.update({ where: { email }, data: { emailVerifiedAt: new Date() } });
  const session = await loginAs(email);
  expect(session.res.statusCode).toBe(200);
  return { email, ...session };
}

/**
 * Sessão de administrador pronta para o painel (§4.4): papel ADMIN e verificação em duas
 * etapas confirmada nesta sessão.
 */
export async function adminSession(
  role: "ADMIN" | "SUPER_ADMIN" = "ADMIN",
  // Padrão: moderação, o que um ADMIN fazia antes dos papéis da Fase 4 (ADR 0028).
  adminRoles: ("SUPPORT" | "MODERATOR" | "FINANCE")[] = role === "ADMIN" ? ["MODERATOR"] : [],
) {
  const email = uniqueEmail("admin");
  await registerUser(email);
  await prisma.user.update({
    where: { email },
    data: { role, adminRoles, emailVerifiedAt: new Date() },
  });
  const { token, csrf } = await loginAs(email);
  const setup = await send({
    method: "POST",
    url: "/v1/auth/two-factor/setup",
    headers: authed(token, csrf),
    payload: { currentPassword: PASSWORD },
  });
  const confirm = await send({
    method: "POST",
    url: "/v1/auth/two-factor/confirm",
    headers: authed(token, csrf),
    payload: { code: totpAt(setup.json().secret, new Date()) },
  });
  expect(confirm.statusCode).toBe(200);
  return { email, token, csrf };
}

/** Criador pronto (perfil criado direto no banco de teste), já com sessão. */
export async function creatorSession(email = uniqueEmail("criador")) {
  const session = await verifiedSession(email);
  const user = await prisma.user.update({ where: { email }, data: { role: "CREATOR" } });
  const handle = `t_${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
  const profile = await prisma.creatorProfile.create({
    data: { userId: user.id, handle, publicName: "Criador Teste" },
  });
  return { ...session, userId: user.id, creatorId: profile.id, handle };
}
