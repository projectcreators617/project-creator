/**
 * Abstração do provedor de pagamento (§10.2). O provedor real ainda não foi escolhido (D39):
 * só existe o simulador (`SandboxPaymentProvider`). Nada aqui guarda dado de cartão: o cartão
 * vira token no navegador, pelo SDK oficial do provedor, e só o token passa pela API.
 *
 * Fica para a próxima tarefa, junto com o que a usa: repasses (T8). Reembolso parcial e
 * disputa de contestação dependem do provedor escolhido.
 */

export type ProviderChargeStatus =
  | "PENDING"
  | "PAID"
  | "FAILED"
  | "EXPIRED"
  | "CANCELED"
  /** Devolvida integralmente ao pagador. */
  | "REFUNDED"
  /** Contestada pelo titular do cartão: o provedor retirou o valor. */
  | "CHARGEBACK";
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

/** Repasse ao criador por Pix (§10.7). */
export interface ProviderPayout {
  id: string;
  status: "PROCESSING" | "PAID" | "FAILED";
  failureReason: string | null;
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
  /**
   * Reembolso integral de cobrança paga. A mesma chave devolve o mesmo resultado. A resposta
   * pode vir ainda paga (reembolso em andamento): a conclusão chega depois, por aviso.
   * Recusa do provedor lança `ProviderRequestError`.
   */
  refundCharge(input: { chargeId: string; idempotencyKey: string }): Promise<ProviderCharge>;
  getCharge(chargeId: string): Promise<ProviderCharge>;
  /**
   * Transferência Pix para a chave do titular. A mesma chave de idempotência devolve o mesmo
   * repasse. No sandbox nenhum dinheiro sai (repasse simulado, §10.7).
   */
  createPayout(input: {
    reference: string;
    amountCents: number;
    pixKeyType: string;
    pixKey: string;
    holderDocument: string;
    idempotencyKey: string;
  }): Promise<ProviderPayout>;
  /** Cobranças alteradas no período, para a conciliação (§10.9). */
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
