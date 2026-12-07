import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { QUEUE } from "../../jobs/queue.js";
import { SANDBOX_CARD_TOKENS } from "../../providers/payments/sandbox-payment-provider.js";
import {
  adminSession,
  authed,
  boss,
  creatorSession,
  prisma,
  send,
  setupAuthHarness,
  verifiedSession,
} from "../../test/auth-harness.js";

setupAuthHarness();

type Session = { token: string; csrf: string };

function call(s: Session, method: "GET" | "POST", url: string, payload?: object) {
  return send({
    method,
    url: `/v1${url}`,
    headers: {
      ...authed(s.token, method === "POST" ? s.csrf : undefined),
      ...(url === "/checkout" ? { "idempotency-key": randomUUID() } : {}),
    },
    ...(payload ? { payload } : {}),
  });
}

describe("assinaturas e jobs com falha no painel (§4.4, ADR 0031)", () => {
  it("administração encontra a assinatura e vê o histórico de estados e pagamentos", async () => {
    const support = await adminSession("ADMIN", ["SUPPORT"]);
    const creator = await creatorSession();
    await prisma.creatorProfile.update({
      where: { id: creator.creatorId },
      data: { status: "ACTIVE", kycApprovedAt: new Date() },
    });
    const plan = await prisma.plan.create({
      data: {
        creatorId: creator.creatorId,
        name: "Apoio",
        benefits: ["Posts exclusivos"],
        position: 0,
        prices: { create: { amountCents: 1500 } },
      },
    });
    const fan = await verifiedSession();
    const started = await call(fan, "POST", "/checkout", {
      planId: plan.id,
      method: "CARD",
      cardToken: SANDBOX_CARD_TOKENS.approve,
    });
    expect(started.statusCode).toBe(201);

    const list = await call(
      support,
      "GET",
      `/admin/subscriptions?q=${encodeURIComponent(fan.email)}`,
    );
    expect(list.statusCode).toBe(200);
    expect(list.json().items).toEqual([
      expect.objectContaining({
        id: started.json().id,
        status: "ACTIVE",
        planName: "Apoio",
        amountCents: 1500,
        isTest: true,
      }),
    ]);
    const detail = await call(support, "GET", `/admin/subscriptions/${started.json().id}`);
    expect(detail.json().events.at(-1)).toMatchObject({ to: "ACTIVE", source: "PAYMENT" });
    expect(detail.json().payments[0]).toMatchObject({ status: "CONFIRMED", amountCents: 1500 });
    expect((await call(fan, "GET", "/admin/subscriptions")).statusCode).toBe(403);
  });

  it("job com falha aparece sem dados internos; só o super administrador repete, com auditoria", async () => {
    const support = await adminSession("ADMIN", ["SUPPORT", "MODERATOR", "FINANCE"]);
    const superAdmin = await adminSession("SUPER_ADMIN");
    const id = await boss.send(QUEUE.riskScan, { secret: "não sai" }, { retryLimit: 0 });
    expect(id).toBeTruthy();
    const jobId = id ?? "";
    await boss.fail(QUEUE.riskScan, jobId, { message: "Falha simulada no teste", stack: "pilha" });

    const list = await call(support, "GET", "/admin/jobs/failed");
    expect(list.statusCode).toBe(200);
    const item = list.json().items.find((job: { id: string }) => job.id === jobId);
    expect(item).toMatchObject({ queue: QUEUE.riskScan, error: "Falha simulada no teste" });
    expect(JSON.stringify(item)).not.toContain("não sai");
    expect(JSON.stringify(item)).not.toContain("pilha");

    const body = { queue: QUEUE.riskScan };
    expect((await call(support, "POST", `/admin/jobs/${jobId}/retry`, body)).statusCode).toBe(403);
    const retry = await call(superAdmin, "POST", `/admin/jobs/${jobId}/retry`, body);
    expect(retry.json()).toEqual({ retried: true });
    const [job] = await boss.findJobs(QUEUE.riskScan, { id: jobId });
    expect(job?.state).not.toBe("failed");
    expect(
      await prisma.auditLog.count({ where: { action: "admin.job.retried", resourceId: jobId } }),
    ).toBe(1);
    // Repetir de novo: o job não está mais com falha.
    expect((await call(superAdmin, "POST", `/admin/jobs/${jobId}/retry`, body)).statusCode).toBe(
      404,
    );
    await boss.deleteJob(QUEUE.riskScan, jobId);
  });
});
