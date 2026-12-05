import type { Config } from "../../config/env.js";
import type { EmailProvider } from "./email-provider.js";
import { SandboxEmailProvider } from "./sandbox-email-provider.js";
import { SmtpEmailProvider } from "./smtp-email-provider.js";

export type { EmailMessage, EmailProvider, SentEmail } from "./email-provider.js";
export { SandboxEmailProvider } from "./sandbox-email-provider.js";
export { SmtpEmailProvider } from "./smtp-email-provider.js";

export function createEmailProvider(config: Config): EmailProvider {
  if (config.EMAIL_PROVIDER === "sandbox") return new SandboxEmailProvider();
  return new SmtpEmailProvider({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_SECURE,
    user: config.SMTP_USER,
    password: config.SMTP_PASSWORD,
    from: config.EMAIL_FROM,
  });
}
