/**
 * Simulador de pagamentos (§10.2, §10.3). Nenhuma cobrança real: guarda o "lado do provedor"
 * na tabela SandboxCharge e envia avisos assinados (HMAC-SHA256) pelo mesmo caminho de um
 * provedor real. Cenários: aprovado, recusado, pendente (atrasado), expirado, aviso
 * duplicado, aviso fora de ordem, reembolso e contestação no cartão (chargeback).
 *
 * Cartão: o token decide o resultado ("tok_sandbox_approve", "tok_sandbox_decline",
 * "tok_sandbox_pending"). Nenhum dado de cartão existe aqui.
 */
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { percentOfCents } from "@pc/contracts";
import type { PrismaClient, SandboxChargeModel as SandboxCharge } from "@pc/db";
import { z } from "zod";
import { getSandboxPaymentsSetting } from "../../modules/settings/settings.service.js";
import {
  ProviderRequestError,
  WebhookSignatureError,
  type PaymentProvider,
  type ProviderCharge,
  type ProviderEvent,
  type ProviderPaymentMethod,
  type ProviderPayout,
} from "./payment-provider.js";

export const SANDBOX_SIGNATURE_HEADER = "x-sandbox-signature";
/** Aviso assinado há mais tempo que isso é recusado (contra reenvio de aviso capturado). */
const SIGNATURE_TOLERANCE_SECONDS = 300;

export const SANDBOX_CARD_TOKENS = {
  approve: "tok_sandbox_approve",
  decline: "tok_sandbox_decline",
  pending: "tok_sandbox_pending",
} as const;

export type SandboxScenario =
  | "pay"
  | "fail"
  | "expire"
  /** Paga e envia o mesmo aviso duas vezes. */
  | "pay_duplicate"
  /** Paga e depois envia um aviso mais antigo ("pendente"), que não pode voltar o estado. */
  | "pay_out_of_order"
  /** Cobrança de cartão já paga é contestada pelo titular. */
  | "chargeback";

/** Como o aviso chega à nossa API (HTTP no provedor real; direto no processo aqui). */
export type WebhookDelivery = (
  rawBody: string,
  headers: Record<string, string>,
) => Promise<unknown>;

const chargeSchema = z.object({
  id: z.string().startsWith("sbx_ch_"),
  reference: z.string().min(1),
  method: z.enum(["PIX", "CARD"]),
  status: z.enum(["PENDING", "PAID", "FAILED", "EXPIRED", "CANCELED", "REFUNDED", "CHARGEBACK"]),
  amountCents: z.number().int().positive(),
  feeCents: z.number().int().min(0).nullable(),
  failureReason: z.string().nullable(),
  pixCopyPaste: z.string().nullable(),
  expiresAt: z.iso.datetime().nullable(),
  updatedAt: z.iso.datetime(),
});

const eventSchema = z.object({
  id: z.string().startsWith("evt_sbx_"),
  type: z.string().min(1).max(100),
  occurredAt: z.iso.datetime(),
  data: z.object({ charge: chargeSchema.nullable() }),
});
type SandboxEventPayload = z.infer<typeof eventSchema>;

/** Estados de cobrança que já foi paga (a taxa é conhecida). */
const PAID_STATES = new Set<SandboxCharge["status"]>(["PAID", "REFUNDED", "CHARGEBACK"]);

function toProviderCharge(row: SandboxCharge, expiresAt: Date | null = null): ProviderCharge {
  return {
    id: row.id,
    reference: row.externalReference,
    method: row.method,
    status: row.status,
    amountCents: row.amountCents,
    // Como num provedor real: a taxa só é informada depois que o dinheiro entra.
    feeCents: PAID_STATES.has(row.status) ? row.feeCents : null,
    failureReason: row.status === "FAILED" ? "Cartão recusado (simulação)." : null,
    pixCopyPaste: row.method === "PIX" ? `SANDBOX-PIX-NAO-PAGA-NADA-${row.id}` : null,
    expiresAt,
    updatedAt: row.updatedAt,
  };
}

function chargeFromPayload(charge: z.infer<typeof chargeSchema>): ProviderCharge {
  return {
    ...charge,
    expiresAt: charge.expiresAt ? new Date(charge.expiresAt) : null,
    updatedAt: new Date(charge.updatedAt),
  };
}

