/**
 * Rotação da chave de dados (runbook "vazamento de credencial"): recifra com a chave ATIVA
 * tudo o que está guardado com uma versão anterior, para que a chave antiga possa sair de
 * DATA_ENCRYPTION_KEYS. Idempotente: o que já usa a chave ativa fica como está.
 *
 * Campos guardados: segredo do 2FA e documento/chave Pix dos dados de recebimento. Jobs de
 * e-mail cifrados são temporários: espere a fila esvaziar antes de retirar a chave antiga.
 */
import type { PrismaClient } from "@pc/db";
import { DataEncryptor } from "./encryption.js";

const PAGE = 200;

interface AccountRow {
  id: string;
  creatorId: string;
  documentEncrypted: string;
  pixKeyEncrypted: string;
}

/** Contextos (AAD) usados na cifragem: precisam ser os mesmos dos serviços. */
export const totpSecretContext = (userId: string) => `auth:totp-secret:${userId}`;
export const payoutAccountContext = (creatorId: string) => `payout-account:${creatorId}`;

export interface ReencryptResult {
  twoFactorSecrets: number;
  payoutAccounts: number;
}

export async function reencryptStoredSecrets(
  prisma: PrismaClient,
  encryptor: DataEncryptor,
  options: {
    dryRun?: boolean;
    /** Limita a alguns titulares (rodar em partes ou num teste). Padrão: tudo. */
    only?: { userIds: string[]; creatorIds: string[] };
  } = {},
): Promise<ReencryptResult> {
  const active = encryptor.activeVersion;
  const outdated = (payload: string) => DataEncryptor.keyVersionOf(payload) < active;
  const result: ReencryptResult = { twoFactorSecrets: 0, payoutAccounts: 0 };

  let cursor: string | undefined;
  for (;;) {
    const rows = await prisma.twoFactorSecret.findMany({
      where: {
        keyVersion: { lt: active },
        ...(options.only ? { userId: { in: options.only.userIds } } : {}),
      },
      orderBy: { id: "asc" },
      take: PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { id: true, userId: true, secretEncrypted: true },
    });
    if (rows.length === 0) break;
    for (const row of rows) {
      result.twoFactorSecrets += 1;
      if (options.dryRun) continue;
      const context = totpSecretContext(row.userId);
      const secret = encryptor.decrypt(row.secretEncrypted, context);
      // Só troca se ninguém mudou o segredo enquanto isso (ex.: o usuário refez o 2FA).
      await prisma.twoFactorSecret.updateMany({
        where: { id: row.id, secretEncrypted: row.secretEncrypted },
        data: { secretEncrypted: encryptor.encrypt(secret, context), keyVersion: active },
      });
    }
    cursor = rows.at(-1)?.id;
  }

  cursor = undefined;
  for (;;) {
    const rows: AccountRow[] = await prisma.payoutAccount.findMany({
      ...(options.only ? { where: { creatorId: { in: options.only.creatorIds } } } : {}),
      orderBy: { id: "asc" },
      take: PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { id: true, creatorId: true, documentEncrypted: true, pixKeyEncrypted: true },
    });
    if (rows.length === 0) break;
    for (const row of rows) {
      if (!outdated(row.documentEncrypted) && !outdated(row.pixKeyEncrypted)) continue;
      result.payoutAccounts += 1;
      if (options.dryRun) continue;
      const context = payoutAccountContext(row.creatorId);
      const again = (payload: string) =>
        outdated(payload)
          ? encryptor.encrypt(encryptor.decrypt(payload, context), context)
          : payload;
      // O gatilho do banco só aceita esta mudança: campos cifrados para uma chave mais nova.
      await prisma.payoutAccount.update({
        where: { id: row.id },
        data: {
          documentEncrypted: again(row.documentEncrypted),
          pixKeyEncrypted: again(row.pixKeyEncrypted),
        },
      });
    }
    cursor = rows.at(-1)?.id;
  }
  return result;
}
