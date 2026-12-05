import nodemailer, { type Transporter } from "nodemailer";
import type { EmailMessage, EmailProvider, SentEmail } from "./email-provider.js";

export interface SmtpOptions {
  host: string;
  port: number;
  /** TLS direto (porta 465). STARTTLS é negociado automaticamente quando false. */
  secure: boolean;
  user?: string | undefined;
  password?: string | undefined;
  from: string;
}

/** SMTP genérico: Mailpit no ambiente local; serve para a maioria dos provedores (D65). */
export class SmtpEmailProvider implements EmailProvider {
  readonly name = "smtp";
  private readonly transporter: Transporter;

  constructor(private readonly options: SmtpOptions) {
    this.transporter = nodemailer.createTransport({
      host: options.host,
      port: options.port,
      secure: options.secure,
      ...(options.user ? { auth: { user: options.user, pass: options.password ?? "" } } : {}),
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
  }

  async send(message: EmailMessage): Promise<SentEmail> {
    const info = await this.transporter.sendMail({
      from: this.options.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
      ...(message.html === undefined ? {} : { html: message.html }),
    });
    return { providerMessageId: String(info.messageId) };
  }

  close(): void {
    this.transporter.close();
  }
}
