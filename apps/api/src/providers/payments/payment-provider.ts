/**
 * Abstração do provedor de pagamento (§10.2). O provedor real ainda não foi escolhido (D39):
 * só existe o simulador (`SandboxPaymentProvider`). Nada aqui guarda dado de cartão: o cartão
 * vira token no navegador, pelo SDK oficial do provedor, e só o token passa pela API.
 *
 * Fica para as próximas tarefas, junto com o que as usa: reembolso e chargeback (T7),
 * repasses (T8) e cobrança recorrente de cartão (T6).
 */

export type ProviderChargeStatus = "PENDING" | "PAID" | "FAILED" | "EXPIRED" | "CANCELED";
export type ProviderPaymentMethod = "PIX" | "CARD";

/** Cobrança como o provedor a vê. */
export interface ProviderCharge {
  id: string;
  /** Nossa referência (Payment.id), devolvida pelo provedor em consultas e avisos. */
  reference: string;
  method: ProviderPaymentMethod;
  status: ProviderChargeStatus;
  amountCents: number;
  /** Taxa real cobrada pelo provedor; conhecida na confirmação. */
  feeCents: number | null;
  failureReason: string | null;
  /** "Copia e cola" do Pix. */
  pixCopyPaste: string | null;
  expiresAt: Date | null;
  /** Última mudança do lado do provedor. */
  updatedAt: Date;
}

/** Aviso (webhook) já validado e traduzido para o nosso formato. */
export interface ProviderEvent {
  id: string;
  type: string;
  occurredAt: Date;
  /** Cobrança no estado que o aviso informa (null em tipos que não falam de cobrança). */
  charge: ProviderCharge | null;
}

export class WebhookSignatureError extends Error {
  override name = "WebhookSignatureError";
}

export class ProviderRequestError extends Error {
  override name = "ProviderRequestError";
}

export interface PaymentProvider {
  readonly name: string;
  /** Simulador: nenhuma cobrança real; registros marcados como teste (§10.3). */
  readonly sandbox: boolean;
  createPixCharge(input: {
    reference: string;
    amountCents: number;
    expiresAt: Date;
    description: string;
    idempotencyKey: string;
  }): Promise<ProviderCharge>;
  createCardCharge(input: {
    reference: string;
    amountCents: number;
    cardToken: string;
    description: string;
    idempotencyKey: string;
  }): Promise<ProviderCharge>;
  cancelCharge(chargeId: string): Promise<ProviderCharge>;
  getCharge(chargeId: string): Promise<ProviderCharge>;
  /** Cobranças alteradas no período, para a conciliação (T7). */
  listCharges(input: { from: Date; to: Date }): Promise<ProviderCharge[]>;
  /**
   * Confere a assinatura do aviso sobre o corpo cru e o traduz. Assinatura inválida, velha
   * ou corpo malformado lançam `WebhookSignatureError`.
   */
  verifyWebhook(
    rawBody: string,
    headers: Record<string, string | string[] | undefined>,
  ): ProviderEvent;
  /** Traduz de novo um aviso já validado e guardado (worker). */
  parseStoredEvent(payload: unknown): ProviderEvent;
}
