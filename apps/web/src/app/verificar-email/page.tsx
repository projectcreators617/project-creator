import type { Metadata } from "next";
import { EmailRequestForm } from "@/components/email-form";
import { TokenAction } from "@/components/token-action";
import { AuthPage, TextLink } from "@/components/ui";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.verifyEmail;

export const metadata: Metadata = { title: t.title };

export default function VerifyEmailPage() {
  return (
    <AuthPage title={t.title}>
      <TokenAction
        path="/auth/verify-email"
        lead={t.lead}
        submitLabel={t.submit}
        missingToken={t.missingToken}
        onSuccess={<TextLink href="/conta">{MESSAGES.nav.account}</TextLink>}
        onFailure={
          <section className="flex flex-col gap-3 border-t border-neutral-200 pt-4">
            <h2 className="font-semibold">{t.resendTitle}</h2>
            <EmailRequestForm
              path="/auth/resend-verification"
              label={MESSAGES.register.email}
              submitLabel={t.resendSubmit}
            />
          </section>
        }
      />
    </AuthPage>
  );
}
