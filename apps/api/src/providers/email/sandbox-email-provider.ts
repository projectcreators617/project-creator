import { randomUUID } from "node:crypto";
import type { EmailMessage, EmailProvider, SentEmail } from "./email-provider.js";

/** Guarda as mensagens em memória. Somente desenvolvimento e testes (nunca em produção). */
export class SandboxEmailProvider implements EmailProvider {
  readonly name = "sandbox";
  readonly sent: (EmailMessage & SentEmail)[] = [];
  /** Permite simular falha do provedor nos testes. */
  failNext = 0;

  async send(message: EmailMessage): Promise<SentEmail> {
    if (this.failNext > 0) {
      this.failNext -= 1;
      throw new Error("Falha simulada do provedor de e-mail (sandbox).");
    }
    const sent = { providerMessageId: `sandbox-${randomUUID()}` };
    this.sent.push({ ...message, ...sent });
    return sent;
  }
}
