import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { creatorSession, prisma, setupAuthHarness } from "../../test/auth-harness.js";
import { DataEncryptor, parseKeyring } from "./encryption.js";
import { payoutAccountContext, reencryptStoredSecrets, totpSecretContext } from "./reencrypt.js";

setupAuthHarness();

// Chaves só deste teste: a "antiga" (v1) e a nova (v2).
const oldKey = `1:${randomBytes(32).toString("base64")}`;
const newKey = `2:${randomBytes(32).toString("base64")}`;
const before = new DataEncryptor(parseKeyring(oldKey, 1));
const after = new DataEncryptor(parseKeyring(`${oldKey},${newKey}`, 2));

describe("rotação da chave de dados", () => {
  it("recifra 2FA e dados de recebimento com a chave nova; o banco só aceita subir a versão", async () => {
    const creator = await creatorSession();
    const totpContext = totpSecretContext(creator.userId);
    const payoutContext = payoutAccountContext(creator.creatorId);
    await prisma.twoFactorSecret.create({
      data: {
        userId: creator.userId,
        secretEncrypted: before.encrypt("SEGREDO-TOTP", totpContext),
        keyVersion: 1,
        confirmedAt: new Date(),
      },
    });
    const account = await prisma.payoutAccount.create({
      data: {
        creatorId: creator.creatorId,
        personType: "INDIVIDUAL",
        holderName: "Titular Teste",
        documentEncrypted: before.encrypt("52998224725", payoutContext),
        documentMasked: "***.982.247-**",
        pixKeyType: "CPF",
        pixKeyEncrypted: before.encrypt("52998224725", payoutContext),
        pixKeyMasked: "***.982.247-**",
        keyCheck: "SANDBOX",
        isTest: true,
        createdByUserId: creator.userId,
      },
    });

    // Só os registros deste teste: o resto do banco de testes usa a chave dos outros testes.
    const only = { userIds: [creator.userId], creatorIds: [creator.creatorId] };
    const simulated = await reencryptStoredSecrets(prisma, after, { dryRun: true, only });
    expect(simulated).toEqual({ twoFactorSecrets: 1, payoutAccounts: 1 });
    const untouched = await prisma.payoutAccount.findUniqueOrThrow({ where: { id: account.id } });
    expect(DataEncryptor.keyVersionOf(untouched.documentEncrypted)).toBe(1);

    expect(await reencryptStoredSecrets(prisma, after, { only })).toEqual(simulated);
    const secret = await prisma.twoFactorSecret.findUniqueOrThrow({
      where: { userId: creator.userId },
    });
    expect(secret.keyVersion).toBe(2);
    expect(after.decrypt(secret.secretEncrypted, totpContext)).toBe("SEGREDO-TOTP");
    const rotated = await prisma.payoutAccount.findUniqueOrThrow({ where: { id: account.id } });
    expect(DataEncryptor.keyVersionOf(rotated.documentEncrypted)).toBe(2);
    expect(DataEncryptor.keyVersionOf(rotated.pixKeyEncrypted)).toBe(2);
    // Só com a chave nova: a antiga pode sair de DATA_ENCRYPTION_KEYS.
    const onlyNew = new DataEncryptor(parseKeyring(newKey, 2));
    expect(onlyNew.decrypt(rotated.pixKeyEncrypted, payoutContext)).toBe("52998224725");

    // De novo: nada a fazer para estes registros.
    expect(await reencryptStoredSecrets(prisma, after, { dryRun: true, only })).toEqual({
      twoFactorSecrets: 0,
      payoutAccounts: 0,
    });

    // O gatilho continua recusando qualquer outra mudança, e voltar para a chave antiga.
    await expect(
      prisma.payoutAccount.update({
        where: { id: account.id },
        data: { holderName: "Outro Nome" },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.payoutAccount.update({
        where: { id: account.id },
        data: { documentEncrypted: before.encrypt("52998224725", payoutContext) },
      }),
    ).rejects.toThrow();
  });
});
