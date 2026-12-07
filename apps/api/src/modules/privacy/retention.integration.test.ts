import { describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { prisma, setupAuthHarness, verifiedSession } from "../../test/auth-harness.js";
import { runDataRetention } from "./retention.service.js";

setupAuthHarness();

const DAY = 86_400_000;
const hash = () => randomBytes(32).toString("hex");

describe("limpeza de dados vencidos", () => {
  it("apaga só o que passou do prazo", async () => {
    const { email } = await verifiedSession();
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    // Data real: outros arquivos de teste rodam em paralelo e só registros antigos podem sair.
    const now = new Date();
    const old = new Date(now.getTime() - 31 * DAY);
    const recent = new Date(now.getTime() - DAY);

    const oldSession = await prisma.session.create({
      data: { userId: user.id, tokenHash: hash(), expiresAt: old, lastSeenAt: old },
    });
    const liveSession = await prisma.session.create({
      data: {
        userId: user.id,
        tokenHash: hash(),
        expiresAt: new Date(now.getTime() + DAY),
        lastSeenAt: recent,
      },
    });
    const oldToken = await prisma.passwordResetToken.create({
      data: { userId: user.id, tokenHash: hash(), expiresAt: old },
    });
    const freshToken = await prisma.passwordResetToken.create({
      data: { userId: user.id, tokenHash: hash(), expiresAt: new Date(now.getTime() + DAY) },
    });

    const result = await runDataRetention(prisma, now);
    expect(result.sessions).toBeGreaterThanOrEqual(1);
    expect(result.tokens).toBeGreaterThanOrEqual(1);
    expect(await prisma.session.findUnique({ where: { id: oldSession.id } })).toBeNull();
    expect(await prisma.session.findUnique({ where: { id: liveSession.id } })).not.toBeNull();
    expect(await prisma.passwordResetToken.findUnique({ where: { id: oldToken.id } })).toBeNull();
    expect(
      await prisma.passwordResetToken.findUnique({ where: { id: freshToken.id } }),
    ).not.toBeNull();
  });
});
