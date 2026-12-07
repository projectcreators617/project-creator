import { describe, expect, it } from "vitest";
import { BRAND } from "@pc/contracts";
import {
  authed,
  boss,
  config,
  emailsTo,
  encryptor,
  prisma,
  send,
  setupAuthHarness,
  storage,
  verifiedSession,
} from "../../test/auth-harness.js";
import { processDataExports } from "./data-export.service.js";

setupAuthHarness();

type Session = Awaited<ReturnType<typeof verifiedSession>>;

const jobDeps = () => ({ prisma, storage, boss, encryptor, config, brandName: BRAND.name });

function api(session: Session, method: "GET" | "POST", url: string) {
  return send({
    method,
    url: `/v1${url}`,
    headers: authed(session.token, method === "POST" ? session.csrf : undefined),
  });
}

async function download(session: Session, id: string, file: "json" | "text") {
  const res = await api(session, "GET", `/me/data-exports/${id}/download?file=${file}`);
  if (res.statusCode !== 200) return { status: res.statusCode, body: "", type: "" };
  const path = (res.json().url as string).replace(/^\/api/, "");
  const fileRes = await send({ method: "GET", url: path });
  return {
    status: fileRes.statusCode,
    body: fileRes.body,
    type: String(fileRes.headers["content-type"]),
  };
}

describe("cópia dos dados do titular", () => {
  it("pede, gera por job, avisa por e-mail, baixa só o próprio e apaga no prazo", async () => {
    const owner = await verifiedSession();
    const stranger = await verifiedSession();

    expect((await send({ method: "GET", url: "/v1/me/data-exports" })).statusCode).toBe(401);

    const requested = await api(owner, "POST", "/me/data-exports");
    expect(requested.statusCode).toBe(202);
    const [pending] = requested.json().exports;
    expect(pending).toMatchObject({ status: "PENDING" });
    expect(requested.json().nextRequestAt).not.toBeNull();
    // Um pedido por intervalo configurado.
    expect((await api(owner, "POST", "/me/data-exports")).statusCode).toBe(409);
    // Pendente ainda não baixa.
    expect((await download(owner, pending.id, "json")).status).toBe(409);

    const now = new Date();
    expect(await processDataExports(jobDeps(), now)).toBeGreaterThanOrEqual(1);
    const ready = (await api(owner, "GET", "/me/data-exports")).json().exports[0];
    expect(ready).toMatchObject({ id: pending.id, status: "READY" });
    expect((await emailsTo(owner.email)).some((m) => m.subject.startsWith("Sua cópia"))).toBe(true);

    const json = await download(owner, pending.id, "json");
    expect(json.status).toBe(200);
    expect(json.type).toContain("application/json");
    const data = JSON.parse(json.body);
    expect(data.account).toMatchObject({ email: owner.email, twoFactorEnabled: false });
    expect(data.sessions.length).toBeGreaterThan(0);
    expect(data.consents.length).toBeGreaterThan(0);
    // Nada de segredos.
    expect(json.body).not.toMatch(/passwordHash|tokenHash|\$argon2/);

    const text = await download(owner, pending.id, "text");
    expect(text.status).toBe(200);
    expect(text.type).toContain("text/plain");
    expect(text.body).toContain(owner.email);

    // Outra pessoa não acha o pedido.
    expect((await download(stranger, pending.id, "json")).status).toBe(404);

    const row = await prisma.dataExport.findUniqueOrThrow({ where: { id: pending.id } });
    const audits = await prisma.auditLog.findMany({
      where: { resourceType: "DataExport", resourceId: pending.id },
    });
    expect(audits.map((a) => a.action).sort()).toEqual([
      "privacy.export.downloaded",
      "privacy.export.downloaded",
      "privacy.export.requested",
    ]);

    // Prazo vencido: arquivos apagados e download recusado.
    const later = new Date((row.expiresAt ?? now).getTime() + 1000);
    await processDataExports(jobDeps(), later);
    const expired = await prisma.dataExport.findUniqueOrThrow({ where: { id: pending.id } });
    expect(expired).toMatchObject({ status: "EXPIRED", jsonKey: null, textKey: null });
    expect(await storage.stat("PRIVATE", row.jsonKey ?? "")).toBeNull();
    expect((await download(owner, pending.id, "json")).status).toBe(409);
  });
});
