import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createPaymentProvider } from "../../providers/payments/index.js";
import {
  authDeps,
  authed,
  config,
  creatorSession,
  emailsTo,
  prisma,
  send,
  setupAuthHarness,
  storage,
  verifiedSession,
} from "../../test/auth-harness.js";
import { deletedUserIdsFromAudit, reapplyDeletions, userIdsFromText } from "./reapply-deletions.js";

setupAuthHarness();

const deps = () => ({ ...authDeps(), storage, provider: createPaymentProvider(config, prisma) });

describe("reaplicar exclusões depois de restaurar um backup", () => {
  it("lê ids de linhas de log ou de uma lista, sem repetir", () => {
    const id = randomUUID();
    const other = randomUUID();
    const text = [
      `{"level":30,"event":"privacy.account.deleted","userId":"${id}","msg":"conta excluída"}`,
      ` ${other} `,
      id.toUpperCase(),
      "linha qualquer",
    ].join("\n");
    expect(userIdsFromText(text).sort()).toEqual([id, other].sort());
  });

  it("simula sem mudar nada; com apply anonimiza só quem voltou com dados", async () => {
    const restored = await verifiedSession();
    const restoredUser = await prisma.user.findUniqueOrThrow({ where: { email: restored.email } });
    const creator = await creatorSession();
    const creatorUser = await prisma.user.findUniqueOrThrow({ where: { email: creator.email } });

    // Uma exclusão de verdade pelo painel: fica na auditoria e já está anonimizada.
    const gone = await verifiedSession();
    const goneUser = await prisma.user.findUniqueOrThrow({ where: { email: gone.email } });
    const deleted = await send({
      method: "POST",
      url: "/v1/me/account/delete",
      headers: authed(gone.token, gone.csrf),
      payload: { currentPassword: "Ventania-azul-42", confirmation: "EXCLUIR" },
    });
    expect(deleted.statusCode).toBe(204);
    expect(await deletedUserIdsFromAudit(prisma)).toContain(goneUser.id);

    const ids = [restoredUser.id, creatorUser.id, goneUser.id, randomUUID()];
    const dry = await reapplyDeletions(deps(), ids, { apply: false });
    expect(dry).toMatchObject({ checked: 4, alreadyDeleted: 1, missing: 1 });
    expect(dry.reapplied.sort()).toEqual([restoredUser.id, creatorUser.id].sort());
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { id: restoredUser.id } })).deletedAt,
    ).toBeNull();

    const applied = await reapplyDeletions(deps(), ids, { apply: true });
    expect(applied.reapplied).toHaveLength(2);
    const after = await prisma.user.findUniqueOrThrow({ where: { id: restoredUser.id } });
    expect(after).toMatchObject({ displayName: "Conta excluída" });
    expect(after.deletedAt).not.toBeNull();
    expect(after.email).toBe(`excluida-${restoredUser.id}@anonimo.invalid`);
    const profile = await prisma.creatorProfile.findUniqueOrThrow({
      where: { userId: creatorUser.id },
    });
    expect(profile).toMatchObject({ status: "CLOSED", publicName: "Perfil removido" });

    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { action: "privacy.account.deletion_reapplied", resourceId: restoredUser.id },
    });
    expect(audit).toMatchObject({ actorType: "SYSTEM", actorUserId: null });
    // Quem já foi avisado da exclusão não recebe o aviso de novo.
    const notices = (await emailsTo(restored.email)).filter((mail) => /exclu/i.test(mail.subject));
    expect(notices).toEqual([]);

    // Rodar de novo não faz nada.
    const again = await reapplyDeletions(deps(), ids, { apply: true });
    expect(again).toMatchObject({ alreadyDeleted: 3, missing: 1, reapplied: [] });
  });
});
