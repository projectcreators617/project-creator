/**
 * Jobs com falha (§4.4, ADR 0031): lidos e repetidos pela API pública do pg-boss
 * (`findJobs`, `retry`), nunca pelas tabelas internas. Só a mensagem do erro sai daqui: os
 * dados do job (e-mails, ids) e a pilha ficam no banco e nos logs.
 */
import type { FailedJob, FailedJobsResponse } from "@pc/contracts";
import type { PgBoss } from "pg-boss";
import type { RequestMeta } from "../../shared/db.js";
import type { Db } from "../../shared/db.js";
import { NotFoundError } from "../../shared/errors.js";
import { QUEUE } from "../../jobs/queue.js";
import { recordAudit } from "../audit/audit.service.js";

/** Quantos jobs de cada fila olhar (os mais antigos primeiro, como o pg-boss devolve). */
const SCAN_LIMIT = 1000;
const MAX_ITEMS = 200;
const ERROR_MAX = 300;

/** Filas com worker. A de mortos (dead letter) guarda cópias: repetir lá não roda nada. */
const QUEUES: readonly string[] = Object.values(QUEUE).filter(
  (queue) => queue !== QUEUE.deadLetter,
);

function errorOf(output: unknown): string | null {
  if (!output || typeof output !== "object") return null;
  const message = (output as { message?: unknown }).message;
  if (typeof message !== "string") return null;
  return message.length > ERROR_MAX ? `${message.slice(0, ERROR_MAX - 1)}…` : message;
}

export async function listFailedJobs(boss: PgBoss): Promise<FailedJobsResponse> {
  const items: FailedJob[] = [];
  for (const queue of QUEUES) {
    const jobs = await boss.findJobs(queue, { limit: SCAN_LIMIT });
    for (const job of jobs) {
      if (job.state !== "failed") continue;
      items.push({
        id: job.id,
        queue,
        attempts: job.retryCount + 1,
        createdAt: job.createdOn.toISOString(),
        failedAt: job.completedOn?.toISOString() ?? null,
        error: errorOf(job.output),
      });
    }
  }
  items.sort((a, b) => (b.failedAt ?? b.createdAt).localeCompare(a.failedAt ?? a.createdAt));
  return { items: items.slice(0, MAX_ITEMS) };
}

/** Põe o job de volta na fila (nova tentativa), com auditoria. */
export async function retryFailedJob(
  boss: PgBoss,
  db: Db,
  actorUserId: string,
  queue: string,
  id: string,
  meta: RequestMeta,
): Promise<{ retried: boolean }> {
  if (!QUEUES.includes(queue)) throw new NotFoundError();
  const [job] = await boss.findJobs(queue, { id });
  if (!job || job.state !== "failed") throw new NotFoundError();
  const result = await boss.retry(queue, id);
  await recordAudit(
    db,
    {
      action: "admin.job.retried",
      actorType: "ADMIN",
      actorUserId,
      resourceType: "Job",
      resourceId: id,
      before: { queue, state: job.state, attempts: job.retryCount + 1 },
      after: { retried: result.affected > 0 },
    },
    meta,
  );
  return { retried: result.affected > 0 };
}
