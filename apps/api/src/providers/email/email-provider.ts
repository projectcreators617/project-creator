/**
 * Envio de e-mail transacional (PRODUCT_SPEC §3.2, §11). Provedor real de produção: D65 (ABERTA).
 * Toda mensagem tem versão texto; HTML é opcional.
 */
export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string | undefined;
}

export interface SentEmail {
  /** Identificador do provedor, útil para rastrear entregas. */
  providerMessageId: string;
}

export interface EmailProvider {
  readonly name: string;
  send(message: EmailMessage): Promise<SentEmail>;
}