function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export class SandboxPaymentProvider implements PaymentProvider {
  readonly name = "sandbox";
  readonly sandbox = true;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly secret: string,
    private readonly deliver: WebhookDelivery | null = null,
  ) {}

  private async fee(method: ProviderPaymentMethod, amountCents: number): Promise<number> {
    const fees = await getSandboxPaymentsSetting(this.prisma);
    const [basisPoints, fixed] =
      method === "PIX"
        ? [fees.pixFeeBasisPoints, fees.pixFeeFixedCents]
        : [fees.cardFeeBasisPoints, fees.cardFeeFixedCents];
    return Math.min(amountCents, percentOfCents(amountCents, basisPoints) + fixed);
  }

  private async create(input: {
    method: ProviderPaymentMethod;
    reference: string;
    amountCents: number;
    idempotencyKey: string;
    status: "PENDING" | "PAID" | "FAILED";
  }): Promise<SandboxCharge> {
    const existing = await this.prisma.sandboxCharge.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existing) return existing;
    return this.prisma.sandboxCharge.create({
      data: {
        id: `sbx_ch_${randomUUID()}`,
        method: input.method,
        amountCents: input.amountCents,
        feeCents: await this.fee(input.method, input.amountCents),
        status: input.status,
        externalReference: input.reference,
        idempotencyKey: input.idempotencyKey,
      },
    });
  }

  async createPixCharge(input: {
    reference: string;
    amountCents: number;
    expiresAt: Date;
    idempotencyKey: string;
  }): Promise<ProviderCharge> {
    const row = await this.create({ ...input, method: "PIX", status: "PENDING" });
    return toProviderCharge(row, input.expiresAt);
  }

  async createCardCharge(input: {
    reference: string;
    amountCents: number;
    cardToken: string;
    idempotencyKey: string;
  }): Promise<ProviderCharge> {
    const status =
      input.cardToken === SANDBOX_CARD_TOKENS.approve
        ? "PAID"
        : input.cardToken === SANDBOX_CARD_TOKENS.decline
          ? "FAILED"
          : input.cardToken === SANDBOX_CARD_TOKENS.pending
            ? "PENDING"
            : null;
    if (!status) throw new ProviderRequestError("Token de cartão desconhecido no simulador.");
    return toProviderCharge(await this.create({ ...input, method: "CARD", status }));
  }

  private async find(chargeId: string): Promise<SandboxCharge> {
    const row = await this.prisma.sandboxCharge.findUnique({ where: { id: chargeId } });
    if (!row) throw new ProviderRequestError(`Cobrança ${chargeId} não existe no simulador.`);
    return row;
  }

  async cancelCharge(chargeId: string): Promise<ProviderCharge> {
    const row = await this.find(chargeId);
    if (row.status !== "PENDING") return toProviderCharge(row);
    return toProviderCharge(
      await this.prisma.sandboxCharge.update({
        where: { id: row.id },
        data: { status: "CANCELED" },
      }),
    );
  }

  async refundCharge(input: { chargeId: string; idempotencyKey: string }): Promise<ProviderCharge> {
    const row = await this.find(input.chargeId);
    if (row.status === "REFUNDED") return toProviderCharge(row);
    if (row.status !== "PAID") {
      throw new ProviderRequestError(`Cobrança ${row.id} não está paga: não há o que devolver.`);
    }
    // Simulação: o reembolso integral é concluído na hora (inclusive a taxa).
    return toProviderCharge(
      await this.prisma.sandboxCharge.update({
        where: { id: row.id },
        data: { status: "REFUNDED" },
      }),
    );
  }

  /**
   * Simulação: o repasse é pago na hora e nada sai do sistema. O id vem da chave de
   * idempotência, então repetir o pedido devolve o mesmo repasse.
   */
  createPayout(input: { idempotencyKey: string }): Promise<ProviderPayout> {
    const digest = createHash("sha256").update(input.idempotencyKey).digest("hex").slice(0, 32);
    return Promise.resolve({ id: `sbx_po_${digest}`, status: "PAID", failureReason: null });
  }

  async getCharge(chargeId: string): Promise<ProviderCharge> {
    return toProviderCharge(await this.find(chargeId));
  }

  async listCharges(input: { from: Date; to: Date }): Promise<ProviderCharge[]> {
    const rows = await this.prisma.sandboxCharge.findMany({
      where: { updatedAt: { gte: input.from, lt: input.to } },
      orderBy: { updatedAt: "asc" },
    });
    return rows.map((row) => toProviderCharge(row));
  }

  // --- Avisos assinados ---------------------------------------------------------------------

  /** Assina como um provedor faria: HMAC-SHA256 de "<timestamp>.<corpo>". */
  sign(rawBody: string, timestamp = Math.floor(Date.now() / 1000)): Record<string, string> {
    const digest = createHmac("sha256", this.secret)
      .update(`${timestamp}.${rawBody}`)
      .digest("hex");
    return {
      "content-type": "application/json",
      [SANDBOX_SIGNATURE_HEADER]: `t=${timestamp},v1=${digest}`,
    };
  }

  verifyWebhook(
    rawBody: string,
    headers: Record<string, string | string[] | undefined>,
  ): ProviderEvent {
    const header = headerValue(headers[SANDBOX_SIGNATURE_HEADER]);
    const match = header ? /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(header) : null;
    if (!match) throw new WebhookSignatureError("Assinatura ausente ou malformada.");
    const [, timestamp = "", signature = ""] = match;
    const age = Math.abs(Date.now() / 1000 - Number(timestamp));
    if (age > SIGNATURE_TOLERANCE_SECONDS) {
      throw new WebhookSignatureError("Assinatura fora do prazo de validade.");
    }
    const expected = createHmac("sha256", this.secret).update(`${timestamp}.${rawBody}`).digest();
    if (!timingSafeEqual(expected, Buffer.from(signature, "hex"))) {
      throw new WebhookSignatureError("Assinatura não confere.");
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      throw new WebhookSignatureError("Corpo assinado não é JSON válido.");
    }
    return this.parseStoredEvent(parsed);
  }

  parseStoredEvent(payload: unknown): ProviderEvent {
    const result = eventSchema.safeParse(payload);
    if (!result.success) throw new WebhookSignatureError("Aviso fora do formato esperado.");
    const event = result.data;
    return {
      id: event.id,
      type: event.type,
      occurredAt: new Date(event.occurredAt),
      charge: event.data.charge ? chargeFromPayload(event.data.charge) : null,
    };
  }

  private payload(charge: ProviderCharge, occurredAt: Date): SandboxEventPayload {
    return {
      id: `evt_sbx_${randomUUID()}`,
      type: `charge.${charge.status.toLowerCase()}`,
      occurredAt: occurredAt.toISOString(),
      data: {
        charge: {
          ...charge,
          expiresAt: charge.expiresAt?.toISOString() ?? null,
          updatedAt: charge.updatedAt.toISOString(),
        },
      },
    };
  }

  private async send(event: SandboxEventPayload): Promise<void> {
    if (!this.deliver) throw new Error("Simulador sem destino para os avisos.");
    const raw = JSON.stringify(event);
    await this.deliver(raw, this.sign(raw));
  }

  /**
   * Muda a cobrança do lado do "provedor" e envia o(s) aviso(s) do cenário. Devolve os ids
   * dos avisos enviados, na ordem de envio.
   */
  async simulate(chargeId: string, scenario: SandboxScenario): Promise<string[]> {
    const before = await this.find(chargeId);
    if (scenario === "chargeback") {
      if (before.status !== "PAID" || before.method !== "CARD") {
        throw new ProviderRequestError("Só cobrança de cartão já paga pode ser contestada.");
      }
      const row = await this.prisma.sandboxCharge.update({
        where: { id: before.id },
        data: { status: "CHARGEBACK" },
      });
      const event = this.payload(toProviderCharge(row), new Date());
      await this.send(event);
      return [event.id];
    }
    if (before.status !== "PENDING") {
      throw new ProviderRequestError(`Cobrança ${chargeId} não está pendente no simulador.`);
    }
    if (scenario === "fail" && before.method !== "CARD") {
      throw new ProviderRequestError("Pix não é recusado: ou é pago, ou expira.");
    }
    const status = scenario === "fail" ? "FAILED" : scenario === "expire" ? "EXPIRED" : "PAID";
    const pendingEvent = this.payload(toProviderCharge(before), new Date(Date.now() - 1000));
    const row = await this.prisma.sandboxCharge.update({
      where: { id: before.id },
      data: { status },
    });
    const event = this.payload(toProviderCharge(row), new Date());
    const sent: SandboxEventPayload[] =
      scenario === "pay_duplicate"
        ? [event, event]
        : scenario === "pay_out_of_order"
          ? [event, pendingEvent]
          : [event];
    for (const item of sent) await this.send(item);
    return sent.map((item) => item.id);
  }
}
