import { fromPrisma, type PgBoss } from "pg-boss";
import { z } from "zod";
import type { EmailMessage, EmailProvider } from "../providers/email/email-provider.js";
import type { DataEncryptor } from "../shared/security/encryption.js";
import { QUEUE } from "./queue.js";

/**
 * O e-mail pode conter links com tokens de uso único. O conteúdo do job é CIFRADO,
 * para que um vazamento da tabela de jobs não entregue tokens válidos.
 */
const ENCRYPTION_CONTEXT = "job:email-send";

const emailMessageSchema = z.object({
  to: z.email(),
  subject: z.string().min(1).max(200),
  text: z.string().min(1),
  html: z.string().min(1).optional(),
});

const jobDataSchema = z.object({ encrypted: z.string().min(1) });
export type EmailJobData = z.infer<typeof jobDataSchema>;

/** Transação do Prisma (ou o próprio client) onde o job deve ser gravado. */
export type PrismaTransactionLike = Parameters<typeof fromPrisma>[0];

export async function enqueueEmail(
  deps: { boss: PgBoss; encryptor: DataEncryptor },
  message: EmailMessage,
  options: { tx?: PrismaTransactionLike } = {},
): Promise<string> {
  const valid = emailMessageSchema.parse(message);
  const data: EmailJobData = {
    encrypted: deps.encryptor.encrypt(JSON.stringify(valid), ENCRYPTION_CONTEXT),
  };
  const id = await deps.boss.send(
    QUEUE.emailSend,
    data,
    options.tx ? { db: fromPrisma(options.tx) } : {},
  );
  if (!id) throw new Error("A fila não aceitou o job de e-mail.");
  return id;
}

/** Processa um job: decifra, valida e envia. Lança em caso de falha (a fila faz o retry). */
export async function processEmailJob(
  deps: { provider: EmailProvider; encryptor: DataEncryptor },
  rawData: unknown,
): Promise<{ providerMessageId: string }> {
  const { encrypted } = jobDataSchema.parse(rawData);
  const message = emailMessageSchema.parse(
    JSON.parse(deps.encryptor.decrypt(encrypted, ENCRYPTION_CONTEXT)),
  );
  return deps.provider.send(message);
}
