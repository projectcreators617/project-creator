/**
 * Pagamentos na administração (§4.4): consulta para ADMIN; reembolso concedido (D52) só para
 * SUPER_ADMIN (as rotas decidem). Registros de teste aparecem marcados.
 */
import type { AdminPayment, AdminPaymentsQuery, AdminPaymentsResponse } from "@pc/contracts";
import type { Prisma, PrismaClient } from "@pc/db";

const PAGE = 50;

const adminPaymentInclude = {
  payer: { select: { displayName: true, email: true } },
  creator: { select: { handle: true, publicName: true } },
  refund: { select: { status: true, reason: true, failureReason: true, note: true } },
} satisfies Prisma.PaymentInclude;

type AdminPaymentRow = Prisma.PaymentGetPayload<{ include: typeof adminPaymentInclude }>;

function toAdminPayment(row: AdminPaymentRow): AdminPayment {
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    confirmedAt: row.confirmedAt?.toISOString() ?? null,
    amountCents: row.amountCents,
    providerFeeCents: row.providerFeeCents,
    method: row.method,
    status: row.status,
    isTest: row.isTest,
    surplus: row.surplus,
    lateConfirmation: row.lateConfirmation,
    payer: row.payer,
    creator: row.creator,
    subscriptionId: row.subscriptionId,
    refund: row.refund,
    chargedBackAt: row.chargedBackAt?.toISOString() ?? null,
    canRefund: row.status === "CONFIRMED" && (!row.refund || row.refund.status === "FAILED"),
  };
}

/** Mais recentes primeiro; o id (UUID v7) segue a ordem de criação e serve de cursor. */
export async function listAdminPayments(
  prisma: PrismaClient,
  query: AdminPaymentsQuery,
): Promise<AdminPaymentsResponse> {
  const rows = await prisma.payment.findMany({
    where: {
      ...(query.status ? { status: query.status } : {}),
      ...(query.surplus ? { surplus: true } : {}),
      ...(query.cursor ? { id: { lt: query.cursor } } : {}),
    },
    include: adminPaymentInclude,
    orderBy: { id: "desc" },
    take: PAGE + 1,
  });
  const page = rows.slice(0, PAGE);
  return {
    payments: page.map(toAdminPayment),
    nextCursor: rows.length > PAGE ? (page.at(-1)?.id ?? null) : null,
  };
}

export async function getAdminPayment(
  prisma: PrismaClient,
  paymentId: string,
): Promise<AdminPayment | null> {
  const row = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: adminPaymentInclude,
  });
  return row ? toAdminPayment(row) : null;
}
